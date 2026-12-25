#!/usr/bin/env python3
"""Turn a ComfyUI workflow into its own Jopa screen. Standard library only.

  python jopa.py workflow.json     a workflow file (normal save or API export)
  python jopa.py picture.png       a picture ComfyUI saved, with its workflow inside
  python jopa.py "My workflow"     a workflow saved in ComfyUI, by name
  python jopa.py last              whatever ComfyUI ran most recently
  python jopa.py                   list the workflows ComfyUI has saved

ComfyUI must be running. Nothing is queued unless you add --test.
"""
import argparse
import json
import os
import re
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent
APPS = ROOT / "apps"
SAFE_INT = 2 ** 53 - 1  # Browsers round larger whole numbers.


class Stop(Exception):
    """A problem to explain to the person or agent running the command."""


# ---------------------------------------------------------------- ComfyUI

class Comfy:
    def __init__(self, url):
        self.url = url.rstrip("/")
        # A system proxy must not be used for a server on this machine.
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def get(self, path, body=None, timeout=60):
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(self.url + path, data, {"Content-Type": "application/json"})
        with self.opener.open(request, timeout=timeout) as response:
            return json.loads(response.read())

    def find(self, path):
        """Like get, but None when ComfyUI does not have it."""
        try:
            return self.get(path)
        except (urllib.error.HTTPError, ValueError):
            return None


def connect(url):
    # 8188 is ComfyUI's own default, 8000 the desktop app's.
    tried = [url] if url else ["http://127.0.0.1:8188", "http://127.0.0.1:8000"]
    for address in tried:
        comfy = Comfy(address if "://" in address else "http://" + address)
        try:
            comfy.get("/api/system_stats", timeout=5)
            return comfy
        except (OSError, ValueError):
            continue
    raise Stop("ComfyUI is not answering at " + " or ".join(tried) + ".\n"
               "Start ComfyUI, then run this again. For another address add --url http://127.0.0.1:PORT")


# ---------------------------------------------------------------- Reading the workflow

def png_workflow(path):
    """The workflow ComfyUI writes into its PNG files."""
    data, found, at = path.read_bytes(), {}, 8
    while at + 8 <= len(data):
        size, kind = struct.unpack(">I4s", data[at:at + 8])
        chunk = data[at + 8:at + 8 + size]
        if kind == b"tEXt":
            key, _, text = chunk.partition(b"\0")
            found[key] = text.decode("latin-1")
        elif kind == b"iTXt":
            key, _, rest = chunk.partition(b"\0")
            text = rest[2:].split(b"\0", 2)[-1]
            found[key] = (zlib.decompress(text) if rest[:1] == b"\1" else text).decode("utf-8")
        at += size + 12
    text = found.get(b"prompt") or found.get(b"workflow")
    if not text:
        raise Stop(path.name + " has no ComfyUI workflow inside. Use the original file from ComfyUI's output folder.")
    return json.loads(text)


def saved_workflows(comfy):
    return comfy.find("/api/userdata?dir=workflows&recurse=true") or []


def read_source(comfy, source):
    """Return (workflow, name)."""
    path = Path(source).expanduser()
    if path.is_file():
        try:
            data = png_workflow(path) if path.suffix.lower() == ".png" else json.loads(path.read_text("utf-8-sig"))
        except ValueError:
            raise Stop(path.name + " is not a readable workflow file.")
        return data, path.stem
    if source == "last":
        history = comfy.get("/api/history?max_items=1")
        if not history:
            raise Stop("ComfyUI has not run anything since it started. Run the workflow there once, then repeat this.")
        return next(iter(history.values()))["prompt"][2], "last-run"
    names = saved_workflows(comfy)
    wanted = source.lower().removesuffix(".json")
    match = [n for n in names if n.lower().replace("\\", "/").removesuffix(".json") == wanted] or \
            [n for n in names if wanted in n.lower()]
    if len(match) == 1:
        file = "workflows/" + match[0].replace("\\", "/")
        return comfy.get("/api/userdata/" + urllib.parse.quote(file, safe="")), Path(file).stem
    raise Stop(("Several saved workflows match: " + ", ".join(match)) if match else
               "No file or saved ComfyUI workflow called " + repr(source) + ". Saved: " + (", ".join(names) or "none"))


# ---------------------------------------------------------------- Normal save -> API format

CONTROLS = {"fixed", "increment", "decrement", "increment-wrap", "randomize"}
VALUE_TYPES = {"INT", "FLOAT", "STRING", "BOOLEAN", "COMBO", "COMFY_DYNAMICCOMBO_V3", "COMFY_DYNAMICGROUP_V3", "LOAD_3D", "COLOR", "COLORS", "CURVE", "RANGE",
               "BOUNDING_BOX", "BOUNDING_BOXES", "TEXTAREA", "MARKDOWN", "PAINTER", "COMPOSITOR", "VIDEO_EDIT"}
NOTES = {"Note", "MarkdownNote"}
REROUTES = {"Reroute", "Reroute (rgthree)"}
HELPERS = NOTES | REROUTES | {"PrimitiveNode", "SetNode", "GetNode"}
MUTED, BYPASSED = 2, 4
USE_LAST = "Run the workflow once in ComfyUI, then use:  python jopa.py last"


def spec_inputs(spec):
    """Every input of a node in the order ComfyUI shows it: (name, type, options)."""
    inputs, order = spec.get("input") or {}, spec.get("input_order") or {}
    for part in ("required", "optional"):
        group = inputs.get(part) or {}
        names = [n for n in order.get(part) or [] if n in group]
        for name in names + [n for n in group if n not in names]:
            definition = group[name]
            yield (name, *input_type(definition))
        if part == "required" and any(input_type(d)[1].get(k) for d in group.values()
                                      for k in ("image_upload", "video_upload", "animated_image_upload")):
            yield "upload", "UPLOAD", {}


def input_type(definition):
    kind = definition[0]
    options = definition[1] if len(definition) > 1 and isinstance(definition[1], dict) else {}
    if isinstance(kind, list):
        return "COMBO", {**options, "options": kind}
    return options.get("widgetType") or kind, options


def default_value(kind, options):
    if "default" in options:
        return options["default"]
    if kind == "COMBO" and options.get("options"):
        return options["options"][0]
    if kind == "COMFY_DYNAMICCOMBO_V3" and options.get("options"):
        return options["options"][0]["key"]
    if kind == "COMFY_DYNAMICGROUP_V3":
        return options.get("min", 0)
    if kind == "LOAD_3D":
        return {"image": "", "mask": "", "normal": "", "camera_info": None}
    return {"INT": 0, "FLOAT": 0, "BOOLEAN": False, "STRING": ""}.get(kind)


def fits(kind, value):
    if kind in ("INT", "FLOAT"):
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if kind == "BOOLEAN":
        return isinstance(value, bool)
    return kind != "STRING" or isinstance(value, str)


def widget_values(node, spec):
    """Match a node's saved values, which are an unnamed list, to its inputs."""
    saved, named = node.get("widgets_values"), node.get("widgets_values_named")
    if isinstance(saved, dict):
        return {k: v for k, v in saved.items() if k != "videopreview"}
    queue, result = [] if named else list(saved or []), {}

    def take(inputs, prefix=""):
        for name, kind, options in inputs:
            name = prefix + name
            if kind == "UPLOAD":
                queue[:1] = []
                continue
            if kind == "IMAGECOMPARE":  # Required by the node, though only the editor uses it.
                result[name] = ["", ""]
                continue
            if kind not in VALUE_TYPES or options.get("forceInput"):
                continue
            if named:
                value = named.get(name, named.get(name.split(".")[-1], None))
                value = default_value(kind, options) if value in (None, "") and kind != "STRING" else value
            elif queue:
                value = queue.pop(0)
                if value is None:
                    value = default_value(kind, options)
                elif not fits(kind, value):
                    raise Stop("Cannot tell which saved value belongs to " + node["type"] + " (#" + str(node["id"]) +
                               "): its version here differs from the one that saved this workflow.\n" + USE_LAST)
                if queue and isinstance(queue[0], str) and queue[0] in CONTROLS and (
                        options.get("control_after_generate") or name.split(".")[-1] in ("seed", "noise_seed")):
                    queue.pop(0)
            else:
                value = default_value(kind, options)
            if kind == "COMFY_DYNAMICGROUP_V3":  # Rows of settings, saved after the number of rows.
                for row in range(value if isinstance(value, int) else 0):
                    take(spec_inputs({"input": options["template"]}), name + "." + str(row) + ".")
                continue
            result[name] = value
            if kind == "COMFY_DYNAMICCOMBO_V3":
                choice = next((o for o in options.get("options", []) if o["key"] == value), None)
                if choice:
                    take(spec_inputs({"input": choice["inputs"]}), name + ".")

    take(spec_inputs(spec))
    names = {name for name, _, _ in spec_inputs(spec)}
    if named:  # Newer files also save values by name, including ones the node does not declare.
        return {**{k: v for k, v in named.items() if "." not in k and k not in names and str(v) not in CONTROLS}, **result}
    if any(isinstance(v, dict) and v for v in queue):
        # Nodes that draw their own controls, such as rgthree's Power Lora Loader.
        raise Stop(node["type"] + " (#" + str(node["id"]) + ") keeps its settings in its own format.\n" + USE_LAST)
    return result


class Scope:
    """The main graph, or the inside of one subgraph node."""

    def __init__(self, graph, subgraphs, parent=None, host=None):
        self.subgraphs, self.parent, self.host, self.graph = subgraphs, parent, host, graph
        self.prefix = parent.prefix + str(host["id"]) + ":" if parent else ""
        self.nodes = {str(n["id"]): n for n in graph["nodes"]}
        self.links = {}
        for link in graph.get("links") or []:
            if isinstance(link, dict):
                link = [link["id"], link["origin_id"], link["origin_slot"], link["target_id"], link["target_slot"]]
            if link:
                self.links[link[0]] = [str(link[1]), link[2], str(link[3]), link[4]]
        self.inner = {}
        # Values set on the subgraph node for controls inside it: {(node id, control): value}. -1 is its own input.
        saved, shown = (host or {}).get("widgets_values"), ((host or {}).get("properties") or {}).get("proxyWidgets") or []
        self.set_outside = {(str(i[0]), i[1]): v for i, v in zip(shown, saved)} \
            if isinstance(saved, list) and len(saved) == len(shown) else {}

    def inside(self, node):
        key = str(node["id"])
        if key not in self.inner:
            self.inner[key] = Scope(self.subgraphs[node["type"]], self.subgraphs, self, node)
        return self.inner[key]


def port(node, name):
    return next((i for i in node.get("inputs") or [] if i["name"] == name), None)


class Converter:
    """Follows the rules ComfyUI's own editor uses for Export (API)."""

    def __init__(self, workflow, info):
        self.info, self.api, self.missing = info, {}, {}
        subgraphs = {s["id"]: s for s in (workflow.get("definitions") or {}).get("subgraphs") or []}
        self.root = Scope(workflow, subgraphs)

    def run(self):
        self.emit(self.root)
        if self.missing:
            raise Stop("This ComfyUI does not have these nodes: " + ", ".join(sorted(self.missing)) +
                       "\nInstall them (ComfyUI Manager > Install Missing Custom Nodes), restart ComfyUI, then run this again.")
        for node in self.api.values():
            node["inputs"] = {k: v for k, v in node["inputs"].items() if not is_link(v) or v[0] in self.api}
        return self.api

    def emit(self, scope):
        for key, node in scope.nodes.items():
            kind = node["type"]
            if node.get("mode") in (MUTED, BYPASSED) or kind in HELPERS:
                continue
            if kind in scope.subgraphs:
                self.emit(scope.inside(node))
                continue
            if kind not in self.info:
                self.missing[kind] = key
                continue
            if not self.info[kind].get("output_node") and any(t in ("LOAD_3D", "WEBCAM", "AUDIO_RECORD") for _, t, _ in spec_inputs(self.info[kind])):
                raise Stop(kind + " (#" + key + ") only works inside ComfyUI's own editor, so this workflow cannot have a Jopa screen.")
            values = widget_values(node, self.info[kind])
            # ComfyUI reads a bare list as a connection, so lists of values travel wrapped.
            values = {k: {"__value__": v} if isinstance(v, list) else v for k, v in values.items()}
            values.update({name: v for (inner, name), v in scope.set_outside.items() if inner == key})
            for item in node.get("inputs") or []:
                found = self.source(scope, node, item)
                if found:
                    values[item["name"]] = found[1] if found[0] == "value" else [found[1], found[2]]
            title = node.get("title") or self.info[kind].get("display_name") or kind
            self.api[scope.prefix + key] = {"inputs": values, "class_type": kind, "_meta": {"title": title}}

    # Each of these returns ("value", v), ("link", node id, output) or None.
    def source(self, scope, node, item):
        link = scope.links.get(item.get("link"))
        if not link:
            return None
        if link[0] == "-10":  # The edge of a subgraph: continue outside it.
            return self.outside(scope, link[1])
        return self.output(scope, link[0], link[1], item.get("type"))

    def outside(self, scope, slot):
        inputs = scope.graph.get("inputs") or []
        if slot >= len(inputs):
            return None
        name = inputs[slot]["name"]
        item = port(scope.host, name)
        if item and item.get("link") is not None:
            return self.source(scope.parent, scope.host, item)
        values = self.host_values(scope)
        if name not in values:
            values = self.inner_value(scope, slot)
        return ("value", values[name]) if name in values else None

    def inner_value(self, scope, slot):
        """The control an unconnected subgraph input stands for: the first one inside that it feeds."""
        item = scope.graph["inputs"][slot]
        for link in (scope.links.get(i) for i in item.get("linkIds") or []):
            node = scope.nodes.get(link[2]) if link else None
            ports = (node or {}).get("inputs") or []
            if not node or link[3] >= len(ports):
                continue
            target = ports[link[3]]["name"]
            if node["type"] in scope.subgraphs:
                inner = scope.inside(node)
                at = next((n for n, i in enumerate(inner.graph["inputs"]) if i["name"] == target), None)
                values = {} if at is None else self.host_values(inner) or self.inner_value(inner, at)
            else:
                values = widget_values(node, self.info[node["type"]]) if node["type"] in self.info else {}
            values = {**values, **{name: v for (inner, name), v in scope.set_outside.items() if inner == link[2]}}
            if target in values:
                return {item["name"]: values[target]}
        return {}

    def host_values(self, scope):
        """Values typed on the subgraph node itself. Older files keep them only on the nodes inside."""
        saved = scope.host.get("widgets_values_named") or scope.host.get("widgets_values")
        if isinstance(saved, dict):
            return saved
        if scope.set_outside:
            return {name: v for (inner, name), v in scope.set_outside.items() if inner == "-1"}
        names = [i["name"] for i in scope.graph.get("inputs") or [] if self.has_widget(scope, i)]
        return dict(zip(names, saved)) if saved and len(saved) == len(names) else {}

    def has_widget(self, scope, item):
        for link in (scope.links.get(i) for i in item.get("linkIds") or []):
            node = link and scope.nodes.get(link[2])
            ports = (node or {}).get("inputs") or []
            if node and link[3] < len(ports):
                if ports[link[3]].get("widget"):
                    return True
        return False

    def output(self, scope, node_id, slot, kind):
        node = scope.nodes.get(node_id)
        if not node or node.get("mode") == MUTED:
            return None
        inputs = node.get("inputs") or []
        if node.get("mode") == BYPASSED:
            item = self.bypass(node, inputs, slot, kind)
            return self.source(scope, node, item) if item else None
        name = node["type"]
        if name in scope.subgraphs:
            inner = scope.inside(node)
            link = next((l for l in inner.links.values() if l[2] == "-20" and l[3] == slot), None)
            if not link:
                return None
            return self.outside(inner, link[1]) if link[0] == "-10" else self.output(inner, link[0], link[1], kind)
        if name in REROUTES:
            return self.source(scope, node, inputs[0]) if inputs else None
        if name == "PrimitiveNode":
            values = node.get("widgets_values") or []
            return ("value", scope.set_outside.get((node_id, "value"), values[0])) if values else None
        if name == "GetNode":
            return self.set_node(scope, (node.get("widgets_values") or [None])[0])
        return "link", scope.prefix + node_id, slot

    def set_node(self, scope, name):
        while scope:
            for node in scope.nodes.values():
                if node["type"] == "SetNode" and (node.get("widgets_values") or [None])[0] == name and node.get("inputs"):
                    return self.source(scope, node, node["inputs"][0])
            scope = scope.parent
        return None

    @staticmethod
    def bypass(node, inputs, slot, kind):
        def match(a, b):
            a, b = str(a).upper(), str(b).upper()
            return "*" in (a, b) or bool(set(a.split(",")) & set(b.split(",")))
        if not inputs:
            return None
        if kind in ("*", "", None):
            return inputs[slot] if slot < len(inputs) else inputs[0]
        gives = node["outputs"][slot]["type"]
        accepts = [i for i in inputs if match(i["type"], gives) and match(i["type"], kind)]
        if slot < len(inputs) and inputs[slot] in accepts:
            return inputs[slot]
        return next((i for i in inputs if i["type"] == kind), None) or (accepts[0] if accepts else None)


def is_link(value):
    return isinstance(value, list) and len(value) == 2 and isinstance(value[0], str) and isinstance(value[1], int)


def is_api(data):
    return isinstance(data, dict) and bool(data) and all(
        isinstance(n, dict) and isinstance(n.get("class_type"), str) and isinstance(n.get("inputs"), dict) for n in data.values())


def to_api(data, info):
    if isinstance(data, dict) and is_api(data.get("prompt")):
        data = data["prompt"]
    if is_api(data):
        missing = sorted({n["class_type"] for n in data.values()} - set(info))
        if missing:
            raise Stop("This ComfyUI does not have these nodes: " + ", ".join(missing))
        return data
    if not isinstance(data, dict) or not isinstance(data.get("nodes"), list):
        raise Stop("This JSON is not a ComfyUI workflow.")
    return Converter(data, info).run()


# ---------------------------------------------------------------- Checks

def spec_of(info, node, key):
    """(type, options) of one input, including dotted names such as format.codec."""
    inputs, kind, options = spec_inputs(info[node["class_type"]]), None, {}
    parts = key.split(".")
    for depth, part in enumerate(parts):
        found = next(((k, o) for n, k, o in inputs if n == part), None)
        if not found:
            return None, {}
        kind, options = found
        if kind == "COMFY_DYNAMICCOMBO_V3" and depth + 1 < len(parts):
            chosen = node["inputs"].get(".".join(parts[:depth + 1]))
            choice = next((o for o in options.get("options", []) if o["key"] == chosen), {"inputs": {}})
            inputs = spec_inputs({"input": choice["inputs"]})
        elif depth + 1 < len(parts):
            return None, {}
    return kind, options


def needed(api, info):
    """Ids of the nodes that lead to an output. ComfyUI skips the others."""
    todo = [k for k, n in api.items() if info[n["class_type"]].get("output_node")]
    seen = set()
    while todo:
        key = todo.pop()
        if key not in seen and key in api:
            seen.add(key)
            todo += [v[0] for v in api[key]["inputs"].values() if is_link(v)]
    return seen


def check(api, info):
    """Repair harmless differences in place. Return (things to know, things that stop it from running)."""
    notes, problems, used = [], [], needed(api, info)
    if not used:
        problems.append("It has no output node. Add one, such as Save Image, in ComfyUI.")
    for key in api:
        node = api[key]
        where = " (" + node["class_type"] + " #" + key + ")"
        for name, value in node["inputs"].items():
            if isinstance(value, int) and not isinstance(value, bool) and abs(value) > SAFE_INT:
                node["inputs"][name] = value % SAFE_INT
                notes.append("Shortened " + name + where + ": browsers cannot hold numbers that large.")
            kind, options = spec_of(info, node, name)
            choices = options.get("options")
            if key not in used or kind != "COMBO" or choices is None or is_link(value) or value in choices or options.get("remote"):
                continue
            if not isinstance(value, str):
                continue
            # The same model is often in another folder, or saved with the other kind of slash.
            base = re.split(r"[\\/]", value)[-1]
            same = [c for c in choices if isinstance(c, str) and re.split(r"[\\/]", c)[-1] == base]
            if len(same) == 1:
                node["inputs"][name] = same[0]
                notes.append("Using " + same[0] + " for " + value + where)
            elif media(options):
                notes.append(value + " is not in ComfyUI's input folder, so choose a file on the screen before the first run" + where)
            elif re.search(r"\.\w{2,12}$", value):
                problems.append("Missing file " + value + ", needed by " + name + where)
            elif info[node["class_type"]].get("output_node") or name in ("sampler_name", "scheduler"):
                problems.append(repr(value) + " is not a choice for " + name + where)
        for name, definition in ((info[node["class_type"]].get("input") or {}).get("required") or {}).items():
            kind, options = input_type(definition)
            if key in used and name not in node["inputs"] and not str(kind).startswith("COMFY_") and not options.get("lazy"):
                problems.append("Nothing is connected to " + name + where)
    return notes, problems


# ---------------------------------------------------------------- Choosing what the screen shows

def media(options):
    return next((k for k in ("image", "video", "audio") if options.get(k + "_upload")), None)


def field_kind(info, node, key, value):
    if is_link(value):
        return None
    kind, options = spec_of(info, node, key)
    if kind == "COMBO":
        return media(options) or ("choice" if isinstance(value, str) and all(isinstance(c, str) for c in options.get("options") or [0]) else None)
    if kind == "STRING" and isinstance(value, str):
        return "text"
    if kind in ("INT", "FLOAT") and isinstance(value, (int, float)) and not isinstance(value, bool):
        return "seed" if kind == "INT" and key.split(".")[-1] in ("seed", "noise_seed") else "number"
    return "boolean" if kind == "BOOLEAN" and isinstance(value, bool) else None


def all_fields(api, info):
    used = needed(api, info)
    for id, node in api.items():
        for key, value in node["inputs"].items():
            kind = field_kind(info, node, key, value) if id in used else None
            if kind == "choice":
                yield {"id": id, "key": key, "kind": kind, "choices": spec_of(info, node, key)[1].get("options") or []}
            elif kind:
                yield {"id": id, "key": key, "kind": kind}


def prompt_roles(api):
    """Which text inputs feed a "positive" or a "negative" connection."""
    roles = {}

    def walk(link, role, seen):
        id, output = link
        if id in seen or id not in api:
            return
        seen.add(id)
        inputs = api[id]["inputs"]
        both = is_link(inputs.get("positive")) and is_link(inputs.get("negative"))
        for key, value in inputs.items():
            if is_link(value):
                if both and key in ("positive", "negative"):
                    if output > 1 or key != ("positive", "negative")[output]:
                        continue
                walk(value, role, seen)
            elif isinstance(value, str):
                roles.setdefault((id, key), role)

    for role in ("positive", "negative"):
        for node in api.values():
            if is_link(node["inputs"].get(role)):
                walk(node["inputs"][role], role, set())
    return roles


SHOWN_NUMBERS = {"width": "Width", "height": "Height", "length": "Length (frames)", "seconds": "Seconds", "duration": "Duration",
                 "steps": "Steps", "cfg": "CFG", "guidance": "Guidance", "denoise": "Denoise"}
TEXT_KEYS = re.compile(r"^(text|text_g|text_l|clip_l|t5xxl|prompt|positive|negative|positive_prompt|negative_prompt|lyrics|tags|value|string)$", re.I)
TEXT_WORDS = re.compile(r"prompt|text|caption|description|lyric|instruction", re.I)
MOST_FIELDS = 16  # The rest stay available on the screen under "Choose editable inputs".
MEDIA_LABELS = {"image": "Image", "video": "Video", "audio": "Audio"}


def choose_fields(api, info):
    """The controls most people would change, in the order they would look for them."""
    roles, picked = prompt_roles(api), {n: [] for n in ("prompt", "media", "negative", "size", "own", "seed", "sampling")}
    for field in all_fields(api, info):
        node, key, kind = api[field["id"]], field["key"], field["kind"]
        last, value = key.split(".")[-1], node["inputs"][key]
        title = (node.get("_meta") or {}).get("title") or node["class_type"]
        if node["class_type"].startswith("Primitive") and title != info[node["class_type"]].get("display_name"):
            # The author gave this value its own named node, so it is meant to be changed.
            if kind != "text" or not re.search(r"\bsystem\b|\brules?\b", title, re.I):
                group = "own" if kind != "text" else "negative" if "negative" in title.lower() else "prompt"
                picked[group].append({**field, "label": title})
        elif kind == "text":
            _, options = spec_of(info, node, key)
            if not TEXT_KEYS.match(last) and not (options.get("multiline") and TEXT_WORDS.search(last)):
                continue
            if last in ("value", "string") and not options.get("multiline"):
                continue
            negative = "negative" in (last + " " + title).lower() or roles.get((field["id"], key)) == "negative"
            label = "Negative prompt" if negative else {"lyrics": "Lyrics", "tags": "Tags"}.get(last, "Prompt")
            picked["negative" if negative else "prompt"].append({**field, "label": label})
        elif kind in MEDIA_LABELS:
            picked["media"].append({**field, "label": MEDIA_LABELS[kind]})
        elif kind == "seed":
            picked["seed"].append({**field, "label": "Seed"})
        elif kind == "number" and last in SHOWN_NUMBERS and (last not in ("width", "height") or "batch_size" in node["inputs"] or "length" in node["inputs"]):
            if last == "denoise" and value == 1:
                continue
            picked["size" if last in ("width", "height", "length", "seconds", "duration") else "sampling"].append({**field, "label": SHOWN_NUMBERS[last]})
    fields = [f for group in picked.values() for f in group][:MOST_FIELDS]
    for label in {f["label"] for f in fields}:
        same = [f for f in fields if f["label"] == label]
        for field in same if len(same) > 1 else []:  # Tell twins apart by their node.
            title = (api[field["id"]].get("_meta") or {}).get("title") or api[field["id"]]["class_type"]
            field["label"] = label + " · " + title + " #" + field["id"]
    return fields


def parse_fields(text, api, info):
    known, fields = {f["id"] + "." + f["key"]: f for f in all_fields(api, info)}, []
    for part in filter(None, (p.strip() for p in text.split(","))):
        name, _, label = part.partition("=")
        if name.strip() not in known:
            raise Stop("There is no input called " + name.strip() + ". Add --list to see them all.")
        field = known[name.strip()]
        fields.append({**field, "label": label.strip() or field["key"].split(".")[-1].replace("_", " ").capitalize()})
    return fields


# ---------------------------------------------------------------- Running it once

def outputs_of(history):
    for node in (history.get("outputs") or {}).values():
        for items in node.values():
            for item in items if isinstance(items, list) else []:
                if isinstance(item, dict) and item.get("filename"):
                    yield "/".join(filter(None, (item.get("type"), item.get("subfolder"), item["filename"])))


def test_run(comfy, api):
    try:
        job = comfy.get("/api/prompt", {"prompt": api})
    except urllib.error.HTTPError as error:
        data = json.loads(error.read() or b"{}")
        lines = [(data.get("error") or {}).get("message", "ComfyUI refused the workflow.")]
        for id, node in (data.get("node_errors") or {}).items():
            lines += ["  " + node.get("class_type", "") + " #" + id + ": " + e.get("message", "") + " " + e.get("details", "")
                      for e in node.get("errors", [])]
        raise Stop("\n".join(lines))
    print("Test run queued. Waiting for ComfyUI...", flush=True)
    while True:
        time.sleep(1)
        done = comfy.get("/api/history/" + job["prompt_id"]).get(job["prompt_id"])
        if not done:
            continue
        status = done.get("status") or {}
        if status.get("status_str") == "error":
            detail = next((m[1] for m in status.get("messages", []) if m[0] == "execution_error"), {})
            raise Stop("The test run failed in " + str(detail.get("node_type", "ComfyUI")) + ": " +
                       str(detail.get("exception_message", "see its console")).strip())
        files = list(outputs_of(done))
        print("Test run finished: " + (", ".join(files) or "no files, only text or previews"))
        return


# ---------------------------------------------------------------- Command

def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("workflow", nargs="?", help="file, saved workflow name, or last")
    parser.add_argument("--title", help="name shown on the screen")
    parser.add_argument("--fields", help='controls to show, in order: "6.text=Prompt,3.seed=Seed"')
    parser.add_argument("--list", action="store_true", help="print every input that can be a control, and stop")
    parser.add_argument("--test", action="store_true", help="also run the workflow once in ComfyUI")
    parser.add_argument("--url", default=os.environ.get("COMFYUI_URL"), help="ComfyUI address, if not the usual one")
    args = parser.parse_args()
    comfy = connect(args.url)

    if not args.workflow:
        names = saved_workflows(comfy)
        print("Workflows saved in this ComfyUI:" if names else "This ComfyUI has no saved workflows.")
        for name in names:
            print("  " + name)
        print('Make a screen:  python jopa.py "NAME"   (or a file, or: last)')
        return

    data, name = read_source(comfy, args.workflow)
    info = comfy.get("/api/object_info", timeout=180)
    api = to_api(data, info)
    notes, problems = check(api, info)

    if args.list:
        for field in all_fields(api, info):
            value = json.dumps(api[field["id"]]["inputs"][field["key"]], ensure_ascii=False)
            title = (api[field["id"]].get("_meta") or {}).get("title") or api[field["id"]]["class_type"]
            print(field["id"] + "." + field["key"] + "  [" + field["kind"] + ", " + title + "]  " + value[:70])
        return

    fields = parse_fields(args.fields, api, info) if args.fields else choose_fields(api, info)
    title = args.title or re.sub(r"[_-]+", " ", name).strip()
    title = title[:1].upper() + title[1:]
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60] or "workflow-" + format(zlib.crc32(title.encode()), "x")
    APPS.mkdir(exist_ok=True)
    app = {"title": title, "fields": fields, "workflow": api}
    (APPS / (slug + ".json")).write_text(json.dumps(app, ensure_ascii=False, indent=1), "utf-8")

    for note in notes:
        print("Note: " + note)
    print("Controls: " + (", ".join(f["label"] + " (" + f["id"] + "." + f["key"] + ")" for f in fields) or "none"))
    print('Change them with --fields "ID.input=Label,..." (--list shows every input).')
    address = comfy.url + "/jopa/?app=" + slug
    if problems:
        raise Stop("The screen is made, but ComfyUI cannot run this workflow yet:\n  " + "\n  ".join(problems) +
                   "\nFix that, then run this again. Screen: " + address)
    if args.test:
        test_run(comfy, api)
    if comfy.find("/jopa/apps/" + slug + ".json") != app:
        placed = "custom_nodes" in (ROOT.parent.name, Path(__file__).absolute().parent.parent.name)
        raise Stop("One step left: " + ("" if placed else "put this Jopa folder in ComfyUI/custom_nodes (it is in " + str(ROOT.parent) + "), then ") +
                   "restart ComfyUI once so it loads Jopa.\nThen open " + address)
    print("READY  " + address)


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(errors="replace")  # Older Windows consoles cannot print every node name.
    try:
        main()
    except Stop as problem:
        sys.exit("NOT READY  " + str(problem))
    except urllib.error.URLError as problem:
        sys.exit("NOT READY  ComfyUI stopped answering: " + str(problem))

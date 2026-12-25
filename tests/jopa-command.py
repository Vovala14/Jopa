"""Test of jopa.py with a simulated ComfyUI server. Standard library only.

python tests/jopa-command.py
"""
import json
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "apps" / "jopa-command-test.json"
INFO = {
    "Loader": {"input": {"required": {"ckpt_name": [["sd\\model.safetensors"]]}}},
    "CLIPTextEncode": {"input": {"required": {"text": ["STRING", {"multiline": True}]}}},
    "Sampler": {"input": {"required": {
        "model": ["MODEL"], "seed": ["INT", {"control_after_generate": True}], "steps": ["INT", {}],
        "positive": ["CONDITIONING"], "negative": ["CONDITIONING"],
        "size": ["COMFY_DYNAMICCOMBO_V3", {"options": [{"key": "auto", "inputs": {}},
                                                       {"key": "custom", "inputs": {"required": {"width": ["INT", {}]}}}]}]}}},
    "SaveImage": {"input": {"required": {"images": ["IMAGE"], "filename_prefix": ["STRING", {}]}}, "output_node": True},
}


def node(id, type, values=None, inputs=(), **more):
    return {"id": id, "type": type, "widgets_values": values or [], "inputs": [
        {"name": n, "type": t, "link": link} for n, t, link in inputs], "outputs": [], **more}


# A normal save: a subgraph with a prompt on its outside, a reroute, a note and a bypassed node.
SAVED = {
    "nodes": [
        node(1, "Loader", ["other/model.safetensors"]),
        node(2, "Reroute", inputs=[("", "*", 1)]),
        node(3, "group-1", ["a red boat"], [("model", "MODEL", 2), ("text", "STRING", None)]),
        node(4, "SaveImage", ["out"], [("images", "IMAGE", 5)]),
        node(6, "Note", ["hello"]),
        node(7, "Upscale", [], [("image", "IMAGE", 3)], mode=4, outputs=[{"type": "IMAGE"}]),
    ],
    "links": [[1, 1, 0, 2, 0, "MODEL"], [2, 2, 0, 3, 0, "MODEL"], [3, 3, 0, 7, 0, "IMAGE"], [5, 7, 0, 4, 0, "IMAGE"]],
    "definitions": {"subgraphs": [{
        "id": "group-1",
        "inputs": [{"name": "model", "linkIds": [1]}, {"name": "text", "linkIds": [2]}],
        "nodes": [
            node(1, "CLIPTextEncode", ["inside"], [("text", "STRING", 2)]),
            node(2, "CLIPTextEncode", ["blurry"]),
            node(3, "Sampler", [2 ** 60, "randomize", 20, "custom", 768], [
                ("model", "MODEL", 1), ("positive", "CONDITIONING", 3), ("negative", "CONDITIONING", 4)]),
        ],
        "links": [
            {"id": 1, "origin_id": -10, "origin_slot": 0, "target_id": 3, "target_slot": 0},
            {"id": 2, "origin_id": -10, "origin_slot": 1, "target_id": 1, "target_slot": 0},
            {"id": 3, "origin_id": 1, "origin_slot": 0, "target_id": 3, "target_slot": 1},
            {"id": 4, "origin_id": 2, "origin_slot": 0, "target_id": 3, "target_slot": 2},
            {"id": 5, "origin_id": 3, "origin_slot": 0, "target_id": -20, "target_slot": 0}],
    }]},
}
SAVED["definitions"]["subgraphs"][0]["nodes"][0]["inputs"][0]["widget"] = {"name": "text"}


class MockComfy(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        path, answer = self.path.split("?")[0], None
        if path == "/api/system_stats":
            answer = {}
        elif path == "/api/object_info":
            answer = INFO
        elif path == "/api/userdata":
            answer = ["My boats.json"]
        elif path == "/api/userdata/workflows%2FMy%20boats.json":
            answer = SAVED
        elif path == "/jopa/apps/" + APP.name and APP.exists():
            answer = json.loads(APP.read_text("utf-8"))
        self.send_response(404 if answer is None else 200)
        self.end_headers()
        self.wfile.write(json.dumps(answer).encode())


def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), MockComfy)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def run(*args):
        done = subprocess.run([sys.executable, ROOT / "jopa.py", *args, "--url", f"http://127.0.0.1:{server.server_port}"],
                              capture_output=True, text=True, encoding="utf-8")
        return done.returncode, done.stdout + done.stderr

    try:
        assert "My boats.json" in run()[1]
        code, text = run("my boats", "--title", "Jopa command test")
        # "Upscale" is not installed here, and it does not need to be while it is bypassed.
        assert code == 0 and "READY  " in text and "/jopa/?app=jopa-command-test" in text, text
        app = json.loads(APP.read_text("utf-8"))
        graph = app["workflow"]
        assert set(graph) == {"1", "3:1", "3:2", "3:3", "4"}, graph
        assert graph["1"]["inputs"]["ckpt_name"] == "sd\\model.safetensors"
        assert graph["3:1"]["inputs"]["text"] == "a red boat"
        sampler = graph["3:3"]["inputs"]
        assert sampler["model"] == ["1", 0] and sampler["positive"] == ["3:1", 0] and sampler["negative"] == ["3:2", 0]
        assert sampler["steps"] == 20 and sampler["size"] == "custom" and sampler["size.width"] == 768
        assert sampler["seed"] < 2 ** 53
        assert graph["4"]["inputs"]["images"] == ["3:3", 0]
        assert [f["label"] for f in app["fields"]] == ["Prompt", "Negative prompt", "Seed", "Steps"], app["fields"]

        assert run("my boats", "--fields", "3:3.steps=Quality", "--title", "Jopa command test")[0] == 0
        assert json.loads(APP.read_text("utf-8"))["fields"] == [{"id": "3:3", "key": "steps", "kind": "number", "label": "Quality"}]

        SAVED["nodes"][5]["mode"] = 0
        code, text = run("my boats")
        assert code == 1 and "NOT READY" in text and "Upscale" in text, text
        assert run("nothing like that")[0] == 1
    finally:
        APP.unlink(missing_ok=True)
        server.shutdown()
    print("PASS: saved workflow lookup, subgraph, reroute, bypass, dynamic inputs, model path repair, chosen controls and missing nodes")


if __name__ == "__main__":
    main()

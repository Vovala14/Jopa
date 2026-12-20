"""Browser integration test with a simulated ComfyUI server.

pip install playwright && playwright install chromium
python tests/local-addons.py  # set CHROMIUM to use a system Chromium
No models, external services or GPU required.
"""
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
LORAS = ["look.safetensors", "texture.safetensors"]
MODELS = ["qwen.safetensors", "z-image.safetensors", "krea.safetensors"]
QUEUED = []
SPECS = {
    "LoraLoader": {},
    "LoraLoaderModelOnly": {"input": {"required": {"lora_name": [LORAS]}}},
    "UNETLoader": {"input": {"required": {"unet_name": [MODELS]}}},
}


class MockComfy(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def respond(self, status, payload, kind="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.end_headers()
        self.wfile.write(payload if isinstance(payload, bytes) else json.dumps(payload).encode())

    def do_GET(self):
        path = self.path
        if path.startswith("/jopa/"):
            assets = {"": "comfyui/index.html", "local.js": "comfyui/local.js", "local.css": "comfyui/local.css",
                      "character-tags.js": "character-tags.js", "appearance.js": "appearance.js", "appearance.css": "appearance.css", "styles.css": "styles.css",
                      "assets/jopa-mark.svg": "assets/jopa-mark.svg"}
            filename = assets.get(path.removeprefix("/jopa/"))
            if filename:
                ext = Path(filename).suffix
                return self.respond(200, (ROOT / filename).read_bytes(),
                                    {".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml"}[ext])
        if path == "/api/system_stats":
            return self.respond(200, {})
        if path == "/api/models/checkpoints":
            return self.respond(200, ["sdxl.safetensors"])
        if path == "/api/models/loras":
            return self.respond(200, LORAS)
        if path.startswith("/api/object_info/"):
            node = path.rsplit("/", 1)[-1]
            return self.respond(200, {node: SPECS[node]} if node in SPECS else {})
        if path.startswith("/api/history/"):
            prompt_id = path.rsplit("/", 1)[-1]
            graph = QUEUED[int(prompt_id) - 1]
            if graph.get("3", {}).get("inputs", {}).get("text") == "ERROR_FIXTURE":
                return self.respond(200, {prompt_id: {"status": {"status_str": "error"}}})
            outputs = {"output": {"videos": [{"filename":"test.mp4","type":"output"}],
                                  "images": [{"filename":"poster.png","type":"output"}]}} if "silent" in graph else {}
            return self.respond(200, {prompt_id: {"status": {"status_str": "success"}, "outputs": outputs}})
        return self.respond(404, {})

    def do_POST(self):
        assert self.path == "/api/prompt"
        QUEUED.append(json.loads(self.rfile.read(int(self.headers["Content-Length"])))["prompt"])
        self.respond(200, {"prompt_id": str(len(QUEUED))})


def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), MockComfy)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM"), args=["--no-sandbox"])
            page = browser.new_page(viewport={"width": 390, "height": 844})
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{server.server_port}/jopa/")
            expect(page.locator("#batch-image summary")).to_be_visible()
            expect(page.locator("#batch-run")).to_be_disabled()
            page.select_option("#checkpoint", "sdxl.safetensors")
            page.evaluate("""() => new Promise((resolve, reject) => {
              const request = indexedDB.open('jopa-character-studio', 1);
              request.onsuccess = () => {
                const tx = request.result.transaction('characters', 'readwrite');
                tx.objectStore('characters').put({id:'fixture', tag:'@fixture', name:'Fenn', brief:'a blue scarf'});
                tx.oncomplete = resolve;
                tx.onerror = reject;
              };
              request.onerror = reject;
            })""")
            page.fill("#text-prompt", "A still life with @fixture and @other")
            expect(page.locator("#tag-status")).to_contain_text("Briefs found: @fixture")
            page.click("#addons summary")
            page.click("#add-lora")
            page.locator(".lora-row select").nth(0).select_option(LORAS[0])
            page.locator(".lora-row input").nth(0).fill("0.75")
            page.locator(".lora-row input").nth(1).fill("0.3")
            page.click("#add-lora")
            page.locator(".lora-row select").nth(1).select_option(LORAS[1])
            page.locator(".lora-row input").nth(2).fill("0")
            page.locator(".lora-row input").nth(3).fill("0")
            page.click("#run")
            expect(page.locator("#status")).to_contain_text("Finished")
            graph = QUEUED[-1]
            assert graph["2"]["inputs"]["text"] == "A still life with Fenn: a blue scarf and @other"
            assert graph["2"]["inputs"]["clip"] == ["jopa_lora_1", 1]
            assert graph["5"]["inputs"]["model"] == ["jopa_lora_1", 0]
            assert graph["6"]["inputs"]["vae"] == ["1", 2]
            assert graph["jopa_lora_1"]["inputs"] == {
                "model": ["1", 0], "clip": ["1", 1], "lora_name": LORAS[0], "strength_model": .75, "strength_clip": .3
            }
            assert "jopa_lora_2" not in graph

            page.select_option("#mode", "custom")
            imported = {
                "1": {"class_type": "UNETLoader", "inputs": {"unet_name": MODELS[0]}},
                "2": {"class_type": "LoraLoaderModelOnly", "inputs": {
                    "model": ["1", 0], "lora_name": LORAS[0], "strength_model": 1}},
                "3": {"class_type": "KSampler", "inputs": {"model": ["2", 0], "seed": 42}},
                "jopa_lora_1": {"class_type": "TestFixture", "inputs": {}},
            }
            page.locator("#workflow").set_input_files({"name": "workflow.json", "mimeType": "application/json",
                                                      "buffer": json.dumps(imported).encode()})
            expect(page.locator("#workflow-status")).to_contain_text("4 nodes")
            page.get_by_label("UNETLoader · unet_name (#1)", exact=True).first.check()
            page.locator("#custom-controls select").first.select_option(MODELS[2])
            page.get_by_label("LoraLoaderModelOnly · strength_model (#2)", exact=True).first.check()
            page.locator("#custom-controls input[type=number]").fill("0.55")
            page.click("#add-lora")
            page.locator(".lora-row select").select_option(LORAS[1])
            expect(page.locator(".lora-row").get_by_text("Text encoder strength")).to_be_hidden()
            page.locator(".lora-row input").first.fill("-0.25")
            page.click("#run")
            expect(page.locator("#status")).to_contain_text("Finished")
            graph = QUEUED[-1]
            assert graph["1"]["inputs"]["unet_name"] == MODELS[2]
            assert graph["2"]["inputs"]["model"] == ["jopa_lora_2", 0]
            assert graph["2"]["inputs"]["strength_model"] == .55
            assert graph["3"]["inputs"] == imported["3"]["inputs"]
            assert "clip" not in graph["jopa_lora_2"]["inputs"]
            assert graph["jopa_lora_2"]["inputs"]["strength_model"] == -.25
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

            prompts = ["A silver bicycle", "A blue bicycle"]
            page.locator("#batch-image summary").click()
            expect(page.locator("#batch-run")).to_be_disabled()
            workflow = {
                "2": {"class_type": "CLIPTextEncode", "inputs": {"text": "not modified"},
                      "_meta": {"title": "Negative prompt"}},
                "3": {"class_type": "CLIPTextEncode", "inputs": {"text": "original"},
                      "_meta": {"title": "Positive prompt"}},
                "4": {"class_type": "KSampler", "inputs": {"steps": 12, "seed": 43}},
            }
            page.locator("#workflow").set_input_files({"name": "batch-test.json", "mimeType": "application/json",
                                                      "buffer": json.dumps(workflow).encode()})
            expect(page.locator("#workflow-status")).to_contain_text("3 nodes")
            page.locator("#mapping label").filter(has_text="steps").locator("input").check()
            page.locator("#custom-controls input[type=number]").fill("16")
            first = len(QUEUED)
            page.fill("#batch-prompts", "{}")
            page.click("#batch-run")
            expect(page.locator("#status")).to_contain_text("1 to 50")
            assert len(QUEUED) == first
            page.locator("#batch-file").set_input_files({"name":"prompts.json", "mimeType":"application/json",
                                                        "buffer": json.dumps(prompts).encode()})
            expect(page.locator("#status")).to_contain_text("Loaded 2")
            page.click("#batch-run")
            expect(page.locator("#status")).to_contain_text("Batch finished. 2 of 2")
            assert len(QUEUED) == first + 2
            assert [g["3"]["inputs"]["text"] for g in QUEUED[first:]] == prompts
            assert all(g["2"] == workflow["2"] and g["4"]["inputs"] == {"steps":16,"seed":43}
                       for g in QUEUED[first:])
            page.fill("#batch-prompts", '["ERROR_FIXTURE","should not queue"]')
            page.click("#batch-run")
            expect(page.locator("#status")).to_contain_text("Batch stopped after 0 of 2")
            assert len(QUEUED) == first + 3

            page.locator("#silent-video summary").click()
            page.check("#silent-enabled")
            expect(page.locator("#run")).to_be_disabled()
            video = {
                "silent": {"class_type": "VideoFixture", "inputs": {
                    "generate_audio": True, "unrelated_switch": True, "frame_rate": 12}},
                "args": {"class_type": "CLIPTextEncode", "inputs": {"text": "make a clip"}}
            }
            page.locator("#workflow").set_input_files({"name":"video.json","mimeType":"application/json",
                                                       "buffer":json.dumps(video).encode()})
            expect(page.locator("#workflow-status")).to_contain_text("2 nodes")
            expect(page.locator("#silent-audio option").nth(2)).to_contain_text("generate_audio")
            page.locator("#silent-audio").select_option(index=2)
            expect(page.locator("#run")).to_be_disabled()
            page.select_option("#silent-value","false")
            expect(page.locator("#batch-run")).to_be_disabled()
            page.click("#run")
            expect(page.locator("#status")).to_contain_text("1 output ready")
            expect(page.locator("#results a")).to_have_text("Download test.mp4")
            assert QUEUED[-1]["silent"]["inputs"] == {
                "generate_audio": False, "unrelated_switch": True, "frame_rate": 12}
            page.select_option("#silent-audio","none")
            page.click("#run")
            expect(page.locator("#status")).to_contain_text("1 output ready")
            assert QUEUED[-1]["silent"]["inputs"] == video["silent"]["inputs"]
            page.uncheck("#silent-enabled")
            expect(page.locator("#run")).to_have_text("Queue on ComfyUI")
            assert not errors, errors
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    print("PASS: mobile layout, starter LoRAs, zero bypass, imported models, fractional edits, seed retention, model-only LoRAs, imported Batch Image and Silent Video mapping")


if __name__ == "__main__":
    main()

"""Check the public demo at its project URL layout using desktop and phone sizes."""
import base64
import functools
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class Pages(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        if not self.path.startswith("/Jopa/"):
            self.send_error(404)
            return
        self.path = self.path[len("/Jopa"):]
        super().do_GET()


def smoke():
    server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Pages, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}/Jopa/"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM"), args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
            for width in [360, 1280]:
                page = browser.new_page(viewport={"width": width, "height": 900})
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.on("response", lambda response: errors.append(response.url) if response.status >= 400 else None)
                page.goto(base)
                nav = page.get_by_role("navigation", name="Workspace")
                expect(nav.get_by_role("link", name="Saved outputs", exact=True)).to_be_visible()
                expect(page.get_by_role("heading", name="Studio", exact=True)).to_be_visible()
                page.get_by_text("Appearance", exact=True).click()
                page.locator('[data-appearance="accent"]').select_option("mint")
                for name in ["Character Studio", "GLB Creation", "Mesh to Video", "Collection"]:
                    nav.get_by_role("link", name=name, exact=True).click()
                    expect(page.get_by_role("heading", name=name, exact=True)).to_be_visible()
                    expect(nav.get_by_role("link", name=name, exact=True)).to_have_attribute("aria-current", "page")
                    expect(page.locator("html")).to_have_attribute("data-accent", "mint")
                    assert page.evaluate("document.documentElement.scrollWidth === innerWidth"), (width, name)
                    assert page.evaluate("getComputedStyle(document.body).backgroundColor === 'rgb(19, 19, 19)'")
                    if name == "Character Studio":
                        expect(page.get_by_role("button", name="Render selected view")).to_be_disabled()
                        page.locator("#name").fill("Fenn")
                        page.locator("#tag").fill("@fenn")
                        page.locator("#brief").fill("Blue scarf")
                        page.get_by_role("button", name="Save character", exact=True).click()
                        expect(page.get_by_role("status")).to_contain_text("Character saved in this browser.")
                    if name == "GLB Creation":
                        expect(page.get_by_role("button", name="Generate GLB")).to_be_disabled()
                        page.locator("#glb-mode").select_option("refine")
                        expect(page.locator("#glb-file")).to_be_visible()
                        expect(page.get_by_role("button", name="Refine GLB")).to_be_disabled()
                        page.locator("#glb-file").set_input_files({"name": "invalid.glb", "mimeType": "model/gltf-binary", "buffer": b"invalid"})
                        expect(page.locator("#glb-file-note")).to_have_text("Choose a valid GLB v2 file.")
                        png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XSHsAAAAASUVORK5CYII=")
                        page.locator("#glb-reference").set_input_files({"name": "fixture.png", "mimeType": "image/png", "buffer": png})
                        expect(page.locator("#glb-preview")).to_be_visible()
                        expect(page.locator("#glb-reference-note")).to_contain_text("fixture.png")
                    if name == "Mesh to Video":
                        expect(page.locator("#viewport canvas")).to_be_visible()
                        expect(page.get_by_role("button", name="Render video")).to_be_disabled()
                    if name == "Collection":
                        expect(page.get_by_role("status")).to_contain_text("Nothing saved")
                nav.get_by_role("link", name="Studio", exact=True).click()
                expect(page.get_by_role("heading", name="Studio", exact=True)).to_be_visible()
                page.locator("#prompt").fill("@fenn steps into frame")
                expect(page.locator("#tag-status")).to_contain_text("Briefs found: @fenn")
                page.get_by_text("Optional LoRAs", exact=True).click()
                page.get_by_role("button", name="Add LoRA", exact=True).click()
                page.get_by_label("LoRA name").fill("Example look")
                page.get_by_label("Strength", exact=True).fill("1.35")
                expect(page.get_by_label("Strength", exact=True)).to_have_value("1.35")
                assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
                page.get_by_role("button", name="Remove LoRA").click()
                requests = []
                page.on("request", lambda req: requests.append(req.url))
                tools = page.locator("#studio-tools")
                for name, path in [
                    ("Character Studio", "character-studio"),
                    ("GLB Creation", "glb-creation"),
                    ("Mesh to Video", "mesh-to-video"),
                    ("Saved outputs", "collection"),
                ]:
                    expect(tools.get_by_role("link", name=name)).to_have_attribute("href", f"addons/{path}/")
                tools.get_by_role("button", name="Batch Image").click()
                expect(page.locator("#demo-batch-panel")).to_have_attribute("open", "")
                page.locator("#demo-batch-text").fill("invalid")
                page.get_by_role("button", name="Preview image batch").click()
                expect(page.locator("#toast")).to_contain_text("JSON array")
                page.locator("#demo-batch-file").set_input_files({
                    "name": "prompts.json", "mimeType": "application/json",
                    "buffer": b'["An arch","A train station"]'})
                expect(page.locator("#toast")).to_contain_text("Loaded 2 prompts")
                page.get_by_role("button", name="Preview image batch").click()
                cards = page.locator("#demo-batch-cards article")
                expect(cards).to_have_count(2)
                expect(cards.nth(1)).to_contain_text("A train station")
                tools.get_by_role("button", name="Silent Video").click()
                page.get_by_role("button", name="Preview silent sample").click()
                expect(page.locator("#preview-video")).to_be_visible()
                expect(page.locator("#preview-meta")).to_contain_text("SILENT SAMPLE")
                expect(page.locator("#download")).to_have_attribute("href","assets/red-horizon.mp4")
                assert all(req.startswith(base) and "/api/" not in req for req in requests), requests
                assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
                assert not errors, errors
                page.close()
            browser.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    smoke()
    print("PASS: demo sidebar and add-on navigation, shared appearance, responsive layout, WebGL and sample-only Batch Image and Silent Video.")

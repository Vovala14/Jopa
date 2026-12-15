"""No-model browser smoke test: python tests/studio-collection.py (requires Playwright)."""
import importlib.util
import mimetypes
import os
import sys
import threading
import types
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
class Routes:
    def get(self, _):
        return lambda function: function
sys.modules["aiohttp"] = types.SimpleNamespace(web=types.SimpleNamespace())
sys.modules["server"] = types.SimpleNamespace(PromptServer=types.SimpleNamespace(instance=types.SimpleNamespace(routes=Routes())))
spec = importlib.util.spec_from_file_location("jopa", ROOT / "__init__.py")
jopa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(jopa)

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        if self.path == "/object_info":
            data, mime = b"{}", "application/json"
        else:
            key = self.path.removeprefix("/jopa/")
            if not self.path.startswith("/jopa/") or key not in jopa._ASSETS:
                self.send_error(404)
                return
            file = ROOT / jopa._ASSETS[key]
            data = file.read_bytes()
            mime = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
            if file.suffix == ".mjs":
                mime = "text/javascript"
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.end_headers()
        self.wfile.write(data)

def smoke():
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}/jopa/"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM"))
            page = browser.new_page(viewport={"width": 390,"height": 844})
            page.goto(base)
            nav = page.get_by_role("navigation", name="Optional Jopa add-ons")
            expect(nav.get_by_role("link", name="Character Studio")).to_be_visible()
            expect(nav.get_by_role("link", name="Mesh to Video")).to_be_visible()
            nav.get_by_role("link", name="Collection").click()
            expect(page.get_by_role("status")).to_contain_text("Nothing saved")
            page.evaluate("""async () => {
               const {saveToCollection}=await import('../collection.mjs');
               const blob=await new Promise(r=>document.createElement('canvas').toBlob(r));
               await saveToCollection({blob, title:'Fixture image', kind:'image', filename:'fixture.png', source:'Character Studio'});
               const unsupported = await saveToCollection({blob:new Blob(['<svg/>'],{type:'image/svg+xml'}),kind:'image'})
                 .then(()=>false,()=>true);
               if(!unsupported) throw new Error('Unexpected SVG acceptance');
               const c=document.createElement('canvas'); c.width=c.height=20;
               const ctx=c.getContext('2d'); ctx.fillRect(0,0,4,4);
               const stream=c.captureStream(20), recorder=new MediaRecorder(stream);
               const blobs=[];
               recorder.ondataavailable=(e)=>blobs.push(e.data);
               const stop=new Promise(r=>recorder.onstop=r);
               recorder.start();ctx.fillRect(2,2,8,8);
               await new Promise(r=>setTimeout(r,180)); recorder.stop();await stop;
               stream.getTracks().forEach(t=>t.stop());
               await saveToCollection({blob:new Blob(blobs,{type:'video/webm'}), title:'Fixture video',kind:'video',filename:'fixture.webm',source:'Mesh to Video'});
            }""")
            page.reload()
            expect(page.get_by_role("status")).to_have_text("2 saved")
            expect(page.locator("video[controls]")).to_have_count(1)
            with page.expect_download() as download:
                page.get_by_role("article").filter(has_text="Fixture video").get_by_role("link",name="Download").click()
            assert download.value.suggested_filename=="fixture.webm"
            page.get_by_role("article").filter(has_text="Fixture image").get_by_role("button",name="Remove").click()
            expect(page.get_by_role("status")).to_have_text("1 saved")
            page.reload()
            expect(page.get_by_role("status")).to_have_text("1 saved")
            assert page.request.get(base+"../jopa/not-allowed.txt").status==404
            browser.close()
    finally:
        server.shutdown()
        server.server_close()

if __name__=="__main__":
    smoke()
    print("PASS: add-on discovery, empty/saved collection, video preview, download, persistent removal and route allowlist.")

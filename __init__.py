"""Mount the optional Jopa UI in ComfyUI without installing models or nodes."""
from pathlib import Path

from aiohttp import web
from server import PromptServer

_ROOT = Path(__file__).resolve().parent
_ASSETS = {
    "": "comfyui/index.html",
    "styles.css": "styles.css",
    "local.css": "comfyui/local.css",
    "appearance.css": "appearance.css",
    "appearance.js": "appearance.js",
    "local.js": "comfyui/local.js",
    "assets/jopa-mark.svg": "assets/jopa-mark.svg",
}

routes = PromptServer.instance.routes


@routes.get("/jopa")
async def _redirect(request):
    raise web.HTTPFound("/jopa/")


@routes.get("/jopa/{asset:.*}")
async def _file(request):
    asset = _ASSETS.get(request.match_info["asset"])
    if asset is None:
        raise web.HTTPNotFound()
    return web.FileResponse(_ROOT / asset)


NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}

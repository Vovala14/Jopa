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
    "character-tags.js": "character-tags.js",
    "local.js": "comfyui/local.js",
    "assets/jopa-mark.svg": "assets/jopa-mark.svg",
    "addons/": "addons/index.html",
    "addons/index.html": "addons/index.html",
    "addons/studio-shell.css": "addons/studio-shell.css",
    "addons/glb-creation/": "addons/glb-creation/index.html",
    "addons/glb-creation/index.html": "addons/glb-creation/index.html",
    "addons/glb-creation/studio.mjs": "addons/glb-creation/studio.mjs",
    "addons/character-studio/": "addons/character-studio/index.html",
    "addons/character-studio/index.html": "addons/character-studio/index.html",
    "addons/character-studio/studio.mjs": "addons/character-studio/studio.mjs",
    "addons/character-studio/studio.css": "addons/character-studio/studio.css",
    "addons/mesh-to-video/": "addons/mesh-to-video/index.html",
    "addons/mesh-to-video/index.html": "addons/mesh-to-video/index.html",
    "addons/mesh-to-video/studio.mjs": "addons/mesh-to-video/studio.mjs",
    "addons/mesh-to-video/style.css": "addons/mesh-to-video/style.css",
    "addons/mesh-to-video/vendor/three/build/three.module.js": "addons/mesh-to-video/vendor/three/build/three.module.js",
    "addons/mesh-to-video/vendor/three/build/three.core.js": "addons/mesh-to-video/vendor/three/build/three.core.js",
    "addons/mesh-to-video/vendor/three/addons/loaders/GLTFLoader.js": "addons/mesh-to-video/vendor/three/addons/loaders/GLTFLoader.js",
    "addons/mesh-to-video/vendor/three/addons/utils/BufferGeometryUtils.js": "addons/mesh-to-video/vendor/three/addons/utils/BufferGeometryUtils.js",
    "addons/mesh-to-video/vendor/three/LICENSE": "addons/mesh-to-video/vendor/three/LICENSE",
    "addons/collection.mjs": "addons/collection.mjs",
    "addons/collection/": "addons/collection/index.html",
    "addons/collection/index.html": "addons/collection/index.html",
    "addons/collection/collection.css": "addons/collection/collection.css",
    "addons/collection/collection-page.mjs": "addons/collection/collection-page.mjs",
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

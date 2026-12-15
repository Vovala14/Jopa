# Mesh to Video

Open this add-on from the Jopa Add-ons page. Serve Jopa over HTTP or HTTPS, not as local files. A compatible browser with WebGL2 loads Three.js 0.180.0 (MIT) from the bundled MIT-licensed distribution. The add-on makes no CDN requests. GLBs are loaded in memory, are not persisted, and should be exported without Draco/Meshopt/Basis compression or external resources.

1. Add one to three GLBs (up to 25 MiB each). Use the position, size, facing, camera, and background controls. Preview either anchor or download its PNG.
2. Open the add-on from your own ComfyUI server and import an API-format video graph. It must provide one standard LoadImage for the opening image, and a second if using a closing image. Map an editable positive text field if you plan to change the prompt. Connect those nodes to your video model's conditioning inputs in ComfyUI.
3. Render. ComfyUI receives 640x480 PNG anchors and the mapped graph. Video output nodes must expose an MP4 or WebM in ComfyUI history and /view. Use Check last job after a page reload. Save to Collection is optional and browser-local.

No weights, reference assets, render service, or rigs are included. This is image-conditioned video, not mesh animation. A model can drift between frames. Install your own workflow nodes and assets, in your own trusted ComfyUI installation. Model licensing and hardware limits depend on your chosen workflow.

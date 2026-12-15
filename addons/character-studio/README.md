# Character Studio

Install public Jopa under ComfyUI custom nodes per [the Jopa guide](../../COMFYUI.md). Restart ComfyUI, open its Jopa page, then choose **Character Studio**. The GitHub Pages preview can organize prompts and uploaded masters; it does not start a remote render.

1. Give the character a name, an optional local tag, and a brief.
2. Upload a PNG, JPEG or WebP master. To generate one instead, import a trusted, working text-to-image ComfyUI graph exported in API format. Select its positive prompt input, choose **Master · full body front**, and render. When no master exists, the first result becomes the master. **Use as master** explicitly replaces an existing one.
3. For identity-guided angles, import a tested reference-edit graph in API format, choose its positive prompt field and intended **LoadImage** node, then pick a view. The selected master is uploaded only to the same ComfyUI server, when you render.
4. **Save character** keeps the master and brief in this browser. **Save to Collection** keeps images in the shared browser-local Jopa collection. **Export character JSON** downloads a personal backup including the master; do not share that export unless you want to share the image.

The add-on ships no models, custom nodes, workflows with embedded weights, characters, or backend credentials. It supports standard ComfyUI image outputs. Tags are local labels; consistency depends on the reference and workflow. The public and ComfyUI-hosted pages use separate origins and separate browser storage.

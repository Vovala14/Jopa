<img src="assets/jopa-mark.svg" width="72" height="72" alt="Jopa logo">

# Jopa

[Use this template](https://github.com/Vovala14/Jopa/generate) · [Try the live demo](https://vovala14.github.io/Jopa/)

Jopa is a free frontend template for an image and video creation studio. The static demo has no build step, dependencies, or accounts and shows bundled sample media. An optional add-on can connect Jopa to an existing local ComfyUI server; no model engines are included.

## Ask your AI agent for a GUI

Have a ComfyUI workflow? Paste this to the agent on your computer:

```text
Make a GUI for my ComfyUI workflow with Jopa. Follow https://github.com/Vovala14/Jopa/blob/main/AGENTS.md
```

Or do it yourself. With [Jopa in `custom_nodes`](COMFYUI.md) and ComfyUI running:

```bash
python ComfyUI/custom_nodes/Jopa/jopa.py my-workflow.json
```

You get a page with only that workflow's controls: prompt, images, size, seed and so on. It takes a normal saved workflow, an API export, a picture ComfyUI made, or `last` for whatever you ran most recently. No models are included and nothing leaves your computer.

If your agent supports skills, copy [`skills/comfyui-gui`](skills/comfyui-gui) to its skills folder (for Claude Code, `~/.claude/skills/`). Then "make a GUI for my ComfyUI workflow" is enough.

## Make it yours

1. Click **Use this template** on GitHub, then **Create a new repository**. You can also [download the ZIP](https://github.com/Vovala14/Jopa/archive/refs/heads/main.zip).
2. Open `index.html` in a desktop browser. For a local HTTP preview, run `python -m http.server 4173` from the project directory and open `http://localhost:4173`.
3. Edit `index.html` for the layout and branding, `styles.css` for the look, and `app.js` for prompts, presets, and interactions. Replace the sample media in `assets/` as needed.

To host your copy on GitHub Pages, open your new repo's **Settings → Pages**. Choose **Deploy from a branch**, then select your default branch and **/ (root)**. The app uses relative asset paths, so it works under your repository's Pages URL.

## Run it with local ComfyUI

The optional [ComfyUI setup](COMFYUI.md) adds a real local studio: copy Jopa into `custom_nodes`, restart ComfyUI, then open `/jopa/` on the same server. Use an installed checkpoint or import an API workflow. The public demo still runs on bundled sample media.

Batch Image runs a JSON list of prompts through your own imported image workflow. [Batch setup](COMFYUI.md#batch-image-with-your-own-workflow). Silent Video can use an imported video workflow with its audio disabled. [Silent Video setup](COMFYUI.md#silent-video-with-your-own-workflow).

## Optional studio add-ons

After installing the [local ComfyUI add-on](COMFYUI.md), open **Optional add-ons** at `/jopa/`:

- **Character Studio:** create a character, upload or render a master image, then reuse it in your own reference-enabled workflow to generate other angles.
- **GLB Creation (UI preview):** try the controls for creating or refining a mesh. It previews local files but does not generate a GLB.
- **Mesh to Video:** lay out up to three GLBs, capture the camera views as images, and send them to your own video workflow. The model receives image references, not the GLBs.
- **Collection:** save generated images and videos from both add-ons in your browser, then preview, download, or remove them.

These pages ship empty, without checkpoints, LoRAs, character packs, or meshes. They run on your ComfyUI server, not on GitHub Pages. The existing Studio and its demo still work separately. See the [setup and workflow mappings](COMFYUI.md#optional-studio-add-ons).

## What's included

The public demo includes image and video modes, reusable prompt presets, a local reference picker, sample playback and download, and a browser-local Collection. Prompts and references aren't sent anywhere. Aspect ratio changes the still preview crop; downloads use the bundled samples. The Studio tools panel links to the public 3D add-ons and showcases Batch Image and Silent Video with existing sample media only.

## License

[MIT](LICENSE). You can use, modify, and redistribute the template for free, including in commercial projects, as long as you keep the license and copyright notice.

**Appearance** offers Studio, Theater and Stack layouts, four accents, and
comfortable or compact spacing. Preferences are stored in your browser, with
a one-click reset. The optional [local ComfyUI setup](COMFYUI.md) adds a visible
workflow import, editable inputs, image upload, seed locking and optional LoRA
stacking with adjustable strengths. Bring a working API workflow for Qwen Image,
Z-Image, Krea 2, or another ComfyUI model family.

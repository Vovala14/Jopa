# Use Jopa with local ComfyUI

Jopa has two separate modes: the public GitHub Pages demo uses sample media, and the optional local add-on runs workflows in **your existing ComfyUI install**. The add-on does not install engines, models, or third-party nodes. You do not need to enable CORS, open a port, or change the official ComfyUI interface.

## Install in three steps

1. [Download the Jopa ZIP](https://github.com/Vovala14/Jopa/archive/refs/heads/main.zip), or download a copy from your own template repository.
2. Extract it, rename the extracted folder to `Jopa`, and put it in `ComfyUI/custom_nodes`. Check that the resulting path is `ComfyUI/custom_nodes/Jopa/__init__.py` (there should not be an extra nested folder).
3. Restart ComfyUI and open **[http://127.0.0.1:8188/jopa/](http://127.0.0.1:8188/jopa/)**. If ComfyUI uses another port, use that port instead. This is an extra page; the regular editor stays at the root address. Keep ComfyUI local unless you have separately configured safe remote access.

To remove it, remove only the `Jopa` folder from `custom_nodes`, then restart ComfyUI.

## Check the connection without a model

Click **Import workflow**, select `comfyui/test-workflow.json` from the extracted folder, and click **Queue on ComfyUI**. You should get a small coral square with a download link. This checks the connection without loading a checkpoint.

## Generate an image

Pick **Text to image**, select an installed **SD 1.5 or SDXL Base** checkpoint (use 512 × 512 for SD 1.5 or 1024 × 1024 for SDXL), enter a prompt, and click **Queue on ComfyUI**. Jopa lists all files in the checkpoint folder but cannot tell which ones are compatible with the starter graph. Other model families need their own workflow.

## Make a screen from a workflow with one command

With ComfyUI running, in the Jopa folder:

```bash
python jopa.py my-workflow.json
```

It prints the address of a page that has only that workflow's controls. The page is also linked under **Your screens** at `/jopa/`.

- A normal saved workflow works, so there is no need for an API export. So does a PNG that ComfyUI made, the name of a workflow saved in ComfyUI, or `last` for the most recent run.
- `--fields "6.text=Prompt,3.seed=Seed"` chooses the controls, `--list` shows every input, `--title` sets the name and `--test` runs it once.
- It says which nodes or model files are missing. It never downloads or installs anything.
- Seeds start unlocked on these pages, so each run gives a new result.
- Some nodes keep their settings in their own format, or only work inside ComfyUI's editor (3D viewer, webcam, microphone). For the first kind, run the workflow once in ComfyUI and use `last`. The second kind can't have a page.
- Pages are saved in Jopa's `apps` folder. Delete a file there to remove its page. Keep the folder if you reinstall Jopa.

## Import a workflow in the browser

1. Open a workflow that already runs in ComfyUI, then export **API format** JSON. Depending on frontend version, look for **Export (API)** or enable developer options to reveal **Save (API Format)**. A normal workflow JSON is not accepted here; use the command above for it.
2. In Jopa, click **Import workflow** and select that JSON. Only import workflows you trust. Select the fields you want to edit, or clear all selections to keep the original inputs.
3. Queue the workflow. Include a save or preview output node if you want results in Jopa. Standard ComfyUI image outputs work through the server's history and view endpoints. Video depends on the workflow and browser: Jopa recognizes common file outputs reported under `gifs` or `videos`, but doesn't ship a video workflow or model. Files not previewed remain in ComfyUI's normal output folder.

If Jopa can't find a model or node, run the workflow in ComfyUI first to see what's missing. If `/jopa/` gives a 404, check that `__init__.py` is directly inside `custom_nodes/Jopa`, restart ComfyUI, and check its console for import errors.

### Qwen Image, Z-Image, Krea 2 and other model families

Use the ComfyUI guides for [Qwen Image](https://docs.comfy.org/tutorials/image/qwen/qwen-image),
[Z-Image](https://docs.comfy.org/tutorials/image/z-image/z-image-turbo), or
[Krea 2 RAW and Turbo](https://blog.comfy.org/p/krea-2-open-source-models-are-now).
Open the template in your own ComfyUI and install the model files and nodes it
requires, then export it in API format and import it into Jopa. These families
use different pipelines and are not interchangeable in the SD 1.5 / SDXL starter.

**Choose editable inputs** can show installed model, text encoder, VAE and LoRA
choices for compatible loader nodes. ComfyUI supplies the options. A listed file
is not necessarily compatible: only swap components that match the workflow's
model family, architecture and loader. With custom nodes that don't advertise
options, set the model in ComfyUI before export.

### Add optional LoRAs

Open **Optional LoRAs**, click **Add LoRA**, and choose from the LoRAs installed
in ComfyUI. You can add up to eight, applied in listed order. Start with a weight
near the LoRA author's recommendation, or try 0.7. Zero disables that part of a
LoRA. Negative and fractional values are allowed, from -10 to 10. The starter
has separate model and text encoder strengths.

For an imported workflow, select a supported model loader. Jopa adds LoRAs after
that loader on the queued copy, without modifying the exported JSON. For
standalone diffusion loaders, **Model strength** is available but the text
encoder is left alone. If the graph already includes LoRA nodes, you can edit
their exposed file and strength inputs instead of stacking additional copies.
For other loader types, add the LoRA in ComfyUI and re-export. The public demo
does not run LoRAs or download models.

### Customize the local studio

Use **Appearance** to choose Studio (controls left), Theater (preview left), or
Stack (one column), and set the accent and density. These settings stay in your
browser. Narrow screens use one column.

**Import workflow** is visible next to the workflow selector. After importing
an API-format JSON, expand **Choose editable inputs** to select prompt text,
numbers (such as steps or CFG), toggles, seeds, and images on standard
`LoadImage` nodes. Clear all selections to run the exported inputs as-is.
Node links and unsupported widgets are never exposed or changed. Uploaded
images are sent to the connected local ComfyUI server only when queued.

**Lock seed** keeps the displayed value when you change the prompt. Use
**Roll** to choose and lock a new seed. On API workflow import, detected
`seed` and `noise_seed` inputs appear automatically and start locked to their
exported values. Uncheck a field under **Choose editable inputs** to leave its
exported value untouched. The built-in starter starts unlocked and rerolls on
queue until you lock, type, or roll a seed. The public demo shows the controls
with sample media; only local ComfyUI uses the seed for generation. Supported seeds are
integers from 0 to 9,007,199,254,740,991. If a workflow uses a larger number,
change it in ComfyUI before exporting so Jopa does not silently round it.


## Batch Image with your own workflow

Import an API-format **image** workflow in the local Studio, then open **Batch Image**. Select the workflow input that should receive each prompt. Set shared options such as sampling, resolution and model using the editable workflow fields. For an editable seed, leave it locked to reuse it across prompts or unlock it to roll a seed per image.

Paste a JSON array or import a JSON file containing the same format:

```json
["A red bicycle in the rain", "A blue bicycle beside a window"]
```

Select **Queue image batch** to run up to 50 prompts sequentially. Completed image previews accumulate. **Stop after current image** keeps the current job and does not queue the remaining prompts. To save the files permanently, set a Save Image node and output path in your own workflow. Batch Image adds no bundled generation workflow or model.

## Silent Video with your own workflow

Import your own API-format video workflow in the local Studio. Open **Silent Video** and check **Queue as Silent Video**. Choose **My workflow already generates video without audio**, or select the workflow's audio switch and set whichever value disables sound (for example, false for Generate Audio, true for Disable Audio). Set prompt, images, duration and other available settings from the imported workflow's editable inputs.

Jopa only changes the boolean switch you choose and previews video outputs. Use a workflow that saves video and does not generate or mux audio. A switch that only mutes a preview does not remove audio from the downloaded file. Jopa neither strips audio nor bundles a video workflow or model.

## Optional studio add-ons

Open the add-ons from the local studio at `/jopa/`. There are no checkpoints or
models included. First get your own workflow working in ComfyUI, then export it
in API format. Import only workflows you trust. Use a workflow that saves its
output and change model-specific settings in ComfyUI before exporting.

### Character Studio

Create a character and upload a clean master image, or import a text-to-image
workflow and map its positive prompt to render a master. For new views,
use an image-edit workflow that accepts a reference: map its `LoadImage`
input to the master and choose a view prompt. A text-only graph cannot
preserve identity from a reference; even edit workflows can drift.

### Mesh to Video

Load up to three self-contained GLBs. Set the opening camera angle and, if
your video workflow takes an end frame, set the closing angle. Import its
API export, map the starting image and prompt, and map the ending image
only if your graph supports it. Jopa renders the reference images locally
from the viewport. Your video workflow receives these images, not the
meshes. The output is a generated video (not a rigged 3D animation), and
it can change appearance, geometry, or motion between the reference frames.
Keep both the GLBs and workflow files local. Use embedded mesh textures;
files that rely on external assets are not portable.

### Collection

Use **Save to Collection** on a result. The add-ons share one collection in
this browser, scoped to the original ComfyUI URL; changing host, port, or
browser profile changes storage. It does not sync devices. Download important
files for backup. Deleting a Collection copy does not delete the corresponding
output in ComfyUI. The static demo's sample collection is separate.
### Reuse characters by tag

Save a character with a unique `@tag` in Character Studio, then type that tag in
the regular Jopa Studio prompt. The starter replaces it with the saved character
name and brief before queuing. In an imported workflow, expose the positive text
input and turn on tag expansion for that field. Unknown and duplicate tags are
flagged and left unchanged. Tags are browser-local, scoped to the ComfyUI URL;
they are not model tokens and do not guarantee face consistency. To supply the
actual master image, expose a compatible workflow's `LoadImage` input, then
select **Use a saved character master** on that input. The image is uploaded
to your ComfyUI server only when you queue. Leave the choice empty to keep
the workflow's original image or supply your own file.

The GitHub Pages demo shows tag lookup and LoRA strength controls without running
any model or uploading weights. To apply an actual LoRA, use the local Studio's
**Optional LoRAs** with an installed, compatible LoRA.
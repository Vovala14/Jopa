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

## Bring your own workflow

1. Open a workflow that already runs in ComfyUI, then export **API format** JSON. Depending on frontend version, look for **Export (API)** or enable developer options to reveal **Save (API Format)**. A normal workflow JSON is not accepted.
2. In Jopa, click **Import workflow** and select that JSON. Only import workflows you trust. Select the fields you want to edit, or clear all selections to keep the original inputs.
3. Queue the workflow. Include a save or preview output node if you want results in Jopa. Standard ComfyUI image outputs work through the server's history and view endpoints. Video depends on the workflow and browser: Jopa recognizes common file outputs reported under `gifs` or `videos`, but doesn't ship a video workflow or model. Files not previewed remain in ComfyUI's normal output folder.

If Jopa can't find a model or node, run the workflow in ComfyUI first to see what's missing. If `/jopa/` gives a 404, check that `__init__.py` is directly inside `custom_nodes/Jopa`, restart ComfyUI, and check its console for import errors.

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

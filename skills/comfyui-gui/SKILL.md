---
name: comfyui-gui
description: Make a GUI, app, web page or simple screen for a ComfyUI workflow. Use when the user wants an easier interface for a workflow in their local ComfyUI, with their prompt, image, seed and other controls.
---

Do not write a GUI. Jopa makes one from the workflow with one command.

1. If `ComfyUI/custom_nodes/Jopa` does not exist, run `git clone https://github.com/Vovala14/Jopa ComfyUI/custom_nodes/Jopa` with the user's own ComfyUI path.
2. With ComfyUI running, run `python ComfyUI/custom_nodes/Jopa/jopa.py "WORKFLOW"`. `WORKFLOW` is a workflow file, a PNG that ComfyUI made, the name of a workflow saved in ComfyUI, or `last`. Leave it out to list the saved ones.
3. The output ends with `READY` and the address to give the user, or `NOT READY` and what to do. Do that, then run it again.

The first time, ComfyUI needs one restart to load Jopa. Ask the user first, because a restart ends running jobs.

To change the controls, add `--fields "6.text=Prompt,3.seed=Seed"` (`--list` shows every input). `--title "Name"` sets the name. `--test` runs the workflow once and reports the files it made.

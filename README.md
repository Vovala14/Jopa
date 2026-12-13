# Stillframe Studio

[Try the GitHub Pages demo](https://vovala14.github.io/stillframe-studio/).

Stillframe is a frontend-only mock studio for an image or video workflow. It runs without a server, dependencies, accounts, or model engines. It is not connected to Omni, Qwen, LTX or any other inference service.

## Try it

Open `index.html` in a desktop browser, or run `python -m http.server 4173` in the extracted folder for a local HTTP preview. The separate `Stillframe-preview.html` is a single-file copy with all media embedded.

The studio includes mode-specific controls, reusable prompt presets, an optional local reference picker, sample playback and download, and a browser-local Collection. The default video is a four-second pan over bundled sample art. A prompt is never sent anywhere, and prompt or reference inputs do not drive real generation. The aspect ratio control changes the still preview crop; the download is the bundled sample.

Files: `index.html`, `styles.css`, `app.js`, and `assets/`. The original vector art is included in the source bundle. There is no build step.

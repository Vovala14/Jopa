const get = id => document.getElementById(id);
const mode = get('glb-mode'), glb = get('glb-file'), input = get('glb-reference');
const preview = get('glb-preview'), empty = get('glb-empty'), fileNote = get('glb-file-note');
const refNote = get('glb-reference-note');
const defaultNote = refNote.textContent;
let imageUrl;
function clearImage() {
  preview.hidden = true;
  empty.hidden = false;
  preview.removeAttribute('src');
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl = undefined;
}
mode.addEventListener('change', () => {
  const refine = mode.value === 'refine';
  get('starting-file').hidden = fileNote.hidden = !refine;
  get('glb-generate').textContent = refine ? 'Refine GLB' : 'Generate GLB';
});
input.addEventListener('change', () => {
  clearImage();
  const file = input.files[0];
  if (!file) { refNote.textContent = defaultNote; return; }
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 25 * 1024 * 1024) {
    refNote.textContent = 'Choose a PNG, JPEG, or WebP no larger than 25 MiB.';
    return;
  }
  const url = imageUrl = URL.createObjectURL(file);
  preview.src = url;
  preview.decode().then(() => {
    if (imageUrl !== url) return;
    preview.hidden = false;
    empty.hidden = true;
    refNote.textContent = file.name + ' · ' + preview.naturalWidth + ' × ' + preview.naturalHeight;
  }).catch(() => {
    if (imageUrl !== url) return;
    clearImage();
    refNote.textContent = 'This image could not be previewed.';
  });
});
glb.addEventListener('change', async () => {
  const file = glb.files[0];
  fileNote.textContent = '';
  if (!file) return;
  try {
    if (file.size < 20) throw new Error('Invalid file');
    const header = new DataView(await file.slice(0,12).arrayBuffer());
    if (header.getUint32(0,true) !== 0x46546c67 || header.getUint32(4,true) !== 2 || header.getUint32(8,true) !== file.size) throw new Error('Invalid header');
    if (glb.files[0] === file) fileNote.textContent = file.name + ' · GLB v2';
  } catch {
    if (glb.files[0] === file) fileNote.textContent = 'Choose a valid GLB v2 file.';
  }
});
window.addEventListener('pagehide', event => { if (!event.persisted) clearImage(); });

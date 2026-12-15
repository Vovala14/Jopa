import {listCollection, removeFromCollection} from '../collection.mjs';
const status = document.querySelector('#message');
const outputs = document.querySelector('#outputs');
const urls = new Set();
function tag(name, text) {
  const el = document.createElement(name);
  if (text !== undefined) el.textContent = text;
  return el;
}
function clearUrls() {
  for (const url of urls) URL.revokeObjectURL(url);
  urls.clear();
}
window.addEventListener('pagehide', e => { if (!e.persisted) clearUrls(); });
async function render() {
  try {
    const items = await listCollection();
    clearUrls();
    outputs.replaceChildren();
    status.textContent = items.length ? items.length + ' saved' : 'Nothing saved yet. Use Save to Collection on an image or video in either add-on.';
    for (const item of items) {
      const card = tag('article'); card.className = 'panel addon-card';
      const url = URL.createObjectURL(item.blob);
      urls.add(url);
      const preview = tag(item.kind === 'video' && !item.animatedImage ? 'video' : 'img');
      if (preview.tagName === 'VIDEO') { preview.controls = true; preview.playsInline = true; preview.preload = 'metadata'; }
      else { preview.alt = item.title; preview.loading = 'lazy'; }
      preview.src = url;
      const tools = tag('div'); tools.className = 'actions';
      const download = tag('a','Download'); download.className = 'addon-action'; download.href = url; download.download = item.filename;
      const remove = tag('button','Remove');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        remove.disabled = true;
        try { await removeFromCollection(item.id); await render(); }
        catch { status.textContent = 'Could not remove this item.'; remove.disabled = false; }
      });
      tools.append(download,remove);
      card.append(preview,tag('h2',item.title),tag('p',item.source),tools);
      outputs.append(card);
    }
  } catch { status.textContent = 'Collection storage is unavailable in this browser.'; }
}
render();

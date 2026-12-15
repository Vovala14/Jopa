import { saveToCollection } from '../collection.mjs';

const $ = id => document.getElementById(id);
const local = location.pathname.startsWith('/jopa/addons/character-studio/');
const views = {
  master: ['Master · full body front','Straight-on head-to-toe view, both shoes visible, neutral pose, plain background.'],
  face: ['Face · front','Close-up head and shoulders, straight-on, both eyes facing camera.'],
  threeQuarter: ['Face · three-quarter left','Show both eyes, head turned about 45 degrees to the left, not full profile.'],
  profile: ['Face · right profile','Head turned 90 degrees to the right, true side profile, only one eye visible.'],
  rear: ['Full body · rear','Head-to-toe back view, subject facing away, both shoes visible.'],
  smile: ['Face · smile','Close-up front view with a natural smile.'],
  outfit: ['Outfit details','Frame the existing outfit and accessories clearly, keeping colors and materials.'],
};
let graph, master, masterURL, rendering = false;
const setStatus = (value, error = false) => {
  $('status').textContent = value;
  $('status').dataset.error = String(error);
};
const task = fn => async () => {
  try { await fn(); } catch (e) { setStatus(e.message, true); }
};
const option = (value, label) => new Option(label, value);
const db = new Promise((resolve,reject) => {
  const req = indexedDB.open('jopa-character-studio', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('characters',{keyPath:'id'});
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
db.catch(() => {});
async function useDB(mode, command) {
  const conn = await db;
  return new Promise((resolve,reject) => {
    const tx = conn.transaction('characters',mode);
    const req = command(tx.objectStore('characters'));
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = tx.onerror = () => reject(tx.error || req.error);
  });
}
async function refreshPacks(id = '') {
  const packs = await useDB('readonly', s => s.getAll());
  $('packs').replaceChildren(option('', 'New character'), ...packs.map(p => option(p.id, p.name + (p.tag ? ' ('+p.tag+')' : ''))));
  $('packs').value = id;
}
function updatePrompt() {
  const [key, view] = [$('preset').value, views[$('preset').value]];
  $('prompt').value = [ $('brief').value.trim(), key !== 'master' && master && $('imageField').value ? 'Preserve the reference character’s facial identity, proportions, outfit and key details. Change only the requested view or expression.' : '', view[1] ].filter(Boolean).join('\n\n');
}
function showMaster(blob, update = true) {
  if (masterURL) URL.revokeObjectURL(masterURL);
  master = blob;
  masterURL = blob ? URL.createObjectURL(blob) : '';
  $('masterPanel').hidden = !blob;
  if (blob) $('master').src = masterURL;
  else $('master').removeAttribute('src');
  if (update) updatePrompt();
}
function character() {
  const [name, rawTag, brief] = ['name','tag','brief'].map(k => $(k).value.trim());
  if (!name) throw new Error('Enter a character name first.');
  const tag = rawTag ? '@' + rawTag.replace(/^@/, '') : '';
  if (tag && !/^@[a-z0-9_-]+$/i.test(tag)) throw new Error('Use letters, numbers, dashes or underscores in the tag.');
  return {id:$('packs').value || crypto.randomUUID(), name, tag, brief, master};
}
function download(blob, name) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
const toDataURL = blob => new Promise((resolve,reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});
async function api(path, init) {
  const r = await fetch('/api/' + path, {...init, signal:AbortSignal.timeout(20000)});
  if (!r.ok) {
    const data = await r.json().catch(() => ({}));
    throw new Error(data.error?.message || 'ComfyUI request failed (HTTP '+r.status+').');
  }
  return r;
}
function importGraph(data) {
  const candidate = data?.prompt && typeof data.prompt === 'object' ? data.prompt : data;
  if (!candidate || Array.isArray(candidate) || typeof candidate !== 'object' ||
    !Object.keys(candidate).length || Object.values(candidate).some(n =>
      !n || typeof n.class_type !== 'string' || !n.inputs || Array.isArray(n.inputs) || typeof n.inputs !== 'object')) {
    throw new Error('Use a ComfyUI API-format JSON export, not the canvas workflow.');
  }
  let prompts = [], images = [];
  for (const [id,node] of Object.entries(candidate)) {
    for (const [key,value] of Object.entries(node.inputs)) {
      if (typeof value !== 'string') continue;
      const label = (node._meta?.title || node.class_type) + ' #' + id + ' · ' + key;
      if (node.class_type === 'LoadImage' && key === 'image') images.push(option(JSON.stringify([id,key]),label));
      else if (/text|prompt/i.test(key)) prompts.push(option(JSON.stringify([id,key]),label));
    }
  }
  if (!prompts.length) throw new Error('This workflow has no recognized text or prompt input.');
  $('textField').replaceChildren(option('','Choose a positive prompt input'),...prompts);
  $('imageField').replaceChildren(option('','No reference input'),...images);
  graph = candidate;
  updatePrompt();
}
function action(label, fn) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'secondary'; b.textContent = label;
  b.onclick = task(fn);
  return b;
}
async function saveImage(blob, title, filename, button) {
  if (button.disabled) return;
  button.disabled = true;
  try {
    await saveToCollection({blob,title,kind:'image',filename,source:'Character Studio'});
    button.textContent = 'Saved to Collection';
    setStatus('Saved locally to Collection.');
  } catch(e) { button.disabled = false; throw e; }
}
function display(blob, filename, title) {
  const fig = document.createElement('figure');
  const img = document.createElement('img');
  const href = URL.createObjectURL(blob);
  img.src = href; img.alt = title;
  window.addEventListener('pagehide', e => { if (!e.persisted) URL.revokeObjectURL(href); }, {once:true});
  fig.append(img);
  const caption = document.createElement('figcaption');
  caption.append(action('Use as master', async () => { showMaster(blob); $('saveMaster').disabled = false; $('saveMaster').textContent = 'Save master to Collection'; setStatus('Master updated. Save character to keep it.'); }));
  caption.append(action('Download image', () => download(blob,filename)));
  const save = action('Save to Collection', () => saveImage(blob,title,filename,save));
  caption.append(save); fig.append(caption);
  $('results').prepend(fig);
  if ($('results').children.length > 12) {
    const oldest = $('results').lastElementChild;
    URL.revokeObjectURL(oldest.querySelector('img').src);
    oldest.remove();
  }
}
async function render() {
  if (!local) throw new Error('Open this add-on from the Jopa page served by your local ComfyUI.');
  if (rendering) return;
  if (!graph || !$('textField').value) throw new Error('Import a tested workflow and choose its positive prompt input.');
  const promptText = $('prompt').value.trim();
  if (!promptText) throw new Error('Enter a prompt first.');
  const isMaster = $('preset').value === 'master';
  const [node,key] = JSON.parse($('textField').value);
  const prompt = structuredClone(graph);
  prompt[node].inputs[key] = promptText;
  const reference = $('imageField').value;
  const masterAtStart = master;
  const packAtStart = $('packs').value;
  const title = ($('name').value.trim() || 'Character')+' · '+views[$('preset').value][0];
  if (reference && !masterAtStart) throw new Error('A reference input is selected but no master is loaded. Upload one or choose No reference input for text-to-image.');
  rendering = true; $('render').disabled = true;
  try {
    if (reference) {
      setStatus('Uploading the master to your ComfyUI…');
      const [imageNode,field] = JSON.parse(reference);
      const form = new FormData();
      form.append('image', masterAtStart, 'character-reference.'+({'image/jpeg':'jpg','image/webp':'webp'}[masterAtStart.type] || 'png'));
      form.append('overwrite','false');
      const uploaded = await (await api('upload/image', {method:'POST',body:form})).json();
      if (!uploaded.name) throw new Error('ComfyUI did not return the uploaded image name.');
      prompt[imageNode].inputs[field] = [uploaded.subfolder,uploaded.name].filter(Boolean).join('/');
    }
    setStatus('Queuing on ComfyUI…');
    const queued = await (await api('prompt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt})})).json();
    if (!queued.prompt_id) throw new Error('ComfyUI did not return a job ID.');
    const deadline = Date.now() + 15*60*1000;
    let run;
    while (Date.now() < deadline) {
      setStatus('Queued or rendering on ComfyUI…');
      await new Promise(resolve => setTimeout(resolve,1200));
      const history = await (await api('history/'+encodeURIComponent(queued.prompt_id))).json();
      if (Object.hasOwn(history,queued.prompt_id)) { run = history[queued.prompt_id]; break; }
    }
    if (!run) throw new Error('Jopa stopped waiting after 15 minutes. Check the ComfyUI queue for the job.');
    if (run.status?.status_str === 'error') throw new Error('ComfyUI could not run this workflow. Check its queue or console for the failing node.');
    const outputs = Object.values(run.outputs || {}).flatMap(o => Array.isArray(o.images) ? o.images : []).filter(o => o?.filename).slice(0,12);
    if (!outputs.length) throw new Error('The workflow finished but reported no images. Add a Save Image or Preview Image node.');
    for (const file of outputs) {
      const qs = new URLSearchParams({filename:file.filename,subfolder:file.subfolder || '',type:file.type || 'output'});
      const blob = await (await api('view?'+qs)).blob();
      if (isMaster && !masterAtStart && !master && $('packs').value === packAtStart) { showMaster(blob,false); $('saveMaster').disabled = false; $('saveMaster').textContent = 'Save master to Collection'; }
      display(blob,file.filename,title);
    }
    setStatus('Render finished. Save the character to keep its master, or add individual images to Collection.');
  } finally { rendering = false; $('render').disabled = false; }
}
$('connection').textContent = local ? 'Rendering uses the ComfyUI server that served this page.' : 'Public preview: character and prompt tools work here. To render, install Jopa in ComfyUI and open this add-on from its local Jopa page.';
$('render').disabled = !local;
$('preset').append(...Object.entries(views).map(([key,[label]]) => option(key,label)));
for (const [id,event] of [['preset','change'],['brief','change'],['imageField','change']]) $(id).addEventListener(event,updatePrompt);
$('packs').onchange = task(async () => {
  const id = $('packs').value;
  const p = id ? await useDB('readonly',s => s.get(id)) : null;
  if ($('packs').value !== id) return;
  for (const k of ['name','tag','brief']) $(k).value = p?.[k] || '';
  showMaster(p?.master);
  $('saveMaster').disabled = false; $('saveMaster').textContent = 'Save master to Collection';
});
$('save').onclick = task(async () => {
  const p = character();
  await useDB('readwrite',s => s.put(p));
  await refreshPacks(p.id);
  setStatus('Character saved in this browser.');
});
$('export').onclick = task(async () => {
  const {name,tag,brief,master:blob} = character();
  download(new Blob([JSON.stringify({version:1,name,tag,brief,master:blob ? await toDataURL(blob) : null},null,2)],{type:'application/json'}),'jopa-character.json');
});
$('masterFile').onchange = task(async () => {
  const f = $('masterFile').files[0];
  if (!f) return;
  if (!['image/png','image/jpeg','image/webp'].includes(f.type) || f.size > 20*1024*1024) throw new Error('Choose a PNG, JPEG, or WebP up to 20 MiB.');
  const image = await createImageBitmap(f);
  image.close();
  showMaster(f); $('saveMaster').disabled = false; $('saveMaster').textContent = 'Save master to Collection';
});
$('saveMaster').onclick = task(async () => {
  if (!master) throw new Error('Load a master first.');
  const ext = {'image/jpeg':'jpg','image/webp':'webp'}[master.type] || 'png';
  await saveImage(master,($('name').value.trim() || 'Character')+' · Master','character-master.'+ext,$('saveMaster'));
});
$('workflowFile').onchange = task(async () => {
  const f = $('workflowFile').files[0];
  if (!f) return;
  if (f.size > 2*1024*1024) throw new Error('Choose a workflow JSON under 2 MiB.');
  importGraph(JSON.parse(await f.text()));
  setStatus('Workflow loaded. Choose the positive prompt and, if applicable, the reference input.');
});
$('copy').onclick = task(async () => {
  await navigator.clipboard.writeText($('prompt').value);
  setStatus('Prompt copied.');
});
$('render').onclick = task(render);
updatePrompt();
task(refreshPacks)();

'use strict';

const $ = id => document.getElementById(id);
const run = $('run'), mode = $('mode'), prompt = $('text-prompt');
const checkpoint = $('checkpoint'), mapping = $('mapping'), status = $('status');
const results = $('results'), progress = $('progress');
const localPage = location.pathname === '/jopa/';
let connected = false, busy = false, custom = null, fields = [];
let loraNames = [], nodeSpecs = {}, loraRows = [];
const LOADER_TARGETS = new Map([
  ['CheckpointLoaderSimple', {clip: true}],
  ['UNETLoader', {clip: false}],
  ['UnetLoaderGGUF', {clip: false}],
  ['UnetLoaderGGUFAdvanced', {clip: false}],
]);
const MODEL_FIELDS = /^(ckpt_name|unet_name|unet_name1|unet_name2|clip_name[1-4]?|vae_name|lora_name(?:_\d+)?|control_net_name|style_model_name|model_name|diffusion_model|text_encoder)$/i;
const LIMIT = 8;
// A screen made by jopa.py: /jopa/?app=name shows one workflow with only its chosen controls.
const appName = new URLSearchParams(location.search).get('app');
const MEDIA = {
  image: {accept:'image/png,image/jpeg,image/webp', limit:20, error:'Choose a PNG, JPEG or WebP image under 20 MB.'},
  video: {accept:'video/*', limit:500, error:'Choose a video under 500 MB.'},
  audio: {accept:'audio/*', limit:100, error:'Choose an audio file under 100 MB.'},
};

function installedChoices(node, key) {
  if (!Object.hasOwn(nodeSpecs, node.class_type)) return [];
  const input = nodeSpecs[node.class_type]?.input;
  const def = input?.required?.[key] ?? input?.optional?.[key];
  const list = Array.isArray(def?.[0]) ? def[0] : def?.[0] === 'COMBO' ? def[1]?.options : null;
  return Array.isArray(list) ? list.filter(v => typeof v === 'string') : [];
}

function currentTarget() {
  if (mode.value === 'starter') return {id:'1', clip:true};
  const id = $('lora-target').value;
  const spec = custom && Object.hasOwn(custom,id) && LOADER_TARGETS.get(custom[id].class_type);
  return spec ? {id, ...spec} : null;
}

function updateTargets() {
  const picker = $('lora-target');
  picker.replaceChildren(option('', 'Select a model loader'));
  for (const [id,node] of Object.entries(custom || {})) {
    if (LOADER_TARGETS.has(node.class_type)) {
      const model = node.inputs.ckpt_name || node.inputs.unet_name || node.class_type;
      picker.append(option(id, '#' + id + ' · ' + model));
    }
  }
  if (picker.options.length === 2) picker.selectedIndex = 1;
}

function syncLoras() {
  const starter = mode.value === 'starter', target = currentTarget();
  $('lora-target-field').hidden = starter || !custom;
  $('lora-target').disabled = starter || !custom || busy;
  $('add-lora').disabled = busy || !target || !loraNames.length ||
    !nodeSpecs[target.clip ? 'LoraLoader' : 'LoraLoaderModelOnly'] || loraRows.length >= LIMIT;
  $('lora-status').textContent = !connected ? 'Connect to ComfyUI to list installed LoRAs.' :
    !loraNames.length ? 'No installed LoRAs found, or the local model list is unavailable.' :
    !target ? (custom ? 'Select a supported model loader, or edit LoRA nodes already in this workflow.' :
      'Import a workflow to choose a model loader.') :
    !nodeSpecs[target.clip ? 'LoraLoader' : 'LoraLoaderModelOnly'] ? 'The required ComfyUI LoRA node is not available.' :
    target.clip ? 'Adjust model and text encoder strengths separately.' :
    'This loader supports model strength only. The text encoder will not be changed.';
  for (const row of loraRows) {
    row.clipLabel.hidden = !target?.clip;
    row.clip.disabled = busy || !target?.clip;
    row.model.disabled = busy || !target;
    row.name.disabled = busy || !target;
    row.remove.disabled = busy;
  }
}

function clearLoras() {
  loraRows = [];
  $('lora-stack').replaceChildren();
}

function addLora() {
  if ($('add-lora').disabled) return;
  const wrap = document.createElement('div'), name = document.createElement('select');
  const remove = document.createElement('button');
  const picker = document.createElement('label'), pair = document.createElement('div');
  const modelLabel = document.createElement('label'), clipLabel = document.createElement('label');
  const model = document.createElement('input'), clip = document.createElement('input');
  wrap.className = 'local-fields lora-row'; pair.className = 'local-pair';
  picker.append('Installed LoRA', name);
  name.replaceChildren(option('', 'Select an installed LoRA'), ...loraNames.map(n => option(n)));
  for (const input of [model, clip]) {
    input.type = 'number'; input.step = '0.05'; input.min = '-10'; input.max = '10'; input.value = '1';
  }
  modelLabel.append('Model strength', model);
  clipLabel.append('Text encoder strength', clip);
  pair.append(modelLabel, clipLabel);
  remove.type = 'button'; remove.textContent = 'Remove LoRA';
  const row = {name, model, clip, clipLabel, remove};
  remove.onclick = () => { loraRows = loraRows.filter(r => r !== row); wrap.remove(); syncLoras(); };
  wrap.append(picker, pair, remove);
  $('lora-stack').append(wrap);
  loraRows.push(row);
  syncLoras();
  name.focus();
}

function selectedLoras() {
  const target = currentTarget();
  if (loraRows.length && !target) throw Error('Select a model loader or remove the added LoRAs.');
  const rows = loraRows.map(({name, model, clip}) => {
    if (!loraNames.includes(name.value)) throw Error('Select an installed LoRA or remove the empty row.');
    const strength = input => {
      const n = Number(input.value);
      if (!input.value || !Number.isFinite(n) || n < -10 || n > 10)
        throw Error('LoRA strength must be between −10 and 10.');
      return n;
    };
    return {name:name.value, model:strength(model), clip:target.clip ? strength(clip) : 0};
  });
  return {target, rows};
}

function applyLoras(graph, target, rows) {
  const enabled = rows.filter(row => row.model || row.clip);
  if (!enabled.length) return graph;
  const consumers = Object.values(graph);
  let serial = 1, model = [target.id, 0], clip = [target.id, 1];
  for (const row of enabled) {
    while (Object.hasOwn(graph, 'jopa_lora_' + serial)) serial++;
    const id = 'jopa_lora_' + serial++;
    const inputs = {model, lora_name:row.name, strength_model:row.model};
    if (target.clip) Object.assign(inputs, {clip, strength_clip:row.clip});
    graph[id] = {class_type: target.clip ? 'LoraLoader' : 'LoraLoaderModelOnly', inputs};
    model = [id, 0]; clip = [id, 1];
  }
  for (const node of consumers) for (const [key, value] of Object.entries(node.inputs)) {
    if (!Array.isArray(value) || value.length !== 2 || String(value[0]) !== target.id) continue;
    if (value[1] === 0) node.inputs[key] = model;
    if (target.clip && value[1] === 1) node.inputs[key] = clip;
  }
  return graph;
}

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
$('seed').value = String(randomSeed());
$('seed').addEventListener('input', () => { $('lock-seed').checked = true; });
$('roll-seed').onclick = () => { $('seed').value = String(randomSeed()); $('lock-seed').checked = true; };

function say(message, error = false) {
  status.textContent = message;
  status.classList.toggle('error', error);
}

async function api(path, options = {}) {
  const res = await fetch('/api/' + path, {
    signal: AbortSignal.timeout(10000),
    ...options, credentials: 'same-origin', cache: 'no-store'
  });
  let data;
  try { data = await res.json(); }
  catch { throw Error('ComfyUI returned an unexpected response (HTTP ' + res.status + ').'); }
  if (!res.ok) {
    const details = Object.values(data.node_errors || {}).flatMap(node => node.errors || [])
      .map(e => e.message || e.details).filter(Boolean).slice(0, 3).join('; ');
    throw Error(details || data.error?.message || 'ComfyUI request failed (HTTP ' + res.status + ').');
  }
  return data;
}

function sync() {
  const starter = mode.value === 'starter';
  $('starter').hidden = !starter;
  $('custom').hidden = starter;
  checkpoint.disabled = !starter;
  $('size').disabled = !starter;
  $('steps').disabled = !starter;
  $('prompt-field').hidden = !starter;
  prompt.disabled = !starter;
  $('starter-seed').hidden = !starter;
  $('seed').disabled = !starter;
  $('configure').hidden = !custom || !fields.length;
  syncLoras();
  run.disabled = !connected || busy || !(starter ? checkpoint.value : custom);
  syncBatch();
  syncSilent();
}

function option(value, label = value) {
  const el = document.createElement('option');
  el.value = value;
  el.textContent = label;
  return el;
}

function reportImport(message, failed = false) {
  const el = $('workflow-status');
  el.textContent = message;
  el.classList.toggle('error', failed);
}

function fieldKind(node, key, value) {
  if (node.class_type === 'LoadImage' && key === 'image' && typeof value === 'string') return 'image';
  if (typeof value === 'string' && MODEL_FIELDS.test(key) && installedChoices(node,key).length) return 'model';
  if (typeof value === 'string' && /^(text|text_g|text_l|prompt|positive|negative|positive_prompt|negative_prompt)$/i.test(key)) return 'text';
  if (typeof value === 'number' && Number.isFinite(value)) return /^(seed|noise_seed)$/i.test(key) ? 'seed' : 'number';
  if (typeof value === 'boolean') return 'boolean';
  return '';
}

function buildControls(field, index) {
  const id = 'workflow-value-' + index;
  const picker = document.createElement('label'), checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  picker.className = 'check-line';
  picker.append(checkbox, document.createTextNode(field.title));
  mapping.append(picker);

  const wrap = document.createElement('div'), label = document.createElement('label');
  wrap.className = 'local-fields';
  label.htmlFor = id;
  label.textContent = field.title;
  const media = MEDIA[field.kind], pick = field.kind === 'model' || field.kind === 'choice';
  const input = document.createElement(field.kind === 'text' ? 'textarea' : pick ? 'select' : 'input');
  input.id = id;
  if (field.kind === 'text') { input.rows = 3; input.value = field.value; }
  if (pick) {
    if (!field.choices.includes(field.value)) input.append(option(field.value, field.value + ' (exported value)'));
    input.append(...field.choices.map(n => option(n)));
    input.value = field.value;
  }
  if (field.kind === 'number') { input.type = 'number'; input.step = field.strength ? 'any' : Number.isInteger(field.value) ? '1' : 'any'; input.value = field.value; input.required = true; }
  if (field.kind === 'boolean') { input.type = 'checkbox'; input.checked = field.value; label.className = 'check-line'; }
  if (media) { input.type = 'file'; input.accept = media.accept; }
  if (field.kind === 'seed') { input.inputMode = 'numeric'; input.pattern = '[0-9]+'; input.value = field.value; input.required = true; }
  if (field.kind === 'boolean') { label.prepend(input); wrap.append(label); }
  else wrap.append(label, input);
  if (field.kind === 'seed') {
    const line = document.createElement('div'), roll = document.createElement('button');
    line.className = 'seed-line'; roll.type = 'button'; roll.textContent = 'Roll';
    line.append(input, roll); wrap.append(line);
    const lock = document.createElement('input'), lockLabel = document.createElement('label');
    lock.type = 'checkbox'; lock.checked = !field.chosen; lockLabel.className = 'check-line';
    lockLabel.append(lock, 'Lock seed'); wrap.append(lockLabel);
    input.oninput = () => { lock.checked = true; };
    roll.onclick = () => { input.value = String(randomSeed()); lock.checked = true; };
    field.lock = lock;
  }
  if (field.kind === 'image') {
    const masterSelect = document.createElement('select');
    const masterLabel = document.createElement('label');
    masterLabel.textContent = 'Use a saved character master';
    masterSelect.append(option('','Do not use a saved master'));
    masterLabel.append(masterSelect); wrap.append(masterLabel);
    masterLabel.hidden = Boolean(appName);
    field.masterSelect = masterSelect;
    window.JopaCharacterTags.list().then(packs => {
      for (const p of packs.filter(p => p.tag && p.master instanceof Blob))
        masterSelect.append(option(p.id,p.tag+' · '+p.name));
    }).catch(() => {masterLabel.hidden = true;});
  }
  if (media) {
    const note = document.createElement('p'); note.className = 'local-note';
    // A workflow made elsewhere can name a file this ComfyUI does not have.
    field.fileMissing = field.chosen && !field.choices.includes(field.value);
    note.textContent = field.fileMissing ? 'Choose a file to use here.' : 'Optional. Leave blank to keep ' + field.value + '.';
    wrap.append(note);
  }
  if (field.kind === 'text' && !/negative/i.test(field.key+' '+field.title)) {
    const tagOption = document.createElement('input'), tagLabel = document.createElement('label');
    tagOption.type = 'checkbox'; tagLabel.className = 'check-line'; tagLabel.hidden = Boolean(appName);
    tagLabel.append(tagOption,'Expand character @tags (positive prompt only)');
    wrap.append(tagLabel);
    field.tagOption = tagOption;
    tagOption.onchange = () => {
      if (tagOption.checked) input.dataset.characterTags = '';
      else delete input.dataset.characterTags;
      input.dispatchEvent(new Event('input',{bubbles:true}));
    };
  }
  $('custom-controls').append(wrap);
  field.input = input; field.checkbox = checkbox;
  function toggle() { wrap.hidden = !checkbox.checked; input.disabled = !checkbox.checked || mode.value !== 'custom'; }
  checkbox.onchange = toggle;
  field.toggle = toggle;
  checkbox.checked = appName ? Boolean(field.chosen) : field.kind === 'seed' || (field.kind === 'text' && !fields.slice(0,index).some(f => f.kind === 'text'));
  toggle();
}

// List the workflow's inputs, the chosen ones of a jopa.py screen first, and build a control for each.
async function showWorkflow(data, entries, chosen, current = () => true) {
  // Only ask ComfyUI for metadata for loaders and choices used here.
  const wanted = new Set(chosen.filter(f => f.kind === 'choice' || MEDIA[f.kind]).map(f => data[f.id]?.class_type));
  const loaders = new Set(entries.filter(([,node]) => wanted.has(node.class_type) || Object.keys(node.inputs).some(key => MODEL_FIELDS.test(key))).map(([,node]) => node.class_type));
  await Promise.all([...loaders].filter(n => n.length <= 100 && !/^\.+$/.test(n)).slice(0,32).map(loadNodeSpec));
  if (!current()) return;
  for (const {id, key, kind, label, choices} of chosen) {
    const node = data[id], value = node?.inputs[key];
    if (value === undefined) continue;
    const live = installedChoices(node,key);
    fields.push({id, key, value, kind, chosen:true, choices:live.length ? live : choices || [], title:label || key});
  }
  for (const [id, node] of entries) for (const [key, value] of Object.entries(node.inputs)) {
    const kind = fieldKind(node, key, value);
    if (!kind || fields.length >= 250 || chosen.some(f => f.id === id && f.key === key)) continue;
    const title = String(node._meta?.title || node.class_type);
    fields.push({id, key, value, kind, choices:kind === 'model' ? installedChoices(node,key) : [], strength:/^strength_(model|clip)$/.test(key), title: title + ' · ' + key + ' (#' + id + ')'});
  }
  custom = data;
  updateTargets();
  fields.forEach(buildControls);
  refreshBatchFields();
  refreshSilentFields();
}

async function openApp() {
  document.body.classList.add('app');
  let app;
  try {
    if (!/^[a-z0-9-]{1,80}$/.test(appName)) throw Error();
    const res = await fetch('apps/' + appName + '.json', {cache:'no-store'});
    if (!res.ok) throw Error();
    app = await res.json();
  } catch {
    say('There is no screen called ' + appName + '. Make it again with jopa.py.', true);
    return;
  }
  document.title = app.title + ' / Jopa';
  document.querySelector('.local-intro h1').textContent = app.title;
  document.querySelector('.local-intro .local-kicker').textContent = 'YOUR WORKFLOW';
  document.querySelector('.local-intro p:not(.local-kicker)').textContent = 'Runs on your own ComfyUI server.';
  mode.value = 'custom';
  await showWorkflow(app.workflow, Object.entries(app.workflow), app.fields);
  $('batch-image').hidden = batchTarget.options.length < 2;
  $('addons').hidden = $('lora-target').options.length < 2;
  say('Ready. Press Run.');
  sync();
}

// Links to the screens made with jopa.py, on the main Jopa page.
async function listApps() {
  const res = await fetch('apps/', {cache:'no-store'});
  const apps = res.ok ? await res.json() : [];
  $('apps').hidden = !apps.length;
  for (const {name, title} of apps) $('apps').append(Object.assign(document.createElement('a'), {href:'?app=' + name, textContent:title}));
}

async function importWorkflow() {
  custom = null;
  fields = [];
  clearLoras();
  updateTargets();
  mapping.replaceChildren();
  $('custom-controls').replaceChildren();
  sync();
  const file = $('workflow').files[0];
  if (!file) { reportImport('Export it from ComfyUI in API format.'); return; }
  try {
    if (file.size > 4 * 1024 * 1024) throw Error('Use a workflow JSON smaller than 4 MB.');
    const data = JSON.parse(await file.text(), (key,value) => {
      if (typeof value === 'number' && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))) {
        throw Error('This workflow contains a number outside the browser’s safe range. In ComfyUI, change the seed or other oversized value to a smaller integer and re-export.');
      }
      return value;
    });
    if ($('workflow').files[0] !== file) return;
    const entries = data && !Array.isArray(data) && typeof data === 'object' ? Object.entries(data) : [];
    if (!entries.length || !entries.every(([id, n]) => id && n && typeof n.class_type === 'string' &&
      n.inputs && typeof n.inputs === 'object' && !Array.isArray(n.inputs))) {
      throw Error(Array.isArray(data?.nodes) ?
        'This is a normal ComfyUI save. Use Export (API) in ComfyUI, or run: python jopa.py "' + file.name + '" in the Jopa folder to make a screen from it.' :
        'This is not API-format JSON. In ComfyUI, use Export (API) or Save (API Format).');
    }
    await showWorkflow(data, entries, [], () => $('workflow').files[0] === file);
    if ($('workflow').files[0] !== file) return;
    $('configure').open = true;
    reportImport(file.name + ' · ' + entries.length + ' nodes' + (fields.length === 250 ? ' · showing up to 250 inputs' : ''));
  } catch (error) {
    if ($('workflow').files[0] === file) reportImport(error.message, true);
  }
  sync();
}

function selectedSeed(input, lock) {
  if (!lock.checked) input.value = String(randomSeed());
  const seed = Number(input.value);
  if (!/^[0-9]+$/.test(input.value) || !Number.isSafeInteger(seed)) {
    input.focus();
    throw Error('Use a seed from 0 to 9,007,199,254,740,991.');
  }
  return seed;
}

async function uploadMedia(file, kind) {
  const {accept, limit, error} = MEDIA[kind];
  if (!(accept.endsWith('/*') ? file.type.startsWith(kind + '/') : accept.split(',').includes(file.type)) || file.size > limit * 1024 * 1024)
    throw Error(error);
  const body = new FormData();
  body.append('image', file);
  body.append('type', 'input');
  const result = await api('upload/image', {method:'POST', body, signal:AbortSignal.timeout(10 * 60 * 1000)});
  if (typeof result.name !== 'string' || !result.name || result.type !== 'input') throw Error('ComfyUI did not confirm the upload.');
  return (result.subfolder ? result.subfolder + '/' : '') + result.name;
}

async function customGraph() {
  const graph = JSON.parse(JSON.stringify(custom));
  const selected = fields.filter(field => field.checkbox.checked).map(field => ({
    field, value: field.input.value, checked: field.input.checked, file: field.input.files?.[0], masterId: field.masterSelect?.value
  }));
  for (const {field, value, checked, file, masterId} of selected) {
    const {input, kind, id, key} = field;
    if (MEDIA[kind] && !file && !masterId) {
      if (field.fileMissing) { input.focus(); throw Error('Choose a file for ' + field.title + ' first.'); }
      continue;
    }
    let edited = value;
    if (kind === 'text' && field.tagOption?.checked) edited = await window.JopaCharacterTags.forQueue(value);
    if (kind === 'boolean') edited = checked;
    if (kind === 'number') {
      edited = Number(value);
      if (!value || !Number.isFinite(edited) || (!field.strength && Number.isInteger(field.value) && !Number.isSafeInteger(edited)))
        throw Error('Enter a valid number for ' + field.title + '.');
    }
    if ((kind === 'model' || kind === 'choice') && value !== field.value && !field.choices.includes(value))
      throw Error('Choose an installed file for ' + field.title + '.');
    if (kind === 'seed') edited = selectedSeed(input, field.lock);
    if (MEDIA[kind]) {
      if (file && masterId) throw Error('Choose either a file or a saved character master for '+field.title+'.');
      let reference = file;
      if (masterId) {
        const pack = (await window.JopaCharacterTags.list()).find(p => p.id === masterId);
        if (!(pack?.master instanceof Blob)) throw Error('That character master is no longer saved. Reopen the workflow.');
        const ext = {'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[pack.master.type];
        if (!ext) throw Error('The saved character master must be PNG, JPEG, or WebP.');
        reference = new File([pack.master],'character-master-'+crypto.randomUUID()+'.'+ext,{type:pack.master.type});
      }
      edited = await uploadMedia(reference, kind);
    }
    graph[id].inputs[key] = edited;
  }
  return graph;
}

function starterGraph(text) {
  const [width, height] = $('size').value.split('x').map(Number);
  const seed = selectedSeed($('seed'), $('lock-seed'));
  return {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: checkpoint.value } },
    '2': { class_type: 'CLIPTextEncode', inputs: { text, clip: ['1', 1] } },
    '3': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 1] } },
    '4': { class_type: 'EmptyLatentImage', inputs: { width, height, batch_size: 1 } },
    '5': { class_type: 'KSampler', inputs: {
      seed, steps: Number($('steps').value), cfg: 7, sampler_name: 'euler', scheduler: 'normal', denoise: 1,
      model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0]
    }},
    '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    '7': { class_type: 'SaveImage', inputs: { filename_prefix: 'Jopa', images: ['6', 0] } }
  };
}

function showOutputs(outputs, {append = false, stillImagesOnly = false, videoOnly = false} = {}) {
  const seen = new Set(), cards = [];
  for (const node of Object.values(outputs || {})) {
    for (const text of !videoOnly && !stillImagesOnly && Array.isArray(node.text) ? node.text : []) {
      if (typeof text === 'string' && text.trim()) cards.push(Object.assign(document.createElement('pre'), {textContent:text}));
    }
    for (const group of Object.keys(node)) {
      if (!Array.isArray(node[group])) continue;
      for (const file of node[group]) {
        if (typeof file?.filename !== 'string' || !['output', 'temp'].includes(file.type)) continue;
        const ext = file.filename.split('.').pop().toLowerCase();
        const video = ['mp4', 'webm', 'mov', 'm4v'].includes(ext);
        const audio = ['mp3', 'wav', 'flac', 'ogg', 'opus', 'm4a'].includes(ext);
        const image = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'].includes(ext);
        if (videoOnly && !video) continue;
        if (stillImagesOnly && (!image || group !== 'images')) continue;
        const url = '/api/view?' + new URLSearchParams({
          filename: file.filename, subfolder: file.subfolder || '', type: file.type
        });
        if (seen.has(url)) continue;
        seen.add(url);
        const card = document.createElement('figure');
        // Other files, such as 3D models, get a download link without a preview.
        const media = document.createElement(video ? 'video' : audio ? 'audio' : image ? 'img' : 'p');
        if (video || audio) { media.controls = true; media.playsInline = true; media.preload = 'metadata'; }
        else if (image) media.alt = 'Workflow output';
        else media.textContent = file.filename;
        if (video || audio || image) media.src = url;
        media.addEventListener('error', () => {
          const hint = document.createElement('p');
          hint.textContent = 'Browser preview unavailable. Try downloading the file.';
          media.replaceWith(hint);
        });
        const caption = document.createElement('figcaption');
        const download = document.createElement('a');
        download.href = url;
        download.download = file.filename;
        download.textContent = 'Download ' + file.filename;
        caption.append(download);
        card.append(media, caption);
        cards.push(card);
      }
    }
  }
  if (cards.length) {
    if (append) results.append(...cards);
    else results.replaceChildren(...cards);
  }
  return cards.length;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function loadNodeSpec(name) {
  if (Object.hasOwn(nodeSpecs, name)) return;
  try {
    const info = await api('object_info/' + encodeURIComponent(name));
    if (Object.hasOwn(info,name)) Object.defineProperty(nodeSpecs,name,{value:info[name], configurable:true});
  } catch { /* The exported inputs are still usable when metadata is unavailable. */ }
}

async function boot() {
  if (!localPage) {
    $('connection').textContent = 'Local setup required';
    say('Install Jopa inside ComfyUI, then open /jopa/ on that server.', true);
    return;
  }
  try {
    await api('system_stats');
  } catch {
    $('connection').textContent = 'Not connected';
    say('Start ComfyUI and reload this page from the same local address and port.', true);
    return;
  }
  connected = true;
  $('connection').textContent = 'ComfyUI connected';
  if (appName) await openApp();
  else listApps().catch(() => {}); // An older Jopa server has no screens to list.
  void Promise.all([loadNodeSpec('LoraLoader'),loadNodeSpec('LoraLoaderModelOnly'),(async () => {
    try {
      const list = await api('models/loras');
      if (Array.isArray(list)) loraNames = [...new Set(list.filter(n => typeof n === 'string'))];
    } catch { /* Optional feature: starter and import can still run. */ }
  })()]).then(syncLoras);
  try {
    const list = await api('models/checkpoints');
    if (!Array.isArray(list)) throw Error('Unexpected model list.');
    const names = list.filter(n => typeof n === 'string');
    checkpoint.replaceChildren(option('', names.length ? 'Select a compatible checkpoint' : 'No checkpoints installed'),
      ...names.map(n => option(n)));
    if (!names.length && !appName) say('No checkpoints found. Install a compatible checkpoint or import a workflow that uses your existing models.');
  } catch {
    checkpoint.replaceChildren(option('', 'Checkpoint list unavailable'));
    if (!appName) say('Could not list checkpoints. You can still import an API workflow.');
  }
  sync();
}

$('workflow').addEventListener('change', importWorkflow);
mode.addEventListener('change', () => { if (mode.value !== 'custom') $('silent-enabled').checked = false; clearLoras(); fields.forEach(field => field.toggle()); sync(); });
$('open-import').onclick = () => { if (mode.value !== 'custom') clearLoras(); mode.value = 'custom'; fields.forEach(field => field.toggle()); sync(); $('workflow').click(); };
checkpoint.addEventListener('change', sync);
$('lora-target').addEventListener('change', syncLoras);
$('add-lora').onclick = addLora;
$('compose').addEventListener('submit', async event => {
  event.preventDefault();
  if (run.disabled) return;
  const silent = $('silent-enabled').checked;
  const audioMode = $('silent-audio').value;
  const audioField = silent && audioMode !== 'none' ? fields[Number(audioMode)] : null;
  const audioValue = $('silent-value').value === 'true';
  const text = prompt.value.trim();
  if (!prompt.disabled && !text) {
    say('Enter a prompt first.', true);
    prompt.focus();
    return;
  }
  busy = true; sync();
  progress.hidden = true;
  results.replaceChildren(Object.assign(document.createElement('p'), {textContent: 'Waiting for ComfyUI…'}));
  say('Preparing workflow…');
  let ws, promptId;
  try {
    const {target, rows} = selectedLoras();
    const graph = mode.value === 'starter' ? starterGraph(await window.JopaCharacterTags.forQueue(text)) : await customGraph();
    if (audioField) graph[audioField.id].inputs[audioField.key] = audioValue;
    applyLoras(graph, target, rows);
    say('Submitting workflow…');
    const clientId = Array.from(crypto.getRandomValues(new Uint32Array(4)), x => x.toString(16).padStart(8, '0')).join('');
    const socket = new URL('/ws', location.href);
    socket.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    socket.searchParams.set('clientId', clientId);
    ws = new WebSocket(socket);
    ws.onmessage = event => {
      if (typeof event.data !== 'string') return;
      let m;
      try { m = JSON.parse(event.data); } catch { return; }
      if (!promptId || m.data?.prompt_id !== promptId) return;
      if (m.type === 'execution_start' || m.type === 'executing') say('Running workflow…');
      if (m.type === 'progress' && m.data.max > 0 && Number.isFinite(m.data.value)) {
        progress.hidden = false;
        progress.max = m.data.max;
        progress.value = m.data.value;
        say('Current node: ' + m.data.value + ' / ' + m.data.max);
      }
    };

    const job = await api('prompt', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ prompt: graph, client_id: clientId })
    });
    if (typeof job.prompt_id !== 'string') throw Error('ComfyUI did not return a job ID.');
    promptId = job.prompt_id;
    say('Queued. Waiting for ComfyUI…');
    const deadline = Date.now() + 45 * 60 * 1000;
    let failedChecks = 0;
    while (Date.now() < deadline) {
      await sleep(1400);
      let history;
      try { history = (await api('history/' + encodeURIComponent(promptId)))[promptId]; failedChecks = 0; }
      catch (error) {
        if (++failedChecks >= 4) throw Error('Lost contact with ComfyUI. Check its queue before submitting again.');
        continue;
      }
      if (!history) continue;
      if (history.status?.status_str === 'error') {
        const detail = (history.status.messages || []).find(m => m[0] === 'execution_error')?.[1];
        throw Error(detail?.exception_message || 'ComfyUI failed to run this workflow. Check its console.');
      }
      const count = showOutputs(history.outputs,{videoOnly:silent});
      if (count) say('Done. ' + count + (count === 1 ? ' output ready.' : ' outputs ready.'));
      else {
        results.replaceChildren(Object.assign(document.createElement('p'), {textContent: 'No previewable file was returned.'}));
        say(silent ? 'Finished, but no previewable video was returned. Check your workflow output node and the ComfyUI output folder.' : 'Finished. Add an output node such as Save Image, or check ComfyUI’s output folder.');
      }
      return;
    }
    throw Error('Stopped waiting. The job may still be running; check the ComfyUI queue.');
  } catch (error) {
    results.replaceChildren(Object.assign(document.createElement('p'), {textContent: 'No output to preview.'}));
    say(error.message, true);
  } finally {
    if (ws && ws.readyState < WebSocket.CLOSING) ws.close();
    progress.hidden = true;
    busy = false; sync();
  }
});



function refreshSilentFields() {
  const audio = $('silent-audio');
  audio.replaceChildren(option('', 'Choose how audio is disabled'),
    option('none', 'My workflow already generates video without audio'));
  fields.forEach((f,i) => {
    if (f.kind === 'boolean') audio.append(option(String(i), f.title));
  });
  $('silent-value').value = '';
}

function syncSilent() {
  const isEnabled = $('silent-enabled').checked;
  const audio = $('silent-audio').value;
  const chosenToggle = audio !== '' && audio !== 'none';
  $('silent-controls').hidden = !isEnabled;
  $('silent-value-field').hidden = !chosenToggle;
  $('silent-enabled').disabled = busy;
  $('silent-audio').disabled = busy;
  $('silent-value').disabled = busy;
  run.textContent = isEnabled ? 'Queue Silent Video' : appName ? 'Run' : 'Queue on ComfyUI';
  if (isEnabled) {
    const ready = mode.value === 'custom' && custom && (audio === 'none' ||
      (chosenToggle && fields[Number(audio)]?.kind === 'boolean' && $('silent-value').value !== ''));
    run.disabled ||= !ready;
  }
}

$('silent-enabled').addEventListener('change', () => {
  if ($('silent-enabled').checked && mode.value !== 'custom') {
    mode.value = 'custom';
    mode.dispatchEvent(new Event('change'));
  }
  sync();
});
$('silent-audio').addEventListener('change', () => { $('silent-value').value = ''; sync(); });
$('silent-value').addEventListener('change', sync);

let stopBatch = false;
const batchTarget = $('batch-target');
function batchFields() {
  return fields.filter(field => field.kind === 'text' && !/negative/i.test(field.key + ' ' + field.title));
}

function syncBatch() {
  const enabled = mode.value === 'custom' && Boolean(custom) && !$('silent-enabled').checked;
  $('batch-help').hidden = enabled;
  $('batch-help').textContent = $('silent-enabled').checked ? 'Turn off Silent Video to queue an image batch.' : 'Import a workflow to enable the batch controls.';
  $('batch-target').disabled = !enabled || busy;
  $('batch-run').disabled = !enabled || !connected || busy || !batchTarget.value;
}

function refreshBatchFields() {
  batchTarget.replaceChildren(option('', 'Select a prompt input'));
  batchFields().forEach(field => batchTarget.append(option(String(fields.indexOf(field)), field.title)));
  if (batchTarget.options.length === 2) batchTarget.selectedIndex = 1;
  syncBatch();
}

function readBatch(value) {
  if (value.length > 1024 * 1024) throw Error('Limit the batch to 1 MB of prompt text.');
  let parsed;
  try { parsed = JSON.parse(value); }
  catch { throw Error('Enter a JSON array of strings, for example ["A red bicycle", "A blue bicycle"].'); }
  if (!Array.isArray(parsed) || !parsed.length || parsed.length > 50 ||
      parsed.some(x => typeof x !== 'string' || !x.trim() || x.length > 12000)) {
    throw Error('Provide 1 to 50 nonempty prompts, each up to 12,000 characters.');
  }
  return parsed.map(x => x.trim());
}

$('batch-file').addEventListener('change', async () => {
  const file = $('batch-file').files[0];
  if (!file) return;
  try {
    if (file.size > 1024 * 1024) throw Error('Use a batch JSON file under 1 MB.');
    const rows = readBatch(await file.text());
    if ($('batch-file').files[0] !== file) return;
    $('batch-prompts').value = JSON.stringify(rows, null, 2);
    say('Loaded ' + rows.length + ' batch prompts.');
  } catch (error) {
    if ($('batch-file').files[0] === file) say(error.message, true);
  }
});
batchTarget.addEventListener('change', syncBatch);
$('batch-stop').onclick = () => {
  stopBatch = true;
  $('batch-stop').disabled = true;
  say('Stopping after the current image. ComfyUI will finish the submitted job.');
};

async function batchHistory(id) {
  const deadline = Date.now() + 45 * 60 * 1000;
  let failedChecks = 0;
  while (Date.now() < deadline) {
    let history;
    try { history = (await api('history/' + encodeURIComponent(id)))[id]; failedChecks = 0; }
    catch {
      if (++failedChecks >= 4) throw Error('Lost contact. The current job may still be running; check ComfyUI before retrying.');
    }
    if (history?.status?.status_str === 'error') {
      const detail = (history.status.messages || []).find(m => m[0] === 'execution_error')?.[1];
      throw Error(detail?.exception_message || 'ComfyUI failed to run the image workflow.');
    }
    if (history) return history.outputs;
    await sleep(1400);
  }
  throw Error('The current job may still be running. Check ComfyUI before retrying.');
}

$('batch-run').onclick = async () => {
  if ($('batch-run').disabled) return;
  let rows, field;
  try {
    rows = readBatch($('batch-prompts').value);
    field = fields[Number(batchTarget.value)];
    if (!batchFields().includes(field)) throw Error('Select the imported workflow input for the prompts.');
  } catch (error) { say(error.message, true); return; }
  busy = true;
  stopBatch = false;
  $('batch-stop').disabled = false;
  $('batch-stop').hidden = false;
  const expandTags = field.tagOption?.checked;
  const rollingSeeds = fields.filter(f => f.kind === 'seed' && f.checkbox.checked && !f.lock.checked);
  sync();
  results.replaceChildren();
  let completed = 0, previewed = 0;
  try {
    const {target, rows: loras} = selectedLoras();
    // Read shared inputs and upload any reference files once, not per image.
    const base = await customGraph();
    applyLoras(base, target, loras);
    for (const text of rows) {
      if (stopBatch) break;
      say('Image ' + (completed + 1) + ' of ' + rows.length + ': waiting for ComfyUI.');
      const graph = structuredClone(base);
      graph[field.id].inputs[field.key] = expandTags ? await window.JopaCharacterTags.forQueue(text) : text;
      for (const seed of rollingSeeds) graph[seed.id].inputs[seed.key] = randomSeed();
      if (stopBatch) break;
      const job = await api('prompt', {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({prompt:graph})
      });
      if (typeof job.prompt_id !== 'string') throw Error('No job ID returned. Check ComfyUI before retrying.');
      const out = await batchHistory(job.prompt_id);
      previewed += showOutputs(out, {append:true, stillImagesOnly:true});
      completed++;
    }
    say((completed < rows.length ? 'Stopped. ' : 'Batch finished. ') + completed + ' of ' + rows.length +
        ' jobs completed. ' + previewed + ' image previews.' +
        (completed && !previewed ? ' Check the ComfyUI output folder or add a Save Image node.' : ''));
  } catch (error) {
    say('Batch stopped after ' + completed + ' of ' + rows.length + ' jobs. ' + error.message, true);
  } finally {
    $('batch-stop').hidden = true;
    busy = false;
    sync();
  }
};

sync();
boot();

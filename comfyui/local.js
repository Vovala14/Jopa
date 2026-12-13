'use strict';

const $ = id => document.getElementById(id);
const run = $('run'), mode = $('mode'), prompt = $('text-prompt');
const checkpoint = $('checkpoint'), mapping = $('mapping'), status = $('status');
const results = $('results'), progress = $('progress');
const localPage = location.pathname === '/jopa/';
let connected = false, busy = false, custom = null, fields = [];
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
    ...options, credentials: 'same-origin', cache: 'no-store',
    signal: AbortSignal.timeout(10000)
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
  $('steps').disabled = !starter;
  $('prompt-field').hidden = !starter;
  prompt.disabled = !starter;
  $('starter-seed').hidden = !starter;
  $('seed').disabled = !starter;
  $('configure').hidden = !custom || !fields.length;
  run.disabled = !connected || busy || !(starter ? checkpoint.value : custom);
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
  const input = document.createElement(field.kind === 'text' ? 'textarea' : 'input');
  input.id = id;
  if (field.kind === 'text') { input.rows = 3; input.value = field.value; }
  if (field.kind === 'number') { input.type = 'number'; input.step = Number.isInteger(field.value) ? '1' : 'any'; input.value = field.value; input.required = true; }
  if (field.kind === 'boolean') { input.type = 'checkbox'; input.checked = field.value; label.className = 'check-line'; }
  if (field.kind === 'image') { input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp'; }
  if (field.kind === 'seed') { input.inputMode = 'numeric'; input.pattern = '[0-9]+'; input.value = field.value; input.required = true; }
  if (field.kind === 'boolean') { label.prepend(input); wrap.append(label); }
  else wrap.append(label, input);
  if (field.kind === 'seed') {
    const line = document.createElement('div'), roll = document.createElement('button');
    line.className = 'seed-line'; roll.type = 'button'; roll.textContent = 'Roll';
    line.append(input, roll); wrap.append(line);
    const lock = document.createElement('input'), lockLabel = document.createElement('label');
    lock.type = 'checkbox'; lock.checked = true; lockLabel.className = 'check-line';
    lockLabel.append(lock, 'Lock seed'); wrap.append(lockLabel);
    input.oninput = () => { lock.checked = true; };
    roll.onclick = () => { input.value = String(randomSeed()); lock.checked = true; };
    field.lock = lock;
  }
  if (field.kind === 'image') {
    const note = document.createElement('p'); note.className = 'local-note';
    note.textContent = 'Optional. Leave blank to keep ' + field.value + '.';
    wrap.append(note);
  }
  $('custom-controls').append(wrap);
  field.input = input; field.checkbox = checkbox;
  function toggle() { wrap.hidden = !checkbox.checked; input.disabled = !checkbox.checked || mode.value !== 'custom'; }
  checkbox.onchange = toggle;
  field.toggle = toggle;
  checkbox.checked = field.kind === 'seed' || (field.kind === 'text' && !fields.slice(0,index).some(f => f.kind === 'text'));
  toggle();
}

async function importWorkflow() {
  custom = null;
  fields = [];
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
      throw Error('This is not API-format JSON. In ComfyUI, use Export (API) or Save (API Format).');
    }
    for (const [id, node] of entries) for (const [key, value] of Object.entries(node.inputs)) {
      const kind = fieldKind(node, key, value);
      if (!kind) continue;
      if (fields.length >= 250) continue;
      const title = String(node._meta?.title || node.class_type);
      fields.push({id, key, value, kind, title: title + ' · ' + key + ' (#' + id + ')'});
    }
    custom = data;
    fields.forEach(buildControls);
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

async function uploadImage(file) {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024)
    throw Error('Choose a PNG, JPEG or WebP image under 20 MB.');
  const body = new FormData();
  body.append('image', file);
  body.append('type', 'input');
  const result = await api('upload/image', {method:'POST', body});
  if (typeof result.name !== 'string' || !result.name || result.type !== 'input') throw Error('ComfyUI did not confirm the input image upload.');
  return (result.subfolder ? result.subfolder + '/' : '') + result.name;
}

async function customGraph() {
  const graph = JSON.parse(JSON.stringify(custom));
  const selected = fields.filter(field => field.checkbox.checked).map(field => ({
    field, value: field.input.value, checked: field.input.checked, file: field.input.files?.[0]
  }));
  for (const {field, value, checked, file} of selected) {
    const {input, kind, id, key} = field;
    if (kind === 'image' && !file) continue;
    let edited = value;
    if (kind === 'boolean') edited = checked;
    if (kind === 'number') {
      edited = Number(value);
      if (!value || !Number.isFinite(edited) || (Number.isInteger(field.value) && !Number.isSafeInteger(edited)))
        throw Error('Enter a valid number for ' + field.title + '.');
    }
    if (kind === 'seed') edited = selectedSeed(input, field.lock);
    if (kind === 'image') edited = await uploadImage(file);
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

function showOutputs(outputs) {
  const seen = new Set(), cards = [];
  for (const node of Object.values(outputs || {})) {
    for (const group of ['images', 'gifs', 'videos']) {
      if (!Array.isArray(node[group])) continue;
      for (const file of node[group]) {
        if (typeof file?.filename !== 'string' || !['output', 'temp'].includes(file.type)) continue;
        const ext = file.filename.split('.').pop().toLowerCase();
        const video = ['mp4', 'webm', 'mov', 'm4v'].includes(ext);
        if (!video && !['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'].includes(ext)) continue;
        const url = '/api/view?' + new URLSearchParams({
          filename: file.filename, subfolder: file.subfolder || '', type: file.type
        });
        if (seen.has(url)) continue;
        seen.add(url);
        const card = document.createElement('figure');
        const media = document.createElement(video ? 'video' : 'img');
        if (video) { media.controls = true; media.playsInline = true; media.preload = 'metadata'; }
        else media.alt = 'Workflow output';
        media.src = url;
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
  if (cards.length) results.replaceChildren(...cards);
  return cards.length;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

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
  try {
    const list = await api('models/checkpoints');
    if (!Array.isArray(list)) throw Error('Unexpected model list.');
    const names = list.filter(n => typeof n === 'string');
    checkpoint.replaceChildren(option('', names.length ? 'Select a compatible checkpoint' : 'No checkpoints installed'),
      ...names.map(n => option(n)));
    if (!names.length) say('No checkpoints found. Install a compatible checkpoint or import a workflow that uses your existing models.');
  } catch {
    checkpoint.replaceChildren(option('', 'Checkpoint list unavailable'));
    say('Could not list checkpoints. You can still import an API workflow.');
  }
  sync();
}

$('workflow').addEventListener('change', importWorkflow);
mode.addEventListener('change', () => { fields.forEach(field => field.toggle()); sync(); });
$('open-import').onclick = () => { mode.value = 'custom'; fields.forEach(field => field.toggle()); sync(); $('workflow').click(); };
checkpoint.addEventListener('change', sync);
$('compose').addEventListener('submit', async event => {
  event.preventDefault();
  if (run.disabled) return;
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
    const graph = mode.value === 'starter' ? starterGraph(text) : await customGraph();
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
      const count = showOutputs(history.outputs);
      if (count) say('Done. ' + count + (count === 1 ? ' output ready.' : ' outputs ready.'));
      else {
        results.replaceChildren(Object.assign(document.createElement('p'), {textContent: 'No previewable file was returned.'}));
        say('Finished. Add an output node such as Save Image, or check ComfyUI’s output folder.');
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

sync();
boot();

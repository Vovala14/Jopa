'use strict';

const $ = id => document.getElementById(id);
const run = $('run'), mode = $('mode'), prompt = $('text-prompt');
const checkpoint = $('checkpoint'), mapping = $('mapping'), status = $('status');
const results = $('results'), progress = $('progress');
const localPage = location.pathname === '/jopa/';
let connected = false, busy = false, custom = null, fields = [];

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
  const editable = starter || (custom && mapping.value !== '');
  $('prompt-field').hidden = !editable;
  prompt.disabled = !editable;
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

async function importWorkflow() {
  custom = null;
  fields = [];
  mapping.replaceChildren(option('', 'Run with original inputs'));
  sync();
  const file = $('workflow').files[0];
  if (!file) { reportImport('Export it from ComfyUI in API format.'); return; }
  try {
    if (file.size > 4 * 1024 * 1024) throw Error('Use a workflow JSON smaller than 4 MB.');
    const data = JSON.parse(await file.text());
    if ($('workflow').files[0] !== file) return;
    const entries = data && !Array.isArray(data) && typeof data === 'object' ? Object.entries(data) : [];
    if (!entries.length || !entries.every(([id, n]) => id && n && typeof n.class_type === 'string' &&
      n.inputs && typeof n.inputs === 'object' && !Array.isArray(n.inputs))) {
      throw Error('This is not API-format JSON. In ComfyUI, use Export (API) or Save (API Format).');
    }
    for (const [id, node] of entries) for (const [key, value] of Object.entries(node.inputs)) {
      if (typeof value !== 'string' || !/^(text|text_g|text_l|prompt|positive|negative|positive_prompt|negative_prompt)$/i.test(key)) continue;
      const title = node._meta?.title || node.class_type;
      const index = fields.push({id, key}) - 1;
      mapping.add(option(String(index), title + ' · ' + key + ' (#' + id + ')'));
    }
    custom = data;
    reportImport(file.name + ' · ' + entries.length + ' nodes');
  } catch (error) {
    if ($('workflow').files[0] === file) reportImport(error.message, true);
  }
  sync();
}

function starterGraph(text) {
  const [width, height] = $('size').value.split('x').map(Number);
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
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
mode.addEventListener('change', sync);
checkpoint.addEventListener('change', sync);
mapping.addEventListener('change', () => {
  const field = fields[mapping.value];
  if (field) prompt.value = custom[field.id].inputs[field.key];
  sync();
});

$('compose').addEventListener('submit', async event => {
  event.preventDefault();
  if (run.disabled) return;
  const text = prompt.value.trim();
  if (!prompt.disabled && !text) {
    say('Enter a prompt first.', true);
    prompt.focus();
    return;
  }
  let graph;
  if (mode.value === 'starter') graph = starterGraph(text);
  else {
    graph = structuredClone(custom);
    const field = fields[mapping.value];
    if (field) graph[field.id].inputs[field.key] = text;
  }

  busy = true; sync();
  progress.hidden = true;
  results.replaceChildren(Object.assign(document.createElement('p'), {textContent: 'Waiting for ComfyUI…'}));
  say('Submitting workflow…');
  let ws, promptId;
  try {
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

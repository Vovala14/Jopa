(() => {
  'use strict';
  const db = new Promise((resolve, reject) => {
    const req = indexedDB.open('jopa-character-studio', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('characters', {keyPath:'id'});
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.catch(() => {});
  async function expand(text) {
    const hits = [...text.matchAll(/(^|[^\w@.+-])(@[a-z0-9_-]+)(?![\w-])/gi)];
    if (!hits.length) return {text, found:[], missing:[], ambiguous:[]};
    const packs = await new Promise(async (resolve,reject) => {
      try {
        const req = (await db).transaction('characters').objectStore('characters').getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } catch (e) { reject(e); }
    });
    const found = new Set(), missing = new Set(), ambiguous = new Set();
    const expanded = text.replace(/(^|[^\w@.+-])(@[a-z0-9_-]+)(?![\w-])/gi, (original,prefix,tag) => {
      const matched = packs.filter(p => p.tag?.toLowerCase() === tag.toLowerCase());
      if (!matched.length) { missing.add(tag); return original; }
      if (matched.length > 1) { ambiguous.add(tag); return original; }
      found.add(tag);
      return prefix + [matched[0].name, matched[0].brief].filter(Boolean).join(': ');
    });
    return {text:expanded,found:[...found],missing:[...missing],ambiguous:[...ambiguous]};
  }
  async function forQueue(text) {
    const result = await expand(text);
    if (result.missing.length || result.ambiguous.length)
      throw Error([result.missing.length ? 'Unknown character tags: '+result.missing.join(', '):'',result.ambiguous.length ? 'Duplicate character tags: '+result.ambiguous.join(', '):''].filter(Boolean).join('. '));
    return result.text;
  }
  window.JopaCharacterTags = {expand, forQueue};
  const status = document.getElementById('tag-status');
  const input = document.getElementById('prompt') || document.getElementById('text-prompt');
  const workflowInputs = document.getElementById('custom-controls');
  let revision = 0;
  async function update(inputText = input?.value || '') {
    if (!status) return;
    const version = ++revision;
    try {
      const r = await expand(inputText);
      if (version !== revision) return;
      status.textContent = [r.found.length ? 'Briefs found: '+r.found.join(', '):'',r.missing.length ? 'Unknown: '+r.missing.join(', '):'',r.ambiguous.length ? 'Duplicate: '+r.ambiguous.join(', '):''].filter(Boolean).join(' · ');
    } catch(e) { if (version === revision) status.textContent = 'Browser character storage is unavailable.'; }
  }
  input?.addEventListener('input',() => update());
  workflowInputs?.addEventListener('input', e => { if (e.target.matches('input[type=text],textarea')) update(e.target.value); });
  window.addEventListener('focus', () => update());
  update();
  const rows = document.getElementById('demo-loras'), add = document.getElementById('demo-add-lora');
  if (!rows || !add) return;
  add.onclick = () => {
    if (rows.children.length >= 8) return;
    const row = document.createElement('div');
    row.className = 'fields';
    const nameLabel = Object.assign(document.createElement('label'), {textContent:'LoRA name '});
    const name = Object.assign(document.createElement('input'), {type:'text',maxLength:160,placeholder:'My LoRA'});
    const weightLabel = Object.assign(document.createElement('label'), {textContent:'Strength '});
    const weight = Object.assign(document.createElement('input'), {type:'number',min:-10,max:10,step:0.05,value:0.7});
    const remove = Object.assign(document.createElement('button'), {type:'button',className:'text-btn',textContent:'Remove LoRA'});
    remove.onclick = () => {row.remove();add.disabled = false;add.focus();};
    nameLabel.append(name);weightLabel.append(weight);
    row.append(nameLabel,weightLabel,remove);
    rows.append(row);add.disabled = rows.children.length >= 8;name.focus();
  };
})();

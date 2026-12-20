"use strict";
const $=id=>document.getElementById(id);
const shapes={panels:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',collection:'<rect x="4" y="6" width="16" height="13" rx="2"/><path d="M7 3h10M8 15l3-3 2 2 2-2 3 3"/>',help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-1.5 1-1.5 1.5-1.5 2.3m0 3h.01"/>',image:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.3"/><path d="m4 17 5-4 3 3 3-5 5 6"/>',video:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',spark:'<path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2zm6 15v5m-2.5-2.5h5"/>',attach:'<path d="M8 16l7-7a2 2 0 0 1 3 3l-8 8a4 4 0 0 1-6-6l8-8a5 5 0 0 1 7 7l-7 7"/>',close:'<path d="m6 6 12 12m0-12L6 18"/>',bookmark:'<path d="M6 4h12v16l-6-4-6 4z"/>',download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',expand:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',frame:'<rect x="4" y="6" width="16" height="12" rx="1"/><path d="M8 15h8"/>',plus:'<path d="M5 12h14m-7-7v14"/>'};
const icon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+shapes[name]+'</svg>';
document.querySelectorAll('[data-icon]').forEach(n=>n.innerHTML=icon(n.dataset.icon));
const looks=[
 {name:'The red horizon',label:'Cinematic',line:'Desert studies · Editorial',art:'assets/red-horizon.webp',clip:'assets/red-horizon.mp4',alt:'A lone figure beneath a monumental sandstone arch',image:'A lone explorer beneath a monumental red sandstone arch at dusk. Fine dust, long shadows, warm 35mm film grain. Frame it as an editorial photograph.',video:'A slow camera push toward a lone explorer beneath a red sandstone arch. Dusk light catches the dust. Lock the horizon and keep the movement subtle.'},
 {name:'Midnight transit',label:'Noir',line:'Night studies · Film noir',art:'assets/midnight.webp',clip:'assets/red-horizon.mp4',alt:'A cool blue train platform illuminated by a red sign',image:'An empty train platform at midnight. Cool fluorescent lights, wet concrete, a single red sign reflected on the floor. Symmetrical, restrained, photoreal.',video:'Track slowly down an empty station platform. A single red light shimmers on wet concrete. Keep the movement smooth and the scene quiet.'},
 {name:'Soft geometry',label:'Minimal',line:'Form studies · Still life',art:'assets/geometry.webp',clip:'assets/red-horizon.mp4',alt:'A pale sculpture with a circular opening and warm studio shadows',image:'A sculptural ivory arch on a clay plinth with a small orange sphere. Soft side light and a warm neutral backdrop. High-end product editorial.',video:'A gentle orbit around an ivory sculpture on a clay plinth. Late afternoon side light. Keep the sculpture sharp and let the shadows shift slowly.'}
];
const key='stillframe-collection-v1';let collection=[];
try{const raw=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(raw))collection=raw.filter(x=>x&&Number.isInteger(x.look)&&looks[x.look]&&['image','video'].includes(x.mode)).slice(0,40)}catch{}
let mode='image',selected=0,current={mode:'image',look:0,prompt:'',ratio:'16:9',setting:'Standard'},timer,ref=null,serial=0;
function notify(t){$('toast').textContent=t;clearTimeout(timer);timer=setTimeout(()=>$('toast').textContent='',3200)}
const demoSeed=$('demo-seed'),demoLock=$('demo-lock');
const rollSeed=()=>String(crypto.getRandomValues(new Uint32Array(1))[0]);
demoSeed.value=rollSeed();
demoSeed.oninput=()=>{demoLock.checked=true;demoSeed.setCustomValidity('');};
$('demo-roll').onclick=()=>{demoSeed.value=rollSeed();demoSeed.oninput();};
function previewSeed(){
 if(!demoLock.checked)demoSeed.value=rollSeed();
 const value=Number(demoSeed.value);
 if(!/^[0-9]+$/.test(demoSeed.value)||!Number.isSafeInteger(value)){
   demoSeed.setCustomValidity('Enter an integer from 0 to 9,007,199,254,740,991.');
   demoSeed.reportValidity();
   return null;
 }
 return value;
}
demoLock.onchange=()=>demoSeed.setCustomValidity('');
function counter(){$('counter').textContent=$('prompt').value.length+' / 1200'}
function setMode(next){
 if(mode!==next){serial++;$('generate').disabled=false}
 mode=next;
 document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
 $('quality-box').hidden=mode==='video';$('length-box').hidden=mode==='image';
 $('demo-batch-panel').hidden=mode!=='image';$('demo-silent-panel').hidden=mode!=='video';
 $('generate-label').textContent='Create '+mode+' preview';
 $('prompt').placeholder=mode==='video'?'Describe the scene and how it should move…':'Describe the scene you want to create…';
}
function useLook(index,focus=true){selected=index; $('prompt').value=looks[index][mode];counter();if(focus){$('prompt').focus();notify('Prompt added to Compose')}}
const signature=x=>[x.mode,x.look,x.ratio,x.setting,x.prompt,x.seed].join('|');
function syncSave(){
 const exists=collection.some(x=>signature(x)===signature(current));$('save').setAttribute('aria-pressed',String(exists));$('save').setAttribute('aria-label',exists?'Remove from collection':'Save to collection');$('save').title=$('save').getAttribute('aria-label');$('collection-count').textContent=String(collection.length);
}
function display(x){
 current=x;const v=x.mode==='video',look=looks[x.look];$('canvas').dataset.ratio=x.ratio;$('canvas').dataset.video=String(v);
 const im=$('preview-image'),vid=$('preview-video');im.hidden=v;vid.hidden=!v;vid.pause();
 if(v){vid.poster=looks[0].art;if(!vid.getAttribute('src'))vid.src=look.clip}else{im.src=look.art;im.alt=look.alt;}
 $('canvas-kicker').textContent=x.prompt?'DEMO IMAGE':'SAMPLE FRAME';
 $('art-title').textContent=look.name;$('art-caption').textContent=look.line;
 $('preview-meta').textContent=v?(x.silent?'SILENT SAMPLE / 16:9 / 4 SEC':'SAMPLE VIDEO / 16:9 / 4 SEC'):('IMAGE / '+x.ratio+' / '+x.setting.toUpperCase());
 $('download').href=v?look.clip:look.art;$('download').download=v?'jopa-sample.mp4':'jopa-sample.'+'webp';syncSave();
}
function persist(){
 try{localStorage.setItem(key,JSON.stringify(collection));return true}catch{return false}
}
function renderCollection(){
 const wrapper=$('collection-list');wrapper.replaceChildren();
 if(!collection.length){const box=document.createElement('div');box.className='empty';box.innerHTML='<h2>No saved previews yet</h2><p>Save something from Studio to keep it here.</p><button class="text-btn">Back to Studio</button>';box.querySelector('button').onclick=()=>route('studio');wrapper.append(box);return;}
 collection.forEach((item,i)=>{const box=document.createElement('article'),look=looks[item.look];box.className='collection-card';box.innerHTML='<img alt=""><h2></h2><p></p><div class="card-actions"><button class="text-btn" type="button">Open in Studio</button><button class="text-btn" type="button">Remove</button></div>';box.querySelector('img').src=look.art;box.querySelector('h2').textContent=look.name+' · '+item.mode;box.querySelector('p').textContent=item.prompt||'Studio sample';const [open,remove]=box.querySelectorAll('button');open.onclick=()=>{setMode(item.mode);selected=item.look;$('prompt').value=item.prompt;$('aspect').value=item.ratio;$(item.mode==='video'?'length':'quality').value=item.setting;if(Number.isSafeInteger(item.seed)&&item.seed>=0){demoSeed.value=String(item.seed);demoSeed.oninput();}counter();display(item);route('studio');};remove.onclick=()=>{collection.splice(i,1);persist();syncSave();renderCollection();notify('Preview removed');};wrapper.append(box);});
}
function route(view){const isStudio=view==='studio';$('studio-view').hidden=!isStudio;$('collection-view').hidden=isStudio;$('crumb-current').textContent=isStudio?'Studio':'Collection';['studio','collection'].forEach(k=>{const b=$(k+'-nav'),on=k===view;b.classList.toggle('active',on);if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});if(!isStudio)renderCollection();window.scrollTo(0,0)}
function openDialog(title,part){$('dialog-title').textContent=title;$('dialog-body').replaceChildren(part);$('dialog').showModal();}
document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{setMode(b.dataset.mode);if(!current.prompt){display({...current,mode,setting:mode==='video'?'4':'Standard'});}}));
$('studio-nav').onclick=()=>route('studio');$('collection-nav').onclick=()=>route('collection');
$('sample').onclick=()=>useLook($('prompt').value===looks[selected][mode]?(selected+1)%looks.length:selected);
$('load-preset').onclick=()=>useLook(current.look);
$('prompt').addEventListener('input',counter);
$('reference-button').onclick=()=>$('reference-file').click();
function reference(file){if(file&&!['image/png','image/jpeg','image/webp'].includes(file.type)){notify('Use a PNG, JPG or WebP image.');return false}if(file&&file.size>20*1024*1024){notify('Choose an image smaller than 20 MB.');return false}ref=file;$('reference-label').textContent=file?file.name:'Add a reference image';$('reference-note').textContent=file?'Local':'Optional';$('reference-remove').hidden=!file;return true}
$('reference-file').onchange=e=>{if(!reference(e.target.files[0]||null))e.target.value=''};
$('reference-remove').onclick=()=>{$('reference-file').value='';reference(null);$('reference-button').focus()};
$('reference-button').ondragover=e=>{e.preventDefault();e.dataTransfer.dropEffect='copy'};
$('reference-button').ondrop=e=>{e.preventDefault();reference(e.dataTransfer.files[0]||null)};
$('compose-form').onsubmit=e=>{e.preventDefault();const prompt=$('prompt').value.trim();if(!prompt){$('prompt').focus();notify('Write a prompt or try one of the presets.');return;}const seed=previewSeed();if(seed===null)return;const id=++serial,model={mode,seed,look:mode==='video'?0:selected,prompt,ratio:mode==='video'?'16:9':$('aspect').value,setting:mode==='video'?$('length').value:$('quality').value};$('generate').disabled=true;$('generate-label').textContent='Loading sample…';setTimeout(()=>{if(id!==serial)return;display(model);$('generate').disabled=false;$('generate-label').textContent='Create '+mode+' preview';notify(mode==='video'?'Showing the same 4-second sample for any settings.':ref?'Sample ready. The reference stayed on this device.':'Sample ready. No model was called.');if(matchMedia('(max-width: 700px)').matches)$('canvas').scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});},260)};
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!$('studio-view').hidden&&!$('dialog').open&&!$('generate').disabled){e.preventDefault();$('compose-form').requestSubmit();}});
$('save').onclick=()=>{const idx=collection.findIndex(x=>signature(x)===signature(current));if(idx===-1){if(collection.length>=40){notify('Collection is full. Remove a preview first.');return;}collection.unshift({...current})}else collection.splice(idx,1);const stored=persist();syncSave();notify(stored?(idx===-1?'Saved to your collection.':'Removed from your collection.'):'Browser storage unavailable; this change lasts for this session.');};
$('expand').onclick=()=>{const v=current.mode==='video',look=looks[current.look],media=document.createElement(v?'video':'img');media.src=v?look.clip:look.art;if(v){$('preview-video').pause();media.controls=true;media.playsInline=true;media.setAttribute('aria-label','Sample clip');}else media.alt=look.alt;openDialog(look.name,media);};
$('help').onclick=()=>{const info=document.createElement('p');info.textContent='Choose Image or Video and write a prompt, or start with a preset. Create preview loads bundled sample media, not a generation engine. References stay on this device. Video settings are here to show the intended workflow; the demo always plays one four-second sample. Save keeps previews in this browser’s Collection.';openDialog('Studio guide',info);};
$('close-dialog').onclick=()=>$('dialog').close();$('dialog').addEventListener('close',()=>$('dialog-body').replaceChildren());
looks.forEach((look,i)=>{const button=document.createElement('button');button.type='button';button.className='preset';button.innerHTML='<img alt=""><span><strong></strong><small></small></span>'+icon('plus');button.querySelector('img').src=look.art;button.querySelector('strong').textContent=look.name;button.querySelector('small').textContent=look.label;button.onclick=()=>useLook(i);$('preset-grid').append(button);});

for(const button of document.querySelectorAll('[data-demo-panel]')){
 button.addEventListener('click',()=>{
  if(button.dataset.demoMode) setMode(button.dataset.demoMode);
  const panel=$(button.dataset.demoPanel);
  panel.open=true;
  panel.scrollIntoView({block:'nearest'});
  panel.querySelector('summary').focus({preventScroll:true});
 });
}
function demoBatchPrompts(raw){
 if(raw.length>1024*1024)throw Error('Use less than 1 MB of prompt text.');
 let list;
 try{list=JSON.parse(raw)}catch{throw Error('Enter a JSON array such as ["A canyon", "A train platform"].')}
 if(!Array.isArray(list)||!list.length||list.length>50||list.some(x=>typeof x!=='string'||!x.trim()||x.length>12000))
  throw Error('Use 1 to 50 nonempty text prompts, up to 12,000 characters each.');
 return list.map(x=>x.trim());
}
$('demo-batch-file').onchange=async()=>{
 const file=$('demo-batch-file').files[0];
 if(!file)return;
 try{
  if(file.size>1024*1024)throw Error('Choose a JSON file under 1 MB.');
  const list=demoBatchPrompts(await file.text());
  if($('demo-batch-file').files[0]!==file)return;
  $('demo-batch-text').value=JSON.stringify(list,null,2);
  notify('Loaded '+list.length+' prompts on this device.');
 }catch(error){if($('demo-batch-file').files[0]===file)notify(error.message);}
};
$('demo-batch-run').onclick=()=>{
 const result=$('demo-batch-results'), cards=$('demo-batch-cards');
 try{
  const list=demoBatchPrompts($('demo-batch-text').value);
  cards.replaceChildren(...list.map((prompt,i)=>{
   const look=looks[i%looks.length],card=document.createElement('article');
   const image=document.createElement('img'), detail=document.createElement('span');
   const title=document.createElement('strong'),note=document.createElement('small');
   card.className='preset demo-batch-card'; image.src=look.art; image.alt=look.alt; image.loading='lazy';
   title.textContent='Sample '+(i+1)+': '+look.name; note.textContent=prompt;
   detail.append(title,note);card.append(image,detail);return card;
  }));
  result.hidden=false;
  notify(list.length+' sample previews ready. Nothing was generated or sent.');
  result.scrollIntoView({block:'nearest'});
 }catch(error){result.hidden=true;cards.replaceChildren();notify(error.message);}
};
$('demo-silent-run').onclick=()=>{
 serial++;setMode('video');$('generate').disabled=false;
 display({mode:'video',look:0,prompt:'',ratio:'16:9',setting:'4',silent:true});
 notify('Showing the bundled silent sample. No model was called.');
 $('canvas').scrollIntoView({block:'nearest'});
};
setMode('image');counter();display(current);


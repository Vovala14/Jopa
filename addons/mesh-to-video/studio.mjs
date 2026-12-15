import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {saveToCollection} from '../collection.mjs';

const $ = id => document.getElementById(id);
const status = text => { $('status').textContent=text; };
const scene=new T.Scene(), camera=new T.PerspectiveCamera(34,4/3,.01,100);
scene.add(new T.HemisphereLight(0xffffff,0x415775,2.5));
const light=new T.DirectionalLight(0xffffff,2.4); light.position.set(3,5,4); scene.add(light);
let renderer;
try { renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true}); }
catch { status('WebGL is unavailable in this browser.'); throw new Error('WebGL unavailable'); }
renderer.setSize(640,480); $('viewport').append(renderer.domElement);
const loader=new GLTFLoader(), models=[];

function inspectGLB(buf){
  const d=new DataView(buf);
  if(d.byteLength<20 || d.getUint32(0,true)!==0x46546c67 || d.getUint32(4,true)!==2 ||
     d.getUint32(8,true)!==buf.byteLength || d.getUint32(16,true)!==0x4e4f534a)
    throw new Error('Select a valid GLB v2 file.');
  const bytes=d.getUint32(12,true);
  if(bytes>buf.byteLength-20) throw new Error('Invalid GLB metadata.');
  const j=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,bytes)));
  for(const a of [...(j.buffers||[]),...(j.images||[])])
    if(a.uri && !a.uri.startsWith('data:')) throw new Error('External GLB assets are not supported.');
  if(j.extensionsRequired?.some(x=>['KHR_draco_mesh_compression','EXT_meshopt_compression','KHR_texture_basisu'].includes(x)))
    throw new Error('Re-export the GLB without compressed geometry or textures.');
}

function draw(which=$('preview').value){
  scene.background=new T.Color($('color').value);
  const bounds=new T.Box3();
  for(const model of models)bounds.expandByObject(model);
  const center=bounds.isEmpty()?new T.Vector3():bounds.getCenter(new T.Vector3());
  const extent=bounds.isEmpty()?1:bounds.getBoundingSphere(new T.Sphere()).radius;
  const angle=T.MathUtils.degToRad(Number($(which).value)), up=T.MathUtils.degToRad(Number($('elevation').value));
  const distance=Math.max(2,extent*3.9);
  camera.position.set(Math.cos(up)*Math.sin(angle),Math.sin(up),Math.cos(up)*Math.cos(angle));
  camera.position.multiplyScalar(distance).add(center);camera.lookAt(center);renderer.render(scene,camera);
}
function dispose(group){
  group.traverse(n=>{
    n.geometry?.dispose();
    for(const m of n.material?[n.material].flat():[]){
      for(const x of Object.values(m)) if(x?.isTexture){x.image?.close?.();x.dispose();}
      m.dispose();
    }
  });
}
$('meshes').onchange=async()=>{
  const files=[...$('meshes').files];
  if(files.length>3 || files.some(f=>f.size>25*1024*1024)) {status('Select up to three GLBs, 25 MiB per file.');return;}
  const pending=[]; $('meshes').disabled=true; $('render').disabled=true;
  try{
    for(const f of files){
      const bytes=await f.arrayBuffer();inspectGLB(bytes);
      const {scene: asset}=await loader.parseAsync(bytes,'');
      const box=new T.Box3().setFromObject(asset);
      const size=box.getSize(new T.Vector3()), center=box.getCenter(new T.Vector3()), max=Math.max(size.x,size.y,size.z);
      if(box.isEmpty() || !Number.isFinite(max) || max<=0)throw new Error('The GLB contains no usable geometry.');
      asset.position.sub(center); asset.position.y+=size.y/2;
      const normalized=new T.Group(); normalized.add(asset); normalized.scale.setScalar(1.6/max);
      const rig=new T.Group();rig.add(normalized);pending.push({rig, filename:f.name});
    }
    for(const g of models){scene.remove(g);dispose(g);}
    models.splice(0);$('placement').replaceChildren();
    pending.forEach(({rig,filename},i)=>{
      rig.position.x=(i-(pending.length-1)/2)*1.7; models.push(rig);scene.add(rig);
      const field=document.createElement('fieldset');const legend=document.createElement('legend');legend.textContent=filename;field.append(legend);
      for(const [name,min,max,start,step,change] of [
        ['Left / right',-5,5,rig.position.x,.1,v=>rig.position.x=v],['Near / far',-5,5,0,.1,v=>rig.position.z=v],
        ['Scale',.1,3,1,.1,v=>rig.scale.setScalar(v)],['Facing',-180,180,0,1,v=>rig.rotation.y=T.MathUtils.degToRad(v)]
      ]){
        const l=document.createElement('label');l.textContent=name;const x=document.createElement('input');
        Object.assign(x,{type:'range',min,max,step,value:start});x.oninput=()=>{change(Number(x.value));draw();};l.append(x);field.append(l);
      }
      $('placement').append(field);
    });
    draw();status(models.length?models.length+' mesh(es) ready.':'No meshes selected.');
  }catch(e){pending.forEach(m=>dispose(m.rig));status(e.message);}
  finally{$('meshes').disabled=false;$('render').disabled=!local;}
};
for(const id of ['preview','start','end','elevation','color']) $(id).addEventListener('input',()=>draw());
draw();

let graph, output, lastJob;
const local = location.pathname.startsWith('/jopa/addons/mesh-to-video/');
$('render').disabled = !local;
$('server').textContent = local ? 'Connected to this ComfyUI server.' : 'Public preview: you can stage GLBs and download frames here. Open this add-on from your ComfyUI Jopa page to render.';
function addOption(select,text,value){select.add(new Option(text,value));}
$('workflow').onchange=async()=>{
  graph=null;for(const id of ['first','last','promptNode'])$(id).replaceChildren();
  try{
    const f=$('workflow').files[0];
    if(!f||f.size>4*1024*1024)throw new Error('Select an API-format JSON under 4 MiB.');
    const data=JSON.parse(await f.text());const g=data.prompt||data;
    if(Array.isArray(g)||!Object.values(g).length||!Object.values(g).every(n=>n&&typeof n.class_type==='string'&&n.inputs&&typeof n.inputs==='object'))
      throw new Error('This is not an API-format graph. Export API format from ComfyUI.');
    addOption($('last'),'None','');addOption($('promptNode'),'Leave workflow prompt unchanged','');
    for(const [id,n] of Object.entries(g)){
      if(n.class_type==='LoadImage'&&typeof n.inputs.image==='string'){
        for(const s of ['first','last'])addOption($(s),id+' · '+(n._meta?.title||n.class_type),id);
      }
      for(const [key,val] of Object.entries(n.inputs))
        if(typeof val==='string' && /^(text|prompt|positive|text_g|text_l)$/i.test(key))
          addOption($('promptNode'),id+' · '+(n._meta?.title||n.class_type)+' · '+key,JSON.stringify([id,key]));
    }
    if(!$('first').options.length)throw new Error('The workflow needs at least one LoadImage node.');
    graph=g;status('Workflow imported. Confirm the mapped inputs.');
  }catch(e){status(e.message);}
};
function getServer(){
  if (!local) throw new Error('Open this add-on from the Jopa page served by your local ComfyUI.');
  return location.origin+'/api';
}
async function response(u, options){
  let r;
  try{r=await fetch(u,{...options,credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(30000)});}
  catch{throw new Error('Could not reach ComfyUI. Check the URL, server, and allowed origin.');}
  if(!r.ok)throw new Error('ComfyUI returned HTTP '+r.status+'.');return r;
}
async function json(base,path,options){return (await response(base+path,options)).json();}
function makeFrame(which){
  draw(which);
  return new Promise((resolve,reject)=>renderer.domElement.toBlob(b=>b?resolve(b):reject(new Error('Could not capture scene.')),'image/png'));
}
function download(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
$('downloadFrame').onclick=async()=>{if(!models.length){status('Load a GLB first.');return;}try{download(await makeFrame($('preview').value),'jopa-frame.png');}catch(e){status(e.message);}};
async function upload(base,blob){
  const name='jopa-'+crypto.randomUUID()+'.png',data=new FormData();
  data.append('image',blob,name);data.append('type','input');data.append('overwrite','false');
  const f=await json(base,'/upload/image',{method:'POST',body:data});
  if(!f.name)throw new Error('ComfyUI did not return an image filename.');
  return (f.subfolder?f.subfolder+'/':'')+f.name;
}

function findVideo(job){
  for(const node of Object.values(job.outputs||{}))for(const list of Object.values(node))
    if(Array.isArray(list))for(const f of list)
      if(f&&typeof f.filename==='string'&&/\.(mp4|webm|mov|m4v)$/i.test(f.filename))return f;
}
function jobKey(base){return 'jopa.mesh.last:'+base;}
function remember(base,id){lastJob={base,id};try{localStorage.setItem(jobKey(base),id);}catch{}$('resume').hidden=false;}
if(local) try { $('resume').hidden = !localStorage.getItem(jobKey(getServer())); } catch {}
async function waitFor(base,id){
  for(let i=0;i<450;i++){
    const job=(await json(base,'/history/'+encodeURIComponent(id)))[id];
    if(job){
      if(job.status?.status_str==='error')throw new Error('The workflow failed on ComfyUI. Inspect its job history.');
      const f=findVideo(job);
      if(f){
        const q=new URLSearchParams({filename:f.filename,subfolder:f.subfolder||'',type:f.type||'output'});
        output={filename:f.filename,url:base+'/view?'+q};
        $('video').src=output.url;$('video').hidden=false;$('result').hidden=false;
        status('Video ready.');return;
      }
      if(job.status?.completed||job.status?.status_str==='success')throw new Error('Workflow finished, but no supported video output was found.');
    }
    status('Waiting for ComfyUI… Job '+id);
    await new Promise(r=>setTimeout(r,2000));
  }
  throw new Error('Still waiting. Use Check last job later.');
}
async function busy(fn){
  $('render').disabled=$('resume').disabled=$('meshes').disabled=true;
  try{await fn();}catch(e){status(e.message);}
  finally{$('render').disabled=$('resume').disabled=$('meshes').disabled=false;draw();}
}
$('render').onclick=()=>busy(async()=>{
  const base=getServer();
  if(!models.length||!graph)throw new Error('Load a GLB and API workflow first.');
  const first=$('first').value,last=$('last').value;
  if(last&&last===first)throw new Error('Opening and closing anchors need different LoadImage nodes.');
  const p=structuredClone(graph), map=$('promptNode').value;
  if(map){const [n,k]=JSON.parse(map);p[n].inputs[k]=$('prompt').value;}
  if(!map&&$('prompt').value.trim())throw new Error('Select the workflow input that should receive the motion prompt.');
  const open=await makeFrame('start'), close=last?await makeFrame('end'):null;
  status('Uploading reference frames to ComfyUI…');
  p[first].inputs.image=await upload(base,open);
  if(last)p[last].inputs.image=await upload(base,close);
  const res=await json(base,'/prompt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt:p})});
  if(!res.prompt_id)throw new Error('ComfyUI did not accept the workflow.');
  remember(base,String(res.prompt_id));await waitFor(base,String(res.prompt_id));
});
$('resume').onclick=()=>busy(async()=>{
  const base=getServer(), id=lastJob?.base===base?lastJob.id:localStorage.getItem(jobKey(base));
  if(!id)throw new Error('No saved job for this server.');
  await waitFor(base,id);
});
async function useVideo(save){
  if(!output)return;
  const current=output;
  try{
    const blob=await (await response(current.url)).blob();
    if(!blob.size||!(/^(video\/|application\/octet-stream)/i.test(blob.type)))throw new Error('ComfyUI did not return a video file.');
    if(save){await saveToCollection({blob,title:current.filename,kind:'video',filename:current.filename,source:'Mesh to Video'});status('Saved to browser Collection.');}
    else download(blob,current.filename);
  }catch(e){status(e.message);}
}
$('download').onclick=()=>useVideo(false);
$('save').onclick=()=>useVideo(true);

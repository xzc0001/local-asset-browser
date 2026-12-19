'use strict';
globalThis.LocalCatalog=(()=>{
 const extMap={png:['image','image/png'],jpg:['image','image/jpeg'],jpeg:['image','image/jpeg'],webp:['image','image/webp'],bmp:['image','image/bmp'],avif:['image','image/avif'],gif:['animation','image/gif'],apng:['animation','image/png'],wav:['audio','audio/wav'],ogg:['audio','audio/ogg'],opus:['audio','audio/ogg'],mp3:['audio','audio/mpeg'],flac:['audio','audio/flac'],m4a:['audio','audio/mp4'],mp4:['video','video/mp4'],webm:['video','video/webm'],ogv:['video','video/ogg']};
 const supported=new Set(['sgl','ao','pak']);
 const entries=new Map(), sessions=new Map(), urls=new Map(), inFlight=new Map();let packRows=[], flat=[],gen=0;
 const cancelled=s=>{if(s?.aborted)throw new DOMException('aborted','AbortError');};
 const integer=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
 const token=(id,mode)=>'/media/'+id+'/'+mode;
 const mediaPattern=/^\/media\/([fp][0-9]{1,7}(?:_[0-9]{1,7})?)\/(original|thumb|frame[0-9]{1,4})$/;
 function clear(){
  gen++;for(const w of sessions.values())w.stop();sessions.clear();
  for(const u of urls.values())URL.revokeObjectURL(u);urls.clear();inFlight.clear();entries.clear();flat=[];packRows=[];
 }
 function spawn(pack){
  const bloburl=URL.createObjectURL(new Blob([globalThis.LocalAssetWorkerSource],{type:'text/javascript'}));let w;
  try{w=new Worker(bloburl);}catch(e){URL.revokeObjectURL(bloburl);throw e;}
  let job,t=0,dead=false,tail=Promise.resolve();
  const stop=()=>{if(dead)return;dead=true;w.terminate();URL.revokeObjectURL(bloburl);if(job){clearTimeout(job.timer);job.reject(Error('local worker stopped'));job=null;}};
  w.onerror=stop;
  w.onmessage=({data:r})=>{if(job&&job.id===r.id){const a=job;job=null;clearTimeout(a.timer);if(r.error)a.reject(Error('unsupported local record'));else a.resolve(r);}};
  function call(op,args={}){
   const p=tail.then(()=>new Promise((resolve,reject)=>{
    if(dead){reject(Error('local worker closed'));return;}
    const id=++t;job={id,resolve,reject,timer:setTimeout(stop,16000)};
    try{w.postMessage({op,id,...args});}catch{stop();}
   }));
   tail=p.catch(()=>{});return p;
  }
  const ready=call('open',{format:pack.ext,file:pack.file});
  return {stop,call,ready};
 }
 function getSession(pack){
  if(sessions.has(pack.id)){const s=sessions.get(pack.id);sessions.delete(pack.id);sessions.set(pack.id,s);return s;}
  const s=spawn(pack);sessions.set(pack.id,s);
  if(sessions.size>3){const key=sessions.keys().next().value;sessions.get(key).stop();sessions.delete(key);}
  return s;
 }
 function short(s){return String(s).replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,230);}
 function addFiles(items){
  clear();
  const count=Math.min(items.length,20000);
  for(let i=0;i<count;i++){
   const file=items[i],ext=String(file.name.split('.').at(-1)||'').toLowerCase(),name=short(file.name),path=short(file.webkitRelativePath||file.name);
   if(supported.has(ext)){
    const p={id:'p'+i,ext,name,path,file,key:ext+'/'+i+'-'+name,items:[],cursor:0,total:null,ended:false,scanning:null};packRows.push(p);
   }else if(Object.hasOwn(extMap,ext)&&file.size<=256*1024*1024){
    const [kind,mime]=extMap[ext],id='f'+i;
    const a={id,name,path,kind,mime,source:'本地导入',count:kind==='animation'?1:0,file};
    a.url=token(id,'original');if(['image','animation'].includes(kind))a.thumb=a.url;
    entries.set(id,a);flat.push(a);
   }
  }
  flat.sort((a,b)=>a.path.localeCompare(b.path,'zh-CN',{numeric:true}));
  packRows.sort((a,b)=>a.path.localeCompare(b.path,'zh-CN',{numeric:true}));
  return {total:flat.length+packRows.length,pack:!flat.length&&packRows[0]?.key};
 }
 function makeRow(p,row){
   const index=row.index,id=p.id+'_'+index,kind=row.kind,name=row.label||p.name.replace(/\.[^.]+$/,'')+' · '+index;
   const a={id,pack:p.key,kind,mime:kind==='audio'?'audio/wav':p.ext.toUpperCase()+' · PNG预览',source:p.name,path:p.path+'#'+index,count:row.frames,slot:index,index,p,name};
   a.url=kind==='audio'?token(id,'original'):token(id,'frame0');
   if(kind!=='audio')a.thumb=token(id,'thumb');
   entries.set(id,a);return a;
 }
 async function scan(p,minRows,term,kind,signal){
  cancelled(signal);
  const epoch=gen;
  const allow=a=>matches(a,term,kind);
  let chunks=0;
  while(!p.ended&&p.items.filter(allow).length<minRows&&chunks<90){
   cancelled(signal);if(epoch!==gen)throw new DOMException('stale','AbortError');
   if(!p.scanning){
    const start=p.cursor;
    p.scanning=(async()=>{
      try{
       const s=getSession(p);if(p.total===null)p.total=(await s.ready).count;else await s.ready;
       if(start>=p.total){p.ended=true;return;}
       const result=await s.call('list',{index:start});
       if(epoch!==gen)return;
       for(const r of result.items){if(integer(r.index,start,start+23))p.items.push(makeRow(p,r));}
       p.cursor=Math.min(p.total,p.cursor+24);p.ended=p.cursor>=p.total;
      }catch{
       if(epoch===gen){p.ended=true;p.error=true;}
      }finally{p.scanning=null;}
    })();
   }
   await p.scanning;chunks++;
  }
 }
 function fits(p,k){return !k||k==='all'||p.ext==='pak'&&k==='audio'||p.ext!=='pak'&&(k==='image'||k==='animation');}
 function matches(a,q,k){
  if(k&&k!=='all'&&a.kind!==k)return false;
  if(!q)return true;
  const n=/^#?[0-9]+$/.test(q)?Number(q.replace(/^#/,'')):null;
  return (n!==null&&a.slot===n)||a.path.toLowerCase().includes(q)||a.name.toLowerCase().includes(q);
 }
 function meta(a){
  const {file,p,index,...m}=a;return m;
 }
 async function detail(a,signal){
  const item=meta(a);
  if(a.p&&a.kind!=='audio'){
   const r=await getSession(a.p).call('frame',{index:a.index,frame:0});cancelled(signal);
   item.width=r.width;item.height=r.height;
   if(a.kind==='animation')item.frames=Array.from({length:Math.min(a.count,2048)},(_,j)=>({url:token(a.id,'frame'+j),name:'第 '+(j+1)+' 帧'}));
  }else if(!a.p&&a.kind==='animation')item.frames=[{url:a.url,name:a.name}];
  if(!a.p)item.originalUrl=a.url;
  return item;
 }
 async function api(raw,signal){
  cancelled(signal);
  const u=new URL(raw,'http://local.invalid');
  if(u.pathname==='/api/meta'){
   const counts={};for(const v of entries.values())counts[v.kind]=(counts[v.kind]||0)+1;return {counts};
  }
  if(u.pathname==='/api/source-packs'){
   return {packs:packRows.filter(p=>fits(p,u.searchParams.get('kind'))).map(p=>({path:p.key,count:p.total,display:p.name,label:p.path}))};
  }
  if(u.pathname.startsWith('/api/assets/')){
   const a=entries.get(decodeURIComponent(u.pathname.slice('/api/assets/'.length)));
   if(!a)throw Error('unknown local entry');
   return detail(a,signal);
  }
  if(u.pathname!=='/api/assets')throw Error('no network implementation');
  const q=(u.searchParams.get('q')||'').slice(0,160).trim().toLowerCase(), k=u.searchParams.get('kind')||'', key=u.searchParams.get('pack')||'';
  const page=Math.max(1,Math.min(2500,Number(u.searchParams.get('page'))||1)),limit=Math.max(1,Math.min(48,Number(u.searchParams.get('limit'))||48));
  const chosen=packRows.find(p=>p.key===key), begin=(page-1)*limit, upto=begin+limit+1;
  if(chosen)await scan(chosen,upto,q,k,signal);
  let all=chosen?chosen.items.filter(a=>matches(a,q,k)):flat.filter(a=>matches(a,q,k));
  let maybe=false;
  if(!chosen&&!key){
   for(const p of packRows){
    if(!fits(p,k))continue;
    if(all.length>=upto){maybe=maybe||!p.ended||p.items.some(a=>matches(a,q,k));break;}
    await scan(p,upto-all.length,q,k,signal);
    all=all.concat(p.items.filter(a=>matches(a,q,k)));
    maybe=maybe||!p.ended;
   }
  }else maybe=Boolean(chosen&&!chosen.ended);
  cancelled(signal);
  return {page,limit,total:all.length+(maybe?1:0),items:all.slice(begin,begin+limit).map(meta),partial:maybe};
 }
 function has(raw){return typeof raw==='string'&&mediaPattern.test(raw);}
 async function blob(raw){
  const m=mediaPattern.exec(String(raw));
  const a=m&&entries.get(m[1]);if(!a)throw Error('unknown local media');
  if(!a.p)return a.file.slice(0,a.file.size,a.mime);
  const w=getSession(a.p);
  if(a.kind==='audio')return (await w.call('audio',{index:a.index})).audio;
  const idx=m[2]==='thumb'?0:Number(m[2].replace('frame',''));
  if(!integer(idx,0,2047))throw Error('unknown frame');
  const r=await w.call('frame',{index:a.index,frame:idx});
  const c=document.createElement('canvas');c.width=r.width;c.height=r.height;
  c.getContext('2d').putImageData(new ImageData(r.pixels,r.width,r.height),0,0);
  const thumb=m[2]==='thumb',scale=thumb?Math.min(1,208/c.width,144/c.height):1;
  let f=c;
  if(scale<1){f=document.createElement('canvas');f.width=Math.max(1,Math.round(c.width*scale));f.height=Math.max(1,Math.round(c.height*scale));const cx=f.getContext('2d');cx.imageSmoothingEnabled=false;cx.drawImage(c,0,0,f.width,f.height);}
  return new Promise((r,j)=>f.toBlob(b=>b?r(b):j(Error('cannot create frame')),'image/png'));
 }
 async function resolve(raw){
  if(urls.has(raw))return urls.get(raw);
  if(inFlight.has(raw))return inFlight.get(raw);
  const epoch=gen;
  const x=blob(raw).then(b=>{
    if(epoch!==gen)throw new DOMException('stale','AbortError');
    const u=URL.createObjectURL(b);urls.set(raw,u);
    if(urls.size>128){const first=urls.keys().next().value;const stale=urls.get(first);urls.delete(first);URL.revokeObjectURL(stale);}
    return u;
  }).finally(()=>inFlight.delete(raw));
  inFlight.set(raw,x);return x;
 }
 window.addEventListener('pagehide',clear);
 return Object.freeze({has,blob,resolve,api,addFiles,clear});
})();


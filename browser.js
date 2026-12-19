'use strict';
const byId=(id)=>document.getElementById(id);
const dom={}; for(const id of ['folder','files','reset','search','kind','status','entries','more','title','hint','media'])dom[id]=byId(id);
const types = {
 png:['image','image/png'],jpg:['image','image/jpeg'],jpeg:['image','image/jpeg'],gif:['image','image/gif'],webp:['image','image/webp'],avif:['image','image/avif'],bmp:['image','image/bmp'],
 wav:['audio','audio/wav'],mp3:['audio','audio/mpeg'],ogg:['audio','audio/ogg'],opus:['audio','audio/ogg'],flac:['audio','audio/flac'],m4a:['audio','audio/mp4'],
 mp4:['video','video/mp4'],webm:['video','video/webm'],ogv:['video','video/ogg'],
 sgl:['archive'],ao:['archive'],pak:['archive'],zip:['archive'],tar:['archive']
};
const maxFiles=20000, maxPreview=256*1024*1024, pageSize=80;
let rows=[], active=null, url=null, token=0, shown=pageSize, truncated=false;
function closeMedia(){
 globalThis.LocalAssetPackageViewer?.stop(); token+=1;
 for(const el of dom.media.children) {if(el instanceof HTMLMediaElement){el.pause();el.removeAttribute('src');el.load();}else el.removeAttribute('src');}
 dom.media.replaceChildren(); if(url){URL.revokeObjectURL(url);url=null;}
}
function emptyPreview(){closeMedia();active=null;dom.title.textContent='未选择文件';dom.hint.textContent='选择一个文件预览。可以在本机打开支持的资源包。';}
function classify(name){
 const ext=name.includes('.')?name.split('.').at(-1).toLowerCase():'';
 return Object.hasOwn(types,ext)?types[ext]:['other'];
}
function collect(list){
 const next=[];const n=Math.min(list.length,maxFiles);
 for(let i=0;i<n;i++){
   const file=list[i], path=file.webkitRelativePath||file.name;
   const [category,mime]=classify(file.name);
   next.push({file,path,category,mime});
 }
 next.sort((a,b)=>a.path.localeCompare(b.path,undefined,{numeric:true}));
 rows=next;truncated=list.length>n; shown=pageSize; emptyPreview();
 dom.search.value='';dom.kind.value='all';paint();
}
function select(row){
 closeMedia();active=row;dom.title.textContent=row.file.name;
 const details=Math.round(row.file.size/1024*10)/10+' KB';
 if(row.category==='archive'&&globalThis.LocalAssetPackageViewer?.show(row.file,dom.media,dom.hint))return;
 if(!row.mime){dom.hint.textContent=(row.category==='archive'?'按扩展名识别：仅列出，未验证包内容，也不会解包。':'此格式只列出，不读取或执行。')+' '+details;return;}
 if(row.file.size>maxPreview){dom.hint.textContent='文件超过 256 MiB，保留在列表中但不预览。';return;}
 dom.hint.textContent=details;
 const tag=row.category==='image'?'img':row.category;
 const el=document.createElement(tag), expected=token;
 if(tag==='img')el.alt=row.file.name;
 else {el.controls=true;el.preload='metadata';if(tag==='video')el.playsInline=true;}
 el.addEventListener('error',()=>{if(token===expected)dom.hint.textContent='此文件无法解码，可能是格式不受此浏览器支持或内容无效。';},{once:true});
 url=URL.createObjectURL(row.file.slice(0,row.file.size,row.mime));el.src=url;dom.media.append(el);
}
function paint(){
 const query=dom.search.value.trim().toLowerCase(), category=dom.kind.value;
 const filtered=rows.filter(r=>(category==='all'||r.category===category)&&(!query||r.path.toLowerCase().includes(query)));
 dom.status.textContent=rows.length?('已显示 '+Math.min(filtered.length,shown)+' / '+filtered.length+' 项'+(truncated?'；仅索引前 20,000 项':'')):'还没有导入文件。';
 const fragment=document.createDocumentFragment();
 for(const row of filtered.slice(0,shown)){
   const li=document.createElement('li'),btn=document.createElement('button'),name=document.createElement('span'),metadata=document.createElement('small');
   btn.type='button';btn.setAttribute('aria-pressed',String(row===active));
   name.textContent=row.file.name;metadata.textContent=row.path===row.file.name?'':row.path;
   btn.append(name,metadata);btn.addEventListener('click',()=>{dom.entries.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false');btn.setAttribute('aria-pressed','true');select(row);});
   li.append(btn);fragment.append(li);
 }
 dom.entries.replaceChildren(fragment);dom.more.hidden=shown>=filtered.length;
}
for(const picker of [dom.folder,dom.files])picker.addEventListener('change',()=>{if(picker.files?.length)collect(picker.files);picker.value='';});
dom.reset.addEventListener('click',()=>{rows=[];truncated=false;emptyPreview();dom.search.value='';dom.kind.value='all';shown=pageSize;paint();});
for(const control of [dom.search,dom.kind])control.addEventListener('input',()=>{shown=pageSize;paint();});
dom.more.addEventListener('click',()=>{shown+=pageSize;paint();if(dom.more.hidden)dom.entries.querySelector('li:last-child button')?.focus();});
window.addEventListener('pagehide',emptyPreview);
paint();


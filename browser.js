'use strict';
(()=> {
const d=id=>document.getElementById(id), grid=d('grid'), detail=d('detail'), media=d('media'), tabs=d('tabs');
const typings={
 png:['image','image/png'],jpg:['image','image/jpeg'],jpeg:['image','image/jpeg'],webp:['image','image/webp'],avif:['image','image/avif'],bmp:['image','image/bmp'],
 gif:['animation','image/gif'],apng:['animation','image/png'],
 wav:['audio','audio/wav'],mp3:['audio','audio/mpeg'],flac:['audio','audio/flac'],ogg:['audio','audio/ogg'],opus:['audio','audio/ogg'],m4a:['audio','audio/mp4'],
 mp4:['video','video/mp4'],webm:['video','video/webm'],ogv:['video','video/ogg'],
 sgl:['archive'],ao:['archive'],pak:['archive'],zip:['archive'],tar:['archive']};
const trans={image:'ͼƬ',animation:'����',audio:'��Ƶ',video:'��Ƶ',archive:'��Դ��',other:'����'};
const pageSize=24, maxFile=256*1024*1024, maxBatches=10;
let files=[],archiveList=[],kind='all',selected=null,engine=null,token=0,page=1,loaded=0,batches=0,available=0,busy=false,queuedJump=null,opened=null;
let modalToken=0,activeAsset=null,activeFrame=0,frameLoading=false,player=null,modalUrl=null,lastButton=null;
const thumbUrls=new Set();
function bounds(n,min,max){return Number.isInteger(n)&&n>=min&&n<=max}
function info(file,n){
 const path=file.webkitRelativePath||file.name,ext=file.name.includes('.')?file.name.split('.').at(-1).toLowerCase():'';
 const [type,mime]=Object.hasOwn(typings,ext)?typings[ext]:['other'];
 return {id:n,file,path,type,mime,ext,title:file.name};
}
function workerFor(row){
 if(typeof globalThis.LocalAssetWorkerSource!=='string')throw Error();
 const u=URL.createObjectURL(new Blob([globalThis.LocalAssetWorkerSource],{type:'text/javascript'}));
 let w;try{w=new Worker(u);}catch(e){URL.revokeObjectURL(u);throw e;}
 let closed=false,last=0,job=null,tail=Promise.resolve();
 const clean=()=>{closed=true;w.terminate();URL.revokeObjectURL(u);if(job){clearTimeout(job.timer);job.reject(Error());job=null;}};
 w.onmessage=({data:x})=>{
  if(!job||x.id!==job.id)return;
  const j=job;job=null;clearTimeout(j.timer);
  if(x.error)j.reject(Error());else j.resolve(x);
 };
 w.onerror=clean;
 function call(op,args){
  const next=tail.then(()=>new Promise((resolve,reject)=>{
   if(closed){reject(Error());return;}
   const id=++last;
   job={id,resolve,reject,timer:setTimeout(clean,12000)};
   try{w.postMessage({id,op,...args});}catch{clean();}
  }));
  tail=next.catch(()=>{});return next;
 }
 return {call,close:clean,ready:call('open',{file:row.file,format:row.ext})};
}
const thumbObserver=new IntersectionObserver(entries=>{
 for(const e of entries)if(e.isIntersecting){thumbObserver.unobserve(e.target);e.target.loadAsset?.();}
},{rootMargin:'80px'});
function disposeThumbnails(){
 thumbObserver.disconnect();for(const u of thumbUrls)URL.revokeObjectURL(u);thumbUrls.clear();
}
function closeModal(){
 modalToken++;frameLoading=false;
 if(player){clearInterval(player);player=null;}d('play').textContent='����';
 if(modalUrl){URL.revokeObjectURL(modalUrl);modalUrl=null;}
 media.replaceChildren();activeAsset=null;
}
detail.addEventListener('close',()=>{closeModal();lastButton?.focus();lastButton=null;});
d('close').addEventListener('click',()=>detail.close());
d('pixel').addEventListener('click',()=>d('pixel').setAttribute('aria-pressed',String(media.classList.toggle('pixel'))));
d('framePrev').addEventListener('click',()=>drawFrame(Math.max(0,activeFrame-1)));
d('frameNext').addEventListener('click',()=>drawFrame(Math.min((activeAsset?.frames||1)-1,activeFrame+1)));
d('play').addEventListener('click',()=>{
 if(player){clearInterval(player);player=null;d('play').textContent='����';return;}
 if((activeAsset?.frames||0)<2)return;
 d('play').textContent='��ͣ';player=setInterval(()=>{if(!frameLoading&&activeAsset)drawFrame((activeFrame+1)%activeAsset.frames);},130);
});
function paintCanvas(target,result,thumb=false){
 const c=document.createElement('canvas');c.width=result.width;c.height=result.height;
 c.getContext('2d').putImageData(new ImageData(result.pixels,result.width,result.height),0,0);
 if(!thumb||Math.max(c.width,c.height)<=196){target.replaceChildren(c);return;}
 const p=document.createElement('canvas'),ratio=196/Math.max(c.width,c.height);
 p.width=Math.max(1,Math.round(c.width*ratio));p.height=Math.max(1,Math.round(c.height*ratio));
 const ctx=p.getContext('2d');ctx.imageSmoothingEnabled=false;ctx.drawImage(c,0,0,p.width,p.height);target.replaceChildren(p);
}
function showPlayer(file,type,target){
 if(modalUrl)URL.revokeObjectURL(modalUrl);
 modalUrl=URL.createObjectURL(file);
 const el=document.createElement(type==='animation'||type==='image'?'img':type);
 if(el.tagName==='IMG')el.alt=activeAsset?.title||'';else{el.controls=true;el.preload='metadata';if(el.tagName==='VIDEO')el.playsInline=true;}
 el.addEventListener('error',()=>{if(activeAsset)d('detailNote').textContent='������޷�Ԥ�����ļ���';},{once:true});
 el.src=modalUrl;target.replaceChildren(el);
}
async function drawFrame(n){
 const current=activeAsset,epoch=modalToken,work=engine;
 if(!current?.host||!work||frameLoading)return;
 frameLoading=true;
 try{
  const r=await work.call('frame',{index:current.index,frame:n});
  if(epoch!==modalToken)return;activeFrame=n;paintCanvas(media,r);
  d('frameText').textContent=(n+1)+' / '+current.frames;
  d('detailNote').textContent=r.width+' �� '+r.height;
  d('framePrev').disabled=n===0;d('frameNext').disabled=n+1===current.frames;
 }catch{if(epoch===modalToken){media.replaceChildren();d('detailNote').textContent='�����Ŀ��֡�ݲ�֧��Ԥ����';}}
 finally{if(epoch===modalToken)frameLoading=false;}
}
async function openCard(a,button){
 if(a.type==='archive'&&!a.host){openView(a);return;}
 closeModal();activeAsset=a;lastButton=button;
 const epoch=modalToken;d('detailTitle').textContent=a.title;d('detailNote').textContent='���ڱ��ض�ȡ��';d('frames').hidden=!(a.host&&a.kind!=='audio');
 d('play').disabled=(a.frames||0)<2;d('frameText').textContent='';
 if(!detail.open)detail.showModal();
 if(a.host){
  if(a.kind==='audio'){
   try{const r=await engine.call('audio',{index:a.index});if(epoch!==modalToken)return;
    showPlayer(r.audio,'audio',media);d('detailNote').textContent=r.rate+' Hz �� '+r.channels+' ���� �� '+r.seconds.toFixed(2)+' ��';}
   catch{if(epoch===modalToken)d('detailNote').textContent='�����Ŀ���ǵ�ǰ֧�ֵ� PCM WAV��';}
  }else drawFrame(0);
 }else if(a.mime&&a.file.size<=maxFile){
  const type=a.mime.startsWith('image/')?'image':a.type;showPlayer(a.file.slice(0,a.file.size,a.mime),type,media);
  d('detailNote').textContent=a.path;
 }else d('detailNote').textContent='���ļ���ʽ���С��֧�ֱ���Ԥ����';
}
function card(a){
 const b=document.createElement('button'),frame=document.createElement('div'),title=document.createElement('strong'),sm=document.createElement('small');
 b.type='button'; b.className='card';frame.className='thumb';frame.setAttribute('aria-hidden','true');
 title.textContent=a.title;
 const t=a.host?a.kind:a.type;
 sm.textContent=trans[t]+(a.frames>1?' �� '+a.frames+' ֡':'')+(a.type==='archive'?' �� '+a.ext.toUpperCase():'');
 frame.textContent=t==='audio'?'?':t==='video'?'?':a.type==='archive'?'?':'Ԥ��';
 if((a.host&&['image','animation'].includes(t))||(!a.host&&a.mime?.startsWith('image/')&&a.file.size<=maxFile)){
  const epoch=token,work=engine;
  frame.loadAsset=async()=>{
   if(epoch!==token||!frame.isConnected)return;
   try{
    if(a.host){const d=await work.call('frame',{index:a.index,frame:0});if(epoch===token&&frame.isConnected)paintCanvas(frame,d,true);}
    else{const img=document.createElement('img');img.alt='';const u=URL.createObjectURL(a.file.slice(0,a.file.size,a.mime));thumbUrls.add(u);img.src=u;frame.replaceChildren(img);}
   }catch{if(frame.isConnected)frame.textContent='��֧��Ԥ��';}
  };
  thumbObserver.observe(frame);
 }
 b.append(frame,title,sm);b.addEventListener('click',()=>openCard(a,b));return b;
}
function localMatches(){
 const term=d('search').value.trim().toLowerCase();
 return files.filter(f=>(kind==='all'||f.type===kind||f.type==='archive'&&((kind==='audio'&&f.ext==='pak')||(['image','animation'].includes(kind)&&['sgl','ao'].includes(f.ext))))&&(!term||f.path.toLowerCase().includes(term)));
}
function archiveTitle(n,label){return n+1+(label?' �� '+label:'');}
function sidebar(){
 const q=d('packFilter').value.trim().toLowerCase(),parent=d('packs');
 const expanded=new Set([...parent.querySelectorAll('details[open]')].map(x=>x.dataset.ext));
 const wasEmpty=!parent.querySelector('details');parent.replaceChildren();
 function pick(label,row){
  const b=document.createElement('button');b.className='pack-item';b.type='button';b.textContent=label;
  b.setAttribute('aria-current',String(row===selected));b.addEventListener('click',()=>openView(row));return b;
 }
 parent.append(pick('ȫ����Դ��',null));
 for(const [ext,items] of new Map(archiveList.map(a=>a.ext).map(e=>[e,archiveList.filter(a=>a.ext===e&&(!q||a.path.toLowerCase().includes(q)))]))){
  if(!items.length)continue;
  const g=document.createElement('details'),s=document.createElement('summary');
  g.className='pack-group';g.dataset.ext=ext;g.open=wasEmpty||expanded.has(ext)||Boolean(q)||selected?.ext===ext;
  s.textContent=ext.toUpperCase()+' ��Դ�� �� '+items.length;g.append(s);
  for(const row of items){const p=pick(row.title,row);p.title=row.path;g.append(p);}
  parent.append(g);
 }
}
function bar(){
 d('page').value=String(page);d('page').max=String(Math.max(1,Math.ceil(available/pageSize)));
 d('pages').textContent='/ '+Math.max(1,Math.ceil(available/pageSize));
 d('prev').disabled=busy||page<=1;d('next').disabled=busy||loaded>=available;
 d('jump').disabled=busy||!available;
 d('more').hidden=loaded>=available||busy||batches<maxBatches;
 d('clear').disabled=!files.length;
}
function setEmpty(title,message,show=true){
 const e=d('empty');e.hidden=!show;e.querySelector('h1').textContent=title;e.querySelector('p').textContent=message;
}
function status(t){d('state').textContent=t;}
async function openView(row){
 const epoch=++token;engine?.close();engine=null;opened=null;selected=row;page=1;loaded=0;batches=0;available=0;busy=false;queuedJump=null;
 if(detail.open)detail.close();disposeThumbnails();grid.replaceChildren();sidebar();bar();
 if(!row){if(!files.length){setEmpty('�����Լ����ز�','�Ӷ��������ļ��л�ѡ�񵥸���Դ�����ļ�ֻ�ڱ�����ȡ��');status('��δ����');return;}
   return batch();}
 if(!['sgl','ao','pak'].includes(row.ext)){setEmpty('������Ŀǰֻ���г�','�����Դ�����ڵ�ǰ���֧�ַ�Χ�ڡ�');status('δ���');return;}
 status('���ڱ�����ȡ��������');setEmpty('', '',false);
 try{const w=workerFor(row);engine=w;const result=await w.ready;if(epoch!==token)return;opened=result;return batch();}
 catch{if(epoch!==token)return;setEmpty('�޷��������Դ��','���𻵡����޻����ð汾δ֧�֡�û���޸�ԭ�ļ���');status('���޷���ȡ');bar();}
}
async function batch(){
 if(busy)return;
 const epoch=token,work=engine;
 const direct=selected?null:localMatches();
 available=selected?(opened?.count||0):direct.length;
 if(loaded>=available){bar();return;}
 busy=true;bar();
 try{
   let list;
   if(selected){
    const query=d('search').value.trim().toLowerCase(),n=/^#?\d+$/.test(query)?Number(query.replace(/^#/,'')):0;
    const reply=await work.call('list',{index:loaded});
    if(epoch!==token)return;
    list=reply.items.map(m=>({...m,host:selected,title:archiveTitle(m.index,m.label)})).filter(a=>(kind==='all'||kind===a.kind)&&(!query||(n>0?a.index+1===n:a.title.toLowerCase().includes(query)||a.host.path.toLowerCase().includes(query))));
   }else list=direct.slice(loaded,loaded+pageSize);
   if(epoch!==token)return;
   for(const r of list)grid.append(card(r));
   loaded=Math.min(available,loaded+pageSize);batches++;
   if(!grid.children.length)setEmpty('��һ��û��ƥ��Ŀ�Ԥ����Ŀ',selected?'�ɻ����ࡢ������������������������ղۺ�δ֪��ʽ����ʾ��':'������������������ʡ�');
   else setEmpty('','',false);
   status(selected?'Ԥ�� '+grid.children.length+' �� �� ��ɨ�� '+loaded+' / '+available+' ��':'������ '+grid.children.length+' / '+available+' ��');
 }catch{
  if(epoch!==token)return;status('������Ŀ��δ��ȡ');if(!grid.children.length)setEmpty('��ʱ�޷���ȡ������Ŀ','��ѡ��һҳ�����´򿪰���');
 }finally{
  if(epoch===token){busy=false;bar();if(loaded<available&&batches<maxBatches)queueInView();if(queuedJump!==null){const v=queuedJump;queuedJump=null;go(v);}}
 }
}
function go(n){
 if(!bounds(n,1,Math.max(1,Math.ceil(available/pageSize))))return;
 if(busy){queuedJump=n;return;}
 page=n;loaded=(n-1)*pageSize;batches=0;disposeThumbnails();grid.replaceChildren();
 d('sentinel').scrollIntoView({block:'nearest'});batch();
}
function queueInView(){
 requestAnimationFrame(()=>{if(!busy&&batches<maxBatches&&batchAllowed()&&d('sentinel').getBoundingClientRect().top<window.innerHeight+120)batch();});
}
const batchAllowed=()=>loaded<available&&files.length>0&&(!selected||opened);
new IntersectionObserver(entries=>{if(entries.some(a=>a.isIntersecting)&&!busy&&batches<maxBatches&&batchAllowed())batch();},{rootMargin:'120px'}).observe(d('sentinel'));
function onImport(input){
 if(!input.files?.length)return;
 const limit=Math.min(input.files.length,20000),rows=[];
 for(let i=0;i<limit;i++){const f=info(input.files[i],i);if(f.type!=='other')rows.push(f);}
 files=rows.sort((a,b)=>a.path.localeCompare(b.path,undefined,{numeric:true}));archiveList=files.filter(f=>f.type==='archive');
 const pick=archiveList.length&&files.every(f=>f.type==='archive')?archiveList.find(f=>['sgl','ao','pak'].includes(f.ext)):null;
 if(input.files.length>limit)status('����ȡǰ 20,000 ��');
 input.value='';d('search').value='';d('packFilter').value='';openView(pick||null);
}
for(const x of ['folder','files'])d(x).addEventListener('change',e=>onImport(e.currentTarget));
d('packFilter').addEventListener('input',sidebar);
tabs.addEventListener('click',e=>{const b=e.target.closest('[data-kind]');if(!b)return;
 kind=b.dataset.kind;for(const item of tabs.querySelectorAll('button'))item.setAttribute('aria-pressed',String(item===b));restart();});
function restart(){
 const row=selected,term=d('search').value.trim(),n=/^#?\d+$/.test(term)?Number(term.replace(/^#/,'')):null;
 if(row&&opened&&n&&n<=opened.count){go(Math.ceil(n/pageSize));return;}
 openView(row);
}
let searching;d('search').addEventListener('input',()=>{clearTimeout(searching);searching=setTimeout(restart,100);});
d('prev').addEventListener('click',()=>go(page-1));d('next').addEventListener('click',()=>go(Math.floor(loaded/pageSize)+1));
d('jump').addEventListener('click',()=>go(Number(d('page').value)));d('page').addEventListener('keydown',e=>{if(e.key==='Enter')go(Number(e.currentTarget.value));});
d('more').addEventListener('click',()=>go(Math.floor(loaded/pageSize)+1));
d('clear').addEventListener('click',()=>{files=[];archiveList=[];d('search').value='';d('packFilter').value='';openView(null);});
d('home').addEventListener('click',e=>{e.preventDefault();openView(null);});
openView(null);
})();


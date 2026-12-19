'use strict';
globalThis.LocalAssetPackageViewer=(()=>{
 let teardown=null;
 function stop(){const f=teardown;teardown=null;f?.();}
 function show(file,container,hint){
   stop();
   const ext=file.name.split('.').at(-1).toLowerCase();
   if(ext!=='sgl'&&ext!=='ao')return false;
   let worker,active=true,serial=0,pending=null,timer=null,selected=-1,frame=0,frames=0,count=0,start=0;
   const text=(value)=>{hint.textContent=value;};
   if(typeof globalThis.LocalAssetWorkerSource!=='string'){text('解包模块不可用。请重新解压完整的源码包。');return true;}
   let url;
   try{url=URL.createObjectURL(new Blob([globalThis.LocalAssetWorkerSource],{type:'text/javascript'}));worker=new Worker(url);}
   catch{if(url)URL.revokeObjectURL(url);text('此浏览器不能启动本地解包线程。');return true;}
   const wrap=document.createElement('div');wrap.className='pack-browser';container.append(wrap);
   const controls=document.createElement('div');controls.className='pack-controls';
   const button=(name,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=name;b.addEventListener('click',fn);return b;};
   const list=document.createElement('div');list.className='pack-grid';list.setAttribute('aria-label','资源包条目');
   const nav=document.createElement('p');nav.className='pack-nav';nav.setAttribute('role','status');
   const frameControls=document.createElement('div');frameControls.className='pack-controls';
   const prev=button('上一页',()=>move(-18)),next=button('下一页',()=>move(18));
   const jump=document.createElement('input');jump.type='number';jump.min='1';jump.step='1';jump.setAttribute('aria-label','跳到条目序号');
   const jumpBtn=button('跳转',()=>{const n=Number(jump.value);if(Number.isInteger(n)&&n>=1&&n<=count)load(Math.floor((n-1)/18)*18);});
   controls.append(prev,next,jump,jumpBtn);
   const canvas=document.createElement('canvas');canvas.hidden=true;canvas.className='pack-image';canvas.setAttribute('aria-label','当前素材帧');const ctx=canvas.getContext('2d');
   const frameInfo=document.createElement('p');frameInfo.setAttribute('role','status');
   const back=button('上一帧',()=>showFrame(Math.max(0,frame-1))),forward=button('下一帧',()=>showFrame(Math.min(frames-1,frame+1)));
   const play=button('播放',()=>{if(timer){stopAnimation();return;} if(frames>1&&!pending){play.textContent='暂停';timer=setInterval(()=>{if(active&&!pending)showFrame((frame+1)%frames,true);},125);}});
   const pixel=button('像素模式',()=>{const enabled=canvas.classList.toggle('pixel');pixel.setAttribute('aria-pressed',String(enabled));});
   pixel.setAttribute('aria-pressed','false');
   frameControls.append(back,forward,play,pixel);wrap.append(controls,nav,list,frameControls,frameInfo,canvas);
   function stopAnimation(){if(timer){clearInterval(timer);timer=null;}play.textContent='播放';}
   function refresh(){
     const busy=Boolean(pending);
     prev.disabled=busy||start===0;next.disabled=busy||start+18>=count;jump.disabled=jumpBtn.disabled=busy||!count;
     back.disabled=busy||frame<1;forward.disabled=busy||frame+1>=frames;
     play.disabled=frames<2||busy&&!timer;pixel.disabled=canvas.hidden;
     for(const b of list.querySelectorAll('button'))b.disabled=busy||b.dataset.available!=='yes';
   }
   function send(op,args,onDone){
     if(!active||pending)return;
     const id=++serial;
     const expire=setTimeout(()=>{if(!active||pending?.id!==id)return;stop();text('解包读取超时。这个包未完整处理。');},6000);
     pending={id,onDone,expire};refresh();
     try{worker.postMessage({id,op,...args});}catch{clearTimeout(expire);pending=null;stop();text('无法将选中的文件交给本地解包线程。');}
   }
   worker.onmessage=({data:r})=>{
     if(!active||!pending||r.id!==pending.id)return;
     const q=pending;clearTimeout(q.expire);pending=null;
     q.onDone(r); if(active)refresh();
   };
   worker.onerror=()=>{if(active){stop();text('无法启动这个资源包的本地解包。');}};
   teardown=()=>{active=false;stopAnimation();if(pending)clearTimeout(pending.expire);worker.terminate();URL.revokeObjectURL(url);wrap.remove();};
   function move(step){load(start+step);}
   function load(at){
     stopAnimation();
     if(at<0||at>=count)return;
     send('index',{start:at},r=>{
       if(!r.entries){text('这一页无法读取。');return;}
       start=at;list.replaceChildren();
       for(const row of r.entries){
         const b=button('条目 '+(row.index+1)+(row.available?' · '+row.frames+' 帧':' · 空或不支持'),()=>{
           selected=row.index;frames=row.frames;frame=0;stopAnimation();showFrame(0);
           for(const other of list.querySelectorAll('button'))other.setAttribute('aria-pressed',String(other===b));
         });
         b.dataset.available=row.available?'yes':'no';b.setAttribute('aria-pressed',String(row.index===selected));
         list.append(b);
       }
       nav.textContent=(at+1)+'–'+Math.min(at+18,count)+' / '+count+' 个索引位置';
       text('此包只在本地读取；点开可预览的条目。空槽或未知格式会单独标注。');
     });
   }
   function showFrame(f,playing=false){
     if(selected<0||f<0||f>=frames||pending)return;
     if(!playing)stopAnimation();
     send('frame',{index:selected,frame:f},r=>{
       if(!r.pixels){stopAnimation();canvas.hidden=true;frameInfo.textContent='这个条目的该帧不支持或已损坏。';return;}
       frame=f;canvas.width=r.width;canvas.height=r.height;
       ctx.putImageData(new ImageData(r.pixels,r.width,r.height),0,0);canvas.hidden=false;
       frameInfo.textContent='条目 '+(selected+1)+' · 第 '+(f+1)+' / '+frames+' 帧 · '+r.width+' × '+r.height;
     });
   }
   text('正在本机读取包索引…');send('open',{format:ext,file},r=>{
     if(!r.count){stop();text('这个包不受支持、为空或已损坏。原文件没有被修改。');return;}
     count=r.count;jump.max=String(count);load(0);
   });
   return true;
 }
 return Object.freeze({show,stop});
})();


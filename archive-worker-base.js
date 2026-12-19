'use strict';
let archive=null;
const MAX_PIXELS=4194304, PAGE=18;
function whole(n,min,max){return Number.isSafeInteger(n)&&n>=min&&n<=max}
self.addEventListener('message',async ({data:m})=>{
 if(!m||!whole(m.id,1,100000000))return;
 const respond=(payload,transfer=[])=>self.postMessage({id:m.id,...payload},transfer);
 try{
   if(m.op==='open'){
     const format= m.format==='sgl' ? inspectSgl : m.format==='ao' ? inspectAo : null;
     if(!format||!(m.file instanceof Blob))throw Error('format');
     archive=await format(m.file);
     if(!archive||!whole(archive.count,1,1000000))throw Error('count');
     respond({count:archive.count});return;
   }
   if(!archive)throw Error('open');
   if(m.op==='index'){
     if(!whole(m.start,0,archive.count-1))throw Error('index');
     const entries=[];
     for(let i=m.start;i<Math.min(m.start+PAGE,archive.count);i++){
       try{
         const meta=await archive.getEntry(i);
         entries.push({index:i,frames:whole(meta?.frameCount,1,2048)?meta.frameCount:0,available:meta?.available!==false&&whole(meta?.frameCount,1,2048)});
       }catch{entries.push({index:i,frames:0,available:false});}
     }
     respond({entries});return;
   }
   if(m.op==='frame'){
     if(!whole(m.index,0,archive.count-1)||!whole(m.frame,0,2047))throw Error('index');
     const f=await archive.decode(m.index,m.frame);
     if(!whole(f.width,1,4096)||!whole(f.height,1,4096)||f.width*f.height>MAX_PIXELS||
       !(f.rgba instanceof Uint8Array||f.rgba instanceof Uint8ClampedArray)||f.rgba.length!==f.width*f.height*4)throw Error('shape');
     const pixels=new Uint8ClampedArray(f.rgba);
     respond({width:f.width,height:f.height,pixels},[pixels.buffer]);return;
   }
   throw Error('operation');
 }catch{respond({error:'unsupported_or_invalid'});}
});


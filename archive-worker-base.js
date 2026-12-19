'use strict';
let archive,format;
const bounded=(n,l,h)=>Number.isInteger(n)&&n>=l&&n<=h;
self.onmessage=async ({data:m})=>{
 const answer=(x,t=[])=>self.postMessage({id:m.id,...x},t);
 try{
  if(m.op==='open'){
   const codec={sgl:inspectSgl,ao:inspectAo,pak:inspectPak}[m.format];
   if(typeof codec!=='function'||!(m.file instanceof Blob))throw Error();
   archive=await codec(m.file);format=m.format;
   if(!bounded(archive.count,1,131072))throw Error();
   answer({count:archive.count});return;
  }
  if(!archive||!bounded(m.index,0,archive.count-1))throw Error();
  if(m.op==='list'){
   const result=[];
   for(let n=m.index;n<Math.min(archive.count,m.index+24);n++){
    try{
     const x=await archive.getEntry(n),f=bounded(x?.frameCount,1,2048)?x.frameCount:0;
     if(format==='pak'){if(x?.available)result.push({index:n,kind:'audio',label:String(x.name||'').slice(0,64),frames:1});}
     else if(x?.available!==false&&f)result.push({index:n,kind:f>1?'animation':'image',frames:f});
    }catch{}
   }
   answer({items:result});return;
  }
  if(m.op==='audio'&&format==='pak'){
   const a=await archive.readAudio(m.index);
   if(!(a.blob instanceof Blob)||a.blob.type!=='audio/wav'||a.blob.size>67110000||!Number.isFinite(a.durationSeconds)||a.durationSeconds>1200)throw Error();
   answer({audio:a.blob,rate:a.sampleRate,channels:a.channels,seconds:a.durationSeconds});return;
  }
  if(m.op==='frame'&&bounded(m.frame,0,2047)&&format!=='pak'){
   const {width,height,rgba}=await archive.decode(m.index,m.frame);
   if(!bounded(width,1,4096)||!bounded(height,1,4096)||width*height>4194304||rgba?.length!==width*height*4)throw Error();
   const pixels=new Uint8ClampedArray(rgba);
   answer({width,height,pixels},[pixels.buffer]);return;
  }
  throw Error();
 }catch{answer({error:'unsupported'});}
};


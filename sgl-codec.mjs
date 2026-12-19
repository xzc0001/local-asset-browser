// Plaintext SGL v1 index and v3 raster reader. No I/O besides the supplied Blob.
export const SGL_LIMITS=Object.freeze({
  fileBytes:2**31-1, entries:131072, recordBytes:48*1024*1024,
  frames:1024, axis:4096, pixels:8*1024*1024, rleInstructions:8*1024*1024,
});

const headerLength=40,indexMetaLength=4,frameHead=10,recordHead=6,tileStep=256;
const supportedBits=0b01110011;

export class SglError extends Error{
  constructor(code,message){super(message);this.name="SglError";this.code=code;}
}
function reject(code,message){throw new SglError(code,message);}
const malformed=message=>reject("MALFORMED_ENTRY",message);
const dv=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const isInt=v=>Number.isSafeInteger(v)&&!Object.is(v,-0);
function openSignal(signal){
  if(signal?.aborted)reject("ABORTED","SGL operation canceled.");
}
async function section(source,first,length,signal){
  openSignal(signal);
  if(!isInt(first)||!isInt(length)||first<0||length<0||first>source.size-length)
    reject("MALFORMED_ARCHIVE","SGL read exceeds the selected file.");
  try{
    const b=new Uint8Array(await source.slice(first,first+length).arrayBuffer());
    openSignal(signal);
    if(b.length!==length)reject("FILE_READ_FAILED","The selected file returned fewer bytes than requested.");
    return b;
  }catch(err){
    if(err instanceof SglError)throw err;
    openSignal(signal);
    reject("FILE_READ_FAILED","The selected file could not be read.");
  }
}
function archiveIndex(header){
  // The first fixed-width label field is printable ASCII. No product signature is embedded.
  for(let i=0;i<16;i++)if(header[i]<32||header[i]>126)
    reject("UNSUPPORTED_ARCHIVE","The plaintext SGL header label is not supported.");
  const d=dv(header);
  if(d.getUint32(32,true)!==1)reject("UNSUPPORTED_ARCHIVE","Unsupported plaintext archive version.");
  return d.getUint32(36,true);
}
function recordInfo(b){
  const d=dv(b);
  // The count is a u16; the adjacent u16 is not part of it.
  const version=b[0],flags=b[1],frames=d.getUint16(2,true);
  if(version!==3||(flags&~supportedBits)!==0)
    reject("UNSUPPORTED_ENTRY","This entry is not a supported v3 texture record.");
  if(!frames)malformed("A texture must contain at least one frame.");
  if(frames>SGL_LIMITS.frames)reject("LIMIT","Too many frames in this texture.");
  return {flags,frames};
}
function cursor(bytes){
  let p=0;
  const view=dv(bytes);
  function at(n){
    if(!isInt(n)||n<0||p>bytes.byteLength-n)malformed("Truncated frame or texture payload.");
    const first=p;p+=n;return first;
  }
  return {
    byte(){return view.getUint8(at(1));},
    word(){return view.getUint16(at(2),true);},
    signedWord(){return view.getInt16(at(2),true);},
    dword(){return view.getUint32(at(4),true);},
    payload(n){const first=at(n);return bytes.subarray(first,first+n);},
    get more(){return p<bytes.byteLength;},
  };
}
function unpackRuns(compressed,unit,outputLength,budget){
  const expansion=new Uint8Array(outputLength);
  let s=0,d=0;
  while(s<compressed.length){
    if(--budget.remaining<0)reject("LIMIT","Too many compression instructions in this frame.");
    const instruction=compressed[s++];
    // Byte-run 128 repeats 128 bytes; the 16-bit stream uses it as literal length zero.
    const literal=unit===1?instruction>128:instruction>=128;
    const count=literal?instruction-128:instruction;
    const write=count*unit,read=literal?write:unit;
    if(write>outputLength-d||read>compressed.length-s)malformed("Invalid texture run length.");
    if(literal)expansion.set(compressed.subarray(s,s+read),d);
    else if(unit===1)expansion.fill(compressed[s],d,d+write);
    else{
      const lo=compressed[s],hi=compressed[s+1];
      for(let run=d,end=d+write;run<end;run+=2){expansion[run]=lo;expansion[run+1]=hi;}
    }
    s+=read;d+=write;
  }
  if(d!==outputLength)malformed("Texture runs did not produce the declared size.");
  return expansion;
}
function paintWords(bytes,channels,alpha1555){
  const scale5=v=>Math.floor(v*255/31);
  for(let p=0,q=0;p<bytes.length;p+=2,q+=4){
    const u=bytes[p]|bytes[p+1]<<8;
    channels[q]=alpha1555?scale5((u>>>10)&31):((u>>>8)&15)*17;
    channels[q+1]=alpha1555?scale5((u>>>5)&31):((u>>>4)&15)*17;
    channels[q+2]=alpha1555?scale5(u&31):(u&15)*17;
    channels[q+3]=alpha1555?((u>>>15)*255):((u>>>12)*17);
  }
}
function paintQuartets(bytes,channels,w,h){
  // Reuse one 4x3 palette; the byte order on disk is B, G, R.
  const lookup=new Uint8Array(12);
  const view=dv(bytes);
  let at=0;
  for(let y=0;y<h;y+=4)for(let x=0;x<w;x+=4){
    for(let channel=0;channel<3;channel++){
      const ab=bytes[at+2-channel],a=ab>>>4,b=ab&15;
      lookup[channel]=a*17;
      lookup[3+channel]=b*17;
      lookup[6+channel]=Math.floor((a+a+b+1)/3)*17;
      lookup[9+channel]=Math.floor((a+b+b+1)/3)*17;
    }
    let codes=view.getUint32(at+3,true);
    at+=7;
    for(let j=0;j<4;j++)for(let i=0;i<4;i++){
      const p=((y+j)*w+x+i)*4,k=(codes&3)*3;
      channels[p]=lookup[k];channels[p+1]=lookup[k+1];channels[p+2]=lookup[k+2];channels[p+3]=255;
      codes>>>=2;
    }
  }
}
function pixelPlane(plane,alpha,w,h,flags,budget){
  const n=w*h,isQuartet=(flags&0x20)!==0,packed=(flags&0x10)!==0;
  const expandedLength=isQuartet?(n/16)*7:n*2;
  const raw=packed?unpackRuns(plane,isQuartet?1:2,expandedLength,budget):plane;
  if(raw.length!==expandedLength)malformed("Stored color plane size does not match its tile.");
  const rgba=new Uint8Array(n*4);
  if(isQuartet)paintQuartets(raw,rgba,w,h);
  else paintWords(raw,rgba,(flags&1)!==0);
  if(alpha){
    const values=unpackRuns(alpha,1,n/2,budget);
    for(let p=0,i=3;p<values.length;p++,i+=8){
      rgba[i]=(values[p]>>>4)*17;
      rgba[i+4]=(values[p]&15)*17;
    }
  }
  return rgba;
}
function dimensions(r){
  const width=r.word(),height=r.word(),offsetX=r.signedWord(),offsetY=r.signedWord(),
    cols=r.byte(),rows=r.byte();
  if(!width||!height||cols!==Math.ceil(width/tileStep)||rows!==Math.ceil(height/tileStep))
    malformed("Frame and tile-grid dimensions disagree.");
  if(width>SGL_LIMITS.axis||height>SGL_LIMITS.axis||width*height>SGL_LIMITS.pixels)
    reject("LIMIT","Decoded SGL frame would exceed the pixel budget.");
  return {width,height,offsetX,offsetY,cols,rows};
}
function selectFrame(record,requested,signal,operationSignal){
  const {flags,frames}=recordInfo(record);
  if(requested>=frames)reject("INVALID_FRAME","Frame number is outside this entry.");
  const r=cursor(record.subarray(recordHead));
  const budget={remaining:SGL_LIMITS.rleInstructions};
  const packetFrames=(record.length-recordHead)/frameHead;
  if(frames>packetFrames)malformed("Frame table ends before its declared count.");
  // Validate all record boundaries before allocating/decoding; unselected
  // frames are structurally walked but never expanded to pixels.
  let chosen;
  for(let f=0;f<frames;f++){
    openSignal(signal);openSignal(operationSignal);
    const canvas=dimensions(r),tiles=[];
    if(f===requested)chosen={canvas,tiles};
    for(let y=0;y<canvas.rows;y++)for(let x=0;x<canvas.cols;x++){
      const w=r.byte()+1,h=r.byte()+1,pixels=w*h;
      if((flags&0x20)!==0&&(w%4!==0||h%4!==0))
        malformed("Block-compressed tile dimensions must be multiples of four.");
      if((flags&0x40)!==0&&pixels%2!==0)
        reject("UNSUPPORTED_ENTRY","Odd-size separate alpha plane is not supported.");
      const plane=r.payload((flags&0x30)!==0?r.dword():pixels*2);
      const alpha=(flags&0x40)!==0?r.payload(r.dword()):null;
      if(f===requested)tiles.push({x:x*tileStep,y:y*tileStep,w,h,plane,alpha});
    }
  }
  if(r.more)reject("UNSUPPORTED_ENTRY","Unrecognized trailing data in this texture record.");
  const {width,height,offsetX,offsetY}=chosen.canvas;
  const rgba=new Uint8ClampedArray(width*height*4);
  for(const tile of chosen.tiles){
    openSignal(signal);openSignal(operationSignal);
    const visibleW=Math.min(tile.w,width-tile.x),visibleH=Math.min(tile.h,height-tile.y);
    const decoded=pixelPlane(tile.plane,tile.alpha,tile.w,tile.h,flags,budget);
    for(let y=0;y<visibleH;y++){
      const source=y*tile.w*4,target=((tile.y+y)*width+tile.x)*4;
      rgba.set(decoded.subarray(source,source+visibleW*4),target);
    }
  }
  return Object.freeze({width,height,rgba,offsetX,offsetY});
}

/**
 * Inspect an ordinary, freely readable plaintext SGL index from a user-selected
 * File/Blob. Supply it once to a dedicated worker. Count includes empty slots.
 * getEntry is a prefix-only probe, not a promise that its frames decode.
 * A decoded image belongs to the caller; no full file, paths, network,
 * backing pixel cache or foreign asset data are opened here.
 */
export async function inspectSgl(source,{signal}={}){
  if(!(source instanceof Blob))reject("INVALID_FILE","Select a local File or Blob.");
  if(source.size>SGL_LIMITS.fileBytes)reject("LIMIT","The SGL file exceeds the archive byte budget.");
  if(source.size<headerLength+indexMetaLength)reject("MALFORMED_ARCHIVE","SGL archive is too short.");
  const indexAt=archiveIndex(await section(source,0,headerLength,signal));
  if(indexAt<headerLength||indexAt>source.size-indexMetaLength)
    reject("MALFORMED_ARCHIVE","SGL index is outside its data boundaries.");
  const count=dv(await section(source,indexAt,indexMetaLength,signal)).getUint32(0,true);
  if(count>SGL_LIMITS.entries)reject("LIMIT","The SGL index contains too many slots.");
  if(count>(source.size-indexAt-indexMetaLength)/4)
    reject("MALFORMED_ARCHIVE","SGL index is truncated.");
  const tableStart=indexAt+indexMetaLength,tableLength=count*4;
  const tailLength=source.size-tableStart-tableLength;
  // A same-count metadata footer, when present, is opaque. Never fetch it.
  if(tailLength!==0&&tailLength!==count*16)
    reject("UNSUPPORTED_ARCHIVE","The plaintext offset table has an unsupported footer size.");
  const table=dv(await section(source,tableStart,tableLength,signal));
  const positions=new Uint32Array(count),occupied=new Set();
  for(let i=0;i<count;i++){
    const offset=table.getUint32(i*4,true);
    if(offset&&(offset<headerLength||offset>=indexAt))
      reject("MALFORMED_ARCHIVE","An SGL slot points outside the data area.");
    positions[i]=offset;
    if(offset)occupied.add(offset);
  }
  const sorted=Array.from(occupied).sort((a,b)=>a-b);
  const recordEnds=new Map(sorted.map((offset,i)=>[offset,sorted[i+1]??indexAt]));
  function range(index){
    if(!isInt(index)||index<0||index>=count)reject("INVALID_INDEX","Entry index is outside the archive.");
    const first=positions[index];
    return first?[first,recordEnds.get(first)-first]:null;
  }
  let decoding=false;
  return Object.freeze({
    count,
    async getEntry(index){
      const alias=range(index),name="Entry "+index;
      const make=(status,frameCount=0,code)=>Object.freeze({index,name,frameCount,
        available:status==="candidate",status,...code?{code}:{}});
      openSignal(signal);
      if(!alias)return make("empty");
      const [first,length]=alias;
      if(length>SGL_LIMITS.recordBytes)return make("unsupported",0,"LIMIT");
      if(length<recordHead)return make("malformed",0,"MALFORMED_ENTRY");
      const head=await section(source,first,recordHead,signal);
      try{return make("candidate",recordInfo(head).frames);}
      catch(e){return make(e.code==="MALFORMED_ENTRY"?"malformed":"unsupported",0,e.code);}
    },
    async decode(index,frame=0,{signal:operationSignal}={}){
      const alias=range(index);
      if(!alias)reject("EMPTY_ENTRY","This index slot is empty.");
      if(!isInt(frame)||frame<0)reject("INVALID_FRAME","Frame index must be a non-negative integer.");
      const [first,length]=alias;
      if(length>SGL_LIMITS.recordBytes)reject("LIMIT","This record exceeds the texture byte budget.");
      if(length<recordHead)malformed("Texture record is too short.");
      openSignal(signal);openSignal(operationSignal);
      if(decoding)reject("BUSY","Only one frame per archive may be decoded at a time.");
      decoding=true;
      try{
        const raw=await section(source,first,length,operationSignal??signal);
        return selectFrame(raw,frame,signal,operationSignal);
      }finally{decoding=false;}
    },
  });
}

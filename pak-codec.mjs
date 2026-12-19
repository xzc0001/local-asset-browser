// Read-only local codec for one verified plaintext indexed PAK profile.
export const PAK_LIMITS=Object.freeze({archiveBytes:512*1024*1024,entries:65536,
  memberBytes:64*1024*1024,audioSeconds:20*60,chunks:128});
const layout=Object.freeze({header:40,tablePointer:32,row:64,label:56});
const knownOpaqueChunks=new Set(["JUNK","LIST","fact","bext","cue ","smpl","PAD "]);
const int=Number.isSafeInteger;
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const tag=(b,i=0)=>String.fromCharCode(b[i],b[i+1],b[i+2],b[i+3]);

export class PakError extends Error{
  constructor(code,message){super(message);this.name="PakError";this.code=code;}
}
const fail=(code,message)=>{throw new PakError(code,message);};
const invalid=message=>fail("MALFORMED_AUDIO",message);
const unsupported=message=>fail("UNSUPPORTED_AUDIO",message);
function cancellation(...signals){
  if(signals.some(s=>s?.aborted))fail("ABORTED","PAK operation canceled.");
}
async function read(source,start,size,signals){
  cancellation(...signals);
  if(!int(start)||!int(size)||start<0||size<0||start>source.size-size)
    fail("MALFORMED_ARCHIVE","The selected PAK does not contain the requested byte range.");
  try{
    const b=new Uint8Array(await source.slice(start,start+size).arrayBuffer());
    cancellation(...signals);
    if(b.length!==size)fail("FILE_READ_FAILED","The selected file returned fewer bytes than requested.");
    return b;
  }catch(e){
    if(e instanceof PakError)throw e;
    cancellation(...signals);
    fail("FILE_READ_FAILED","The selected file could not be read.");
  }
}
function catalogLabel(data,at,index){
  const fallback="Entry "+index;
  const field=data.subarray(at,at+layout.label);
  const end=field.indexOf(0);
  if(end<0)fail("MALFORMED_ARCHIVE","Plaintext index label has no terminator.");
  if(!end)return fallback;
  // Names are untrusted display labels only. No original names, paths or
  // character encoding are assumed. A non-simple name has a neutral fallback.
  let text="";
  for(let n=0;n<end;n++){if(field[n]<32||field[n]>126)return fallback;text+=String.fromCharCode(field[n]);}
  const parts=text.replaceAll("\\","/").split("/");
  if(parts.some(p=>p===".."||p==="."||p===""))return fallback;
  const name=parts.at(-1).trim();
  return /^[a-zA-Z0-9][a-zA-Z0-9 ._()+-]{0,54}$/.test(name)?name:fallback;
}
function scanDirectory(data,tableStart){
  const d=view(data),count=data.length/layout.row;
  const entries=[],occupied=[];
  for(let index=0;index<count;index++){
    const at=index*layout.row,first=d.getUint32(at+layout.label,true),size=d.getUint32(at+layout.label+4,true);
    if((size||first)&&(first<layout.header||first>tableStart||size>tableStart-first))
      fail("MALFORMED_ARCHIVE","An index member points outside the PAK data region.");
    const name=catalogLabel(data,at,index);
    const status=!size?"empty":size>PAK_LIMITS.memberBytes||size<12?"unsupported":"candidate";
    entries.push({first,size,info:Object.freeze({index,name,byteLength:size,
      status,available:status==="candidate"})});
    if(size)occupied.push({first,last:first+size});
  }
  occupied.sort((a,b)=>a.first-b.first||a.last-b.last);
  for(let i=1;i<occupied.length;i++)
    if(occupied[i].first<occupied[i-1].last)
      fail("MALFORMED_ARCHIVE","Archive members may not share or overlap their byte ranges.");
  return entries;
}
function format(b){
  const d=view(b);
  const tag=d.getUint16(0,true),channels=d.getUint16(2,true),sampleRate=d.getUint32(4,true),
    byteRate=d.getUint32(8,true),align=d.getUint16(12,true),bits=d.getUint16(14,true);
  if(tag!==1)unsupported("Only uncompressed integer PCM WAVE audio is supported.");
  if((channels!==1&&channels!==2)||(bits!==8&&bits!==16)||sampleRate<8000||sampleRate>192000)
    unsupported("The PCM channel count, bit depth or sample rate is outside the supported range.");
  if(align!==channels*bits/8||byteRate!==sampleRate*align)
    invalid("The WAV byte-rate or sample alignment is inconsistent.");
  return {channels,sampleRate,byteRate,align,bits};
}
async function describeWave(source,entry,signals){
  const {first,size}=entry;
  const end=first+size,h=await read(source,first,12,signals);
  if(tag(h)!=="RIFF"||tag(h,8)!=="WAVE")unsupported("Only ordinary RIFF/WAVE audio can be previewed.");
  if(view(h).getUint32(4,true)!==size-8)invalid("RIFF length does not match the indexed audio member.");
  let cursor=first+12,fmt=null,samples=null,steps=0;
  while(cursor<end){
    if(++steps>PAK_LIMITS.chunks)fail("LIMIT","Too many WAV chunks for a local preview.");
    if(end-cursor<8)invalid("Truncated WAV chunk header.");
    const head=await read(source,cursor,8,signals);
    const name=tag(head),length=view(head).getUint32(4,true),body=cursor+8;
    const remaining=end-body,pad=length&1;
    if(length>remaining||pad>remaining-length)invalid("A WAV chunk extends outside the audio member.");
    if(name==="fmt "){
      if(fmt||samples)invalid("WAV format is duplicate or out of order.");
      if(length!==16&&length!==18)unsupported("Unknown PCM format extension.");
      const raw=await read(source,body,length,signals);
      if(length===18&&view(raw).getUint16(16,true)!==0)unsupported("Nonempty PCM format extension.");
      fmt=format(raw);
    }else if(name==="data"){
      if(!fmt||samples||!length||length%fmt.align!==0)invalid("Invalid or duplicate WAV sample data.");
      if(length/fmt.byteRate>PAK_LIMITS.audioSeconds)fail("LIMIT","PCM audio exceeds the preview duration budget.");
      samples={first:body,length};
    }else if(!knownOpaqueChunks.has(name)){
      unsupported("This WAV has an unsupported auxiliary chunk.");
    }
    // Ancillary chunk bodies and audio samples have not been materialized.
    cursor=body+length+pad;
  }
  if(!fmt||!samples)invalid("WAV format and sample chunks are both required.");
  return {...fmt,samples};
}
function makeWaveHeader(fmt){
  const n=fmt.samples.length,b=new Uint8Array(44),d=view(b),t=new TextEncoder();
  b.set(t.encode("RIFF"));d.setUint32(4,36+n+(n&1),true);
  b.set(t.encode("WAVEfmt "),8);d.setUint32(16,16,true);
  d.setUint16(20,1,true);d.setUint16(22,fmt.channels,true);d.setUint32(24,fmt.sampleRate,true);
  d.setUint32(28,fmt.byteRate,true);d.setUint16(32,fmt.align,true);d.setUint16(34,fmt.bits,true);
  b.set(t.encode("data"),36);d.setUint32(40,n,true);
  return b;
}

/**
 * Inspect a user-provided, unprotected, plaintext indexed PAK File/Blob.
 * Count refers to stable raw directory indices, including unsupported rows.
 * Does not read a full source file, write anything, or create playable URLs.
 * This is a specific 40-byte-header/64-byte-record profile, not arbitrary .pak.
 */
export async function inspectPak(source,{signal}={}){
  if(!(source instanceof Blob))fail("INVALID_FILE","Select a local File or Blob.");
  if(source.size>PAK_LIMITS.archiveBytes)fail("LIMIT","The PAK exceeds the local preview byte budget.");
  if(source.size<layout.header)fail("MALFORMED_ARCHIVE","PAK is too short.");
  const h=await read(source,0,layout.header,[signal]),d=view(h);
  // Only the structure of the printable tag is checked, not vendor text.
  if(!/^[\x21-\x7e]{4}$/.test(tag(h)))fail("UNSUPPORTED_ARCHIVE","Invalid plaintext PAK header format.");
  const at=d.getUint32(layout.tablePointer,true),size=d.getUint32(layout.tablePointer+4,true);
  if(at<layout.header||at>source.size||size!==source.size-at||size%layout.row!==0)
    fail("UNSUPPORTED_ARCHIVE","Not a supported plaintext PAK directory layout.");
  const count=size/layout.row;
  if(count>PAK_LIMITS.entries)fail("LIMIT","The PAK index contains too many entries.");
  const entries=scanDirectory(await read(source,at,size,[signal]),at);
  let busy=false;
  function requireIndex(index){
    if(!int(index)||Object.is(index,-0)||index<0||index>=count)
      fail("INVALID_INDEX","Entry index is outside the PAK directory.");
    cancellation(signal);
    return entries[index];
  }
  return Object.freeze({count,
    getEntry(index){return requireIndex(index).info;},
    async readAudio(index,{signal:operationSignal}={}){
      const row=requireIndex(index),signals=[signal,operationSignal];
      cancellation(...signals);
      if(row.info.status==="empty")fail("EMPTY_ENTRY","This PAK entry is empty.");
      if(row.size>PAK_LIMITS.memberBytes)fail("LIMIT","The audio member exceeds the preview byte budget.");
      if(row.size<12)unsupported("The member is shorter than a supported audio header.");
      if(busy)fail("BUSY","Only one PAK audio entry may be prepared at a time.");
      busy=true;
      try{
        const fmt=await describeWave(source,row,signals);
        cancellation(...signals);
        const data=source.slice(fmt.samples.first,fmt.samples.first+fmt.samples.length);
        if(data.size!==fmt.samples.length)fail("FILE_READ_FAILED","The selected PCM data is incomplete.");
        // Use only sample bytes and a fresh standard header, never pass
        // ancillary/unknown media metadata or a whole archive to playback.
        const parts=[makeWaveHeader(fmt),data];
        if(fmt.samples.length&1)parts.push(Uint8Array.of(0));
        const mime="audio/wav",blob=new Blob(parts,{type:mime});
        return Object.freeze({blob,mime,channels:fmt.channels,sampleRate:fmt.sampleRate,
          bitsPerSample:fmt.bits,durationSeconds:fmt.samples.length/fmt.byteRate});
      }finally{busy=false;}
    }
  });
}

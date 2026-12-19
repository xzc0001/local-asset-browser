// Internal byte-window helpers for an untrusted local File/Blob. No external I/O.
const CX = Object.freeze({
  archiveBytes: 512 * 1024 * 1024,
  entryCount: 16384,
  frameCount: 4096,
  segmentBytes: 16 * 1024 * 1024,
  dimension: 8192,
  pixels: 4 * 1024 * 1024,
});

class AoError extends Error {
  constructor(code, message) {
    super(message); this.name = 'AoError'; this.code = code;
  }
}
function bad(message) { throw new AoError('AO_INVALID',message); }
function unsupported(message) { throw new AoError('AO_UNSUPPORTED',message); }
function limited(message) { throw new AoError('AO_LIMIT',message); }
function check(ok,message) { if (!ok) bad(message); }
function boundedInt(value,min,max) {
  return Number.isSafeInteger(value) && value>=min && value<=max;
}
function requireIndex(index,count,label) {
  if (!boundedInt(index,0,count-1)) throw new RangeError(label+' out of range');
}
function safeArea(w,h) {
  check(Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>0&&h>0,'empty frame dimensions');
  if (w>CX.dimension||h>CX.dimension||w*h>CX.pixels) limited('frame dimensions exceed the preview limit');
  return w*h;
}
function blobWindow(input,maximum=CX.archiveBytes) {
  if (typeof Blob!=='function') unsupported('local Blob API is unavailable');
  let bytes;
  const getSize=Object.getOwnPropertyDescriptor(Blob.prototype,'size').get;
  try { bytes=getSize.call(input); }
  catch { throw new TypeError('Expected a local File or Blob'); }
  if (!Number.isSafeInteger(bytes)||bytes<0||bytes>maximum) limited('archive exceeds the preview limit');
  return Object.freeze({
    length:bytes,
    async read(start,count,limit=CX.segmentBytes) {
      if (!boundedInt(count,0,limit)) limited('section exceeds the preview limit');
      check(boundedInt(start,0,bytes)&&count<=bytes-start,'section leaves the archive');
      // Use intrinsic methods: do not call uploaded objects' properties.
      const part=Blob.prototype.slice.call(input,start,start+count);
      const data=new Uint8Array(await Blob.prototype.arrayBuffer.call(part));
      check(data.byteLength===count,'truncated file read');
      return data;
    },
  });
}
function header(bytes) { return new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength); }

function singleInFlight(run) {
  let busy=false;
  return async (...args) => {
    if (busy) throw new AoError('AO_BUSY','Wait for the current archive frame decode');
    busy=true;
    try { return await run(...args); }
    finally { busy=false; }
  };
}

// Pure browser codec for the supported, unprotected, three-frame AO packet.
// No DOM, server, storage, executable payloads, extraction or origin access.
const FILE_HEADER = 40;
const INDEX_VERSION = 1;
const OPAQUE_INDEX_BYTES_PER_SLOT = 16;
const BLOCK_SIDE = 256;
const PLAIN_FRAMES = 3;
const FRAME_HEADER = 10;
const BLOCK_HEADER = 6;
const MAX_BLOCK_BYTES = 262144;
const MAX_SIDE = 2048;
const OPTIONAL_TRAILER = 0x1203;
const TYPE = Object.freeze({
  name: 'ao-plain-three',
  frameCount: PLAIN_FRAMES,
});

function looksLikeArchiveHeader(bytes) {
  // Deliberately check only generic ASCII properties, not a vendor signature:
  // three words written with ASCII letters and a dot or slash terminator.
  let segment=0;
  let words=0;
  for(let i=0;i<15;i++) {
    const c=bytes[i];
    if(c===32) {
      if(!segment)return false;
      ++words;segment=0;
    } else {
      if(!((c>=65&&c<=90)||(c>=97&&c<=122)))return false;
      ++segment;
    }
  }
  const punctuation=bytes[15];
  return segment>0&&words===2&&(punctuation===46||punctuation===47);
}

async function directory(file) {
  if(file.length<FILE_HEADER+4)bad('truncated archive header');
  const first=await file.read(0,FILE_HEADER,FILE_HEADER);
  if(!looksLikeArchiveHeader(first))unsupported('unknown plaintext archive header');
  const h=header(first);
  if(h.getUint32(32,true)!==INDEX_VERSION)unsupported('unsupported archive version');
  const index=h.getUint32(36,true);
  check(boundedInt(index,FILE_HEADER,file.length-4),'invalid archive index offset');
  const quantity=header(await file.read(index,4,4)).getUint32(0,true);
  if(quantity>CX.entryCount)limited('archive slot count exceeds preview limit');
  const bytes=quantity*4;
  check(bytes<=file.length-index-4,'truncated archive index');
  const suffix=file.length-index-4-bytes;
  // An observed fixed-size directory suffix is irrelevant to reading
  // plaintext pixels. It stays opaque; do not load, interpret or verify it.
  // This codec does not authenticate archives or access protected records.
  if(suffix!==0&&suffix!==quantity*OPAQUE_INDEX_BYTES_PER_SLOT)
    unsupported('unsupported archive data beyond the index');
  const view=header(await file.read(index+4,bytes,CX.entryCount*4));
  const starts=new Uint32Array(quantity), positions=new Set();
  for(let i=0;i<quantity;i++) {
    const p=view.getUint32(i*4,true);
    if(p!==0) {
      check(boundedInt(p,FILE_HEADER,index-1),'archive entry offset is outside the record region');
      positions.add(p);
    }
    starts[i]=p;
  }
  const sorted=[...positions].sort((a,b)=>a-b);
  const ends=new Map(sorted.map((start,i)=>[start,sorted[i+1]??index]));
  return {starts,ends};
}

function readPlan(record) {
  if(record.length<4)bad('truncated AO entry header');
  const h=header(record);
  if(h.getUint16(0,true)!==PLAIN_FRAMES)unsupported('unsupported AO entry layout');
  // The next two header bytes are independent of the validated frame count.
  let q=4;
  const frames=[];
  for(let idx=0;idx<PLAIN_FRAMES;idx++) {
    check(FRAME_HEADER<=record.length-q,'truncated AO frame header');
    const width=h.getUint16(q,true),height=h.getUint16(q+2,true);
    if(width>MAX_SIDE||height>MAX_SIDE)limited('AO frame exceeds supported geometry');
    safeArea(width,height);
    const cols=h.getUint8(q+8),rows=h.getUint8(q+9);
    check(cols===Math.ceil(width/BLOCK_SIDE)&&rows===Math.ceil(height/BLOCK_SIDE),
      'AO frame grid does not match declared dimensions');
    q+=FRAME_HEADER;
    const blocks=[];
    for(let row=0;row<rows;row++) {
      const y=row*BLOCK_SIDE;
      for(let col=0;col<cols;col++) {
        const x=col*BLOCK_SIDE;
        check(BLOCK_HEADER<=record.length-q,'truncated AO block header');
        const w=h.getUint8(q)+1,hh=h.getUint8(q+1)+1,n=h.getUint32(q+2,true);
        check(w===Math.min(BLOCK_SIDE,width-x)&&hh===Math.min(BLOCK_SIDE,height-y),
          'AO block geometry does not match the frame extent');
        check(n>0&&n<=MAX_BLOCK_BYTES,'AO compressed block length is out of bounds');
        q+=BLOCK_HEADER;
        check(n<=record.length-q,'AO compressed block exceeds record');
        blocks.push(Object.freeze({x,y,w,hh,start:q,end:q+n}));
        q+=n;
      }
    }
    frames.push(Object.freeze({width,height,blocks:Object.freeze(blocks)}));
  }
  const tail=record.length-q;
  if(tail!==0&&(tail!==2||h.getUint16(q,true)!==OPTIONAL_TRAILER))
    unsupported('unsupported AO data after its supported frame packet');
  return Object.freeze(frames);
}

function decodeRgba(record, frame) {
  const {width,height,blocks}=frame;
  const data=header(record);
  const rgba=new Uint8ClampedArray(safeArea(width,height)*4);
  for(const block of blocks) {
    const {x,y,w,hh,start,end}=block;
    const pixels=w*hh;
    let next=start, written=0;
    function put(word) {
      const target=((y+Math.floor(written/w))*width+x+(written%w))*4;
      rgba[target]=((word>>>8)&15)*17;
      rgba[target+1]=((word>>>4)&15)*17;
      rgba[target+2]=(word&15)*17;
      rgba[target+3]=((word>>>12)&15)*17;
      written++;
    }
    // Every step consumes at least the opcode byte, including zero-length runs.
    while(next<end) {
      const op=record[next++];
      if(op>=128) {
        const count=op-128;
        check(count<=pixels-written,'literal run overfills AO block');
        check(2*count<=end-next,'truncated AO literal run');
        for(let j=0;j<count;j++,next+=2)put(data.getUint16(next,true));
      } else {
        check(op<=pixels-written,'repeat run overfills AO block');
        check(2<=end-next,'truncated AO repeat word');
        const word=data.getUint16(next,true);
        next+=2;
        for(let j=0;j<op;j++)put(word);
      }
    }
    check(next===end&&written===pixels,'AO block decoded to the wrong pixel count');
  }
  return {width,height,rgba};
}

/**
 * Analyze a local File or Blob. count is the number of directory slots,
 * preserving zero-based indices even where the source has an empty slot.
 * Call getEntry for just the selected index. It checks geometry and record
 * boundaries; decode additionally verifies the selected frame's RLE stream.
 */
async function inspectAo(blob) {
  const file=blobWindow(blob);
  const {starts,ends}=await directory(file);
  const count=starts.length;
  const recordAt=async (index)=>{
    requireIndex(index,count,'AO entry');
    const start=starts[index];
    if(!start)throw new AoError('AO_MISSING','Empty archive slot');
    const length=ends.get(start)-start;
    // Retain no uploaded bytes or decoded textures in the codec.
    return file.read(start,length,CX.segmentBytes);
  };
  return Object.freeze({
    count,
    async getEntry(index) {
      const packet=await recordAt(index);
      const frames=readPlan(packet);
      return Object.freeze({name:'AO #'+index,frameCount:frames.length});
    },
    decode:singleInFlight(async (index,frame=0)=>{
      requireIndex(frame,TYPE.frameCount,'AO frame');
      const packet=await recordAt(index);
      const frames=readPlan(packet);
      return decodeRgba(packet,frames[frame]);
    }),
  });
}

export {AoError,inspectAo};

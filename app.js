'use strict';
// Private browser only. Every link to media is checked again in the browser.
// No HTML from the catalogue is interpreted as markup.
const byId = id => document.getElementById(id);
const labels = {image: '图片', animation: '动画', audio: '音频', video: '视频'};
const number = n => Number(n).toLocaleString('zh-CN');
const isKind = k => Object.hasOwn(labels, k);
const valid = n => Number.isFinite(Number(n)) && Number(n) > 0;
const size = a => valid(a?.width) && valid(a?.height) ? a.width + ' × ' + a.height + ' px' : '';
const titleOf = a => String(a.name || a.path?.split('/').pop() || a.id || '未命名素材');
const clamp = (n, lo, hi) => Math.min(Math.max(Math.trunc(Number(n)) || lo, lo), hi);
const button = (id, fn) => byId(id).addEventListener('click', fn);
const viewer = byId('viewer');
const picture = byId('picture');
const stage = byId('stage');
const grid = byId('grid');
const query = byId('query');
const FALLBACK_MS = 100;
const LIMIT = 48;
const BATCH_PAGES = 10;
let continuation;
const scrollWrap = byId('scrollPager'), scrollTrigger = byId('scrollTrigger');
const scrollNext = byId('scrollNext'), scrollPrev = byId('scrollPrev');
const scrollWatcher = typeof IntersectionObserver === 'function'
  ? new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) void fetchNextPage(false);
    }, {rootMargin:'0px 0px 450px 0px'}) : null;
const start = new URLSearchParams(location.search);
let kind = isKind(start.get('kind')) ? start.get('kind') : '';
let page = clamp(start.get('page'), 1, 1e9);
const scrollKind = () => kind === 'image' || kind === 'animation';
const sourceKind = () => true;
let sourcePack = sourceKind() ? (start.get('pack') || '').slice(0,240) : '';
const sourceCache = new Map();
const packName = path => path.split('/').pop().replace(/^[0-9]+-/,'');
function selectPack(path) { sourcePack = path; page = 1; list(); }
function renderPacks(packs) {
  const tree = byId('sourceTree'), picker = byId('sourceSelect');
  const filter = byId('packQuery').value.trim().toLowerCase();
  const makeButton = (path, label) => {
    const b = node('button', 'source-choice', label);
    b.type = 'button'; b.dataset.pack = path;
    b.setAttribute('aria-current', path === sourcePack ? 'true' : 'false');
    return b;
  };
  const oldGroups=new Map(Array.from(tree.querySelectorAll('details'),el=>[el.dataset.group,el.open]));
  const focused=tree.contains(document.activeElement)?document.activeElement.dataset.pack:null;
  tree.replaceChildren(makeButton('', '全部资源包'));
  picker.replaceChildren(new Option('全部资源包',''));
  const groups = new Map();
  for (const pack of packs) {
    picker.add(new Option(packName(pack.path) + '  ·  ' + (Number.isInteger(pack.count) ? number(pack.count) : '…'), pack.path));
    const folder = pack.path.includes('/') ? pack.path.split('/').slice(0,-1).join('/') : '其他';
    if (!pack.path.toLowerCase().includes(filter)) continue;
    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder).push(pack);
  }
  for (const [folder, entries] of groups) {
    const group = node('details', 'source-group');
    group.dataset.group=folder;
    group.open = filter.length > 0 || entries.some(r => r.path === sourcePack) || (oldGroups.get(folder) ?? true);
    group.append(node('summary', '', folder.toLowerCase() === 'sgl' ? 'SGL 资源包' : folder));
    for (const {path,count} of entries) {
      const b=makeButton(path, packName(path)); b.title=path;
      b.append(node('small','',(Number.isInteger(count) ? number(count) : '…'))); group.append(b);
    }
    tree.append(group);
  }
  if (filter && groups.size === 0) tree.append(node('p','source-empty','没有匹配的资源包'));
  picker.value = sourcePack;
  if(focused!==null)Array.from(tree.querySelectorAll('button[data-pack]')).find(b=>b.dataset.pack===focused)?.focus({preventScroll:true});
}
let lastPackSignature='';
async function updateSources() {
  byId('sourceNav').hidden = !sourceKind();
  const packs=LocalCatalog.listPacks(kind);
  sourceCache.set(kind,packs);
  const signature=JSON.stringify([kind,sourcePack,packs.map(p=>[p.path,p.count,p.complete,p.failed])]);
  if(signature!==lastPackSignature){lastPackSignature=signature;renderPacks(packs);}
}
LocalCatalog.onProgress(({total,done,failed})=>{
  const progress=byId('catalogProgress');
  progress.hidden=!total;
  progress.classList.toggle('indexing',done<total);
  progress.textContent=(done<total?'\u6b63\u5728\u8bc6\u522b\u8d44\u6e90\u5305 ':'\u8d44\u6e90\u5305\u8bc6\u522b\u5b8c\u6210 ')+number(done)+' / '+number(total)+(failed?' \u00b7 '+number(failed)+' \u4e2a\u65e0\u6cd5\u8bc6\u522b':'');
  void updateSources();
});
byId('sourceTree').onclick = e => {
  const b = e.target.closest('button[data-pack]');
  if (b) selectPack(b.dataset.pack);
};
byId('sourceSelect').onchange = e => selectPack(e.target.value);
byId('packQuery').oninput = () => { if (sourceCache.has(kind)) renderPacks(sourceCache.get(kind)); };

let pages = 1, items = [], listAbort, searchTimer, current;
query.value = start.get('q') || '';

function node(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(ns, 'svg');
  el.classList.add('ico');
  el.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#i-' + name);
  el.append(use);
  return el;
}
function media(raw) { return LocalCatalog.has(raw) ? raw : ''; }
const mediaJobs = new WeakMap();
function attachLocalMedia(el, raw, fail) {
  if (!media(raw)) { fail?.(); return; }
  const job = {};
  mediaJobs.set(el, job);
  LocalCatalog.resolve(raw).then(url => {
    if (mediaJobs.get(el) === job) el.src = url;
  }, () => { if (mediaJobs.get(el) === job) fail?.(); });
}
function link(id, raw) {
  const el=byId(id), job={};
  mediaJobs.set(el,job); el.hidden=true;el.removeAttribute('href');
  if(media(raw))LocalCatalog.resolve(raw).then(u=>{if(mediaJobs.get(el)===job){el.href=u;el.hidden=false;}},()=>{});
}
function property(where, key, value, wide = false) {
  if (value == null || value === '') return;
  const group = node('dl', wide ? 'wide' : '');
  const dd = node('dd', '', String(value));
  group.append(node('dt', '', key), dd);
  byId(where).append(group);
  return dd;
}
async function request(path, abort) {
  const timeout = setTimeout(() => abort.abort('timeout'), 30000);
  try { return await LocalCatalog.api(path, abort.signal); }
  finally { clearTimeout(timeout); }
}
const lazy = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    if (isIntersecting && target.isConnected) {
      lazy.unobserve(target);
      attachLocalMedia(target, target.dataset.src, () => target.onerror?.());
    }
  }
}, {rootMargin: '120px 0px'}) : null;

// The grid owns its preview clocks; opening a detail view gives it sole playback.
const gridMotionPreference = matchMedia('(prefers-reduced-motion: reduce)');
let gridMotionChoice;
try {
  const saved = localStorage.getItem('local-assets.grid-motion');
  if (saved === '1' || saved === '0') gridMotionChoice = saved === '1';
} catch {}
const gridMotionButton = byId('gridMotion');
const gridMotionStates = new Map();
let gridMotionBusy = 0, gridMotionClock = 0, gridMotionRAF = 0;
const gridMotionWatch = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
  for (const e of entries) {
    const s = gridMotionStates.get(e.target);
    if (s) s.visible = e.isIntersecting && e.intersectionRatio >= .2;
  }
  refreshGridMotion();
}, {threshold: [.2]}) : null;
function gridMotionWanted() { return gridMotionChoice ?? !gridMotionPreference.matches; }
function gridMotionAllowed() { return Boolean(gridMotionWatch && gridMotionWanted() && !document.hidden && !viewer.open); }
function paintGridFrame(s, f) {
  s.canvas.width = f.bitmap.width;
  s.canvas.height = f.bitmap.height;
  const ctx = s.canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(f.bitmap, 0, 0);
  s.art.dataset.previewFrame = String(f.index + 1);
}
function gridMotionTick() {
  const now = performance.now();
  for (const s of gridMotionStates.values()) {
    if (!s.active || !s.frames || now < s.nextAt) continue;
    s.current = (s.current + 1) % s.frames.length;
    const f = s.frames[s.current];
    paintGridFrame(s, f);
    s.nextAt = now + f.ms;
  }
}
function stopGridCard(s) {
  s.active = false;
  s.abort?.abort();
  if (s.canvas) s.canvas.hidden = true;
  if (s.poster?.isConnected) s.poster.hidden = false;
  s.art.dataset.previewMotion = 'paused';
}
function setGridCard(s) {
  if (s.active) return;
  s.active = true;
  if (!s.frames) return;
  s.canvas.hidden = false;
  if (s.poster?.isConnected) s.poster.hidden = true;
  s.art.dataset.previewMotion = 'playing';
  s.current = Math.max(0, s.current || 0);
  const f = s.frames[s.current];
  paintGridFrame(s, f);
  s.nextAt = performance.now() + f.ms;
}
function compactGridImage(blob, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('aborted', 'AbortError'));
    const source = new Image();
    const u = URL.createObjectURL(blob);
    const done = () => {
      URL.revokeObjectURL(u);
      signal.removeEventListener('abort', stop);
      source.onload = source.onerror = null;
    };
    const stop = () => {
      done(); source.removeAttribute('src'); reject(new DOMException('aborted', 'AbortError'));
    };
    signal.addEventListener('abort', stop, {once:true});
    source.onload = () => {
      const ratio = Math.min(1, 208/source.naturalWidth, 144/source.naturalHeight);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(source.naturalWidth * ratio));
      c.height = Math.max(1, Math.round(source.naturalHeight * ratio));
      c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
      done(); resolve(c);
    };
    source.onerror = () => { done(); reject(Error('Image did not decode')); };
    source.src = u;
  });
}
async function loadGridFrames(s) {
  if (s.abort || s.frames || s.bad || !s.active) return;
  const ac = s.abort = new AbortController();
  const expiry = setTimeout(() => ac.abort('grid-preview-timeout'), 20000);
  ++gridMotionBusy;
  try {
    const a = await request('/api/assets/' + encodeURIComponent(s.id), ac);
    if (!Array.isArray(a.frames) || a.frames.length < 2) throw Error('No usable frames');
    const n = a.frames.length, count = Math.min(8, n), frames = [];
    for (let j = 0; j < count; ++j) {
      const index = Math.floor(j * n / count);
      const f = a.frames[index];
      const src = media(f?.url);
      if (!src || (f.width && f.height && f.width * f.height > 1048576)) continue;
      try {
        const blob = await LocalCatalog.blob(src);
        if (blob.size > 1500000) continue;
        const bitmap = await compactGridImage(blob, ac.signal);
        const ms = Number(f.durationMs);
        frames.push({bitmap,index,ms:Number.isFinite(ms) && ms > 0 ? Math.max(100,Math.min(650,ms)) : 140});
      } catch (err) {
        if (ac.signal.aborted) throw err;
      }
    }
    if (ac.signal.aborted || !s.tile.isConnected) return;
    if (frames.length < 2) throw Error('Not enough valid images');
    s.frames = frames;
    s.current = 0;
    s.canvas = node('canvas', 'grid-sprite');
    s.canvas.setAttribute('aria-hidden','true');
    s.canvas.hidden = true;
    s.art.prepend(s.canvas);
    s.active = false; // ready: refresh activates it only if still selected and visible
  } catch {
    if (!ac.signal.aborted || ac.signal.reason === 'grid-preview-timeout') s.bad = true;
  } finally {
    clearTimeout(expiry);
    --gridMotionBusy;
    if (s.abort === ac) s.abort = null;
    queueGridMotion();
  }
}
function refreshGridMotion() {
  gridMotionButton.hidden = !gridMotionWatch || !gridMotionStates.size;
  gridMotionButton.setAttribute('aria-pressed',String(gridMotionWanted()));
  gridMotionButton.querySelector('span').textContent = gridMotionWanted() ? '暂停缩略图' : '播放缩略图';
  const allowed = gridMotionAllowed();
  const next = new Set();
  if (allowed) {
    const center = innerHeight/2;
    const options = [...gridMotionStates.values()].filter(s => s.visible && !s.bad && s.tile.isConnected);
    options.sort((a,b) => {
      const aa = a.tile.getBoundingClientRect(), bb = b.tile.getBoundingClientRect();
      return Math.abs(aa.top + aa.height/2 - center) - Math.abs(bb.top + bb.height/2 - center);
    });
    // A typical phone viewport holds 4 to 8 cards. Limit large desktop grids too.
    for (const s of options.slice(0, innerWidth < 650 ? 8 : 16)) next.add(s);
  }
  for (const s of gridMotionStates.values()) {
    if (next.has(s)) setGridCard(s);
    else if (s.active || s.abort) stopGridCard(s);
  }
  const cap = innerWidth < 650 ? 2 : 3;
  for (const s of next) {
    if (gridMotionBusy >= cap) break;
    loadGridFrames(s);
  }
  if ([...next].some(s => s.frames)) {
    if (!gridMotionClock) gridMotionClock = setInterval(gridMotionTick, 90);
  } else if (gridMotionClock) {
    clearInterval(gridMotionClock); gridMotionClock = 0;
  }
}
function queueGridMotion() {
  if (document.hidden) { refreshGridMotion(); return; }
  if (!gridMotionRAF) gridMotionRAF = requestAnimationFrame(() => { gridMotionRAF = 0; refreshGridMotion(); });
}
function resetGridMotion() {
  for (const s of gridMotionStates.values()) stopGridCard(s);
  gridMotionWatch?.disconnect();
  gridMotionStates.clear();
  refreshGridMotion();
}
function watchGridMotion(tile, art, id) {
  if (!gridMotionWatch || !/^[a-z0-9_-]{1,100}$/i.test(String(id))) return;
  gridMotionStates.set(tile,{tile, art, id:String(id), poster:art.querySelector('img'),visible:false});
  gridMotionWatch.observe(tile);
}
gridMotionButton.addEventListener('click', () => {
  gridMotionChoice = !gridMotionWanted();
  try { localStorage.setItem('local-assets.grid-motion',gridMotionChoice ? '1' : '0'); } catch {}
  refreshGridMotion();
});
gridMotionPreference.addEventListener?.('change', refreshGridMotion);
document.addEventListener('visibilitychange', refreshGridMotion);
window.addEventListener('resize', queueGridMotion, {passive:true});


// Durations were measured offline against the pinned audio snapshot; never
// fetch every audio file just to draw the list.
const originalAudioDuration = Object.create(null);
const listAudio = new Audio();
listAudio.preload = 'none';
let listAudioRow, listAudioVersion = 0;
const listAudioStatus = byId('audioListStatus');
function durationText(ms) {
  if (!valid(ms)) return '—';
  if (ms < 10000) return (ms/1000).toFixed(2) + ' 秒';
  const seconds = Math.round(ms/1000);
  return Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0');
}
function drawAudioRow(row, playing = false) {
  row.play.replaceChildren(icon(playing ? 'pause' : 'play'));
  const verb = playing ? '暂停' : '播放';
  row.play.setAttribute('aria-label',verb + ' ' + row.name);
  row.play.title = verb;
  row.el.dataset.playing = String(playing);
}
function refreshAudioRow() {
  if (!listAudioRow?.el.isConnected) return;
  const row = listAudioRow;
  drawAudioRow(row,!listAudio.paused && !listAudio.ended && !listAudio.error);
  if (Number.isFinite(listAudio.duration) && listAudio.duration > 0) {
    if (!valid(row.durationMs)) {
      row.length.textContent = durationText(listAudio.duration*1000);
      row.length.dateTime = 'PT'+listAudio.duration.toFixed(3)+'S';
      row.length.setAttribute('aria-label','总时长 '+row.length.textContent);
    }
    const part = Math.max(0,Math.min(1,listAudio.currentTime / listAudio.duration));
    row.progress.value = part;
  }
}
for (const ev of ['play','pause','ended','timeupdate','loadedmetadata','durationchange']) listAudio.addEventListener(ev,refreshAudioRow);
listAudio.addEventListener('error', () => {
  if (!listAudioRow || !listAudio.getAttribute('src')) return;
  listAudioStatus.textContent = '这条音频没能播放，可以在详情里打开原文件。';
  refreshAudioRow();
});
function stopAudioList() {
  listAudioVersion++;
  const row = listAudioRow;
  listAudioRow = undefined;
  listAudio.pause();
  if (listAudio.getAttribute('src')) {
    listAudio.removeAttribute('src');
    listAudio.load();
  }
  if (row?.el.isConnected) {
    drawAudioRow(row);
    row.progress.value = 0;
  }
  listAudioStatus.textContent = '';
}
async function toggleAudioRow(row) {
  if (listAudioRow === row && !listAudio.paused && !listAudio.ended) {
    listAudio.pause();
    return;
  }
  if (listAudioRow !== row) {
    stopAudioList();
    listAudioRow = row;
    const generation = listAudioVersion;
    const url = await LocalCatalog.resolve(row.src).catch(()=>null);
    if (!url || generation !== listAudioVersion || listAudioRow !== row) { if(listAudioRow===row && generation===listAudioVersion) listAudioStatus.textContent='此条目无法试听。'; return; }
    listAudio.src = url;
  } else if (listAudio.error) {
    listAudio.load();
  }
  const version = ++listAudioVersion;
  listAudioStatus.textContent = '';
  try { await listAudio.play(); }
  catch {
    if (version === listAudioVersion && listAudioRow === row) {
      listAudioStatus.textContent = '这条音频没能播放，可以在详情里打开原文件。';
      refreshAudioRow();
    }
  }
}
function audioListRow(a,index) {
  const el = node('article','audio-list-row');
  el.dataset.audioId=String(a.id??'');
  const name = titleOf(a), src = media(a.url);
  const play = node('button','audio-list-play'); play.type='button'; play.disabled=!src;
  const text = node('div','audio-list-title');
  const title = node('span','audio-list-name',name);title.title = name;
  const path = node('small','audio-list-path',a.path || a.source || a.mime || '');
  path.title = path.textContent;
  text.append(title,path);
  const length = node('time','audio-list-time',durationText(originalAudioDuration[a.id]));
  if(valid(originalAudioDuration[a.id])) length.dateTime = 'PT'+(originalAudioDuration[a.id]/1000).toFixed(3)+'S';
  length.setAttribute('aria-label','总时长 '+length.textContent);
  const detail = node('button','audio-list-detail'); detail.type='button';
  detail.append(icon('next')); detail.title='详情';
  detail.setAttribute('aria-label','查看 '+name+' 的详情');
  detail.onclick = () => openItem(index);
  const progress = node('progress','audio-list-progress'); progress.max=1;progress.value=0;
  progress.setAttribute('aria-hidden','true');
  const row={el,name,src,play,length,progress,durationMs:originalAudioDuration[a.id]};
  drawAudioRow(row);
  play.onclick = () => toggleAudioRow(row);
  el.append(play,text,length,detail,progress);
  return el;
}


function tile(a, index) {
  if (a.kind === "audio") return audioListRow(a,index);
  const result = node('button', 'tile');
  result.type = 'button';
  result.title = [titleOf(a), a.path].filter(Boolean).join('\n');
  const art = node('span', 'art ' + (['audio','video'].includes(a.kind) ? a.kind : 'checkers'));
  const unavailable = a.previewUnsupported === true;
  const src = unavailable ? '' : media(a.thumb) || (a.kind === 'image' ? media(a.url) : '');
  const info = node('span', 'subline');
  const sub = dims => [labels[a.kind] || '素材', dims || size(a) || a.mime || ''].filter(Boolean).join(' · ');
  info.textContent = sub();
  if (src) {
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.loading = 'lazy';
    img.addEventListener('error', () => img.replaceWith(node('span', 'subline', '缩略图不可用')));
    if (!a.thumb && a.kind === 'image') img.onload = () => {
      info.textContent = sub(size(a) || size({width: img.naturalWidth, height: img.naturalHeight}));
    };
    img.dataset.src = src;
    art.append(img);
    if (lazy) lazy.observe(img); else attachLocalMedia(img, src, () => img.onerror?.());
  } else {
    art.append(icon(isKind(a.kind) ? a.kind : 'layers'));
  }
  if (a.kind === 'animation') {
    const flag = node('span', 'flag');
    flag.append(icon('animation'), unavailable ? '暂不支持预览' : valid(a.count) ? number(a.count) + ' 帧' : '动画');
    art.append(flag);
  }
  result.append(art, node('span', 'caption', titleOf(a)), info);
  result.onclick = () => openItem(index);
  if (a.kind === 'animation' && !unavailable) watchGridMotion(result,art,a.id);
  return result;
}
function syncFilters() {
  for (const b of byId('filters').querySelectorAll('button'))
    b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
}
function showNotice(text, reset = false) {
  byId('notice').hidden = false;
  byId('notice').querySelector('p').textContent = text;
  byId('retry').textContent = reset ? '查看全部素材' : '重试';
  byId('retry').onclick = () => {
    if (reset) { query.value = ''; sourcePack = ''; page = 1; }
    list();
  };
}
const topPages = byId('topPages'), topPageNum = byId('topPageNum');
function paintTopPages(current, syncInput = false) {
  topPages.hidden = !sourceKind() || pages <= 1;
  const topPrev = byId('topPrevPage'), topNext = byId('topNextPage');
  topPrev.disabled = current <= 1;
  topNext.disabled = current >= pages;
  topPageNum.max = pages;
  if (syncInput || document.activeElement !== topPageNum) topPageNum.value = current;
  byId('topPageTotal').textContent = number(pages);
}
topPages.onsubmit = e => { e.preventDefault(); goPage(topPageNum.value); };
button('topPrevPage', () => goPage((continuation?.last ?? page) - 1));
button('topNextPage', () => goPage((continuation?.last ?? page) + 1));

function listCounts(total, visible) {
  return '已载入 ' + number(visible) + ' / ' + number(total) + ' 项';
}
function changeBatch(n) {
  page = n;
  list(true);
}
function paintScrollControls() {
  scrollWatcher?.unobserve(scrollTrigger);
  const s = continuation;
  scrollWrap.hidden = !s;
  if (!s) return;
  const boundary = s.last >= s.end;
  const finished = s.last >= pages;
  scrollPrev.hidden = s.start <= 1;
  scrollNext.hidden = finished;
  scrollNext.disabled = s.loading;
  scrollNext.textContent = boundary ? '继续浏览 · 第 ' + number(s.last + 1) + ' 页' :
    s.failed ? '重试加载' : '加载下一页';
  const hint = byId('scrollStatus');
  hint.textContent = s.loading ? '正在加载下一页…' :
    s.failed ? '下一页暂时加载失败，之前的内容仍可查看。' :
    finished ? '已到末尾' :
    boundary ? '本批已加载完。继续浏览将卸载本批内容。' : '';
  scrollWrap.dataset.loadedPage = s.last;
  if (!s.loading && !s.failed && !boundary && !finished) scrollWatcher?.observe(scrollTrigger);
}
async function fetchNextPage(manual) {
  const s = continuation;
  if (!s || s.loading || s.last >= pages) return;
  if (s.last >= s.end) {
    if (manual) changeBatch(s.last + 1);
    return;
  }
  if ((s.failed || viewer.open) && !manual) return;
  s.loading = true;
  s.failed = false;
  paintScrollControls();
  const next = s.last + 1;
  const params = new URLSearchParams(s.params);
  params.set('page', String(next));
  try {
    const data = await request('/api/assets?' + params, s.abort);
    if (continuation !== s || s.abort.signal.aborted) return;
    if (!Array.isArray(data.items) || !data.items.length || Number(data.page) !== next)
      throw Error('目录分页格式不正确');
    const offset = items.length;
    const added = data.items.filter(item => !s.ids.has(item.id) && s.ids.add(item.id));
    const cards = added.map((item,i) => tile(item,offset + i));
    items.push(...added);
    grid.append(...cards);
    s.last = next;
    paintTopPages(next);
    byId('summary').textContent = listCounts(s.total, items.length);
  } catch {
    if (continuation === s && !s.abort.signal.aborted) s.failed = true;
  } finally {
    if (continuation === s) {
      s.loading = false;
      paintScrollControls();
    }
  }
}
scrollNext.onclick = () => fetchNextPage(true);
scrollPrev.onclick = () => {
  if (continuation) changeBatch(Math.max(1, Math.floor((continuation.start - 1) / BATCH_PAGES) * BATCH_PAGES - BATCH_PAGES + 1));
};
viewer.addEventListener('close', () => { if (continuation) paintScrollControls(); });
async function list(scroll = false) {
  clearTimeout(searchTimer);
  listAbort?.abort();
  continuation = null;
  paintScrollControls();
  const abort = listAbort = new AbortController();
  const q = query.value.trim();
  const params = new URLSearchParams({q, page: String(page), limit: String(LIMIT)});
  if (kind) params.set('kind', kind);
  if (sourcePack) params.set('pack', sourcePack);
  const loc = new URL(location.href);
  loc.search = '';
  if (q) loc.searchParams.set('q', q);
  if (kind) loc.searchParams.set('kind', kind);
  if (sourcePack) loc.searchParams.set('pack', sourcePack);
  if (page > 1) loc.searchParams.set('page', page);
  try { history.replaceState(null, '', loc); } catch {}
  syncFilters();
  void updateSources();
  query.placeholder = sourcePack ? '在 ' + packName(sourcePack) + ' 内搜索' : '搜索名称或路径';
  lazy?.disconnect();
  resetGridMotion();
  stopAudioList();
  grid.classList.remove("all-audio");
  grid.replaceChildren();
  items = [];
  topPages.hidden = byId('pages').hidden = byId('notice').hidden = true;
  byId('summary').textContent = '正在读取素材…';
  grid.setAttribute('aria-busy', 'true');
  if (scroll) window.scrollTo(0, 0);
  try {
    const data = await request('/api/assets?' + params, abort);
    if (abort !== listAbort) return;
    if (!Array.isArray(data.items)) throw Error('目录格式不正确');
    items = data.items;
    const total = Number.isFinite(+data.total) ? Math.max(0, +data.total) : items.length;
    const limit = valid(data.limit) ? Number(data.limit) : LIMIT;
    pages = Math.max(1, Math.ceil(total / limit));
    if (page > pages) { page = pages; return list(scroll); }
    byId('summary').textContent = '共 ' + number(total) + ' 项' + (pages > 1 ? ' · 第 ' + number(page) + ' / ' + number(pages) + ' 页' : '');
    if (!items.length) showNotice(q || kind ? '没有匹配的素材' : '目录里暂时没有素材', Boolean(q || kind));
    grid.classList.toggle("all-audio", items.length>0 && items.every(a=>a.kind==="audio"));
    grid.replaceChildren(...items.map(tile));
    byId('pageTotal').textContent = number(pages);
    byId('pageNum').max = pages;
    byId('pageNum').value = page;
    byId('prevPage').disabled = page <= 1;
    byId('nextPage').disabled = page >= pages;
    byId('pages').hidden = scrollKind() || pages <= 1;
    paintTopPages(page, true);
    if (scrollKind() && items.length) {
      continuation = {params,abort,start:page,last:page,
        end:Math.ceil(page/BATCH_PAGES)*BATCH_PAGES,total,ids:new Set(items.map(item => item.id)),
        loading:false,failed:false};
      byId('summary').textContent = listCounts(total, items.length);
      paintScrollControls();
    }
  } catch (error) {
    if (abort !== listAbort || error.name === 'AbortError') return;
    byId('summary').textContent = '读取失败';
    showNotice('暂时无法读取素材目录，请稍后重试。');
  } finally {
    if (abort === listAbort) grid.setAttribute('aria-busy', 'false');
  }
}
function goPage(n) { page = clamp(n, 1, pages); list(true); }
byId('pages').onsubmit = e => { e.preventDefault(); goPage(byId('pageNum').value); };
button('prevPage', () => goPage(page - 1));
button('nextPage', () => goPage(page + 1));
byId('filters').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (kind !== b.dataset.kind) {
    const browsingBothKinds = (kind === '' || scrollKind()) && ['', 'image','animation'].includes(b.dataset.kind);
    if (!browsingBothKinds || (sourcePack && !LocalCatalog.listPacks(b.dataset.kind).some(p => p.path === sourcePack))) sourcePack = '';
    byId('packQuery').value = '';
  }
  kind = b.dataset.kind;
  page = 1;
  list();
};
function search() { page = 1; list(); }
byId('search').onsubmit = e => { e.preventDefault(); search(); };
query.addEventListener('input', e => {
  clearTimeout(searchTimer);
  if (!e.isComposing) searchTimer = setTimeout(search, 280);
});
query.oncompositionend = () => { clearTimeout(searchTimer); searchTimer = setTimeout(search, 280); };

// Each detail session owns its requests, playback clock and bounded preload cache.
function release() {
  if (!current) return;
  const old = current;
  current = null;
  old.abort.abort();
  clearTimeout(old.timer);
  clearTimeout(old.progress);
  old.cache.clear();
  for (const m of picture.querySelectorAll('video,audio')) {
    m.pause();
    m.removeAttribute('src');
    m.load();
  }
  picture.replaceChildren();
  byId('strip').replaceChildren();
}
function shut() {
  release();
  viewer.close();
  queueGridMotion();
}
viewer.oncancel = e => { e.preventDefault(); shut(); };
viewer.onclick = e => {
  if (e.target !== viewer) return;
  const r = viewer.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX >= r.right || e.clientY < r.top || e.clientY >= r.bottom) shut();
};
button('close', shut);
button('prevItem', () => openItem(current.index - 1));
button('nextItem', () => openItem(current.index + 1));

async function openItem(index) {
  stopAudioList();
  const entry = items[index];
  if (!entry) return;
  release();
  const s = current = {
    index, abort: new AbortController(), frames: [], cache: new Map(), target: 0, shown: -1, playing: false, version: 0,
  };
  byId('prevItem').disabled = index === 0;
  byId('nextItem').disabled = index === items.length - 1;
  byId('title').textContent = titleOf(entry);
  byId('type').textContent = labels[entry.kind] || '素材';
  byId('status').textContent = '';
  byId('stageMessage').textContent = '正在载入素材…';
  for (const id of ['display','transport','frameInfo','modes','hints','openFile','openFrame','copyPath']) byId(id).hidden = true;
  for (const id of ['properties','frameProps']) byId(id).replaceChildren();
  byId('zoom').value = 'fit';
  picture.className = '';
  stage.className = byId('surface').value;
  if (!viewer.open) viewer.showModal();
  refreshGridMotion();
  stage.focus({preventScroll:true});
  byId('details').scrollTop = 0;
  document.querySelector('.viewer-body').scrollTop = 0;
  try {
    const id = String(entry.id ?? '');
    if (!id || id === '.' || id === '..') throw Error('Invalid ID');
    // Unsupported entries already have all available metadata in the list.
    const data = entry.previewUnsupported === true ? entry :
      await request('/api/assets/' + encodeURIComponent(id), s.abort);
    if (current !== s) return;
    const a = s.asset = {...entry, ...data};
    const animated = a.kind === 'animation';
    if (animated && Array.isArray(a.frames)) s.frames = a.frames.map(f => typeof f === 'string' ? {url: f} : (f || {}));
    const n = s.frames.length;
    byId('title').textContent = titleOf(a);
    byId('title').title = titleOf(a);
    byId('type').textContent = labels[a.kind] || '素材';
    property('properties', '素材名称', titleOf(a), true);
    property('properties', '来源', a.source, true);
    property('properties', '路径', a.path, true);
    if (size(a)) s.dimensions = property('properties', '原始尺寸', size(a));
    if (animated) property('properties', '总帧数', n || a.count);
    property('properties', '格式', a.mime);
    property('properties', '说明', a.notes, true);
    byId('copyPath').hidden = !a.path;
    link('openFile', media(a.originalUrl) ? a.originalUrl : (!animated ? a.url : ''));
    if (a.kind === 'audio' || a.kind === 'video') return presentMedia(s);
    if (a.previewUnsupported === true) {
      byId('stageMessage').textContent = '这段 AO 动画暂不支持预览。可查看素材来源或复制路径。';
      return;
    }
    if (animated && !n) {
      byId('stageMessage').textContent = '没有可逐帧查看的图像。';
      return;
    }
    if (!animated) s.frames = [a];
    byId('display').hidden = false;
    if (animated) {
      byId('transport').hidden = byId('frameInfo').hidden = false;
      byId('modes').hidden = byId('hints').hidden = n <= 1;
      byId('frameTotal').textContent = number(n);
      for (const id of ['timeline','frameNum']) byId(id).max = n;
      for (const id of ['timeline','frameNum','speed','loop','play']) byId(id).disabled = n <= 1;
      s.fallback = s.frames.some(f => !valid(f.durationMs));
      playbackLabel(s);
      syncPlayback(s);
    }
    showFrame(s, 0);
  } catch {
    if (current !== s) return;
    byId('stageMessage').textContent = '无法载入素材详情。请关闭后重试。';
  }
}

async function presentMedia(s) {
  const a = s.asset;
  const src = media(a.url);
  const message = byId('stageMessage');
  if (!src) { message.textContent = '缺少可预览的媒体链接。'; return; }
  const player = node(a.kind);
  player.controls = true;
  player.preload = 'metadata';
  player.playsInline = true;
  player.autoplay = false;
  player.onloadedmetadata = () => {
    if (current !== s) return;
    if (player.videoWidth && !s.dimensions)
      property('properties', '原始尺寸', player.videoWidth + ' × ' + player.videoHeight + ' px');
    if (valid(player.duration)) property('properties', '时长', player.duration.toFixed(2) + ' 秒');
  };
  player.onerror = () => {
    if (current === s) byId('status').textContent = '浏览器无法播放此格式，请尝试打开原文件。';
  };
  message.textContent = '';
  stage.className = a.kind === 'video' ? 'dark' : 'checkers';
  if (a.kind === 'audio') {
    const box = node('div', 'audio-box');
    box.append(icon('audio'), player);
    picture.replaceChildren(box);
  } else {
    if (media(a.thumb)) void LocalCatalog.resolve(a.thumb).then(u=>{if(current===s)player.poster=u;},()=>{});
    picture.replaceChildren(player);
  }
  const u=await LocalCatalog.resolve(src).catch(()=>null); if(current===s && u) player.src=u; else if(current===s) message.textContent='无法预览此文件。';
}

function playbackLabel(s) {
  const speed = +byId('speed').value;
  byId('timing').textContent = s.fallback
    ? '预览速度（非原版动画时序） · 未标时帧按 ' + (1000 / FALLBACK_MS * speed) + ' 帧/秒'
    : '按素材记录的帧时长播放 · ' + speed + '×';
}

function displayOptions() {
  const img = picture.querySelector('img');
  const zoom = byId('zoom').value;
  stage.className = byId('surface').value;
  picture.classList.toggle('pixel', byId('pixel').checked);
  picture.classList.toggle('zoomed', zoom !== 'fit');
  if (img) {
    if (zoom === 'fit') img.removeAttribute('width');
    else img.width = img.naturalWidth * Number(zoom);
  }
}
for (const id of ['zoom','surface','pixel']) byId(id).onchange = displayOptions;

function imageFor(s, i) {
  if (s.cache.has(i)) return s.cache.get(i);
  const src = media(s.frames[i]?.url);
  if (!src) return Promise.reject(Error('Missing frame URL'));
  const promise = new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.alt = s.frames[i].name || titleOf(s.asset);
    img.onload = () => resolve(img);
    img.onerror = () => reject(Error('Broken frame'));
    attachLocalMedia(img, src, () => img.onerror?.());
  });
  s.cache.set(i, promise);
  promise.catch(() => s.cache.delete(i));
  // Large archives can contain thousands of frames. Never keep them all decoded.
  if (s.cache.size > 4) s.cache.delete(s.cache.keys().next().value);
  return promise;
}

function syncPlayback(s) {
  const play = byId('play'), label = s.playing ? '暂停' : '播放';
  byId('modePlay').setAttribute('aria-pressed', String(s.playing));
  byId('modeStep').setAttribute('aria-pressed', String(!s.playing));
  play.setAttribute('aria-label', label);
  play.setAttribute('aria-pressed', String(s.playing));
  play.replaceChildren(icon(s.playing ? 'pause' : 'play'), node('span', '', label));
}
function pause(s) {
  clearTimeout(s.timer);
  if (s.playing && s.pending && s.shown >= 0) {
    ++s.version; clearTimeout(s.progress);
    s.pending = false; s.target = s.shown;
    byId('timeline').value = byId('frameNum').value = s.shown + 1;
    byId('prevFrame').disabled = s.shown === 0;
    byId('nextFrame').disabled = s.shown === s.frames.length - 1;
    byId('stageMessage').textContent = '';
  }
  s.playing = false;
  syncPlayback(s);
}
function schedule(s) {
  clearTimeout(s.timer);
  if (current !== s || !s.playing || s.pending || s.shown < 0) return;
  const last = s.shown === s.frames.length - 1;
  const next = last ? 0 : s.shown + 1;
  const ms = Number(s.frames[s.shown].durationMs);
  if (!last || byId('loop').checked) imageFor(s, next).catch(() => {});
  s.timer = setTimeout(() => {
    if (current !== s || !s.playing) return;
    if (last && !byId('loop').checked) return pause(s);
    showFrame(s, next);
  }, Math.max(16, (valid(ms) ? ms : FALLBACK_MS) / Number(byId('speed').value)));
}
function toggle() {
  const s = current;
  if (!s || s.frames.length < 2) return;
  if (s.playing) return pause(s);
  s.playing = true;
  syncPlayback(s);
  if (s.shown === s.frames.length - 1 && !s.pending) showFrame(s, 0);
  else if (s.shown < 0 && !s.pending) showFrame(s, s.target);
  else schedule(s);
}
function seek(i) {
  const s = current;
  if (!s?.frames.length) return;
  pause(s);
  showFrame(s, clamp(i, 0, s.frames.length - 1));
}
function seekField() {
  const input = byId('frameNum');
  if (!input.value) { input.value = current.target + 1; return; }
  seek(Number(input.value) - 1);
}
button('prevFrame', () => seek(current.target - 1));
button('nextFrame', () => seek(current.target + 1));
button('play', toggle);
button('modePlay', () => { if (!current.playing) toggle(); });
button('modeStep', () => pause(current));
byId('timeline').oninput = e => seek(Number(e.target.value) - 1);
byId('frameNum').onfocus = () => { if (current) pause(current); };
byId('frameNum').onchange = seekField;
byId('frameNum').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); seekField(); e.target.blur(); } };
byId('speed').onchange = () => { playbackLabel(current); schedule(current); };

function updateStrip(s, i) {
  const strip = byId('strip'), n = s.frames.length;
  const first = clamp(i - 5, 0, Math.max(0, n - 11));
  if (s.first === undefined || i < s.first || i >= s.first + 11 || (!s.playing && s.first !== first)) {
    s.first = first;
    const children = [];
    for (let j = first; j < Math.min(n, first + 11); j++) {
      const frame = s.frames[j];
      const b = node('button', 'checkers');
      b.dataset.index = j;
      b.title = '第 ' + (j + 1) + ' 帧' + (frame.name ? ' · ' + frame.name : '');
      b.setAttribute('aria-label', b.title);
      b.onclick = () => seek(j);
      const src = media(frame.thumb) || media(frame.url);
      if (src) {
        const img = new Image();
        img.loading = 'lazy';
        img.decoding = 'async';
        img.alt = '';
        img.onerror = () => img.remove();
        attachLocalMedia(img, src, () => img.onerror?.());
        b.append(img);
      }
      b.append(node('span', '', j + 1));
      children.push(b);
    }
    strip.replaceChildren(...children);
  }
  for (const b of strip.children) {
    const active = +b.dataset.index === i;
    b.setAttribute('aria-current', String(active));
    if (active) {
      const box = strip.getBoundingClientRect(), item = b.getBoundingClientRect();
      if (item.left < box.left || item.right > box.right)
        strip.scrollLeft += item.left - box.left - (box.width - item.width) / 2;
    }
  }
}

function frameProps(s, i, dims) {
  const f = s.frames[i];
  byId('frameProps').replaceChildren();
  property('frameProps', '帧名', f.name || '第 ' + (i + 1) + ' 帧', true);
  property('frameProps', '原始尺寸', dims);
  if (valid(f.durationMs)) property('frameProps', '帧时长', f.durationMs + ' ms');
  if (f.offsetX != null || f.offsetY != null)
    property('frameProps', '原始偏移', 'X: ' + (f.offsetX ?? '—') + '  Y: ' + (f.offsetY ?? '—'));
  if (f.path && f.path !== s.asset.path) property('frameProps', '帧路径', f.path, true);
  link('openFrame', media(f.originalUrl) ? f.originalUrl : f.url);
}
async function showFrame(s, i) {
  const version = ++s.version;
  const animated = s.asset.kind === 'animation';
  clearTimeout(s.timer);
  clearTimeout(s.progress);
  s.pending = true;
  s.target = i;
  const message = byId('stageMessage');
  message.textContent = s.shown < 0 ? '正在载入图像…' : '';
  if (animated) {
    byId('timeline').value = i + 1;
    byId('frameNum').value = i + 1;
    byId('prevFrame').disabled = i === 0;
    byId('nextFrame').disabled = i === s.frames.length - 1;
    if (s.shown >= 0) s.progress = setTimeout(() => { message.textContent = '正在载入第 ' + (i + 1) + ' 帧…'; }, 350);
  }
  try {
    const img = await imageFor(s, i);
    if (current !== s || version !== s.version) return;
    // Swap only after load: the last complete image stays visible while the next is fetched.
    clearTimeout(s.progress);
    s.pending = false;
    s.shown = i;
    message.textContent = '';
    picture.replaceChildren(img);
    displayOptions();
    const dims = img.naturalWidth + ' × ' + img.naturalHeight + ' px';
    if (animated) {
      frameProps(s, i, dims);
      updateStrip(s, i);
      schedule(s);
    } else if (!s.dimensions) s.dimensions = property('properties', '原始尺寸', dims);
  } catch {
    if (current !== s || version !== s.version) return;
    clearTimeout(s.progress);
    s.pending = false;
    pause(s);
    message.textContent = animated ? '第 ' + (i + 1) + ' 帧载入失败' +
      (s.shown >= 0 ? '，仍显示第 ' + (s.shown + 1) + ' 帧。' : '，请尝试切换帧。') : '无法显示此图像。';
  }
}

button('copyPath', async () => {
  const s = current;
  if (!s?.asset?.path) return;
  let ok = false;
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(s.asset.path); ok = true; }
  } catch { /* LAN HTTP may not provide Clipboard API. */ }
  if (current !== s) return;
  if (!ok) {
    const input = node('textarea', 'copy-source');
    input.value = s.asset.path;
    viewer.append(input);
    input.select();
    try { ok = document.execCommand('copy'); } catch { /* use manual selection */ }
    input.remove();
    byId('copyPath').focus();
  }
  byId('status').textContent = ok ? '已复制路径' : '请选中上方路径手动复制。';
});
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey ||
      e.target.matches('input,select,textarea,audio,video,[contenteditable]')) return;
  if (!viewer.open) {
    if (e.key === '/') { e.preventDefault(); query.focus(); }
    return;
  }
  const s = current;
  if (!s?.frames.length || s.asset.kind !== 'animation') return;
  if (e.key === ' ' && e.target.matches('#close,#prevItem,#nextItem,#play,#copyPath,#modePlay,#modeStep,a')) return;
  switch (e.key) {
    case 'ArrowLeft': seek(s.target - 1); break;
    case 'ArrowRight': seek(s.target + 1); break;
    case 'Home': seek(0); break;
    case 'End': seek(s.frames.length - 1); break;
    case ' ': if (!e.repeat) toggle(); break;
    default: return;
  }
  e.preventDefault();
});
document.addEventListener('visibilitychange', () => { if (document.hidden && current?.playing) pause(current); });
list();

async function loadMeta() {
  try {
    const meta = await request('/api/meta', new AbortController());
    const footer = byId('meta');
    if (typeof meta.commit === 'string' && /^[a-f0-9]{7,64}$/i.test(meta.commit)) {
      const ref = node('span', '', 'Forgejo · ' + meta.commit.slice(0, 10));
      ref.title = meta.commit;
      footer.append(ref);
    }
    for (const [key, label] of Object.entries(labels)) {
      const value = meta.counts?.[key];
      if (Number.isSafeInteger(value) && value >= 0) footer.append(node('span', '', label + ' ' + number(value)));
    }
    const skipped = Array.isArray(meta.skipped) ? meta.skipped.length : meta.skipped;
    if (Number.isSafeInteger(skipped) && skipped > 0) footer.append(node('span', '', '未收录 ' + number(skipped) + ' 项'));
    footer.hidden = !footer.childElementCount;
  } catch { /* Metadata is optional; keep the browser usable without it. */ }
}
loadMeta();

function importLocalFiles(e) {
  const input=e.currentTarget;
  if(!input.files?.length)return;
  if(viewer.open)shut();
  listAbort?.abort();
  resetGridMotion();stopAudioList();
  const result=LocalCatalog.addFiles(input.files);
  input.value='';
  sourceCache.clear();lastPackSignature='';sourcePack='';kind='';query.value='';byId('packQuery').value='';page=1;
  byId('meta').replaceChildren();
  const progress=byId('catalogProgress');progress.hidden=true;progress.textContent='';
  void list();
  byId('importStatus').textContent=result.total?'已识别 '+number(result.total)+' 个本地文件和包。':'没有支持的本地文件。';
}
for(const id of ['importFolder','importFiles']) byId(id).addEventListener('change',importLocalFiles);
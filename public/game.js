'use strict';
// Jingle Shells client: 8-bit renderer with follow camera, input, audio, lobby.
(() => {
// world size comes from the server's start message (setWorld); these are the v2 defaults
let W = 2400, H = 1200, WATER = 1120;
const DT = 1 / 60;
const COLORS = Art.TEAM;
const $ = id => document.getElementById(id);
const ART = window.Art;
const cv = $('cv'), ctx = cv.getContext('2d');
const DOCS = {
  tinsel: ['Tinsel Recon', '+25% speed and walking range, high jump, 3 snowball teleports. Tool (T): Tinsel Grapple, hook a ledge and reel yourself up.'],
  heavy: ['Gingerbread Heavy', '125 HP, 20% less knockback, 10 mortar shells with a bigger blast. Tool (T): Snow Wall, drop a packed-snow wall in front of you. Weapon (B): Bazooka, 3 rockets that loop-the-loop before a huge crater.'],
  bruiser: ['Sugar-Rush Bruiser', '+30% melee/shotgun damage, double jump. Tool (T): Sugar Dash, barrel forward and send enemies flying.'],
  command: ['North Pole High Command', '3 sleigh airstrikes. With a live Officer each drops 7 bombs in a tight line, plus an aim and velocity bonus.'],
  intel: ['Polar Intelligence', 'Agents in suits and shades. SATELLITE x2 (key 6): red + green lasers drill shafts, no sleigh strike. NEURALIZER x2 (N): send an enemy back to spawn. MINES x3 (T).'],
};
const TOOLS = { tinsel: ['grapple', 'Tinsel Grapple'], heavy: ['wall', 'Snow Wall'], bruiser: ['dash', 'Sugar Dash'], intel: ['mine', 'Pressure Mine'] };
const SAT_HW = 8;   // mirror of the server's SAT.HW: half width of the drilled shaft (16px total)
const WEAPONS = [
  ['rifle', 'Candy Cane Rifle'], ['pistol', 'Gingerbread Pistol'], ['mortar', 'Fruitcake Mortar'],
  ['shotgun', 'Chestnut Shotgun'], ['uppercut', 'Mistletoe Uppercut'],
  ['airstrike', 'Sleigh Airstrike'], ['flask', 'Maple Flask'], ['teleport', 'Snowball Teleport'],
  ['grenade', 'Bauble Bomb'], ['drones', 'Shelf-Elf Drones'],
];
const BAZ = ['bazooka', 'Gingerbread Bazooka'];                 // Heavy only, key B, 3 per match
const CHARGED = { mortar: 1, teleport: 1, grenade: 1, bazooka: 1 };
const CLICKFIRE = { airstrike: 1, drones: 1, satellite: 1 };
// click-to-target satellite: (x1) red first, then green; then the strike is sent
let sat1 = null, satBusy = -9;
let satFx = { t0: -9, x1: 0, x2: 0 }, beams = [], neuFx = [], mineSeen = {};

// ---------- audio (all synthesis lives in public/audio.js) ----------
const AUD = window.AudioMod;
let soundMode = AUD ? AUD.getMode() : 0; // 0 all on, 1 music off, 2 all off
function audio() { if (AUD) AUD.unlock(); }
function applySound() { if (AUD) AUD.setMode(soundMode); }
function cycleSound() { soundMode = (soundMode + 1) % 3; audio(); applySound(); }
const SFX = AUD ? AUD.sfx : new Proxy({}, { get: () => () => {} });

// ---------- state ----------
let ws = null, myId = null, roomInfo = null, selColor = 'red', selDoc = 'tinsel', selSide = localStorage.getItem('js_side') || 'loyal', selMap = localStorage.getItem('js_map') || 'random';
let ropes = [];
let G = null, snap = null, terrain = null, tctx = null, grid = null, props = [];
let elves = [], particles = [], fireballs = [], floaters = [];
let curWL = WATER, wind = 0, shake = 0, flash = 0, lastBoom = { x: 0, y: 0, t: -9 };
let rocketIds = new Set();
const keys = {};
let aim = 30, power = 0, charging = false, curW = 'rifle', overview = false, lookKey = false, landing = null, dcTimer = null, hadSession = false;
let mouse = { x: 1200, y: 400 };
const cam = { x: 0, y: 0, z: 1, fx: 1200, fy: 600 };
const snow = []; for (let i = 0; i < 110; i++) snow.push({ x: Math.random(), y: Math.random(), s: 20 + Math.random() * 40, z: Math.random() < .3 ? 3 : 2 });
let clock = 0;

function resize() { if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; } }
window.addEventListener('resize', resize); resize();

// ---------- lobby ----------
function connect(cb) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  if (ws) { const old = ws; ws = null; try { old.close(); } catch (e) {} }
  clearTimeout(dcTimer);
  const w = new WebSocket(proto + '://' + location.host + '/ws'); ws = w;
  w.onopen = () => { $('conn').classList.add('hidden'); if (cb) cb(); };
  w.onmessage = e => { if (ws === w) onMsg(JSON.parse(e.data)); };
  w.onclose = () => {
    if (ws !== w) return;
    const ses = loadSes();
    if (ses && hadSession) { $('conn').classList.remove('hidden'); clearTimeout(dcTimer); dcTimer = setTimeout(() => connect(() => send({ t: 'rejoin', code: ses.code, token: ses.token })), 1500); }
    else $('err').textContent = 'Disconnected from server.';
  };
}
const loadSes = () => { try { return JSON.parse(sessionStorage.getItem('js_ses')); } catch (e) { return null; } };
function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }
function buildPickers(colorEl, docEl, onChange) {
  colorEl.innerHTML = '';
  for (const c in COLORS) {
    if (c === 'flash') continue;
    const d = document.createElement('div'); d.className = 'sw'; d.style.background = COLORS[c]; d.dataset.c = c;
    d.onclick = () => { if (d.classList.contains('used')) return; selColor = c; onChange(); refreshPickers(); };
    colorEl.appendChild(d);
  }
  docEl.innerHTML = '';
  for (const k in DOCS) {
    const d = document.createElement('div'); d.className = 'doc'; d.dataset.d = k;
    d.innerHTML = '<b>' + DOCS[k][0] + '</b>' + DOCS[k][1];
    d.onclick = () => { selDoc = k; onChange(); refreshPickers(); };
    docEl.appendChild(d);
  }
}
function refreshPickers() {
  const used = new Set(roomInfo ? roomInfo.players.filter(p => p.id !== myId).map(p => p.color) : []);
  document.querySelectorAll('.sw').forEach(d => { d.classList.toggle('sel', d.dataset.c === selColor); d.classList.toggle('used', used.has(d.dataset.c)); });
  document.querySelectorAll('.doc').forEach(d => d.classList.toggle('sel', d.dataset.d === selDoc));
  document.querySelectorAll('.mp').forEach(d => d.classList.toggle('sel', d.dataset.m === selMap));
  document.querySelectorAll('.al').forEach(d => d.classList.toggle('sel', d.dataset.s === selSide));
  const g = Art.elfPreview(selColor, 1, selDoc, selSide), p = Art.elfPreview(selColor, 0, selDoc, selSide);
  document.querySelectorAll('.pvGen').forEach(i => i.src = g); document.querySelectorAll('.pvPvt').forEach(i => i.src = p);
}
// ---------- allegiance & flags ----------
const SIDE_NAMES = { loyal: 'PRINCIPALITY', rebel: 'REPUBLIC' };
function flagEl(side, scale, cls) {
  const sd = side === 'rebel' ? 'rebel' : 'loyal';
  let el = null;
  if (typeof Art !== 'undefined' && Art && typeof Art.flagCanvas === 'function') {
    try {
      const src = Art.flagCanvas(sd, scale || 1) || null;
      // sprites caches and returns one canvas per side/scale: copy it, or appending would MOVE it
      if (src && src.tagName === 'CANVAS' && src.getContext) {
        el = document.createElement('canvas'); el.width = src.width; el.height = src.height;
        el.getContext('2d').drawImage(src, 0, 0);
      } else el = src;
    } catch (err) { el = null; }
  }
  if (!el) { el = document.createElement('span'); el.className = 'flagph ' + sd; }
  el.classList.add(cls || 'sqflag');
  return el;
}
function buildAllegiance(el, onChange) {
  if (!el) return;
  el.innerHTML = '';
  for (const s of ['loyal', 'rebel']) {
    const d = document.createElement('div'); d.className = 'al'; d.dataset.s = s;
    const f = document.createElement('div'); f.className = 'fl'; f.appendChild(flagEl(s, 2, 'fl')); d.appendChild(f);
    const n = document.createElement('span'); n.className = 'nm'; n.textContent = SIDE_NAMES[s]; d.appendChild(n);
    d.onclick = () => { selSide = s; localStorage.setItem('js_side', s); if (onChange) onChange(); refreshPickers(); };
    el.appendChild(d);
  }
}
// ---------- intel brief ----------
const briefOpen = () => { const b = $('brief'); return !!b && !b.classList.contains('hidden'); };
function showBrief() { const b = $('brief'); if (!b || briefOpen()) return; b.classList.remove('hidden'); sessionStorage.setItem('js_brief', '1'); }
function hideBrief() { const b = $('brief'); if (b) b.classList.add('hidden'); }
const rejoinBoot = !!loadSes();
if ($('btnAck')) $('btnAck').onclick = hideBrief;
if ($('btnIntel')) $('btnIntel').onclick = showBrief;
if ($('brief')) $('brief').addEventListener('mousedown', e => { if (e.target === $('brief')) hideBrief(); });
window.addEventListener('keydown', e => {
  if (!briefOpen()) return;
  if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); hideBrief(); }
}, true);

const MAPINFO = [
  ['random', 'RANDOM', 'Command picks the theatre.'],
  ['frozen_lake', 'FROZEN LAKE', 'Central ridge, ice shelves, outlying islets.'],
  ['workshop_caves', 'WORKSHOP CAVES', 'Tunnels, shafts, a contested pillar.'],
  ['candy_forest', 'CANDY FOREST', 'Stepped islands and candy-cane bridges.'],
  ['frostbite_trenches', 'FROSTBITE TRENCHES', 'Two trench lines, dugouts, a cratered no man\'s land.'],
  ['gingerbread_village', 'GINGERBREAD VILLAGE', 'Six houses to clear, balconies, a cellar level.'],
];
function buildMaps(el, onPick) {
  el.innerHTML = '';
  for (const [k, nm, ds] of MAPINFO) {
    const d = document.createElement('div'); d.className = 'mp'; d.dataset.m = k;
    const c = document.createElement('canvas'); c.width = 160; c.height = 80; d.appendChild(c);
    const cx = c.getContext('2d'); cx.imageSmoothingEnabled = false;
    if (k === 'random') { cx.fillStyle = '#16281f'; cx.fillRect(0, 0, 160, 80); cx.fillStyle = '#c9a24a'; cx.font = 'bold 58px Impact, sans-serif'; cx.textAlign = 'center'; cx.fillText('?', 80, 64); }
    else { const im = new Image(); im.onload = () => cx.drawImage(im, 0, 0, 160, 80); im.src = '/mapimg/' + k + '.png'; }
    d.insertAdjacentHTML('beforeend', '<b>' + nm + '</b><small>' + ds + '</small>');
    d.onclick = () => { if (d.classList.contains('ro')) return; selMap = k; localStorage.setItem('js_map', k); onPick(); refreshPickers(); };
    el.appendChild(d);
  }
}
buildMaps($('maps'), () => {});
buildPickers($('colors'), $('doctrines'), () => {});
buildPickers($('lobbyColors'), $('lobbyDoctrines'), () => send({ t: 'upd', color: selColor, doctrine: selDoc, side: selSide, name: $('name').value }));
buildMaps($('lobbyMaps'), () => send({ t: 'upd', map: selMap }));
buildAllegiance($('allegiance'), () => {});
buildAllegiance($('lobbyAllegiance'), () => send({ t: 'upd', color: selColor, doctrine: selDoc, side: selSide, name: $('name').value }));
$('name').value = localStorage.getItem('js_name') || '';
function entry() { localStorage.setItem('js_name', $('name').value); audio(); }
$('btnCreate').onclick = () => { entry(); sessionStorage.removeItem('js_ses'); hadSession = false; connect(() => send({ t: 'create', name: $('name').value, color: selColor, doctrine: selDoc, side: selSide, map: selMap })); };
$('btnJoin').onclick = () => {
  entry(); sessionStorage.removeItem('js_ses'); hadSession = false; const c = $('code').value.trim().toUpperCase(); if (c.length !== 4) { $('err').textContent = 'Enter a 4-letter code.'; return; }
  connect(() => send({ t: 'join', code: c, name: $('name').value, color: selColor, doctrine: selDoc, side: selSide }));
};
$('btnStart').onclick = () => send({ t: 'start' });
let overWinner = '', overSide = '';
function renderOver() {
  const host = roomInfo && roomInfo.host ? roomInfo.host : null, isHost = host !== null && host === myId;
  const t = $('overTitle'); t.textContent = '';
  if (overWinner) { if (overSide) t.appendChild(flagEl(overSide, 2)); t.appendChild(document.createTextNode(overWinner + ' wins!')); }
  else t.textContent = 'Draw — everyone is in the water!';
  $('overSub').textContent = isHost ? 'You host this room.' : 'The host decides what happens next.';
  $('btnAgain').classList.toggle('hidden', !isHost);
  $('overWait').classList.toggle('hidden', isHost);
}
function leaveRoom() {
  send({ t: 'leave' });
  sessionStorage.removeItem('js_ses'); hadSession = false; clearTimeout(dcTimer);
  roomInfo = null; G = null; snap = null; overWinner = ''; overSide = '';
  $('over').classList.add('hidden'); $('hud').classList.add('hidden');
  $('room').classList.add('hidden'); $('entry').classList.remove('hidden');
  $('lobby').classList.remove('hidden'); $('err').textContent = '';
  $('specTag').classList.add('hidden');
  refreshPickers();
}
$('btnLeaveRoom').onclick = () => { if (confirm('Leave the war room?')) leaveRoom(); };
$('btnOverLeave').onclick = () => leaveRoom();
$('btnLeaveGame').onclick = () => { if (confirm('Leave the match? Your squad forfeits.')) leaveRoom(); };
$('btnAgain').onclick = () => send({ t: 'again' });
$('name').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  if ($('code').value.trim().length === 4) $('btnJoin').click(); else $('btnCreate').click();
});
$('code').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('btnJoin').click(); } });
$('name').addEventListener('change', () => { if (roomInfo) send({ t: 'upd', name: $('name').value }); });
refreshPickers();
Art.buildBackdrop(1234);
const TAGS = ['NORTH POLE ARMED FORCES · 2–4 PLAYERS · 3 ELVES EACH', 'OPERATION SILENT NIGHT (NOT SILENT)', 'NO PEACE ON EARTH UNTIL FURTHER NOTICE', 'THE NAUGHTY LIST HAS BEEN ESCALATED', 'GOOD WILL TO MEN IS TEMPORARILY SUSPENDED', 'ALL I WANT FOR CHRISTMAS IS YOUR TERRITORY'];
$('tagline').textContent = TAGS[Math.floor(Math.random() * TAGS.length)];
function dismissCover() { const c = $('cover'); if (!c || c.classList.contains('gone')) return; c.classList.add('gone'); $('lobby').classList.remove('hidden'); sessionStorage.setItem('js_cover', '1'); audio(); if (AUD) AUD.startMenuSong(); setTimeout(() => c.remove(), 600); if (!rejoinBoot && !sessionStorage.getItem('js_brief')) setTimeout(showBrief, 380); }
$('btnEnter').onclick = dismissCover;
$('cover').addEventListener('click', dismissCover);
window.addEventListener('keydown', e => { if ($('cover') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); dismissCover(); } }, true);
if (sessionStorage.getItem('js_cover') || sessionStorage.getItem('js_ses')) { $('cover').classList.add('gone'); $('lobby').classList.remove('hidden'); setTimeout(() => { const c = $('cover'); if (c) c.remove(); }, 0); if (!rejoinBoot && !sessionStorage.getItem('js_brief')) showBrief(); }
$('muteBtn').onclick = cycleSound;
{ const ses = loadSes(); if (ses) { hadSession = true; connect(() => send({ t: 'rejoin', code: ses.code, token: ses.token })); } }

function onMsg(m) {
  if (m.t === 'joined') { myId = m.id; hadSession = true; sessionStorage.setItem('js_ses', JSON.stringify({ code: m.code, token: m.token })); }
  else if (m.t === 'err') { $('err').textContent = m.msg; if (m.fatal) { sessionStorage.removeItem('js_ses'); hadSession = false; $('conn').classList.add('hidden'); } }
  else if (m.t === 'room') {
    roomInfo = m; $('err').textContent = '';
    $('entry').classList.add('hidden'); $('room').classList.remove('hidden');
    $('roomCode').textContent = m.code;
    const me = m.players.find(p => p.id === myId); if (me) { selColor = me.color; selDoc = me.doctrine; if (me.side) selSide = me.side; }
    selMap = m.map || 'random';
    const isHost = m.host === myId; document.querySelectorAll('#lobbyMaps .mp').forEach(d => d.classList.toggle('ro', !isHost));
    $('mapNote').textContent = isHost ? 'You choose the theatre.' : 'The host chooses the theatre.';
    $('plist').innerHTML = m.players.map(p => '<div class="pl"><i style="background:' + COLORS[p.color] + '"></i><div><b>' + esc(p.name) + (p.id === m.host ? ' ★' : '') + '</b><span>' + Art.TEAM_NAMES[p.color] + ' · ' + DOCS[p.doctrine][0] + '</span></div></div>').join('');
    const rows = $('plist').children;
    m.players.forEach((p, i) => { if (rows[i]) rows[i].insertAdjacentElement('afterbegin', flagEl(p.side, 2)); });
    const host = m.host === myId;
    $('btnStart').classList.toggle('hidden', !host); $('btnStart').disabled = m.players.length < 2;
    $('waitMsg').textContent = host ? (m.players.length < 2 ? 'Share the code. Need 2+ players.' : 'Ready when you are, General.') : 'Waiting for host to start…';
    refreshPickers();
    if (!$('over').classList.contains('hidden')) renderOver();
  } else if (m.t === 'start') startGame(m);
  else if (m.t === 's') onSnap(m);
  else if (m.t === 'over') {
    overWinner = m.winner || '';
    overSide = '';
    if (G && G.squads) { const q = G.squads.find(q => q.name === overWinner); if (q && q.side) overSide = q.side; }
    $('over').classList.remove('hidden');
    renderOver();
  } else if (m.t === 'back') {
    overWinner = ''; overSide = '';
    if (AUD) AUD.lobbyBack();
    $('over').classList.add('hidden'); $('hud').classList.add('hidden'); $('lobby').classList.remove('hidden'); G = null; snap = null;
  }
}
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---------- game start / terrain ----------
function gcarve(cx, cy, r) {
  const r2 = r * r, y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy, dx = Math.floor(Math.sqrt(Math.max(0, r2 - dy * dy)));
    const x0 = Math.max(0, Math.round(cx) - dx), x1 = Math.min(W - 1, Math.round(cx) + dx);
    for (let x = x0; x <= x1; x++) grid[y * W + x] = 0;
  }
}
const gsolid = (x, y) => { x = Math.floor(x); y = Math.floor(y); return x >= 0 && x < W && y >= 0 && y < H && grid[y * W + x] === 1; };
// the satellite shaft on the terrain canvas: the union of the server's carve() discs down column x,
// so the visible snow matches the grid the client just carved (no floating terrain over a hole)
function carveShaftCanvas(cx, y1) {
  if (!tctx) return;
  const x0 = Math.round(cx), rows = Math.min(H - 1, y1 + SAT_HW);
  for (let y = 0; y <= rows; y++) {
    let hw = -1;
    for (let c = 0; c <= y1; c += 4) { const dy = y - c; if (dy < -SAT_HW || dy > SAT_HW) continue; const d = Math.floor(Math.sqrt(SAT_HW * SAT_HW - dy * dy)); if (d > hw) hw = d; }
    if (hw >= 0) tctx.clearRect(x0 - hw, y, hw * 2 + 1, 1);
  }
}
function startGame(m) {
  G = m; snap = null; elves = []; particles = []; fireballs = []; floaters = [];
  beams = []; neuFx = []; mineSeen = {}; sat1 = null; satFx = { t0: -9, x1: 0, x2: 0 };
  if (m.W && m.H) { W = m.W; H = m.H; WATER = m.WATER; ART.setWorld(W, H, WATER); }
  grid = new Uint8Array(W * H);
  for (let x = 0; x < W; x++) { const c = m.spans[x]; for (let i = 0; i < c.length; i += 2) for (let y = c[i]; y < c[i + 1]; y++) grid[y * W + x] = 1; }
  terrain = Art.buildTerrain(m.spans, m.seed, m.bridges); tctx = terrain.getContext('2d', { willReadFrequently: true });
  Art.buildBackdrop(m.seed, m.map);
  props = Art.makeProps(m.spans, m.seed);
  $('lobby').classList.add('hidden'); $('over').classList.add('hidden'); $('hud').classList.remove('hidden');
  buildHud();
  aim = 30; power = 0; curW = 'rifle'; overview = false; curWL = m.water || WATER; $('sdWarn').classList.add('hidden'); if (AUD) AUD.matchStart();
  $('specTag').classList.add('hidden'); $('targetHint').style.visibility = 'hidden'; $('power').style.visibility = 'hidden';
  $('help').classList.add('hidden'); $('helpHint').classList.remove('on');
  cam.z = Math.max(innerWidth / W, innerHeight / H); cam.fx = W / 2; cam.fy = H / 2;
}
const mySq = () => G ? G.squads.findIndex(q => q.pid === myId) : -1;
const elfSq = id => Math.floor(id / 3);
function isMyTurn() { return snap && snap.ph === 'turn' && snap.act >= 0 && elfSq(snap.act) === mySq(); }
function myActive() { return snap && snap.act >= 0 && elfSq(snap.act) === mySq() && (snap.ph === 'turn' || snap.ph === 'retreat'); }
function spectating() { const my = mySq(); if (my < 0 || !snap) return false; return !snap.el.slice(my * 3, my * 3 + 3).some(e => e.al); }
function setWeapon(w) {
  if (snap && snap.lock) return;
  if (w === 'bazooka' && (!G || G.squads[mySq()].doctrine !== 'heavy')) return;
  if (ammoOf(w) === 0) return;
  if ((w === 'airstrike' || w === 'satellite') && !snap.sq[mySq()].off) return;   // needs the live General
  if (curW !== w) sat1 = null;
  curW = w;
}
function ammoOf(w) { const q = snap && snap.sq[mySq()]; if (!q) return 0; return q.ammo[w] === undefined ? Infinity : q.ammo[w]; }

// the bar for the squad's doctrine: intel swaps the sleigh strike for the satellite (same slot, key 6)
// and adds the neuralizer (N); heavy gets the bazooka (B); the doctrine tool is always last (T)
function weaponBar(my0) {
  const doc = my0 >= 0 && G ? G.squads[my0].doctrine : null, out = [];
  for (const w of WEAPONS) {
    if (w[0] === 'airstrike' && doc === 'intel') { out.push(['satellite', 'Orbital Satellite']); continue; }
    out.push(w);
  }
  if (doc === 'heavy') out.push(BAZ);
  if (doc === 'intel') out.push(['neuralizer', 'Neuralizer']);
  const tl = doc && TOOLS[doc];
  if (tl) out.push(tl);
  return out.map((w, i) => [w[0], w[1], i < 10 ? String((i + 1) % 10) : (tl && w[0] === tl[0] ? 'T' : w[0] === 'neuralizer' ? 'N' : 'B')]);
}
function buildHud() {
  $('squads').innerHTML = G.squads.map((q, i) => '<div class="sq" id="sq' + i + '" style="border-color:' + COLORS[q.color] + '"><b>' + esc(q.name) + '</b> <span class="rg">' + Art.TEAM_NAMES[q.color].toUpperCase() + '</span><small>' + DOCS[q.doctrine][0] + '</small><div class="bar"><i></i></div></div>').join('');
  G.squads.forEach((q, i) => { const el = $('sq' + i), b = el && el.querySelector('b'); if (b) b.insertAdjacentElement('afterbegin', flagEl(q.side, 2)); });
  const my0 = mySq(), list = weaponBar(my0);
  $('weapons').innerHTML = list.map(w => {
    return '<div class="wp" data-w="' + w[0] + '" data-k="' + w[2] + '"><em>' + w[2] + '</em><img src="' + Art.weaponIcon(w[0]) + '"><span class="nm">' + w[1].split(' ').slice(-1)[0] + '</span><span class="n"></span></div>';
  }).join('');
  document.querySelectorAll('.wp').forEach(d => d.onclick = () => { if (isMyTurn()) setWeapon(d.dataset.w); });
  // squad roster: shows my elves, and lets me choose who acts before I move/aim/fire
  const pk = $('pick'); pk.innerHTML = '';
  if (my0 >= 0) {
    const col = COLORS[G.squads[my0].color]; pk.innerHTML = '<div class="ph"></div>' + G.squads[my0].elves.map((e, i) => '<div class="pk" data-i="' + i + '" style="border-color:' + col + '"><em></em><span>' + esc(e.name) + '</span><div class="b"><i></i></div></div>').join('');
    pk.querySelectorAll('.pk').forEach(d => d.onclick = () => { if (canPick()) send({ t: 'pick', idx: +d.dataset.i }); });
  }
}
function canPick() { return !!(snap && snap.pk && isMyTurn()); }
function pickDelta(dir) {
  const my = mySq(); if (my < 0 || !canPick()) return; const cur = snap.act - my * 3;
  for (let k = 1; k <= 3; k++) { const i = (cur + dir * k + 6) % 3; if (snap.el[my * 3 + i].al) { send({ t: 'pick', idx: i }); return; } }
}

// ---------- snapshots & events ----------
function onSnap(s) {
  if (!G) return;
  const prevAct = snap ? snap.act : -2;
  snap = s; wind = s.wind;
  for (const e of s.el) {
    let r = elves[e.id];
    if (!r) r = elves[e.id] = { x: e.x, y: e.y, wob: Math.random() * 6, hurt: 0, mv: 0, punch: 0, kick: 0 };
    if (Math.hypot(e.x - r.x, e.y - r.y) > 120) { r.x = e.x; r.y = e.y; }
    if (r.t && Math.abs(e.x - r.t.x) > 0.3) r.mv = 0.15;
    if (r.hp !== undefined && e.hp < r.hp) r.hurt = 0.5;
    if (e.s !== r.lastS) { r.lastS = e.s; r.sayT = clock; }
    r.hp = e.hp; r.t = e;
  }
  for (const v of s.ev) handleEv(v);
  if (s.mn) for (const m of s.mn) { const p = mineSeen[m[0]]; if (p === 0 && m[4]) SFX.mineArm(); mineSeen[m[0]] = m[4]; }
  if (s.act !== prevAct) { sat1 = null; }
  if (s.act !== prevAct && isMyTurn()) { aim = s.el[s.act].a; power = 0; charging = false; curW = 'rifle'; overview = false; }
  if (snap.lock) curW = snap.lock;
  updateHud();
}
function pix(x, y, vx, vy, life, c, s, g) { particles.push({ x, y, vx, vy, life, max: life, c, s: s || 2, g: g === undefined ? 400 : g }); }
function pow(x, y, txt, c) { floaters.push({ x, y, t: 1.0, txt, c: c || '#ffd23f', big: 1, dy: -20 }); }
const DIRT = ['#5e3d26', '#7a5236', '#4a2f1e', '#f4f9ff', '#b0ccee', '#8a6040'];
const CONF = ['#ffd23f', '#d62839', '#2a9d4b', '#66ddee', '#ff99cc', '#ffffff'];
function boomFx(x, y, r) {
  shake = Math.max(shake, r / 3); lastBoom = { x, y, t: clock };
  fireballs.push({ x, y, r: r * 1.35, t: 0, max: 0.55 });
  for (let i = 0; i < r * 1.4; i++) { const a = Math.random() * 6.28, sp = 80 + Math.random() * 320; pix(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 120, 0.8 + Math.random() * 0.9, DIRT[i % DIRT.length], 3 + (i % 3)); }
  for (let i = 0; i < r * 0.9; i++) { const a = Math.random() * 6.28, sp = 60 + Math.random() * 260; pix(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 200, 1.2 + Math.random(), CONF[i % CONF.length], 3, 260); }
  for (let i = 0; i < r * 0.5; i++) { const a = Math.random() * 6.28; pix(x, y, Math.cos(a) * 40, -30 - Math.random() * 50, 1.2 + Math.random() * .8, '#fff', 4, -20); }
}
function snowFx(x, y, n, c) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, sp = 30 + Math.random() * 120; pix(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 60, .4 + Math.random() * .5, c || '#fff', 2 + (i % 2) * 2); } }
// BAZOOKA ka-boom: white-orange flash, 0.6 s of shake, snow chunks + smoke + comic text
const SNOWC = ['#ffffff', '#dfeaf8', '#b0ccee', '#8fd8ff'];
function bigBoom(x, y, r) {
  flash = 1; shake = Math.max(shake, r / 3.4);
  for (let i = 0; i < 70; i++) {   // snow chunks thrown up, heavy, tumbling
    const a = -Math.PI / 2 + (Math.random() - .5) * 2.6, sp = 120 + Math.random() * 460;
    pix(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 1.1 + Math.random() * 1.1, SNOWC[i % 4], 3 + (i % 4), 700);
  }
  for (let i = 0; i < 26; i++) {   // smoke: slow, rising, no gravity
    const a = Math.random() * 6.28, sp = 20 + Math.random() * 90;
    pix(x + (Math.random() - .5) * r, y + (Math.random() - .5) * r * .5, Math.cos(a) * sp, Math.sin(a) * sp - 40, 1.4 + Math.random() * .8, i % 3 ? 'rgba(70,62,66,.75)' : 'rgba(140,130,132,.6)', 5 + (i % 3) * 2, -30);
  }
  pow(x, y - r * .55, 'KA-BOOM!', '#ff7a2a');
  floaters.push({ x, y: y - r * .55, t: 1.6, txt: 'KA-BOOM!!', c: '#fff', big: 1, dy: -26 });
}
function checkProps() {
  for (const p of props) {
    if (!p.alive) continue;
    if (!gsolid(p.x, p.y + 3) && !gsolid(p.x - 4, p.y + 3) && !gsolid(p.x + 4, p.y + 3)) {
      p.alive = false; const c = Art.propCanvas(p.type, p.v);
      for (let i = 0; i < 16; i++) pix(p.x + (Math.random() - .5) * c.width * .6, p.y - Math.random() * c.height * .8, (Math.random() - .5) * 200, -100 - Math.random() * 150, 1 + Math.random(), ['#1f5234', '#d62839', '#fff', '#ffd23f', '#2d6a40'][i % 5], 3);
    }
  }
}
function handleEv(v) {
  switch (v.k) {
    case 'shot': {
      SFX.shot(v.w);
      const r = elves[v.id]; if (r) r.kick = 5;
      const m = Art.muzzle(v.w) + 4, mx = v.x + Math.cos(v.a) * m, my = v.y + Math.sin(v.a) * m;
      if (v.w === 'rifle' || v.w === 'pistol' || v.w === 'shotgun' || v.w === 'mortar' || v.w === 'bazooka') {
        fireballs.push({ x: mx, y: my, r: v.w === 'pistol' ? 9 : v.w === 'bazooka' ? 26 : 14, t: 0, max: v.w === 'bazooka' ? 0.16 : 0.1, mz: 1 });
        const nb = v.w === 'bazooka' ? 16 : 6;
        for (let i = 0; i < nb; i++) pix(mx, my, Math.cos(v.a) * (60 + Math.random() * 80) + (Math.random() - .5) * 80, Math.sin(v.a) * (60 + Math.random() * 80) + (Math.random() - .5) * 80 - 20, .4 + Math.random() * .3, i % 2 ? '#aaa' : '#ffd23f', 3, 0);
        if (v.w !== 'mortar') pix(v.x, v.y, -v.f * 40 - 20 * Math.random(), -90, .6, '#d9a441', 2);
      }
      break;
    }
    case 'boom': Art.carve(tctx, v.x, v.y, v.r); gcarve(v.x, v.y, v.r); boomFx(v.x, v.y, v.r); SFX.boom(v.r); if (v.r >= 90) bigBoom(v.x, v.y, v.r); pow(v.x, v.y - v.r, v.r >= 45 ? 'KA-BOOM!' : 'BOOM!', v.r >= 45 ? '#ff7a2a' : '#ffd23f'); checkProps(); break;
    case 'crater': if (v.fx === 'mint' || v.fx === 'nut') for (let i = 0; i < 6; i++) pix(v.x, v.y, (Math.random() - .5) * 160, -60 - Math.random() * 100, .5, v.fx === 'mint' ? (i % 2 ? '#fff' : '#e03040') : '#a8763a', 2); Art.carve(tctx, v.x, v.y, v.r); gcarve(v.x, v.y, v.r); snowFx(v.x, v.y, 8); for (let i = 0; i < 5; i++) pix(v.x, v.y, (Math.random() - .5) * 160, -80 - Math.random() * 100, .7, DIRT[i % 6], 3); SFX.crater(); checkProps(); break;
    case 'hit': if (v.fx === 'mint') { for (let i = 0; i < 12; i++) pix(v.x, v.y, (Math.random() - .5) * 260, -60 - Math.random() * 160, .6, i % 2 ? '#fff' : '#e03040', 3); pow(v.x, v.y - 10, 'CRUNCH!', '#fff'); } else if (v.fx === 'nut') { for (let i = 0; i < 8; i++) pix(v.x, v.y, (Math.random() - .5) * 200, -40 - Math.random() * 120, .6, i % 2 ? '#8a5a2a' : '#d9b070', 3); pow(v.x, v.y - 10, 'CRACK!', '#d9b070'); } else { snowFx(v.x, v.y, 10, '#d62839'); pow(v.x, v.y - 10, 'PLINK!', '#fff'); } SFX.hit(); break;
    case 'bounce': SFX.ping(); for (let i = 0; i < 4; i++) pix(v.x, v.y, (Math.random() - .5) * 120, -50 - Math.random() * 60, .5, i % 2 ? '#ff6a78' : '#ffd23f', 2); break;
    case 'pop': for (let i = 0; i < 10; i++) pix(v.x, v.y, (Math.random() - .5) * 200, (Math.random() - .5) * 200, .5, i % 2 ? '#e8f0ff' : '#ffd23f', 2); if (v.hit) pow(v.x, v.y - 8, 'BZZT!', '#ffd23f'); SFX.hit(); break;
    case 'bells2': SFX.bells(); for (let i = 0; i < 14; i++) pix(v.x, v.y, (Math.random() - .5) * 160, -40 - Math.random() * 80, .8, '#e8f0ff', 2, 100); break;
    case 'crate': { const b = $('banner'); b.textContent = 'SUPPLY DROP INCOMING!'; b.style.borderColor = '#ffd23f'; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); SFX.bells(); break; }
    case 'pick': floaters.push({ x: v.x, y: v.y, t: 1.6, txt: v.txt, c: '#ffd23f', dy: -34 }); SFX.heal(); for (let i = 0; i < 12; i++) pix(v.x, v.y + 14, (Math.random() - .5) * 120, -80 - Math.random() * 80, .9, CONF[i % 6], 3); break;
    case 'dmg': floaters.push({ x: v.x, y: v.y - 8, t: 1.2, txt: '-' + v.n, c: '#ff5a5a', dy: -34 }); SFX.dmg(); SFX.hurt(v.n, v.id); break;
    case 'heal': floaters.push({ x: v.x, y: v.y - 8, t: 1.3, txt: '+40', c: '#66ff66', dy: -30 }); pow(v.x, v.y - 24, 'GLUG GLUG', '#f0a030'); SFX.heal(); for (let i = 0; i < 12; i++) pix(v.x + (Math.random() - .5) * 20, v.y + 20, (Math.random() - .5) * 40, -80 - Math.random() * 60, 1, i % 2 ? '#66ff66' : '#ffd23f', 3, -20); break;
    case 'jump': SFX.jump(); snowFx(v.x, v.y, 5); break;
    case 'splash':
      for (let i = 0; i < 26; i++) pix(v.x + (Math.random() - .5) * 16, v.y, (Math.random() - .5) * 140, -140 - Math.random() * 220, .9, i % 3 ? '#8fd8ff' : '#fff', 3, 700);
      shake = Math.max(shake, 3); SFX.splash(); pow(v.x, v.y - 30, 'SPLOOSH!', '#8fd8ff'); break;
    case 'die':
      for (let i = 0; i < 14; i++) pix(v.x, v.y - 20, (Math.random() - .5) * 140, -80 - Math.random() * 100, .9, CONF[i % 6], 3);
      if (!v.water) boomFx(v.x, v.y - 20, 22);
      floaters.push({ x: v.x, y: v.y - 40, t: 2.2, txt: 'RIP', c: '#fff', dy: -48, ghost: 1 }); SFX.die(v.water, v.id); break;
    case 'bells': SFX.bells(); break;
    case 'sd': { const b = $('banner'); b.textContent = 'SUDDEN DEATH — THE WATER IS RISING!'; b.style.borderColor = '#ff5a4a'; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); $('sdWarn').classList.remove('hidden'); SFX.bells(); break; }
    case 'rise': shake = Math.max(shake, 2); break;
    case 'afk': { const q = G.squads[v.sq], b = $('banner'); b.textContent = v.out ? q.name.toUpperCase() + ' DESERTED — SQUAD OUT' : q.name.toUpperCase() + ' ASLEEP AT THE POST'; b.style.borderColor = '#ff5a4a'; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); break; }
    case 'last': floaters.push({ x: v.x, y: v.y - 60, t: 2.0, txt: v.text, dy: -10, bub: 1 }); break;
    case 'punch': { SFX.punch(); const r = elves[v.id]; if (r) r.punch = 0.3; snowFx(v.x + v.f * 22, v.y - 22, 12, '#ffd23f'); pow(v.x + v.f * 30, v.y - 50, 'BONK!', '#2a9d4b'); break; }
    case 'tp': SFX.tp(); snowFx(v.x, v.y, 20, '#ccffee'); snowFx(v.x2, v.y2, 20, '#ccffee'); break;
    case 'fill': {
      for (let y = v.y; y < v.y + v.h; y++) for (let x = v.x; x < v.x + v.w; x++) if (x >= 0 && x < W && y >= 0 && y < H) grid[y * W + x] = 1;
      tctx.fillStyle = '#dfeaf8'; tctx.fillRect(v.x, v.y, v.w, v.h);
      tctx.fillStyle = '#b0ccee'; for (let y = v.y + 12; y < v.y + v.h; y += 12) tctx.fillRect(v.x, y, v.w, 2);
      tctx.fillStyle = '#7f9fc8'; tctx.fillRect(v.x, v.y, 2, v.h); tctx.fillRect(v.x + v.w - 2, v.y, 2, v.h);
      tctx.fillStyle = '#ffffff'; tctx.fillRect(v.x, v.y, v.w, 3);
      snowFx(v.x + v.w / 2, v.y + v.h, 18, '#fff'); pow(v.x + v.w / 2, v.y - 6, 'FWUMP!', '#dfeaf8'); SFX.crater(); break;
    }
    case 'grap': ropes.push({ x1: v.x1, y1: v.y1, x2: v.x2, y2: v.y2, t: 0.35, hit: v.hit }); SFX.ping(); if (v.hit) snowFx(v.x2, v.y2, 8, '#ffd23f'); else pow(v.x2, v.y2, 'MISSED!', '#ff9a9a'); break;
    case 'dash': SFX.jump(); snowFx(v.x, v.y - 10, 14, '#fff'); pow(v.x, v.y - 44, 'CHARGE!', '#2a9d4b'); break;
    case 'snowpop': snowFx(v.x, v.y, 10); break;
    // ---- Polar Intelligence ----
    case 'sat': satFx = { t0: clock, x1: v.x1, x2: v.x2 }; SFX.satellite(); break;
    case 'beam':
      SFX.laser(v.col); shake = Math.max(shake, 4);
      beams.push({ col: v.col, x: v.x, y1: v.y1, t: 0, max: 0.45 });
      if (v.y1 > 0) {   // the shaft is carved on the server: mirror it exactly here (same capsule, SAT.HW)
        for (let y = 0; y <= v.y1; y += 4) gcarve(v.x, y, SAT_HW);
        carveShaftCanvas(v.x, v.y1);
      }
      break;
    case 'mine': SFX.mineSet(); pow(v.x, v.y - 22, '-1 MINE', '#ffd23f'); break;
    case 'neural':
      SFX.neural();
      neuFx.push({ x1: v.x1, y1: v.y1, x2: v.x2, y2: v.y2, t: 0, max: 0.45 });
      neuFx.push({ swirl: 1, x: v.x1, y: v.y1, t: 0, max: 0.9 });
      if (v.hit) { neuFx.push({ swirl: 1, x: v.tx, y: v.ty, t: 0, max: 0.9 }); pow(v.tx, v.ty - 46, 'WHO ARE YOU?', '#8ff0ff'); }
      if (v.fizz) pow(v.x2, v.y2 - 30, 'NOWHERE TO GO', '#ff9a9a');
      break;
    case 'turn': SFX.turn(); showBanner(v); break;
    case 'drop': SFX.drop(); break;
  }
}
function showBanner(v) {
  if (!G) return; const q = G.squads[v.sq], mine = v.sq === mySq();
  const b = $('banner'), nm = q.elves[v.id % 3].name.toUpperCase();
  b.textContent = mine ? 'YOUR TURN — ' + nm : q.name.toUpperCase() + ' — ' + nm;
  b.style.borderColor = COLORS[q.color]; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
}

function updateHud() {
  if (!snap || !G) return;
  const act = snap.el[snap.act], aq = act ? G.squads[elfSq(act.id)] : null;
  $('turnInfo').textContent = snap.ph === 'over' ? 'GAME OVER' : aq ? aq.name + ' · ' + aq.elves[act.id % 3].name : '…';
  $('turnInfo').style.borderBottomColor = aq ? COLORS[aq.color] : '#fff';
  const tm = $('timer'); tm.textContent = snap.ph === 'turn' || snap.ph === 'retreat' ? Math.ceil(snap.tl) : '–';
  tm.classList.toggle('retreat', snap.ph === 'retreat');
  const wp = Math.abs(wind) / 10 * 50, f = $('windFill');
  f.style.left = wind >= 0 ? '50%' : (50 - wp) + '%'; f.style.width = wp + '%'; $('windTxt').textContent = (wind > 0 ? '→ ' : wind < 0 ? '← ' : '') + Math.abs(wind);
  G.squads.forEach((q, i) => {
    const els = snap.el.slice(i * 3, i * 3 + 3), hp = els.reduce((a, e) => a + (e.al ? e.hp : 0), 0), mh = els.reduce((a, e) => a + e.mh, 0);
    const d = $('sq' + i); d.classList.toggle('dead', !els.some(e => e.al));
    const pct = mh ? hp / mh : 0, bi = d.querySelector('i');
    bi.style.width = (100 * pct) + '%'; bi.style.background = pct > .5 ? '#5fd35f' : pct > .25 ? '#ffd23f' : '#ff4a4a';
  });
  const my = mySq(); if (my < 0) return;
  const wb = $('walkBox'); wb.style.visibility = (snap.ph === 'turn' && isMyTurn()) ? 'visible' : 'hidden'; $('walkFill').style.width = ((snap.wk === undefined ? 1 : snap.wk) * 100) + '%';
  const mine = snap.el.slice(my * 3, my * 3 + 3), cp = canPick();
  const ph = document.querySelector('#pick .ph'); if (ph) ph.textContent = !mine.some(e => e.al) ? 'ELIMINATED - SPECTATING' : cp ? 'CHOOSE ELF (Q/E)' : 'SQUAD';
  document.querySelectorAll('#pick .pk').forEach((d, i) => { const e = mine[i]; if (!e) return; d.classList.toggle('dead', !e.al); d.classList.toggle('act', snap.act === e.id); d.classList.toggle('can', cp && !!e.al && snap.act !== e.id); d.querySelector('em').textContent = e.al ? e.hp : ''; d.querySelector('i').style.width = e.al ? (100 * e.hp / e.mh) + '%' : '0'; });
  document.querySelectorAll('.wp').forEach(d => {
    const w = d.dataset.w, a = ammoOf(w), noOff = (w === 'airstrike' || w === 'satellite') && !snap.sq[my].off;
    d.classList.toggle('sel', w === curW);
    d.classList.toggle('off', a === 0 || noOff || !isMyTurn());
    d.classList.toggle('gone', (w === 'airstrike' || w === 'satellite') && a === 0);   // not owned: no slot
    d.querySelector('.n').textContent = a === Infinity ? '' : (noOff ? 'NO OFFICER' : 'x' + a);
  });
  $('specTag').classList.toggle('hidden', !spectating());
  const hw = snap.lock || curW;
  $('targetHint').style.visibility = isMyTurn() && CLICKFIRE[hw] ? 'visible' : 'hidden';
  $('targetHint').textContent = hw === 'satellite' ? (sat1 == null ? 'CLICK RED TARGET' : 'CLICK RED TARGET, THEN GREEN (ENTER = AUTO)') : 'CLICK THE MAP TO TARGET';
}

// ---------- input ----------
let lastIn = '', lastSend = 0;
function sendInput() {
  if (!myActive()) return;
  const m = { t: 'in', l: keys['a'] || keys['arrowleft'] ? 1 : 0, r: keys['d'] || keys['arrowright'] ? 1 : 0, a: Math.round(aim), p: +power.toFixed(2), w: curW };
  const s = JSON.stringify(m), now = performance.now();
  if (s !== lastIn || now - lastSend > 400) { send(m); lastIn = s; lastSend = now; }
}
function fire(x, y) { if (!isMyTurn()) return; send({ t: 'fire', w: snap.lock || curW, p: power, a: Math.round(aim), x, y }); power = 0; charging = false; }
// satellite: same clamp the server applies, red target first, then green (default x2 when auto-fired)
const satClamp = x => Math.max(30, Math.min(W - 30, Math.round(x)));
function satSend(x2) {
  if (sat1 == null || clock - satBusy < 2) return;
  const m = { t: 'fire', w: 'satellite', x: sat1 };
  if (x2 != null) m.x2 = satClamp(x2);
  send(m); satBusy = clock; sat1 = null; power = 0; charging = false;
}
function satClick(x) {
  if (clock - satBusy < 2) return;
  const v = satClamp(x);
  if (sat1 == null) sat1 = v; else satSend(v);
}
window.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (briefOpen()) return;
  const k = e.key.toLowerCase(); keys[k] = true;
  if (k === 'm' && !e.repeat) cycleSound();   // mute toggle works in the lobby too, not only mid-match
  audio();
  if (!G || !snap) return;
  if (k === 'h' && !e.repeat) { const h = $('help'); h.classList.toggle('hidden'); $('helpHint').classList.toggle('on', !h.classList.contains('hidden')); }
  if (k === ' ' || k === 'tab' || k.startsWith('arrow')) e.preventDefault();
  if (k === 'tab' || k === 'z') { if (!e.repeat) overview = !overview; }
  if (k === 'c') lookKey = true;
  if (/^f[1-4]$/.test(k)) { e.preventDefault(); if (!e.repeat) send({ t: 'taunt', n: +k[1] - 1 }); }
  // satellite confirm: Enter/Space with only the red target placed fires, the server picks the second beam
  if (!e.repeat && (k === 'enter' || k === ' ') && sat1 != null && isMyTurn() && (snap.lock || curW) === 'satellite') { e.preventDefault(); satSend(); return; }
  if (k === 'escape' && sat1 != null) { sat1 = null; return; }
  if ((k === 'w' || k === 'enter') && !e.repeat && myActive()) { const d = (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0); send({ t: 'jump', d }); }
  if (k === 'backspace') { e.preventDefault(); if (!e.repeat && myActive()) send({ t: 'jump', b: 1 }); }
  if (k === 't' && !e.repeat && isMyTurn()) { const tl = TOOLS[G.squads[mySq()].doctrine]; if (tl) setWeapon(tl[0]); }
  if (k === 'b' && !e.repeat && isMyTurn()) setWeapon('bazooka');   // Heavy only; ignored otherwise
  if (k === 'n' && !e.repeat && isMyTurn()) setWeapon('neuralizer');   // Intel only; ammoOf gates it
  if ((k === 'q' || k === 'e') && !e.repeat) pickDelta(k === 'q' ? -1 : 1);
  if (/^[0-9]$/.test(k) && isMyTurn()) { const d = document.querySelector('#weapons .wp[data-k="' + k + '"]'); if (d) setWeapon(d.dataset.w); }
  if ((k === '=' || k === '+') && !e.repeat) setZoom(1); if (k === '-' && !e.repeat) setZoom(-1);
  if (k === ' ' && !e.repeat && isMyTurn()) {
    const w = snap.lock || curW; if (CLICKFIRE[w]) return;
    if (CHARGED[w]) { charging = true; power = 0; } else fire();
  }
});
window.addEventListener('keyup', e => { const k = e.key.toLowerCase(); keys[k] = false; if (k === 'c') lookKey = false; if (k === ' ' && charging) { charging = false; fire(); } });
function toWorld(e) { const r = cv.getBoundingClientRect(), sx = (e.clientX - r.left) * cv.width / r.width, sy = (e.clientY - r.top) * cv.height / r.height; return { x: cam.x + sx / cam.z, y: cam.y + sy / cam.z }; }
cv.addEventListener('mousemove', e => { mouse = toWorld(e); });
cv.addEventListener('mousedown', e => {
  audio(); if (!G || !isMyTurn()) return; mouse = toWorld(e);
  const w = snap.lock || curW;
  if (w === 'satellite') { satClick(mouse.x); return; }
  if (CLICKFIRE[w]) fire(mouse.x, mouse.y);
});
cv.addEventListener('wheel', e => { if (G) { e.preventDefault(); setZoom(e.deltaY < 0 ? 1 : -1); } }, { passive: false });

// ---------- prediction ----------
function predictShot(el, pw) {
  const ar = Math.max(-85, Math.min(85, aim)) * Math.PI / 180, ang = el.t.f > 0 ? -ar : Math.PI + ar;
  const hc = G.squads[mySq()].doctrine === 'command' && snap.sq[mySq()].off, v = (150 + pw * 900) * (hc ? 1.1 : 1);
  let px = el.x, py = el.y - 18, vx = Math.cos(ang) * v, vy = Math.sin(ang) * v; const pts = [];
  for (let st = 0; st < 900; st++) {
    vx += wind * 15 * DT; vy += 600 * DT; px += vx * DT; py += vy * DT;
    if (st % 6 === 5) pts.push([px, py]);
    if (px < -60 || px > W + 60 || py > curWL + 10 || (py > 0 && gsolid(px, py))) return { pts, end: [px, py] };
  }
  return { pts, end: [px, py] };
}
// ---------- zoom preference: 0 close, 1 normal, 2 wide ----------
let zoomPref = +(localStorage.getItem('js_zoom') || 1);
const ZMUL = [1.15, 0.9, 0.56];   // wide zoom reaches ~92% of the wider world
function setZoom(d) { zoomPref = Math.max(0, Math.min(2, zoomPref - d)); localStorage.setItem('js_zoom', zoomPref); const b = $('banner'); b.textContent = 'ZOOM: ' + ['CLOSE', 'NORMAL', 'WIDE'][zoomPref]; b.style.borderColor = '#fff'; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); }
// ---------- camera ----------
function updateCam(dt) {
  const vw = cv.width, vh = cv.height, zCover = Math.max(vw / W, vh / H), zMin = Math.min(vw / W, vh / H), zNear = Math.max(zCover, zCover * 1.75 * ZMUL[zoomPref]);
  let tz = zNear, tx = cam.fx, ty = cam.fy, rate = 4;
  if (snap) {
    const act = snap.act >= 0 ? elves[snap.act] : null;
    const air = snap.sl || snap.pr.some(p => p[0] === 'gift');
    const proj = snap.pr.find(p => p[0] === 'mortar' || p[0] === 'snow' || p[0] === 'rocket') || snap.pr[0];
    landing = null;
    if (overview || air || snap.sat || (isMyTurn() && (curW === 'airstrike' || curW === 'drones' || curW === 'satellite'))) { tz = zMin; tx = W / 2; ty = H / 2; }
    else if (lookKey && (isMyTurn() || spectating())) { tx = mouse.x; ty = mouse.y; rate = 6; tz = zNear * 0.8; }
    else if (isMyTurn() && (curW === 'mortar' || curW === 'teleport' || curW === 'bazooka') && power > 0 && act && act.t && act.t.al) {
      const pr = predictShot(act, power); landing = pr; const ex = pr.end[0], ey = Math.min(pr.end[1], curWL);
      const minx = Math.min(act.x, ex) - 140, maxx = Math.max(act.x, ex) + 140, miny = Math.min(act.y - 60, ey) - 120, maxy = Math.max(act.y + 40, ey) + 90;
      tz = Math.max(zMin, Math.min(zNear, vw / (maxx - minx), vh / (maxy - miny))); tx = (minx + maxx) / 2; ty = (miny + maxy) / 2; rate = 7;
    }
    else if (proj) { tx = proj[1]; ty = proj[2]; rate = 10; tz = zNear * 0.85; if ((proj[0] === 'mortar' || proj[0] === 'rocket') && act && act.t) { const ddx = Math.abs(proj[1] - act.x), reach = proj[0] === 'rocket' ? 700 : 450; if (ddx > reach) tz = Math.max(zMin, zNear * 0.85 * reach / ddx); } }
    else if (clock - lastBoom.t < 1.0) { tx = lastBoom.x; ty = lastBoom.y; rate = 6; }
    else if (act) { tx = act.x; ty = act.y - 40; }
  }
  cam.z += (tz - cam.z) * Math.min(1, dt * 3.5);
  cam.fx += (tx - cam.fx) * Math.min(1, dt * rate); cam.fy += (ty - cam.fy) * Math.min(1, dt * rate);
  const vwW = vw / cam.z, vhW = vh / cam.z;
  cam.x = Math.max(0, Math.min(W - vwW, cam.fx - vwW / 2)); cam.y = Math.max(0, Math.min(H - vhW, cam.fy - vhW / 2));
  if (vwW > W) cam.x = (W - vwW) / 2;
  if (vhW > H) cam.y = (H - vhW) / 2;
}

// ---------- drawing ----------
function text(txt, x, y, c, size, stroke) {
  ctx.font = 'bold ' + (size || 10) + 'px "Courier New", monospace'; ctx.textAlign = 'center';
  ctx.lineWidth = Math.max(2, (size || 10) / 4); ctx.strokeStyle = stroke || '#0c1130'; ctx.lineJoin = 'round'; ctx.strokeText(txt, x, y); ctx.fillStyle = c; ctx.fillText(txt, x, y);
}
function discBlocks(x, y, r, c, step) {
  ctx.fillStyle = c; step = step || 4;
  for (let gy = -r; gy < r; gy += step) { const dx = Math.floor(Math.sqrt(Math.max(0, r * r - gy * gy))); ctx.fillRect(Math.round(x - dx), Math.round(y + gy), dx * 2, step); }
}
function drawFire(f) {
  const k = f.t / f.max; if (k >= 1) return;
  if (f.mz) { discBlocks(f.x, f.y, f.r * (1 - k * .4), '#fff6c0', 2); discBlocks(f.x, f.y, f.r * .55, '#ffd23f', 2); return; }
  const r = f.r * (0.4 + k * 0.9);
  discBlocks(f.x, f.y, r, k < .6 ? '#d62839' : 'rgba(60,50,60,.7)', 4);
  discBlocks(f.x, f.y, r * .78, k < .5 ? '#ff7a2a' : '#6a5a64', 4);
  if (k < .55) discBlocks(f.x, f.y, r * .5, '#ffd23f', 4);
  if (k < .25) discBlocks(f.x, f.y, r * .3, '#fff', 4);
}
function drawRope(x1, y1, x2, y2, hit) {
  const n = Math.max(1, Math.hypot(x2 - x1, y2 - y1) / 5);
  for (let k = 0; k <= n; k++) { const u = k / n; ctx.fillStyle = k % 2 ? '#ffd23f' : '#d62839'; ctx.fillRect(Math.round(x1 + (x2 - x1) * u) - 1, Math.round(y1 + (y2 - y1) * u) - 1, 3, 3); }
  if (hit) { ctx.fillStyle = '#0c1130'; ctx.fillRect(Math.round(x2) - 4, Math.round(y2) - 4, 8, 8); ctx.fillStyle = '#ffd23f'; ctx.fillRect(Math.round(x2) - 3, Math.round(y2) - 3, 6, 6); }
}
function drawElfFull(i, r, t) {
  const te = r.t, sqi = elfSq(i), idx = i % 3, q = G.squads[sqi], isAct = snap.act === i;
  const moving = r.mv > 0, frame = !te.g ? 2 : (moving ? (Math.floor(t * 9) % 2) : 0);
  const bob = te.g && !moving ? (Math.sin(t * 3 + r.wob) > 0.7 ? -1 : 0) : 0;
  const team = r.hurt > 0 && Math.floor(r.hurt * 16) % 2 ? 'flash' : q.color;
  Art.drawElfBody(ctx, r.x, r.y, te.f, team, idx === 0 ? 1 : 0, q.doctrine, frame, bob, q.side);
  // dazed by the neuralizer: comic little stars orbiting the head
  if (te.dz) {
    for (let k = 0; k < 3; k++) {
      const a = t * 5 + k * 2.1, sx = Math.round(r.x + Math.cos(a) * 11), sy = Math.round(r.y - 54 + Math.sin(a) * 3);
      ctx.fillStyle = '#0c1130'; ctx.fillRect(sx - 2, sy - 1, 5, 3); ctx.fillRect(sx - 1, sy - 3, 3, 7);
      ctx.fillStyle = k % 2 ? '#ffffff' : '#8ff0ff'; ctx.fillRect(sx - 1, sy, 3, 1); ctx.fillRect(sx, sy - 2, 1, 5);
    }
  }
  const ar = Math.max(-85, Math.min(85, te.a)) * Math.PI / 180;
  if (isAct && snap.ph !== 'over') {
    if (r.punch > 0 || te.w === 'uppercut') {
      const k = r.punch > 0 ? 1 - r.punch / 0.3 : 0;
      Art.drawArmWeapon(ctx, r.x, r.y + bob, te.f, r.punch > 0 ? 1.1 : ar * .5, 'uppercut', q.color, -4 + k * 8);
    } else Art.drawArmWeapon(ctx, r.x, r.y + bob, te.f, ar, te.w, q.color, r.kick);
  } else if (idx === 0) Art.drawBino(ctx, r.x, r.y + bob, te.f);
  else Art.drawArmWeapon(ctx, r.x, r.y + bob, te.f, -0.9, 'rifle', q.color, 0);
  if (te.gr) drawRope(r.x, r.y - 18, te.gr[0], te.gr[1], 1);
  if (te.dh) { for (let k = 1; k <= 4; k++) { ctx.globalAlpha = 0.5 - k * 0.1; ctx.fillStyle = '#fff'; ctx.fillRect(Math.round(r.x - te.f * k * 12) - 6, Math.round(r.y) - 30, 12, 4); } ctx.globalAlpha = 1; }
  if (r.hurt > 0) for (let k = 0; k < 3; k++) { const a = t * 8 + k * 2.1; ctx.fillStyle = '#ffd23f'; const sx = Math.round(r.x + Math.cos(a) * 10), sy = Math.round(r.y - 50 + Math.sin(a) * 3); ctx.fillRect(sx - 1, sy, 4, 2); ctx.fillRect(sx, sy - 1, 2, 4); }
}
function drawLabel(i, r, t) {
  const te = r.t, sqi = elfSq(i), idx = i % 3, q = G.squads[sqi], isAct = snap.act === i, col = COLORS[q.color];
  const x = Math.round(r.x), y = Math.round(r.y) - (idx === 0 ? 58 : 54);
  const w = 30, pct = Math.max(0, te.hp) / te.mh;
  ctx.fillStyle = '#0c1130'; ctx.fillRect(x - w / 2 - 2, y - 3, w + 4, 8);
  ctx.fillStyle = '#3a2030'; ctx.fillRect(x - w / 2, y - 1, w, 4);
  ctx.fillStyle = pct > .5 ? '#5fd35f' : pct > .25 ? '#ffd23f' : '#ff4a4a'; ctx.fillRect(x - w / 2, y - 1, Math.round(w * pct), 4);
  ctx.fillStyle = col; ctx.fillRect(x - w / 2 - 2, y - 5, w + 4, 2);
  text(String(te.hp), x, y - 8, '#fff', 9);
  if (isAct) {
    text(q.elves[idx].name, x, y - 19, '#fff', 9);
    const by = y - 34 + Math.round(Math.sin(t * 6) * 2);
    ctx.fillStyle = '#0c1130'; ctx.fillRect(x - 6, by - 1, 12, 4); ctx.fillRect(x - 4, by + 3, 8, 4); ctx.fillRect(x - 2, by + 7, 4, 3);
    ctx.fillStyle = '#ffd23f'; ctx.fillRect(x - 5, by, 10, 2); ctx.fillRect(x - 3, by + 2, 6, 3); ctx.fillRect(x - 1, by + 5, 2, 3);
  }
  if (te.s && clock - (r.sayT || 0) < 1.9) {
    ctx.font = 'bold 10px "Courier New", monospace';
    const words = te.s.split(' '), lines = []; let cur = '';
    for (const w of words) { if (ctx.measureText((cur + ' ' + w).trim()).width > 150 && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
    lines.push(cur);
    const tw = Math.ceil(Math.max(...lines.map(l => ctx.measureText(l).width))) + 12, bh = 8 + lines.length * 13;
    const dir = r.t.f > 0 ? -1 : 1, off = isAct ? dir * (tw / 2 + 24) : 0;
    const bx = Math.round(Math.max(cam.x + tw / 2 + 4, Math.min(cam.x + cv.width / cam.z - tw / 2 - 4, x + off))), by = y - (isAct ? 40 : 34) - bh;
    const fade = ((charging && isMyTurn() && isAct) ? 0.25 : 1) * Math.min(1, (1.9 - (clock - (r.sayT || 0))) * 3); ctx.globalAlpha = fade;
    ctx.fillStyle = '#0c1130'; ctx.fillRect(bx - tw / 2 - 2, by - 2, tw + 4, bh + 4);
    ctx.fillStyle = '#fff'; ctx.fillRect(bx - tw / 2, by, tw, bh);
    const tx = Math.max(bx - tw / 2 + 6, Math.min(bx + tw / 2 - 12, x));
    ctx.fillStyle = '#0c1130'; ctx.fillRect(tx - 1, by + bh + 2, 10, 4); ctx.fillRect(tx + 1, by + bh + 6, 6, 3);
    ctx.fillStyle = '#fff'; ctx.fillRect(tx + 1, by + bh, 6, 3); ctx.fillRect(tx + 3, by + bh + 3, 3, 3);
    ctx.textAlign = 'center'; ctx.fillStyle = '#b8101f'; lines.forEach((l, k) => ctx.fillText(l, bx, by + 14 + k * 13));
    ctx.globalAlpha = 1;
  }
}
function drawAimAssist(i, r, t) {
  const te = r.t, ar = Math.max(-85, Math.min(85, aim)) * Math.PI / 180, ang = te.f > 0 ? -ar : Math.PI + ar;
  const w = snap.lock || curW, ox = r.x, oy = r.y - 18, dx = Math.cos(ang), dy = Math.sin(ang);
  if (w === 'rifle' || w === 'pistol' || w === 'shotgun') {
    const len = w === 'shotgun' ? 300 : 1500; let d = 24;
    for (; d < len; d += 2) { const x = ox + dx * d, y = oy + dy * d; if (x < 0 || x > W || y > curWL || gsolid(x, y)) break; }
    for (let k = 30; k < d; k += w === 'rifle' ? 5 : 12) { ctx.fillStyle = w === 'rifle' ? (k % 10 ? 'rgba(255,60,60,.85)' : 'rgba(255,200,200,.9)') : 'rgba(255,255,255,.5)'; ctx.fillRect(Math.round(ox + dx * k), Math.round(oy + dy * k), 2, 2); }
    if (w === 'rifle') { ctx.fillStyle = '#ff3030'; ctx.fillRect(Math.round(ox + dx * d) - 2, Math.round(oy + dy * d) - 2, 5, 5); }
  }
  const rd = 70 + Math.round(Math.sin(t * 6) * 2), rx = Math.round(ox + dx * rd), ry = Math.round(oy + dy * rd);
  ctx.fillStyle = '#0c1130'; ctx.fillRect(rx - 8, ry - 2, 16, 4); ctx.fillRect(rx - 2, ry - 8, 4, 16);
  ctx.fillStyle = '#ffd23f'; ctx.fillRect(rx - 7, ry - 1, 5, 2); ctx.fillRect(rx + 2, ry - 1, 5, 2); ctx.fillRect(rx - 1, ry - 7, 2, 5); ctx.fillRect(rx - 1, ry + 2, 2, 5);
  if (CHARGED[w] && power > 0 && w !== 'grenade' && w !== 'bazooka') {
    for (let k = 0; k < 20; k++) { const d = 26 + k * 4; if (k / 20 > power) break; ctx.fillStyle = k < 8 ? '#66ff66' : k < 14 ? '#ffd23f' : '#ff5a4a'; ctx.fillRect(Math.round(ox + dx * d) - 1, Math.round(oy + dy * d) - 1, 4, 4); }
    const pr = predictShot(r, power);
    pr.pts.forEach(([px, py], k) => { ctx.fillStyle = 'rgba(255,255,255,' + Math.max(.2, .85 - k / 90).toFixed(2) + ')'; ctx.fillRect(Math.round(px), Math.round(py), 3, 3); });
    const [ex, ey] = pr.end, cy = Math.round(Math.min(ey, curWL)); ctx.fillStyle = '#ff5a4a'; ctx.fillRect(Math.round(ex) - 6, cy - 1, 12, 3); ctx.fillRect(Math.round(ex) - 1, cy - 6, 3, 12);
  }
  if (w === 'bazooka' && power > 0) text('LOOP-THE-LOOP!', ox + dx * 96, oy + dy * 96 - 18, '#ff9a3a', 10);
  if (w === 'drones') {
    let dx2 = mouse.x - r.x, dy2 = mouse.y - (r.y - 18); const dl = Math.hypot(dx2, dy2), mx = dl > 650 ? 650 / dl : 1;
    const tx = r.x + dx2 * mx, ty = r.y - 18 + dy2 * mx;
    for (let k = 0; k < 24; k++) { const u = k / 24; ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(Math.round(r.x + (tx - r.x) * u), Math.round(r.y - 18 + (ty - r.y + 18) * u), 2, 2); }
    ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 2; ctx.strokeRect(Math.round(tx) - 14, Math.round(ty) - 14, 28, 28); text('SWARM', tx, ty - 20, '#ffd23f', 11);
  }
  if (w === 'grenade' && power > 0) { const ar2 = Math.max(-85, Math.min(85, aim)) * Math.PI / 180, an = r.t.f > 0 ? -ar2 : Math.PI + ar2, v0 = 120 + power * 700; let px = r.x, py = r.y - 18, vx = Math.cos(an) * v0, vy = Math.sin(an) * v0; for (let st = 0; st < 120; st++) { vy += 700 * DT; px += vx * DT; py += vy * DT; if (gsolid(px, py) || py > curWL) break; if (st % 5 === 4) { ctx.fillStyle = '#0c1130'; ctx.fillRect(Math.round(px) - 3, Math.round(py) - 3, 6, 6); ctx.fillStyle = '#ffb040'; ctx.fillRect(Math.round(px) - 2, Math.round(py) - 2, 4, 4); } } }
  if (w === 'grapple') {
    let d = 12, hit = false; for (; d <= 420; d += 3) { const x = ox + dx * d, y = oy + dy * d; if (x < 0 || x > W || y < 0) break; if (gsolid(x, y)) { hit = true; break; } }
    for (let k = 20; k < d; k += 8) { ctx.fillStyle = hit ? 'rgba(255,210,63,.9)' : 'rgba(255,255,255,.4)'; ctx.fillRect(Math.round(ox + dx * k), Math.round(oy + dy * k), 2, 2); }
    if (hit) { ctx.fillStyle = '#ffd23f'; ctx.fillRect(Math.round(ox + dx * d) - 3, Math.round(oy + dy * d) - 3, 6, 6); } else text('NO ANCHOR', ox + dx * 120, oy + dy * 120 - 10, '#ff9a9a', 10);
  }
  if (w === 'wall') {
    const wx = Math.round(r.x + te.f * 28), y0 = Math.round(r.y) - 34; let gy = -1;
    if (!gsolid(wx, y0)) for (let y = y0; y < Math.round(r.y) + 60; y++) if (gsolid(wx, y)) { gy = y; break; }
    if (gy >= 0) { ctx.fillStyle = 'rgba(223,234,248,.55)'; ctx.fillRect(wx - 9, gy - 58, 18, 58); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.strokeRect(wx - 9, gy - 58, 18, 58); } else text('NO ROOM', wx, r.y - 60, '#ff9a9a', 10);
  }
  if (w === 'dash') { for (let k = 1; k <= 6; k++) { const x = Math.round(r.x + te.f * (24 + k * 26)), y = Math.round(r.y) - 22; ctx.fillStyle = 'rgba(42,157,75,' + (1 - k / 8).toFixed(2) + ')'; ctx.fillRect(x - te.f * 3, y - 6, 4, 12); ctx.fillRect(x, y - 3, 4, 6); } }
  if (w === 'airstrike') {
    const hcq = G.squads[mySq()].doctrine === 'command' && snap.sq[mySq()].off, sp = hcq ? 40 : 92, nn = hcq ? 3 : 2;
    const tx0 = Math.max(60, Math.min(W - 60, mouse.x));   // same clamp the server applies
    for (let k = -nn; k <= nn; k++) { const x = Math.max(20, Math.min(W - 20, tx0 + k * sp)); for (let y = 190; y < curWL; y += 14) { ctx.fillStyle = 'rgba(255,90,90,.7)'; ctx.fillRect(Math.round(x) - 1, y, 2, 6); } ctx.fillStyle = '#ff5050'; ctx.fillRect(Math.round(x) - 6, 180, 12, 3); }
    text('TARGET', tx0, 168, '#ffd23f', 12);
  }
  if (w === 'satellite') {
    const xm = satClamp(mouse.x);
    // vertical reticle lines from the sky down to the ground, red for the first shaft, green for the second
    const line = (x, col) => { for (let y = 30; y < curWL; y += 16) { ctx.fillStyle = col; ctx.fillRect(Math.round(x) - 1, y, 2, 9); } };
    if (sat1 != null) { line(sat1, 'rgba(255,70,70,.85)'); ctx.fillStyle = '#ff5050'; ctx.fillRect(sat1 - 7, 16, 14, 3); text('RED', sat1, curWL - 8, '#ff8a8a', 11); }
    line(xm, sat1 != null ? 'rgba(70,255,130,.85)' : 'rgba(255,70,70,.85)');
    ctx.fillStyle = sat1 != null ? '#4dff86' : '#ff5050'; ctx.fillRect(xm - 7, 16, 14, 3);
    text(sat1 != null ? 'GREEN' : 'RED', xm, curWL - 8, sat1 != null ? '#9dffbe' : '#ff8a8a', 11);
    text('CLICK RED TARGET, THEN GREEN (ENTER = AUTO)', Math.round(cam.x + cv.width / cam.z / 2), Math.round(cam.y + 54 / cam.z + 40), '#ffd23f', 12);
  }
  if (w === 'neuralizer') {
    let d = 24; for (; d < 600; d += 2) { const x = ox + dx * d, y = oy + dy * d; if (x < 0 || x > W || y > curWL || y < 0 || gsolid(x, y)) break; }
    for (let k = 30; k < d; k += 6) { ctx.fillStyle = 'rgba(140,240,255,.75)'; ctx.fillRect(Math.round(ox + dx * k), Math.round(oy + dy * k), 2, 2); }
    ctx.fillStyle = '#8ff0ff'; ctx.fillRect(Math.round(ox + dx * d) - 3, Math.round(oy + dy * d) - 3, 7, 7);
    text('MIND WIPE', ox + dx * 90, oy + dy * 90 - 14, '#8ff0ff', 10);
  }
}
function drawSnow(dt) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const s of snow) {
    s.y += s.s * dt / cv.height * 1.2; s.x += (wind * 3 + Math.sin(clock + s.s) * 6) * dt / cv.width;
    if (s.y > 1) { s.y = 0; s.x = Math.random(); } if (s.x < 0) s.x = 1; if (s.x > 1) s.x = 0;
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillRect(Math.round(s.x * cv.width), Math.round(s.y * cv.height), s.z, s.z);
  }
}

let last = performance.now();
function frame(now) {
  resize();
  const dt = Math.min(0.05, (now - last) / 1000); last = now; clock += dt; const t = clock;
  if (!G) {
    cam.x = 0; cam.y = 0; cam.z = Math.max(cv.width / W, cv.height / H);
    Art.drawBackdrop(ctx, cam); ctx.imageSmoothingEnabled = false;
    Art.drawWater(ctx, t, WATER); drawSnow(dt); requestAnimationFrame(frame); return;
  }
  if (isMyTurn()) {
    const arate = keys['shift'] ? 12 : 60;
    if (keys['arrowup']) aim = Math.min(85, aim + arate * dt);
    if (keys['arrowdown']) aim = Math.max(-85, aim - arate * dt);
    if (charging) power = Math.min(1, power + dt / 1.5);
    $('powFill').style.width = (power * 100) + '%';
  } else $('powFill').style.width = '0';
  $('power').style.visibility = charging && isMyTurn() && power > 0 ? 'visible' : 'hidden';
  sendInput();
  if (charging && power >= 1) { charging = false; fire(); }

  if (snap && snap.wl) curWL += (snap.wl - curWL) * Math.min(1, dt * 2);
  if (snap) $('sdWarn').classList.toggle('hidden', !snap.sd);
  updateCam(dt);
  const sx = shake > .3 ? (Math.random() - .5) * shake : 0, sy = shake > .3 ? (Math.random() - .5) * shake : 0; shake *= Math.pow(.02, dt);
  const sv = { x: cam.x, y: cam.y }; cam.x += sx / cam.z; cam.y += sy / cam.z;
  Art.drawBackdrop(ctx, cam);
  ctx.imageSmoothingEnabled = false;
  if (terrain) ctx.drawImage(terrain, 0, 0);
  for (const p of props) if (p.alive) Art.drawProp(ctx, p, t);
  if (snap && snap.mn) for (const m of snap.mn) {   // Polar Intelligence mines (own squad's are outlined)
    const own = m[3] === mySq();
    if (own) { ctx.strokeStyle = 'rgba(255,210,63,.8)'; ctx.lineWidth = 1; ctx.strokeRect(m[1] - 17, m[2] - 11, 34, 14); }
    Art.drawMine(ctx, m[1], m[2], !!m[4], t);
  }
  if (snap) {
    for (const r of elves) { if (!r || !r.t) continue; const k = Math.min(1, dt * 18); r.x += (r.t.x - r.x) * k; r.y += (r.t.y - r.y) * k; if (r.hurt > 0) r.hurt -= dt; if (r.mv > 0) r.mv -= dt; if (r.punch > 0) r.punch -= dt; r.kick *= Math.pow(.001, dt); }
    for (let i = 0; i < elves.length; i++) { const r = elves[i]; if (r && r.t && r.t.al) drawElfFull(i, r, t); }
    if (snap.sat) {   // satellite descends from above the map, then drifts from the red column to the green one
      const u = Math.max(0, clock - satFx.t0), k = Math.min(1, u / 1.0), e = 1 - Math.pow(1 - k, 3);
      const sxw = satFx.x1 + (satFx.x2 - satFx.x1) * Math.min(1, Math.max(0, (u - 0.9) / 0.8));
      Art.satellite(ctx, Math.round(sxw), Math.round(-250 + 380 * e), t);
    }
    if (snap.sl) { Art.drawSleigh(ctx, snap.sl, t); if (Math.random() < .8) pix(snap.sl.x - snap.sl.d * 60, snap.sl.y + 10 + Math.random() * 12, -snap.sl.d * 20, 20, .8, ['#ffd23f', '#fff', '#ff9ad5'][Math.floor(Math.random() * 3)], 3, 50); }
    for (const c of snap.cr || []) Art.drawCrate(ctx, c[1], c[2], c[3], c[4], t);
    for (const rp of ropes) { rp.t -= dt; drawRope(rp.x1, rp.y1, rp.x2, rp.y2, rp.hit); } ropes = ropes.filter(rp => rp.t > 0);
    for (const p of snap.pr) { if (p[0] === 'rocket') { Art.rocketTrail(ctx, p[1], p[2], p[3], t, 2); if (Math.random() < .5) pix(p[1] - Math.cos(p[3]) * 14, p[2] - Math.sin(p[3]) * 14, (Math.random() - .5) * 30, (Math.random() - .5) * 30 - 10, .45, Math.random() < .5 ? '#cfd6e2' : '#ffb060', 3, -10); } Art.drawProj(ctx, p[0], p[1], p[2], p[3], t); if (p[0] === 'nade') Art.drawNadeFuse(ctx, p[1], p[2], p[5], t); if (p[0] === 'mint' && Math.random() < .6) pix(p[1], p[2], (Math.random() - .5) * 20, (Math.random() - .5) * 20, .25, Math.random() < .5 ? '#fff' : '#e03040', 2, 0); if (p[0] === 'drone' && Math.random() < .3) pix(p[1], p[2] + 6, (Math.random() - .5) * 10, 20, .3, '#ffd23f', 2, 0); if (p[0] === 'mortar' || p[0] === 'gift') { if (Math.random() < .8) pix(p[1], p[2], (Math.random() - .5) * 30, (Math.random() - .5) * 30, .5, Math.random() < .5 ? '#ff9a3a' : '#bbb', 3, -20); } if (p[0] === 'bullet') pix(p[1], p[2], 0, 0, .12, '#ffd23f', 2, 0); }
    if (isMyTurn() && elves[snap.act] && elves[snap.act].t.al) drawAimAssist(snap.act, elves[snap.act], t);
    // satellite lasers and the neuralizer beam, over everything they cross
    for (const b of beams) if (b.y1 > 0) { Art.laserBeam(ctx, b.x, 0, b.y1, b.col, t, 11); Art.laserImpact(ctx, b.x, b.y1, t, b.col); }
    for (const n of neuFx) { if (n.swirl) Art.neuralSwirl(ctx, n.x, n.y, t); else Art.neuralBeam(ctx, n.x1, n.y1, n.x2, n.y2, t); }
  }
  for (const b of beams) b.t += dt; beams = beams.filter(b => b.t < b.max);
  for (const n of neuFx) n.t += dt; neuFx = neuFx.filter(n => n.t < n.max);
  Art.drawWater(ctx, t, curWL);
  for (const f of fireballs) { f.t += dt; drawFire(f); } fireballs = fireballs.filter(f => f.t < f.max);
  for (const p of particles) { p.life -= dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; ctx.globalAlpha = Math.min(1, p.life / p.max * 1.6); ctx.fillStyle = p.c; ctx.fillRect(Math.round(p.x), Math.round(p.y), p.s, p.s); }
  ctx.globalAlpha = 1; particles = particles.filter(p => p.life > 0 && p.y < 1000); if (particles.length > 1200) particles.splice(0, particles.length - 1200);
  if (snap) for (let i = 0; i < elves.length; i++) { const r = elves[i]; if (r && r.t && r.t.al) drawLabel(i, r, t); }
  for (const f of floaters) {
    f.t -= dt; f.y += (f.dy || -30) * dt * (f.big ? .5 : 1); ctx.globalAlpha = Math.max(0, Math.min(1, f.t * 1.5));
    if (f.bub) { ctx.font = 'bold 10px "Courier New", monospace'; const tw = Math.ceil(ctx.measureText(f.txt).width) + 12, bx = Math.round(f.x), by = Math.round(f.y); ctx.fillStyle = '#0c1130'; ctx.fillRect(bx - tw / 2 - 2, by - 2, tw + 4, 22); ctx.fillStyle = '#fff'; ctx.fillRect(bx - tw / 2, by, tw, 18); ctx.textAlign = 'center'; ctx.fillStyle = '#b8101f'; ctx.fillText(f.txt, bx, by + 13); }
    else if (f.big) { const s = 14 + Math.min(1, (1 - f.t) * 6) * 6; text(f.txt, Math.round(f.x), Math.round(f.y), f.c, Math.round(s), '#0c1130'); }
    else if (f.ghost) { const gx = Math.round(f.x), gy = Math.round(f.y); ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(gx - 6, gy - 10, 12, 12); ctx.fillRect(gx - 8, gy - 6, 16, 10); ctx.fillStyle = '#0c1130'; ctx.fillRect(gx - 4, gy - 6, 3, 3); ctx.fillRect(gx + 2, gy - 6, 3, 3); ctx.fillStyle = '#ffd23f'; ctx.fillRect(gx - 6, gy - 16, 12, 2); text('RIP', gx, gy + 18, '#fff', 9); }
    else text(f.txt, Math.round(f.x), Math.round(f.y), f.c, 14);
  }
  ctx.globalAlpha = 1; floaters = floaters.filter(f => f.t > 0);
  cam.x = sv.x; cam.y = sv.y;
  drawSnow(dt);
  // rocket engine loop: one whoosh per live rocket id, torn down on impact/disappearance
  if (snap) {
    const live = new Set();
    for (const p of snap.pr) if (p[0] === 'rocket') live.add(p[4]);
    for (const id of rocketIds) if (!live.has(id)) SFX.rocketWhooshStop(id);
    for (const id of live) if (!rocketIds.has(id)) SFX.rocketWhooshStart(id);
    rocketIds = live;
  }
  if (flash > 0) {
    flash = Math.max(0, flash - dt / 0.3);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,236,190,' + (flash * flash * 0.72).toFixed(3) + ')';
    ctx.fillRect(0, 0, cv.width, cv.height);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__js = { world: () => ({ W, H, WATER }), get G() { return G; }, get snap() { return snap; }, get cam() { return cam; }, get power() { return power; }, get curW() { return curW; }, get aim() { return aim; }, get charging() { return charging; },
  // debug hooks (used by the intel client tests: terrain sync, satellite state)
  gridAt: (x, y) => gsolid(x, y), gridCol: x => { let s = ''; for (let y = 0; y < H; y++) s += grid[y * W + x]; return s; },
  get beams() { return beams; }, get satFx() { return satFx; }, get sat1() { return sat1; }, get neuFx() { return neuFx; },
  get myDoc() { const i = mySq(); return i >= 0 && G ? G.squads[i].doctrine : null; } };
})();

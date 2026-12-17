'use strict';
// Jingle Shells - authoritative game server.
const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');
const { v4: uuid } = require('uuid');

const PORT = process.env.PORT || 3000;
const W = 1600, H = 900, WATER = 840;
const GRAV = 1000;          // elf gravity px/s^2
const SHELL_GRAV = 600;     // mortar / snowball gravity
const TURN_TIME = +process.env.JS_TURN_TIME || 30, RETREAT_TIME = 3;
const DT = 1 / 60;
const COLORS = ['red', 'blue', 'gold', 'purple'];

const DOCT = {
  // tool = the doctrine's signature utility (does not end the turn); mortars = starting shells
  tinsel:  { hp: 100, speed: 1.25, jump: -500, kbIn: 1,   out: 1,   teleports: 3, strikes: 1, dj: false, mortars: 7,  tool: 'grapple', toolN: 6 },
  heavy:   { hp: 125, speed: 1,    jump: -420, kbIn: 0.8, out: 1,   teleports: 2, strikes: 1, dj: false, mortars: 10, tool: 'wall',    toolN: 3, heavyShell: true },
  bruiser: { hp: 100, speed: 1,    jump: -420, kbIn: 1,   out: 1.3, teleports: 2, strikes: 1, dj: true,  mortars: 7,  tool: 'dash',    toolN: 4 },
  command: { hp: 100, speed: 1,    jump: -420, kbIn: 1,   out: 1,   teleports: 2, strikes: 3, dj: false, mortars: 7,  tool: null,      toolN: 0 },
};
const WALK_PX = 600;          // walking budget per turn (x speed multiplier); retreat after firing is free
const HOP_COST = 45;
const WEAPONS = ['rifle', 'pistol', 'mortar', 'shotgun', 'uppercut', 'airstrike', 'flask', 'teleport', 'grenade', 'drones', 'grapple', 'wall', 'dash'];
const NAMES = ['Twinkle', 'Nibbles', 'Bernard', 'Pip', 'Jangle', 'Sprocket', 'Figgy', 'Noodle', 'Tinsel', 'Bobble', 'Cinnamon', 'Mince', 'Wonky', 'Gizmo', 'Snickers', 'Pudding', 'Sprout', 'Holly', 'Crumpet', 'Fizz', 'Binky', 'Toffee', 'Zazzle', 'Dingle'];
const LINES = {
  airstrike: ['SANTA, YOU BEAUTIFUL BASTARD!', 'RELEASE THE REINDEER!', 'CHRISTMAS DELIVERY, EXPRESS!', 'HE\'S MAKING A LIST. AND CHECKING IT TWICE.'],
  flask: ['MEDICINAL EGGNOG, PRIVATE!', 'DOCTOR\'S ORDERS: MORE NOG!', 'A LITTLE SYRUP FOR THE WOUNDS!'],
  tele: ['THAT\'S NOT RETREATING, THAT\'S SNOWBALLING.', 'TACTICAL SNOWBALL MANOEUVRE!', 'NOW YOU SEE HIM, NOW YOU SLUSH.'],
  nade: ['BAUBLES OUT! MIND THE GLASS!', 'DECK THE HALLS WITH BOUGHS OF HOLLY... AND SHRAPNEL!', 'ORNAMENT OUT! EVERYONE DOWN!', 'FRAGILE! THIS WAY UP! BOOM!'],
  drones: ['THEY\'RE WATCHING. THEY\'RE ALWAYS WATCHING.', 'DEPLOY THE SURVEILLANCE ELVES!', 'RELEASE THE SHELF ELVES!', 'FLY, MY PRETTIES. FLY.'],
  tool: ['TACTICAL REPOSITIONING!', 'DIG IN, MEN!', 'ONWARD! WITH TINSEL!', 'MOVE, MOVE, MOVE!'],
  fall: ['GRAVITY IS ON THE NAUGHTY LIST.', 'WE WILL NOT SPEAK OF THE LANDING.', 'IT\'S NOT THE FALL, IT\'S THE SNOW AT THE BOTTOM.'],
  sd: ['THE ICE IS MELTING. SO IS MY PATIENCE.', 'THE WATER IS RISING! SO IS MY BLOOD PRESSURE!', 'GLOBAL WARMING ISN\'T A HOAX, IT\'S TACTICS.'],
  friendly: ['FRIENDLY FIRE! VERY FRIENDLY!', 'WE\'RE ON THE SAME TEAM, YOU TINSEL-BRAIN!', 'CAREFUL! THAT\'S MY LIEUTENANT!'],
  aim: ['LEFT A BIT! NO, MY LEFT!', 'MIND THE WIND, PRIVATE!', 'ELEVATE THE FRUITCAKE!', 'STEADY, TINSEL BRAIN!', 'I WANT A WINDAGE REPORT!', 'EYES ON THE NAUGHTY LIST!', 'THIS IS NOT A DRILL!', 'WIND\'S UP, AND SO IS MY BLOOD PRESSURE.', 'AIM FOR THE POMPOM!', 'WHAT WOULD SANTA DO?', 'I SEE HIM! HE IS BLURRY.'],
  fire: ['JINGLE THESE BELLS!', 'SHOW THESE BASTARDS SOME CHRISTMAS SPIRIT!', 'FA-LA-LA-LA-LA, YOU SOB!', 'DECK THE HALLS WITH THEIR ENTRAILS!', 'SEND THE FRUITCAKE!', 'FIRE FOR EFFECT!', 'DEPLOY THE JOLLY!', 'FOR THE NORTH POLE!', 'UNWRAP THEM, SOLDIER!', 'TIS THE SEASON TO BE SHOOTING!'],
  hit: ['THAT\'S FOR THE NAUGHTY LIST!', 'MENTION ME IN THE CHRISTMAS CARD!', 'TOP MARKS, SOLDIER!', 'MEDALS ALL ROUND!', 'THAT HAD CINNAMON ON IT!', 'RIGHT IN THE STOCKING!'],
  miss: ['I\'VE SEEN REINDEER WITH BETTER AIM!', 'THE ENEMY IS THAT WAY, PRIVATE!', 'DID YOU AIM AT THE ELF OR THE SCENERY?', 'COAL FOR YOU THIS YEAR, SOLDIER.', 'DISGRACEFUL. ABSOLUTELY FESTIVE, BUT DISGRACEFUL.'],
  hurt: ['WALK IT OFF, IT\'S JUST FROSTBITE!', 'MEDIC! ...ELF MEDIC! ...ANYONE?', 'STOP BLEEDING ON THE SNOW!', 'THAT\'LL BUFF OUT!', 'IT\'S ONLY A FLESH WOUND! A JOLLY ONE!'],
  died: ['HE DIED AS HE LIVED: WEARING A BELL ON HIS HAT.', 'TELL HIS MOTHER HE WAS MERRY.', 'WE\'LL SING HIM A CAROL. A SAD ONE.', 'ANOTHER ONE FOR THE CHIMNEY.', 'NOT MY BEST PRIVATE, BUT MY LOUDEST.'],
  kill: ['ANOTHER ONE FOR THE SLEIGH RIDE!', 'REST IN PIECES!', 'HAVE A MERRY LITTLE EXPLOSION!', 'YULE NEVER SEE IT COMING!', 'SILENT NIGHT, AT LAST.'],
  water: ['MAN OVERBOARD! COLD. VERY COLD.', 'THAT IS NOT REGULATION SWIMWEAR!', 'FROSTBITE THE HARD WAY!', 'HE WENT TO CHECK THE ICE. IT WAS WATER.'],
  own: ['FOLLOW ME, MEN! AT A SAFE DISTANCE!', 'I\'M GOING IN. COVER ME.', 'LEADING FROM THE FRONT! SLIGHTLY BEHIND THE FRONT.', 'TAKE ME TO YOUR LEADER! ...OH WAIT, THAT\'S ME.'],
  last: ['TELL SANTA... I DID MY BEST... AND I WANT A MEDAL.', 'AVENGE ME... AND MY BERET!', 'I REGRET NOTHING... EXCEPT THE FRUITCAKE.', 'TELL THE REINDEER... I WAS MERRY...', 'PROMOTE PRIVATE JANGLE... HE\'S THE ONLY ONE LEFT...'],
  win: ['PEACE ON EARTH — AND WE WERE THE ONES WHO MADE IT.', 'SILENT NIGHT. FINALLY.', 'ALL IS CALM. ALL IS BRIGHT. ALL IS OURS.', 'MERRY CHRISTMAS, YOU MAGNIFICENT BASTARDS!'],
};
const SD_ROUNDS = +process.env.JS_SD_ROUNDS || 6, SD_STEP = 26, SD_MIN = 300, RECONNECT_MS = 60000;
const TAUNTS = ['MERRY CHRISTMAS, LOSERS!', 'YOU ARE ON THE NAUGHTY LIST!', 'COAL FOR YOU!', 'HO HO HO... NO.'];

// ---------- terrain ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Shared with client (kept identical there): carve a filled circle out of the grid.
function carve(grid, cx, cy, r) {
  const r2 = r * r;
  const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    const dx = Math.floor(Math.sqrt(Math.max(0, r2 - dy * dy)));
    const x0 = Math.max(0, Math.round(cx) - dx), x1 = Math.min(W - 1, Math.round(cx) + dx);
    const row = y * W;
    for (let x = x0; x <= x1; x++) grid[row + x] = 0;
  }
}
function bridgeY(b, x) {
  const t = (x - b.x1) / (b.x2 - b.x1);
  return b.y1 + (b.y2 - b.y1) * t + b.sag * Math.sin(Math.PI * t);
}
// ---- procedural maps: 3 styles, every shape is built from fills and the same carve() ----
const MAPS = ['frozen_lake', 'workshop_caves', 'candy_forest'];
function fillRect(grid, x0, y0, x1, y1) {
  x0 = Math.max(0, Math.round(x0)); x1 = Math.min(W - 1, Math.round(x1)); y0 = Math.max(0, Math.round(y0)); y1 = Math.min(H - 1, Math.round(y1));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) grid[y * W + x] = 1;
}
function fillBlob(grid, cx, cy, rx, ry, flat) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    if (y < 0 || y >= H) continue;
    const dy = (y - cy) / ry; if (Math.abs(dy) > 1) continue;
    if (flat && y < cy) { const k = Math.sqrt(Math.max(0, 1 - dy * dy * 0.25)); const hw = Math.round(rx * k); for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) if (x >= 0 && x < W) grid[y * W + x] = 1; continue; }
    const hw = Math.round(rx * Math.sqrt(1 - dy * dy));
    for (let x = Math.round(cx - hw); x <= Math.round(cx + hw); x++) if (x >= 0 && x < W) grid[y * W + x] = 1;
  }
}
function mkTop(rng, base, amp) {
  const ph = [rng() * 6.28, rng() * 6.28, rng() * 6.28], f = [0.006 + rng() * 0.004, 0.015 + rng() * 0.006, 0.03];
  return x => base + amp * Math.sin(x * f[0] + ph[0]) + amp * 0.5 * Math.sin(x * f[1] + ph[1]) + amp * 0.2 * Math.sin(x * f[2] + ph[2]);
}
function massif(grid, x0, x1, topFn, depth, floor) {
  for (let x = x0; x <= x1; x++) {
    const u = (x - x0) / (x1 - x0), th = 30 + (depth - 30) * Math.pow(Math.sin(Math.PI * u), 0.7);
    const yt = Math.round(topFn(x)), yb = Math.min(floor, Math.round(topFn(x) + th));
    for (let y = yt; y < yb; y++) grid[y * W + x] = 1;
  }
}
function tunnel(grid, x0, y0, x1, y1, r) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3);
  for (let i = 0; i <= n; i++) carve(grid, Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), r);
}
function genTerrain(seed, nIsl, style) {
  const rng = mulberry32(seed);
  const grid = new Uint8Array(W * H);
  const islands = [], bridges = [], spawn = [];
  const F = WATER - 40;
  if (style === 'frozen_lake') {
    // one wide main island with a raised ridge, two small satellites, floating shelves between
    const mx0 = 330, mx1 = 1270, top = mkTop(rng, 520, 26);
    massif(grid, mx0, mx1, top, 260, F);
    const rc = 800 + (rng() - 0.5) * 160;                       // central ridge
    fillBlob(grid, rc, top(rc) + 24, 150, 120, true);
    for (let k = 0; k < 2; k++) tunnel(grid, mx0 + 80 + k * 520, top(mx0 + 80) + 120, mx0 + 330 + k * 520, top(mx0 + 330) + 150, 22);
    const sat = [[70, 270], [1330, 1540]];
    sat.forEach(([a, b]) => { const t = mkTop(rng, 560 + rng() * 40, 14); massif(grid, a, b, t, 190, F); islands.push({ x0: a, x1: b, top: t }); });
    islands.unshift({ x0: mx0, x1: mx1, top });
    for (const [cx, cy, rx] of [[300, 360, 70], [1300, 340, 70], [800, 250, 95]]) fillBlob(grid, cx + (rng() - .5) * 40, cy + (rng() - .5) * 30, rx, 18, true);
    spawn.push(...[150, 230, 1400, 1480, 420, 560, 700, 900, 1040, 1180, 800, 360].slice(0, 12));
  } else if (style === 'workshop_caves') {
    // two thick blocks full of tunnels + chambers; a central pillar; crossing plank bridge
    const A = [80, 640], B = [960, 1520];
    [A, B].forEach(([a, b]) => { const t = mkTop(rng, 420 + rng() * 30, 16); massif(grid, a, b, t, 340, F); islands.push({ x0: a, x1: b, top: t });
      const m = (a + b) / 2;
      tunnel(grid, a + 10, t(a + 10) + 150, m, t(m) + 150, 26);
      tunnel(grid, m, t(m) + 150, b - 10, t(b - 10) + 170, 26);
      carve(grid, m, t(m) + 150, 54);
      tunnel(grid, m - 60, t(m - 60) + 20, m - 60, t(m) + 150, 22);   // shaft to the surface
      carve(grid, a + 120, t(a + 120) + 250, 40); carve(grid, b - 120, t(b - 120) + 250, 40);
      tunnel(grid, a + 120, t(a + 120) + 250, m, t(m) + 150, 20);
    });
    const pc = 800, pt = 470 + rng() * 40; fillRect(grid, pc - 28, pt, pc + 28, F - 90); fillBlob(grid, pc, pt, 70, 24, true);
    islands.push({ x0: pc - 70, x1: pc + 70, top: () => pt - 20 });
    const br = { x1: 600, y1: Math.round(islands[0].top(600)) + 4, x2: pc - 55, y2: pt + 6, sag: 18, th: 10 }; bridges.push(br);
    const br2 = { x1: pc + 55, y1: pt + 6, x2: 1000, y2: Math.round(islands[1].top(1000)) + 4, sag: 18, th: 10 }; bridges.push(br2);
    for (const b of bridges) for (let x = b.x1; x <= b.x2; x++) { const yc = Math.round(bridgeY(b, x)); for (let y = yc - 5; y < yc + 5; y++) grid[y * W + x] = 1; }
    for (const [cx, cy, rx] of [[260, 250, 60], [1340, 250, 60]]) fillBlob(grid, cx, cy, rx, 16, true);
    spawn.push(...[160, 300, 520, 1100, 1300, 1450, 800, 240, 420, 1200, 1380, 700]);
  } else {
    // candy forest: 4 stepped islands at different heights joined by candy-cane bridges, with a high shelf
    const xs = [[60, 340, 560], [440, 700, 470], [860, 1130, 520], [1230, 1540, 430]];
    xs.forEach(([a, b, base]) => { const t = mkTop(rng, base + (rng() - .5) * 30, 14); massif(grid, a, b, t, 200 + rng() * 80, F); islands.push({ x0: a, x1: b, top: t }); });
    fillBlob(grid, 780, 300, 110, 16, true); fillBlob(grid, 350, 250, 70, 14, true); fillBlob(grid, 1260, 260, 70, 14, true);
    // candy pillars rising from the islands, stepping ledges between them
    for (const [px, ph] of [[200, 150], [610, 120], [1000, 170], [1400, 140]]) { const isl = islands.find(q => px >= q.x0 && px <= q.x1); if (!isl) continue; const ty = Math.round(isl.top(px)); fillRect(grid, px - 18, ty - ph, px + 18, ty + 20); fillBlob(grid, px, ty - ph, 44, 14, true); }
    for (const [lx, ly] of [[400, 420], [820, 400], [1200, 400]]) fillBlob(grid, lx + (rng() - .5) * 30, ly + (rng() - .5) * 30, 52, 11, true);
    for (let i = 0; i < 3; i++) {
      const a = islands[i], b = islands[i + 1];
      const br = { x1: a.x1 - 10, y1: Math.round(a.top(a.x1 - 10)) + 4, x2: b.x0 + 10, y2: Math.round(b.top(b.x0 + 10)) + 4, sag: 16 + rng() * 14, th: 10 };
      if (br.x2 - br.x1 > 20) { bridges.push(br); for (let x = br.x1; x <= br.x2; x++) { const yc = Math.round(bridgeY(br, x)); for (let y = yc - 5; y < yc + 5; y++) grid[y * W + x] = 1; } }
    }
    spawn.push(...[120, 260, 520, 580, 700, 920, 1060, 1280, 1400, 1480, 800, 350]);
  }
  return { grid, islands, bridges, spawn };
}
function spansOf(grid) {
  const cols = [];
  for (let x = 0; x < W; x++) {
    const col = [];
    let start = -1;
    for (let y = 0; y < H; y++) {
      const s = grid[y * W + x];
      if (s && start < 0) start = y;
      if (!s && start >= 0) { col.push(start, y); start = -1; }
    }
    if (start >= 0) col.push(start, H);
    cols.push(col);
  }
  return cols;
}

// ---------- rooms ----------
const rooms = new Map();
function makeCode() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += L[Math.floor(Math.random() * L.length)];
    if (!rooms.has(c)) return c;
  }
}
function send(ws, o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }
function bcast(r, o) { const s = JSON.stringify(o); for (const p of r.players) if (p.ws && p.ws.readyState === 1) p.ws.send(s); }
function clean(s, n) { return String(s || '').replace(/[^\w \-.!?']/g, '').trim().slice(0, n); }
function sideOf(v) { const s = String(v == null ? '' : v).toLowerCase(); return s === 'rebel' || s === 'loyal' ? s : 'loyal'; }   // cosmetic allegiance; unknown -> loyal

function lobbyInfo(r) {
  return { t: 'room', code: r.code, host: r.host, state: r.state, map: r.mapPick || 'random', players: r.players.map(p => ({ id: p.id, name: p.name, color: p.color, doctrine: p.doctrine, side: sideOf(p.side) })) };
}
function pickColor(r, want, selfId) {
  const used = new Set(r.players.filter(p => p.id !== selfId).map(p => p.color));
  if (COLORS.includes(want) && !used.has(want)) return want;
  return COLORS.find(c => !used.has(c));
}

// ---------- game ----------
function solid(r, x, y) {
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || x >= W || y < 0) return false;
  if (y >= H) return false;
  return r.grid[y * W + x] === 1;
}
function canStand(r, x, y) {
  for (let yy = y - 26; yy < y; yy += 4) {
    if (solid(r, x - 6, yy) || solid(r, x, yy) || solid(r, x + 6, yy)) return false;
  }
  return !(solid(r, x - 6, y - 1) || solid(r, x, y - 1) || solid(r, x + 6, y - 1));
}
function ev(r, o) { r.events.push(o); }
function fillSnow(r, x, y, w, h) {   // packed-snow block; client applies the identical fill
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (xx >= 0 && xx < W && yy >= 0 && yy < H) r.grid[yy * W + xx] = 1;
  r.spansDirty = true;
  ev(r, { k: 'fill', x, y, w, h });
}

function startGame(r) {
  const n = r.players.length;
  r.sd = false;                                 // rematch: sudden death starts over with the new clock
  for (const p of r.players) p.tauntAt = 0;     // rematch: r.time restarts at 0, old cooldowns would block taunts
  r.seed = Math.floor(Math.random() * 1e9);
  const forced = process.env.JS_MAP;
  r.mapName = (forced && MAPS.includes(forced)) ? forced : (r.mapPick && MAPS.includes(r.mapPick) ? r.mapPick : MAPS[Math.floor(Math.random() * MAPS.length)]);
  const T = genTerrain(r.seed, 0, r.mapName);
  r.grid = T.grid; r.bridges = T.bridges; r.islands = T.islands; r.spawnX = T.spawn;
  r.water = WATER;
  r.spans = spansOf(r.grid); r.spansDirty = false;
  r.squads = r.players.map((p, i) => {
    const d = DOCT[p.doctrine] || DOCT.tinsel;
    const names = NAMES.slice().sort(() => Math.random() - 0.5).slice(0, 3);
    return {
      pid: p.id, name: p.name, color: p.color, doctrine: p.doctrine, side: sideOf(p.side), ptr: 0,
      ammo: Object.assign({ shotgun: 4, airstrike: d.strikes, flask: 2, teleport: d.teleports, grenade: 3, drones: 1, mortar: d.mortars }, d.tool ? { [d.tool]: d.toolN } : {}),
      elves: names.map((nm, k) => ({
        id: i * 3 + k, sq: i, idx: k, name: (k === 0 ? 'Gen. ' : k === 1 ? 'Sgt. ' : 'Pvt. ') + nm,
        x: 0, y: 0, vx: 0, vy: 0, hp: d.hp, maxhp: d.hp, alive: true, face: i % 2 ? -1 : 1,
        aim: 30, air: true, peakY: 0, jumps: 0, say: '', sayUntil: 0, sayCool: 0, weapon: 'rifle', pow: 0,
      })),
    };
  });
  // spawns: one cluster of 3 per squad, on open-sky ground (never in caves), squads kept far apart
  const cand = [];
  const span = (x, y) => {          // walkable extent of the platform under (x, y)
    const ext = [x, x];
    [-1, 1].forEach((dir, k) => {
      let cx = x, cy = y;
      for (let n = 0; n < 90; n++) {
        const nx = cx + dir * 4; let ok = false;
        for (const d of [0, -1, 1, -2, 2, -3, 3, -4, 4, -6, 6, -8, 8]) if (canStand(r, nx, cy + d) && !canStand(r, nx, cy + d + 1)) { cx = nx; cy += d; ok = true; break; }
        if (!ok) break;
      }
      ext[k] = cx;
    });
    return ext;
  };
  const why = { nosurf: 0, water: 0, deep: 0, stand: 0, ok: 0 };
  for (let x = 40; x <= W - 40; x += 20) {
    let y = 0; while (y < H && !solid(r, x, y)) y++;
    if (y >= H) { why.nosurf++; continue; }
    if (y >= r.water - 90) { why.water++; continue; }
    let deep = true; for (let k = 6; k <= 36; k += 10) if (!solid(r, x, y + k)) { deep = false; break; }
    let thin = true; for (let k = 6; k <= 16; k += 10) if (!solid(r, x, y + k)) { thin = false; break; }
    if (!thin) { why.deep++; continue; }
    let fy = y; for (let k = 0; k < 14 && !canStand(r, x, fy); k++) fy--;
    if (!canStand(r, x, fy)) { why.stand++; continue; }
    y = fy; why.ok++;
    const ext = span(x, y);
    cand.push({ x, y, lo: ext[0], hi: ext[1], w: ext[1] - ext[0], thick: deep });
  }
  // each squad gets its own slice of the map width; its three elves are spread across that slice
  if (process.env.JS_DEBUG) console.log('cand reasons', JSON.stringify(why));
  const ALL = cand.filter(c => c.w >= 90), THICK = ALL.filter(c => c.thick);
  let SOLO = THICK;
  const pickTriple = (pool, placed, minEnemy, minGap, maxSpan) => {
    if (pool.length < 3) return null;
    let best = null;
    for (let att = 0; att < 400; att++) {
      const t = [0, 0, 0].map(() => pool[Math.floor(Math.random() * pool.length)]);
      if (new Set(t).size < 3) continue;
      const xs = t.map(q => q.x).sort((p, q) => p - q), gap = Math.min(xs[1] - xs[0], xs[2] - xs[1]);
      if (gap < minGap || (maxSpan && xs[2] - xs[0] > maxSpan)) continue;
      let md = 1e9; for (const q of t) for (const o of placed) md = Math.min(md, Math.hypot(q.x - o.x, q.y - o.y));
      if (md < minEnemy) continue;
      const score = (xs[2] - xs[0]) + gap * 0.5 + Math.random() * 60;
      if (!best || score > best.score) best = { t, score };
    }
    return best && best.t;
  };
  const placeAll = (minEnemy, minGap, widen) => {
    const groups = [], placed = [];
    for (let i = 0; i < n; i++) {
      const lo = 40 + (W - 80) * i / n, hi = 40 + (W - 80) * (i + 1) / n;
      const g = pickTriple(SOLO.filter(c => c.x >= lo - widen && c.x <= hi + widen && !placed.includes(c)), placed, minEnemy, minGap);
      if (!g) return null;
      g.sort((p, q) => p.x - q.x); groups.push(g); placed.push(...g);
    }
    return groups;
  };
  const placeGlobal = (minEnemy, minGap) => {   // 3-4 players: search whole-map layouts, keep the widest one
    let best = null;
    for (let rs = 0; rs < 80; rs++) {
      const placed = [], groups = []; let ok = true;
      for (let i = 0; i < n && ok; i++) {
        const g = pickTriple(SOLO.filter(c => !placed.includes(c)), placed, minEnemy, minGap, 360);
        if (!g) { ok = false; break; }
        g.sort((p, q) => p.x - q.x); groups.push(g); placed.push(...g);
      }
      if (!ok) continue;
      const xs = placed.map(c => c.x), cov = Math.max(...xs) - Math.min(...xs);
      if (!best || cov > best.cov) best = { groups, cov };
    }
    return best && best.groups.sort((p, q) => p[0].x - q[0].x);
  };
  let found = null;
  for (const pool of [THICK, ALL]) {   // solid ground first; thin floating ledges only if there is no other way
    SOLO = pool;
    if (n >= 3) for (const [me, mg] of [[300, 100], [240, 80], [200, 60], [170, 45], [140, 35], [110, 30]]) { found = placeGlobal(me, mg); if (found) break; }
    if (!found) for (const [me, mg] of [[380, 120], [300, 100], [240, 80], [200, 60], [170, 45]]) { for (const wd of [0, 100, 220, 400]) { found = placeAll(me, mg, wd); if (found) break; } if (found) break; }
    if (found) break;
  }
  if (!found && process.env.JS_DEBUG) console.log('SPAWN FALLBACK', r.mapName, n, 'pools', Array.from({ length: n }, (_, i) => SOLO.filter(c => c.x >= 40 + (W - 80) * i / n && c.x <= 40 + (W - 80) * (i + 1) / n).length), 'cand', cand.length, 'solo', SOLO.length);
  if (!found) {   // last resort: spread the open ground we do have evenly left-to-right, three per squad
    const pool = (SOLO.length >= 3 * n ? SOLO : cand).slice().sort((p, q) => p.x - q.x), pick = [];
    if (pool.length >= 3 * n) { for (let i = 0; i < 3 * n; i++) pick.push(pool[Math.min(pool.length - 1, Math.round((i + 0.5) * pool.length / (3 * n) - 0.5))]); found = []; for (let i = 0; i < n; i++) found.push(pick.slice(i * 3, i * 3 + 3)); }
  }
  const order = r.squads.map((_, i) => i).sort(() => Math.random() - 0.5);   // which squad gets which slice
  let sqi = 0;
  for (const si of order) for (let k = 0; k < 3; k++) {
    const e = r.squads[si].elves[k];
    const c = found ? found[sqi][k] : { x: 200 + sqi * 400 + k * 70, y: 400 };
    e.x = c.x; e.y = c.y; e.peakY = c.y; e.air = false; e.face = c.x < W / 2 ? 1 : -1;
    if (!found) { let yy = 0; while (yy < H && !solid(r, e.x, yy)) yy++; e.y = e.peakY = yy; }
    if (k === 2) sqi++;
  }
  r.state = 'playing'; r.phase = 'resolve'; r.resolveT = 0.5; r.time = 0; r.timers = [];
  r.proj = []; r.sleigh = null; r.sqCur = -1; r.turn = null; r.winner = null; r.wind = 0;
  r.fired = false; r.shotLock = null; r.shotsLeft = 2; r.inp = { l: 0, r: 0 }; r.events = []; r.craters = 0; r.pid = 0; r.tool = {}; r.walkLeft = 0; r.walkMax = 1; r.pickGrace = 0; r.crates = []; r.cid = 0; r.water = WATER; r.turnCount = 0; r.enemyHit = false;
  bcast(r, startMsg(r, r.spans));
}

function startMsg(r, spans) {
  return {
    t: 'start', W, H, WATER, water: r.water, map: r.mapName, seed: r.seed, spans, bridges: r.bridges,
    squads: r.squads.map(q => ({ name: q.name, color: q.color, doctrine: q.doctrine, side: sideOf(q.side), pid: q.pid, elves: q.elves.map(e => ({ id: e.id, name: e.name })) })),
  };
}
function roomSpans(r) {   // rejoin used to rescan all 1.44M cells; only redo it when terrain changed
  if (!r.spans || r.spansDirty) { r.spans = spansOf(r.grid); r.spansDirty = false; }
  return r.spans;
}
const allElves = r => r.squads.flatMap(s => s.elves);
const activeElf = r => (r.turn ? r.squads[r.turn.sq].elves[r.turn.idx] : null);
const officerAlive = sq => sq.elves[0].alive;

function say(e, text, ms, now) { e.say = text; e.sayUntil = now + ms / 1000; }   // now is sim seconds, ms is milliseconds
function osay(r, sq, key, force) {
  const off = sq.elves[0];
  if (!off.alive) return;
  if (force ? r.time < (off.sayHard || 0) : r.time < off.sayCool) return;
  off.sayCool = r.time + 3.4; off.sayHard = r.time + 0.8;
  const pool = LINES[key]; let t;
  for (let k = 0; k < 4; k++) { t = pool[Math.floor(Math.random() * pool.length)]; if (t !== off.lastLine) break; }
  off.lastLine = t; say(off, t, 1800, r.time);
}
const attackerSq = r => (r.turn ? r.turn.sq : -1);

function kill(r, e, cause) {
  if (!e.alive) return;
  e.alive = false; e.hp = 0;
  const sq = r.squads[e.sq], asq = attackerSq(r);
  ev(r, { k: cause === 'water' ? 'splash' : 'die', x: e.x, y: Math.min(e.y, r.water), id: e.id });
  if (cause === 'water') ev(r, { k: 'die', x: e.x, y: r.water, id: e.id, water: 1 });
  if (cause === 'afk' || cause === 'left') return;
  if (e.idx === 0) ev(r, { k: 'last', x: e.x, y: e.y, text: LINES.last[Math.floor(Math.random() * LINES.last.length)] });
  else osay(r, sq, cause === 'water' ? 'water' : 'died', true);
  if (asq >= 0 && asq !== e.sq) osay(r, r.squads[asq], 'kill', true);
}
function hurt(r, e, n, kx, ky, why) {
  if (!e.alive) return;
  const d = DOCT[r.squads[e.sq].doctrine];
  n = Math.max(1, Math.round(n));
  e.hp -= n;
  ev(r, { k: 'dmg', id: e.id, n, x: e.x, y: e.y - 34 });
  if (kx || ky) {
    e.vx += kx * d.kbIn; e.vy += ky * d.kbIn;
    if (ky < 0 || Math.abs(kx) > 0) { e.vy = Math.min(e.vy, e.vy); }
    if (e.vy < 0) { e.air = true; e.peakY = Math.min(e.peakY, e.y); }
  }
  if (e.hp <= 0) kill(r, e, 'hp');
  else {
    const asq = attackerSq(r), act = activeElf(r);
    if (why === 'fall') osay(r, r.squads[e.sq], 'fall', true);
    else if (asq >= 0 && e.sq !== asq) { r.enemyHit = true; if (n >= 8) osay(r, r.squads[asq], 'hit', true); }
    else if (asq >= 0 && e.sq === asq && act && e !== act) osay(r, r.squads[e.sq], 'friendly', true);
    else if (n >= 15) osay(r, r.squads[e.sq], 'hurt', true);
    if (e.hp <= 25 && !e.lowSaid) { e.lowSaid = true; say(e, 'I\'M TOO MERRY TO DIE!', 1800, r.time); }
  }
}
function crater(r, x, y, rad, big, fx) {
  x = Math.round(x); y = Math.round(y);
  carve(r.grid, x, y, rad);
  r.spansDirty = true;
  ev(r, { k: big ? 'boom' : 'crater', x, y, r: rad, fx });
}
function explode(r, x, y, cr, dr, maxDmg, kb, mult) {
  crater(r, x, y, cr, true);
  for (const e of allElves(r)) {
    if (!e.alive) continue;
    const cx = e.x, cy = e.y - 14;
    const dx = cx - x, dy = cy - y, d = Math.hypot(dx, dy);
    if (d >= dr) continue;
    const f = 1 - d / dr;
    const nx = d > 0.01 ? dx / d : 0, ny = d > 0.01 ? dy / d : -1;
    const spd = kb * f;
    hurt(r, e, maxDmg * f * mult, nx * spd, ny * spd - spd * 0.45);
  }
}

function hitElf(r, x, y, skipId) {
  for (const e of allElves(r)) {
    if (!e.alive || e.id === skipId) continue;
    if (Math.abs(x - e.x) < 10 && y > e.y - 46 && y < e.y + 2) return e;
  }
  return null;
}

function spawnBullet(r, kind, x, y, ang, speed, o) {
  r.proj.push(Object.assign({ id: ++r.pid, k: kind, x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, age: 0, dist: 0, maxDist: 2400, owner: -1, dmg: 10, kb: 100, cr: 6, mult: 1 }, o));
}

function doFire(r, m) {
  if (r.phase !== 'turn') return;
  const e = activeElf(r); if (!e || !e.alive) return;
  const sq = r.squads[e.sq], dc = DOCT[sq.doctrine];
  let w = m.w;
  if (!WEAPONS.includes(w)) return;
  if (r.shotLock) w = r.shotLock;
  const ammo = sq.ammo;
  if (w === 'shotgun' && ammo.shotgun <= 0) return;
  if (w === 'airstrike' && (ammo.airstrike <= 0 || !officerAlive(sq))) return;
  if (w === 'flask' && ammo.flask <= 0) return;
  if (w === 'teleport' && ammo.teleport <= 0) return;
  if (w === 'mortar' && ammo.mortar <= 0) return;
  if (w === 'grenade' && ammo.grenade <= 0) return;
  if (w === 'drones' && ammo.drones <= 0) return;
  if ((w === 'grapple' || w === 'wall' || w === 'dash') && ((ammo[w] | 0) <= 0 || (r.tool[w] | 0) >= (w === 'grapple' ? 2 : 1))) return;
  e.weapon = w;
  const aimRad = (Math.max(-85, Math.min(85, e.aim)) * Math.PI) / 180;
  const ang = e.face > 0 ? -aimRad : Math.PI + aimRad;
  const hc = dc === DOCT.command && officerAlive(sq);
  const ox = e.x, oy = e.y - 18; // shoulder pivot; muzzle is cosmetic
  const p = Math.max(0, Math.min(1, +m.p || 0));
  let endsTurn = true;
  r.touched = true; sq.afk = 0;
  osay(r, sq, { airstrike: 'airstrike', flask: 'flask', teleport: 'tele', grenade: 'nade', drones: 'drones', grapple: 'tool', wall: 'tool', dash: 'tool' }[w] || 'fire', true);

  if (w === 'rifle') {
    spawnBullet(r, 'mint', ox, oy, ang, 1500, { owner: e.id, dmg: 28, kb: 380, cr: 9, fx: 'mint', fall: [450, 1400, 0.6] });
    ev(r, { k: 'shot', w, x: e.x, y: e.y - 18, a: ang, f: e.face, id: e.id });
  } else if (w === 'pistol') {
    const spread = hc ? 0.03 : 0.05;
    for (let i = 0; i < 3; i++) {
      r.timers.push({ at: r.time + i * 0.14, fn: () => {
        if (!e.alive) return;
        const a = ang + (Math.random() - 0.5) * spread;
        spawnBullet(r, 'bullet', e.x, e.y - 18, a, 1300, { owner: e.id, dmg: 11, kb: 150, cr: 5, fall: [200, 800, 0.45] });
        ev(r, { k: 'shot', w, x: e.x, y: e.y - 18, a: ang, f: e.face, id: e.id });
      } });
    }
  } else if (w === 'shotgun') {
    ammo.shotgun--; r.shotsLeft--;
    const spread = hc ? 0.18 : 0.24;
    for (let i = 0; i < 5; i++) {
      const a = ang + (i - 2) * (spread / 2) + (Math.random() - 0.5) * 0.04;
      spawnBullet(r, 'pellet', ox, oy, a, 1200, { owner: e.id, dmg: 9 * dc.out, kb: 100 * dc.out, cr: 6, maxDist: 300, fx: 'nut', fall: [0, 300, 0.4] });
    }
    ev(r, { k: 'shot', w, x: e.x, y: e.y - 18, a: ang, f: e.face, id: e.id });
    // recoil
    e.vx -= Math.cos(ang) * 60;
    if (r.shotsLeft > 0 && ammo.shotgun > 0) { r.shotLock = 'shotgun'; endsTurn = false; } else r.shotLock = null;
  } else if (w === 'mortar') {
    ammo.mortar--;
    const v = (150 + p * 900) * (hc ? 1.1 : 1);
    spawnBullet(r, 'mortar', ox, oy, ang, v, { owner: e.id, big: dc.heavyShell ? 1 : 0 });
    ev(r, { k: 'shot', w, x: e.x, y: e.y - 18, a: ang, f: e.face, id: e.id });
  } else if (w === 'teleport') {
    ammo.teleport--;
    spawnBullet(r, 'snow', ox, oy, ang, (150 + p * 800) * (hc ? 1.1 : 1), { owner: e.id, px: e.x, py: e.y - 2 });
    ev(r, { k: 'shot', w, x: e.x, y: e.y - 18, a: ang, f: e.face, id: e.id });
    endsTurn = false;
  } else if (w === 'uppercut') {
    ev(r, { k: 'punch', x: e.x, y: e.y, f: e.face, id: e.id });
    for (const t of allElves(r)) {
      if (!t.alive || t === e) continue;
      const dx = (t.x - e.x) * e.face, dy = t.y - e.y;
      if (dx > -8 && dx < 44 && Math.abs(dy) < 32) {
        hurt(r, t, 20 * dc.out, e.face * 260 * dc.out, -720 * dc.out);
      }
    }
    e.vy = -120; e.air = true;
  } else if (w === 'flask') {
    ammo.flask--;
    e.hp = Math.min(e.maxhp, e.hp + 40);
    e.lowSaid = false;
    ev(r, { k: 'heal', id: e.id, x: e.x, y: e.y - 34 });
  } else if (w === 'grenade') {
    ammo.grenade--;
    spawnBullet(r, 'nade', ox, oy, ang, 120 + p * 700, { owner: e.id, fuse: 3, maxDist: 1e9 });
    ev(r, { k: 'shot', w, x: e.x, y: e.y - 18, a: ang, f: e.face, id: e.id });
  } else if (w === 'drones') {
    ammo.drones--;
    let tx = Math.max(0, Math.min(W, +m.x || e.x + e.face * 300)), ty = Math.max(40, Math.min(H, +m.y || e.y - 40));
    const dd = Math.hypot(tx - ox, ty - oy); if (dd > 650) { tx = ox + (tx - ox) * 650 / dd; ty = oy + (ty - oy) * 650 / dd; }
    const base = Math.atan2(ty - oy, tx - ox);
    for (let i = 0; i < 5; i++) spawnBullet(r, 'drone', ox + (i - 2) * 6, oy - 26, base + (i - 2) * 0.28, 240, { owner: e.id, sq: e.sq, tx: tx + (i - 2) * 22, ty: ty + (i % 2 ? -16 : 12), phase: 0, life: 7, maxDist: 1e9 });
    ev(r, { k: 'bells2', x: e.x, y: e.y - 20 });
  } else if (w === 'grapple') {
    let hx = ox, hy = oy, hit = false;
    for (let d = 12; d <= 420; d += 3) { const x = ox + Math.cos(ang) * d, y = oy + Math.sin(ang) * d; if (x < 0 || x > W || y < 0) break; if (solid(r, x, y)) { hit = true; break; } hx = x; hy = y; }
    ev(r, { k: 'grap', id: e.id, x1: ox, y1: oy, x2: hx, y2: hy, hit: hit ? 1 : 0 });
    if (hit) { ammo.grapple--; r.tool.grapple = (r.tool.grapple | 0) + 1; e.grap = { tx: hx, ty: hy, t: 0, dir: Math.cos(ang) >= 0 ? 1 : -1 }; }
    endsTurn = false;
  } else if (w === 'wall') {
    const wx = Math.round(e.x + e.face * 28), y0 = Math.round(e.y) - 34;
    let gy = -1; if (!solid(r, wx, y0)) for (let y = y0; y < Math.round(e.y) + 60; y++) if (solid(r, wx, y)) { gy = y; break; }
    const blocked = gy < 0 || allElves(r).some(t => t.alive && Math.abs(t.x - wx) < 18 && t.y > gy - 60 && t.y - 46 < gy);
    if (blocked) say(e, 'NO ROOM, SOLDIER!', 1500, r.time);
    else { ammo.wall--; r.tool.wall = 1; fillSnow(r, wx - 9, gy - 58, 18, 58); }
    endsTurn = false;
  } else if (w === 'dash') {
    ammo.dash--; r.tool.dash = 1; e.dash = { t: 0.3, dir: e.face, hit: {} };
    ev(r, { k: 'dash', id: e.id, x: e.x, y: e.y, f: e.face });
    endsTurn = false;
  } else if (w === 'airstrike') {
    ammo.airstrike--;
    const tx = Math.max(60, Math.min(W - 60, +m.x || e.x));
    const dir = Math.random() < 0.5 ? 1 : -1;
    const sp = hc ? 40 : 92, nn = hc ? 3 : 2;   // High Command with a live officer: 7 bombs, tight pattern
    const drops = [];
    for (let i = -nn; i <= nn; i++) drops.push(tx + i * sp);
    if (dir < 0) drops.reverse();
    r.sleigh = { x: dir > 0 ? -260 : W + 260, y: 150, d: dir, speed: 700, drops, n: 0, hc, side: sideOf(sq.side) };
    ev(r, { k: 'bells', sq: e.sq, side: sideOf(sq.side) });
  }
  if (endsTurn) { r.fired = true; r.phase = 'retreat'; r.retreat = RETREAT_TIME; r.shotLock = null; }
}

function stepGrapple(r, e) {
  const g = e.grap; g.t += DT;
  const tx = g.tx, ty = g.ty + 18, dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
  const end = () => { e.grap = null; e.vy = -380; e.vx = g.dir * 160; e.air = true; e.peakY = e.y; e.ctl = true; e.mantle = { dir: g.dir, t: 0.7 }; };
  if (d < 10 || g.t > 1.0) return end();
  const s = Math.min(9, d), ux = dx / d * s, uy = dy / d * s;
  if (canStand(r, e.x + ux, e.y + uy)) { e.x += ux; e.y += uy; }
  else if (canStand(r, e.x + ux, e.y)) e.x += ux;
  else if (canStand(r, e.x, e.y + uy)) e.y += uy;
  else return end();
  e.vx = 0; e.vy = 0; e.air = true; e.peakY = e.y; e.wasG = false;
}
function stepElf(r, e, walk) {
  const sq = r.squads[e.sq], dc = DOCT[sq.doctrine];
  const speed = 100 * dc.speed;
  if (e.grap && e.alive) { stepGrapple(r, e); return; }
  let onGround = e.vy >= 0 && !canStand(r, e.x, e.y + 1);
  // walking down a slope: snap to the ground instead of flickering into "airborne"
  if (!onGround && e.vy >= 0 && e.wasG) {
    for (let d = 2; d <= 8; d++) if (!canStand(r, e.x, e.y + d)) { e.y += d - 1; onGround = true; break; }
  }
  if (onGround) {
    if (e.air) {
      const drop = e.y - e.peakY;
      if (drop > 180) hurt(r, e, Math.min(45, 5 + (drop - 180) * 0.1), 0, 0, 'fall');
      e.air = false;
    }
    e.vy = 0; e.peakY = e.y; e.jumps = 0; e.coyote = 0.12; e.ctl = false;
  } else {
    e.coyote = Math.max(0, (e.coyote || 0) - DT);
    if (!e.air) { e.air = true; e.peakY = e.y; }
  }
  e.wasG = onGround;
  if (!e.alive) return;
  if (e.dash) {
    const D = e.dash; D.t -= DT; e.vx = D.dir * 620;
    for (const t of allElves(r)) if (t.alive && t.sq !== e.sq && !D.hit[t.id] && Math.abs(t.x - e.x) < 20 && Math.abs(t.y - e.y) < 34) {
      D.hit[t.id] = 1; hurt(r, t, 14 * dc.out, D.dir * 220 * dc.out, -260 * dc.out); ev(r, { k: 'punch', x: e.x, y: e.y, f: D.dir, id: e.id });
    }
    if (D.t <= 0) { e.vx = D.dir * 80; e.dash = null; }
  }
  if (e.mantle) { e.mantle.t -= DT; if (!onGround) e.vx = e.mantle.dir * 140; if (e.mantle.t <= 0 || (onGround && e.mantle.t < 0.6)) e.mantle = null; }   // lets a grapple hop carry over a ledge lip
  if (walk) e.face = walk;
  if (onGround && !e.dash) { e.vx *= 0.88; if (Math.abs(e.vx) < 6) e.vx = 0; }
  else if (e.ctl && walk) e.vx += (walk * speed * 0.9 - e.vx) * Math.min(1, 5 * DT); // air steering after our own jump
  const dx = (e.vx + (onGround ? walk * speed : 0)) * DT;
  const n = Math.ceil(Math.abs(dx)), st = n ? dx / n : 0;
  const maxStep = onGround ? 6 : 8;
  for (let i = 0; i < n; i++) {
    const nx = e.x + st;
    if (canStand(r, nx, e.y)) e.x = nx;
    else {
      let ok = false;
      for (let k = 1; k <= maxStep; k++) if (canStand(r, nx, e.y - k)) { e.x = nx; e.y -= k; ok = true; break; }
      if (!ok) { e.vx = 0; break; }
    }
  }
  if (!onGround) {
    e.vy += GRAV * DT;
    const m = Math.ceil(Math.abs(e.vy * DT)), sy = m ? (e.vy * DT) / m : 0;
    for (let i = 0; i < m; i++) {
      const ny = e.y + sy;
      if (canStand(r, e.x, ny)) e.y = ny;
      else { if (e.vy > 0) { e.vy = 0; e.y = Math.floor(e.y); } else e.vy = 0; break; }
    }
    if (e.air) e.peakY = Math.min(e.peakY, e.y);
  }
  if (e.y > r.water) kill(r, e, 'water');
  else if (e.x < -40 || e.x > W + 40) kill(r, e, 'out');
}

function stepNade(r, p) {
  p.fuse -= DT; p.vy += 700 * DT;
  const steps = Math.max(1, Math.ceil(Math.hypot(p.vx, p.vy) * DT / 2));
  const sx = p.vx * DT / steps, sy = p.vy * DT / steps;
  for (let i = 0; i < steps; i++) {
    const nx = p.x + sx, ny = p.y + sy;
    if (!solid(r, nx, ny)) { p.x = nx; p.y = ny; continue; }
    let ax = 0, ay = 0, c = 0;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (!solid(r, nx + dx, ny + dy)) { ax += dx; ay += dy; c++; }
    let l = Math.hypot(ax, ay);
    if (!c || l < 0.01) { ax = 0; ay = -1; l = 1; }
    ax /= l; ay /= l;
    const vn = p.vx * ax + p.vy * ay;
    if (vn < 0) {
      const tx = p.vx - vn * ax, ty = p.vy - vn * ay, rest = -vn < 60;
      const fr = rest ? 0.9 : 0.82, bn = rest ? 0 : -vn * 0.5;
      p.vx = tx * fr + ax * bn; p.vy = ty * fr + ay * bn;
      if (-vn > 90) ev(r, { k: 'bounce', x: p.x, y: p.y });
    }
    if (solid(r, p.x, p.y)) { p.x += ax * 2; p.y += ay * 2; }
    break;
  }
  if (p.y > r.water && !solid(r, p.x, p.y)) { ev(r, { k: 'splash', x: p.x, y: r.water }); p.dead = true; return; }
  if (p.x < -120 || p.x > W + 120) { p.dead = true; return; }
  if (p.fuse <= 0) { p.dead = true; explode(r, p.x, p.y, 44, 84, 50, 650, 1); }
}
function stepDrone(r, p) {
  p.life -= DT;
  if (p.life <= 0) { ev(r, { k: 'pop', x: p.x, y: p.y }); p.dead = true; return; }
  let tx = p.tx, ty = p.ty;
  if (p.phase === 0 && (Math.hypot(tx - p.x, ty - p.y) < 36 || p.age > 1.8)) p.phase = 1;
  if (p.phase === 1) {
    let best = null, bd = 1e9;
    for (const e of allElves(r)) if (e.alive && e.sq !== p.sq) { const d = Math.hypot(e.x - p.x, e.y - 18 - p.y); if (d < bd) { bd = d; best = e; } }
    if (best && bd < 700) { tx = best.x; ty = best.y - 18; } else { tx = p.tx; ty = p.ty; }
  }
  let want = Math.atan2(ty - p.y, tx - p.x);
  const cur = Math.atan2(p.vy, p.vx);
  // look ahead: if terrain blocks the way, climb over it (this is what lets drones beat cover)
  let blocked = 0;
  if (p.age > 0.3) for (const d of [18, 36, 60]) if (solid(r, p.x + Math.cos(cur) * d, p.y + Math.sin(cur) * d)) { blocked = d; break; }
  if (blocked) want = -Math.PI / 2 + (Math.cos(want) >= 0 ? 0.35 : -0.35);
  let da = want - cur; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
  const turn = (blocked ? 5 : (p.phase ? 3.4 : 2.4)) * DT, na = cur + Math.max(-turn, Math.min(turn, da));
  p.vx = Math.cos(na) * 290; p.vy = Math.sin(na) * 290; p.x += p.vx * DT; p.y += p.vy * DT;
  if (p.y > r.water) { ev(r, { k: 'splash', x: p.x, y: r.water }); p.dead = true; return; }
  if (p.x < -120 || p.x > W + 120 || p.y < -300) { p.dead = true; return; }
  if (p.age > 0.3 && solid(r, p.x, p.y)) { ev(r, { k: 'pop', x: p.x, y: p.y }); p.dead = true; return; }
  for (const e of allElves(r)) if (e.alive && e.sq !== p.sq && Math.abs(p.x - e.x) < 12 && p.y > e.y - 42 && p.y < e.y + 4) {
    hurt(r, e, 8, Math.cos(na) * 170, -130); ev(r, { k: 'pop', x: p.x, y: p.y, hit: 1 }); p.dead = true; return;
  }
}
function fallF(p) { if (!p.fall) return 1; const [s0, e0, mn] = p.fall; const t = Math.max(0, Math.min(1, (p.dist - s0) / (e0 - s0))); return 1 - (1 - mn) * t; }
function stepProj(r) {
  const out = [];
  for (const p of r.proj) {
    if (p.dead) continue;
    p.age += DT;
    if (p.k === 'nade') { stepNade(r, p); if (!p.dead) out.push(p); continue; }
    if (p.k === 'drone') { stepDrone(r, p); if (!p.dead) out.push(p); continue; }
    let alive = true;
    if (p.k === 'mortar' || p.k === 'snow') { p.vx += r.wind * 15 * DT; p.vy += SHELL_GRAV * DT; }
    if (p.k === 'gift') p.vy += 700 * DT;
    const dist = Math.hypot(p.vx, p.vy) * DT;
    const n = Math.max(1, Math.ceil(dist / 3));
    const sx = (p.vx * DT) / n, sy = (p.vy * DT) / n;
    const shot = p.k === 'bullet' || p.k === 'pellet' || p.k === 'mint';
    for (let i = 0; i < n && alive; i++) {
      if (p.k === 'snow') { p.pfx = p.x; p.pfy = p.y; }
      p.x += sx; p.y += sy; p.dist += Math.hypot(sx, sy);
      if (p.x < -150 || p.x > W + 150 || p.y > H + 50 || (p.y < -1500)) { alive = false; break; }
      if (p.dist > p.maxDist) { alive = false; break; }
      const inWater = p.y > r.water && !solid(r, p.x, p.y);
      if (inWater) { ev(r, { k: 'splash', x: p.x, y: r.water }); alive = false; break; }
      if (shot) {
        const osq = Math.floor(p.owner / 3); let dh = null;
        for (const d of r.proj) if (d.k === 'drone' && !d.dead && d.sq !== osq && Math.abs(d.x - p.x) < 9 && Math.abs(d.y - p.y) < 9) { dh = d; break; }
        if (dh) { dh.dead = true; ev(r, { k: 'pop', x: dh.x, y: dh.y }); alive = false; break; }
      }
      const hit = hitElf(r, p.x, p.y, p.owner);
      const ground = solid(r, p.x, p.y);
      if (ground || (hit && !(p.age < 0.15 && hit.id === p.owner))) {
        alive = false;
        if (shot) {
          if (hit) {
            const l = Math.hypot(p.vx, p.vy) || 1;
            const ff = fallF(p);
            hurt(r, hit, p.dmg * ff, (p.vx / l) * p.kb * ff, (p.vy / l) * p.kb * ff * 0.5 - (p.kb > 250 ? 120 : 30) * ff);
            ev(r, { k: 'hit', x: p.x, y: p.y, fx: p.fx });
          } else crater(r, p.x, p.y, p.cr, false, p.fx);
        } else if (p.k === 'mortar') { if (p.big) explode(r, p.x, p.y, 58, 98, 56, 880, 1); else explode(r, p.x, p.y, 50, 85, 45, 800, 1); }
        else if (p.k === 'gift') explode(r, p.x, p.y, 38, 70, 35 * (p.hc ? 1.25 : 1), 520, 1);
        else if (p.k === 'snow') {
          const own = allElves(r)[p.owner];
          ev(r, { k: 'snowpop', x: p.x, y: p.y });
          if (own && own.alive) {
            let tx = p.pfx !== undefined ? p.pfx : p.x, ty = p.pfy !== undefined ? p.pfy : p.y;
            tx = Math.max(10, Math.min(W - 10, tx));
            let tries = 0; while (!canStand(r, tx, ty) && tries++ < 60) ty -= 1;
            if (canStand(r, tx, ty)) {
              ev(r, { k: 'tp', x: own.x, y: own.y - 14, x2: tx, y2: ty - 14 });
              own.x = tx; own.y = ty; own.vx = 0; own.vy = 0; own.air = true; own.peakY = ty;
            }
          }
        }
        break;
      }
    }
    if (alive) out.push(p);
  }
  r.proj = out.filter(q => !q.dead);
}

function stepSleigh(r) {
  const s = r.sleigh; if (!s) return;
  s.x += s.d * s.speed * DT;
  while (s.n < s.drops.length && (s.d > 0 ? s.x >= s.drops[s.n] : s.x <= s.drops[s.n])) {
    r.proj.push({ id: ++r.pid, k: 'gift', x: s.drops[s.n], y: 175, vx: 0, vy: 0, age: 0, dist: 0, maxDist: 4000, owner: -1, hc: s.hc, mult: 1 });
    ev(r, { k: 'drop', x: s.drops[s.n] });
    s.n++;
  }
  if (s.x < -400 || s.x > W + 400) r.sleigh = null;
}

function squadAlive(sq) { return sq.elves.some(e => e.alive); }

function spawnCrate(r) {
  let lo = 110, hi = W - 110;
  const live = r.squads.filter(squadAlive);
  if (live.length >= 2) {   // comeback: drops land nearer the squad that is clearly behind on HP
    const hp = q => q.elves.reduce((a, e) => a + (e.alive ? e.hp : 0), 0), sorted = live.slice().sort((p, q) => hp(p) - hp(q));
    if (hp(sorted[0]) < hp(sorted[sorted.length - 1]) * 0.6) {
      const xs = sorted[0].elves.filter(e => e.alive).map(e => e.x), cx = xs.reduce((p, q) => p + q, 0) / xs.length;
      lo = Math.max(110, cx - 220); hi = Math.min(W - 110, cx + 220);
    }
  }
  for (let t = 0; t < 40; t++) {
    if (t === 20) { lo = 110; hi = W - 110; }
    const x = Math.floor(lo + Math.random() * Math.max(1, hi - lo));
    let y = 0; while (y < H && !solid(r, x, y)) y++;
    if (y >= r.water - 70) continue;
    r.crates.push({ id: ++r.cid, x, y: -30, vy: 0, kind: Math.random() < 0.4 ? 'hp' : 'ammo', landed: false });
    ev(r, { k: 'crate', x }); return;
  }
}
function stepCrates(r) {
  for (const c of r.crates) {
    const below = () => solid(r, c.x, c.y + 1) || solid(r, c.x - 6, c.y + 1) || solid(r, c.x + 6, c.y + 1);
    if (c.landed && !below()) c.landed = false;
    if (!c.landed) { c.vy = Math.min(110, c.vy + 200 * DT); c.y += c.vy * DT; if (c.y > 0 && below()) { c.landed = true; c.vy = 0; } }
    if (c.y > r.water) { c.dead = true; continue; }
    if (!c.landed) continue;
    for (const e of allElves(r)) {
      if (!e.alive || Math.abs(e.x - c.x) > 16 || c.y < e.y - 40 || c.y > e.y + 6) continue;
      const sq = r.squads[e.sq]; c.dead = true; let txt;
      if (c.kind === 'hp') { e.hp = Math.min(e.maxhp, e.hp + 30); e.lowSaid = false; txt = '+30 HP'; }
      else { const w = ['grenade', 'shotgun', 'drones', 'teleport', 'mortar'][Math.floor(Math.random() * 5)], n = (w === 'shotgun' || w === 'mortar') ? 2 : 1; sq.ammo[w] += n; txt = '+' + n + ' ' + { grenade: 'BAUBLE', shotgun: 'SHELLS', drones: 'DRONES', teleport: 'SNOWBALL', mortar: 'FRUITCAKE' }[w]; }
      ev(r, { k: 'pick', x: c.x, y: c.y - 20, txt, id: e.id }); break;
    }
  }
  if (r.crates.some(c => c.dead)) r.crates = r.crates.filter(c => !c.dead);
}
function nextTurn(r) {
  const n = r.squads.length;
  for (let k = 1; k <= n; k++) {
    const si = (r.sqCur + k + n) % n;
    const sq = r.squads[si];
    if (!squadAlive(sq)) continue;
    let idx = sq.ptr;
    for (let j = 0; j < 3; j++) { const c = (sq.ptr + j) % 3; if (sq.elves[c].alive) { idx = c; break; } }
    sq.ptr = (idx + 1) % 3;
    r.sqCur = si;
    r.turn = { sq: si, idx };
    r.phase = 'turn'; r.left = TURN_TIME; r.fired = false; r.shotLock = null; r.shotsLeft = 2;
    r.touched = false; r.enemyHit = false; r.turnCount++;
    r.tool = {}; r.walkMax = WALK_PX * DOCT[sq.doctrine].speed; r.walkLeft = r.walkMax; r.pickGrace = 0;
    if (r.turnCount % 2 === 0 && r.crates.length < 2) spawnCrate(r);
    r.wind = Math.round((Math.random() * 2 - 1) * 10);
    if (r.turnCount > SD_ROUNDS * r.squads.length) {
      if (!r.sd) { r.sd = true; ev(r, { k: 'sd' }); for (const q of r.squads) osay(r, q, 'sd', true); }
      r.water = Math.max(SD_MIN, r.water - SD_STEP); ev(r, { k: 'rise', wl: r.water });
    }
    const e = sq.elves[idx];
    e.weapon = 'rifle';
    ev(r, { k: 'turn', id: e.id, sq: si });
    if (idx === 0) osay(r, sq, 'own', true);
    return;
  }
}

function tickRoom(r) {
  r.time += DT;
  for (const t of r.timers.slice()) if (r.time >= t.at) { r.timers.splice(r.timers.indexOf(t), 1); t.fn(); }
  const act = activeElf(r);
  const canAct = act && act.alive && (r.phase === 'turn' || r.phase === 'retreat');
  for (const e of allElves(r)) {
    if (!e.alive) continue;
    let walk = 0;
    if (canAct && e === act) {
      walk = (r.inp.r ? 1 : 0) - (r.inp.l ? 1 : 0);
      if (walk && r.phase === 'turn' && r.walkLeft <= 0) { e.face = walk; walk = 0; }   // out of walking: can still turn round
    }
    const x0 = e.x;
    stepElf(r, e, walk);
    if (walk && e === act && r.phase === 'turn') r.walkLeft = Math.max(0, r.walkLeft - Math.abs(e.x - x0));
    if (e.sayUntil && r.time > e.sayUntil) { e.say = ''; e.sayUntil = 0; }
  }
  stepProj(r); stepSleigh(r); stepCrates(r);

  if (r.phase === 'turn') {
    r.left -= DT;
    if (!act || !act.alive || r.left <= 0) {
      if (act && act.alive && r.left <= 0 && !r.touched) {
        const sq = r.squads[act.sq];
        sq.afk = (sq.afk || 0) + 1;
        if (sq.afk >= 2) { for (const x of sq.elves) kill(r, x, 'afk'); ev(r, { k: 'afk', sq: act.sq, out: 1 }); }
        else ev(r, { k: 'afk', sq: act.sq, out: 0 });
      } else if (act && r.touched) r.squads[act.sq].afk = 0;
      r.phase = 'resolve'; r.resolveT = 0;
    }
  } else if (r.phase === 'retreat') {
    r.retreat -= DT;
    if (!act || !act.alive || r.retreat <= 0) { r.phase = 'resolve'; r.resolveT = 0; }
  } else if (r.phase === 'resolve') {
    r.resolveT += DT;
    const settled = r.proj.length === 0 && r.timers.length === 0 && !r.sleigh &&
      allElves(r).every(e => !e.alive || (!e.air && Math.abs(e.vx) < 5));
    if ((r.resolveT > 1.0 && settled) || r.resolveT > 12) {
      const live = r.squads.filter(squadAlive);
      if (r.fired && !r.enemyHit && r.turn && live.length > 1) osay(r, r.squads[r.turn.sq], 'miss', true);
      r.fired = false;
      if (live.length <= 1) {
        r.phase = 'over'; r.turn = null;
        r.winner = live.length ? live[0].name : null;
        if (live.length) osay(r, live[0], 'win', true);
        bcast(r, { t: 'over', winner: r.winner, color: live.length ? live[0].color : null });
      } else nextTurn(r);
    }
  }
}

function snapshot(r) {
  const act = activeElf(r);
  const s = {
    t: 's', ph: r.phase, tl: r.phase === 'turn' ? +r.left.toFixed(1) : (r.phase === 'retreat' ? +r.retreat.toFixed(1) : 0),
    wl: r.water, sd: r.sd ? 1 : 0, wind: r.wind, wk: r.phase === 'turn' ? +(r.walkLeft / r.walkMax).toFixed(2) : 0, pk: (r.phase === 'turn' && !r.touched && !r.fired) ? 1 : 0, act: act ? act.id : -1, lock: r.shotLock || null,
    el: allElves(r).map(e => ({ id: e.id, x: +e.x.toFixed(1), y: +e.y.toFixed(1), hp: e.hp, mh: e.maxhp, f: e.face, a: Math.round(e.aim), al: e.alive ? 1 : 0, w: e.weapon, p: +(e.pow || 0).toFixed(2), s: e.say, g: e.air ? 0 : 1, gr: e.grap ? [Math.round(e.grap.tx), Math.round(e.grap.ty)] : 0, dh: e.dash ? 1 : 0 })),
    pr: r.proj.map(p => [p.k, +p.x.toFixed(1), +p.y.toFixed(1), +Math.atan2(p.vy, p.vx).toFixed(2), p.id, p.fuse !== undefined ? +p.fuse.toFixed(1) : 0]),
    cr: (r.crates || []).map(c => [c.id, Math.round(c.x), Math.round(c.y), c.kind, c.landed ? 1 : 0]),
    sl: r.sleigh ? { x: Math.round(r.sleigh.x), y: r.sleigh.y, d: r.sleigh.d, side: r.sleigh.side } : null,
    sq: r.squads.map(q => ({ ammo: q.ammo, off: q.elves[0].alive ? 1 : 0, side: sideOf(q.side) })),
    ev: r.events,
  };
  r.events = [];
  return s;
}

// ---------- networking ----------
const app = express();
app.use(express.static(path.join(__dirname, 'public')));
// map preview thumbnails: rendered from the real generator (fixed seed), cached
const zlib = require('zlib');
const thumbCache = {};
function pngEncode(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + d.length)) >>> 0, 8 + d.length); return b; };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function mapThumb(style) {
  if (thumbCache[style]) return thumbCache[style];
  const T = genTerrain(20261125, 0, style), tw = 320, th = 180, sc = W / tw, out = Buffer.alloc(tw * th * 3);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    let n = 0; for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 5; dx++) n += T.grid[Math.min(H - 1, Math.floor((y * sc) + dy)) * W + Math.min(W - 1, Math.floor((x * sc) + dx))];
    const f = n / 25, wy = y * sc, o = (y * tw + x) * 3;
    const sky = [12 + wy / 900 * 40, 24 + wy / 900 * 60, 70 + wy / 900 * 90];
    let c = wy > WATER ? [40, 110, 190] : sky;
    const snowTop = f > 0.5 && (y < 2 || !T.grid[Math.min(H - 1, Math.floor((y - 5) * sc)) * W + Math.min(W - 1, Math.floor(x * sc))]);
    const g = snowTop ? [245, 250, 255] : [118, 82, 54];
    out[o] = c[0] + (g[0] - c[0]) * f; out[o + 1] = c[1] + (g[1] - c[1]) * f; out[o + 2] = c[2] + (g[2] - c[2]) * f;
  }
  return (thumbCache[style] = pngEncode(tw, th, out));
}
app.get('/mapimg/:name.png', (q, res) => { const n = q.params.name; if (!MAPS.includes(n)) return res.sendStatus(404); res.type('png').set('Cache-Control', 'public, max-age=3600').send(mapThumb(n)); });
app.get('/health', (q, res) => res.json({ ok: true, rooms: rooms.size }));
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

// Host handover: keep the host if it still has a live socket and has not walked out,
// otherwise give the room to the first player who has one.
function hostGone(r) {
  const h = r.players.find(x => x.id === r.host);
  if (h && h.ws && !h.left) return;
  const n = r.players.find(x => x.ws && !x.left) || r.players.find(x => !x.left) || r.players[0];
  if (n) r.host = n.id;
}
function lobbyRemove(r, p) {
  r.players = r.players.filter(x => x !== p);
  hostGone(r);
  if (!r.players.length) rooms.delete(r.code); else bcast(r, lobbyInfo(r));
}
function leave(ws) {
  const r = ws.room; if (!r) return;
  const p = r.players.find(x => x.ws === ws);
  ws.room = null;
  if (!p) return;
  if (r.state === 'lobby') lobbyRemove(r, p);
  else { p.ws = null; p.dcAt = Date.now(); hostGone(r); }
}
// Client said "leave" on purpose: no reconnect window, and they keep their seat's squad killed.
function quitRoom(ws) {
  const r = ws.room; if (!r) return;
  const p = r.players.find(x => x.ws === ws);
  ws.room = null;
  if (!p) return;
  if (r.state === 'lobby') return lobbyRemove(r, p);
  p.left = true; p.ws = null; p.dcAt = 0;
  const sq = r.squads && r.squads.find(q => q.pid === p.id);
  if (sq) for (const e of sq.elves) kill(r, e, 'left');
  hostGone(r);
}

wss.on('connection', (ws) => {
  ws.id = uuid(); ws.room = null; ws.isAlive = true;
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    try { handle(ws, m); } catch (err) { console.error('handler error', err); }
  });
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('close', () => leave(ws));
  ws.on('error', () => {});
});

// socket hygiene: a client that misses a full ping round is gone; terminate -> close -> leave()
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { try { ws.terminate(); } catch (e) {} continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch (e) {}
  }
}, 15000);

function handle(ws, m) {
  const r = ws.room;
  if (m.t === 'create' || m.t === 'join') {
    if (r) return;
    let room;
    if (m.t === 'create') {
      room = { code: makeCode(), host: ws.id, state: 'lobby', players: [], mapPick: (MAPS.includes(m.map) ? m.map : 'random') };
      rooms.set(room.code, room);
    } else {
      room = rooms.get(String(m.code || '').toUpperCase().trim());
      if (!room) return send(ws, { t: 'err', msg: 'No such room.' });
      if (room.state !== 'lobby') return send(ws, { t: 'err', msg: 'Game already started.' });
      if (room.players.length >= 4) return send(ws, { t: 'err', msg: 'Room is full.' });
    }
    const p = { id: ws.id, token: uuid(), ws, name: clean(m.name, 14) || 'Elf' + Math.floor(Math.random() * 99), color: null, doctrine: DOCT[m.doctrine] ? m.doctrine : 'tinsel', side: sideOf(m.side) };
    p.color = pickColor(room, m.color, p.id);
    room.players.push(p); ws.room = room;
    send(ws, { t: 'joined', id: p.id, code: room.code, token: p.token });
    bcast(room, lobbyInfo(room));
    return;
  }
  if (m.t === 'rejoin' && !r) {
    const room = rooms.get(String(m.code || '').toUpperCase().trim());
    const pl = room && room.players.find(x => x.token === m.token && !x.left);
    if (!pl) return send(ws, { t: 'err', msg: 'Could not rejoin.', fatal: 1 });
    if (pl.ws && pl.ws !== ws) { pl.ws.room = null; try { pl.ws.close(); } catch (e) {} }
    pl.ws = ws; pl.dcAt = 0; ws.room = room;
    if (!pl.side) pl.side = 'loyal';   // rejoin restores the stored allegiance (default for pre-feature players)
    send(ws, { t: 'joined', id: pl.id, code: room.code, token: pl.token });
    if (room.state === 'playing') { send(ws, startMsg(room, roomSpans(room))); if (room.phase === 'over') send(ws, { t: 'over', winner: room.winner, color: null }); }
    else bcast(room, lobbyInfo(room));
    return;
  }
  if (m.t === 'leave') { quitRoom(ws); return; }
  if (!r) return;
  const p = r.players.find(x => x.ws === ws); if (!p) return;
  if (m.t === 'taunt' && r.state === 'playing') {
    const sq = r.squads.find(q => q.pid === p.id); const n = Math.max(0, Math.min(3, m.n | 0));
    if (!sq || !squadAlive(sq) || r.time < (p.tauntAt || 0)) return;
    p.tauntAt = r.time + 3;
    const act = activeElf(r);
    const who = act && act.sq === r.squads.indexOf(sq) && act.alive ? act : sq.elves.find(x => x.alive);
    say(who, TAUNTS[n], 1800, r.time); return;
  }
  if (m.t === 'upd' && r.state === 'lobby') {
    if (m.name) p.name = clean(m.name, 14) || p.name;
    if (DOCT[m.doctrine]) p.doctrine = m.doctrine;
    if (m.color) p.color = pickColor(r, m.color, p.id) || p.color;
    if (m.side !== undefined) p.side = sideOf(m.side);   // cosmetic allegiance; unknown -> loyal
    if (r.host === p.id && (MAPS.includes(m.map) || m.map === 'random')) r.mapPick = m.map;
    bcast(r, lobbyInfo(r));
  } else if (m.t === 'start' && r.state === 'lobby' && r.host === p.id) {
    if (r.players.length < 2) return send(ws, { t: 'err', msg: 'Need at least 2 players.' });
    startGame(r);
  } else if (m.t === 'again' && r.state === 'playing' && r.phase === 'over' && r.host === p.id) {
    r.players = r.players.filter(x => x.ws);
    r.state = 'lobby'; r.phase = null;
    bcast(r, { t: 'back' }); bcast(r, lobbyInfo(r));
  } else if (r.state === 'playing') {
    const act = activeElf(r);
    if (!act || r.squads[act.sq].pid !== p.id || !act.alive) return;
    if (m.t === 'pick') {
      if (r.phase !== 'turn' || r.touched || r.fired || !r.turn || r.turn.sq !== act.sq) return;
      const idx = m.idx | 0, el = r.squads[act.sq].elves[idx];
      if (!el || !el.alive || idx === r.turn.idx) return;
      r.turn.idx = idx; r.squads[act.sq].ptr = (idx + 1) % 3; el.weapon = 'rifle'; r.pickGrace = r.time + 0.8; r.shotLock = null; r.inp = { l: 0, r: 0 };
      ev(r, { k: 'turn', id: el.id, sq: act.sq });
      if (idx === 0) osay(r, r.squads[act.sq], 'own', true);
      return;
    }
    if (m.t === 'in' && (r.phase === 'turn' || r.phase === 'retreat')) {
      r.inp = { l: m.l ? 1 : 0, r: m.r ? 1 : 0 };
      if (r.phase === 'turn') {
        const a = Math.max(-85, Math.min(85, +m.a || 0));
        const grace = r.time < r.pickGrace;
        if (!grace && Math.abs(a - act.aim) >= 4) { r.touched = true; if (act.idx !== 0) osay(r, r.squads[act.sq], 'aim', false); }
        if (m.l || m.r) r.touched = true;
        if (!grace) act.aim = a;
        act.pow = Math.max(0, Math.min(1, +m.p || 0));
        if (WEAPONS.includes(m.w) && !r.shotLock) act.weapon = m.w;
      } else act.pow = 0;
    } else if (m.t === 'jump' && (r.phase === 'turn' || r.phase === 'retreat')) {
      const dc = DOCT[r.squads[act.sq].doctrine];
      if ((act.coyote || 0) > 0 || (dc.dj && act.jumps < 2 && act.air)) {
        let dir = m.d === 1 || m.d === -1 ? m.d : ((r.inp.r ? 1 : 0) - (r.inp.l ? 1 : 0));
        if (r.phase === 'turn') { if (r.walkLeft <= 0) dir = 0; else r.walkLeft = Math.max(0, r.walkLeft - HOP_COST); }   // hops spend walking budget
        const sp = 100 * dc.speed;
        if (m.b) { act.vy = dc.jump * 1.22; act.vx = -act.face * sp * 0.55; }            // backflip: higher, goes backward
        else { act.vy = dc.jump; act.vx = (dir || act.face) * sp * (dir ? 0.95 : 0.6); if (dir) act.face = dir; } // hop: always moves
        act.air = true; act.ctl = true; act.coyote = 0; act.wasG = false; act.jumps++;
        act.peakY = Math.min(act.peakY, act.y); act.y -= 1; r.touched = true;
        ev(r, { k: 'jump', x: act.x, y: act.y });
      }
    } else if (m.t === 'fire') {
      if (typeof m.a === 'number') act.aim = Math.max(-85, Math.min(85, m.a));
      doFire(r, m); act.pow = 0;
    }
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    if (r.state === 'playing' && r.squads) {
      for (const p of r.players) {
        if (!p.ws && !p.left && p.dcAt && now - p.dcAt > RECONNECT_MS) {
          p.left = true;
          const sq = r.squads.find(q => q.pid === p.id);
          if (sq) for (const e of sq.elves) kill(r, e, 'left');
          hostGone(r);
        }
      }
      if (r.players.every(p => !p.ws && (p.left || (p.dcAt && now - p.dcAt > RECONNECT_MS)))) { rooms.delete(code); continue; }
    }
  }
  for (const r of rooms.values()) {
    if (r.state !== 'playing') continue;
    for (let i = 0; i < 2; i++) tickRoom(r);
    bcast(r, snapshot(r));
  }
}, 1000 / 30);

if (require.main === module) {
  server.listen(PORT, () => console.log('Jingle Shells listening on http://localhost:' + PORT));
}
module.exports = { server, rooms, _t: { startGame, tickRoom, doFire, handle, stepElf, DOCT, solid, canStand, kill, hurt, snapshot, hostGone, quitRoom, leave, roomSpans, spansOf, bcast } };

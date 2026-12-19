'use strict';
// Jingle Shells - authoritative game server.
const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');
const { v4: uuid } = require('uuid');

const PORT = process.env.PORT || 3000;
const W = 2400, H = 1200, WATER = 1120;   // world is 1.5x wider and 1.33x taller than v1; water line scaled with it
const GRAV = 1000;          // elf gravity px/s^2
const SHELL_GRAV = 600;     // mortar / snowball gravity
const TURN_TIME = +process.env.JS_TURN_TIME || 30, RETREAT_TIME = 3;
const DT = 1 / 60;
const COLORS = ['red', 'blue', 'gold', 'purple'];

const DOCT = {
  // tool = the doctrine's signature utility (does not end the turn); mortars = starting shells
  tinsel:  { hp: 100, speed: 1.25, jump: -500, kbIn: 1,   out: 1,   teleports: 3, strikes: 1, dj: false, mortars: 7,  tool: 'grapple', toolN: 6 },
  heavy:   { hp: 125, speed: 1,    jump: -420, kbIn: 0.8, out: 1,   teleports: 2, strikes: 1, dj: false, mortars: 10, tool: 'wall',    toolN: 3, heavyShell: true, bazooka: 3 },
  bruiser: { hp: 100, speed: 1,    jump: -420, kbIn: 1,   out: 1.3, teleports: 2, strikes: 1, dj: true,  mortars: 7,  tool: 'dash',    toolN: 4 },
  command: { hp: 100, speed: 1,    jump: -420, kbIn: 1,   out: 1,   teleports: 2, strikes: 3, dj: false, mortars: 7,  tool: null,      toolN: 0 },
  // Polar Intelligence: agents in suits, no sleigh strike at all. The satellite replaces it and, like
  // the sleigh strike, needs a living General (elf idx 0): lose him and the sky goes quiet.
  intel:   { hp: 100, speed: 1,    jump: -420, kbIn: 1,   out: 1,   teleports: 2, strikes: 0, dj: false, mortars: 7,  tool: 'mine',    toolN: 3, satellite: 2, neuralizer: 2 },
};
const WALK_PX = 600;          // walking budget per turn (x speed multiplier); retreat after firing is free
const HOP_COST = 45;
const WEAPONS = ['rifle', 'pistol', 'mortar', 'shotgun', 'uppercut', 'airstrike', 'flask', 'teleport', 'grenade', 'drones', 'bazooka', 'grapple', 'wall', 'dash', 'satellite', 'neuralizer', 'mine'];
const NAMES = ['Twinkle', 'Nibbles', 'Bernard', 'Pip', 'Jangle', 'Sprocket', 'Figgy', 'Noodle', 'Tinsel', 'Bobble', 'Cinnamon', 'Mince', 'Wonky', 'Gizmo', 'Snickers', 'Pudding', 'Sprout', 'Holly', 'Crumpet', 'Fizz', 'Binky', 'Toffee', 'Zazzle', 'Dingle'];
const LINES = {
  airstrike: ['SANTA, YOU BEAUTIFUL BASTARD!', 'RELEASE THE REINDEER!', 'CHRISTMAS DELIVERY, EXPRESS!', 'HE\'S MAKING A LIST. AND CHECKING IT TWICE.'],
  flask: ['MEDICINAL EGGNOG, PRIVATE!', 'DOCTOR\'S ORDERS: MORE NOG!', 'A LITTLE SYRUP FOR THE WOUNDS!'],
  tele: ['THAT\'S NOT RETREATING, THAT\'S SNOWBALLING.', 'TACTICAL SNOWBALL MANOEUVRE!', 'NOW YOU SEE HIM, NOW YOU SLUSH.'],
  nade: ['BAUBLES OUT! MIND THE GLASS!', 'DECK THE HALLS WITH BOUGHS OF HOLLY... AND SHRAPNEL!', 'ORNAMENT OUT! EVERYONE DOWN!', 'FRAGILE! THIS WAY UP! BOOM!'],
  drones: ['THEY\'RE WATCHING. THEY\'RE ALWAYS WATCHING.', 'DEPLOY THE SURVEILLANCE ELVES!', 'RELEASE THE SHELF ELVES!', 'FLY, MY PRETTIES. FLY.'],
  bazooka: ['DEPLOY THE BIG ONE!', 'FIRE IN THE HOLE! MY EARS!', 'THIS ONE LOOPS! HOLD YOUR HATS!', 'STAND BACK, PRIVATE. FURTHER. FURTHER!', 'SANTA SENT A PRESENT. IT IS A ROCKET.'],
  satellite: ['EYES IN THE SKY, PRIVATE!', 'SATELLITE IS LIVE. SMILE.', 'BIRD IS UP! SMILE FOR THE CAMERA!', 'FROM ABOVE, WITH LOVE.'],
  neural: ['YOU SAW NOTHING.', 'FLASH THEM!', 'FORGET THE LAST TEN SECONDS, PRIVATE!', 'MIND WIPE. ON THREE. ONE...'],
  mine: ['WATCH YOUR STEP. OR DO NOT.', 'A LITTLE PRESENT FOR THE PATH.', 'THAT ONE IS MINE. LITERALLY.', 'MIND THE SNOW, BOYS.'],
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
const SD_ROUNDS = +process.env.JS_SD_ROUNDS || 6, SD_STEP = 34, SD_MIN = 400, RECONNECT_MS = 60000;   // scaled with H: the flood still takes ~21 rounds to bottom out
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
const MAPS = ['frozen_lake', 'workshop_caves', 'candy_forest', 'frostbite_trenches', 'gingerbread_village'];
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

// ---------- lower levels ----------
// A lower level is a corridor: free space above a floor line, with a floor slab laid under it.
// The floor rises at most 1px per column, which the walk code's 6px step-up takes in its stride,
// so every cave can be walked into and out of. That is what makes one escapable, not just present.
const CAVE_H = 96;                      // headroom above a cave floor (the elf body is 26 tall)
const CAVE_ROOF = 26;                   // rock left above a cave ceiling: one mortar hit breaches it
const CAVE_DROP = CAVE_H + CAVE_ROOF;   // surface -> cave floor
const CAVE_STEP = 60;                   // cave floors track the surface in segments this wide
const RAMP_RUN = Math.round(CAVE_DROP / 0.5);   // mouths get a 1:2 ramp: walkable up and down
function corridor(grid, x0, fy0, x1, fy1, ih, fl, rf) {
  const n = Math.max(1, Math.ceil(Math.abs(x1 - x0)));
  for (let i = 0; i <= n; i++) {
    const x = Math.round(x0 + (x1 - x0) * i / n), fy = Math.round(fy0 + (fy1 - fy0) * i / n);
    if (x < 1 || x >= W - 1) continue;
    for (let y = Math.max(1, fy - ih); y < fy; y++) grid[y * W + x] = 0;
    for (let y = Math.max(0, fy); y < Math.min(H, fy + (fl | 0)); y++) grid[y * W + x] = 1;
    if (rf) for (let y = Math.max(1, fy - ih - rf); y < fy - ih; y++) grid[y * W + x] = 1;
  }
}
function seg(grid, pts, ih, fl, rf) { for (let i = 1; i < pts.length; i++) corridor(grid, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], ih, fl, rf); }
// an open-cut ramp down from the surface at xm to the cave floor at xin
function rampDown(grid, xm, xin, topFn) { corridor(grid, xm, Math.round(topFn(xm)) + 2, xin, Math.round(topFn(xin)) + CAVE_DROP, CAVE_H, 10, 0); }
// a cave floor that follows the surface at a constant depth: the roof stays thin the whole way
function caveRun(grid, xa, xb, topFn) {
  const n = Math.max(1, Math.ceil(Math.abs(xb - xa) / CAVE_STEP));
  for (let i = 0; i < n; i++) {
    const x0 = Math.round(xa + (xb - xa) * i / n), x1 = Math.round(xa + (xb - xa) * (i + 1) / n);
    corridor(grid, x0, Math.round(topFn(x0)) + CAVE_DROP, x1, Math.round(topFn(x1)) + CAVE_DROP, CAVE_H, 10, 0);
  }
}
const caveFloorOf = topFn => (x => Math.round(topFn(x)) + CAVE_DROP);

// ---------- map A: frostbite_trenches ----------
// A flat snowfield cut by two trench systems and a cratered no-man's land. Everything is a notch
// in one solid block of ground, so nothing can fall to the water: the ground runs to the bedrock
// line at WATER-40 and the only holes are the ones this generator digs.
const SNOW = 640;                       // surface of the snowfield
function digColumn(grid, x, floorY, base) {
  if (x < 0 || x >= W) return;
  for (let y = base; y < floorY && y < H; y++) grid[y * W + x] = 0;
}
// a trench line: down a 1:2 ramp, then repeated bay -> traverse -> bay sections, then up a ramp.
// The 1:2 ramps and the bay/traverse slopes are the steepest the walk code takes (measured: a
// 0.5 slope still yields standing positions, 1.0 yields none), so a trench is walk-out-able,
// not just a pit.
function trenchLine(colFloor, xa, xb, D, rng, gate) {
  const run = Math.round(D / 0.5), pts = [[xa, 0], [xa + run, D]];
  let x = xa + run, room = (xb - run) - x;
  const bays = [];
  while (room > 60) {
    const w = Math.min(bays.length === 0 ? 132 : 92 + Math.round(rng() * 20), room);
    pts.push([x + w, D]); bays.push({ x0: x, x1: x + w });
    x += w; room -= w;
    if (room < 56 + 34 + 56) break;
    pts.push([x + 56, D - 26]); x += 56; room -= 56;
    pts.push([x + 34, D - 26]); x += 34; room -= 34;
    if (room < 56) { pts.push([x + room, D]); x += room; room = 0; break; }
    pts.push([x + 56, D]); x += 56; room -= 56;
  }
  pts.push([x, D]); pts.push([xb, 0]);
  for (let i = 1; i < pts.length; i++) {
    const [x0, d0] = pts[i - 1], [x1, d1] = pts[i];
    const n = Math.max(1, Math.round(Math.abs(x1 - x0)));
    for (let k = 0; k <= n; k++) {
      const x = Math.round(x0 + (x1 - x0) * k / n), d = d0 + (d1 - d0) * k / n;
      colFloor[Math.max(0, Math.min(W - 1, x))] = Math.max(colFloor[Math.max(0, Math.min(W - 1, x))], Math.round(SNOW + d));
    }
  }
  return bays;
}
function genTrenches(seed) {
  const rng = mulberry32(seed);
  const grid = new Uint8Array(W * H);
  const F = WATER - 40;                 // bedrock: this map has no surface water at all
  fillRect(grid, 0, SNOW, W - 1, F);
  const colFloor = new Int16Array(W).fill(SNOW);
  const trenches = [], craters = [], crates = [];

  // two fire trenches facing each other across no-man's land, each with a rear communication
  // trench running back to a supply point at the map edge
  const west = { x0: 255, x1: 950, D: 66 };
  const east = { x0: 1500, x1: 2195, D: 62 };
  for (const t of [west, east]) { t.bays = trenchLine(colFloor, t.x0, t.x1, t.D, rng, 0); trenches.push(t); }
  const wComm = { x0: 20, x1: 215, D: 30, comm: true };
  const eComm = { x0: 2225, x1: 2380, D: 30, comm: true };
  for (const t of [wComm, eComm]) { t.bays = trenchLine(colFloor, t.x0, t.x1, t.D, rng, 0); trenches.push(t); }

  // craters: flat-floored bowls with 1:2 rims (rim run = 2x depth), so every one can be walked
  // out of and its floor is open sky above 130px - a real place to take cover, not a pit.
  const flat = 28;
  const crat = [[950, 30], [1057, 36], [1290, 34], [1390, 30], [1478, 26]];
  for (const [cx, d] of crat) {
    const hw = flat + 2 * d, c = { x: cx, depth: d, hw, flat };
    craters.push(c);
    for (let x = cx - hw; x <= cx + hw; x++) {
      const u = Math.abs(x - cx);
      const dep = u <= flat ? d : Math.max(0, d * (1 - (u - flat) / (2 * d)));
      const xi = Math.max(0, Math.min(W - 1, x));
      colFloor[xi] = Math.max(colFloor[xi], Math.round(SNOW + dep));
    }
  }
  for (let x = 0; x < W; x++) digColumn(grid, x, colFloor[x], SNOW);

  // dugout bunkers: a roofed section of trench (roof 26 thick, 8 of it above the snow as a parapet
  // lip) - safe from mortars until the roof is blown in. Each fire trench gets a dugout bay with a
  // dugout at one end and an ammo nook at the other, separated by a 6px sandbag wall.
  const dugouts = [];
  const mkRoof = (x0, x1, kind) => {
    const roofBottom = SNOW + 26;
    fillRect(grid, x0, SNOW - 10, x1, roofBottom);
    for (let x = x0 - 2; x <= x1 + 2; x += 4) {                          // sandbag mound on the roof
      const h = 9 + Math.round(6 * Math.sin(x * 0.13) + rng() * 4);
      fillRect(grid, x, SNOW - 10 - h, x + 3, SNOW - 10);
    }
    dugouts.push({ x0, x1, floor: colFloor[Math.round((x0 + x1) / 2)], roof: roofBottom, kind });
  };
  for (const t of [west, east]) {
    const a = t.bays[0];
    const dw = Math.min(74, a.x1 - a.x0 - 54);
    mkRoof(a.x0, a.x0 + dw, 'dugout');
    if (a.x1 - a.x0 - dw >= 52) mkRoof(a.x0 + dw + 6, a.x1, 'nook');
  }
  // firing steps: a 12px ledge on the last bay floor to stand on and shoot over the parapet
  for (const t of [west, east]) {
    const b = t.bays[t.bays.length - 1];
    if (!b || b.x1 - b.x0 < 50) continue;
    const f = colFloor[Math.round((b.x0 + b.x1) / 2)];
    fillRect(grid, b.x0 + 6, f - 12, b.x0 + 42, f - 1);
    t.step = { x0: b.x0 + 6, x1: b.x0 + 42, y: f - 12 };
  }
  // sandbag walls and ruined low cover: on crater floors and on the two rear crests, never over a
  // trench bay (a solid block on a bay floor would wall the trench in)
  const cover = [];
  for (const [x, w, h] of [[234, 18, 12], [2196, 12, 12], [1005, 24, 13], [1440, 24, 13]]) {
    const ty = colFloor[x];
    fillRect(grid, x, ty - h, x + w, ty - 1); cover.push({ x, w, h, y: ty });
  }
  const traps = [];
  for (const x of [1100, 1345, 1430]) {
    const ty = colFloor[x];
    for (let i = 0; i < 3; i++) fillRect(grid, x + i * 6, ty - 20 + i * 2, x + i * 6 + 2, ty - 1);   // spike row
    traps.push(x);
  }
  // ruined bell-tower / chimney stump: the landmark, in the middle of no-man's land
  const tx = 1160, tw = 56;
  fillRect(grid, tx - tw / 2, 340, tx + tw / 2, 800);
  fillRect(grid, tx - tw / 2 - 10, 470, tx + tw / 2 + 10, 500);              // broken gallery ring
  for (let i = 0; i < 24; i++) {                                             // jagged broken top
    const y = 340 + Math.round(16 * Math.sin(i * 0.7) + 10 * Math.sin(i * 2.3));
    fillRect(grid, tx - tw / 2 + i * 2, y, tx - tw / 2 + i * 2, 350);
  }
  carve(grid, tx - 6, 560, 14);                                              // shell holes in the shaft
  carve(grid, tx + 12, 620, 10);
  carve(grid, tx - 2, 470, 9);

  // supplies: inside the dugouts and nooks, on trench floors, in the rear comm trenches
  for (const t of [west, east]) {
    const a = t.bays[0], nook = dugouts.filter(d => d.kind === 'nook' && d.x0 >= a.x0 && d.x1 <= a.x1 + 2)[0];
    crates.push({ x: Math.round((a.x0 + Math.min(a.x1, a.x0 + 74)) / 2), y: colFloor[a.x0 + 20], kind: 'hp', tag: 'dugout' });
    if (nook) crates.push({ x: Math.round((nook.x0 + nook.x1) / 2), y: nook.floor, kind: 'ammo', tag: 'dugout' });
    const b = t.bays[t.bays.length - 1];
    if (b && b.x1 - b.x0 > 46) crates.push({ x: b.x1 - 14, y: colFloor[b.x1 - 14], kind: rng() < 0.5 ? 'hp' : 'ammo', tag: 'trench' });
  }
  for (const t of [wComm, eComm]) {
    const b = t.bays[0] || { x0: t.x0 + 70, x1: t.x1 - 40 };
    const cx = Math.round((b.x0 + b.x1) / 2);
    crates.push({ x: cx, y: colFloor[cx], kind: rng() < 0.5 ? 'hp' : 'ammo', tag: 'comm' });
  }

  // probe points the map gate replays: every trench floor, every dugout, every crater, the rear
  const probes = [];
  for (const t of trenches) for (const b of t.bays) { const px = b.x1 - 12; probes.push({ x: px, y: colFloor[px], tag: 'trench' }); }
  for (const d of dugouts) probes.push({ x: Math.round((d.x0 + d.x1) / 2), y: d.floor, tag: 'dugout' });
  for (const c of craters) probes.push({ x: c.x, y: colFloor[c.x], tag: 'crater' });
  probes.push({ x: 218, y: SNOW, tag: 'rear' }, { x: 2222, y: SNOW, tag: 'rear' });

  return { grid, islands: [], bridges: [], caves: [], crates, spawn: [], trenches, craters, dugouts, probes, cover, traps };
}

// ---------- map B: gingerbread_village ----------
const STREET = 860;
function buildHouse(grid, h, rng) {
  const { x0, x1, s } = h;
  const wall = h.wall, fl = h.fl, SH = h.SH, topY = STREET - s * SH;
  fillRect(grid, x0, topY, x0 + wall - 1, STREET - 1);            // outer walls
  fillRect(grid, x1 - wall + 1, topY, x1, STREET - 1);
  for (let k = 1; k < s; k++) fillRect(grid, x0, STREET - k * SH, x1, STREET - k * SH + fl - 1);  // floors
  fillRect(grid, x0, topY, x1, topY + fl - 1);                    // ceiling of the top floor
  // pitched sugar-frosting roof: a stepped triangle over the whole footprint
  const cx = (x0 + x1) / 2, half = (x1 - x0) / 2 + 6, rh = h.roofH;
  for (let i = 0; i < rh; i++) { const hw = Math.round(half * (1 - i / rh)); fillRect(grid, cx - hw, topY - i, cx + hw, topY - i); }
  // stairwell: a 74px shaft beside one interior wall, with a hole through every floor above it and
  // three gingerbread ledges inside. Rises 30 / 30 / 32, each ledge offset 20px along the shaft so
  // there is headroom under the one above; the top ledge is level with the next floor and touches
  // its slab, so an elf can hop 30, hop 30, hop 32 and walk out onto the floor - no grapple, no
  // teleport, and the same hops the escape validator replays.
  const sw = 74, inL = x0 + wall, inR = x1 - wall;
  const sx = h.stairLeft ? inL + 6 : inR - sw - 6;
  for (let k = 1; k <= s; k++) { const y = STREET - k * SH; for (let yy = y; yy < y + fl; yy++) for (let x = sx; x < sx + sw; x++) grid[yy * W + x] = 0; }
  for (let k = 0; k < s; k++) {
    const f = STREET - k * SH;
    // risers 40 / 30 / 22: the lowest ledge leaves 40px of headroom, so the floor under it is
    // standable and the ground floor is not cut off from its own door
    const o = h.stairLeft ? [2, 22, 42] : [sw - 34, sw - 54, sw - 74];
    fillRect(grid, sx + o[0], f - 40, sx + o[0] + 32, f - 35);
    fillRect(grid, sx + o[1], f - 70, sx + o[1] + 32, f - 65);
    fillRect(grid, sx + o[2], f - SH, sx + o[2] + 32, f - SH + 5);
  }
  // gingerbread balconies: a 34px ledge outside the front wall at every floor level, with an
  // opening in the wall onto it. The outside is open sky, so an elf on an upper floor walks out
  // and hops down balcony by balcony (or straight to the street), and an elf outside can hop up
  // them: 92px per storey is inside the 128px a hop reaches, and nothing clips the arc out there.
  // Gingerbread balconies, one per storey above the ground, alternating sides so no balcony is
  // roofed over by the one above it: an elf on any upper floor walks out and hops down to the
  // street in one arc (open sky above the balcony), and an elf outside can hop up them. Balconies
  // are what make every floor escapable without a stair that a fall validator cannot model.
  // Balconies are stacked on one wall but get narrower as they go up (44 then 28), so the strip of
  // sky above the outer end of a lower balcony is always open: an elf there hops down one storey
  // (92px, inside the validator's 120px window) all the way to the street, and can hop back up.
  const balR = h.stairLeft;                     // balcony on the wall away from the stairs
  for (let k = 1; k < s; k++) {
    const f = STREET - k * SH, balW = Math.max(22, 44 - (k - 1) * 16);
    if (balR) {
      fillRect(grid, x1, f, x1 + balW, f + 6);
      for (let x = x1 - wall - 1; x <= x1 + balW; x++) for (let y = f - 46; y < f; y++) if (x >= 0 && x < W) grid[y * W + x] = 0;
    } else {
      fillRect(grid, x0 - balW, f, x0, f + 6);
      for (let x = x0 - balW; x <= x0 + wall; x++) for (let y = f - 46; y < f; y++) if (x >= 0 && x < W) grid[y * W + x] = 0;
    }
  }
  // doorway at ground level (on the wall away from the stair shaft) + a window on each storey
  const dh = 48;                                   // a door in BOTH ground-floor walls
  for (const dx of [x0 - 2, x1 - wall - 2])
    for (let y = STREET - dh; y < STREET; y++) for (let x = dx; x < dx + wall + 8; x++) grid[y * W + Math.max(0, Math.min(W - 1, x))] = 0;
  for (let k = 0; k < s; k++) {
    const f = STREET - k * SH, wy = f - 58;
    for (let y = wy; y < wy + 30; y++) {
      for (let x = x0 - 1; x < x0 + wall + 1; x++) grid[y * W + Math.max(0, Math.min(W - 1, x))] = 0;
    }
  }
  // interior partition with a doorway on each storey of the wider houses, clear of the stair shaft
  if (inR - inL >= 230) {
    for (let k = 0; k < s; k++) {
      const f = STREET - k * SH, ceil = f - SH + fl;
      const px = h.stairLeft ? Math.round((sx + sw + inR) / 2) : Math.round((inL + sx) / 2);
      if (px - 8 < inL + 8 || px + 8 > inR - 8) continue;
      for (let y = ceil; y < f; y++) for (let x = px - 8; x < px + 8; x++) grid[y * W + x] = 1;
      for (let y = f - 46; y < f; y++) for (let x = px - 8; x < px + 8; x++) grid[y * W + x] = 0;  // doorway
    }
  }
  h.floors = []; for (let k = 0; k < s; k++) h.floors.push(STREET - k * SH);
  h.sx = sx; h.sw = sw; h.inL = inL; h.inR = inR; h.balR = balR;
  h.cx = cx; h.roofTop = topY - rh;
  return h;
}
function genVillage(seed) {
  const rng = mulberry32(seed);
  const grid = new Uint8Array(W * H);
  const F = WATER - 40;
  fillRect(grid, 0, STREET, W - 1, F);
  const houses = [], crates = [];
  const plan = [
    { x0: 110, w: 230, s: 1 }, { x0: 410, w: 280, s: 2 }, { x0: 760, w: 270, s: 3 },
    { x0: 1330, w: 270, s: 2 }, { x0: 1670, w: 280, s: 3 }, { x0: 2020, w: 260, s: 1 },
  ];
  plan.forEach((p, i) => {
    const jw = Math.round((rng() - 0.5) * 24);
    const x0 = p.x0 + Math.round((rng() - 0.5) * 12), x1 = x0 + p.w + jw;
    const s = p.s + (i > 0 && i < 5 && rng() < 0.22 ? (rng() < 0.5 ? -1 : 1) : 0);
    houses.push(buildHouse(grid, {
      x0, x1, s: Math.max(1, Math.min(3, s)), wall: 22 + Math.round(rng() * 8), fl: 16 + Math.round(rng() * 6),
      SH: 92, roofH: 40 + Math.round(rng() * 26), stairLeft: rng() < 0.5, idx: i,
    }, rng));
  });
  // town square landmark: a gumdrop fountain on a stepped base, plus candy-cane lamp posts (props)
  const fx = 1180, fy = STREET;
  fillBlob(grid, fx, fy - 16, 62, 16, true);
  fillBlob(grid, fx, fy - 34, 40, 14, true);
  fillRect(grid, fx - 9, fy - 74, fx + 9, fy - 40);
  fillBlob(grid, fx, fy - 80, 26, 12, true);
  fillBlob(grid, fx, fy - 88, 12, 10, true);
  // cellar level: one long drained cellar under the 4th and 5th houses, split into two rooms by a
  // sewer arch under the alley, with a sealed 20px roof and an open 1:2 stair-ramp at each end
  const cell = { x0: 1220, x1: 1640, floor: 940, ceil: 880 };
  const cell2 = { x0: 1640, x1: 1990, floor: 940, ceil: 880 };
  for (const c of [cell, cell2]) for (let x = c.x0; x <= c.x1; x++) for (let y = c.ceil; y < c.floor; y++) grid[y * W + x] = 0;
  fillRect(grid, 1632, 880, 1652, 901);                       // sewer arch wall, 38px arch under it
  const ramps = [];
  const mkRamp = (xTop, dir) => {
    const n = 160;
    for (let i = 0; i <= n; i++) {
      const x = xTop + dir * i, fy2 = STREET + Math.round(i * 0.5);
      for (let y = STREET - 1; y < fy2; y++) if (x >= 0 && x < W) grid[y * W + x] = 0;
      if (x >= 0 && x < W) for (let y = fy2; y < fy2 + 12; y++) grid[y * W + x] = 1;
    }
    ramps.push({ xTop, dir, xBot: xTop + dir * n });
  };
  mkRamp(1060, 1);      // open cellar stair in the town square, down into the left-hand cellar
  // second exit: an open hatch in the alley (its top is open sky, so the hop arc out is clear),
  // 44px wide and 80 deep, with two gingerbread ledges at 30 and 60 up
  const hx = 1964, hw = 40;
  for (let x = hx; x < hx + hw; x++) for (let y = STREET; y < 940; y++) if (x >= 0 && x < W) grid[y * W + x] = 0;
  fillRect(grid, hx + 2, 910, hx + 22, 915);
  fillRect(grid, hx + hw - 24, 880, hx + hw - 4, 885);
  ramps.push({ xTop: hx, dir: 0, xBot: hx + hw, hatch: true });
  // supplies: two inside houses, two in the cellars
  for (const [hi, kind] of [[1, 'hp'], [4, 'ammo']]) {
    const h = houses[hi]; crates.push({ x: Math.round((h.x0 + h.x1) / 2) + 30, y: h.floors[0], kind, tag: 'house' });
  }
  crates.push({ x: 1470, y: 940, kind: 'hp', tag: 'cellar' });
  crates.push({ x: 1790, y: 940, kind: 'ammo', tag: 'cellar' });
  crates.push({ x: 1060, y: STREET, kind: 'ammo', tag: 'street' });
  crates.push({ x: 2240, y: STREET, kind: 'hp', tag: 'street' });
  // probes for the gate: every house on the ground floor and top floor, both cellars
  const probes = [];
  for (const h of houses) {
    probes.push({ x: Math.round((h.sx + h.sw + (h.stairLeft ? h.inR : h.inL)) / 2), y: h.floors[0], tag: 'house0' });
    probes.push({ x: h.balR ? h.inR - 46 : h.inL + 46, y: h.floors[h.floors.length - 1], tag: 'houseTop' });
  }
  probes.push({ x: 1300, y: 940, tag: 'cellar' }, { x: 1560, y: 940, tag: 'cellar' }, { x: 1800, y: 940, tag: 'cellar' });
  probes.push({ x: 1250, y: STREET, tag: 'square' }, { x: 2340, y: STREET, tag: 'street' });
  probes.push({ x: 375, y: STREET, tag: 'alley' }, { x: 730, y: STREET, tag: 'alley' }, { x: 1620, y: STREET, tag: 'alley' });
  return { grid, islands: [], bridges: [], caves: [], crates, spawn: [], houses, cellars: [cell, cell2], ramps, probes };
}

function genTerrain(seed, nIsl, style) {
  if (style === 'frostbite_trenches') return genTrenches(seed);
  if (style === 'gingerbread_village') return genVillage(seed);
  const rng = mulberry32(seed);
  const grid = new Uint8Array(W * H);
  const islands = [], bridges = [], caves = [], crates = [];
  const F = WATER - 40;
  if (style === 'frozen_lake') {
    // one wide main island with a raised ridge, two satellite islets, ice shelves overhead, and a
    // continuous ice tunnel under the island joining the west flank to the east flank
    const mx0 = 500, mx1 = 1900, top = mkTop(rng, 690, 28);
    massif(grid, mx0, mx1, top, 300, F);
    const rc = 1200 + (rng() - 0.5) * 220;
    fillBlob(grid, rc, top(rc) + 26, 190, 150, true);
    for (const [a, b, bt] of [[80, 380, 748], [2030, 2340, 742]]) {
      const t = mkTop(rng, bt + rng() * 26, 16); massif(grid, a, b, t, 250, F); islands.push({ x0: a, x1: b, top: t });
    }
    islands.unshift({ x0: mx0, x1: mx1, top });
    for (const [cx, cy, rx] of [[700, 468, 110], [1200, 372, 150], [1690, 468, 110]])
      fillBlob(grid, cx + (rng() - .5) * 50, cy + (rng() - .5) * 40, rx, 20, true);
    const wm = 700, em = 1700, wx = wm + RAMP_RUN, ex = em - RAMP_RUN;
    rampDown(grid, wm, wx, top); rampDown(grid, em, ex, top); caveRun(grid, wx, ex, top);
    const fl = caveFloorOf(top);
    caves.push({ x0: wm, x1: em, floor: fl, mouths: [wm, em], samples: [wx + 60, Math.round((wx + ex) / 2), ex - 60] });
    crates.push({ x: Math.round((wx + ex) / 2) - 150, y: fl((wx + ex) / 2 - 150), kind: 'hp' });
    crates.push({ x: Math.round((wx + ex) / 2) + 170, y: fl((wx + ex) / 2 + 170), kind: 'ammo' });
  } else if (style === 'workshop_caves') {
    // two thick industrial blocks joined by catwalk bridges to a central pillar, and a service
    // duct slung under them: mouth in block A -> under the gap and the pillar -> mouth in block B
    const A = [130, 930], B = [1470, 2270];
    const topA = mkTop(rng, 600, 18), topB = mkTop(rng, 600, 18);
    massif(grid, A[0], A[1], topA, 380, F); islands.push({ x0: A[0], x1: A[1], top: topA });
    massif(grid, B[0], B[1], topB, 380, F); islands.push({ x0: B[0], x1: B[1], top: topB });
    const pc = 1200, pt = Math.round(566 + rng() * 24);
    fillRect(grid, pc - 30, pt, pc + 30, 641); fillBlob(grid, pc, pt, 78, 22, true);
    islands.push({ x0: pc - 78, x1: pc + 78, top: () => pt - 20 });
    bridges.push({ x1: 900, y1: Math.round(topA(900)) + 4, x2: pc - 60, y2: pt + 6, sag: 20, th: 10 });
    bridges.push({ x1: pc + 60, y1: pt + 6, x2: 1520, y2: Math.round(topB(1520)) + 4, sag: 20, th: 10 });
    for (const b of bridges) for (let x = b.x1; x <= b.x2; x++) { const yc = Math.round(bridgeY(b, x)); for (let y = yc - 5; y < yc + 5; y++) grid[y * W + x] = 1; }
    for (const [cx, cy, rx] of [[300, 300, 76], [2100, 300, 76]]) fillBlob(grid, cx, cy, rx, 18, true);
    const wm = 400, em = 2000, wx = wm + RAMP_RUN, ex = em - RAMP_RUN;
    rampDown(grid, wm, wx, topA);
    caveRun(grid, wx, 900, topA);
    const dA = Math.round(topA(900)) + CAVE_DROP, dB = Math.round(topB(1500)) + CAVE_DROP;
    seg(grid, [[900, dA], [1020, dA + 26], [1400, dB + 26], [1500, dB]], CAVE_H, 10, 10);
    caveRun(grid, 1500, ex, topB);
    rampDown(grid, em, ex, topB);
    caves.push({ x0: wm, x1: em, floor: caveFloorOf(topA), mouths: [wm, em], samples: [wx + 60, 1100, 1900] });
    crates.push({ x: 760, y: caveFloorOf(topA)(760), kind: 'hp' });
    crates.push({ x: 1700, y: caveFloorOf(topB)(1700), kind: 'ammo' });
  } else {
    // candy forest: four stepped islands, candy-cane bridges between them, and a sugar burrow
    // under the two middle islands with a duct under the gap between them
    const xs = [[90, 470, 700], [610, 1000, 626], [1180, 1560, 660], [1700, 2300, 566]];
    const tops = [];
    xs.forEach(([a, b, base]) => { const t = mkTop(rng, base + (rng() - .5) * 24, 14); massif(grid, a, b, t, 240 + rng() * 60, F); islands.push({ x0: a, x1: b, top: t }); tops.push(t); });
    fillBlob(grid, 1100, 372, 150, 18, true); fillBlob(grid, 470, 300, 92, 16, true); fillBlob(grid, 1900, 320, 92, 16, true);
    for (const [px, ph] of [[280, 170], [820, 150], [1370, 190], [2040, 160]]) { const isl = islands.find(q => px >= q.x0 && px <= q.x1); if (!isl) continue; const ty = Math.round(isl.top(px)); fillRect(grid, px - 20, ty - ph, px + 20, ty + 20); fillBlob(grid, px, ty - ph, 48, 14, true); }
    for (const [lx, ly] of [[560, 466], [1090, 444], [1620, 444]]) fillBlob(grid, lx + (rng() - .5) * 30, ly + (rng() - .5) * 30, 56, 11, true);
    for (let i = 0; i < 3; i++) {
      const a = islands[i], b = islands[i + 1];
      const br = { x1: a.x1 - 30, y1: Math.round(a.top(a.x1 - 30)) + 4, x2: b.x0 + 30, y2: Math.round(b.top(b.x0 + 30)) + 4, sag: 18 + rng() * 14, th: 10 };
      if (br.x2 - br.x1 > 20) { bridges.push(br); for (let x = br.x1; x <= br.x2; x++) { const yc = Math.round(bridgeY(br, x)); for (let y = yc - 5; y < yc + 5; y++) grid[y * W + x] = 1; } }
    }
    const t2 = tops[1], t3 = tops[2];
    const wm = 680, em = 1500, wx = wm + RAMP_RUN, ex = em - RAMP_RUN;
    rampDown(grid, wm, wx, t2);
    caveRun(grid, wx, 1000, t2);
    const d2 = Math.round(t2(1000)) + CAVE_DROP, d3 = Math.round(t3(1200)) + CAVE_DROP;
    seg(grid, [[1000, d2], [1080, Math.round(d2 + (d3 - d2) * 0.6)], [1200, d3]], CAVE_H, 10, 10);
    caveRun(grid, 1200, ex, t3);
    rampDown(grid, em, ex, t3);
    const f2 = caveFloorOf(t2), f3 = caveFloorOf(t3);
    caves.push({ x0: wm, x1: em, floor: (x => (x < 1140 ? f2(x) : f3(x))), mouths: [wm, em], samples: [wx + 50, 1000, 1300, ex - 50] });
    crates.push({ x: 960, y: f2(960), kind: 'hp' });
    crates.push({ x: 1360, y: f3(1360), kind: 'ammo' });
  }
  return { grid, islands, bridges, caves, crates, spawn: [] };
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

// ---------- reachability: can an elf on this spot get back up to the open surface? ----------
// Modelled on the real movement code: the walker steps up 6px and snaps down 8px per frame, a hop
// lifts -420 (backflip -512) and air-steers to about 90px/s sideways, the body is 26px tall, and a
// fall keeps the walking speed it left the ledge with. Tinsel is strictly more mobile than every
// other doctrine, so a candidate that passes for the worst case (-420 jump, speed 100) passes for
// all four. Every edge is finally replayed through the real stepElf before a spawn uses it.
const MV = { STEP: 8, UP: 6, DOWN: 9, BACKV: -512, HOPV: -420, SIDE: 90, HOP_UP: 128, HOP_DN: 200, FALL_DX: 40, BODY: 26 };
const snapX = x => 4 + Math.round((x - 4) / MV.STEP) * MV.STEP;
const nodeKey = (x, y) => y * W + x;

// every standing position on the map, at MV.STEP horizontal resolution. canStand() wants the
// ground level at x-6, x and x+6, so on a slope the standable y sits a pixel or two above the
// first solid cell - search up a little, exactly like the original spawn scan did.
function standNodes(r) {
  const nodes = [], at = new Map();
  for (let x = 4; x < W - 2; x += MV.STEP) {
    let prev = false;
    for (let y = 1; y < r.water - 2; y++) {
      const s = r.grid[y * W + x] === 1;
      if (s && !prev) {
        for (let k = 0; k <= 5; k++) {
          const yy = y - k;
          if (yy < 2) break;
          if (!canStand(r, x, yy) || canStand(r, x, yy + 1)) continue;
          const n = { x, y: yy, i: nodes.length, surf: 0 };
          nodes.push(n); at.set(nodeKey(x, yy), n);
          break;
        }
      }
      prev = s;
    }
  }
  return { nodes, at };
}
// open sky above: this is the surface network (a spawn on it can never be trapped).
// 130px of clearance is more than a cave floor sits below its roof (96px), so cave floors are
// never mistaken for the surface.
function onSurface(r, n) {
  if (n.y > r.water - 80) return false;
  for (let d = 2; d <= 130; d += 3) if (solid(r, n.x, n.y - d)) return false;
  return true;
}
// does the 26px body fit standing at (x, y)?
function bodyFits(r, x, y) {
  for (let d = 2; d <= MV.BODY; d += 4) for (const o of [-5, 0, 5]) if (solid(r, x + o, y - d)) return false;
  return true;
}
// a hop of dy over dx: real ballistic time from the real impulse, then the whole arc must be clear
function hopOk(r, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.abs(dx) > 96 || dy > MV.HOP_DN || -dy > MV.HOP_UP) return false;
  const disc = MV.BACKV * MV.BACKV + 2 * GRAV * dy;
  if (disc < 0) return false;
  const t = (-MV.BACKV + Math.sqrt(disc)) / GRAV;
  if (Math.abs(dx) > MV.SIDE * t + 6) return false;
  for (let i = 1; i < 8; i++) {
    const u = i / 8, tt = t * u;
    if (!bodyFits(r, a.x + dx * u, a.y + MV.BACKV * tt + 0.5 * GRAV * tt * tt)) return false;
  }
  return true;
}
// a drop off a ledge: falls only ever lose height, so they never help an escape upward
function fallOk(r, a, b) {
  if (b.y <= a.y + MV.DOWN) return false;
  const dx = b.x - a.x;
  if (Math.abs(dx) > MV.FALL_DX) return false;
  if (Math.abs(dx) > MV.SIDE * Math.sqrt(2 * (b.y - a.y) / GRAV) + 8) return false;
  for (let i = 1; i <= 6; i++) { const u = i / 7; if (!bodyFits(r, a.x + dx * u, a.y + (b.y - a.y) * u)) return false; }
  return true;
}
function escapeSet(r) {
  const N = standNodes(r);
  const cols = new Map();
  for (const n of N.nodes) { const c = (n.x - 4) / MV.STEP; let l = cols.get(c); if (!l) cols.set(c, l = []); l.push(n); }
  const near = (x, y, lo, hi) => {
    const l = cols.get((x - 4) / MV.STEP), out = [];
    if (l) for (const n of l) if (n.y >= y + lo && n.y <= y + hi) out.push(n);
    return out;
  };
  const arcs = N.nodes.map(() => []);
  for (const n of N.nodes) n.surf = onSurface(r, n) ? 1 : 0;
  N.nodes.forEach(a => {
    const A = arcs[a.i];
    for (const k of [-1, 1]) for (const b of near(a.x + k * MV.STEP, a.y, -MV.UP, MV.DOWN)) A.push({ to: b.i, k: 'walk' });
    for (let dx = MV.STEP; dx <= 96; dx += MV.STEP) for (const k of [-1, 1]) {
      let used = 0;
      for (const b of near(a.x + k * dx, a.y, -MV.HOP_UP, 120)) {
        if (used >= 3 || (b.y > a.y && used)) break;         // downward hops: only the nearest landing
        used++;
        if (hopOk(r, a, b)) A.push({ to: b.i, k: 'hop' });
      }
    }
    for (const dx of [0, 8, 16, 24, 32, 40]) for (const k of dx ? [-1, 1] : [1]) {
      let best = null;
      for (const b of near(a.x + k * dx, a.y, MV.DOWN + 1, 420)) if (!best || b.y < best.y) best = b;
      if (best && fallOk(r, a, best)) A.push({ to: best.i, k: 'fall' });
    }
  });
  // reverse search from the surface. Costs are weighted so a route that WALKS out is preferred
  // over one that needs a hop, and a fall last of all: the cheapest route is also the one a
  // scripted elf can most reliably reproduce, which is what the replay below checks.
  const COST = { walk: 1, hop: 4, fall: 7 };
  const rev = N.nodes.map(() => []);
  arcs.forEach((l, i) => { for (const a of l) rev[a.to].push({ from: i, k: a.k }); });
  const dist = new Int32Array(N.nodes.length).fill(-1), next = new Int32Array(N.nodes.length).fill(-1);
  const open = [];
  N.nodes.forEach((n, i) => { if (n.surf) { dist[i] = 0; open.push(i); } });
  while (open.length) {                       // tiny graph: a linear scan beats a heap here
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (dist[open[i]] < dist[open[bi]]) bi = i;
    const v = open[bi]; open.splice(bi, 1);
    for (const e of rev[v]) {
      const c = dist[v] + (COST[e.k] || 2);
      if (dist[e.from] < 0 || c < dist[e.from]) { dist[e.from] = c; next[e.from] = v; open.push(e.from); }
    }
  }
  return { N, arcs, dist, next, ok: new Map() };
}
function escapePath(ESC, i) {
  const p = [i]; let k = ESC.next[i], guard = 0;
  while (k >= 0 && guard++ < 600) { p.push(k); k = ESC.next[k]; }
  return p;
}
// scratch room for replaying a path through the real stepElf (no side effects on the live game)
function simRoom(r) {
  const off = { alive: false, hp: 0, id: -1, sq: 0, idx: 0, x: 0, y: 0, say: '', sayUntil: 0 };
  const mk = () => ({ id: 0, sq: 0, idx: 2, alive: true, hp: 999, maxhp: 999, x: 0, y: 0, vx: 0, vy: 0, face: 1, aim: 0,
    weapon: 'rifle', peakY: 0, air: true, jumps: 0, coyote: 0, ctl: false, wasG: false, say: '', sayUntil: 0, mantle: null, grap: null, dash: null });
  const e = mk();
  return { grid: r.grid, water: r.water, squads: [{ doctrine: 'command', elves: [off, e, e], ammo: {}, afk: 0, pid: 'sim', ptr: 0 }],
    events: [], proj: [], timers: [], crates: [], time: 0, turn: null, _e: e };
}
function replayEdge(S, e, A, B, kind) {
  e.x = A.x; e.y = A.y; e.vx = 0; e.vy = 0; e.air = false; e.wasG = true; e.ctl = false;
  e.peakY = A.y; e.jumps = 0; e.coyote = 0.12; e.hp = 999; e.alive = true; e.mantle = null; e.grap = null; e.dash = null;
  const dir = B.x > A.x ? 1 : (B.x < A.x ? -1 : 0);
  if (kind === 'hop') { e.vy = MV.BACKV; e.vx = dir * (MV.SIDE - 4); e.air = true; e.ctl = true; e.y -= 1; }
  else if (kind === 'fall') { e.vx = dir * (MV.SIDE - 4); e.air = true; }
  const walk = kind === 'fall' ? 0 : dir;
  for (let f = 0; f < 240; f++) {
    stepElf(S, e, walk);
    if (!e.alive) return false;
    const grounded = e.vy >= 0 && !canStand(S, e.x, e.y + 1);
    if (grounded && f > 1 && Math.abs(e.x - B.x) <= 10 && Math.abs(e.y - B.y) <= 10) return true;
    if (kind === 'walk') { if (dir && (e.x - B.x) * dir > 14) return false; if (e.air && e.y - A.y > 40) return false; }
    if (kind !== 'walk' && grounded && f > 2) return Math.abs(e.x - B.x) <= 10 && Math.abs(e.y - B.y) <= 10;
    if (S.events.length > 20) S.events.length = 0;
  }
  return false;
}
// the guarantee: walk the graph path with the real physics and see the elf arrive
function escapeOk(r, ESC, i) {
  if (ESC.ok.has(i)) return ESC.ok.get(i);
  const path = escapePath(ESC, i), S = simRoom(r), e = S._e;
  let good = ESC.dist[i] >= 0;
  for (let k = 1; k < path.length && good; k++) {
    const arc = ESC.arcs[path[k - 1]].find(a => a.to === path[k]);
    good = !!arc && replayEdge(S, e, ESC.N.nodes[path[k - 1]], ESC.N.nodes[path[k]], arc.k);
  }
  if (good && ESC.dist[path[path.length - 1]] !== 0) good = false;
  ESC.ok.set(i, good);
  return good;
}
// how many separate mouths does a cave have? (contiguous columns where its air reaches the sky)
function caveExits(r, cave) {
  const midX = Math.round((cave.x0 + cave.x1) / 2), fy = cave.floor(midX);
  const topY = Math.max(2, fy - CAVE_H - 70);
  const seen = new Uint8Array(W * H), stack = [(fy - 4) * W + midX], cells = [];
  while (stack.length) {
    const k = stack.pop();
    if (seen[k]) continue;
    const x = k % W, y = (k - x) / W;
    if (y < topY || y > fy + 2 || x < 1 || x >= W - 1 || r.grid[k] === 1) continue;
    seen[k] = 1; cells.push(k);
    stack.push(k + 1, k - 1, k + W, k - W);
  }
  const vent = new Set();
  for (const k of cells) {
    const x = k % W, y = (k - x) / W;
    if (seen[k - W]) continue;                        // not the roof of the flooded region
    let open = true;
    for (let yy = y - 1; yy > 0; yy -= 2) if (r.grid[yy * W + x] === 1) { open = false; break; }
    if (open) vent.add(x);
  }
  const xs = Array.from(vent).sort((a, b) => a - b);
  let runs = 0, prev = -99;
  for (const x of xs) { if (x - prev > 2) runs++; prev = x; }
  return runs;
}
function cavesOk(r, T, ESC) {
  for (const c of T.caves) {
    if (caveExits(r, c) < 2) return false;            // a dead-end cave is not worth spawning in
    for (const sx of c.samples) {
      let n = null;
      for (let d = 0; d <= 3 && !n; d++) for (const yy of [c.floor(sx) - d, c.floor(sx) + d]) n = n || ESC.N.at.get(nodeKey(snapX(sx), yy));
      if (!n || ESC.dist[n.i] < 0) return false;      // cave floor not walkable back to the surface
    }
  }
  return true;
}
// The two new maps declare probe points (trench bays, dugouts, crater floors, house floors,
// cellars). A generation is only accepted if a real elf can walk/hop out of every one of them,
// which is the same guarantee cavesOk gives the older maps. A map that fails is rolled again.
function mapGateOk(r, T, ESC) {
  if (!T.probes) return true;
  const bad = [];
  for (const p of T.probes) {
    let n = null;
    for (let d = 0; d <= 20 && !n; d++) for (const yy of [p.y - d, p.y + d]) { const c = ESC.N.at.get(nodeKey(snapX(p.x), yy)); if (c) { n = c; break; } }
    if (!n || ESC.dist[n.i] < 0 || !escapeOk(r, ESC, n.i)) bad.push(p);
  }
  if (bad.length && process.env.JS_DEBUG) console.log('map gate rejected', bad.length + '/' + T.probes.length, bad.map(p => p.tag + '@' + p.x + ',' + p.y).join(','));
  return !bad.length;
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
  const forced = process.env.JS_MAP;
  r.mapName = (forced && MAPS.includes(forced)) ? forced : (r.mapPick && MAPS.includes(r.mapPick) ? r.mapPick : MAPS[Math.floor(Math.random() * MAPS.length)]);
  r.water = WATER;
  // generate, then reject any map whose lower levels do not open back onto the surface: a cave
  // with fewer than two walkable mouths is a trap, not a flanking route, so roll again.
  let T = null, ESC = null;
  for (let att = 0; att < 4 && !T; att++) {
    r.seed = Math.floor(Math.random() * 1e9);
    const g = genTerrain(r.seed, 0, r.mapName);
    r.grid = g.grid;
    const esc = escapeSet(r);
    if (cavesOk(r, g, esc) && mapGateOk(r, g, esc)) { T = g; ESC = esc; }
  }
  if (!T) { r.seed = Math.floor(Math.random() * 1e9); T = genTerrain(r.seed, 0, r.mapName); r.grid = T.grid; ESC = escapeSet(r); }
  r.esc = ESC; r.caves = T.caves;
  r.bridges = T.bridges; r.islands = T.islands; r.spawnX = T.spawn;
  r.trenches = T.trenches || []; r.mapCraters = T.craters || []; r.dugouts = T.dugouts || [];
  r.houses = T.houses || []; r.cellars = T.cellars || []; r.cover = T.cover || [];
  r.spans = spansOf(r.grid); r.spansDirty = false;
  r.squads = r.players.map((p, i) => {
    const d = DOCT[p.doctrine] || DOCT.tinsel;
    const names = NAMES.slice().sort(() => Math.random() - 0.5).slice(0, 3);
    return {
      pid: p.id, name: p.name, color: p.color, doctrine: p.doctrine, side: sideOf(p.side), ptr: 0,
      ammo: Object.assign({ shotgun: 4, airstrike: d.strikes, flask: 2, teleport: d.teleports, grenade: 3, drones: 1, mortar: d.mortars, bazooka: d.bazooka | 0, satellite: d.satellite | 0, neuralizer: d.neuralizer | 0 }, d.tool ? { [d.tool]: d.toolN } : {}),
      elves: names.map((nm, k) => ({
        id: i * 3 + k, sq: i, idx: k, name: (k === 0 ? 'Gen. ' : k === 1 ? 'Sgt. ' : 'Pvt. ') + nm,
        x: 0, y: 0, vx: 0, vy: 0, hp: d.hp, maxhp: d.hp, alive: true, face: i % 2 ? -1 : 1,
        aim: 30, air: true, peakY: 0, jumps: 0, say: '', sayUntil: 0, sayCool: 0, weapon: 'rifle', pow: 0,
      })),
    };
  });
  // spawns: every walkable platform top is a candidate - surface or lower level - but a candidate
  // is only used once the reachability check says a real elf can walk/hop from it back up to the
  // open surface. Caves are spawnable again; no squad can start locked in.
  const cand = [];
  const platW = (x, y) => {          // walkable extent of the platform under (x, y), capped at ~96px
    let lo = x, hi = x;
    for (const dir of [-1, 1]) {
      let cx = x, cy = y;
      for (let k = 0; k < 12; k++) {
        const nx = cx + dir * 4; let ok = false;
        for (const d of [0, -1, 1, -2, 2, -3, 3, -4, 4, -6, 6, -8, 8]) if (canStand(r, nx, cy + d) && !canStand(r, nx, cy + d + 1)) { cx = nx; cy += d; ok = true; break; }
        if (!ok) break;
      }
      if (dir < 0) lo = cx; else hi = cx;
    }
    return hi - lo;
  };
  const why = { water: 0, thin: 0, narrow: 0, trapped: 0, ok: 0 };
  for (const node of ESC.N.nodes) {
    if (ESC.dist[node.i] < 0) { why.trapped++; continue; }        // no walk/hop route back to the surface
    if (node.y > r.water - 70) { why.water++; continue; }
    let thin = true; for (let k = 6; k <= 10; k += 4) if (!solid(r, node.x, node.y + k)) { thin = false; break; }
    if (!thin) { why.thin++; continue; }
    let thick = true; for (let k = 6; k <= 36; k += 10) if (!solid(r, node.x, node.y + k)) { thick = false; break; }
    const w = platW(node.x, node.y);
    if (w < 90) { why.narrow++; continue; }
    why.ok++;
    cand.push({ x: node.x, y: node.y, w, thick, lower: !node.surf, node });
  }
  // each squad gets its own slice of the map width; its three elves are spread across that slice
  if (process.env.JS_DEBUG) console.log('cand reasons', JSON.stringify(why));
  const ALL = cand, THICK = cand.filter(c => c.thick);
  let SOLO = THICK;
  const pickTriple = (pool, placed, minEnemy, minGap, maxSpan, mix) => {
    if (pool.length < 3) return null;
    let best = null;
    for (let att = 0; att < 100; att++) {
      const t = [0, 0, 0].map(() => pool[Math.floor(Math.random() * pool.length)]);
      if (new Set(t).size < 3) continue;
      // mix: exactly one elf of the three starts on a lower level (a split squad)
      if (mix && t.filter(q => q.lower).length !== 1) continue;
      const xs = t.map(q => q.x).sort((p, q) => p - q), gap = Math.min(xs[1] - xs[0], xs[2] - xs[1]);
      if (gap < minGap || (maxSpan && xs[2] - xs[0] > maxSpan)) continue;
      let md = 1e9; for (const q of t) for (const o of placed) md = Math.min(md, Math.hypot(q.x - o.x, q.y - o.y));
      if (md < minEnemy) continue;
      // a squad that starts mostly on the surface opens more readably; a cave spawn is a bonus
      const score = (xs[2] - xs[0]) + gap * 0.5 + (t.filter(q => !q.lower).length >= 2 ? 90 : 0) + Math.random() * 60;
      if (!best || score > best.score) best = { t, score };
    }
    return best && best.t;
  };
  // about one squad in four gets an elf on a lower level; the rest open spread out on the surface
  const pickAny = (pool, placed, minEnemy, minGap, maxSpan) => {
    if (pool.length && Math.random() < 0.28 && pool.some(c => c.lower)) {
      const g = pickTriple(pool, placed, minEnemy, minGap, maxSpan, 1);
      if (g) return g;
    }
    return pickTriple(pool, placed, minEnemy, minGap, maxSpan, 0);
  };
  const placeAll = (minEnemy, minGap, widen, ord) => {
    const groups = [], placed = [];
    for (let k = 0; k < n; k++) {
      const i = ord ? ord[k] : k;
      const lo = 40 + (W - 80) * i / n, hi = 40 + (W - 80) * (i + 1) / n;
      const g = pickAny(SOLO.filter(c => c.x >= lo - widen && c.x <= hi + widen && !placed.includes(c)), placed, minEnemy, minGap);
      if (!g) return null;
      g.sort((p, q) => p.x - q.x); groups[i] = g; placed.push(...g);
    }
    for (let i = 0; i < n; i++) if (!groups[i]) return null;
    return groups;
  };
  // two players: placing the second half first often leaves the first half more room, because the
  // first squad placed always grabs the widest ground in its slice. Try both orders, keep the
  // layout whose squads are spread the most.
  const placeAllBest = (minEnemy, minGap, widen) => {
    const ords = n === 2 ? [[0, 1], [1, 0]] : [null];
    let best = null, bestScore = -1;
    for (const ord of ords) {
      const g = placeAll(minEnemy, minGap, widen, ord);
      if (!g) continue;
      const spread = Math.min(...g.map(q => q[q.length - 1].x - q[0].x));
      const ctr = n === 2 ? Math.abs((g[0][0].x + g[0][2].x) / 2 - (g[1][0].x + g[1][2].x) / 2) : 1e4;
      const sc = Math.min(spread, 460) + 0.5 * Math.min(ctr, 900);
      if (sc > bestScore) { bestScore = sc; best = g; }
    }
    return best;
  };
  const placeGlobal = (minEnemy, minGap) => {   // 3-4 players: search whole-map layouts, keep the widest one
    let best = null;
    for (let rs = 0; rs < 20; rs++) {
      const placed = [], groups = []; let ok = true;
      for (let i = 0; i < n && ok; i++) {
        const g = pickAny(SOLO.filter(c => !placed.includes(c)), placed, minEnemy, minGap, 540);
        if (!g) { ok = false; break; }
        g.sort((p, q) => p.x - q.x); groups.push(g); placed.push(...g);
      }
      if (!ok) continue;
      const xs = placed.map(c => c.x), cov = Math.max(...xs) - Math.min(...xs);
      if (!best || cov > best.cov) best = { groups, cov };
    }
    return best && best.groups.sort((p, q) => p[0].x - q[0].x);
  };
  const placeSpawns = () => {
    let found = null;
    for (const pool of [THICK, ALL]) {   // solid ground first; thin floating ledges only if there is no other way
      SOLO = pool;
      if (n >= 3) for (const [me, mg] of [[420, 140], [340, 115], [280, 95], [230, 78], [195, 62], [172, 50]]) { found = placeGlobal(me, mg); if (found) break; }
      if (!found) for (const [me, mg] of [[460, 200], [400, 180], [350, 160], [300, 140], [255, 120], [210, 100], [175, 85]]) { for (const wd of [0, 150, 330, 600]) { found = placeAllBest(me, mg, wd); if (found) break; } if (found) break; }
      if (found) break;
    }
    if (!found && process.env.JS_DEBUG) console.log('SPAWN FALLBACK', r.mapName, n, 'cand', cand.length, 'solo', SOLO.length);
    if (!found) {   // last resort: relax the spacing rules step by step, squads keep their own side
      SOLO = ALL;
      for (const [me, mg] of [[80, 40], [40, 20], [1, 0]]) { const g = placeAll(me, mg, 1000); if (g) { found = g; break; } }   // was: consider(g), an undefined function - never reached until now
    }
    if (!found && gateBest) found = gateBest;
    if (!found) {   // spread the open ground we do have evenly left-to-right, three per squad
      const pool = (SOLO.length >= 3 * n ? SOLO : cand).slice().sort((p, q) => p.x - q.x), pick = [];
      if (pool.length >= 3 * n) { for (let i = 0; i < 3 * n; i++) pick.push(pool[Math.min(pool.length - 1, Math.round((i + 0.5) * pool.length / (3 * n) - 0.5))]); found = []; for (let i = 0; i < n; i++) found.push(pick.slice(i * 3, i * 3 + 3)); }
    }
    return found;
  };
  let found = null;
  for (let att = 0; att < 4; att++) {
    found = placeSpawns();
    if (!found) break;
    const bad = [];
    for (const g of found) for (const c of g) if (!escapeOk(r, ESC, c.node.i)) bad.push(c);
    if (!bad.length) break;
    if (process.env.JS_DEBUG) console.log('spawn exact check rejected', bad.length, r.mapName);
    for (const c of bad) { const i = cand.indexOf(c); if (i >= 0) cand.splice(i, 1); }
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
  // neuralizer return point: the exact spawn each elf was placed on, before any terrain is touched
  for (const e of allElves(r)) { e.sx = Math.round(e.x); e.sy = Math.round(e.y); }
  r.state = 'playing'; r.phase = 'resolve'; r.resolveT = 0.5; r.time = 0; r.timers = [];
  r.proj = []; r.sleigh = null; r.sqCur = -1; r.turn = null; r.winner = null; r.wind = 0;
  r.fired = false; r.shotLock = null; r.shotsLeft = 2; r.inp = { l: 0, r: 0 }; r.events = []; r.craters = 0; r.pid = 0; r.tool = {}; r.walkLeft = 0; r.walkMax = 1; r.pickGrace = 0; r.crates = []; r.cid = 0; r.water = WATER; r.turnCount = 0; r.enemyHit = false;
  r.mines = []; r.mid = 0; r.sat = null; r.mineDepth = 0;
  // guaranteed supplies inside the lower levels: a reason to take the cave route
  for (const c of T.crates) r.crates.push({ id: ++r.cid, x: c.x, y: c.y, vy: 0, kind: c.kind, landed: true, fixed: true, tag: c.tag });
  bcast(r, startMsg(r, r.spans));
}

function startMsg(r, spans) {
  return {
    t: 'start', W, H, WATER, water: r.water, map: r.mapName, seed: r.seed, spans, bridges: r.bridges,
    squads: r.squads.map(q => ({ name: q.name, color: q.color, doctrine: q.doctrine, side: sideOf(q.side), pid: q.pid, elves: q.elves.map(e => ({ id: e.id, name: e.name })) })),
  };
}
function roomSpans(r) {   // rejoin used to rescan all 2.88M cells; only redo it when terrain changed
  if (!r.spans || r.spansDirty) { r.spans = spansOf(r.grid); r.spansDirty = false; }
  return r.spans;
}
const allElves = r => r.squads.flatMap(s => s.elves);
const activeElf = r => (r.turn ? r.squads[r.turn.sq].elves[r.turn.idx] : null);
const officerAlive = sq => sq.elves[0].alive;
// which weapons a squad may even select on the client: doctrine/ammo gate, no ammo spent here
function canWield(r, sq, w) {
  const dc = DOCT[sq.doctrine], ammo = sq.ammo;
  if (w === 'bazooka') return !!dc.bazooka;
  if (w === 'satellite') return (ammo.satellite | 0) > 0;
  if (w === 'neuralizer') return (ammo.neuralizer | 0) > 0;
  if (w === 'mine') return (ammo.mine | 0) > 0;
  return true;
}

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
  mineBlast(r, x, y, rad);   // any blast reaching a mine sets it off (chain reaction, depth-guarded)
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

// ---------- satellite (Polar Intelligence) ----------
// one drilled/scorched column: {yt: first surface (-1 = open sky), y1: where the carve ends}
function satShaft(r, x, depth) {
  x = Math.max(0, Math.min(W - 1, Math.round(x)));
  let yt = -1;
  for (let y = 0; y < H; y++) if (solid(r, x, y)) { yt = y; break; }
  if (yt < 0) return { yt: -1, y1: 0 };
  const cap = Math.min(r.water - SAT.WATERMIN, yt + SAT.MAXD);           // never below water-90, never > 130px of solid
  return { yt, y1: Math.max(yt, Math.min(H - 2, yt + depth, cap)) };
}
// a widened beam: one centre shaft + two shallow flank scorches. The exact carve profile is sent to the
// client as `cuts` = [[x, yTop, yBot, halfWidth], ...] so it mirrors the grid without assuming anything.
function satBeam(r, col, x) {
  x = Math.max(0, Math.min(W - 1, Math.round(x)));
  const c = satShaft(r, x, SAT.DEPTH);
  if (c.y1 <= 0) { ev(r, { k: 'beam', col, x, y0: 0, y1: 0, cuts: [] }); return; }   // open column: beam fizzles in the air
  const cuts = [[x, 0, c.y1, SAT.HW]];
  const flanks = [];
  for (const s of [-1, 1]) {
    const fx = Math.max(0, Math.min(W - 1, x + s * SAT.FOFF));
    const f = satShaft(r, fx, SAT.FDEPTH);
    if (f.y1 > 0) { cuts.push([fx, 0, f.y1, SAT.FHW]); flanks.push({ x: fx, y1: f.y1 }); }
  }
  for (const [cx, yt, yb, hw] of cuts) for (let y = yt; y <= yb; y += 4) carve(r.grid, cx, y, hw);
  r.spansDirty = true;                                                   // terrain changed
  ev(r, { k: 'beam', col, x, y0: 0, y1: c.y1, cuts });
  for (const e of allElves(r)) {
    if (!e.alive) continue;
    if (Math.abs(e.x - x) <= SAT.HW + 4 && e.y >= 0 && e.y <= c.y1 + 4) hurt(r, e, SAT.DMG, 0, -SAT.KB);
    else if (e.y >= 0 && flanks.some(f => Math.abs(e.x - f.x) <= SAT.FHW + 4 && e.y <= f.y1 + 4)) hurt(r, e, SAT.FDMG, 0, -SAT.KB);
  }
  explode(r, x, Math.min(c.y1, r.water - SAT.WATERMIN - SAT.CR), SAT.CR, SAT.DR, SAT.BDMG, SAT.BKB, 1);
}

// ---------- neuralizer (Polar Intelligence) ----------
// is (x, y) a spot an elf can be dropped onto, not occupied by anyone else, not sealed in?
function dropSpot(r, x, y, self) {
  x = Math.round(x); y = Math.round(y);
  if (x < 10 || x > W - 10 || y < 12 || y > r.water - 12) return false;
  if (!canStand(r, x, y) || canStand(r, x, y + 1)) return false;
  if (!bodyFits(r, x, y)) return false;
  for (const t of allElves(r)) if (t !== self && t.alive && Math.abs(t.x - x) < 15 && Math.abs(t.y - y) < 30) return false;
  return true;
}
// nearest valid standing spot to the victim's recorded spawn: same height band preferred, max 140px
function spawnSpot(r, e) {
  if (e.sx == null || e.sy == null) return null;
  let best = null, bd = 1e9;
  for (let dx = 0; Math.abs(dx) <= NEURAL.SPOT_R; dx = dx > 0 ? -dx : -dx + 6) {
    const x = Math.round(e.sx + dx);
    for (let k = 0; k <= 80; k++) {                    // nearest standable row in this column first
      let y = null;
      for (const s of (k ? [1, -1] : [0])) {
        if (Math.hypot(dx, k * s) > NEURAL.SPOT_R) continue;
        if (dropSpot(r, x, e.sy + k * s, e)) { y = e.sy + k * s; break; }
      }
      if (y == null) continue;
      const d = Math.hypot(dx, y - e.sy), sc = d + Math.abs(y - e.sy) * 1.5;   // same height band wins
      if (sc < bd) { bd = sc; best = { x, y: Math.round(y) }; }
      break;
    }
  }
  return best;
}
// ray from the shooter's shoulder: terrain stops it, own squad is ignored, first enemy elf eats it
function neuralRay(r, e, ang) {
  const ox = e.x, oy = e.y - 18, cs = Math.cos(ang), sn = Math.sin(ang);
  let x2 = ox + cs * NEURAL.RANGE, y2 = oy + sn * NEURAL.RANGE;
  for (let d = 10; d <= NEURAL.RANGE; d += 3) {
    const x = ox + cs * d, y = oy + sn * d;
    if (x < 0 || x > W || y < 0 || y > H) { x2 = Math.max(0, Math.min(W, x)); y2 = Math.max(0, Math.min(H, y)); break; }
    if (solid(r, x, y)) { x2 = x; y2 = y; break; }
    let who = null;
    for (const t of allElves(r)) if (t.alive && t.sq !== e.sq && Math.abs(x - t.x) < 10 && y > t.y - 46 && y < t.y + 2) { who = t; break; }
    if (who) return { x2: x, y2: y, hit: who };
  }
  return { x2, y2, hit: null };
}

// ---------- mines (Polar Intelligence tool) ----------
function mineBoom(r, m) {
  if (m.dead) return;
  m.dead = true;
  explode(r, m.x, m.y - 4, MINE.CR, MINE.DR, MINE.DMG, MINE.KB, 1);   // normal boom event from explode()
}
// a crater/explosion reached the mines: chain them, but never recurse without bound
function mineBlast(r, x, y, rad) {
  if (!r || !r.mines || !r.mines.length) return;
  if ((r.mineDepth | 0) > 8) return;
  r.mineDepth = (r.mineDepth | 0) + 1;
  for (const m of r.mines.slice()) {
    if (m.dead) continue;
    if (Math.hypot(m.x - x, m.y - y) <= rad + MINE.CHAIN) mineBoom(r, m);
  }
  r.mineDepth--;
  if (r.mines.some(m => m.dead)) r.mines = r.mines.filter(m => !m.dead);
}
const mineGround = (r, m) => solid(r, m.x, m.y + 1) || solid(r, m.x - 4, m.y + 1) || solid(r, m.x + 4, m.y + 1);
function stepMines(r) {
  if (!r.mines || !r.mines.length) return;
  for (const m of r.mines) {
    if (m.dead) continue;
    if (!mineGround(r, m)) m.air = true;
    if (m.air) {                                   // the ground under it was blown away: it falls
      m.vy = Math.min(700, m.vy + GRAV * DT);
      m.y += m.vy * DT;
      if (m.y > r.water || m.y > H - 2) { ev(r, { k: 'splash', x: m.x, y: r.water }); m.dead = true; continue; }
      if (mineGround(r, m)) { m.air = false; m.vy = 0; }
    }
    if (!m.armed) continue;
    for (const e of allElves(r)) {
      if (!e.alive || e.sq === m.sq) continue;     // never the owner's own squad
      if (Math.abs(e.x - m.x) <= MINE.ARMH && Math.abs(e.y - m.y) <= MINE.ARMV) { mineBoom(r, m); break; }
    }
  }
  if (r.mines.some(m => m.dead)) r.mines = r.mines.filter(m => !m.dead);
}

// ---------- bazooka (Heavy only): ballistic arc + a purely visual loop on top ----------
// The TRUE flight path is exactly the mortar arc for the same aim and power (same launch-speed model,
// same shell gravity, same wind), so the spin can never move the landing point. The loop is an offset
// added on top of the arc: a circle of radius LOOP_R entered tangentially at the bottom, traversed once,
// always on the upper side of the arc, and exactly zero again when the loop phase ends.
const ROCKET = {
  V0: 150, VP: 900,        // launch speed = 150 + power*900 px/s, the mortar's model
  BOOST: 0.30,             // no terrain/elf collision in the first 0.30 s: never blows up in your face
  LOOP_T: 0.80, LOOP_R: 160,
  GRAV: SHELL_GRAV, WIND: 15,   // the mortar's ballistic constants: bazooka lands where the mortar would
  CR: 110, DR: 88, DMG: 45, KB: 900,       // 2.2x the mortar crater, mortar-like damage/splash
};
// ---------- Polar Intelligence kit ----------
// Satellite: two vertical beams drill a tapered shaft: an 8px-half-width centre column 110px below the
// first surface, plus two 6px-half-width flank scorches at +-20px, 50px deep. Never below water-90.
const SAT = {
  ARRIVE: 1.0,            // satellite is on screen (client draws from the 'sat' event / snapshot r.sat)
  RED: 1.2, GREEN: 1.7,   // beam fire times after the call, in sim seconds
  HW: 8, DEPTH: 110,      // centre column half width + depth below the first terrain surface
  FHW: 6, FOFF: 20, FDEPTH: 50,   // flank scorches: +-20px, half width 6, 50px deep
  DMG: 26, FDMG: 14, KB: 160,     // centre hit / flank hit damage, upward pop
  CR: 30, DR: 60, BDMG: 12, BKB: 380,   // small blast at the bottom of the shaft
  WATERMIN: 90,           // never carve below water - 90px (no punching an island's base into open water)
  MAXD: 130,              // never carve more than 130px of solid in one column
};
// Neuralizer: a 600px ray, stopped by terrain and by the first ENEMY elf; the victim is sent back to
// its recorded spawn (e.sx / e.sy), or to the nearest standing spot within 140px of it.
const NEURAL = { RANGE: 600, SPOT_R: 140, DAZE: 1.2 };
// Mine: a free tool action (key T), arms on the next turn, blows on enemy proximity or any blast.
const MINE = { MAX: 6, PER_TURN: 1, ARMH: 34, ARMV: 34, CR: 45, DR: 60, DMG: 40, KB: 800, CHAIN: 20 };

function rocketBoom(r, p) {
  p.dead = true;
  explode(r, p.x, p.y, ROCKET.CR, ROCKET.DR, ROCKET.DMG, ROCKET.KB, 1);
}
// the true flight path: exactly the mortar's arc (same semi-implicit integration as stepProj, so the
// bazooka lands on the same pixel the equivalent mortar shell would)
function rocketArcStep(r, p) {
  p.bvx += r.wind * ROCKET.WIND * DT; p.bvy += ROCKET.GRAV * DT;
  p.bx += p.bvx * DT; p.by += p.bvy * DT;
}
// the loop offset: a circle of radius R entered at its lowest point, moving along the arc tangent;
// zero at t = 0 and zero again at t = LOOP_T, never below the arc itself
function rocketLoopOffset(bvx, bvy, lt) {
  const th = 2 * Math.PI * Math.max(0, Math.min(1, lt / ROCKET.LOOP_T));   // 0 .. 2*PI
  const vl = Math.hypot(bvx, bvy) || 1, tx = bvx / vl, ty = bvy / vl;      // arc tangent
  const nx = ty, ny = -tx;                                                 // arc normal ("up")
  const R = ROCKET.LOOP_R;
  return { x: R * ((1 - Math.cos(th)) * nx + Math.sin(th) * tx), y: R * ((1 - Math.cos(th)) * ny + Math.sin(th) * ty) };
}
function stepRocket(r, p) {
  if (p.bx === undefined) {   // first tick: the arc starts at the muzzle with the launch velocity
    p.bx = p.x; p.by = p.y; p.bvx = p.vx; p.bvy = p.vy; p.t = 0; p.ph = 'boost'; p.pt = 0;
  }
  const px = p.x, py = p.y;
  p.t += DT;
  rocketArcStep(r, p);
  let nx = p.bx, ny = p.by;
  const lt = p.t - ROCKET.BOOST;
  p.ph = lt < 0 ? 'boost' : (lt < ROCKET.LOOP_T ? 'loop' : 'dive');
  p.pt = p.ph === 'boost' ? p.t : p.ph === 'loop' ? lt : p.t - ROCKET.BOOST - ROCKET.LOOP_T;
  if (p.ph === 'loop') { const o = rocketLoopOffset(p.bvx, p.bvy, lt); nx += o.x; ny += o.y; }   // visual offset
  const dx = nx - px, dy = ny - py, n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 3));
  if (p.ph !== 'boost') {
    for (let i = 0; i < n; i++) {
      p.x = px + (dx * (i + 1)) / n; p.y = py + (dy * (i + 1)) / n;
      if (p.y > r.water && !solid(r, p.x, p.y)) { ev(r, { k: 'splash', x: p.x, y: r.water }); p.dead = true; return; }
      if (p.x < 0 || p.x > W || p.y > H) {   // edges: detonate in-world instead of escaping / throwing
        p.x = Math.max(0, Math.min(W, p.x)); p.y = Math.max(0, Math.min(H - 1, p.y));
        rocketBoom(r, p); return;
      }
      if (solid(r, p.x, p.y) || hitElf(r, p.x, p.y, p.owner)) { rocketBoom(r, p); return; }
    }
  }
  p.x = nx; p.y = ny;
  p.vx = dx / DT; p.vy = dy / DT;   // heading for the client = the real (loop-drawn) velocity direction
}

function spawnBullet(r, kind, x, y, ang, speed, o) {  r.proj.push(Object.assign({ id: ++r.pid, k: kind, x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, age: 0, dist: 0, maxDist: 2400, owner: -1, dmg: 10, kb: 100, cr: 6, mult: 1 }, o));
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
  if (w === 'bazooka' && ((ammo.bazooka | 0) <= 0 || !dc.bazooka)) return;   // Heavy only, 3 per match
  if (w === 'satellite' && ((ammo.satellite | 0) <= 0 || !officerAlive(sq))) return;   // Intel only, needs the General
  if (w === 'neuralizer' && (ammo.neuralizer | 0) <= 0) return;                        // Intel only
  if (w === 'mine' && ((ammo.mine | 0) <= 0 || (r.tool.mine | 0) >= MINE.PER_TURN || (r.mines || []).length >= MINE.MAX)) return;
  if ((w === 'grapple' || w === 'wall' || w === 'dash') && ((ammo[w] | 0) <= 0 || (r.tool[w] | 0) >= (w === 'grapple' ? 2 : 1))) return;
  e.weapon = w;
  const aimRad = (Math.max(-85, Math.min(85, e.aim)) * Math.PI) / 180;
  const ang = e.face > 0 ? -aimRad : Math.PI + aimRad;
  const hc = dc === DOCT.command && officerAlive(sq);
  const ox = e.x, oy = e.y - 18; // shoulder pivot; muzzle is cosmetic
  const p = Math.max(0, Math.min(1, +m.p || 0));
  let endsTurn = true;
  r.touched = true; sq.afk = 0;
  osay(r, sq, { airstrike: 'airstrike', flask: 'flask', teleport: 'tele', grenade: 'nade', drones: 'drones', bazooka: 'bazooka', grapple: 'tool', wall: 'tool', dash: 'tool', satellite: 'satellite', neuralizer: 'neural', mine: 'mine' }[w] || 'fire', true);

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
  } else if (w === 'bazooka') {
    ammo.bazooka--;
    const v = ROCKET.V0 + p * ROCKET.VP;
    spawnBullet(r, 'rocket', ox, oy, ang, v, { owner: e.id, maxDist: 1e9, ph: 'boost', pt: 0, aim: ang });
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
  } else if (w === 'mine') {
    ammo.mine--; r.tool.mine = (r.tool.mine | 0) + 1;
    const mn = { id: ++r.mid, x: Math.round(e.x), y: Math.round(e.y), sq: e.sq, armed: 0, vy: 0, air: false, dead: false, turn: r.turnCount };
    r.mines.push(mn);
    ev(r, { k: 'mine', id: mn.id, x: mn.x, y: mn.y });
    if (r.mines.length >= 4) say(e, 'THAT IS A LOT OF MINES, SOLDIER.', 1500, r.time);
    endsTurn = false;                      // free tool action, like the grapple/wall/dash
  } else if (w === 'satellite') {
    ammo.satellite--;
    const cl = v => Math.max(30, Math.min(W - 30, Math.round(v)));
    const x1 = cl(+m.x || e.x);
    const x2 = (m.x2 != null && isFinite(+m.x2)) ? cl(+m.x2) : cl(x1 + (Math.random() < 0.5 ? -70 : 70));
    const t0 = +r.time.toFixed(2);
    r.sat = { x1, x2, red: 0, green: 0, arr: 0, t0 };
    ev(r, { k: 'sat', side: sideOf(sq.side), x1, x2, t0 });
    r.timers.push({ at: r.time + SAT.ARRIVE, fn: () => { if (r.sat) r.sat.arr = 1; } });
    r.timers.push({ at: r.time + SAT.RED, fn: () => { if (r.sat) r.sat.red = 1; satBeam(r, 'red', x1); } });
    r.timers.push({ at: r.time + SAT.GREEN, fn: () => { if (r.sat) r.sat.green = 1; satBeam(r, 'green', x2); r.sat = null; } });
  } else if (w === 'neuralizer') {
    ammo.neuralizer--;
    const ray = neuralRay(r, e, ang), victim = ray.hit;
    const dest = victim ? spawnSpot(r, victim) : null;
    const fizz = victim && !dest ? 1 : 0;   // hit, but nowhere legal to send them back to
    ev(r, { k: 'neural', id: victim ? victim.id : 0, x1: Math.round(ox), y1: Math.round(oy), x2: Math.round(ray.x2), y2: Math.round(ray.y2),
      tx: dest ? dest.x : null, ty: dest ? dest.y : null, hit: victim && dest ? 1 : 0, fizz });
    if (victim && dest) {
      ev(r, { k: 'tp', x: victim.x, y: victim.y - 14, x2: dest.x, y2: dest.y - 14 });
      victim.x = dest.x; victim.y = dest.y;
      victim.vx = 0; victim.vy = 0; victim.air = false; victim.wasG = true; victim.coyote = 0;
      victim.peakY = dest.y; victim.dazeUntil = r.time + NEURAL.DAZE;   // no damage: reset fall tracking
      say(victim, 'I SAW NOTHING.', 1500, r.time);
    } else if (victim) say(victim, 'WAIT. WHERE AM I?', 1500, r.time);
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
    if (p.k === 'rocket') { stepRocket(r, p); if (!p.dead) out.push(p); continue; }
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
    for (const mn of r.mines) if (!mn.armed && r.turnCount > mn.turn) mn.armed = 1;   // mines arm on the next turn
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
  stepProj(r); stepSleigh(r); stepCrates(r); stepMines(r);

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
    el: allElves(r).map(e => ({ id: e.id, x: +e.x.toFixed(1), y: +e.y.toFixed(1), hp: e.hp, mh: e.maxhp, f: e.face, a: Math.round(e.aim), al: e.alive ? 1 : 0, w: e.weapon, p: +(e.pow || 0).toFixed(2), s: e.say, g: e.air ? 0 : 1, gr: e.grap ? [Math.round(e.grap.tx), Math.round(e.grap.ty)] : 0, dh: e.dash ? 1 : 0, dz: e.dazeUntil && r.time < e.dazeUntil ? 1 : 0 })),
    pr: r.proj.map(p => [p.k, +p.x.toFixed(1), +p.y.toFixed(1), +Math.atan2(p.vy, p.vx).toFixed(2), p.id, p.fuse !== undefined ? +p.fuse.toFixed(1) : 0]),
    cr: (r.crates || []).map(c => [c.id, Math.round(c.x), Math.round(c.y), c.kind, c.landed ? 1 : 0]),
    mn: (r.mines || []).map(m => [m.id, Math.round(m.x), Math.round(m.y), m.sq, m.armed ? 1 : 0]),
    sat: r.sat ? { x1: r.sat.x1, x2: r.sat.x2, arr: r.sat.arr, red: r.sat.red, green: r.sat.green, t0: r.sat.t0 } : null,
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
  const T = genTerrain(20261125, 0, style), tw = 320, th = Math.round(tw * H / W), sc = W / tw, out = Buffer.alloc(tw * th * 3);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    let n = 0; for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 5; dx++) n += T.grid[Math.min(H - 1, Math.floor((y * sc) + dy)) * W + Math.min(W - 1, Math.floor((x * sc) + dx))];
    const f = n / 25, wy = y * sc, o = (y * tw + x) * 3;
    const PAL = {
      frozen_lake:    { sky: [12, 24, 70, 40, 60, 90], g: [118, 82, 54], w: [40, 110, 190] },
      workshop_caves: { sky: [12, 24, 70, 40, 60, 90], g: [118, 82, 54], w: [40, 110, 190] },
      candy_forest:   { sky: [12, 24, 70, 40, 60, 90], g: [118, 82, 54], w: [40, 110, 190] },
      frostbite_trenches: { sky: [8, 14, 46, 26, 44, 96], g: [126, 90, 62], w: [36, 96, 172] },
      gingerbread_village: { sky: [26, 12, 34, 44, 26, 66], g: [150, 100, 60], w: [40, 110, 190] },
    };
    const pal = PAL[style] || PAL.frozen_lake;
    const sky = [pal.sky[0] + wy / H * pal.sky[3], pal.sky[1] + wy / H * pal.sky[4], pal.sky[2] + wy / H * pal.sky[5]];
    let c = wy > WATER ? pal.w : sky;
    const snowTop = f > 0.5 && (y < 2 || !T.grid[Math.min(H - 1, Math.floor((y - 5) * sc)) * W + Math.min(W - 1, Math.floor(x * sc))]);
    const g = snowTop ? [245, 250, 255] : pal.g;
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
        if (WEAPONS.includes(m.w) && !r.shotLock && canWield(r, r.squads[act.sq], m.w)) act.weapon = m.w;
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
module.exports = { server, rooms, _t: { startGame, tickRoom, doFire, handle, stepElf, DOCT, solid, canStand, kill, hurt, snapshot, hostGone, quitRoom, leave, roomSpans, spansOf, bcast, explode, crater, ROCKET, satBeam, satShaft, neuralRay, spawnSpot, stepMines, mineBoom, mineBlast, canWield, bodyFits, officerAlive, SAT, NEURAL, MINE,
  W, H, WATER, genTerrain, genTrenches, genVillage, mapGateOk, escapeSet, escapeOk, caveExits, cavesOk, MV, CAVE_H, CAVE_DROP, MAPS } };

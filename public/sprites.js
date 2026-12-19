'use strict';
// Jingle Shells art: procedural 8-bit sprites, terrain texture, backdrop, props. No external assets.
window.Art = (() => {
// world size: the server's start message sets this (setWorld), the values here are the v2 defaults
let W = 2400, H = 1200, WATER = 1120;
function setWorld(w, h, wa) { W = w; H = h; WATER = wa; }
let TEAM = null;
const hex2rgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const sh = (h, a) => { const f = v => Math.max(0, Math.min(255, v + a)); return '#' + hex2rgb(h).map(v => f(v).toString(16).padStart(2, '0')).join(''); };
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const BASE = { o: '#14172b', s: '#f4b98c', S: '#d68e63', w: '#f6f8ff', y: '#ffd23f', r: '#d62839', R: '#8c1d2b', G: '#3f5a2a', g: '#5f8a3c', k: '#222733', K: '#454c5c', b: '#5b351d', B: '#3a2113', n: '#a0642c', p: '#46552f', P: '#2f3b20', e: '#111111', M: '#8a1630', W: '#d9dde6', a: '#d98a1c', A: '#ffc04a', u: '#8fc6f2', U: '#5a8ccf' };

function make(rows, pal, sc) {
  const w = Math.max(...rows.map(r => r.length)), c = cv(w * sc, rows.length * sc), x = c.getContext('2d');
  rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const col = pal[r[i]]; if (col) { x.fillStyle = col; x.fillRect(i * sc, j * sc, sc, sc); } } });
  return c;
}

// ---------- elf sprites: shapes painted on a 16x24 grid; dark outline + team-colour halo added automatically ----------
const TEAMDEF = {
  red:    { main: '#d62839', dark: '#8c1d2b', light: '#ff7a86', halo: '#ff3040', ins: ['.#.', '###', '.#.'], insc: 'w' },
  blue:   { main: '#2f6fe0', dark: '#1b3f96', light: '#8ab8ff', halo: '#3fb0ff', ins: ['#.#', '.#.', '#.#'], insc: 'w' },
  gold:   { main: '#e8b923', dark: '#9c7410', light: '#fff0a0', halo: '#ffe040', ins: ['###', '...', '###'], insc: 'D' },
  purple: { main: '#b13fd1', dark: '#6a2288', light: '#e594ff', halo: '#e070ff', ins: ['.#.', '#.#', '.#.'], insc: 'w' },
  flash:  { main: '#ffffff', dark: '#ccd3e8', light: '#ffffff', halo: '#ffffff', ins: ['...', '...', '...'], insc: 'w' },
};
TEAM = { red: TEAMDEF.red.main, blue: TEAMDEF.blue.main, gold: TEAMDEF.gold.main, purple: TEAMDEF.purple.main, flash: '#ffffff' };
const TEAM_NAMES = { red: 'Crimson Cane Corps', blue: 'Frostbite Brigade', gold: 'Golden Bell Battalion', purple: 'Plum Pudding Platoon' };
const ELF_R = 24, ELF_C = 16;
// ---- doctrine 'intel' (Polar Intelligence) ----------------------------------------------
// Suit-and-sunglasses agents for the privates; the Field Officer is a Military Intelligence
// General in a peaked cap. The General's uniform is coloured by FACTION ('loyal'/'rebel'),
// while the team colour stays visible on the private's tie/armband and the General's tie.
// Both are painted on EXACTLY the normal grunt/general skeleton (same legs, ears, head box,
// 24-row layout) and only the clothing pixels differ, so they stay one art family.
const INTEL_SIDE = {
  rebel: { u: '#2d5a3a', uD: '#234a30', v: '#cfd6e8', V: '#0b0d18' },   // dark green + silver
  loyal: { u: '#f2f4fa', uD: '#c3c9d6', v: '#22262f', V: '#0b0d18' },   // white + black trim
};
// team colour -> the faction it usually belongs to (used only when no side is supplied)
const SIDE_OF = { red: 'loyal', gold: 'loyal', blue: 'rebel', purple: 'rebel', flash: 'loyal' };
const sideOfTeam = (team, side) => (side === 'rebel' || side === 'loyal') ? side : (SIDE_OF[team] || 'loyal');
function paintIntel(role, frame, td, sid) {
  const g = Array.from({ length: ELF_R }, () => Array(ELF_C).fill('.'));
  const px = (r, c, ch) => { if (r >= 0 && r < ELF_R && c >= 0 && c < ELF_C) g[r][c] = ch; };
  const hl = (r, c0, c1, ch) => { for (let c = c0; c <= c1; c++) px(r, c, ch); };
  const side = sid === 'rebel' ? 'rebel' : 'loyal';
  // legs: identical stride geometry to paintElf — black trousers, black shoes
  const A = frame === 1 ? 4 : frame === 2 ? 5 : 5, B = frame === 1 ? 11 : frame === 2 ? 10 : 11;
  const air = frame === 2;
  for (const L of [A, B]) {
    hl(18, L - 1, L + 1, 'J');
    const last = air ? 20 : 21, br = air ? 21 : 22;
    for (let r = 19; r <= last; r++) { hl(r, L - 1, L + 1, 'j'); px(r, L - 1, 'J'); }
    hl(br, L - 2, L + 1, 'k'); hl(br + 1, L - 2, L + 2, 'k');
  }
  // pointy elf ear — the same block the regular elf uses, so the agents stay recognisably elves
  px(5, 0, 'S'); px(6, 0, 'S'); px(6, 1, 'S'); px(7, 0, 'S'); px(7, 1, 'S'); px(7, 2, 'S');
  hl(8, 0, 3, 'S'); hl(9, 1, 3, 'S'); hl(10, 2, 3, 'S'); px(7, 1, 'q'); px(8, 1, 'q'); px(8, 2, 'q'); px(9, 2, 'q');
  // head box, same rows/cols as the regular elf
  hl(8, 4, 13, 's'); hl(11, 4, 13, 's'); hl(12, 5, 12, 's');
  px(10, 14, 'S'); px(11, 14, 'S');
  if (!role) {
    // AGENT — short dark hair (3 rows, cap-shaped, ears still out), suit, white shirt, team tie
    hl(5, 7, 10, 'a'); hl(6, 5, 12, 'a'); hl(7, 3, 13, 'a'); hl(5, 8, 9, 'A'); px(6, 5, 'A');
    // sunglasses: solid 2-row bar, 8px wide (eyes are 2px), 1px skin gap above and below, one glint
    hl(9, 5, 12, 'k'); hl(10, 5, 12, 'k'); px(9, 6, 'W');
    px(11, 9, 'S');                                        // nose
    hl(12, 10, 11, 'm');                                   // flat deadpan mouth
    // suit jacket: charcoal #2a2f45 with a darker edge, light shoulder highlights
    hl(13, 5, 12, 'j'); px(13, 5, 'J'); px(13, 12, 'J');
    hl(14, 4, 13, 'j'); hl(15, 4, 13, 'j'); hl(16, 4, 13, 'j'); hl(17, 4, 13, 'J');
    // big white shirt in a lapel V, closed by the jacket at row 16
    hl(13, 6, 11, 'w'); hl(14, 6, 11, 'w'); hl(15, 7, 10, 'w');
    // team-colour tie, knot to waist
    hl(13, 8, 9, 'T'); hl(14, 8, 9, 'T'); hl(15, 8, 9, 'T'); hl(16, 8, 9, 'T');
    // light shoulder edge + sleeves + team armband
    px(14, 4, 'l'); px(14, 13, 'l'); px(15, 4, 'J'); px(15, 13, 'J');
    hl(14, 3, 3, 'j'); hl(15, 3, 3, 'j'); hl(14, 14, 14, 'T'); hl(15, 14, 14, 'T');
  } else {
    // GENERAL — peaked cap (crown, band, peak), faction uniform, shades, medals, no moustache
    const band = side === 'rebel' ? 'X' : 'V', badge = side === 'rebel' ? 'W' : 'y';
    hl(1, 7, 10, 'x'); hl(2, 6, 11, 'x'); hl(3, 5, 12, 'x'); hl(4, 4, 13, 'x');
    hl(5, 4, 13, band); hl(6, 3, 14, 'V');                 // band + peak jutting forward
    px(4, 10, badge); px(4, 11, badge); px(5, 10, badge); px(5, 11, badge);
    hl(7, 4, 13, 's');                                     // forehead
    hl(9, 5, 12, 'k'); hl(10, 5, 12, 'k'); px(9, 6, 'W');  // same shades bar as the agents
    px(11, 9, 'S');                                        // nose
    hl(12, 10, 11, 'm');                                   // mouth, no moustache
    // tunic
    hl(13, 5, 12, 'x'); hl(13, 5, 'X'); hl(13, 12, 'X');
    hl(14, 4, 13, 'x'); hl(15, 4, 13, 'x'); hl(16, 4, 13, 'x');
    hl(14, 4, 'X'); hl(15, 4, 'X'); hl(16, 4, 'X'); hl(14, 13, 'X'); hl(15, 13, 'X'); hl(16, 13, 'X');
    hl(14, 3, 3, 'x'); hl(15, 3, 3, 'x'); hl(14, 14, 14, 'x'); hl(15, 14, 14, 'x');
    // shoulder boards + pips
    hl(13, 3, 4, 'v'); hl(13, 13, 14, 'v'); px(13, 3, badge); px(13, 14, badge);
    // black collar (loyal) around a team-colour tie
    if (side === 'loyal') { px(13, 6, 'V'); px(13, 7, 'V'); px(13, 10, 'V'); px(13, 11, 'V'); }
    hl(13, 8, 9, 'T'); hl(14, 8, 9, 'T'); hl(15, 8, 9, 'T');
    px(16, 9, 'v');                                        // tunic button
    // medal block (2x2 chest cluster: gold with a silver glint)
    px(14, 5, 'y'); px(14, 6, 'y'); px(15, 5, 'y'); px(15, 6, 'W');
    // black belt + buckle
    hl(17, 4, 13, 'V'); px(17, 8, 'y'); px(17, 9, 'y');
  }
  return g;
}
function paintElf(role, frame, doc, td, sid) {
  if (doc === 'intel') return paintIntel(role, frame, td, sid);
  const g = Array.from({ length: ELF_R }, () => Array(ELF_C).fill('.'));
  const px = (r, c, ch) => { if (r >= 0 && r < ELF_R && c >= 0 && c < ELF_C) g[r][c] = ch; };
  const hl = (r, c0, c1, ch) => { for (let c = c0; c <= c1; c++) px(r, c, ch); };
  // legs: striped stockings, curled-toe boots with a bell on the toe
  const A = frame === 1 ? 4 : frame === 2 ? 5 : 5, B = frame === 1 ? 11 : frame === 2 ? 10 : 11;
  const air = frame === 2;
  for (const L of [A, B]) {
    hl(18, L - 1, L + 1, 'd');
    const last = air ? 20 : 21;
    for (let r = 19; r <= last; r++) hl(r, L - 1, L + 1, r % 2 ? 'w' : 'r');
    const br = air ? 21 : 22;
    hl(br, L - 2, L + 1, 'b'); hl(br + 1, L - 2, L + 3, 'b');
    px(br, L + 2, 'b'); px(br - 1, L + 3, 'b'); px(br - 2, L + 3, 'y'); px(br - 2, L + 4, 'y');
  }
  // coat
  hl(13, 5, 12, 't');
  for (let r = 14; r <= 17; r++) hl(r, 4, 13, 'c');
  for (let r = 14; r <= 16; r++) px(r, 4, 'C');
  hl(16, 4, 13, 'k'); px(16, 9, 'y'); px(16, 10, 'y');
  hl(17, 4, 13, 'C');
  px(14, 3, 'C'); px(15, 3, 'C'); px(14, 14, 'c'); px(15, 14, 'c');
  // head, big pointed ears
  hl(8, 4, 13, 's'); hl(9, 4, 13, 's'); hl(10, 4, 13, 's'); hl(11, 4, 13, 's'); hl(12, 5, 12, 's');
  px(10, 14, 'S'); px(11, 14, 'S');
  px(5, 0, 'S'); px(6, 0, 'S'); px(6, 1, 'S'); px(7, 0, 'S'); px(7, 1, 'S'); px(7, 2, 'S'); hl(8, 0, 3, 'S'); hl(9, 1, 3, 'S'); hl(10, 2, 3, 'S'); px(7, 1, 'q'); px(8, 1, 'q'); px(8, 2, 'q'); px(9, 2, 'q');
  px(9, 10, 'w'); px(9, 11, 'e'); px(10, 10, 'w'); px(10, 11, 'e');
  px(11, 8, 'q'); px(11, 9, 'q'); px(12, 11, 'm'); px(12, 12, 'm');
  // team insignia on the chest
  const ic = role ? 5 : 6;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (td.ins[i][j] === '#') px(14 + i, ic + j, td.insc);
  if (!role) {
    // grunt: floppy elf hat, tip flops back with a bell
    hl(7, 3, 14, 't');
    hl(6, 4, 13, 'H'); hl(5, 4, 12, 'H'); hl(4, 5, 11, 'H'); hl(3, 5, 10, 'H'); hl(2, 4, 8, 'H'); hl(1, 3, 6, 'H');
    hl(0, 1, 2, 'y'); hl(1, 1, 2, 'y');
    px(5, 6, 'h'); px(5, 7, 'h'); px(4, 7, 'h'); px(3, 7, 'h'); px(6, 6, 'h');
    hl(6, 12, 13, 'D'); px(5, 12, 'D'); px(4, 11, 'D'); px(3, 10, 'D');
  } else {
    // general: beret, bushy white brow, handlebar moustache, candy-cane cigar, epaulettes, medals
    hl(2, 9, 10, 'H'); hl(3, 7, 13, 'H'); hl(4, 4, 14, 'H'); hl(5, 3, 14, 'H'); hl(6, 3, 13, 'H'); hl(7, 4, 13, 'D');
    hl(4, 6, 8, 'h'); px(5, 6, 'h'); px(5, 7, 'h'); hl(6, 11, 12, 'y'); px(5, 12, 'y');
    hl(8, 10, 12, 'w');
    hl(11, 8, 13, 'w'); px(12, 8, 'w'); px(12, 13, 'w');
    const cig = 'rwrwr'; for (let i = 0; i < 5; i++) px(12, 11 + i - (i > 1 ? 0 : 0), cig[i]); px(11, 15, 'y'); px(10, 15, 'W');
    hl(13, 3, 4, 'y'); hl(13, 13, 14, 'y'); px(14, 3, 'y'); px(14, 14, 'y');
    px(14, 10, 'r'); px(14, 11, 'y'); px(14, 12, 'u'); px(15, 10, 'y'); px(15, 11, 'r'); px(15, 12, 'y');
  }
  // doctrine gear
  if (doc === 'tinsel') { for (let c = 4; c <= 13; c++) px(13, c, c % 2 ? 'y' : 'W'); px(14, 3, 'y'); px(15, 3, 'W'); px(16, 3, 'y'); }
  else if (doc === 'heavy') { hl(17, 4, 13, 'n'); px(14, 3, 'n'); px(15, 3, 'w'); px(14, 14, 'n'); px(15, 14, 'w'); }
  else if (doc === 'bruiser') { for (let i = 0; i < 5; i++) { const c = 5 + Math.round(i * 7 / 4); px(13 + i, c, i % 2 ? 'w' : 'r'); px(13 + i, c + 1, i % 2 ? 'w' : 'r'); } }
  else if (doc === 'command') { hl(16, 4, 13, 'y'); px(16, 9, 'k'); px(16, 10, 'k'); }
  return g;
}
const elfCache = {};
const ELF_PADR = ELF_R + 3, ELF_PADC = ELF_C + 4;
function elfCanvas(team, role, doc, frame, sc, noHalo, side) {
  const sd = doc === 'intel' ? sideOfTeam(team, side) : '';
  const key = [team, role, doc, frame, sc, noHalo ? 'n' : '', sd].join('|');
  if (elfCache[key]) return elfCache[key];
  const td = TEAMDEF[team] || TEAMDEF.red, SID = INTEL_SIDE[sd] || INTEL_SIDE.loyal, g = paintElf(role, frame, doc, td, sd);
  const PR = ELF_PADR, PC = ELF_PADC, o = Array.from({ length: PR }, () => Array(PC).fill('.'));
  for (let r = 0; r < ELF_R; r++) for (let c = 0; c < ELF_C; c++) o[r + 2][c + 2] = g[r][c];
  const filled = (r, c) => r >= 0 && r < PR && c >= 0 && c < PC && o[r][c] !== '.' && o[r][c] !== 'o';
  const ol = [];
  for (let r = 0; r < PR; r++) for (let c = 0; c < PC; c++) if (o[r][c] === '.' && (filled(r - 1, c) || filled(r + 1, c) || filled(r, c - 1) || filled(r, c + 1))) ol.push([r, c]);
  for (const [r, c] of ol) o[r][c] = 'o';
  if (!noHalo) {
    const ha = [];
    for (let r = 0; r < PR - 1; r++) for (let c = 0; c < PC; c++) if (o[r][c] === '.') { let n = false; for (let dr = -1; dr <= 1 && !n; dr++) for (let dc = -1; dc <= 1; dc++) { const rr = r + dr, cc = c + dc; if (rr >= 0 && rr < PR && cc >= 0 && cc < PC && o[rr][cc] === 'o') { n = true; break; } } if (n) ha.push([r, c]); }
    for (const [r, c] of ha) o[r][c] = 'Z';
  }
  const IS = doc === 'intel';
  const pal = { o: IS ? '#0b0d18' : '#14172b', s: '#f4b98c', S: '#d68e63', e: '#14172b', w: '#f6f8ff', q: '#f08a8a', m: '#8a3a3a', y: '#ffd23f', k: IS ? '#0b0d18' : '#222733', b: '#5b351d', B: '#3a2113', t: '#f6f8ff', n: '#a0642c', u: '#8fc6f2', W: '#c9ced8', H: td.main, h: td.light, D: td.dark, c: td.main, C: td.dark, r: td.main, d: td.dark, Z: td.halo,
    // doctrine gear / intel kit: charcoal suit (#2a2f45), its shadow, shoulder highlight, hair, metal,
    // faction uniform, trim, team accent. Suit is lighter than the #0b0d18 outline so it never merges.
    j: '#2a2f45', J: '#171b2b', l: '#4a5470', a: '#3b2a1d', A: '#6b4f38', K: '#5a6274', x: SID.u, X: SID.uD, v: SID.v, V: SID.V, T: td.main, M: '#8a1630' };
  return (elfCache[key] = make(o.map(r => r.join('')), pal, sc || 2));
}
// feet at (x,y), body centre on x. f = facing (1 or -1). side = 'loyal'|'rebel' (intel officer colours)
function drawElfBody(ctx, x, y, f, team, role, doc, frame, bob, side) {
  const c = elfCanvas(team, role, doc, frame, 2, false, side);
  ctx.save(); ctx.translate(Math.round(x), Math.round(y + (bob || 0))); ctx.scale(f, 1);
  ctx.drawImage(c, -20, -52);
  ctx.restore();
}

// ---------- weapons (facing right, pivot = hand grip) ----------
const WEAP = {
  rifle: { px: 6, py: 3, rows: [
    '.........rrr.......',
    '........rUUUr......',
    '.......rUwuuUr.....',
    '........rUUUr......',
    'wwrr....rrrrr..rr..',
    'wrwwrwrwrwrwrwrwrwr',
    'rwrwrwrwrwrwrwrwrww',
    'rr.....wr..........',
    'ww.....rw..........'] },
  pistol: { px: 3, py: 1, rows: ['..nnnnnnnnn', '..nwnnwnnnn', '..nn.......', '..nn.......'] },
  mortar: { px: 4, py: 2, rows: ['..wbbbbbbbbbbbbbwo', '.bbrbbgbbrbbgbbbwo', '.bbbbbbbbbbbbbbbwo', '..bbbbbbbbbbbbbbwo'] },
  shotgun: { px: 6, py: 2, rows: [
    '....................yyk..',
    '.............bbbbbbbyKKkk',
    'bbbbbbbbbbbbyBbBbBbyKKKkk',
    'bbbbbbbbbbbbbbbbbbbyKKKkk',
    'bbbbbb.....yyyyyyyyyKKkk.',
    'bbbb......yy..y.......k..'] },
  uppercut: { px: 1, py: 2, rows: ['..ggggg.', '.gGgggrg', '.ggggggg', '.gGgggg.', '..wwww..'].map(r => r.replace('G', 'G')) },
  flask: { px: 1, py: 3, rows: ['..kk..', '..ww..', '.oaao.', 'oaAaao', 'oaaaao', 'oaaaao', '.oooo.'] },
  teleport: { px: 1, py: 2, rows: ['..www..', '.wwuww.', 'wwwwwww', '.wwwUw.', '..www..'] },
  airstrike: { px: 2, py: 2, rows: ['......y', '.....y.', 'kkkkkk.', 'kKyKrkk', 'kKKKKkk', 'kkkkkk.'] },
  grenade: { px: 1, py: 2, rows: ['..yy..', '.rrrr.', 'rwrrrr', 'rrrwrr', 'rrrrrr', '.rrrr.'] },
  drones: { px: 1, py: 2, rows: ['.k...k.', 'kkk.kkk', '.kkwkk.', '..kkk..', '.rkkkr.', '..y.y..'] },
  grapple: { px: 1, py: 2, rows: ['..yy....', '.y..y...', '.y.kkkkk', '..ykKKKk', '.....kkk'] },
  wall: { px: 2, py: 2, rows: ['wwwwww', 'wuuuuw', 'wuwwuw', 'wuuuuw', 'wwwwww'] },
  dash: { px: 1, py: 2, rows: ['..gg....', '...ggg..', 'gggggggg', '...ggg..', '..gg....'] },
  bino: { px: 0, py: 2, rows: ['kkk.kkk', 'kKkkkKk', 'kkk.kkk', 'uuu.uuu'] },
  // intel doctrine kit: orbital satellite relay, memory-wipe gadget, pressure mine
  satellite: { px: 7, py: 5, rows: [
    '.....y........',
    '....oWo.......',
    '...oWWWo......',
    '....oWo.......',
    'oo..oWo..oo...',
    'ouooWWWooou...',
    'ouWWWWWWWuo...',
    'ouooWWWooou...',
    'oo..oWo..oo...',
    '....ooo.......'],
    icon: [
    '......y.........',
    '.....oWo........',
    '....oWWWo.......',
    '.....oWo........',
    'oo...oWo...oo...',
    'oUoooWWWoooUo...',
    'oUUWWWWWWWUUo...',
    'oUoooWWWoooUo...',
    'oo...oWo...oo...',
    '.....ooo........'] },
  neuralizer: { px: 6, py: 1, rows: [
    '.oooooooooooo.',
    'oWWWWWwwwwWWo.',
    'oWKKKKKwwuUWoo',
    'oWWWWWWWWWWWWo',
    '.oooooooooooo.'],
    icon: [
    '..oooooooooo....',
    '.oWWWWWWWWWWo...',
    'oWwwwwWWWWWWWoo.',
    'oWKKKKWWWWWuUUo.',
    'oWwwwwWWWWWWWoo.',
    '.oWWWWWWWWWWo...',
    '..oooooooooo....'] },
  mine: { px: 3, py: 1, rows: [
    '..o.....o.....',
    '..o..o..o.....',
    'oooooooooooo..',
    'oKKKKKKKKKKo..',
    'oKkrwwrrkkKo..',
    'oKKKKKKKKKKo..',
    'oooooooooooo..'],
    icon: [
    '.o.........o..',
    '.o....o....o..',
    'ooooooooooooo.',
    'oKKKKKKKKKKKo.',
    'oKkrwwwrrkkKo.',
    'oKkrwwrrrkkKo.',
    'oKKKKKKKKKKKo.',
    'ooooooooooooo.'] },
  // bazooka: comically long green-grey tube, flared back bell, candy-cane bands, grey muzzle.
  // px/py = the hand grip, so the tube hangs way past both ends of the elf.
  bazooka: { px: 21, py: 5, rows: [
    'oGooo................oKkkKo..........',
    'oGGGooooooooooooooooooKKKKoooooooooo.',
    'okGGggWWWWwrrwwrrwwWWWWWWWWWWWyWWKKo.',
    'okGGggggggwrrwwrrwwgggggggggggyWWKKoo',
    'okGGggggggrrwwrrwwrgggggggggggyKKKKko',
    'okGGggggggrrwwrrwwrgggggggggggyKKKKko',
    'okGGggggggrwwrrwwrrgggggggggggyKKKKko',
    'okGGggGGGGrwwrrwwrrGGGGGGGGGGGyKKKKoo',
    'oGGGooooooooooooooooKKkooooooooooooo.',
    'oGooo..............okkko.............',
    'ooo................okkko.............',
    '...................ooooo.............'],
    icon: [
    'oGooo.....oKkkKo......',
    'oGGGoooooooKKKKooooo..',
    'okGGggwrrwwWWWWyWWKo..',
    'okGGggwrrwwggggyWWKoo.',
    'okGGggrrwwrggggyKKKko.',
    'okGGggrrwwrggggyKKKko.',
    'okGGggrwwrrGGGGyKKKoo.',
    'oGGGooooKKkooooooooo..',
    'oGooo..okkko..........',
    'ooo....okkko..........',
    '.......ooooo..........'] },
};
const wCache = {};
function weaponCanvas(k, sc, rows) { const key = k + sc + (rows ? '*' : ''); return wCache[key] || (wCache[key] = make(rows || WEAP[k].rows, BASE, sc || 2)); }
function drawArmWeapon(ctx, x, y, f, aimRad, key, team, kick) {
  // shoulder pivot at (x, y-18); aimRad >0 points up
  ctx.save(); ctx.translate(Math.round(x), Math.round(y - 18)); ctx.scale(f, 1); ctx.rotate(-aimRad);
  const tc = TEAM[team] || TEAM.red;
  ctx.translate(-(kick || 0), 0);
  if (key === 'bazooka') {
    // both hands up under the tube + a padded shoulder rest, so the huge tube looks carried
    ctx.fillStyle = BASE.o; ctx.fillRect(-2, -7, 15, 12);
    ctx.fillStyle = tc; ctx.fillRect(-1, -6, 13, 10);
    ctx.fillStyle = BASE.W; ctx.fillRect(-1, -6, 13, 2);
    ctx.fillStyle = BASE.o; ctx.fillRect(7, -6, 7, 9);
    ctx.fillStyle = BASE.s; ctx.fillRect(8, -5, 5, 7);
    ctx.fillStyle = BASE.S; ctx.fillRect(8, 0, 5, 2);
    ctx.fillStyle = BASE.o; ctx.fillRect(-6, -6, 6, 8);
    ctx.fillStyle = BASE.k; ctx.fillRect(-5, -5, 5, 6);
  } else {
    ctx.fillStyle = BASE.o; ctx.fillRect(-1, -3, 12, 6);
    ctx.fillStyle = tc; ctx.fillRect(0, -2, 9, 4);
    ctx.fillStyle = BASE.s; ctx.fillRect(8, -2, 3, 4);
  }
  const w = WEAP[key] || WEAP.rifle, c = weaponCanvas(key in WEAP ? key : 'rifle', 2);
  ctx.drawImage(c, 9 - w.px * 2, -w.py * 2 - 1);
  ctx.restore();
}
function muzzle(key) { const w = WEAP[key] || WEAP.rifle; return 9 + (weaponCanvas(key in WEAP ? key : 'rifle', 2).width / 2 - w.px) * 2; }
function drawBino(ctx, x, y, f) {
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(f, 1);
  ctx.drawImage(weaponCanvas('bino', 2), 2, -33);
  ctx.fillStyle = BASE.o; ctx.fillRect(-1 + 4, -23, 7, 3); ctx.fillStyle = BASE.s; ctx.fillRect(5, -24, 5, 3);
  ctx.restore();
}
function weaponIcon(k) { const c = weaponCanvas(k, 3, WEAP[k] && WEAP[k].icon), o = cv(64, 40), x = o.getContext('2d'); x.imageSmoothingEnabled = false; const s = Math.min(1, 60 / c.width, 36 / c.height); x.drawImage(c, (64 - c.width * s) / 2, (40 - c.height * s) / 2, c.width * s, c.height * s); return o.toDataURL(); }
function elfPreview(team, role, doc, side) { const c = elfCanvas(team, role, doc, 0, 3, false, side), o = cv(c.width, c.height); o.getContext('2d').drawImage(c, 0, 0); return o.toDataURL(); }

// ---------- projectiles ----------
const PROJ = {
  mortar: ['..nnnnnnnn..', '.nnrnnnGnnn.', 'nnnnnwwnnnnn', 'nGnnwwnnrnnn', 'nnnnnnnnnnnn', '.nnnrnnnnnn.', '..nnnnnnnn..'],
  snow: ['.www.', 'wwwuw', 'wwwww', 'wuwww', '.www.'],
  gift: ['yyrryy..', 'yrrryyrr', '.rrrrrr.', 'rryyrrrr', 'rryyrrrr', 'rryyrrrr', 'rryyrrrr', 'rryyrrrr'],
  bullet: ['wrwrwr'],
  pellet: ['yy', 'yy'],
  mint: ['.rrw.', 'rwwrw', 'wrrwr', 'rwwrw', '.wrr.'],
  nade: ['..yy..', '.rrrr.', 'rwrrgr', 'rrrwrr', 'rgrrrr', '.rrrr.'],
  drone: ['k.....k', 'kk.k.kk', '.kkkkk.', '..kwk..', '.kkkkk.', '..y.y..'],
  // 'rocket': the bazooka round — ~3x the mortar shell, candy-striped body, gold nose cone.
  // Drawn nose-right at 3x (72x42), rotated to the velocity angle.
  rocket: [
    '.oooooo.................',
    '.orKKKo.......ooo.......',
    '.orKKKoooooooooyoo......',
    '.oorrwwrrwwrrwwAyooo....',
    'ooorwwrrwwrrwwryAyyooo..',
    'oKKwwrrwwrrwwrryyAyyyooo',
    'okkwrrwwrrwwrrwyyyAyyyyo',
    'okkrrwwrrwwrrwwyyyyyyyyo',
    'okkrwwrrwwrrwwryyyyyyooo',
    'ooowwrrwwrrwwrryyyyooo..',
    '.oowrrwwrrwwrrwyyooo....',
    '.orKKKoooooooooyoo......',
    '.orKKKo.......ooo.......',
    '.oooooo.................'],
};
const pCache = {};
// animated exhaust flame for the rocket, drawn in the rotated frame, tail at -back
function rocketFlame(ctx, t, back) {
  const f1 = 0.5 + 0.5 * Math.sin(t * 47), f2 = 0.5 + 0.5 * Math.sin(t * 31 + 1.7);
  const L = 16 + 12 * f1;
  const layers = [[L, 8, '#ff7a1c'], [L * 0.72, 5.5, '#ffb63a'], [L * 0.42, 3, '#fff3c0']];
  for (let li = 0; li < layers.length; li++) {
    const [len, wid, col] = layers[li];
    ctx.fillStyle = col;
    const step = 3;
    for (let i = 0; i < len; i += step) {
      const u = i / len;
      const hw = Math.max(1, Math.round(wid * (1 - u) + f2 * (1 - u) * 1.5));
      ctx.fillRect(-back - i - step, -hw, step + 1, hw * 2);
    }
  }
}
function drawProj(ctx, k, x, y, a, t) {
  const rows = PROJ[k]; if (!rows) return;
  const sc = k === 'bullet' ? 2 : k === 'pellet' ? 1.5 : k === 'mint' ? 2 : k === 'rocket' ? 3 : 2;
  const c = pCache[k] || (pCache[k] = make(rows, BASE, 1));
  ctx.save(); ctx.translate(Math.round(x), Math.round(y));
  if (k === 'rocket') {
    ctx.rotate(a);                                   // nose follows the velocity angle
    rocketFlame(ctx, t, c.width * 1.5);
    ctx.scale(3, 3); ctx.drawImage(c, -c.width / 2, -c.height / 2); ctx.restore(); return;
  }
  if (k === 'bullet') ctx.rotate(a); else if (k === 'mint') ctx.rotate(t * 20); else if (k === 'pellet') ctx.rotate(t * 14 + x); else if (k === 'nade') ctx.rotate(t * 9); else if (k === 'mortar') ctx.rotate(t * 7); else if (k === 'gift') ctx.rotate(Math.sin(t * 6 + x) * 0.4);
  if (k === 'drone') { ctx.scale(Math.cos(a) >= 0 ? 1 : -1, 1); const bl = Math.sin(t * 60) > 0 ? 1 : -1; ctx.fillStyle = '#e8f0ff'; ctx.fillRect(-12, -9, 8 + bl * 2, 2); ctx.fillRect(4, -9, 8 - bl * 2, 2); }
  ctx.scale(sc, sc); ctx.drawImage(c, -c.width / 2, -c.height / 2); ctx.restore();
}
// Call once per frame per live rocket, BEFORE Art.drawProj: smoke puffs + sparks streaming
// behind it. Stateless (phase comes from t), so the client keeps no particle list.
function rocketTrail(ctx, x, y, a, t, scale) {
  const L = scale || 1, back = 24 * L;
  const dx = -Math.cos(a), dy = -Math.sin(a);          // straight out of the nozzle
  const px = -dy, py = dx;                             // sideways
  for (let i = 0; i < 10; i++) {
    const age = (t * 1.5 + i / 10) % 1;                // 0 = fresh, 1 = gone
    const d = back + age * 74 * L;
    const sway = Math.sin(t * 2.6 + i * 2.1) * 9 * age, sway2 = Math.cos(t * 2.1 + i * 1.7) * 9 * age;
    const cx = x + dx * d + px * sway + sway2 * 0.35, cy = y + dy * d + py * sway + sway2 * 0.35;
    const r = Math.round((3 + 13 * age) * L), al = 0.62 * (1 - age * 0.9);
    ctx.fillStyle = 'rgba(198,210,230,' + (al * 0.5).toFixed(3) + ')'; ctx.fillRect(Math.round(cx) - r, Math.round(cy) - r, r * 2, r * 2);
    ctx.fillStyle = 'rgba(224,233,246,' + (al * 0.72).toFixed(3) + ')'; ctx.fillRect(Math.round(cx) - r + 2, Math.round(cy) - r + 2, r * 2 - 4, r * 2 - 4);
    if (r > 5) { ctx.fillStyle = 'rgba(246,250,255,' + (al * 0.85).toFixed(3) + ')'; ctx.fillRect(Math.round(cx) - r + 4, Math.round(cy) - r + 4, r * 2 - 8, r * 2 - 8); }
  }
  for (let i = 0; i < 5; i++) {
    const age = (t * 3.4 + i / 5) % 1, d = 14 * L + age * 46 * L, s = Math.max(1, Math.round(3 * L * (1 - age)));
    ctx.fillStyle = age < 0.45 ? '#fff3c0' : age < 0.75 ? '#ffb63a' : '#ff7a1c';
    ctx.fillRect(Math.round(x + dx * d + Math.sin(i * 7.3 + t * 6) * 7), Math.round(y + dy * d + Math.cos(i * 5.1 + t * 5.2) * 7), s, s);
  }
}
function drawNadeFuse(ctx, x, y, fuse, t) {
  ctx.save(); ctx.translate(Math.round(x), Math.round(y));
  ctx.fillStyle = '#ffd23f'; const f = Math.max(0, fuse); ctx.fillRect(-1, -16 - Math.round(Math.sin(t * 30) * 1), 3, 3);
  ctx.font = 'bold 12px "Courier New", monospace'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = '#0c1130'; ctx.strokeText(Math.ceil(f), 0, -22); ctx.fillStyle = f < 1 ? '#ff5a4a' : '#fff'; ctx.fillText(Math.ceil(f), 0, -22);
  ctx.restore();
}
const CRATE = ['..ooooooooo..', '.oyyyyyyyyyo.', 'oyrrrywrrrryo', 'oyrrrywrrrryo', 'oyyyyywyyyyyo', 'owwwwwwwwwwwo', 'oyyyyywyyyyyo', 'oyrrrywrrrryo', 'oyrrrywrrrryo', '.oyyyyyyyyyo.', '..ooooooooo..'];
const CRATEHP = CRATE.map(r => r.replace(/r/g, 'g'));
let crateC = null;
function drawCrate(ctx, x, y, kind, landed, t) {
  crateC = crateC || { ammo: make(CRATE, Object.assign({}, BASE, { o: '#14172b', r: '#d62839' }), 2), hp: make(CRATEHP, Object.assign({}, BASE, { g: '#3fc060' }), 2) };
  const c = crateC[kind === 'hp' ? 'hp' : 'ammo'];
  ctx.save(); ctx.translate(Math.round(x), Math.round(y));
  if (!landed) {
    const sw = Math.sin(t * 3 + x) * 0.15; ctx.rotate(sw);
    ctx.fillStyle = '#f4f9ff'; ctx.fillRect(-26, -78, 52, 6); ctx.fillRect(-30, -74, 60, 6); ctx.fillRect(-26, -68, 52, 6);
    ctx.fillStyle = kind === 'hp' ? '#3fc060' : '#d62839'; ctx.fillRect(-30, -74, 12, 6); ctx.fillRect(-6, -74, 12, 6); ctx.fillRect(18, -74, 12, 6);
    ctx.strokeStyle = '#14172b'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-26, -62); ctx.lineTo(-13, -26); ctx.moveTo(26, -62); ctx.lineTo(13, -26); ctx.moveTo(0, -62); ctx.lineTo(0, -26); ctx.stroke();
    ctx.translate(0, -24 + 24);
  }
  ctx.drawImage(c, -13, -22); ctx.restore();
  if (landed) { ctx.fillStyle = 'rgba(255,255,255,' + (0.35 + 0.25 * Math.sin(t * 5)).toFixed(2) + ')'; ctx.fillRect(Math.round(x) - 1, Math.round(y) - 32 - Math.round(Math.sin(t * 4) * 2), 3, 3); }
}

// ---------- intel doctrine: orbital relay, laser, mine, neuralizer ----------
const fpx = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
function twinkle(c, x, y, s, col) {          // 4-point pixel sparkle
  fpx(c, x - s, y, s * 2 + 1, 1, col); fpx(c, x, y - s, 1, s * 2 + 1, col); fpx(c, x - 1, y - 1, 3, 3, col);
}
// chunky orbital satellite, ~80px wide, tinsel-wrapped, sparkles animate off t. (x,y) = body centre.
function satellite(ctx, x, y, t) {
  const bob = Math.round(Math.sin(t * 1.1) * 2);
  ctx.save(); ctx.translate(Math.round(x), Math.round(y) + bob);
  // solar panels (outer) + struts
  for (const px0 of [-40, 16]) {
    fpx(ctx, px0, -8, 25, 16, '#14172b');
    fpx(ctx, px0 + 1, -7, 23, 14, '#1b3f96');
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) fpx(ctx, px0 + 2 + i * 7, -6 + j * 7, 6, 6, (i + j) % 2 ? '#2f6fe0' : '#24479c');
    fpx(ctx, px0 + 1, -7, 23, 1, '#8ab8ff'); fpx(ctx, px0 + 1, 6, 23, 1, '#122a6b');
  }
  fpx(ctx, -16, -3, 4, 6, '#e8b923'); fpx(ctx, 12, -3, 4, 6, '#e8b923');
  // body: silver drum, gold band, dark hatch
  fpx(ctx, -12, -11, 24, 22, '#14172b');
  fpx(ctx, -10, -9, 20, 18, '#c9ced8');
  fpx(ctx, -10, -9, 20, 3, '#f2f4fa');
  fpx(ctx, -10, 3, 20, 5, '#e8b923'); fpx(ctx, -10, 4, 20, 2, '#c99a12');
  fpx(ctx, -7, -4, 6, 5, '#454c5c'); fpx(ctx, 1, -4, 5, 3, '#8ab8ff');
  // dish on a stem: silver bowl with a dark edge and a concave interior, feed spike on top
  fpx(ctx, 4, -14, 2, 6, '#454c5c');
  const HDW = [4, 7, 9, 9, 8, 6, 3];
  for (let i = 0; i < 7; i++) {
    const hw = HDW[i], dy = -16 - i;
    fpx(ctx, 6 - hw - 1, dy, hw * 2 + 2, 1, '#14172b');
    fpx(ctx, 6 - hw, dy, hw * 2, 1, i < 2 ? '#f2f4fa' : i < 4 ? '#c9ced8' : '#aeb6c4');
    if (i >= 1 && i < 4) fpx(ctx, 6 - hw + 1, dy, hw * 2 - 2, 1, i < 2 ? '#8b93a6' : '#9aa3b2');
  }
  fpx(ctx, 5, -26, 2, 8, '#14172b'); fpx(ctx, 4, -28, 4, 3, '#e8b923');
  // mast + beacon
  fpx(ctx, -9, -17, 2, 7, '#454c5c'); fpx(ctx, -11, -19, 6, 3, Math.sin(t * 6) > 0.4 ? '#ff3b3b' : '#8c1d2b');
  // tinsel strand (gold/silver beads) wrapped across the hull and both panels
  for (let i = 0; i <= 40; i++) {
    const gx = -38 + i * 2, gy = -9 + Math.round(Math.sin(i * 0.33 + t * 0.7) * 5);
    fpx(ctx, gx, gy, 2, 2, i % 2 ? '#ffd23f' : '#f6f8ff');
  }
  // sparkles riding the tinsel
  const LC = ['#ff4040', '#ffd23f', '#40e070', '#50a0ff'];
  for (let i = 0; i < 6; i++) {
    const u = (t * 0.5 + i / 6) % 1, gx = -38 + u * 80, gy = -9 + Math.sin(u * 40 * 0.33) * 5;
    const a = 0.45 + 0.55 * Math.abs(Math.sin(t * 5 + i * 1.9));
    ctx.globalAlpha = a; twinkle(ctx, gx, gy - 2, 2, LC[i % 4]); ctx.globalAlpha = 1;
  }
  ctx.restore();
}
// vertical beam from yTop down to yBot at x. col 'red'|'green'. w = nominal width (default 8)
function laserBeam(ctx, x, yTop, yBot, col, t, w) {
  const gr = col === 'green';
  const core = gr ? '#eafff2' : '#fff0f0', mid = gr ? '#4dff86' : '#ff3d3d', hot = gr ? '#b6ffcf' : '#ffb0b0';
  const glow = gr ? '80,255,140' : '255,60,60';
  const Wd = Math.max(3, w || 8), h = yBot - yTop;
  const pulse = 0.5 + 0.5 * Math.sin(t * 17);
  const X = Math.round(x);
  ctx.save();
  // soft glow: three widening bands, then the solid beam, then the white core
  ctx.fillStyle = 'rgba(' + glow + ',' + (0.10 + 0.04 * pulse).toFixed(3) + ')'; ctx.fillRect(Math.round(X - Wd * 2.1), yTop, Math.round(Wd * 4.2), h);
  ctx.fillStyle = 'rgba(' + glow + ',' + (0.16 + 0.05 * pulse).toFixed(3) + ')'; ctx.fillRect(Math.round(X - Wd * 1.25), yTop, Math.round(Wd * 2.5), h);
  fpx(ctx, X - Wd * 0.62, yTop, Wd * 1.24, h, mid);
  fpx(ctx, X - Wd * 0.62, yTop, Math.max(2, Wd * 0.22), h, hot);
  const cw = Math.max(2, Math.round(Wd * 0.3 + pulse * 2));
  fpx(ctx, X - cw / 2, yTop, cw, h, core);
  // travelling pulse + horizontal flicker bands
  const py = yTop + ((t * 520) % Math.max(1, h));
  fpx(ctx, X - Wd * 0.8, py, Wd * 1.6, 7, 'rgba(255,255,255,0.55)');
  fpx(ctx, X - Wd * 0.5, py + 3, Wd, 3, 'rgba(255,255,255,0.8)');
  for (let i = 0; i < 9; i++) {
    const fy = yTop + ((i * 97 + t * 340) % Math.max(1, h));
    fpx(ctx, X - Wd * 0.6, fy, Wd * 1.2, 2, i % 2 ? hot : mid);
  }
  // sparks crawling up the beam
  for (let i = 0; i < 7; i++) {
    const ph = (t * 1.35 + i / 7) % 1, sy = yBot - ph * h;
    const sx = X + Math.sin(i * 2.7 + t * 9) * Wd * 0.95;
    ctx.globalAlpha = 0.35 + 0.65 * (1 - ph); twinkle(ctx, sx, sy, 1 + (i % 2), i % 3 ? core : hot); ctx.globalAlpha = 1;
  }
  ctx.restore();
}
// burst where the beam lands: scorch, expanding rings, white bloom, flying sparks
function laserImpact(ctx, x, y, t, col) {
  const gr = col === 'green', glow = gr ? '80,255,140' : '255,60,60';
  const mid = gr ? '#4dff86' : '#ff3d3d';
  ctx.save(); ctx.translate(Math.round(x), Math.round(y));
  ctx.fillStyle = 'rgba(20,10,10,0.45)';
  for (let dy = -2; dy <= 2; dy++) { const hw = Math.round(Math.sqrt(Math.max(0, 4 - dy * dy)) * 8); ctx.fillRect(-hw, dy, hw * 2, 1); }
  for (let i = 0; i < 3; i++) {
    const ph = (t * 1.4 + i / 3) % 1, r = 4 + ph * (20 + i * 6), a = (1 - ph) * 0.5;
    ctx.fillStyle = 'rgba(' + glow + ',' + a.toFixed(3) + ')';
    for (let dy = -r; dy <= r; dy += 3) { const hw = Math.round(Math.sqrt(Math.max(0, r * r - dy * dy))); ctx.fillRect(-hw, Math.round(dy * 0.6) - 2, hw * 2, 3); }
  }
  const br = 5 + Math.round(3 * Math.abs(Math.sin(t * 26)));
  disc(ctx, 0, -2, br, mid); disc(ctx, 0, -2, Math.max(2, br - 3), '#ffffff');
  ctx.fillStyle = mid;
  for (let i = 0; i < 8; i++) {
    const ph = (t * 1.9 + i / 8) % 1, a = i * 0.785 + t * 2.2, d = 6 + ph * 30;
    ctx.globalAlpha = 1 - ph;
    twinkle(ctx, Math.cos(a) * d, Math.sin(a) * d * 0.55 - 2, 1 + (i % 2), i % 3 ? '#ffe9a8' : '#ffffff');
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
// flat pressure mine sitting on the ground at (x,y). armed: red blink; unarmed: dim.
function drawMine(ctx, x, y, armed, t) {
  ctx.save(); ctx.translate(Math.round(x), Math.round(y));
  const bl = armed && Math.sin(t * 7.5) > 0.15;
  if (armed) {   // faint warning glow on the ground
    ctx.fillStyle = 'rgba(255,60,60,' + (bl ? 0.20 : 0.08) + ')';
    for (let dy = -1; dy <= 2; dy++) { const hw = 16 + dy * 2; ctx.fillRect(-hw, dy * 2, hw * 2, 2); }
  }
  // prongs / whiskers
  ctx.fillStyle = '#454c5c';
  ctx.fillRect(-13, -7, 2, 5); ctx.fillRect(11, -7, 2, 5); ctx.fillRect(-1, -9, 2, 7);
  ctx.fillStyle = '#14172b'; ctx.fillRect(-14, -8, 4, 2); ctx.fillRect(10, -8, 4, 2); ctx.fillRect(-2, -10, 4, 2);
  // flat disc body
  for (let dy = -3; dy <= 2; dy++) {
    const hw = [8, 13, 15, 15, 12, 6][dy + 3];
    ctx.fillStyle = '#14172b'; ctx.fillRect(-hw, dy, hw * 2, 1);
    ctx.fillStyle = dy < -1 ? '#5a6274' : dy < 1 ? '#454c5c' : '#222733';
    ctx.fillRect(-hw + 1, dy, hw * 2 - 2, 1);
  }
  ctx.fillStyle = '#5a6274'; ctx.fillRect(-11, -2, 22, 1);
  ctx.fillStyle = '#14172b'; [-10, -5, 5, 9].forEach(bx => ctx.fillRect(bx, -1, 2, 2));
  // telltale light
  ctx.fillStyle = '#14172b'; ctx.fillRect(-4, -2, 8, 5);
  ctx.fillStyle = armed ? (bl ? '#ff2a2a' : '#5c0f12') : '#3a1418';
  ctx.fillRect(-2, -1, 4, 3);
  if (bl) { ctx.fillStyle = 'rgba(255,70,70,0.5)'; ctx.fillRect(-3, -2, 6, 5); twinkle(ctx, 0, 0, 2, '#ffb0b0'); }
  ctx.restore();
}
// memory-wipe beam (white/cyan flash, spiral sparkle) from (x1,y1) to (x2,y2)
function neuralBeam(ctx, x1, y1, x2, y2, t) {
  const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
  if (L < 1) return;
  const fl = 0.55 + 0.45 * Math.sin(t * 42);
  ctx.save(); ctx.translate(Math.round(x1), Math.round(y1)); ctx.rotate(a);
  ctx.fillStyle = 'rgba(120,240,255,0.13)'; ctx.fillRect(0, -8, L, 16);
  ctx.fillStyle = 'rgba(150,250,255,0.22)'; ctx.fillRect(0, -4, L, 8);
  ctx.fillStyle = 'rgba(210,255,255,' + (0.5 + 0.4 * fl).toFixed(3) + ')'; ctx.fillRect(0, -2, L, 4);
  fpx(ctx, 0, -1, L, 2, '#ffffff');
  // spiral sparkle: dots orbiting the axis, drifting outward along it
  for (let i = 0; i < 14; i++) {
    const u = ((t * 1.7 + i / 14) % 1) * L;
    const ang = i * 0.9 + t * 16, rad = 3 + 2.5 * Math.sin(t * 12 + i);
    const sy = Math.sin(ang) * rad, sx = u;
    ctx.globalAlpha = 0.35 + 0.65 * Math.sin(Math.PI * u / L);
    twinkle(ctx, sx, sy, 1, i % 2 ? '#ffffff' : '#8ff0ff');
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
// arrival burst for the teleport / mind-wipe: rotating star + expanding rings + orbiting dots
function neuralSwirl(ctx, x, y, t) {
  ctx.save(); ctx.translate(Math.round(x), Math.round(y));
  for (let i = 0; i < 3; i++) {
    const ph = (t * 1.5 + i / 3) % 1, r = 3 + ph * 18;
    ctx.strokeStyle = 'rgba(150,240,255,' + ((1 - ph) * 0.7).toFixed(3) + ')';
    ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.2832); ctx.stroke();
  }
  const rot = t * 5;
  for (let i = 0; i < 4; i++) {
    const a = rot + i * Math.PI / 2, d = 7 + 2 * Math.sin(t * 9 + i);
    twinkle(ctx, Math.cos(a) * d, Math.sin(a) * d, i % 2 ? 4 : 3, '#ffffff');
  }
  for (let i = 0; i < 8; i++) {
    const ph = (t * 1.2 + i / 8) % 1, a = i * 0.785 - rot, d = 4 + ph * 16;
    ctx.globalAlpha = 1 - ph; twinkle(ctx, Math.cos(a) * d, Math.sin(a) * d, 1, '#8ff0ff'); ctx.globalAlpha = 1;
  }
  disc(ctx, 0, 0, 3 + Math.round(1.5 * Math.abs(Math.sin(t * 20))), '#ffffff');
  ctx.restore();
}

// ---------- terrain ----------
function hasher(seed) { return (x, y) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + seed) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }; }
function buildTerrain(spans, seed, bridges) {
  const c = cv(W, H), x = c.getContext('2d', { willReadFrequently: true });
  const img = x.createImageData(W, H), d = img.data, solid = new Uint8Array(W * H), hs = hasher(seed);
  for (let i = 0; i < W; i++) { const s = spans[i]; for (let k = 0; k < s.length; k += 2) for (let y = s[k]; y < s[k + 1]; y++) solid[y * W + i] = 1; }
  const put = (px, py, r, g, b) => { const o = (py * W + px) * 4; d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255; };
  const isS = (px, py) => px >= 0 && px < W && py >= 0 && py < H && solid[py * W + px] === 1;
  for (let i = 0; i < W; i++) {
    const s = spans[i];
    for (let k = 0; k < s.length; k += 2) {
      const s0 = s[k], e = s[k + 1], len = e - s0, isl = len > 40;
      const snowD = (isl ? 7 : 3) + Math.floor(hs(i >> 2, 7) * 4) + Math.floor(2 * Math.sin(i * 0.15));
      for (let y = s0; y < e; y++) {
        const dt = y - s0, db = e - 1 - y;
        if (!isS(i, y - 1) || !isS(i, y + 1) || !isS(i - 1, y) || !isS(i + 1, y)) { put(i, y, 20, 28, 56); continue; }
        if (dt < snowD) {
          const n = hs(i >> 1, y >> 1);
          if (dt === 1) put(i, y, 255, 255, 255);
          else if (dt >= snowD - 2) put(i, y, 176, 204, 238);
          else if (n > 0.9) put(i, y, 226, 238, 252); else put(i, y, 244, 249, 255);
        } else {
          const n = hs(i >> 2, y >> 2), strata = ((y + (i >> 5) * 5) % 26) < 2;
          let r = 128 + (n - 0.5) * 36, g = 88 + (n - 0.5) * 26, b = 58 + (n - 0.5) * 18;
          const dk = 1 - Math.min(0.45, dt / (len * 1.3) * 0.55); r *= dk; g *= dk; b *= dk;
          if (strata) { r *= 0.8; g *= 0.8; b *= 0.8; }
          if (hs(i >> 3, (y >> 3) + 999) > 0.93) { const hl = ((i + y) & 7) < 2 ? 30 : 0; r = 108 + hl; g = 118 + hl; b = 142 + hl; }
          if (db < 3 && isl) { r = 112; g = 140; b = 190; }
          put(i, y, r, g, b);
        }
      }
      // icicles under islands
      if (isl && e < WATER - 12 && hs(i >> 2, 33) > 0.72) {
        const L = 5 + Math.floor(hs(i >> 2, 34) * 14), cx = (i >> 2) * 4 + 1;
        if (i === cx) for (let j = 0; j < L; j++) { const hw = j < L * 0.4 ? 1 : 0; for (let q = -hw - 1; q <= hw + 1; q++) { const px = cx + q, py = e + j; if (px < 0 || px >= W || isS(px, py)) continue; const edge = Math.abs(q) === hw + 1 || j === L - 1; edge ? put(px, py, 40, 60, 110) : put(px, py, 205, 228, 252); } }
      }
    }
  }
  x.putImageData(img, 0, 0);
  // candy-cane bridges (only paints over existing terrain pixels, keeps dark outline)
  x.save(); x.globalCompositeOperation = 'source-atop';
  for (const b of bridges) {
    const by = u => { const t = (u - b.x1) / (b.x2 - b.x1); return b.y1 + (b.y2 - b.y1) * t + b.sag * Math.sin(Math.PI * t); };
    for (let u = b.x1 + 3; u < b.x2 - 3; u++) {
      const yc = Math.round(by(u)), stripe = (Math.floor((u - b.x1) / 7) + (u > b.x1 ? 0 : 0)) % 2;
      for (let y = yc - 4; y < yc + 4; y++) { x.fillStyle = (((u + y) >> 2) % 2) ? '#ffffff' : '#d62839'; x.fillRect(u, y, 1, 1); }
    }
  }
  x.restore();
  return c;
}
// Same integer rasterisation as the server's carve(): exact pixel match.
function carve(tctx, cx, cy, r) {
  const r2 = r * r, y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy, dx = Math.floor(Math.sqrt(Math.max(0, r2 - dy * dy)));
    const x0 = Math.max(0, Math.round(cx) - dx), x1 = Math.min(W - 1, Math.round(cx) + dx);
    tctx.clearRect(x0, y, x1 - x0 + 1, 1);
  }
  // scorched rim on the surviving ground
  tctx.save(); tctx.globalCompositeOperation = 'source-atop'; tctx.lineWidth = 3;
  tctx.strokeStyle = 'rgba(52,34,28,.55)'; tctx.beginPath(); tctx.arc(cx, cy, r + 5.5, 0, 6.2832); tctx.stroke();
  tctx.strokeStyle = '#141c38'; tctx.beginPath(); tctx.arc(cx, cy, r + 2, 0, 6.2832); tctx.stroke();
  tctx.restore();
}

// ---------- backdrop ----------
let SKY = null, LAYERS = null;
// per-map sky palettes (kept separate from the shared art so other work on this file merges clean)
const SKY_TINTS = {
  frostbite_trenches: ['#080d20', '#0b1430', '#111e46', '#182c60', '#203c7a', '#2a5092', '#3b6aae', '#5d8ac6', '#8fb0d8'],
  gingerbread_village: ['#180a20', '#26102c', '#381432', '#4c1c38', '#62283c', '#7c3c46', '#9a5850', '#bd7a60', '#dcab78'],
};
function buildBackdrop(seed, style) {
  const r = rng(seed ^ 0x5eed);
  // everything below is authored in the original 1600x900 space and scaled to the real world,
  // so the sky, the moon and the three parallax ridges grow with it and keep their proportions
  const OW = 1600, OH = 900, kx = W / OW, ky = H / OH;
  const sc = g => g.setTransform(kx, 0, 0, ky, 0, 0);
  SKY = cv(W, H); let x = SKY.getContext('2d'); sc(x);
  const stops = SKY_TINTS[style] || ['#060a22', '#0a1236', '#0f1b4b', '#16276a', '#213a86', '#2f509f', '#456bb3', '#6a8cc8', '#92b0d9'];
  stops.forEach((c, i) => { x.fillStyle = c; x.fillRect(0, i * 100, OW, 101); });
  for (let i = 0; i < 170; i++) { x.fillStyle = r() < 0.2 ? '#ffe9a8' : '#ffffff'; const s = r() < 0.15 ? 3 : 2; x.fillRect(Math.floor(r() * OW), Math.floor(r() * 460), s, s); }
  for (let ax = 0; ax < OW; ax += 4) { const ay = 150 + 45 * Math.sin(ax * 0.006) + 20 * Math.sin(ax * 0.021 + 1); for (let k = 0; k < 16; k++) { x.fillStyle = 'rgba(90,255,180,' + (0.2 - k * 0.012).toFixed(3) + ')'; x.fillRect(ax, Math.round(ay / 4) * 4 + k * 4, 4, 4); } }
  x.fillStyle = '#f2efd2'; x.beginPath(); for (let dy = -42; dy <= 42; dy += 2) { const dx = Math.floor(Math.sqrt(42 * 42 - dy * dy)); x.rect(1350 - dx, 120 + dy, dx * 2, 2); } x.fill();
  x.fillStyle = '#d3d0b0'; [[1335, 108, 10], [1368, 130, 7], [1348, 140, 5]].forEach(([cx, cy, rr]) => { for (let dy = -rr; dy <= rr; dy += 2) { const dx = Math.floor(Math.sqrt(rr * rr - dy * dy)); x.fillRect(cx - dx, cy + dy, dx * 2, 2); } });
  x.setTransform(1, 0, 0, 1, 0, 0);
  LAYERS = [];
  const mk = (f, fn) => { const c = cv(W, H), g = c.getContext('2d'); sc(g); fn(g); LAYERS.push({ f, c }); };
  mk(0.1, g => { for (let ux = 0; ux < OW; ux += 12) { const h = 360 + 90 * Math.sin(ux * 0.004 + 1) + 55 * Math.sin(ux * 0.013) + 20 * Math.sin(ux * 0.05); const y = Math.round(h / 12) * 12; g.fillStyle = '#243268'; g.fillRect(ux, y, 12, OH - y + 4); g.fillStyle = '#9fb4de'; g.fillRect(ux, y, 12, h < 400 ? 24 : 12); } });
  mk(0.25, g => {
    for (let ux = 0; ux < OW; ux += 30) { const h = 600 + 20 * Math.sin(ux * 0.01); g.fillStyle = '#16204a'; g.fillRect(ux, h, 30, OH - h + 4); }
    g.fillStyle = '#16204a';
    for (let t = 0; t < 70; t++) { const tx = Math.floor(r() * OW), th = 40 + Math.floor(r() * 50), by = 610; for (let rw = 0; rw < th; rw += 4) { const hw = Math.floor(2 + rw * 0.28); g.fillRect(tx - hw, by - th + rw, hw * 2, 4); } }
    // Santa's workshop (far)
    g.fillStyle = '#1b2a5c'; g.fillRect(1020, 548, 150, 70); for (let q = 0; q < 8; q++) g.fillRect(1010 + q * 8, 540 + q * 4 - q * 4 + (q * 4), 150 - q * 16 + 20, 4);
    g.fillStyle = '#1b2a5c'; g.fillRect(1100, 500, 14, 50); g.fillRect(1010, 534, 170, 14);
    g.fillStyle = '#ffd25a'; [1036, 1066, 1096, 1126, 1146].forEach(wx => g.fillRect(wx, 568, 14, 16)); g.fillStyle = '#ff9a3a'; g.fillRect(1100, 590, 14, 28);
    g.fillStyle = 'rgba(200,215,255,.5)'; [[1104, 488], [1112, 472], [1124, 460]].forEach(([sx, sy]) => g.fillRect(sx, sy, 12, 8));
  });
  mk(0.45, g => { for (let ux = 0; ux < OW; ux += 10) { const h = 690 + 28 * Math.sin(ux * 0.006 + 2) + 12 * Math.sin(ux * 0.02); const y = Math.round(h / 10) * 10; g.fillStyle = '#3a5aa0'; g.fillRect(ux, y, 10, OH - y + 4); g.fillStyle = '#c4d6f4'; g.fillRect(ux, y, 10, 10); } });
}
function drawBackdrop(ctx, cam) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false;
  // cover-fit the sky to the viewport (keeps the moon round on any window shape)
  const cw = ctx.canvas.width, ch = ctx.canvas.height, z = Math.max(cw / W, ch / H);
  const sw = cw / z, sh = ch / z;
  ctx.drawImage(SKY, (W - sw) / 2, (H - sh) / 2, sw, sh, 0, 0, cw, ch);
  ctx.setTransform(cam.z, 0, 0, cam.z, -cam.x * cam.z, -cam.y * cam.z);
  for (const L of LAYERS) ctx.drawImage(L.c, Math.round(cam.x * (1 - L.f)), Math.round(cam.y * (1 - L.f)));
}

// ---------- water ----------
function drawWater(ctx, t, wl) {
  const WL = wl || WATER;
  const bands = [[0, '#58c0f0'], [14, '#3b94d6'], [40, '#2467b0'], [90, '#173f86'], [180, '#102a62']];
  bands.forEach(([o, c], i) => { ctx.fillStyle = c; const y0 = WL + o, y1 = i + 1 < bands.length ? WL + bands[i + 1][0] : H + 300; ctx.fillRect(-2500, y0, W + 5000, y1 - y0); });
  ctx.fillStyle = '#58c0f0'; for (let ux = -600; ux < W + 600; ux += 8) { const o = Math.round(2 * Math.sin(ux * 0.05 + t * 2.2)); ctx.fillRect(ux, WL - 3 + o, 8, 4); }
  ctx.fillStyle = '#e6f6ff'; for (let ux = -600; ux < W + 600; ux += 24) { const o = Math.round(2 * Math.sin(ux * 0.05 + t * 2.2)); if (((ux / 24) | 0) % 3 === 0) ctx.fillRect(ux, WL - 4 + o, 10, 2); }
  for (let i = 0; i < 7; i++) { const fx = ((i * 260 + t * (8 + i)) % (W + 160)) - 80, fy = WL + 14 + (i % 3) * 16; ctx.fillStyle = '#14223f'; ctx.fillRect(fx - 1, fy - 1, 38, 12); ctx.fillStyle = '#e8f4ff'; ctx.fillRect(fx, fy, 36, 5); ctx.fillStyle = '#a8c8ee'; ctx.fillRect(fx + 4, fy + 5, 28, 5); }
}

// ---------- props ----------
function disc(x, cx, cy, r, col) { x.fillStyle = col; for (let dy = -r; dy <= r; dy++) { const dx = Math.floor(Math.sqrt(r * r - dy * dy)); x.fillRect(cx - dx, cy + dy, dx * 2 + 1, 1); } }
const propCache = {};
function propCanvas(type, v) {
  const key = type + v; if (propCache[key]) return propCache[key];
  let c, x;
  if (type === 'tree') {
    const n = 3 + v; c = cv(64, 20 + n * 16 + 14); x = c.getContext('2d');
    x.fillStyle = BASE.B; x.fillRect(29, c.height - 14, 6, 14);
    for (let i = 0; i < n; i++) for (let rr = 0; rr < 16; rr++) {
      const hw = 5 + i * 5 + Math.floor(rr * 0.9), y = 4 + i * 14 + rr;
      x.fillStyle = '#14223f'; x.fillRect(32 - hw - 1, y, hw * 2 + 2, 1);
      x.fillStyle = rr < 4 ? '#f4f9ff' : rr % 4 === 0 ? '#2d6a40' : '#1f5234'; x.fillRect(32 - hw, y, hw * 2, 1);
    }
    x.fillStyle = '#ffd23f'; x.fillRect(30, 0, 4, 4); x.fillRect(28, 2, 8, 1);
  } else if (type === 'snowman') {
    c = cv(40, 60); x = c.getContext('2d');
    disc(x, 20, 46, 12, '#14223f'); disc(x, 20, 46, 11, '#f4f9ff'); disc(x, 20, 28, 9, '#14223f'); disc(x, 20, 28, 8, '#f4f9ff'); disc(x, 20, 14, 7, '#14223f'); disc(x, 20, 14, 6, '#f4f9ff');
    x.fillStyle = '#111'; x.fillRect(17, 12, 2, 2); x.fillRect(22, 12, 2, 2); x.fillStyle = '#f07a1c'; x.fillRect(20, 15, 8, 2); x.fillStyle = '#d62839'; x.fillRect(13, 20, 14, 3); x.fillRect(24, 22, 3, 8);
    x.fillStyle = '#111'; x.fillRect(14, 4, 12, 3); x.fillRect(16, -1, 8, 6); x.fillStyle = '#8a1630'; x.fillRect(16, 3, 8, 2);
    x.fillStyle = '#111'; x.fillRect(19, 26, 2, 2); x.fillRect(19, 32, 2, 2); x.fillStyle = '#5b351d'; x.fillRect(2, 24, 8, 2); x.fillRect(30, 24, 8, 2);
  } else if (type === 'cane') {
    c = cv(24, 52); x = c.getContext('2d');
    for (let y = 8; y < 52; y++) { x.fillStyle = '#14223f'; x.fillRect(8, y, 8, 1); x.fillStyle = ((y >> 2) % 2) ? '#fff' : '#d62839'; x.fillRect(9, y, 6, 1); }
    for (let a = 0; a < 8; a++) { const px = 9 + a * 2, py = 8 - Math.round(Math.sin(a / 7 * 3.1) * 8) + 8; x.fillStyle = '#14223f'; x.fillRect(px - 1, py - 8, 8, 6); x.fillStyle = (a % 2) ? '#fff' : '#d62839'; x.fillRect(px, py - 7, 6, 4); }
  } else if (type === 'gifts') {
    c = cv(44, 34); x = c.getContext('2d');
    const box = (bx, by, bw, bh, col) => { x.fillStyle = '#14223f'; x.fillRect(bx - 1, by - 1, bw + 2, bh + 2); x.fillStyle = col; x.fillRect(bx, by, bw, bh); x.fillStyle = '#ffd23f'; x.fillRect(bx + bw / 2 - 2, by, 4, bh); x.fillRect(bx, by + bh / 2 - 2, bw, 4); };
    box(2, 14, 20, 18, '#2a9d4b'); box(24, 8, 16, 24, '#d62839'); box(8, 0, 14, 14, '#2f6fe0');
  } else if (type === 'lamp') {
    c = cv(24, 70); x = c.getContext('2d');
    x.fillStyle = '#14223f'; x.fillRect(10, 14, 4, 56); x.fillRect(5, 4, 14, 12); x.fillStyle = '#ffd25a'; x.fillRect(7, 6, 10, 8); x.fillStyle = '#14223f'; x.fillRect(4, 2, 16, 3); x.fillRect(7, 62, 10, 8);
  } else if (type === 'sandbags') {
    c = cv(64, 36); x = c.getContext('2d');
    const bag = (bx, by) => { x.fillStyle = '#14223f'; x.fillRect(bx - 1, by - 1, 22, 12); x.fillStyle = '#b8a05e'; x.fillRect(bx, by, 20, 10); x.fillStyle = '#d4be78'; x.fillRect(bx + 2, by + 1, 10, 3); x.fillStyle = '#8a7640'; x.fillRect(bx + 6, by + 8, 12, 2); };
    bag(2, 24); bag(22, 24); bag(42, 24); bag(12, 14); bag(32, 14); bag(22, 4);
    x.fillStyle = '#fff'; x.fillRect(24, 3, 3, 2); x.fillStyle = '#d62839'; x.fillRect(25, 6, 6, 2);
  } else if (type === 'flag') {
    c = cv(40, 66); x = c.getContext('2d');
    x.fillStyle = '#14223f'; x.fillRect(5, 0, 4, 66); x.fillStyle = '#cfd6e8'; x.fillRect(6, 0, 2, 66);
    x.fillStyle = '#14223f'; x.fillRect(8, 3, 30, 24); x.fillStyle = '#d62839'; x.fillRect(9, 4, 28, 22);
    x.fillStyle = '#fff'; x.fillRect(21, 8, 4, 14); x.fillRect(16, 13, 14, 4); x.fillStyle = '#2a9d4b'; x.fillRect(10, 22, 26, 3);
    x.fillStyle = '#ffd23f'; x.fillRect(4, 0, 6, 4);
  }
  return (propCache[key] = c);
}
function makeProps(spans, seed) {
  const r = rng(seed ^ 0xabc), out = [], types = ['tree', 'tree', 'tree', 'snowman', 'cane', 'gifts', 'lamp', 'sandbags', 'flag'];
  let x = 90 + r() * 40;
  while (x < W - 60) {
    const xi = Math.round(x), s = spans[xi];
    if (s && s.length && s[1] - s[0] > 40) {
      const top = s[0], a = spans[xi - 10], b = spans[xi + 10];
      if (a && b && a.length && b.length && Math.abs(a[0] - top) < 7 && Math.abs(b[0] - top) < 7) {
        const type = types[Math.floor(r() * types.length)];
        out.push({ type, v: Math.floor(r() * 3), x: xi, y: top + 2, alive: true, ph: r() * 6, flip: r() < 0.5 });
        x += 60 + r() * 70; continue;
      }
    }
    x += 14;
  }
  return out;
}
const LCOL = ['#ff4040', '#ffd23f', '#40e070', '#50a0ff'];
function drawProp(ctx, p, t) {
  const c = propCanvas(p.type, p.v);
  const sway = p.type === 'flag' ? 0 : 0;
  ctx.save(); ctx.translate(p.x, p.y);
  ctx.drawImage(c, -Math.floor(c.width / 2), -c.height);
  if (p.type === 'tree') {
    const n = 3 + p.v;
    for (let i = 0; i < 9; i++) { const ly = -c.height + 14 + ((i * 17 + p.x) % (n * 14)), hw = 4 + Math.floor((ly + c.height) / 14) * 5; const lx = ((i * 37 + p.x * 3) % (hw * 2)) - hw; ctx.fillStyle = LCOL[(Math.floor(t * 2) + i) % 4]; ctx.fillRect(lx, ly, 3, 3); }
  } else if (p.type === 'lamp') {
    const ga = (0.16 + 0.04 * Math.sin(t * 5 + p.ph)); for (const [rr, al] of [[26, ga * .45], [18, ga * .8], [10, ga * 1.4]]) { ctx.fillStyle = 'rgba(255,214,110,' + al.toFixed(3) + ')'; for (let dy = -rr; dy <= rr; dy += 4) { const dx = Math.floor(Math.sqrt(rr * rr - dy * dy) / 4) * 4; ctx.fillRect(-dx, -58 + dy, dx * 2, 4); } }
  } else if (p.type === 'flag') {
    ctx.fillStyle = '#e83848'; ctx.fillRect(2, -64 + Math.round(Math.sin(t * 4 + p.ph)), 2, 2);
  }
  ctx.restore();
}

// ---------- faction flags (offscreen canvases, memoised) ----------
const FLAGDEF = {
  rebel: { field: '#1b3f96', fieldLo: '#122a6b', pole: '#cfd6e8', finial: '#dfe6f4' },
  loyal: { field: '#c1272d', fieldLo: '#8c1d2b', pole: '#cfd6e8', finial: '#ffd23f' },
};
const SNOW9 = ['....w....', '....w....', '.w..w..w.', '..w.w.w..', 'wwwwwwwww', '..w.w.w..', '.w..w..w.', '....w....', '....w....'];
const snowCache = {};
function snowCanvas(sc, col) {
  const k = (sc || 1) + '|' + (col || '#ffffff');
  return snowCache[k] || (snowCache[k] = make(SNOW9, { w: col || '#ffffff' }, Math.max(1, Math.round(sc || 1))));
}
// 1px outline in `ch` around every non-empty cell (8-connected, keeps the grid size)
function outline8(g, ch) {
  const R = g.length, C = g[0].length, add = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (g[r][c] === '.') {
    let n = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < R && cc >= 0 && cc < C && g[rr][cc] !== '.' && g[rr][cc] !== ch) n++;
    }
    if (n) add.push([r, c]);
  }
  for (const [r, c] of add) g[r][c] = ch;
  return g;
}
// Santa-hat emblem for the loyal field, hand-placed on the 16x11 field:
// white fur outline + white brim, red cone, gold under-trim, pompom on top.
const LOYAL_EMBLEM = [
  '................',
  '.........gggg...',
  '........ggggg...',
  '.........wrrw...',
  '.......wrrrrw...',
  '.....wrrrrrrw...',
  '...wrrrrrrrrw...',
  '..wwwwwwwwwwww..',
  '..wwwwwwwwwwww..',
  '...gggggggggg...',
  '................',
];
const flagCache = {};
function flagCanvas(side, scale) {
  const sd = side === 'rebel' ? 'rebel' : 'loyal';
  const sc = Math.max(1, Math.round(scale || 3));
  const key = sd + '|' + sc;
  if (flagCache[key]) return flagCache[key];
  const GW = 20, GH = 15;
  const g = Array.from({ length: GH }, () => Array(GW).fill('.'));
  const px = (r, c, ch) => { if (r >= 0 && r < GH && c >= 0 && c < GW) g[r][c] = ch; };
  // staff: 1px dark edge + silver shaft, gold/silver finial on top
  for (let r = 0; r < GH; r++) { px(r, 0, 'o'); if (r > 1) px(r, 1, 'p'); }
  px(0, 1, 'g'); px(1, 1, 'g');
  // cloth: 18x13 with 1px dark outline, 16x11 field
  for (let c = 2; c < GW; c++) { px(0, c, 'o'); px(12, c, 'o'); }
  for (let r = 0; r <= 12; r++) { px(r, 2, 'o'); px(r, GW - 1, 'o'); }
  for (let r = 1; r <= 11; r++) for (let c = 3; c <= GW - 2; c++) px(r, c, 'f');
  if (sd === 'rebel') {
    SNOW9.forEach((row, j) => { for (let i = 0; i < 9; i++) if (row[i] === 'w') px(2 + j, 7 + i, 'w'); });
  } else {
    LOYAL_EMBLEM.forEach((row, j) => { for (let i = 0; i < 16; i++) if (row[i] !== '.') px(1 + j, 3 + i, row[i]); });
  }
  const pal = { o: '#14172b', p: FLAGDEF[sd].pole, g: FLAGDEF[sd].finial, w: '#ffffff', r: '#f0454f', f: FLAGDEF[sd].field, F: FLAGDEF[sd].fieldLo };
  return (flagCache[key] = make(g.map(r => r.join('')), pal, sc));
}

// ---------- sleigh ----------
const SLEIGH_COL = {
  loyal: { main: '#c1272d', dark: '#8c1d2b', trim: '#ffd23f', seat: '#5b351d', seatHi: '#8a5a2c' },
  rebel: { main: '#1b3f96', dark: '#122a6b', trim: '#cfd6e8', seat: '#243a72', seatHi: '#3c5590' },
};
const SANTA_PAL = { o: '#14172b', r: '#d62839', R: '#8c1d2b', w: '#f6f8ff', W: '#c9ced8', s: '#f4b98c', S: '#d68e63', n: '#e0604f', k: '#101426', g: '#ffd23f' };
let santaC = null;
function santaSprite() {
  if (santaC) return santaC;
  const R = 29, C = 24;                       // content 27x22 + 1px margin for the outline
  const g = Array.from({ length: R }, () => Array(C).fill('.'));
  const px = (r, c, ch) => { if (r >= 0 && r < R - 1 && c >= 0 && c < C - 1) g[r + 1][c + 1] = ch; };
  const hl = (r, c0, c1, ch) => { for (let c = c0; c <= c1; c++) px(r, c, ch); };
  const box = (r0, c0, r1, c1, ch) => { for (let r = r0; r <= r1; r++) hl(r, c0, c1, ch); };
  // boots
  box(23, 4, 26, 9, 'k'); box(23, 12, 26, 17, 'k');
  hl(26, 3, 10, 'k'); hl(26, 11, 18, 'k');
  // coat + shading
  box(11, 2, 22, 19, 'r');
  for (let r = 11; r <= 22; r++) { px(r, 2, 'R'); px(r, 19, 'R'); }
  // left arm on the rail, right arm forward to the reins
  box(13, 0, 17, 2, 'r'); hl(17, 0, 2, 'w');
  hl(12, 19, 21, 'r'); hl(13, 19, 21, 'r'); hl(14, 20, 21, 'r'); hl(15, 20, 21, 'k');
  // belt + gold buckle
  box(20, 2, 21, 19, 'k'); box(20, 9, 21, 11, 'g');
  // beard: big, framing the face, tapering to a point
  hl(10, 4, 17, 'w');
  hl(11, 3, 18, 'w'); hl(12, 3, 18, 'w'); hl(13, 3, 18, 'w');
  hl(14, 4, 17, 'w'); hl(15, 4, 17, 'w');
  hl(16, 5, 16, 'w'); hl(17, 5, 16, 'w');
  hl(18, 6, 15, 'w'); hl(19, 7, 14, 'w');
  // big grin (dark mouth with two teeth) sitting in the beard
  hl(12, 8, 13, 'k'); px(12, 9, 'w'); px(12, 12, 'w');
  // face
  box(6, 5, 9, 16, 's');
  hl(5, 6, 15, 's');                            // forehead under the brim
  hl(6, 6, 8, 'w'); hl(6, 13, 15, 'w');         // bushy brows
  px(7, 7, 'k'); px(7, 14, 'k');                // eyes
  px(8, 10, 'n'); px(8, 11, 'n'); px(9, 10, 'n'); px(9, 11, 'n');   // nose
  // hat: white brim, red cone flopping right, white pompom
  hl(4, 3, 18, 'w'); hl(3, 3, 18, 'w');
  hl(2, 7, 16, 'r'); hl(1, 9, 15, 'r'); hl(0, 11, 14, 'r');
  hl(0, 15, 18, 'w'); hl(1, 15, 19, 'w');
  outline8(g, 'o');
  return (santaC = make(g.map(r => r.join('')), SANTA_PAL, 2));
}
let rebelC = null;
function rebelDriverSprite() {
  if (rebelC) return rebelC;
  const src = elfCanvas('blue', 0, null, 0, 2, true);   // 40x54, the ordinary elf (no team halo)
  const o = cv(40, 44), x = o.getContext('2d');
  x.imageSmoothingEnabled = false;
  x.drawImage(src, 0, 0, 40, 42, 0, 0, 40, 42);        // head + shoulders, legs cropped behind the rail
  // red scarf at the neck with a tail streaming back
  x.fillStyle = '#14172b'; x.fillRect(8, 32, 26, 7); x.fillRect(0, 30, 12, 7);
  x.fillStyle = '#d62839'; x.fillRect(9, 33, 24, 5); x.fillRect(1, 31, 11, 5);
  x.fillStyle = '#8c1d2b'; x.fillRect(9, 36, 24, 2); x.fillRect(1, 34, 11, 2);
  x.fillStyle = '#ff7a86'; x.fillRect(29, 33, 4, 2);
  return (rebelC = o);
}
function pxLine(ctx, x0, y0, x1, y1, col, w) {
  const n = Math.max(1, Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)));
  ctx.fillStyle = col;
  for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), w || 1, w || 1);
}
function drawSleigh(ctx, s, t, sideArg) {
  const side = ((sideArg || (s && s.side) || 'loyal') === 'rebel') ? 'rebel' : 'loyal';
  const P = SLEIGH_COL[side];
  ctx.save(); ctx.translate(Math.round(s.x), Math.round(s.y)); ctx.scale(s.d, 1);
  // reindeer + harnesses (unchanged geometry/behaviour)
  for (let i = 0; i < 4; i++) {
    const ox = 120 + i * 50, ph = Math.round(Math.sin(t * 10 + i) * 3), lg = Math.sin(t * 12 + i) > 0 ? 1 : -1;
    ctx.save(); ctx.translate(ox, ph);
    ctx.fillStyle = '#14172b'; ctx.fillRect(-14, -6, 28, 12); ctx.fillRect(10, -14, 8, 10); ctx.fillRect(14, -12, 12, 8);
    ctx.fillRect(-12, 6, 4, 10 + lg * 2); ctx.fillRect(-2, 6, 4, 10 - lg * 2); ctx.fillRect(6, 6, 4, 10 + lg * 2); ctx.fillRect(10, 6, 4, 10 - lg * 2);
    ctx.fillStyle = '#c9a15a'; ctx.fillRect(12, -22, 2, 8); ctx.fillRect(16, -24, 2, 10); ctx.fillRect(8, -26, 8, 2); ctx.fillRect(16, -28, 8, 2);
    ctx.fillStyle = i === 3 ? '#ff2a2a' : '#d9a441'; ctx.fillRect(24, -10, 4, 4);
    ctx.fillStyle = '#ffd23f'; ctx.fillRect(-14, -2, 28, 2);
    ctx.restore();
  }
  ctx.fillStyle = '#ffd23f'; ctx.fillRect(40, 0, 82, 2);
  // hull (same box as before: -46,-26,96,38)
  ctx.fillStyle = '#14172b'; ctx.fillRect(-46, -26, 96, 38);
  ctx.fillStyle = P.main; ctx.fillRect(-44, -24, 92, 34); ctx.fillStyle = P.dark; ctx.fillRect(-44, 4, 92, 6);
  ctx.fillStyle = P.trim; ctx.fillRect(-44, -24, 92, 3); ctx.fillRect(-50, 14, 104, 4); ctx.fillRect(48, 6, 6, 10); ctx.fillRect(-54, 8, 6, 10);
  if (side === 'rebel') {
    ctx.fillStyle = P.trim; ctx.fillRect(-44, -1, 92, 2);
    ctx.drawImage(snowCanvas(2, '#ffffff'), -39, -17);
  } else {
    // gold bell crest on the front panel
    ctx.fillStyle = '#14172b'; ctx.fillRect(30, -21, 6, 3); ctx.fillRect(27, -18, 12, 12); ctx.fillRect(25, -8, 16, 3);
    ctx.fillStyle = '#ffd23f'; ctx.fillRect(31, -20, 4, 2); ctx.fillRect(28, -17, 10, 9); ctx.fillRect(26, -8, 14, 2);
    ctx.fillStyle = '#c99a12'; ctx.fillRect(34, -17, 4, 9);
    ctx.fillStyle = '#14172b'; ctx.fillRect(31, -5, 4, 3);
    ctx.fillStyle = '#fff6c0'; ctx.fillRect(29, -16, 2, 4);
  }
  // backrest
  ctx.fillStyle = '#14172b'; ctx.fillRect(-41, -39, 24, 17);
  ctx.fillStyle = P.seat; ctx.fillRect(-40, -38, 22, 16);
  ctx.fillStyle = P.seatHi; ctx.fillRect(-40, -38, 22, 3);
  ctx.fillStyle = side === 'rebel' ? '#cfd6e8' : '#d62839'; ctx.fillRect(-36, -42, 6, 6);
  // cargo: sack of bombs (loyal) / ammo crate (rebel)
  if (side === 'loyal') {
    // hessian sack with a gold tie and three bombs poking out
    ctx.fillStyle = '#14172b'; ctx.fillRect(-42, -40, 28, 18); ctx.fillRect(-36, -46, 16, 8);
    ctx.fillStyle = '#5b351d'; ctx.fillRect(-41, -39, 26, 16); ctx.fillRect(-35, -45, 14, 7);
    ctx.fillStyle = '#8a5a2c'; ctx.fillRect(-41, -39, 26, 3);
    ctx.fillStyle = '#c9a15a'; ctx.fillRect(-32, -38, 8, 2);
    ctx.fillStyle = '#ffd23f'; ctx.fillRect(-36, -43, 16, 3);
    for (const [bx, by] of [[-38, -52], [-30, -55], [-23, -51]]) {
      ctx.fillStyle = '#ffd23f'; ctx.fillRect(bx + 2, by - 4, 3, 3);
      ctx.fillStyle = '#14172b'; ctx.fillRect(bx - 1, by - 1, 8, 8);
      ctx.fillStyle = '#222733'; ctx.fillRect(bx, by, 6, 6);
      ctx.fillStyle = '#454c5c'; ctx.fillRect(bx + 1, by + 1, 2, 2);
    }
  } else {
    ctx.fillStyle = '#14172b'; ctx.fillRect(-41, -40, 26, 16);
    ctx.fillStyle = '#243a72'; ctx.fillRect(-40, -39, 24, 14);
    ctx.fillStyle = '#cfd6e8'; ctx.fillRect(-40, -36, 24, 2); ctx.fillRect(-40, -31, 24, 2);
    ctx.fillStyle = '#8ab8ff'; ctx.fillRect(-35, -39, 6, 2);
  }
  // driver: seated, clipped at the rail line
  ctx.save(); ctx.beginPath(); ctx.rect(-70, -150, 150, 130); ctx.clip();
  if (side === 'loyal') ctx.drawImage(santaSprite(), -22, -68); else ctx.drawImage(rebelDriverSprite(), -8, -66);
  ctx.restore();
  // near-side top rail, drawn over the driver's lap
  ctx.fillStyle = '#14172b'; ctx.fillRect(-46, -26, 96, 2);
  ctx.fillStyle = P.main; ctx.fillRect(-44, -24, 92, 4);
  ctx.fillStyle = P.trim; ctx.fillRect(-44, -24, 92, 2);
  // reins from the driver's hand out to the lead reindeer
  const hx = side === 'loyal' ? 20 : 22, hy = side === 'loyal' ? -35 : -38;
  pxLine(ctx, hx, hy, 118, -10, '#14172b', 3);
  pxLine(ctx, hx, hy, 118, -10, '#8a5a2c', 2);
  ctx.restore();
}

return { drawNadeFuse, drawCrate, setWorld, W, H, WATER, TEAM, TEAM_NAMES, BASE, rng, drawElfBody, drawArmWeapon, drawBino, muzzle, weaponIcon, elfPreview, elfCanvas, drawProj, rocketTrail, rocketFlame, buildTerrain, carve, buildBackdrop, drawBackdrop, drawWater, makeProps, drawProp, drawSleigh, propCanvas, flagCanvas,
  satellite, laserBeam, laserImpact, drawMine, neuralBeam, neuralSwirl, SIDE_OF };
})();

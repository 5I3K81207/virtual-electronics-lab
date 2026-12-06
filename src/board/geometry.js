// Breadboard + instrument-jack geometry. Grid units: 1 = one 0.1" hole pitch.
export const P = 20;            // px per grid unit
export const COLS = 64;
export const OX = 40, OY = 150; // pixel origin of grid (0,0)
export const ROWS_TOP = ['a', 'b', 'c', 'd', 'e'];
export const ROWS_BOT = ['f', 'g', 'h', 'i', 'j'];
const RAILS = { 0: 't-', 1: 't+', 16: 'b+', 17: 'b-' };
const RAIL_KEY = { 't-': 'RT-', 't+': 'RT+', 'b+': 'RB+', 'b-': 'RB-' };

export const JACK_Y = -5;
// name, label, colour, gx, group
const JACK_LIST = [
  ['FG+', 'OUT', '#d33', 1, 'FUNCTION GEN'], ['FG-', 'GND', '#222', 3, 'FUNCTION GEN'],
  ['CH1', 'CH1', '#e8d33a', 6, 'OSCILLOSCOPE'], ['CH1G', 'GND', '#222', 8, 'OSCILLOSCOPE'],
  ['CH2', 'CH2', '#35c8e8', 10, 'OSCILLOSCOPE'], ['CH2G', 'GND', '#222', 12, 'OSCILLOSCOPE'],
  ['P1+', 'CH1+', '#d33', 15, 'DC SUPPLY'], ['P1-', 'CH1−', '#222', 17, 'DC SUPPLY'],
  ['P2+', 'CH2+', '#d33', 19, 'DC SUPPLY'], ['P2-', 'CH2−', '#222', 21, 'DC SUPPLY'],
  ['EARTH', 'EARTH', '#2a9d3a', 23, 'DC SUPPLY'],
  ['5V+', '+5V', '#d33', 26, 'DC SUPPLY'], ['5V-', '5V GND', '#222', 28, 'DC SUPPLY'],
  ['15+', '+15V', '#d33', 31, 'DC SUPPLY'], ['15C', 'COM', '#222', 33, 'DC SUPPLY'], ['15-', '−15V', '#36c', 35, 'DC SUPPLY'],
  ['DV', 'V Ω', '#d33', 39, 'MULTIMETER'], ['DC', 'COM', '#222', 41, 'MULTIMETER'], ['DA', 'mA', '#d33', 43, 'MULTIMETER'],
];
// Centre the jack panel over the breadboard (jack positions are only drawn; wires refer to jacks by name).
const JACK_SHIFT = (COLS - 1) / 2 - (Math.min(...JACK_LIST.map((j) => j[3])) + Math.max(...JACK_LIST.map((j) => j[3]))) / 2;
export const JACKS = JACK_LIST.map(([n, l, c, gx, g]) => [n, l, c, gx + JACK_SHIFT, g]);
export const JACK_BY_NAME = Object.fromEntries(JACKS.map((j) => [j[0], { name: j[0], label: j[1], color: j[2], gx: j[3], gy: JACK_Y, group: j[4] }]));
// Jacks tied to mains earth (BNC shells of the generator and scope, supply earth post)
export const EARTHED = ['FG-', 'CH1G', 'CH2G', 'EARTH'];

export function railHasHole(gx) { return gx >= 1 && gx <= COLS - 2 && (gx - 1) % 6 !== 5; }

// Hole name at grid position, or null
export function holeAt(gx, gy) {
  gx = Math.round(gx); gy = Math.round(gy);
  if (gx < 0 || gx >= COLS) return null;
  if (gy >= 3 && gy <= 7) return ROWS_TOP[gy - 3] + (gx + 1);
  if (gy >= 10 && gy <= 14) return ROWS_BOT[gy - 10] + (gx + 1);
  if (RAILS[gy] && railHasHole(gx)) return RAILS[gy] + (gx + 1);
  return null;
}

export function holePos(name) {
  if (JACK_BY_NAME[name]) { const j = JACK_BY_NAME[name]; return { gx: j.gx, gy: j.gy }; }
  const r = name.match(/^([tb][+-])(\d+)$/);
  if (r) {
    const gy = +Object.keys(RAILS).find((k) => RAILS[k] === r[1]);
    return { gx: +r[2] - 1, gy };
  }
  const m = name.match(/^([a-j])(\d+)$/);
  if (!m) return null;
  const ri = 'abcdefghij'.indexOf(m[1]);
  return { gx: +m[2] - 1, gy: ri < 5 ? ri + 3 : ri - 5 + 10 };
}

export function px(gx, gy) { return [OX + gx * P, OY + gy * P]; }

// Electrical strip a hole belongs to (union-find key)
export function stripKey(name) {
  if (JACK_BY_NAME[name]) return name;
  const r = name.match(/^([tb][+-])\d+$/);
  if (r) return RAIL_KEY[r[1]];
  const m = name.match(/^([a-j])(\d+)$/);
  if (!m) return null;
  return ('abcde'.includes(m[1]) ? 'T' : 'B') + m[2];
}

export function allHoles() {
  const out = [];
  for (let gx = 0; gx < COLS; gx++) for (let gy = 0; gy <= 17; gy++) {
    const h = holeAt(gx, gy); if (h) out.push({ name: h, gx, gy });
  }
  return out;
}

export function rotate([dx, dy], rot) {
  switch (((rot % 360) + 360) % 360) {
    case 90: return [-dy, dx];
    case 180: return [-dx, -dy];
    case 270: return [dy, -dx];
    default: return [dx, dy];
  }
}

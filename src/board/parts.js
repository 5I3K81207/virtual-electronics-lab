// Component catalog: pins (grid offsets at rotation 0), editable properties, simulation build, SVG drawing.
// To add a part: add an entry here. Nothing else needs to change.
//
// Entry fields
//   name, cat            palette label and category
//   pins                 [{dx, dy, label}] grid offsets of each lead (pin 1 first)
//   props                [{key, label, kind: value|select|bool|range, unit, def, options, min, max, step, fmt, signed}]
//   build(c, nodes, p)   adds elements to the circuit, returns them (els.live(p) applies a prop change in place)
//   draw(part, p)        SVG in local coordinates (pin 1 at the origin, 1 grid unit = P px)
//   monitor(els, part)   optional; called ~5×/s, returns part.sim (drawn by draw) or undefined
//   knob                 range prop the mouse wheel turns on the board
//   dbl(props)           double-click action: returns the props to change
//   momentary            bool prop held true while the mouse button is down on the part
import * as E from '../sim/elements.js';
import { DIODES, LEDS, zenerModel, ZENER_VOLTAGES, BJTS, OPAMPS, MOSFETS, JFETS, THYRISTORS, DIAC, UJT, REGULATORS } from '../sim/models.js';
import { P } from './geometry.js';
import { mcuParts, MCU_CATEGORIES } from './mcu.js';
import { formatValue, parseValue } from '../sim/units.js';

const pin = (dx, dy, label) => ({ dx, dy, label });
const row = (...labels) => labels.map((l, i) => (l === null ? null : pin(i, 0, l))).filter(Boolean);
const at = (xs, labels) => xs.map((x, i) => pin(x, 0, labels[i]));
const leg = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="leg"/>`;
const txt = (x, y, s, cls = 'plabel') => `<text x="${x}" y="${y}" class="${cls}">${s}</text>`;
const fmt = formatValue;
const TAU = 2 * Math.PI;

// ---------- shared drawing helpers ----------
const BAND = ['#000', '#7a4a1d', '#d22', '#f80', '#ee0', '#1a1', '#22d', '#a3d', '#888', '#fff'];
function bands(R) {
  if (!(R > 0)) return [BAND[0], BAND[0], BAND[0]];
  let exp = Math.floor(Math.log10(R)) - 1;
  let sig = Math.round(R / Math.pow(10, exp));
  if (sig >= 100) { sig = Math.round(sig / 10); exp++; }
  const mult = exp >= 0 && exp <= 9 ? BAND[exp] : exp === -1 ? '#c9a227' : '#c0c0c0';
  return [BAND[Math.floor(sig / 10)], BAND[sig % 10], mult];
}
function axial(len, bodyW, inner) {
  const L = len * P, mid = L / 2;
  return leg(0, 0, mid - bodyW / 2, 0) + leg(mid + bodyW / 2, 0, L, 0) + `<g transform="translate(${mid},0)">${inner}</g>`;
}
// Rectangular module sitting above a row of pins (sources, meters, relays, boxes…).
function module(xs, h, label, extra = '', labels = null) {
  const x0 = Math.min(...xs) * P - 9, x1 = Math.max(...xs) * P + 9;
  return xs.map((x) => leg(x * P, 0, x * P, -8)).join('') +
    `<rect x="${x0}" y="${-8 - h}" width="${x1 - x0}" height="${h}" rx="4" class="mod"/>` +
    (label ? txt((x0 + x1) / 2, -h + 5, label, 'modlabel') : '') +
    (labels ? xs.map((x, i) => (labels[i] ? txt(x * P, -12, labels[i], 'pinlbl') : '')).join('') : '') + extra;
}
const readout = (cx, y, w, text) => `<rect x="${cx - w / 2}" y="${y}" width="${w}" height="16" rx="2" class="lcdbox"/><text x="${cx}" y="${y + 12}" class="lcdtext">${text}</text>`;
function knobDial(cx, cy, frac, r = 9) {
  const ang = -135 + 270 * Math.max(0, Math.min(1, frac));
  return `<g transform="translate(${cx},${cy}) rotate(${ang})"><circle r="${r}" class="knob"/><line x1="0" y1="0" x2="0" y2="${-r + 1}" class="knobmark"/></g>`;
}
const DIP_PINS = (n) => {
  const half = n / 2, pins = [];
  for (let k = 0; k < half; k++) pins.push(pin(k, 3, String(k + 1)));
  for (let k = 0; k < half; k++) pins.push(pin(half - 1 - k, 0, String(half + 1 + k)));
  return pins;
};
function dip(n, label, inner = '') {
  const half = n / 2, w = (half - 1) * P + 16;
  let s = `<rect x="-8" y="6" width="${w}" height="${3 * P - 12}" rx="3" class="ic"/>`;
  s += `<path d="M -8 ${1.5 * P - 5} a 5 5 0 0 1 0 10" class="notch"/>`;
  s += `<circle cx="0" cy="${3 * P - 14}" r="2" class="dot1"/>`;
  s += inner || txt(w / 2 - 8, 1.5 * P + 4, label, 'iclabel');
  for (let k = 0; k < half; k++) s += leg(k * P, 3 * P, k * P, 3 * P - 6) + leg(k * P, 0, k * P, 6);
  return s;
}
function to92(label, pl) {
  return leg(0, 0, 8, -10) + leg(P, 0, P, -10) + leg(2 * P, 0, 2 * P - 8, -10) +
    `<path d="M 2 -10 H ${2 * P - 2} V -22 A 18 14 0 0 0 2 -22 Z" class="pkg"/>` +
    txt(P, -15, label, 'pkglabel') + pl.map((l, i) => txt(i * P, 12, l, 'pin')).join('');
}
function to220(label, pl) {
  return [0, 1, 2].map((i) => leg(i * P, 0, i * P, -10)).join('') +
    `<rect x="-8" y="-52" width="${2 * P + 16}" height="14" rx="2" class="tab"/><circle cx="${P}" cy="-45" r="3.5" class="hole2"/>` +
    `<rect x="-10" y="-40" width="${2 * P + 20}" height="30" rx="2" class="pkg"/>` +
    txt(P, -21, label, 'iclabel') + pl.map((l, i) => txt(i * P, 12, l, 'pin sm')).join('');
}
function glow(color, amount, r = 10) {
  const a = Math.max(0, Math.min(1, amount));
  return a < 0.02 ? '' : `<circle r="${r + 14 * a}" fill="${color}" opacity="${0.15 + 0.5 * a}" filter="url(#blur)"/>`;
}
function meterBox(xs, reading, labels, title) {
  const x0 = Math.min(...xs) * P, x1 = Math.max(...xs) * P, cx = (x0 + x1) / 2;
  return module(xs, 40, '', readout(cx, -42, x1 - x0 + 4, reading) + txt(cx, -15, title, 'modlabel small'), labels);
}

// ---------- digital IC specs ----------
const gates = (map, fn) => ({
  ins: map.flatMap((m) => m.slice(0, -1)),
  fn: (I) => { const o = {}; for (const m of map) o[m[m.length - 1]] = fn(m.slice(0, -1).map((p) => I.b[p])); return o; },
});
const Q2 = [[1, 2, 3], [4, 5, 6], [9, 10, 8], [12, 13, 11]];
const Q2NOR = [[2, 3, 1], [5, 6, 4], [8, 9, 10], [11, 12, 13]];
const HEX = [[1, 2], [3, 4], [5, 6], [9, 8], [11, 10], [13, 12]];
const T3 = [[1, 2, 13, 12], [3, 4, 5, 6], [9, 10, 11, 8]];
const D4 = [[1, 2, 4, 5, 6], [9, 10, 12, 13, 8]];
const and = (b) => b.every(Boolean), or = (b) => b.some(Boolean);
const SEG7 = [0x7e, 0x30, 0x6d, 0x79, 0x33, 0x5b, 0x1f, 0x70, 0x7f, 0x73, 0x0d, 0x19, 0x23, 0x4b, 0x0f, 0x00]; // abcdefg, a = bit 6
const bcd = (I, pins) => pins.reduce((n, p, k) => n | ((I.b[p] ? 1 : 0) << k), 0);

const CHIPS = {
  '00': { name: 'quad 2-input NAND', n: 14, ...gates(Q2, (b) => !and(b)) },
  '02': { name: 'quad 2-input NOR', n: 14, ...gates(Q2NOR, (b) => !or(b)) },
  '04': { name: 'hex inverter', n: 14, ...gates(HEX, (b) => !b[0]) },
  '08': { name: 'quad 2-input AND', n: 14, ...gates(Q2, and) },
  '10': { name: 'triple 3-input NAND', n: 14, ...gates(T3, (b) => !and(b)) },
  '11': { name: 'triple 3-input AND', n: 14, ...gates(T3, and) },
  '14': {
    name: 'hex Schmitt inverter', n: 14, ins: HEX.map((m) => m[0]),
    info: 'Thresholds 1.7 V rising, 0.9 V falling: turns slow or noisy edges into clean ones.',
    fn: (I, S) => {
      const o = {};
      for (const [a, y] of HEX) {
        let s = S['s' + a] ?? (I.v[a] > 1.7 ? 1 : 0);
        if (I.v[a] > 1.7) s = 1; else if (I.v[a] < 0.9) s = 0;
        S['s' + a] = s; o[y] = !s;
      }
      return o;
    },
  },
  '20': { name: 'dual 4-input NAND', n: 14, ...gates(D4, (b) => !and(b)) },
  '27': { name: 'triple 3-input NOR', n: 14, ...gates(T3, (b) => !or(b)) },
  '32': { name: 'quad 2-input OR', n: 14, ...gates(Q2, or) },
  '86': { name: 'quad 2-input XOR', n: 14, ...gates(Q2, (b) => b[0] !== b[1]) },
  '74': {
    name: 'dual D flip-flop', n: 14, ins: [1, 2, 3, 4, 10, 11, 12, 13],
    info: 'Rising-edge D flip-flops. FF1: CLR 1, D 2, CLK 3, PRE 4, Q 5, Q̄ 6. FF2: Q̄ 8, Q 9, PRE 10, CLK 11, D 12, CLR 13. PRE/CLR are active LOW.',
    fn: (I, S) => {
      const o = {};
      for (const [k, clr, d, clk, pre, q, qn] of [['a', 1, 2, 3, 4, 5, 6], ['b', 13, 12, 11, 10, 9, 8]]) {
        let s = S[k] || 0;
        if (!I.b[pre] && !I.b[clr]) { o[q] = true; o[qn] = true; S[k] = s; continue; }
        if (!I.b[pre]) s = 1; else if (!I.b[clr]) s = 0; else if (I.r(clk)) s = I.b[d] ? 1 : 0;
        S[k] = s; o[q] = !!s; o[qn] = !s;
      }
      return o;
    },
  },
  '76': {
    name: 'dual JK flip-flop', n: 16, vcc: 5, gnd: 13, ins: [1, 2, 3, 4, 16, 6, 7, 8, 9, 12],
    info: 'Falling-edge JK flip-flops. FF1: CLK 1, PRE 2, CLR 3, J 4, K 16, Q 15, Q̄ 14. FF2: CLK 6, PRE 7, CLR 8, J 9, K 12, Q 11, Q̄ 10. VCC = pin 5, GND = pin 13. J = K = 1 toggles.',
    fn: (I, S) => {
      const o = {};
      for (const [k, clk, pre, clr, j, kk, q, qn] of [['a', 1, 2, 3, 4, 16, 15, 14], ['b', 6, 7, 8, 9, 12, 11, 10]]) {
        let s = S[k] || 0;
        if (!I.b[pre] && !I.b[clr]) { o[q] = true; o[qn] = true; continue; }
        if (!I.b[pre]) s = 1; else if (!I.b[clr]) s = 0;
        else if (I.f(clk)) { const J = I.b[j], K = I.b[kk]; s = J && K ? 1 - s : J ? 1 : K ? 0 : s; }
        S[k] = s; o[q] = !!s; o[qn] = !s;
      }
      return o;
    },
  },
  '90': {
    name: 'decade counter', n: 14, vcc: 5, gnd: 10, ins: [14, 1, 2, 3, 6, 7],
    info: 'CKA (14) → QA (12) divides by 2; CKB (1) → QB 9, QC 8, QD 11 divides by 5. Link QA to CKB for a BCD count 0–9 on CKA. R0 (2 & 3 both HIGH) resets to 0, R9 (6 & 7) sets 9. Falling-edge clocked. VCC 5, GND 10.',
    fn: (I, S) => {
      let a = S.a || 0, q = S.q || 0;
      if (I.b[6] && I.b[7]) { a = 1; q = 4; } else if (I.b[2] && I.b[3]) { a = 0; q = 0; }
      else { if (I.f(14)) a ^= 1; if (I.f(1)) q = (q + 1) % 5; }
      S.a = a; S.q = q;
      return { 12: !!a, 9: !!(q & 1), 8: !!(q & 2), 11: !!(q & 4) };
    },
  },
  '93': {
    name: '4-bit binary counter', n: 14, vcc: 5, gnd: 10, ins: [14, 1, 2, 3],
    info: 'CKA (14) → QA (12) divides by 2; CKB (1) → QB 9, QC 8, QD 11 divides by 8. Link QA to CKB for a 0–15 count. R0 (2 & 3 both HIGH) resets. Falling-edge clocked. VCC 5, GND 10.',
    fn: (I, S) => {
      let a = S.a || 0, q = S.q || 0;
      if (I.b[2] && I.b[3]) { a = 0; q = 0; } else { if (I.f(14)) a ^= 1; if (I.f(1)) q = (q + 1) % 8; }
      S.a = a; S.q = q;
      return { 12: !!a, 9: !!(q & 1), 8: !!(q & 2), 11: !!(q & 4) };
    },
  },
  '164': {
    name: '8-bit shift register (SIPO)', n: 14, ins: [1, 2, 8, 9],
    info: 'Serial input = A (1) AND B (2), shifted in on the rising edge of CLK (8). Outputs QA–QD on 3–6, QE–QH on 10–13. CLR̄ (9) LOW clears.',
    fn: (I, S) => {
      let r = S.r || 0;
      if (!I.b[9]) r = 0; else if (I.r(8)) r = ((r << 1) | (I.b[1] && I.b[2] ? 1 : 0)) & 255;
      S.r = r;
      const o = {}; [3, 4, 5, 6, 10, 11, 12, 13].forEach((p, k) => (o[p] = !!(r & (1 << k)))); return o;
    },
  },
  '47': {
    name: 'BCD to 7-segment decoder (open collector, active LOW)', n: 16, ins: [7, 1, 2, 6, 3, 4, 5], oc: true,
    info: 'BCD in: A 7, B 1, C 2, D 6. Outputs a 13, b 12, c 11, d 10, e 9, f 15, g 14 sink current (active LOW): drive a common-anode display through ~330 Ω resistors. LT̄ 3, BĪ 4, RBĪ 5 float HIGH.',
    fn: (I) => sevenSeg(I, false),
  },
  '48': {
    name: 'BCD to 7-segment decoder (active HIGH)', n: 16, ins: [7, 1, 2, 6, 3, 4, 5], pullup: true,
    info: 'BCD in: A 7, B 1, C 2, D 6. Outputs a 13, b 12, c 11, d 10, e 9, f 15, g 14 are active HIGH with 2 kΩ pull-ups: drive a common-cathode display.',
    fn: (I) => sevenSeg(I, true),
  },
  '138': {
    name: '3-to-8 line decoder', n: 16, ins: [1, 2, 3, 4, 5, 6],
    info: 'Select A 1, B 2, C 3. Enable: G1 (6) HIGH, G2Ā (4) and G2B̄ (5) LOW. Outputs Y0̄–Y7̄ on 15…9, 7 (active LOW).',
    fn: (I) => {
      const en = I.b[6] && !I.b[4] && !I.b[5], sel = bcd(I, [1, 2, 3]), o = {};
      [15, 14, 13, 12, 11, 10, 9, 7].forEach((p, k) => (o[p] = !(en && k === sel))); return o;
    },
  },
  '151': {
    name: '8-to-1 multiplexer', n: 16, ins: [4, 3, 2, 1, 15, 14, 13, 12, 11, 10, 9, 7],
    info: 'Data D0–D7 on 4, 3, 2, 1, 15, 14, 13, 12. Select A 11, B 10, C 9. Strobe Ḡ (7) LOW enables. Y = pin 5, W = Ȳ = pin 6.',
    fn: (I) => {
      if (I.b[7]) return { 5: false, 6: true };
      const y = I.b[[4, 3, 2, 1, 15, 14, 13, 12][bcd(I, [11, 10, 9])]];
      return { 5: y, 6: !y };
    },
  },
  '83': {
    name: '4-bit binary full adder', n: 16, vcc: 5, gnd: 12, ins: [10, 8, 3, 1, 11, 7, 4, 16, 13],
    info: 'A1–A4 on 10, 8, 3, 1; B1–B4 on 11, 7, 4, 16; carry in C0 = 13. Sum Σ1–Σ4 on 9, 6, 2, 15; carry out C4 = 14. VCC 5, GND 12.',
    fn: (I) => {
      const s = bcd(I, [10, 8, 3, 1]) + bcd(I, [11, 7, 4, 16]) + (I.b[13] ? 1 : 0);
      return { 9: !!(s & 1), 6: !!(s & 2), 2: !!(s & 4), 15: !!(s & 8), 14: !!(s & 16) };
    },
  },
};
function sevenSeg(I, activeHigh) {
  const n = bcd(I, [7, 1, 2, 6]);
  let segs = SEG7[n];
  if (!I.b[3]) segs = 0x7f; else if (!I.b[4] || (!I.b[5] && n === 0)) segs = 0;
  const o = {};
  [13, 12, 11, 10, 9, 15, 14].forEach((p, k) => { const on = !!(segs & (0x40 >> k)); o[p] = activeHigh ? on : !on; });
  return o;
}

// ---------- 7-segment geometry (local, digit centred at 0,0, ~24×40) ----------
const SEG_PATHS = {
  a: 'M -8 -18 L 8 -18 L 6 -15 L -6 -15 Z', b: 'M 9 -17 L 9 -2 L 7 -3 L 7 -15 Z', c: 'M 9 2 L 9 17 L 7 15 L 7 3 Z',
  d: 'M -8 18 L 8 18 L 6 15 L -6 15 Z', e: 'M -9 2 L -9 17 L -7 15 L -7 3 Z', f: 'M -9 -17 L -9 -2 L -7 -3 L -7 -15 Z',
  g: 'M -7 0 L -5 -1.5 L 5 -1.5 L 7 0 L 5 1.5 L -5 1.5 Z',
};

// ---------- helpers for builds ----------
const nortonSine = (vrms, f, ph) => (t) => vrms * Math.SQRT2 * Math.sin(TAU * f * t + (ph * Math.PI) / 180);
const avg = (c, n) => c.v(n);
const diff = (a, b) => (c) => c.v(a) - c.v(b);
const deg = (v) => `${Number(v).toFixed(0)} °C`;
const luxOf = (x) => Math.pow(10, 4 * x); // light slider 0…1 → 1 lux … 10 klux
const luxFmt = (x) => `${fmt(luxOf(x), 'lx', 2)}`;
const luxInv = (lx) => Math.log10(Math.max(1, lx)) / 4; // typed lux → slider 0…1
const pct = (p) => p / 100; // typed % → fraction

export const PARTS = {
  // ======================= Sources =======================
  battery: {
    name: 'Battery / cell', cat: 'Sources', pins: at([0, 3], ['+', '−']),
    props: [{ key: 'V', label: 'EMF', kind: 'value', unit: 'V', def: '9' }, { key: 'R', label: 'Internal resistance', kind: 'value', unit: 'Ω', def: '0.5' }],
    info: 'Floating DC cell with internal resistance. Terminal voltage drops by I·R under load.',
    build: (c, n, p) => [c.add(new E.NortonSource(n[0], n[1], Math.max(p.R, 1e-3), () => p.V))],
    draw: (part, p) => module([0, 3], 24, '', `<rect x="${3 * P + 9}" y="-26" width="4" height="12" rx="1" class="mod"/>` + txt(1.5 * P, -16, fmt(p.V, 'V'), 'modlabel'), ['+', '−']),
  },
  vsource: {
    name: 'DC voltage source', cat: 'Sources', pins: at([0, 3], ['+', '−']),
    props: [{ key: 'V', label: 'Voltage', kind: 'value', unit: 'V', def: '5', signed: true }],
    info: 'Ideal floating DC source (1 mΩ). Earth one terminal or tie it to your circuit ground.',
    build: (c, n, p) => [c.add(new E.NortonSource(n[0], n[1], 1e-3, () => p.V))],
    draw: (part, p) => module([0, 3], 40, 'DC', txt(1.5 * P, -24, fmt(p.V, 'V'), 'modlabel small'), ['+', '−']),
  },
  isource: {
    name: 'DC current source', cat: 'Sources', pins: at([0, 3], ['out', 'in']),
    props: [{ key: 'I', label: 'Current', kind: 'value', unit: 'A', def: '10m' }, { key: 'Vc', label: 'Compliance voltage', kind: 'value', unit: 'V', def: '30' }],
    info: 'Pushes the set current out of “out” and back into “in”, up to the compliance voltage (then it behaves as a voltage source).',
    build: (c, n, p) => [c.add(new E.SupplyChannel(n[0], n[1], { v: p.Vc, i: p.I }, () => true))],
    draw: (part, p) => module([0, 3], 40, 'I SOURCE', txt(1.5 * P, -24, fmt(p.I, 'A'), 'modlabel small'), ['out', 'in']),
  },
  acsource: {
    name: 'AC voltage source', cat: 'Sources', pins: at([0, 3], ['L', 'N']),
    props: [{ key: 'V', label: 'Voltage (rms)', kind: 'value', unit: 'V', def: '12' }, { key: 'f', label: 'Frequency', kind: 'value', unit: 'Hz', def: '50' },
      { key: 'ph', label: 'Phase', kind: 'value', unit: '°', def: '0', signed: true }],
    info: 'Floating (isolated) sine source, like a lab isolation transformer. Peak = √2 × rms.',
    build: (c, n, p) => [c.add(new E.NortonSource(n[0], n[1], 0.01, nortonSine(p.V, p.f, p.ph)))],
    draw: (part, p) => module([0, 3], 40, 'AC', txt(1.5 * P, -24, `${fmt(p.V, 'V')} · ${fmt(p.f, 'Hz')}`, 'modlabel small'), ['L', 'N']),
  },
  threephase: {
    name: 'Three-phase source (star)', cat: 'Sources', pins: at([0, 2, 4, 6], ['R', 'Y', 'B', 'N']),
    props: [{ key: 'V', label: 'Line voltage (rms)', kind: 'value', unit: 'V', def: '24' }, { key: 'f', label: 'Frequency', kind: 'value', unit: 'Hz', def: '50' }],
    info: 'Balanced star-connected supply, sequence R-Y-B. Phase voltage = line / √3. Neutral N floats until you connect it.',
    build(c, n, p) {
      const vph = p.V / Math.sqrt(3);
      return [0, -120, 120].map((ph, k) => c.add(new E.NortonSource(n[k], n[3], 0.01, nortonSine(vph, p.f, ph))));
    },
    draw: (part, p) => module([0, 2, 4, 6], 40, '3-PHASE', txt(3 * P, -24, `${fmt(p.V, 'V')} line · ${fmt(p.f, 'Hz')}`, 'modlabel small'), ['R', 'Y', 'B', 'N']),
  },
  clock: {
    name: 'Clock / pulse source (TTL)', cat: 'Sources', pins: at([0, 2], ['OUT', 'GND']),
    props: [{ key: 'f', label: 'Frequency', kind: 'value', unit: 'Hz', def: '1' }, { key: 'duty', label: 'Duty cycle', kind: 'range', min: 0.05, max: 0.95, step: 0.05, def: 0.5, fmt: (v) => `${(v * 100).toFixed(0)} %`, inv: pct }],
    info: '0 / 5 V square wave, 50 Ω output. Its GND floats: tie it to your logic ground.',
    build(c, n, p) {
      const s = { f: p.f, d: p.duty };
      const els = [c.add(new E.NortonSource(n[0], n[1], 50, (t) => (((t * s.f) % 1) < s.d ? 5 : 0)))];
      els.live = (q) => { s.f = q.f; s.d = q.duty; };
      return els;
    },
    draw: (part, p) => module([0, 2], 40, 'CLOCK', txt(P, -24, fmt(p.f, 'Hz'), 'modlabel small'), ['OUT', 'GND']),
  },

  // ======================= Passive =======================
  resistor: {
    name: 'Resistor', cat: 'Resistors & capacitors', pins: [pin(0, 0), pin(4, 0)],
    props: [{ key: 'R', label: 'Resistance', kind: 'value', unit: 'Ω', def: '1k' }],
    build: (c, n, p) => [c.add(new E.Resistor(n[0], n[1], p.R))],
    draw(part, p) {
      const [b1, b2, b3] = bands(p.R);
      return axial(4, 34, `<rect x="-17" y="-6" width="34" height="12" rx="5" class="res"/>
        <rect x="-11" y="-6" width="4" height="12" fill="${b1}"/><rect x="-4" y="-6" width="4" height="12" fill="${b2}"/>
        <rect x="3" y="-6" width="4" height="12" fill="${b3}"/><rect x="10" y="-6" width="3" height="12" fill="#c9a227"/>`)
        + txt(2 * P, -10, fmt(p.R, 'Ω'));
    },
  },
  pot: {
    name: 'Potentiometer', cat: 'Resistors & capacitors', pins: row('1', 'W', '3'), knob: 'pos',
    props: [{ key: 'R', label: 'Total resistance', kind: 'value', unit: 'Ω', def: '10k' },
      { key: 'pos', label: 'Wiper position', kind: 'range', def: 0.5, fmt: (v) => `${(v * 100).toFixed(0)} %`, inv: pct }],
    info: 'Scroll over it on the board, or turn the knob here, to move the wiper. Use pins 1-W only for a rheostat.',
    build(c, n, p) {
      const r1 = new E.Resistor(n[0], n[1], Math.max(p.R * p.pos, 0.5));
      const r2 = new E.Resistor(n[1], n[2], Math.max(p.R * (1 - p.pos), 0.5));
      const els = [c.add(r1), c.add(r2)];
      els.live = (q) => { r1.R = Math.max(q.R * q.pos, 0.5); r2.R = Math.max(q.R * (1 - q.pos), 0.5); };
      return els;
    },
    draw: (part, p) => `<rect x="-6" y="-30" width="${2 * P + 12}" height="26" rx="3" class="pot"/>` +
      leg(0, 0, 0, -6) + leg(P, 0, P, -6) + leg(2 * P, 0, 2 * P, -6) + knobDial(P, -17, p.pos, 10) + txt(P, -34, fmt(p.R, 'Ω')),
  },
  rbox: {
    name: 'Decade resistance box', cat: 'Resistors & capacitors', pins: at([0, 4], ['', '']),
    props: [{ key: 'R', label: 'Resistance', kind: 'value', unit: 'Ω', def: '1k' }],
    info: 'Bench resistance box: type any value (1 Ω … 10 MΩ). Use it for bridges and load lines.',
    build: (c, n, p) => [c.add(new E.Resistor(n[0], n[1], Math.max(p.R, 1e-3)))],
    draw: (part, p) => module([0, 4], 40, 'R BOX', [0.5, 1.5, 2.5, 3.5].map((k) => knobDial(k * P, -22, 0.5, 6)).join('') + readout(2 * P, -64, 70, fmt(p.R, 'Ω'))),
  },
  capacitor: {
    name: 'Capacitor (ceramic / film)', cat: 'Resistors & capacitors', pins: [pin(0, 0), pin(2, 0)],
    props: [{ key: 'C', label: 'Capacitance', kind: 'value', unit: 'F', def: '100n' }],
    build: (c, n, p) => [c.add(new E.Capacitor(n[0], n[1], p.C))],
    draw: (part, p) => leg(0, 0, 14, -10) + leg(2 * P, 0, 26, -10) +
      `<ellipse cx="${P}" cy="-16" rx="12" ry="9" class="cer"/>` + txt(P, -28, fmt(p.C, 'F')),
  },
  electrolytic: {
    name: 'Electrolytic capacitor', cat: 'Resistors & capacitors', pins: [pin(0, 0, '+'), pin(2, 0, '−')],
    props: [{ key: 'C', label: 'Capacitance', kind: 'value', unit: 'F', def: '10u' }],
    info: 'Polarised: the − lead (stripe) must sit at the lower potential. Reverse bias shows a warning.',
    build: (c, n, p) => [c.add(new E.Capacitor(n[0], n[1], p.C))],
    monitor: (els) => ({ reverse: els[0].vprev < -1 }),
    draw: (part, p) => {
      const bad = part.sim && part.sim.reverse;
      return leg(0, 0, 10, -8) + leg(2 * P, 0, 30, -8) +
        `<rect x="4" y="-36" width="32" height="28" rx="5" class="elec${bad ? ' bad' : ''}"/>
         <rect x="28" y="-36" width="8" height="28" class="stripe"/>` +
        txt(P, -40, fmt(p.C, 'F')) + (bad ? txt(P, -52, 'reverse biased', 'warn') : '');
    },
  },
  cbox: {
    name: 'Decade capacitance box', cat: 'Resistors & capacitors', pins: at([0, 4], ['', '']),
    props: [{ key: 'C', label: 'Capacitance', kind: 'value', unit: 'F', def: '1u' }],
    build: (c, n, p) => [c.add(new E.Capacitor(n[0], n[1], p.C))],
    draw: (part, p) => module([0, 4], 40, 'C BOX', [0.5, 1.5, 2.5, 3.5].map((k) => knobDial(k * P, -22, 0.5, 6)).join('') + readout(2 * P, -64, 70, fmt(p.C, 'F'))),
  },
  inductor: {
    name: 'Inductor', cat: 'Inductors & transformers', pins: [pin(0, 0), pin(4, 0)],
    props: [{ key: 'L', label: 'Inductance', kind: 'value', unit: 'H', def: '10m' },
      { key: 'R', label: 'Winding resistance', kind: 'value', unit: 'Ω', def: '5' }],
    build(c, n, p) {
      const mid = c.newNode();
      return [c.add(new E.Inductor(n[0], mid, p.L)), c.add(new E.Resistor(mid, n[1], Math.max(p.R, 1e-3)))];
    },
    draw: (part, p) => axial(4, 36, `<rect x="-18" y="-8" width="36" height="16" rx="7" class="ind"/>`
      + [-12, -6, 0, 6, 12].map((x) => `<line x1="${x}" y1="-8" x2="${x}" y2="8" class="coil"/>`).join(''))
      + txt(2 * P, -12, fmt(p.L, 'H')),
  },
  lbox: {
    name: 'Decade inductance box', cat: 'Inductors & transformers', pins: at([0, 4], ['', '']),
    props: [{ key: 'L', label: 'Inductance', kind: 'value', unit: 'H', def: '100m' }, { key: 'R', label: 'Winding resistance', kind: 'value', unit: 'Ω', def: '10' }],
    build(c, n, p) { const mid = c.newNode(); return [c.add(new E.Inductor(n[0], mid, p.L)), c.add(new E.Resistor(mid, n[1], Math.max(p.R, 1e-3)))]; },
    draw: (part, p) => module([0, 4], 40, 'L BOX', [0.5, 1.5, 2.5, 3.5].map((k) => knobDial(k * P, -22, 0.5, 6)).join('') + readout(2 * P, -64, 70, fmt(p.L, 'H'))),
  },
  transformer: {
    name: 'Transformer, centre-tapped (ideal)', cat: 'Inductors & transformers',
    pins: at([0, 2, 5, 7, 9], ['P1', 'P2', 'S1', 'CT', 'S2']),
    props: [{ key: 'ratio', label: 'Turns ratio (full secondary : primary)', kind: 'value', unit: '', def: '1' }],
    info: 'Ideal transformer. S1–S2 = ratio × (P1–P2); CT is the centre tap. Passes DC (no magnetising inductance).',
    build: (c, n, p) => [c.add(new E.Transformer(n[0], n[1], n[2], n[3], n[4], p.ratio))],
    draw: (part, p) => module([0, 2, 5, 7, 9], 36, '', txt(P, -28, 'PRI', 'modlabel') + txt(7 * P, -28, `SEC ×${p.ratio}`, 'modlabel'), ['P1', 'P2', 'S1', 'CT', 'S2']),
  },
  xfmr: {
    name: 'Transformer, 2-winding (real)', cat: 'Inductors & transformers', pins: at([0, 2, 5, 7], ['P1', 'P2', 'S1', 'S2']),
    props: [{ key: 'ratio', label: 'Turns ratio N2 : N1', kind: 'value', unit: '', def: '0.5' },
      { key: 'Lp', label: 'Primary (magnetising) inductance', kind: 'value', unit: 'H', def: '1' },
      { key: 'k', label: 'Coupling coefficient', kind: 'value', unit: '', def: '0.998' },
      { key: 'Rp', label: 'Primary winding resistance', kind: 'value', unit: 'Ω', def: '1' },
      { key: 'Rs', label: 'Secondary winding resistance', kind: 'value', unit: 'Ω', def: '0.5' }],
    info: 'Coupled-inductor model: blocks DC, draws magnetising current, has leakage and copper loss. Dots at P1 and S1. Use it for open- and short-circuit tests and regulation.',
    build(c, n, p) {
      const x1 = c.newNode(), x2 = c.newNode(), k = Math.min(0.99999, Math.max(0, p.k));
      return [c.add(new E.Resistor(n[0], x1, Math.max(p.Rp, 1e-4))), c.add(new E.Resistor(n[2], x2, Math.max(p.Rs, 1e-4))),
        c.add(new E.CoupledInductors(x1, n[1], x2, n[3], p.Lp, p.Lp * p.ratio * p.ratio, k))];
    },
    draw: (part, p) => module([0, 2, 5, 7], 36, '', txt(P, -28, 'PRI •', 'modlabel') + txt(6 * P, -28, `• SEC ${p.ratio}:1`, 'modlabel'), ['P1', 'P2', 'S1', 'S2']),
  },
  variac: {
    name: 'Variac (autotransformer)', cat: 'Inductors & transformers', pins: at([0, 2, 4], ['IN', 'COM', 'OUT']), knob: 'pos',
    props: [{ key: 'pos', label: 'Output', kind: 'range', def: 0.5, fmt: (v) => `${(v * 100).toFixed(0)} % of input`, inv: pct }],
    info: 'Ideal variable autotransformer: OUT–COM = setting × (IN–COM). Scroll over it to turn the dial. Feed it from an AC source.',
    build(c, n, p) {
      const s = { r: p.pos };
      const els = [c.add(new E.IdealTransformer(n[0], n[1], n[2], n[1], () => s.r))];
      els.live = (q) => (s.r = q.pos);
      return els;
    },
    draw: (part, p) => module([0, 2, 4], 46, 'VARIAC', knobDial(2 * P, -28, p.pos, 12) + txt(2 * P, -60, `${(p.pos * 100).toFixed(0)} %`), ['IN', 'COM', 'OUT']),
  },

  // ======================= Switches & protection =======================
  switch: {
    name: 'Toggle switch (SPST)', cat: 'Switches & protection', pins: [pin(0, 0), pin(2, 0)], dbl: (p) => ({ closed: !p.closed }),
    props: [{ key: 'closed', label: 'Closed', kind: 'bool', def: false }],
    info: 'Double-click it on the board to flip it.',
    build(c, n, p) { const s = new E.Switch(n[0], n[1], p.closed); const els = [c.add(s)]; els.live = (q) => (s.closed = q.closed); return els; },
    draw: (part, p) => `<rect x="-4" y="-26" width="${2 * P + 8}" height="20" rx="3" class="sw"/>` + leg(0, 0, 0, -6) + leg(2 * P, 0, 2 * P, -6) +
      `<rect x="${p.closed ? 2 * P - 18 : 6}" y="-22" width="12" height="12" rx="2" class="swknob${p.closed ? ' on' : ''}"/>` + txt(P, -30, p.closed ? 'ON' : 'OFF'),
  },
  spdt: {
    name: 'Changeover switch (SPDT)', cat: 'Switches & protection', pins: row('A', 'COM', 'B'), dbl: (p) => ({ toA: !p.toA }),
    props: [{ key: 'toA', label: 'COM connected to A', kind: 'bool', def: true }],
    info: 'COM connects to A or to B. Double-click to flip.',
    build(c, n, p) {
      const a = new E.Switch(n[1], n[0], p.toA), b = new E.Switch(n[1], n[2], !p.toA);
      const els = [c.add(a), c.add(b)]; els.live = (q) => { a.closed = q.toA; b.closed = !q.toA; }; return els;
    },
    draw: (part, p) => `<rect x="-6" y="-26" width="${2 * P + 12}" height="20" rx="3" class="sw"/>` + [0, 1, 2].map((k) => leg(k * P, 0, k * P, -6)).join('') +
      `<rect x="${p.toA ? 2 : 2 * P - 14}" y="-22" width="12" height="12" rx="2" class="swknob on"/>` + txt(P, -30, p.toA ? 'COM–A' : 'COM–B'),
  },
  dpdt: {
    name: 'Double-pole changeover (DPDT)', cat: 'Switches & protection', dbl: (p) => ({ toA: !p.toA }),
    pins: [pin(0, 3, 'A1'), pin(1, 3, 'C1'), pin(2, 3, 'B1'), pin(0, 0, 'A2'), pin(1, 0, 'C2'), pin(2, 0, 'B2')],
    props: [{ key: 'toA', label: 'Commons connected to A', kind: 'bool', def: true }],
    info: 'Two ganged changeover switches; straddle the centre channel. C1/C2 move together between A and B. Double-click to flip — reverses a motor or swaps a meter.',
    build(c, n, p) {
      const sw = [[1, 0, true], [1, 2, false], [4, 3, true], [4, 5, false]].map(([cm, x, isA]) => Object.assign(c.add(new E.Switch(n[cm], n[x], isA ? p.toA : !p.toA)), { isA }));
      sw.live = (q) => sw.forEach((s) => (s.closed = s.isA ? q.toA : !q.toA)); return sw;
    },
    draw: (part, p) => [0, 1, 2].map((k) => leg(k * P, 0, k * P, 8) + leg(k * P, 3 * P, k * P, 3 * P - 8)).join('') +
      `<rect x="-8" y="8" width="${2 * P + 16}" height="${3 * P - 16}" rx="3" class="sw"/>` +
      `<rect x="${p.toA ? 0 : 2 * P - 20}" y="${1.5 * P - 8}" width="20" height="16" rx="2" class="swknob on"/>` + txt(P, -6, p.toA ? 'to A' : 'to B'),
  },
  button: {
    name: 'Push button', cat: 'Switches & protection', pins: [pin(0, 0), pin(2, 0)], momentary: 'pressed',
    props: [{ key: 'type', label: 'Contact', kind: 'select', options: ['Normally open', 'Normally closed'], def: 'Normally open' },
      { key: 'pressed', label: 'Pressed', kind: 'bool', def: false, hidden: true }],
    info: 'Momentary: press and hold it on the board with the mouse.',
    build(c, n, p) {
      const no = p.type === 'Normally open', s = new E.Switch(n[0], n[1], no ? p.pressed : !p.pressed);
      const els = [c.add(s)]; els.live = (q) => (s.closed = (q.type === 'Normally open') === !!q.pressed); return els;
    },
    draw: (part, p) => `<rect x="-6" y="-24" width="${2 * P + 12}" height="18" rx="3" class="sw"/>` + leg(0, 0, 0, -6) + leg(2 * P, 0, 2 * P, -6) +
      `<circle cx="${P}" cy="-15" r="${p.pressed ? 6 : 8}" class="btncap${p.pressed ? ' on' : ''}"/>` + txt(P, -28, p.type === 'Normally open' ? 'NO' : 'NC'),
  },
  relay: {
    name: 'Relay (SPDT)', cat: 'Switches & protection', pins: at([0, 2, 4, 5, 6], ['COIL', 'COIL', 'COM', 'NC', 'NO']),
    props: [{ key: 'V', label: 'Coil voltage', kind: 'select', options: ['5', '12', '24'], def: '12' }],
    info: 'Coil ≈ 0.4 W at rated voltage, L/R ≈ 5 ms. Pulls in at 70 % of rated current, drops out below 30 %. Put a flyback diode across the coil when you drive it from a transistor.',
    build(c, n, p) {
      const V = parseFloat(p.V), R = (V * V) / 0.4, Inom = V / R, x = c.newNode();
      const L = c.add(new E.Inductor(n[0], x, 0.005 * R)), r = c.add(new E.Resistor(x, n[1], R));
      const no = c.add(new E.Switch(n[2], n[4], false)), nc = c.add(new E.Switch(n[2], n[3], true));
      const ctl = c.add(new E.RelayCtl(L, no, nc, 0.7 * Inom, 0.3 * Inom));
      return [ctl, L, r, no, nc];
    },
    monitor: (els) => ({ on: els[0].on }),
    draw: (part, p) => module([0, 2, 4, 5, 6], 36, `RELAY ${p.V} V`, `<circle cx="${6 * P}" cy="-30" r="4" class="${part.sim?.on ? 'ind-on' : 'ind-off'}"/>`, ['COIL', 'COIL', 'COM', 'NC', 'NO']),
  },
  fuse: {
    name: 'Fuse', cat: 'Switches & protection', pins: [pin(0, 0), pin(3, 0)], dbl: () => ({ blown: false }),
    props: [{ key: 'I', label: 'Rating', kind: 'value', unit: 'A', def: '1' }, { key: 'blown', label: 'Blown (untick or double-click to replace)', kind: 'bool', def: false }],
    info: 'Holds rated current indefinitely; blows in seconds at 2×, milliseconds at 10×. Double-click to fit a new one.',
    build(c, n, p) {
      const f = c.add(new E.Fuse(n[0], n[1], { rating: p.I, blown: !!p.blown, R: Math.min(0.1, 0.1 / p.I), tau: 0.5 }));
      const els = [f]; els.live = (q) => { f.blown = !!q.blown; if (!f.blown) f.y = 0; f.rating = q.I; }; return els;
    },
    monitor(els, part) { if (els[0].blown && !part.props.blown) { part.props.blown = true; return { changed: true }; } },
    draw: (part, p) => axial(3, 36, `<rect x="-18" y="-7" width="36" height="14" rx="3" class="glass"/><rect x="-18" y="-7" width="6" height="14" class="cap"/><rect x="12" y="-7" width="6" height="14" class="cap"/>` +
      (p.blown ? `<path d="M -10 0 L -3 -3 M 3 3 L 10 0" class="wire-fil"/>` : `<line x1="-12" y1="0" x2="12" y2="0" class="wire-fil"/>`)) + txt(1.5 * P, -12, p.blown ? 'BLOWN' : fmt(p.I, 'A'), p.blown ? 'warn' : 'plabel'),
  },
  breaker: {
    name: 'Circuit breaker (MCB)', cat: 'Switches & protection', pins: [pin(0, 0), pin(3, 0)], dbl: () => ({ tripped: false }),
    props: [{ key: 'I', label: 'Rating', kind: 'value', unit: 'A', def: '2' }, { key: 'tripped', label: 'Tripped (untick or double-click to reset)', kind: 'bool', def: false }],
    info: 'Thermal trip (slow overload, ~2 s time constant) plus magnetic trip at 5 × rating (B-curve). Double-click to reset.',
    build(c, n, p) {
      const f = c.add(new E.Fuse(n[0], n[1], { rating: p.I, blown: !!p.tripped, R: 0.01, tau: 2, mag: 5 }));
      const els = [f]; els.live = (q) => { f.blown = !!q.tripped; if (!f.blown) f.y = 0; f.rating = q.I; }; return els;
    },
    monitor(els, part) { if (els[0].blown && !part.props.tripped) { part.props.tripped = true; return { changed: true }; } },
    draw: (part, p) => module([0, 3], 40, '', `<rect x="${1.5 * P - 6}" y="-40" width="12" height="18" rx="2" class="swknob${p.tripped ? '' : ' on'}" transform="translate(0,${p.tripped ? 8 : 0})"/>` + txt(1.5 * P, -54, p.tripped ? 'TRIPPED' : `MCB ${fmt(p.I, 'A')}`, p.tripped ? 'warn' : 'plabel')),
  },

  // ======================= Diodes =======================
  diode: {
    name: 'Diode', cat: 'Diodes', pins: [pin(0, 0, 'A'), pin(4, 0, 'K')],
    props: [{ key: 'model', label: 'Type', kind: 'select', options: Object.keys(DIODES), def: Object.keys(DIODES)[0] }],
    info: 'Stripe = cathode (K).',
    build: (c, n, p) => [c.add(new E.Diode(n[0], n[1], DIODES[p.model]))],
    draw: (part, p) => {
      const glass = p.model === 'Germanium' || p.model.includes('signal');
      return axial(4, 30, `<rect x="-15" y="-6" width="30" height="12" rx="3" class="${glass ? 'glass' : 'dio'}"/>
        <rect x="9" y="-6" width="4" height="12" class="${glass ? 'band-dk' : 'band-lt'}"/>`) + txt(2 * P, -10, p.model.split(' ')[0]);
    },
  },
  zener: {
    name: 'Zener diode', cat: 'Diodes', pins: [pin(0, 0, 'A'), pin(4, 0, 'K')],
    props: [{ key: 'Vz', label: 'Zener voltage', kind: 'select', options: ZENER_VOLTAGES.map(String), def: '5.1' }],
    info: 'Use it reverse-biased (cathode stripe towards +) to regulate.',
    build: (c, n, p) => [c.add(new E.Diode(n[0], n[1], zenerModel(parseFloat(p.Vz))))],
    draw: (part, p) => axial(4, 30, `<rect x="-15" y="-6" width="30" height="12" rx="4" class="zen"/>
      <rect x="9" y="-6" width="4" height="12" class="band-dk"/>`) + txt(2 * P, -10, `Z ${p.Vz} V`),
  },
  led: {
    name: 'LED', cat: 'Diodes', pins: [pin(0, 0, 'A'), pin(1, 0, 'K')],
    props: [{ key: 'color', label: 'Colour', kind: 'select', options: Object.keys(LEDS), def: 'red' }],
    info: 'Long leg = anode. Needs a series resistor (about 330 Ω–1 kΩ from 5 V).',
    build: (c, n, p) => [c.add(new E.Diode(n[0], n[1], LEDS[p.color]))],
    monitor(els) { const d = els[0], i = d.n ? d.sumI / d.n : 0; d.sumI = 0; d.n = 0; return { i }; },
    draw(part, p) {
      const col = LEDS[p.color].color, i = part.sim ? part.sim.i : 0;
      return leg(0, 0, 6, -12) + leg(P, 0, 14, -12) +
        `<g transform="translate(${P / 2},-22)">${glow(col, i / 0.015)}
         <path d="M -9 10 L -9 -2 A 9 9 0 0 1 9 -2 L 9 10 Z" fill="${col}" opacity="${0.45 + 0.55 * Math.min(1, i / 0.01)}" stroke="#0004"/>
         <rect x="-11" y="8" width="22" height="3" fill="${col}" opacity=".7"/></g>` +
        txt(0, 12, 'A', 'pin') + txt(P, 12, 'K', 'pin');
    },
  },
  bridge: {
    name: 'Bridge rectifier', cat: 'Diodes', pins: row('+', '~', '~', '−'),
    props: [{ key: 'model', label: 'Diodes', kind: 'select', options: Object.keys(DIODES), def: Object.keys(DIODES)[0] }],
    info: 'Four diodes in one package. AC in on the two ~ pins, DC out on + and −.',
    build(c, n, p) {
      const m = DIODES[p.model];
      return [[n[1], n[0]], [n[2], n[0]], [n[3], n[1]], [n[3], n[2]]].map(([a, k]) => c.add(new E.Diode(a, k, m)));
    },
    draw: () => module([0, 1, 2, 3], 34, 'BRIDGE', '', ['+', '~', '~', '−']),
  },

  // ======================= Transistors =======================
  npn: {
    name: 'NPN transistor', cat: 'Bipolar transistors', pins: row('C', 'B', 'E'),
    props: [{ key: 'model', label: 'Type', kind: 'select', options: Object.keys(BJTS).filter((k) => !BJTS[k].pnp), def: Object.keys(BJTS)[0] }],
    info: 'Pin order (flat face towards you): C, B, E. Includes junction capacitances, so amplifiers roll off at high frequency.',
    build: (c, n, p) => bjt(c, n, BJTS[p.model]),
    draw: (part, p) => (p.model.includes('TO-220') ? to220('NPN', ['C', 'B', 'E']) : to92('NPN', ['C', 'B', 'E'])),
  },
  pnp: {
    name: 'PNP transistor', cat: 'Bipolar transistors', pins: row('C', 'B', 'E'),
    props: [{ key: 'model', label: 'Type', kind: 'select', options: Object.keys(BJTS).filter((k) => BJTS[k].pnp), def: 'PNP general purpose (BC557-type)' }],
    info: 'Pin order (flat face towards you): C, B, E.',
    build: (c, n, p) => bjt(c, n, BJTS[p.model]),
    draw: (part, p) => (p.model.includes('TO-220') ? to220('PNP', ['C', 'B', 'E']) : to92('PNP', ['C', 'B', 'E'])),
  },
  njfet: {
    name: 'N-channel JFET', cat: 'FETs & IGBT', pins: row('D', 'G', 'S'),
    props: [{ key: 'model', label: 'Type', kind: 'select', options: Object.keys(JFETS).filter((k) => !JFETS[k].pch), def: Object.keys(JFETS)[0] }],
    info: 'Depletion device: full current (Idss) at Vgs = 0, off below the pinch-off voltage. Keep the gate reverse-biased.',
    build: (c, n, p) => jfetBuild(c, n, JFETS[p.model]),
    draw: () => to92('N-JFET', ['D', 'G', 'S']),
  },
  pjfet: {
    name: 'P-channel JFET', cat: 'FETs & IGBT', pins: row('D', 'G', 'S'),
    props: [{ key: 'model', label: 'Type', kind: 'select', options: Object.keys(JFETS).filter((k) => JFETS[k].pch), def: 'P-channel (2N5460-type)' }],
    build: (c, n, p) => jfetBuild(c, n, JFETS[p.model]),
    draw: () => to92('P-JFET', ['D', 'G', 'S']),
  },
  nmos: {
    name: 'N-channel MOSFET', cat: 'FETs & IGBT', pins: row('D', 'G', 'S'),
    props: [{ key: 'model', label: 'Type', kind: 'select', options: Object.keys(MOSFETS).filter((k) => !MOSFETS[k].pch), def: Object.keys(MOSFETS)[0] }],
    info: 'Enhancement mode: off below Vgs(th), Id(sat) = K (Vgs − Vth)². Power types include a body diode (S → D).',
    build: (c, n, p) => mosBuild(c, n, MOSFETS[p.model]),
    draw: (part, p) => (p.model.includes('TO-220') ? to220('N-MOS', ['G', 'D', 'S']) : to92('N-MOS', ['D', 'G', 'S'])),
    pinsFor: (p) => (p.model.includes('TO-220') ? ['G', 'D', 'S'] : null),
  },
  pmos: {
    name: 'P-channel MOSFET', cat: 'FETs & IGBT', pins: row('D', 'G', 'S'),
    props: [{ key: 'model', label: 'Type', kind: 'select', options: Object.keys(MOSFETS).filter((k) => MOSFETS[k].pch), def: 'P small-signal (BS250-type)' }],
    info: 'Enhancement mode: turns on when the gate is pulled below the source by more than Vgs(th).',
    build: (c, n, p) => mosBuild(c, n, MOSFETS[p.model]),
    draw: (part, p) => (p.model.includes('TO-220') ? to220('P-MOS', ['G', 'D', 'S']) : to92('P-MOS', ['D', 'G', 'S'])),
  },
  igbt: {
    name: 'IGBT', cat: 'FETs & IGBT', pins: row('G', 'C', 'E'),
    props: [],
    info: 'Insulated-gate bipolar transistor: MOS gate (Vge(th) ≈ 5 V) with a bipolar-like ~0.8 V collector drop. Includes an anti-parallel diode.',
    build(c, n) {
      const x = c.newNode();
      return [c.add(new E.Diode(n[1], x, { Is: 1e-12, n: 1.5 })), c.add(new E.FET(x, n[0], n[2], { Vt: 5, K: 2, lambda: 0.002 })),
        c.add(new E.Diode(n[2], n[1], DIODES['Si rectifier (1N400x-type)']))];
    },
    draw: () => to220('IGBT', ['G', 'C', 'E']),
  },
  ujt: {
    name: 'Unijunction transistor (UJT)', cat: 'Thyristors & triggers', pins: row('E', 'B1', 'B2'),
    props: [],
    info: 'η = 0.6, RBB = 7 kΩ. Fires when the emitter reaches η·VBB + 0.6 V; the classic relaxation oscillator has T ≈ R·C·ln(1/(1−η)).',
    build(c, n) {
      const x = c.newNode(), m = UJT;
      const rb2 = c.add(new E.Resistor(n[2], x, (1 - m.eta) * m.RBB)), rb1 = c.add(new E.Resistor(x, n[1], m.eta * m.RBB));
      const d = c.add(new E.Diode(n[0], x, DIODES['Si signal (1N4148-type)']));
      return [c.add(new E.UJTCtl(d, rb1, { ...m, RB1: m.eta * m.RBB })), d, rb1, rb2];
    },
    draw: () => to92('UJT', ['E', 'B1', 'B2']),
  },

  // ======================= Thyristors =======================
  scr: {
    name: 'SCR (thyristor)', cat: 'Thyristors & triggers', pins: row('K', 'A', 'G'),
    props: [],
    info: 'Fires when gate current > 200 µA with the anode positive; stays on until the anode current falls below 5 mA (holding current). Pin order K, A, G.',
    build(c, n) {
      const g = c.add(new E.Diode(n[2], n[0], DIODES['Si signal (1N4148-type)']));
      return [c.add(new E.Thyristor(n[1], n[0], [[g, 1]], THYRISTORS.SCR)), g];
    },
    monitor: (els) => ({ on: els[0].on }),
    draw: (part) => to220('SCR', ['K', 'A', 'G']) + (part.sim?.on ? `<circle cx="${2 * P + 4}" cy="-34" r="3" class="ind-on"/>` : ''),
  },
  triac: {
    name: 'TRIAC', cat: 'Thyristors & triggers', pins: row('MT1', 'MT2', 'G'),
    props: [],
    info: 'Bidirectional thyristor for AC: fires on gate current of either polarity (> 5 mA), turns off at each current zero.',
    build(c, n) {
      const g1 = c.add(new E.Diode(n[2], n[0], DIODES['Si signal (1N4148-type)'])), g2 = c.add(new E.Diode(n[0], n[2], DIODES['Si signal (1N4148-type)']));
      return [c.add(new E.Thyristor(n[1], n[0], [[g1, 1], [g2, -1]], THYRISTORS.TRIAC)), g1, g2];
    },
    monitor: (els) => ({ on: els[0].on }),
    draw: (part) => to220('TRIAC', ['MT1', 'MT2', 'G']) + (part.sim?.on ? `<circle cx="${2 * P + 4}" cy="-34" r="3" class="ind-on"/>` : ''),
  },
  diac: {
    name: 'DIAC', cat: 'Thyristors & triggers', pins: [pin(0, 0), pin(4, 0)],
    props: [],
    info: 'Breaks over at ±32 V and snaps back to about 27 V. Used to trigger TRIACs in phase-control circuits.',
    build: (c, n) => [c.add(new E.Diac(n[0], n[1], DIAC))],
    draw: () => axial(4, 30, `<rect x="-15" y="-6" width="30" height="12" rx="3" class="glass"/>`) + txt(2 * P, -10, 'DIAC'),
  },

  // ======================= Analog ICs =======================
  opamp: {
    name: 'Op-amp (single, 8-pin)', cat: 'Op-amps & timers', pins: DIP_PINS(8),
    props: [{ key: 'model', label: 'Type', kind: 'select', options: Object.keys(OPAMPS), def: '741-type' }],
    info: 'Straddle the centre channel. Pins: 2 = IN−, 3 = IN+, 4 = V−, 6 = OUT, 7 = V+. Output swings to about 1.5 V from each supply.',
    build: (c, n, p) => [c.add(new E.OpAmp(n[2], n[1], n[5], n[6], n[3], OPAMPS[p.model]))],
    draw: () => dip(8, 'OP-AMP'),
  },
  opamp2: {
    name: 'Dual op-amp (8-pin)', cat: 'Op-amps & timers', pins: DIP_PINS(8),
    props: [{ key: 'model', label: 'Type', kind: 'select', options: Object.keys(OPAMPS), def: 'General purpose (358-type)' }],
    info: 'Two op-amps. A: OUT 1, IN− 2, IN+ 3. B: IN+ 5, IN− 6, OUT 7. V− = 4, V+ = 8.',
    build: (c, n, p) => [c.add(new E.OpAmp(n[2], n[1], n[0], n[7], n[3], OPAMPS[p.model])), c.add(new E.OpAmp(n[4], n[5], n[6], n[7], n[3], OPAMPS[p.model]))],
    draw: () => dip(8, 'DUAL OP'),
  },
  comparator: {
    name: 'Comparator (311-type)', cat: 'Op-amps & timers', pins: DIP_PINS(8),
    props: [],
    info: 'Open-collector output. Pins: 1 = GND (output emitter), 2 = IN+, 3 = IN−, 4 = V−, 7 = OUT, 8 = V+. OUT needs a pull-up resistor; it goes LOW when IN+ < IN−.',
    build: (c, n) => [c.add(new E.Comparator(n[1], n[2], n[6], n[0], n[7], n[3]))],
    draw: () => dip(8, 'COMP'),
  },
  timer555: {
    name: '555 timer', cat: 'Op-amps & timers', pins: DIP_PINS(8),
    props: [],
    info: 'Pins: 1 GND, 2 TRIG, 3 OUT, 4 RESET (tie high), 5 CV, 6 THR, 7 DISCH, 8 VCC. Astable: f ≈ 1.44 / ((R1 + 2 R2) C).',
    build: (c, n) => [c.add(new E.Timer555({ gnd: n[0], trig: n[1], out: n[2], reset: n[3], cv: n[4], thr: n[5], dis: n[6], vcc: n[7] }))],
    draw: () => dip(8, '555'),
  },
  reg78: {
    name: 'Positive regulator (78xx)', cat: 'Voltage regulators', pins: row('IN', 'GND', 'OUT'),
    props: [{ key: 'V', label: 'Output voltage', kind: 'select', options: ['5', '6', '8', '9', '12', '15', '18', '24'], def: '5' }],
    info: 'Fixed positive regulator. Needs IN at least 2 V above OUT. Pin order IN, GND, OUT. Quiescent current ≈ 5 mA.',
    build: (c, n, p) => [c.add(new E.Regulator(n[0], n[1], n[2], { ...REGULATORS.pos, Vnom: parseFloat(p.V) }))],
    draw: (part, p) => to220(`78${p.V.padStart(2, '0')}`, ['IN', 'GND', 'OUT']),
  },
  reg79: {
    name: 'Negative regulator (79xx)', cat: 'Voltage regulators', pins: row('GND', 'IN', 'OUT'),
    props: [{ key: 'V', label: 'Output voltage (negative)', kind: 'select', options: ['5', '12', '15'], def: '5' }],
    info: 'Fixed negative regulator: OUT = −V relative to GND. Pin order GND, IN, OUT (different from 78xx).',
    build: (c, n, p) => [c.add(new E.Regulator(n[1], n[0], n[2], { ...REGULATORS.neg, Vnom: parseFloat(p.V) }))],
    draw: (part, p) => to220(`79${p.V.padStart(2, '0')}`, ['GND', 'IN', 'OUT']),
  },
  reg317: {
    name: 'Adjustable regulator (317-type)', cat: 'Voltage regulators', pins: row('ADJ', 'OUT', 'IN'),
    props: [],
    info: 'Holds OUT 1.25 V above ADJ. With R1 (OUT→ADJ) and R2 (ADJ→GND): Vout = 1.25 (1 + R2/R1). Pin order ADJ, OUT, IN.',
    build: (c, n) => [c.add(new E.Regulator(n[2], n[0], n[1], REGULATORS.adj))],
    draw: () => to220('317', ['ADJ', 'OUT', 'IN']),
  },

  // ======================= Sensors & opto =======================
  ldr: {
    name: 'Light-dependent resistor (LDR)', cat: 'Sensors', pins: [pin(0, 0), pin(2, 0)], knob: 'light',
    props: [{ key: 'light', label: 'Illumination', kind: 'range', def: 0.5, fmt: luxFmt, inv: luxInv }],
    info: 'About 20 kΩ at 10 lx, 1 kΩ at 1000 lx, over 1 MΩ in the dark. Scroll over it to change the light level.',
    build(c, n, p) {
      const r = c.add(new E.Resistor(n[0], n[1], ldrR(p.light)));
      const els = [r]; els.live = (q) => (r.R = ldrR(q.light)); return els;
    },
    draw: (part, p) => leg(0, 0, 8, -12) + leg(2 * P, 0, 32, -12) + `<circle cx="${P}" cy="-22" r="14" class="ldr"/>` +
      `<path d="M ${P - 9} -26 q 3 -6 6 0 t 6 0 t 6 0" class="ldrtrack"/><path d="M ${P - 9} -18 q 3 -6 6 0 t 6 0 t 6 0" class="ldrtrack"/>` +
      txt(P, -40, luxFmt(p.light)),
  },
  ntc: {
    name: 'Thermistor (NTC)', cat: 'Sensors', pins: [pin(0, 0), pin(2, 0)], knob: 'T',
    props: [{ key: 'R25', label: 'Resistance at 25 °C', kind: 'value', unit: 'Ω', def: '10k' }, { key: 'B', label: 'B constant', kind: 'value', unit: 'K', def: '3950' },
      { key: 'T', label: 'Temperature', kind: 'range', min: -20, max: 120, step: 1, def: 25, fmt: deg }],
    info: 'R = R25 · exp(B (1/T − 1/298 K)). Scroll over it to heat or cool it.',
    build(c, n, p) { const r = c.add(new E.Resistor(n[0], n[1], ntcR(p))); const els = [r]; els.live = (q) => (r.R = ntcR(q)); return els; },
    draw: (part, p) => leg(0, 0, 14, -12) + leg(2 * P, 0, 26, -12) + `<circle cx="${P}" cy="-20" r="10" class="ntc"/>` + txt(P, -34, deg(p.T)),
  },
  photodiode: {
    name: 'Photodiode', cat: 'Optoelectronics', pins: [pin(0, 0, 'A'), pin(1, 0, 'K')], knob: 'light',
    props: [{ key: 'light', label: 'Illumination', kind: 'range', def: 0.5, fmt: luxFmt, inv: luxInv }],
    info: 'Reverse-bias it (K to +): reverse current ≈ 10 nA per lux, up to 100 µA. Unbiased into a load it works as a tiny solar cell.',
    build(c, n, p) {
      const s = { I: 1e-8 * luxOf(p.light) };
      const els = [c.add(new E.Diode(n[0], n[1], DIODES['Si signal (1N4148-type)'])), c.add(new E.CurrentFn(n[1], n[0], () => s.I))];
      els.live = (q) => (s.I = 1e-8 * luxOf(q.light)); return els;
    },
    draw: (part, p) => leg(0, 0, 6, -12) + leg(P, 0, 14, -12) + `<g transform="translate(${P / 2},-22)"><path d="M -9 10 L -9 -2 A 9 9 0 0 1 9 -2 L 9 10 Z" class="pd"/></g>` + txt(P / 2, -38, luxFmt(p.light)) + txt(0, 12, 'A', 'pin') + txt(P, 12, 'K', 'pin'),
  },
  phototransistor: {
    name: 'Phototransistor', cat: 'Optoelectronics', pins: [pin(0, 0, 'C'), pin(1, 0, 'E')], knob: 'light',
    props: [{ key: 'light', label: 'Illumination', kind: 'range', def: 0.5, fmt: luxFmt, inv: luxInv }],
    info: 'NPN with a light-driven base: collector current ≈ 2 µA per lux (≈ 2 mA at 1000 lx). Collector to +, emitter to the load.',
    build(c, n, p) {
      const b = c.newNode(), s = { I: 1e-8 * luxOf(p.light) };
      const els = [c.add(new E.BJT(n[0], b, n[1], BJTS['NPN general purpose (BC547-type)'])), c.add(new E.CurrentFn(n[0], b, () => s.I))];
      els.live = (q) => (s.I = 1e-8 * luxOf(q.light)); return els;
    },
    draw: (part, p) => leg(0, 0, 6, -12) + leg(P, 0, 14, -12) + `<g transform="translate(${P / 2},-22)"><path d="M -9 10 L -9 -2 A 9 9 0 0 1 9 -2 L 9 10 Z" class="pd"/></g>` + txt(P / 2, -38, luxFmt(p.light)) + txt(0, 12, 'C', 'pin') + txt(P, 12, 'E', 'pin'),
  },
  opto: {
    name: 'Optocoupler (transistor output)', cat: 'Optoelectronics', pins: DIP_PINS(6),
    props: [{ key: 'ctr', label: 'Current transfer ratio', kind: 'value', unit: '', def: '1' }],
    info: 'Pins: 1 LED anode, 2 LED cathode, 4 emitter, 5 collector, 6 base. Isolates two circuits: Ic ≈ CTR × I(LED).',
    build(c, n, p) {
      const led = c.add(new E.Diode(n[0], n[1], { Is: 1.4e-14, n: 1.7 })), m = BJTS['NPN general purpose (BC547-type)'];
      const q = c.add(new E.BJT(n[4], n[5], n[3], m));
      const k = p.ctr / m.Bf;
      return [led, q, c.add(new E.CurrentFn(n[4], n[5], () => k * Math.max(0, led.i)))];
    },
    draw: () => dip(6, 'OPTO'),
  },
  solar: {
    name: 'Solar cell / panel', cat: 'Optoelectronics', pins: at([0, 3], ['+', '−']), knob: 'light',
    props: [{ key: 'Isc', label: 'Short-circuit current (full sun)', kind: 'value', unit: 'A', def: '0.5' }, { key: 'N', label: 'Cells in series', kind: 'value', unit: '', def: '1' },
      { key: 'light', label: 'Irradiance', kind: 'range', def: 1, fmt: (v) => `${(v * 1000).toFixed(0)} W/m²`, inv: (w) => w / 1000 }],
    info: 'Photocurrent ∝ irradiance in parallel with a diode: Voc ≈ 0.6 V per cell. Plot its I-V curve with a rheostat load.',
    build(c, n, p) {
      const N = Math.max(1, Math.round(p.N)), s = { I: p.Isc * p.light };
      const els = [c.add(new E.Diode(n[0], n[1], { Is: 1e-10, n: 1.3 * N })), c.add(new E.CurrentFn(n[1], n[0], () => s.I))];
      els.live = (q) => (s.I = q.Isc * q.light); return els;
    },
    draw: (part, p) => module([0, 3], 34, '', [0, 1, 2].map((k) => `<rect x="${-4 + k * 22}" y="-38" width="20" height="26" class="cell" opacity="${0.5 + 0.5 * p.light}"/>`).join(''), ['+', '−']),
  },
  thermocouple: {
    name: 'Thermocouple (type K)', cat: 'Sensors', pins: at([0, 1], ['+', '−']), knob: 'T',
    props: [{ key: 'T', label: 'Hot-junction temperature', kind: 'range', min: -50, max: 1000, step: 5, def: 100, fmt: deg }],
    info: 'About 41 µV/°C relative to a 25 °C cold junction (10 Ω leads). Amplify it with an op-amp.',
    build(c, n, p) { const s = { T: p.T }; const els = [c.add(new E.NortonSource(n[0], n[1], 10, () => 41e-6 * (s.T - 25)))]; els.live = (q) => (s.T = q.T); return els; },
    draw: (part, p) => leg(0, 0, 0, -10) + leg(P, 0, P, -10) + `<path d="M 0 -10 L ${P / 2} -34 L ${P} -10" class="tc"/>` + txt(P / 2, -40, deg(p.T)),
  },
  strain: {
    name: 'Strain gauge', cat: 'Sensors', pins: [pin(0, 0), pin(3, 0)], knob: 'eps',
    props: [{ key: 'R0', label: 'Unstrained resistance', kind: 'value', unit: 'Ω', def: '120' }, { key: 'GF', label: 'Gauge factor', kind: 'value', unit: '', def: '2' },
      { key: 'eps', label: 'Strain', kind: 'range', min: -2000, max: 2000, step: 50, def: 0, fmt: (v) => `${Number(v).toFixed(0)} µε` }],
    info: 'R = R0 (1 + GF·ε). Put it in a Wheatstone bridge and amplify the imbalance.',
    build(c, n, p) { const R = (q) => q.R0 * (1 + q.GF * q.eps * 1e-6); const r = c.add(new E.Resistor(n[0], n[1], R(p))); const els = [r]; els.live = (q) => (r.R = R(q)); return els; },
    draw: (part, p) => axial(3, 40, `<rect x="-20" y="-9" width="40" height="18" rx="2" class="gauge"/><path d="M -14 -5 V 5 H -8 V -5 H -2 V 5 H 4 V -5 H 10 V 5" class="gaugetrack"/>`) + txt(1.5 * P, -14, `${Number(p.eps).toFixed(0)} µε`),
  },

  // ======================= Output devices =======================
  lamp: {
    name: 'Incandescent lamp', cat: 'Output devices', pins: [pin(0, 0), pin(3, 0)],
    props: [{ key: 'V', label: 'Rated voltage', kind: 'value', unit: 'V', def: '12' }, { key: 'W', label: 'Rated power', kind: 'value', unit: 'W', def: '5' }],
    info: 'Tungsten filament: cold resistance is 1/10 of hot, so switch-on current is ~10× rated. Brightness follows filament temperature.',
    build: (c, n, p) => [c.add(new E.Lamp(n[0], n[1], p.V, p.W))],
    monitor: (els) => ({ x: els[0].x }),
    draw(part, p) {
      const x = part.sim ? part.sim.x : 0;
      return leg(0, 0, 22, -14) + leg(3 * P, 0, 38, -14) + `<g transform="translate(${1.5 * P},-30)">${glow('#ffcf6b', x, 14)}<circle r="15" class="bulb" style="fill-opacity:${0.25 + 0.6 * Math.min(1, x)}"/>
        <path d="M -6 12 L -4 0 Q 0 -6 4 0 L 6 12" class="filament${x > 0.1 ? ' hot' : ''}"/></g>` + txt(1.5 * P, -50, `${fmt(p.V, 'V')} ${fmt(p.W, 'W')}`);
    },
  },
  buzzer: {
    name: 'Buzzer (active)', cat: 'Output devices', pins: at([0, 1], ['+', '−']),
    props: [],
    info: 'Polarised, 3–12 V. Draws about 15–40 mA and sounds above 5 mA (shown as rings).',
    build(c, n) { const x = c.newNode(); return [c.add(new E.Resistor(x, n[1], 250)), c.add(new E.Diode(n[0], x, DIODES['Si signal (1N4148-type)']))]; },
    monitor(els) { const r = els[0]; return { on: (r.n ? r.sumI / r.n : 0) > 5e-3, reset: (r.sumI = 0, r.n = 0) }; },
    draw: (part) => leg(0, 0, 0, -8) + leg(P, 0, P, -8) + `<circle cx="${P / 2}" cy="-24" r="16" class="mod"/><circle cx="${P / 2}" cy="-24" r="3" class="knob"/>` +
      (part.sim?.on ? `<path d="M ${P / 2 + 20} -34 q 6 10 0 20 M ${P / 2 + 26} -38 q 9 14 0 28" class="sound"/>` : '') + txt(0, -44, '+', 'pin'),
  },
  sevenseg: {
    name: '7-segment display', cat: 'Output devices', pins: DIP_PINS(10),
    props: [{ key: 'type', label: 'Type', kind: 'select', options: ['Common cathode', 'Common anode'], def: 'Common cathode' },
      { key: 'color', label: 'Colour', kind: 'select', options: Object.keys(LEDS), def: 'red' }],
    info: 'Straddle the centre channel. Pins 1 e, 2 d, 3 COM, 4 c, 5 dp, 6 b, 7 a, 8 COM, 9 f, 10 g. Each segment is an LED: use ~330 Ω series resistors.',
    build(c, n, p) {
      const segPin = { a: 7, b: 6, c: 4, d: 2, e: 1, f: 9, g: 10, dp: 5 }, cc = p.type === 'Common cathode', m = LEDS[p.color];
      const els = Object.entries(segPin).map(([s, k]) => Object.assign(c.add(cc ? new E.Diode(n[k - 1], n[2], m) : new E.Diode(n[2], n[k - 1], m)), { seg: s }));
      els.push(c.add(new E.Resistor(n[2], n[7], 1e-3)));
      return els;
    },
    monitor(els) { const o = {}; for (const d of els) if (d.seg) { o[d.seg] = d.n ? d.sumI / d.n : 0; d.sumI = 0; d.n = 0; } return o; },
    draw(part, p) {
      const col = LEDS[p.color].color, s = part.sim || {};
      const segs = Object.entries(SEG_PATHS).map(([k, d]) => `<path d="${d}" fill="${col}" opacity="${0.12 + 0.88 * Math.min(1, (s[k] || 0) / 0.005)}"/>`).join('');
      return dip(10, '', `<g transform="translate(${2 * P},${1.5 * P}) scale(0.95)">${segs}<circle cx="13" cy="17" r="2" fill="${col}" opacity="${0.12 + 0.88 * Math.min(1, (s.dp || 0) / 0.005)}"/></g>`);
    },
  },
  motor: {
    name: 'DC motor (PM)', cat: 'Output devices', pins: at([0, 3], ['+', '−']),
    props: [{ key: 'V', label: 'Rated voltage', kind: 'value', unit: 'V', def: '12' }, { key: 'rpm', label: 'No-load speed at rated voltage', kind: 'value', unit: 'rpm', def: '3000' },
      { key: 'Ra', label: 'Armature resistance', kind: 'value', unit: 'Ω', def: '2' }, { key: 'TL', label: 'Load torque', kind: 'value', unit: 'N·m', def: '0', signed: true }],
    info: 'Back-EMF k·ω, armature R and L, rotor inertia and load torque. Speed ∝ voltage; current ∝ torque. Swap the leads to reverse.',
    build(c, n, p) {
      const k = p.V / ((p.rpm * TAU) / 60), s = { TL: p.TL };
      const m = c.add(new E.DCMotor(n[0], n[1], { Ra: Math.max(p.Ra, 1e-3), La: 1e-3, k, J: 2e-5, B: 1e-7 }, () => s.TL));
      const els = [m]; els.live = (q) => (s.TL = q.TL); return els;
    },
    monitor: (els) => ({ rpm: (els[0].w * 60) / TAU, i: els[0].i }),
    draw(part) {
      const rpm = part.sim ? part.sim.rpm : 0;
      return module([0, 3], 40, '', `<circle cx="${1.5 * P}" cy="-28" r="16" class="motor"/><text x="${1.5 * P}" y="-24" class="modlabel">M</text>` +
        readout(1.5 * P, -66, 74, `${rpm.toFixed(0)} rpm`), ['+', '−']);
    },
  },

  // ======================= Meters =======================
  voltmeter: {
    name: 'DC voltmeter', cat: 'Meters', pins: at([0, 3], ['+', '−']),
    props: [],
    info: '10 MΩ input. Shows the average voltage from + to −. Connect it in parallel.',
    build: (c, n) => [c.add(new E.Resistor(n[0], n[1], 1e7)), c.add(new E.Averager({ v: diff(n[0], n[1]) }))],
    monitor: (els) => { const r = els[1].read(); return r && { text: fmt(r.v, 'V', 4) }; },
    draw: (part) => meterBox([0, 3], part.sim?.text ?? '---', ['+', '−'], 'V ⎓'),
  },
  ammeter: {
    name: 'DC ammeter', cat: 'Meters', pins: at([0, 3], ['+', '−']),
    props: [],
    info: '10 mΩ shunt. Shows the average current entering +. Connect it in series.',
    build(c, n) { const r = c.add(new E.Resistor(n[0], n[1], 0.01)); return [r, c.add(new E.Averager({ i: (cc) => r.current(cc) }))]; },
    monitor: (els) => { const r = els[1].read(); return r && { text: fmt(r.i, 'A', 4) }; },
    draw: (part) => meterBox([0, 3], part.sim?.text ?? '---', ['+', '−'], 'A ⎓'),
  },
  acvoltmeter: {
    name: 'AC voltmeter (true RMS)', cat: 'Meters', pins: at([0, 3], ['V', 'COM']),
    props: [],
    info: '10 MΩ input. Shows the true RMS of the voltage (AC + DC). Connect it in parallel.',
    build: (c, n) => [c.add(new E.Resistor(n[0], n[1], 1e7)), c.add(new E.Averager({ v: diff(n[0], n[1]) }))],
    monitor: (els) => { const r = els[1].read(); return r && { text: fmt(r.vrms, 'V', 4) }; },
    draw: (part) => meterBox([0, 3], part.sim?.text ?? '---', ['V', 'COM'], 'V ∿ rms'),
  },
  acammeter: {
    name: 'AC ammeter (true RMS)', cat: 'Meters', pins: at([0, 3], ['A', 'COM']),
    props: [],
    info: '10 mΩ shunt. Shows the true RMS current. Connect it in series.',
    build(c, n) { const r = c.add(new E.Resistor(n[0], n[1], 0.01)); return [r, c.add(new E.Averager({ i: (cc) => r.current(cc) }))]; },
    monitor: (els) => { const r = els[1].read(); return r && { text: fmt(r.irms, 'A', 4) }; },
    draw: (part) => meterBox([0, 3], part.sim?.text ?? '---', ['A', 'COM'], 'A ∿ rms'),
  },
  wattmeter: {
    name: 'Wattmeter', cat: 'Meters', pins: at([0, 2, 4, 6], ['M', 'L', 'V', 'COM']),
    props: [],
    info: 'Current coil M→L in series with the load (10 mΩ), pressure coil V–COM across it (1 MΩ). Shows real power, power factor, Vrms and Irms. Two of them measure three-phase power (two-wattmeter method).',
    build(c, n) {
      const sh = c.add(new E.Resistor(n[0], n[1], 0.01)), pc = c.add(new E.Resistor(n[2], n[3], 1e6));
      return [sh, pc, c.add(new E.Averager({ v: diff(n[2], n[3]), i: (cc) => sh.current(cc) }, ['v', 'i']))];
    },
    monitor(els) {
      const r = els[2].read(); if (!r) return;
      const S = r.vrms * r.irms, pf = S > 1e-12 ? r.prod / S : NaN;
      return { text: fmt(r.prod, 'W', 4), sub: `PF ${isFinite(pf) ? pf.toFixed(3) : '---'} · ${fmt(r.vrms, 'V', 3)} · ${fmt(r.irms, 'A', 3)}` };
    },
    draw: (part) => module([0, 2, 4, 6], 48, '', readout(3 * P, -50, 6 * P + 6, part.sim?.text ?? '---') + txt(3 * P, -24, part.sim?.sub ?? 'WATTMETER', 'modlabel small'), ['M', 'L', 'V', 'COM']),
  },
  galvanometer: {
    name: 'Galvanometer (centre-zero)', cat: 'Meters', pins: at([0, 3], ['+', '−']),
    props: [{ key: 'fs', label: 'Full-scale current', kind: 'value', unit: 'A', def: '50u' }],
    info: 'Moving-coil meter, 100 Ω coil. Needle swings left or right of zero: use it to balance a Wheatstone bridge.',
    build(c, n) { const r = c.add(new E.Resistor(n[0], n[1], 100)); return [r, c.add(new E.Averager({ i: (cc) => r.current(cc) }))]; },
    monitor: (els) => { const r = els[1].read(); return r && { i: r.i }; },
    draw(part, p) {
      const i = part.sim ? part.sim.i : 0, a = Math.max(-1, Math.min(1, i / p.fs)) * 50, cx = 1.5 * P;
      return module([0, 3], 46, '', `<path d="M ${cx - 24} -30 A 30 30 0 0 1 ${cx + 24} -30" class="scale"/><line x1="${cx}" y1="-50" x2="${cx}" y2="-46" class="scale"/>` +
        `<line x1="${cx}" y1="-14" x2="${cx}" y2="-46" class="needle" transform="rotate(${a} ${cx} -14)"/>` + txt(cx, -16, 'G', 'modlabel small') + txt(cx, -58, fmt(i, 'A', 3)), ['+', '−']);
    },
  },
  ground: {
    name: 'Ground (earth) link', cat: 'Meters', pins: [pin(0, 0)],
    props: [],
    info: 'Ties this hole to earth: the same node as the scope and generator ground clips.',
    build: (c, n) => [c.add(new E.Resistor(n[0], 0, 1e-3))],
    draw: () => leg(0, 0, 0, -10) + `<path d="M -10 -10 H 10 M -6 -14 H 6 M -2 -18 H 2" class="earth" transform="scale(1,-1) translate(0,28)"/>`,
  },
};

// ---------- digital ICs into the catalog ----------
const chipCat = (num) => (['74', '76', '90', '93', '164'].includes(num) ? 'Flip-flops & counters'
  : ['47', '48', '138', '151', '83'].includes(num) ? 'Decoders & arithmetic' : 'Logic gates');
for (const [num, chip] of Object.entries(CHIPS)) {
  const vcc = chip.vcc || chip.n, gnd = chip.gnd || chip.n / 2;
  PARTS['ttl' + num] = {
    name: `74x${num} ${chip.name}`, cat: chipCat(num), pins: DIP_PINS(chip.n), props: [],
    info: `${chip.info ? chip.info + ' ' : ''}Straddle the centre channel. VCC (+5 V) = pin ${vcc}, GND = pin ${gnd}. Unconnected inputs read HIGH (TTL).`,
    build(c, n) { return [c.add(new E.Digital((k) => n[k - 1], { ...chip, vcc, gnd }))]; },
    draw: () => dip(chip.n, `74x${num}`),
  };
}

// ---------- microcontrollers, single-board computers and modules (mcu.js) ----------
Object.assign(PARTS, mcuParts());

// ---------- build helpers ----------
function bjt(c, n, m) {
  const els = [c.add(new E.BJT(n[0], n[1], n[2], m))];
  if (m.Cje) els.push(c.add(new E.Capacitor(n[1], n[2], m.Cje)), c.add(new E.Capacitor(n[1], n[0], m.Cjc)));
  return els;
}
function jfetBuild(c, n, m) {
  const f = c.add(new E.FET(n[0], n[1], n[2], m));
  const gd = m.pch ? [n[0], n[1]] : [n[1], n[0]], gs = m.pch ? [n[2], n[1]] : [n[1], n[2]];
  const dm = DIODES['Si signal (1N4148-type)'];
  return [f, c.add(new E.Diode(gd[0], gd[1], dm)), c.add(new E.Diode(gs[0], gs[1], dm))];
}
function mosBuild(c, n, m, model) {
  // TO-220 power devices use the G-D-S pin order; small-signal TO-92 parts use D-G-S.
  const power = m.K >= 1;
  const [d, g, s] = power ? [n[1], n[0], n[2]] : [n[0], n[1], n[2]];
  const els = [c.add(new E.FET(d, g, s, m))];
  if (power) els.push(c.add(m.pch ? new E.Diode(d, s, DIODES['Si rectifier (1N400x-type)']) : new E.Diode(s, d, DIODES['Si rectifier (1N400x-type)'])));
  return els;
}
function ldrR(light) { return Math.min(2e6, 20e3 * Math.pow(luxOf(light) / 10, -0.7)); }
function ntcR(p) { return p.R25 * Math.exp(p.B * (1 / (Number(p.T) + 273.15) - 1 / 298.15)); }

// ---------- props ----------
export function defaultProps(type) {
  const out = {};
  for (const pr of PARTS[type].props) out[pr.key] = pr.def;
  return out;
}

// Parse 'value' props ("4.7k") into numbers; others pass through. Unknown select values fall back to the default.
export function resolveProps(type, props) {
  const out = {};
  for (const pr of PARTS[type].props) {
    let raw = props[pr.key] ?? pr.def;
    if (pr.kind === 'select' && !pr.options.includes(raw)) raw = pr.def;
    out[pr.key] = pr.kind === 'value' ? parseValue(raw) : pr.kind === 'range' ? Number(raw) : raw;
  }
  return out;
}

// Pin labels as drawn for this part's current props (power MOSFETs change order with package).
export function pinLabels(type, props) {
  const def = PARTS[type];
  const alt = def.pinsFor?.(resolveProps(type, props));
  return def.pins.map((p, i) => (alt ? alt[i] : p.label || String(i + 1)));
}

export const CATEGORIES = ['Sources', 'Resistors & capacitors', 'Inductors & transformers', 'Switches & protection',
  'Diodes', 'Bipolar transistors', 'FETs & IGBT', 'Thyristors & triggers', 'Op-amps & timers', 'Voltage regulators',
  'Logic gates', 'Flip-flops & counters', 'Decoders & arithmetic', 'Sensors', 'Optoelectronics', 'Output devices', 'Meters', ...MCU_CATEGORIES];
// Top-level palette panels: [title, categories shown as sub-headings inside].
export const GROUPS = [
  ['Sources & passives', ['Sources', 'Resistors & capacitors', 'Inductors & transformers']],
  ['Switches & protection', ['Switches & protection']],
  ['Semiconductors', ['Diodes', 'Bipolar transistors', 'FETs & IGBT', 'Thyristors & triggers']],
  ['Integrated circuits', ['Op-amps & timers', 'Voltage regulators', 'Logic gates', 'Flip-flops & counters', 'Decoders & arithmetic']],
  ['Sensors & outputs', ['Sensors', 'Optoelectronics', 'Output devices']],
  ['Meters', ['Meters']],
  ['Microcontrollers', ['Microcontroller boards', 'Microcontroller chips', 'Single-board computers']],
  ['Modules', ['Sensor modules', 'Comms & storage modules', 'Displays, input & power modules']],
];

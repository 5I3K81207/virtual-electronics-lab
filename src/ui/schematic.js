// Circuit diagram generated from the breadboard.
//  1. Nets come from the strips, wires and earthed jacks (the same rules as the simulator's netlist).
//  2. Every part and every connected instrument becomes a standard symbol.
//  3. Layout: columns from the sources outwards (breadth-first over shared nets), components aligned to the pins they
//     connect to in earlier columns, two-terminal parts to ground drawn vertically.
//  4. Wiring: each net runs as a vertical trunk in a routing channel between columns with horizontal branches to its pins.
//     Ground pins get ground symbols; busy supply rails and nets that cannot be routed cleanly get net labels.
import { PARTS, resolveProps } from '../board/parts.js';
import { stripKey, EARTHED } from '../board/geometry.js';
import { partPins } from '../sim/netlist.js';
import { formatValue } from '../sim/units.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const f1 = (v) => +v.toFixed(1);
const textW = (s, px = 6.2) => String(s).length * px;

// ---------- drawing helpers (symbol-local coordinates) ----------
function tri(x1, y1, x2, y2, hl = 5) { // filled arrowhead at (x2, y2) pointing away from (x1, y1)
  const a = Math.atan2(y2 - y1, x2 - x1), p = (t) => `${f1(x2 - hl * Math.cos(a + t))} ${f1(y2 - hl * Math.sin(a + t))}`;
  return `<path class="f" d="M${f1(x2)} ${f1(y2)}L${p(0.45)}L${p(-0.45)}Z"/>`;
}
function arrow(x1, y1, x2, y2) { return `<path d="M${x1} ${y1}L${x2} ${y2}"/>` + tri(x1, y1, x2, y2, 4); }
const lightIn = (x, y) => arrow(x - 12, y - 12, x - 3, y - 3) + arrow(x - 4, y - 14, x + 5, y - 5);
const lightOut = (x, y) => arrow(x, y, x + 9, y - 9) + arrow(x + 7, y + 2, x + 16, y - 7);

// A symbol: body SVG, pins [x, y, side, partPinIndex], box [x0, y0, x1, y1]. `two` marks two-terminal parts
// (pins at (0,0) and (60,0)), which may be turned vertical. `marks` are upright texts, `glyph` an upright centre glyph.
const sym = (body, pins, box, extra = {}) => ({ body, pins, box, ...extra });
const two = (body, extra = {}) => sym(body, [[0, 0, 'l', 0], [60, 0, 'r', 1]], extra.box || [0, -14, 60, 14], { two: true, ...extra });
const RES = 'M0 0H16l2-6l4 12l4-12l4 12l4-12l4 12l2-6H60';

const SYM = {
  res: () => two(`<path d="${RES}"/>`),
  pot: () => sym(`<path d="${RES}"/><path d="M30 -24V-12"/>${tri(30, -24, 30, -8)}`, [[0, 0, 'l', 0], [30, -24, 't', 1], [60, 0, 'r', 2]], [0, -24, 60, 14]),
  ldr: () => two(`<path d="${RES}"/>${lightIn(28, -10)}`, { box: [0, -26, 60, 14] }),
  ntc: () => two(`<path d="${RES}"/><path d="M18 12L42 -12H47"/>`),
  cap: () => two('<path d="M0 0H27M33 0H60M27 -11V11M33 -11V11"/>', { marks: [] }),
  ecap: () => two('<path d="M0 0H27M34 0H60M27 -11V11"/><path d="M36 -11Q31 0 36 11"/>', { marks: [[21, -8, '+']] }),
  ind: () => two('<path d="M0 0H15a3.75 3.75 0 0 1 7.5 0a3.75 3.75 0 0 1 7.5 0a3.75 3.75 0 0 1 7.5 0a3.75 3.75 0 0 1 7.5 0H60"/>'),
  diode: () => two(`<path d="M0 0H22M38 0H60M38 -8V8"/><path class="f" d="M22 -8V8L38 0Z"/>`),
  zener: () => two(`<path d="M0 0H22M38 0H60M34 -11L38 -8V8L42 11"/><path class="f" d="M22 -8V8L38 0Z"/>`),
  led: () => two(`<path d="M0 0H22M38 0H60M38 -8V8"/><path class="f" d="M22 -8V8L38 0Z"/>${lightOut(31, -9)}`, { box: [0, -22, 60, 14] }),
  photodiode: () => two(`<path d="M0 0H22M38 0H60M38 -8V8"/><path class="f" d="M22 -8V8L38 0Z"/>${lightIn(30, -9)}`, { box: [0, -24, 60, 14] }),
  diac: () => two('<path d="M0 0H26M34 0H60M26 -10V10M34 -10V10"/><path class="f" d="M26 -10V0L34 -5Z"/><path class="f" d="M34 0V10L26 5Z"/>'),
  sw: (closed) => two(`<path d="M0 0H17M43 0H60"/><circle cx="19" cy="0" r="2"/><circle cx="41" cy="0" r="2"/><path d="${closed ? 'M21 0H39' : 'M21 -1L38 -12'}"/>`),
  button: () => two('<path d="M0 0H17M43 0H60M14 -6H46M30 -6V-16M24 -16H36"/><circle cx="19" cy="0" r="2"/><circle cx="41" cy="0" r="2"/>', { box: [0, -18, 60, 8] }),
  fuse: (blown) => two(`<path d="${blown ? 'M0 0H16M44 0H60M16 0H26M34 0H44' : 'M0 0H60'}"/><rect x="16" y="-5" width="28" height="10" rx="1.5"/>`),
  breaker: (open) => two(`<path d="M0 0H17M43 0H60"/><circle cx="19" cy="0" r="2"/><circle cx="41" cy="0" r="2"/><path d="${open ? 'M21 -2L37 -13' : 'M21 -2Q30 -12 39 -2'}"/><path d="M27 -14H33"/>`),
  lamp: () => two('<path d="M0 0H19M41 0H60M22.2 -7.8L37.8 7.8M37.8 -7.8L22.2 7.8"/><circle cx="30" cy="0" r="11"/>'),
  meter: (letter) => two('<path d="M0 0H18M42 0H60"/><circle cx="30" cy="0" r="12"/>', { glyph: ['text', letter] }),
  motor: () => two('<path d="M0 0H18M42 0H60"/><circle cx="30" cy="0" r="12"/>', { glyph: ['text', 'M'] }),
  buzzer: () => two('<path d="M0 0H20M40 0H60"/><rect x="20" y="-8" width="20" height="16" rx="2"/>', { glyph: ['text', 'BZ', 8] }),
  cell: () => two('<path d="M0 0H26M34 0H60M26 -12V12M34 -6V6"/>', { marks: [[19, -9, '+']] }),
  battery: () => two('<path d="M0 0H21M39 0H60M21 -12V12M27 -6V6M33 -12V12M39 -6V6"/>', { marks: [[14, -9, '+']] }),
  solar: () => two(`<path d="M0 0H26M34 0H60M26 -12V12M34 -6V6"/>${lightIn(28, -14)}`, { box: [0, -30, 60, 14], marks: [[19, -9, '+']] }),
  ac: () => two('<path d="M0 0H18M42 0H60"/><circle cx="30" cy="0" r="12"/>', { glyph: ['sine'] }),
  clock: () => two('<path d="M0 0H18M42 0H60"/><circle cx="30" cy="0" r="12"/>', { glyph: ['square'] }),
  isrc: () => two('<path d="M0 0H18M42 0H60"/><circle cx="30" cy="0" r="12"/>', { glyph: ['isrc'] }),
  spdt: (toA) => sym(`<path d="M0 0H17M43 -12H60M43 12H60"/><circle cx="19" cy="0" r="2"/><circle cx="41" cy="-12" r="2"/><circle cx="41" cy="12" r="2"/><path d="${toA ? 'M21 -1L39 -11' : 'M21 1L39 11'}"/>`,
    [[60, -12, 'r', 0], [0, 0, 'l', 1], [60, 12, 'r', 2]], [0, -20, 60, 20]),
  bjt: (pnp, photo) => sym(`<circle cx="30" cy="0" r="17"/><path d="${photo ? '' : 'M0 0H23'}M23 -10V10M23 -5L36 -12V-30M23 5L36 12V30"/>${pnp ? tri(36, 12, 27, 6.75) : tri(23, 5, 33.6, 10.6)}${photo ? lightIn(16, -10) : ''}`,
    photo ? [[36, -30, 't', 0], [36, 30, 'b', 1]] : [[36, -30, 't', 0], [0, 0, 'l', 1], [36, 30, 'b', 2]], [photo ? 6 : 0, -30, 48, 30], { fy: pnp }),
  mos: (p) => sym(`<path d="M0 0H18M18 -10V10M23 -12V-6M23 -3V3M23 6V12M23 -9H36V-30M23 9H36V30M23 0H36V9"/>${p ? tri(25, 0, 34, 0) : tri(34, 0, 25, 0)}`,
    [[36, -30, 't', 0], [0, 0, 'l', 1], [36, 30, 'b', 2]], [0, -30, 42, 30], { fy: p }),
  jfet: (p) => sym(`<path d="M0 8H23M23 -12V12M23 -8H36V-30M23 8H36V30"/>${p ? tri(23, 8, 12, 8) : tri(8, 8, 21, 8)}`,
    [[36, -30, 't', 0], [0, 8, 'l', 1], [36, 30, 'b', 2]], [0, -30, 42, 30]),
  igbt: () => sym(`<path d="M0 0H18M18 -10V10M23 -12V12M23 -7L36 -13V-30M23 7L36 13V30"/>${tri(23, 7, 32.4, 11.3)}`,
    [[0, 0, 'l', 0], [36, -30, 't', 1], [36, 30, 'b', 2]], [0, -30, 42, 30]),
  ujt: () => sym(`<path d="M22 -14V14M22 -10H36V-30M22 10H36V30M0 8L20 1"/>${tri(0, 8, 20, 1)}`,
    [[0, 8, 'l', 0], [36, 30, 'b', 1], [36, -30, 't', 2]], [0, -30, 42, 30]),
  scr: () => sym('<path d="M30 -30V-8M30 8V30M22 8H38M33 6L42 14H60"/><path class="f" d="M22 -8H38L30 8Z"/>',
    [[30, 30, 'b', 0], [30, -30, 't', 1], [60, 14, 'r', 2]], [18, -30, 60, 30]),
  triac: () => sym('<path d="M30 -30V-8M30 8V30M18 -8H42M18 8H42M37 8L45 16H60"/><path class="f" d="M19 -8H29L24 8Z"/><path class="f" d="M31 8H41L36 -8Z"/>',
    [[30, 30, 'b', 0], [30, -30, 't', 1], [60, 16, 'r', 2]], [16, -30, 60, 30]),
  opamp: (m, cmp) => {
    const pins = [[0, -12, 'l', m.inv], [0, 12, 'l', m.ninv], [60, 0, 'r', m.out], [30, -30, 't', m.vp], [30, 30, 'b', m.vn]];
    if (cmp) pins.push([42, 30, 'b', m.gnd]);
    return sym(`<path d="M10 -25V25L50 0Z"/><path d="M0 -12H10M0 12H10M50 0H60M30 -12.5V-30M30 12.5V30${cmp ? 'M42 5V30' : ''}"/>`, pins, [0, -30, 60, 30], { marks: [[15, -8.5, '−'], [15, 15.5, '+']], lab: [44, -22] });
  },
  xfmr: (ct) => {
    const coil = (x, sweep) => `M${x} -20` + 'a5 5 0 0 SW 0 10'.replace('SW', sweep).repeat(4);
    const pins = [[0, -25, 'l', 0], [0, 25, 'l', 1], [60, -25, 'r', 2], ...(ct ? [[60, 0, 'r', 3], [60, 25, 'r', 4]] : [[60, 25, 'r', 3]])];
    return sym(`<path d="M0 -25H20V-20${coil(20, 1).slice(7)}V25H0M60 -25H40V-20M40 20V25H60${ct ? 'M40 0H60' : ''}"/><path d="${coil(40, 0)}"/><path d="M28 -22V22M32 -22V22"/>`, pins, [0, -27, 60, 27]);
  },
  variac: () => sym(`<path d="M0 -25H20V-20${'a5 5 0 0 1 0 10'.repeat(4)}V25H0M60 0H40"/>${tri(40, 0, 27, 0)}`, [[0, -25, 'l', 0], [0, 25, 'l', 1], [60, 0, 'r', 2]], [0, -27, 60, 27]),
  probe: (name, cls) => sym(`<path class="${cls}" d="M0 0H8M8 0L14 -8H48V8H14Z"/>`, [[0, 0, 'l', 0]], [0, -9, 48, 9], { tag: [31, name, cls] }),
};

// Generic block: pins on four sides with names inside.
function box(title, sides, names) {
  const { left = [], right = [], top = [], bottom = [] } = sides;
  const nm = (i) => names[i] ?? String(i + 1);
  const side = (list) => Math.max(0, ...list.map((i) => textW(nm(i), 5.6)));
  const rows = Math.max(left.length, right.length, 1);
  const w = Math.max(64, side(left) + side(right) + 26, 26 * (Math.max(top.length, bottom.length) + 1), textW(title, 6) - 10);
  const hgt = Math.max(36, 20 * rows + 12);
  let body = `<rect x="10" y="0" width="${w}" height="${hgt}" rx="3"/>`, txt = '';
  const pins = [];
  const t = (x, y, s, a) => (txt += `<text x="${f1(x)}" y="${f1(y)}" text-anchor="${a}" class="sch-pin">${esc(s)}</text>`);
  const yRow = (k, n) => hgt / 2 + (k - (n - 1) / 2) * 20;
  left.forEach((i, k) => { const y = yRow(k, left.length); body += `<path d="M0 ${y}H10"/>`; pins.push([0, y, 'l', i]); t(14, y + 3, nm(i), 'start'); });
  right.forEach((i, k) => { const y = yRow(k, right.length); body += `<path d="M${w + 10} ${y}H${w + 20}"/>`; pins.push([w + 20, y, 'r', i]); t(w + 6, y + 3, nm(i), 'end'); });
  top.forEach((i, k) => { const x = 10 + w * (0.55 + (0.35 * (k + 1)) / (top.length + 1)); body += `<path d="M${x} 0V-12"/>`; pins.push([x, -12, 't', i]); t(x, 11, nm(i), 'middle'); });
  bottom.forEach((i, k) => { const x = 10 + (w * (k + 1)) / (bottom.length + 1); body += `<path d="M${x} ${hgt}V${hgt + 12}"/>`; pins.push([x, hgt + 12, 'b', i]); t(x, hgt - 5, nm(i), 'middle'); });
  return sym(body, pins, [0, top.length ? -12 : 0, w + 20, hgt + (bottom.length ? 12 : 0)], { inner: txt, block: title });
}
const named = (list) => Object.fromEntries(list.map((s, i) => [i, s]));

// ---------- parts → symbols ----------
const PREFIX = {
  resistor: 'R', pot: 'RV', rbox: 'R', ldr: 'R', ntc: 'TH', strain: 'SG', capacitor: 'C', electrolytic: 'C', cbox: 'C', inductor: 'L', lbox: 'L',
  transformer: 'T', xfmr: 'T', variac: 'T', switch: 'S', spdt: 'S', dpdt: 'S', button: 'S', relay: 'K', fuse: 'F', breaker: 'CB',
  diode: 'D', zener: 'D', led: 'D', bridge: 'D', photodiode: 'D', battery: 'B', vsource: 'V', isource: 'I', acsource: 'V', clock: 'V',
  threephase: 'V', solar: 'PV', thermocouple: 'TC', lamp: 'LP', buzzer: 'BZ', sevenseg: 'DS', motor: 'M',
  voltmeter: 'VM', acvoltmeter: 'VM', ammeter: 'AM', acammeter: 'AM', wattmeter: 'WM', galvanometer: 'G',
  npn: 'Q', pnp: 'Q', phototransistor: 'Q', nmos: 'Q', pmos: 'Q', njfet: 'Q', pjfet: 'Q', igbt: 'Q', ujt: 'Q', scr: 'Q', triac: 'Q', diac: 'D',
};
function symbolFor(type, p) {
  switch (type) {
    case 'resistor': case 'rbox': case 'strain': return { s: SYM.res() };
    case 'pot': return { s: SYM.pot() };
    case 'ldr': return { s: SYM.ldr() };
    case 'ntc': return { s: SYM.ntc() };
    case 'capacitor': case 'cbox': return { s: SYM.cap() };
    case 'electrolytic': return { s: SYM.ecap() };
    case 'inductor': case 'lbox': return { s: SYM.ind() };
    case 'transformer': return { s: SYM.xfmr(true) };
    case 'xfmr': return { s: SYM.xfmr(false) };
    case 'variac': return { s: SYM.variac() };
    case 'switch': return { s: SYM.sw(!!p.closed) };
    case 'button': return { s: SYM.button() };
    case 'spdt': return { s: SYM.spdt(p.toA !== false) };
    case 'fuse': return { s: SYM.fuse(!!p.blown) };
    case 'breaker': return { s: SYM.breaker(!!p.tripped) };
    case 'diode': return { s: SYM.diode() };
    case 'zener': return { s: SYM.zener() };
    case 'led': return { s: SYM.led() };
    case 'photodiode': return { s: SYM.photodiode() };
    case 'diac': return { s: SYM.diac() };
    case 'npn': return { s: SYM.bjt(false) };
    case 'pnp': return { s: SYM.bjt(true) };
    case 'phototransistor': return { s: SYM.bjt(false, true) };
    case 'nmos': return { s: SYM.mos(false) };
    case 'pmos': return { s: SYM.mos(true) };
    case 'njfet': return { s: SYM.jfet(false) };
    case 'pjfet': return { s: SYM.jfet(true) };
    case 'igbt': return { s: SYM.igbt() };
    case 'ujt': return { s: SYM.ujt() };
    case 'scr': return { s: SYM.scr() };
    case 'triac': return { s: SYM.triac() };
    case 'opamp': return { s: SYM.opamp({ inv: 1, ninv: 2, out: 5, vp: 6, vn: 3 }) };
    case 'comparator': return { s: SYM.opamp({ inv: 2, ninv: 1, out: 6, vp: 7, vn: 3, gnd: 0 }, true) };
    case 'opamp2': return { s: box('Dual op-amp', { left: [2, 1, 4, 5], right: [0, 6], top: [7], bottom: [3] }, named(['OUT A', '−IN A', '+IN A', 'V−', '+IN B', '−IN B', 'OUT B', 'V+'])) };
    case 'timer555': return { s: box('555', { left: [3, 1, 5, 4], right: [2, 6], top: [7], bottom: [0] }, named(['GND', 'TRIG', 'OUT', 'RESET', 'CV', 'THR', 'DIS', 'VCC'])) };
    case 'reg78': return { s: box('78xx', { left: [0], right: [2], bottom: [1] }, named(['IN', 'GND', 'OUT'])) };
    case 'reg79': return { s: box('79xx', { left: [1], right: [2], bottom: [0] }, named(['GND', 'IN', 'OUT'])) };
    case 'reg317': return { s: box('317', { left: [2], right: [1], bottom: [0] }, named(['ADJ', 'OUT', 'IN'])) };
    case 'opto': return { s: box('Opto', { left: [0, 1], right: [4, 5, 3] }, named(['A', 'K', 'NC', 'E', 'C', 'B'])) };
    case 'relay': return { s: box('Relay', { left: [0, 1], right: [2, 3, 4] }, named(['COIL', 'COIL', 'COM', 'NC', 'NO'])) };
    case 'dpdt': return { s: box('DPDT', { left: [1, 4], right: [0, 2, 3, 5] }, named(['A1', 'C1', 'B1', 'A2', 'C2', 'B2'])) };
    case 'bridge': return { s: box('Bridge', { left: [1, 2], right: [0, 3] }, named(['+', '~', '~', '−'])) };
    case 'sevenseg': return { s: box('7-seg', { left: [6, 5, 3, 1, 0, 8, 9, 4], bottom: [2, 7] }, named(['e', 'd', 'COM', 'c', 'dp', 'b', 'a', 'COM', 'f', 'g'])) };
    case 'wattmeter': return { s: box('Wattmeter', { left: [0, 2], right: [1, 3] }, named(['M', 'L', 'V', 'COM'])) };
    case 'threephase': return { s: box('3-phase', { right: [0, 1, 2], bottom: [3] }, named(['R', 'Y', 'B', 'N'])), source: true };
    case 'battery': return { s: SYM.battery(), source: true };
    case 'vsource': case 'thermocouple': return { s: SYM.cell(), source: true };
    case 'solar': return { s: SYM.solar(), source: true };
    case 'acsource': return { s: SYM.ac(), source: true };
    case 'clock': return { s: SYM.clock(), source: true };
    case 'isource': return { s: SYM.isrc(), source: true };
    case 'lamp': return { s: SYM.lamp() };
    case 'buzzer': return { s: SYM.buzzer() };
    case 'motor': return { s: SYM.motor() };
    case 'voltmeter': case 'acvoltmeter': return { s: SYM.meter('V') };
    case 'ammeter': case 'acammeter': return { s: SYM.meter('A') };
    case 'galvanometer': return { s: SYM.meter('G') };
    default:
      if (PARTS[type]?.sch) { // microcontrollers and modules: power on top, GND below, header rows left and right
        const d = PARTS[type], sc = d.sch;
        return { s: box(sc.title, sc, named(d.pins.map((q) => q.label))) };
      }
      if (type.startsWith('ttl')) { // DIP box: VCC on top, GND at the bottom, the rest by pin number
        const def = PARTS[type], n = def.pins.length, m = (def.info || '').match(/VCC \(\+5 V\) = pin (\d+), GND = pin (\d+)/);
        const vcc = m ? +m[1] - 1 : n - 1, gnd = m ? +m[2] - 1 : n / 2 - 1;
        const left = [], right = [];
        for (let i = 0; i < n / 2; i++) if (i !== vcc && i !== gnd) left.push(i);
        for (let i = n - 1; i >= n / 2; i--) if (i !== vcc && i !== gnd) right.push(i);
        return { s: box(type.replace('ttl', '74x'), { left, right, top: [vcc], bottom: [gnd] }, { [vcc]: 'VCC', [gnd]: 'GND' }) };
      }
      return null;
  }
}
const valueOf = (type, raw, props) => {
  const def = PARTS[type];
  const v = def.props.find((q) => q.kind === 'value' && !q.hidden);
  if (v && isFinite(props[v.key])) return formatValue(props[v.key], v.unit || '', 3).trim();
  const s = def.props.find((q) => q.kind === 'select' && !q.hidden);
  const sv = s && String(raw[s.key] ?? s.def);
  return sv && sv.length <= 16 ? sv : '';
};

// ---------- nets ----------
function netsOf(state, inst) {
  const parent = {};
  const touch = (k) => { if (parent[k] === undefined) parent[k] = k; };
  const find = (k) => { touch(k); while (parent[k] !== k) k = parent[k]; return k; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
  for (const e of EARTHED) union(e, 'GND');
  if (inst.psu.mode === 'series') union('P1-', 'P2+');
  const used = new Set();
  for (const w of state.wires) { const a = stripKey(w.a), b = stripKey(w.b); if (!a || !b) continue; union(a, b); used.add(a); used.add(b); }
  for (const p of state.parts) if (p.type === 'ground') { const h = partPins(p)[0], k = h && stripKey(h); if (k) union(k, 'GND'); }
  return { find, used };
}

// ---------- geometry of an oriented symbol ----------
const SIDE = { 90: { l: 't', t: 'r', r: 'b', b: 'l' }, '-90': { l: 'b', b: 'r', r: 't', t: 'l' }, 0: { l: 'l', r: 'r', t: 't', b: 'b' } };
function orient(c) {
  const s = c.sym, { rot = 0, fx = false, fy = false } = c.tf, sx = s.box[0] + s.box[2];
  const T = ([x, y]) => { if (fx) x = sx - x; if (fy) y = -y; return rot === 90 ? [-y, x] : rot === -90 ? [y, -x] : [x, y]; };
  const side = (sd) => { if (fx) sd = { l: 'r', r: 'l' }[sd] || sd; if (fy) sd = { t: 'b', b: 't' }[sd] || sd; return SIDE[rot][sd]; };
  const corners = [[s.box[0], s.box[1]], [s.box[2], s.box[3]]].map(T);
  c.box = [Math.min(corners[0][0], corners[1][0]), Math.min(corners[0][1], corners[1][1]), Math.max(corners[0][0], corners[1][0]), Math.max(corners[0][1], corners[1][1])];
  c.pins = s.pins.map(([x, y, sd, pi]) => { const [X, Y] = T([x, y]); return { lx: X, ly: Y, side: side(sd), net: c.nets[pi] }; }).filter((p) => p.net !== undefined);
  c.T = T;
  c.xf = `rotate(${rot}) translate(${fx ? sx : 0} 0) scale(${fx ? -1 : 1} ${fy ? -1 : 1})`;
  // label: beside vertical two-terminal parts, above everything else
  const lines = [c.ref, c.value].filter(Boolean), tw = Math.max(0, ...lines.map((t) => textW(t)));
  const [x0, y0, x1, y1] = c.box;
  c.vertLabel = s.two && rot !== 0;
  c.lines = lines;
  c.lbox = s.lab ? [x0, Math.min(y0, s.lab[1] - 10), Math.max(x1, s.lab[0] + tw), y1]
    : s.block ? [x0, y0 - 13 * lines.length - 4, Math.max(x1, x0 + 10 + tw), y1]
    : c.vertLabel ? [x0, Math.min(y0, (y0 + y1) / 2 - 8 * lines.length), x1 + 8 + tw, Math.max(y1, (y0 + y1) / 2 + 8 * lines.length)]
    : [Math.min(x0, (x0 + x1) / 2 - tw / 2), y0 - (lines.length ? 13 * lines.length + 4 : 0), Math.max(x1, (x0 + x1) / 2 + tw / 2), y1];
}

// ---------- main ----------
export function buildSchematic(state, inst) {
  const N = netsOf(state, inst), GND = N.find('GND');
  const comps = [], count = {};
  const ref = (p) => p + (count[p] = (count[p] || 0) + 1);
  const names = {}; // net → label text

  for (const part of state.parts) {
    if (part.type === 'ground') continue;
    const holes = partPins(part); if (holes.some((x) => !x)) continue;
    const props = resolveProps(part.type, part.props), info = symbolFor(part.type, props);
    if (!info) continue;
    const value = info.s.block || valueOf(part.type, part.props, props);
    comps.push({ id: part.id, ref: ref(PREFIX[part.type] || 'U'), value, sym: info.s, nets: holes.map((h) => N.find(stripKey(h))), source: !!info.source,
      rail: (part.type === 'battery' || part.type === 'vsource') && value ? '+' + value : undefined });
  }
  // instruments that are wired in
  const J = (k) => N.used.has(k), fg = inst.fg, ps = inst.psu;
  if (J('FG+')) comps.push({ id: 'inst:fg', ref: 'FG', value: fg.wave === 'dc' ? `${formatValue(fg.offset, 'V')} DC` : `${formatValue(fg.freq, 'Hz')} ${formatValue(fg.vpp, 'Vpp')}`, sym: SYM.ac(), nets: [N.find('FG+'), N.find('FG-')], source: true });
  for (const [k, a, b] of [['ch1', 'P1+', 'P1-'], ['ch2', 'P2+', 'P2-']]) if (J(a) || J(b)) {
    const set = k === 'ch2' && ps.mode === 'series' ? ps.ch1 : ps[k];
    comps.push({ id: 'inst:' + k, ref: 'PSU ' + k.toUpperCase(), value: formatValue(set.v, 'V'), sym: SYM.cell(), nets: [N.find(a), N.find(b)], source: true, rail: `+${formatValue(set.v, 'V')}` });
  }
  if (J('5V+') || J('5V-')) comps.push({ id: 'inst:5v', ref: '+5 V', value: 'fixed', sym: SYM.cell(), nets: [N.find('5V+'), N.find('5V-')], source: true, rail: '+5 V' });
  if (J('15+')) comps.push({ id: 'inst:p15', ref: '+15 V', value: 'fixed', sym: SYM.cell(), nets: [N.find('15+'), N.find('15C')], source: true, rail: '+15 V' });
  if (J('15-')) comps.push({ id: 'inst:n15', ref: '−15 V', value: 'fixed', sym: SYM.cell(), nets: [N.find('15C'), N.find('15-')], source: true, railNeg: '−15 V' });
  const d = inst.dmm, amps = d.mode === 'DCA' || d.mode === 'ACA', hot = amps ? 'DA' : 'DV';
  if (J(hot) || J('DC')) comps.push({ id: 'inst:dmm', ref: 'DMM', value: d.mode, sym: SYM.meter(amps ? 'A' : d.mode === 'OHM' ? 'Ω' : 'V'), nets: [N.find(hot), N.find('DC')] });
  for (const [k, cls] of [['CH1', 'p1'], ['CH2', 'p2']]) if (J(k)) comps.push({ id: 'inst:' + k, ref: '', value: '', sym: SYM.probe(k, cls), nets: [N.find(k)], probe: true });
  if (!comps.length) return null;

  // net names: supply rails, then probes, then N1, N2…
  for (const c of comps) {
    if (c.rail && c.nets[1] === GND) names[c.nets[0]] ||= c.rail;
    if (c.railNeg && c.nets[0] === GND) names[c.nets[1]] ||= c.railNeg;
  }
  for (const c of comps) if (c.probe) names[c.nets[0]] ||= c.sym.tag[1];
  const deg = {};
  for (const c of comps) for (const [, , , pi] of c.sym.pins) if (c.nets[pi] !== undefined) deg[c.nets[pi]] = (deg[c.nets[pi]] || 0) + 1;
  let nn = 0;
  for (const n of Object.keys(deg)) if (n !== GND && !names[n] && deg[n] > 1) names[n] = 'N' + ++nn;
  const multi = new Set();
  for (const c of comps) if (c.sym.pins.length > 2) for (const [, , , pi] of c.sym.pins) multi.add(c.nets[pi]);
  const rail = (n) => n !== GND && ((/V$/.test(names[n] || '') && (deg[n] >= 3 || multi.has(n))) || deg[n] >= 7);
  const routed = (n) => n !== GND && deg[n] >= 2 && !rail(n);

  // orientation of two-terminal parts: sources and parts to ground stand vertically (ground at the bottom)
  for (const c of comps) {
    c.tf = { fy: !!c.sym.fy };
    if (c.sym.two) {
      const [a, b] = c.nets;
      if (c.source) c.tf.rot = a === GND && b !== GND ? -90 : 90;
      else if (b === GND && a !== GND) c.tf.rot = 90;
      else if (a === GND && b !== GND) c.tf.rot = -90;
      else c.tf.rot = 0;
    }
  }

  // columns: breadth-first from the sources over routed nets
  const byNet = {};
  comps.forEach((c, i) => c.nets.forEach((n) => routed(n) && (byNet[n] ||= new Set()).add(i)));
  const col = comps.map(() => -1), q = [];
  const bfs = (roots) => {
    for (const r of roots) if (col[r] < 0) { col[r] = 0; q.push(r); }
    while (q.length) { const i = q.shift(); for (const n of comps[i].nets) if (routed(n)) for (const j of byNet[n]) if (col[j] < 0) { col[j] = col[i] + 1; q.push(j); } }
  };
  bfs(comps.map((c, i) => (c.source ? i : -1)).filter((i) => i >= 0));
  comps.forEach((c, i) => { if (col[i] < 0) bfs([i]); });
  comps.forEach((c, i) => (c.col = col[i]));
  // horizontal parts read left to right: the end nearer the source goes left
  const minCol = (n, self) => Math.min(Infinity, ...[...(byNet[n] || [])].filter((j) => j !== self).map((j) => col[j]));
  comps.forEach((c, i) => { if (c.sym.two && c.tf.rot === 0 && minCol(c.nets[1], i) < minCol(c.nets[0], i)) c.tf.fx = true; });
  for (const c of comps) { c.gnd = c.nets.map((n) => n === GND); orient(c); c.pins.forEach((p) => (p.gnd = p.net === GND)); if (c.pins.some((p) => p.gnd && p.side === 'b')) c.lbox[3] += 16; }

  // vertical placement, column by column: line pins up with the pins they connect to on the left
  const ncol = Math.max(...comps.map((c) => c.col)) + 1, GAP = 26;
  const cols = Array.from({ length: ncol }, (_, k) => comps.filter((c) => c.col === k));
  const pinY = {}; // net → [y] of placed pins
  for (const list of cols) {
    for (const c of list) {
      const want = [];
      for (const p of c.pins) if (routed(p.net) && pinY[p.net]) want.push(pinY[p.net].reduce((a, b) => a + b, 0) / pinY[p.net].length - p.ly);
      c.want = want.length ? want.reduce((a, b) => a + b, 0) / want.length : Infinity;
    }
    list.sort((a, b) => a.want - b.want);
    let cursor = null; // first free y below the previous component (label box included)
    for (const c of list) {
      const minOy = cursor === null ? -Infinity : cursor - c.lbox[1];
      const oy = c.want !== Infinity ? c.want : cursor === null ? -c.lbox[1] : minOy;
      c.oy = Math.max(oy, minOy);
      cursor = c.oy + c.lbox[3] + GAP;
    }
    for (const c of list) for (const p of c.pins) (pinY[p.net] ||= []).push(c.oy + p.ly);
  }

  // routing channels: channel k lies left of column k. Pick, per net, the channel most of its pins can reach directly.
  const blocked = (k, y, from, to) => { // is a horizontal run at y through columns from..to blocked by a component?
    for (let cc = from; cc <= to; cc++) for (const c of cols[cc] || []) if (y > c.oy + c.lbox[1] - 2 && y < c.oy + c.lbox[3] + 2) return true;
    return false;
  };
  const nets = {};
  for (const c of comps) for (const p of c.pins) if (p.net !== GND) (nets[p.net] ||= []).push({ c, p, y: c.oy + p.ly });
  const groups = [], tags = [];
  for (const [n, pins] of Object.entries(nets)) {
    if (pins.length < 2) continue;
    if (!routed(n)) { pins.forEach((x) => tags.push({ ...x, name: names[n] })); continue; }
    const reach = (x, k) => {
      const { c, p } = x, near = p.side === 'l' ? [c.col] : p.side === 'r' ? [c.col + 1] : [c.col, c.col + 1];
      if (near.includes(k)) return true;
      if (k > c.col + 1 && p.side !== 'l') return !blocked(k, x.y, c.col + 1, k - 1);
      if (k < c.col && p.side !== 'r') return !blocked(k, x.y, k, c.col - 1);
      return false;
    };
    let best = -1, bestN = 0;
    for (let k = 0; k <= ncol; k++) { const m = pins.filter((x) => reach(x, k)).length; if (m > bestN) { bestN = m; best = k; } }
    if (bestN < 2) { pins.forEach((x) => tags.push({ ...x, name: names[n] })); continue; }
    const on = pins.filter((x) => reach(x, best)), off = pins.filter((x) => !reach(x, best));
    off.forEach((x) => tags.push({ ...x, name: names[n] }));
    groups.push({ net: n, k: best, pins: on, y0: Math.min(...on.map((x) => x.y)), y1: Math.max(...on.map((x) => x.y)), named: off.length ? names[n] : '' });
  }
  // tracks inside each channel (interval colouring)
  const tracks = Array.from({ length: ncol + 1 }, () => []);
  for (const g of groups.sort((a, b) => a.y0 - b.y0)) {
    const tr = tracks[g.k]; let t = tr.findIndex((end) => end < g.y0 - 8);
    if (t < 0) { t = tr.length; tr.push(0); }
    tr[t] = g.y1; g.t = t;
  }
  // x positions: channel, column, channel, column…
  const colW = cols.map((list) => Math.max(40, ...list.map((c) => c.lbox[2] - c.lbox[0])));
  const chW = tracks.map((tr, k) => (k === 0 || k === ncol ? 16 : 28) + tr.length * 12);
  const chX = [], colX = [];
  let x = 0;
  for (let k = 0; k <= ncol; k++) { chX[k] = x; x += chW[k]; if (k < ncol) { colX[k] = x; x += colW[k]; } }
  for (const c of comps) c.ox = colX[c.col] + (colW[c.col] - (c.lbox[2] - c.lbox[0])) / 2 - c.lbox[0];
  const P = (x) => [x.c.ox + x.p.lx, x.y];
  const trackX = (g) => chX[g.k] + chW[g.k] / 2 + (g.t - (tracks[g.k].length - 1) / 2) * 12;

  // ---------- SVG ----------
  let wires = '', dots = '', marks = '', gnds = '', parts = '';
  for (const g of groups) {
    const tx = f1(trackX(g)), ys = new Map();
    for (const x of g.pins) { const [px, py] = P(x); wires += `M${f1(px)} ${f1(py)}H${tx}`; ys.set(f1(py), (ys.get(f1(py)) || 0) + 1); }
    if (g.y1 > g.y0) wires += `M${tx} ${f1(g.y0)}V${f1(g.y1)}`;
    for (const [y, k] of ys) if (k + (y > g.y0 + 0.5 ? 1 : 0) + (y < g.y1 - 0.5 ? 1 : 0) >= 3) dots += `<circle cx="${tx}" cy="${y}" r="2.6"/>`;
    if (g.named) marks += `<text x="${f1(+tx + 4)}" y="${f1(g.y0 - 4)}" class="sch-net">${esc(g.named)}</text>`;
  }
  const out = { l: [-1, 0], r: [1, 0], t: [0, -1], b: [0, 1] };
  for (const x of tags) { // net label: short lead, then a rounded tag pointing away from the pin
    const [px, py] = P(x), [dx, dy] = out[x.p.side], w = textW(x.name, 6) + 12;
    const ex = px + dx * 10, ey = py + dy * 10;
    wires += `M${f1(px)} ${f1(py)}L${f1(ex)} ${f1(ey)}`;
    const rx = dx < 0 ? ex - w : dx > 0 ? ex : ex - w / 2, ry = dy < 0 ? ey - 16 : dy > 0 ? ey : ey - 8;
    marks += `<rect x="${f1(rx)}" y="${f1(ry)}" width="${f1(w)}" height="16" rx="8" class="sch-tag"/><text x="${f1(rx + w / 2)}" y="${f1(ry + 11.5)}" text-anchor="middle" class="sch-net">${esc(x.name)}</text>`;
  }
  for (const c of comps) for (const p of c.pins) if (p.gnd) { // ground symbol
    const px = c.ox + p.lx, py = c.oy + p.ly, [dx, dy] = out[p.side];
    const ex = px + dx * (dy ? 6 : 10), ey = py + dy * 6;
    gnds += `M${f1(px)} ${f1(py)}L${f1(ex)} ${f1(ey)}${dy ? '' : `V${f1(ey + 6)}`}`;
    const gy = dy ? ey : ey + 6;
    gnds += `M${f1(ex - 8)} ${f1(gy)}H${f1(ex + 8)}M${f1(ex - 5)} ${f1(gy + 3.5)}H${f1(ex + 5)}M${f1(ex - 2)} ${f1(gy + 7)}H${f1(ex + 2)}`;
  }
  for (const c of comps) {
    const s = c.sym, [bx0, by0, bx1, by1] = c.box, cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
    let up = '';
    for (const [mx, my, t] of s.marks || []) { const [X, Y] = c.T([mx, my]); up += `<text x="${f1(X)}" y="${f1(Y + 3.5)}" text-anchor="middle" class="sch-mark">${esc(t)}</text>`; }
    if (s.glyph) {
      const [kind, t, size] = s.glyph;
      if (kind === 'text') up += `<text x="${f1(cx)}" y="${f1(cy + 4.5)}" text-anchor="middle" class="sch-glyph"${size ? ` style="font-size:${size}px"` : ''}>${esc(t)}</text>`;
      if (kind === 'sine') up += `<path d="M${f1(cx - 7)} ${f1(cy)}c2.3 -7 4.7 -7 7 0s4.7 7 7 0"/>`;
      if (kind === 'square') up += `<path d="M${f1(cx - 7)} ${f1(cy + 4)}h3.5v-8h3.5v8h3.5v-8h3.5"/>`;
      if (kind === 'isrc') { const a = c.T([24, 0]), b = c.T([36, 0]); up += `<path d="M${f1(b[0])} ${f1(b[1])}L${f1(a[0])} ${f1(a[1])}"/>` + tri(b[0], b[1], a[0], a[1], 4); }
    }
    if (s.tag) up += `<text x="${s.tag[0]}" y="3.5" text-anchor="middle" class="sch-probe ${s.tag[2]}">${esc(s.tag[1])}</text>`;
    let lab = '';
    if (s.lab) c.lines.forEach((t, i) => (lab += `<text x="${s.lab[0]}" y="${s.lab[1] + i * 13}" class="${i ? 'sch-val' : 'sch-ref'}">${esc(t)}</text>`));
    else if (s.block) c.lines.forEach((t, i) => (lab += `<text x="${f1(bx0 + 10)}" y="${f1(by0 - 6 - (c.lines.length - 1 - i) * 13)}" class="${i ? 'sch-val' : 'sch-ref'}">${esc(t)}</text>`));
    else if (c.vertLabel) c.lines.forEach((t, i) => (lab += `<text x="${f1(bx1 + 7)}" y="${f1(cy + 4 + (i - (c.lines.length - 1) / 2) * 13)}" class="${i ? 'sch-val' : 'sch-ref'}">${esc(t)}</text>`));
    else c.lines.forEach((t, i) => (lab += `<text x="${f1(cx)}" y="${f1(by0 - 6 - (c.lines.length - 1 - i) * 13)}" text-anchor="middle" class="${i ? 'sch-val' : 'sch-ref'}">${esc(t)}</text>`));
    const sel = c.id.startsWith('inst:') ? '' : ` data-id="${c.id}"`;
    parts += `<g class="sch-comp${c.probe ? ' probe' : ''}"${sel} transform="translate(${f1(c.ox)} ${f1(c.oy)})"><rect class="hit" x="${f1(bx0 - 4)}" y="${f1(by0 - 4)}" width="${f1(bx1 - bx0 + 8)}" height="${f1(by1 - by0 + 8)}" rx="6"/>`
      + `<g transform="${c.xf}">${s.body}${s.inner || ''}</g>${up}${lab}</g>`;
  }
  // bounds
  let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity;
  for (const c of comps) { X0 = Math.min(X0, c.ox + c.lbox[0]); X1 = Math.max(X1, c.ox + c.lbox[2]); Y0 = Math.min(Y0, c.oy + c.lbox[1]); Y1 = Math.max(Y1, c.oy + c.lbox[3]); }
  for (const x of tags) { const [px, py] = P(x); X0 = Math.min(X0, px - 70); X1 = Math.max(X1, px + 70); Y0 = Math.min(Y0, py - 30); Y1 = Math.max(Y1, py + 30); }
  X0 = Math.min(X0, 0); X1 = Math.max(X1, x);
  const M = 24, W = X1 - X0 + 2 * M, H = Y1 - Y0 + 2 * M;
  const svg = `<svg class="schem" xmlns="http://www.w3.org/2000/svg" viewBox="${f1(X0 - M)} ${f1(Y0 - M)} ${f1(W)} ${f1(H)}" width="${f1(W)}" height="${f1(H)}">`
    + `<path class="sch-wire" d="${wires}"/><path class="sch-wire" d="${gnds}"/>${parts}<g class="sch-dot">${dots}</g>${marks}</svg>`;
  return { svg, width: W, height: H, count: comps.length };
}

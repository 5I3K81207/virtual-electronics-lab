// Turns the board state (parts, wires, instrument settings) into a Circuit.
import { Circuit } from './circuit.js';
import * as E from './elements.js';
import { PARTS, resolveProps } from '../board/parts.js';
import { holeAt, holePos, rotate, stripKey, EARTHED } from '../board/geometry.js';

export function defaultInstruments() {
  return {
    fg: { wave: 'sine', freq: 1000, vpp: 10, offset: 0, duty: 50, phase: 0, load: 'HighZ', on: true },
    psu: { ch1: { v: 5, i: 0.5 }, ch2: { v: 5, i: 0.5 }, mode: 'indep', on: true },
    scope: {
      ch: [{ on: true, vdiv: 2, pos: 0, coupling: 'DC' }, { on: true, vdiv: 2, pos: 0, coupling: 'DC' }],
      tdiv: 2e-4, hpos: 0, hmode: 'roll', roll: 2, trig: { src: 0, level: 0, slope: 'rise', mode: 'auto' },
      run: true, xy: false, math: false, cursor: 'off', cur: { x1: -2, x2: 2, y1: 1, y2: -1 }, measure: true,
    },
    dmm: { mode: 'DCV', fuseOk: true, range: 1000 },
  };
}

export function partPins(part) {
  const def = PARTS[part.type];
  return def.pins.map((p) => {
    const [dx, dy] = rotate([p.dx, p.dy], part.rot || 0);
    return holeAt(part.gx + dx, part.gy + dy);
  });
}

export function fgEmf(fg) {
  const amp = (fg.load === '50' ? fg.vpp : fg.vpp / 2);
  const emfOff = fg.load === '50' ? 2 * fg.offset : fg.offset;
  return (t) => {
    if (fg.wave === 'dc') return emfOff;
    let ph = (fg.freq * t + fg.phase / 360) % 1; if (ph < 0) ph += 1;
    let w;
    switch (fg.wave) {
      case 'square': w = ph < fg.duty / 100 ? 1 : -1; break;
      case 'triangle': w = ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph; break;
      case 'ramp': w = 2 * ph - 1; break;
      case 'pulse': w = ph < fg.duty / 100 ? 1 : -1; break;
      default: w = Math.sin(2 * Math.PI * ph);
    }
    return emfOff + amp * w;
  };
}

export function buildCircuit(state, inst) {
  // 1. Union-find over strips & jacks
  const parent = {};
  const find = (k) => { while (parent[k] !== undefined && parent[k] !== k) k = parent[k]; return k; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
  const touch = (k) => { if (parent[k] === undefined) parent[k] = k; };
  touch('GND');
  for (const e of EARTHED) { touch(e); union(e, 'GND'); }
  if (inst.psu.mode === 'series') { touch('P1-'); touch('P2+'); union('P1-', 'P2+'); }
  for (const w of state.wires) {
    const a = stripKey(w.a), b = stripKey(w.b);
    if (!a || !b) continue;
    touch(a); touch(b); union(a, b);
  }

  const c = new Circuit();
  const nodeOfRoot = {};
  const node = (key) => {
    if (!key) return c.newNode(); // unconnected pin: private node
    touch(key);
    const r = find(key);
    if (r === find('GND')) return 0;
    if (nodeOfRoot[r] === undefined) nodeOfRoot[r] = c.newNode();
    return nodeOfRoot[r];
  };
  const nodeOfHole = (h) => node(stripKey(h));

  // 2. Parts
  const partEls = {}, invalid = [];
  for (const part of state.parts) {
    const holes = partPins(part);
    if (holes.some((h) => !h)) { invalid.push(part.id); continue; }
    const nodes = holes.map(nodeOfHole);
    partEls[part.id] = { els: PARTS[part.type].build(c, nodes, resolveProps(part.type, part.props)), nodes };
  }

  // 3. Instruments
  const fg = inst.fg;
  const fgSrc = c.add(new E.NortonSource(node('FG+'), node('FG-'), 50, fgEmf(fg)));
  fgSrc.enabled = () => fg.on;

  const ch1 = node('CH1'), ch2 = node('CH2');
  c.add(new E.Resistor(ch1, node('CH1G'), 1e6));
  c.add(new E.Resistor(ch2, node('CH2G'), 1e6));

  const psuOn = () => inst.psu.on;
  const ch2set = inst.psu.mode === 'series' ? inst.psu.ch1 : inst.psu.ch2;
  const supplies = {
    ch1: c.add(new E.SupplyChannel(node('P1+'), node('P1-'), inst.psu.ch1, psuOn)),
    ch2: c.add(new E.SupplyChannel(node('P2+'), node('P2-'), ch2set, psuOn)),
    v5: c.add(new E.SupplyChannel(node('5V+'), node('5V-'), { v: 5, i: 3 }, psuOn)),
    p15: c.add(new E.SupplyChannel(node('15+'), node('15C'), { v: 15, i: 1 }, psuOn)),
    n15: c.add(new E.SupplyChannel(node('15C'), node('15-'), { v: 15, i: 1 }, psuOn)),
  };

  const dmm = buildDmm(c, inst.dmm, node('DV'), node('DC'), node('DA'));

  c.finalize();
  return { circuit: c, nodeOfHole, partEls, invalid, ch1, ch2, supplies, dmm, fgSrc };
}

function buildDmm(c, d, nV, nCOM, nA) {
  const out = { mode: d.mode, nV, nCOM, nA };
  if (d.mode === 'DCA' || d.mode === 'ACA') {
    out.shunt = c.add(new E.Resistor(nA, nCOM, d.fuseOk ? 0.1 : 1e12));
    out.read = (cc) => (cc.v(nA) - cc.v(nCOM)) / out.shunt.R;
  } else if (d.mode === 'OHM' || d.mode === 'DIODE' || d.mode === 'CONT') {
    // Test source: Vt behind Rref (auto-ranged for Ω)
    const src = new E.NortonSource(nV, nCOM, d.mode === 'OHM' ? d.range : d.mode === 'CONT' ? 100 : 2200, () => (d.mode === 'DIODE' ? 3 : 2));
    out.src = c.add(src);
    out.setRange = (r) => (src.Ro = r);
    out.read = (cc) => cc.v(nV) - cc.v(nCOM);
  } else {
    c.add(new E.Resistor(nV, nCOM, 1e7));
    out.read = (cc) => cc.v(nV) - cc.v(nCOM);
  }
  return out;
}

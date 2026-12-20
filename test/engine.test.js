import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCircuit, partPins } from '../src/sim/netlist.js';
import { exampleState } from '../src/state.js';
import { EXAMPLES } from '../src/examples.js';

// Simulate `cycles` periods after `settle` seconds; return {min,max,avg} of node voltages.
function run(name, mutate, { settle = 0.02, window = 0.002, dt = 2e-6, probe = 'ch2' } = {}) {
  const { state, inst } = exampleState(name);
  mutate?.(state, inst);
  const net = buildCircuit(state, inst);
  const c = net.circuit;
  const probes = typeof probe === 'string' ? { p: net[probe] } : probe(net);
  const res = {};
  for (const k in probes) res[k] = { min: Infinity, max: -Infinity, sum: 0, n: 0 };
  while (c.t < settle) c.step(dt);
  while (c.t < settle + window) {
    c.step(dt);
    for (const k in probes) {
      const v = typeof probes[k] === 'function' ? probes[k](c) : c.v(probes[k]);
      const r = res[k]; r.min = Math.min(r.min, v); r.max = Math.max(r.max, v); r.sum += v; r.n++;
    }
  }
  for (const k in res) res[k].avg = res[k].sum / res[k].n;
  return { ...(res.p || {}), res, net, c };
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: got ${a.toFixed(4)}, expected ${b}±${tol}`);

test('every example places all pins on real holes without collisions', () => {
  for (const name of Object.keys(EXAMPLES)) {
    const { state } = exampleState(name);
    const used = new Map();
    for (const p of state.parts) for (const h of partPins(p)) {
      assert.ok(h, `${name}: ${p.type} has a pin off the board`);
      assert.ok(!used.has(h), `${name}: hole ${h} used by ${used.get(h)} and ${p.type}`);
      used.set(h, p.type);
    }
  }
});

// Note: the generator has a real 50 Ω output resistance, so loaded peaks sit a little lower than the ideal hand value.
test('half-wave rectifier: peak ≈ 5 − 0.2 (50 Ω drop) − 0.65 V, never below ~0', () => {
  const r = run('Half-wave rectifier');
  near(r.max, 4.15, 0.1, 'peak'); assert.ok(r.min > -0.01, 'no negative output');
});

test('positive shunt clipper clips at ≈ +0.7 V, passes negative peak', () => {
  const r = run('Positive clipper (shunt diode)');
  near(r.max, 0.68, 0.08, 'clip level'); near(r.min, -5, 0.05, 'negative peak');
});

test('biased clipper clips at ≈ 2 + 0.7 V', () => {
  const r = run('Biased clipper (+2 V reference)');
  near(r.max, 2.68, 0.1, 'clip level');
});

test('negative clamper: peak ≈ +0.6 V, trough ≈ −9.4 V', () => {
  const r = run('Negative clamper', null, { settle: 0.05 });
  near(r.max, 0.55, 0.15, 'top'); near(r.min, -9.4, 0.2, 'bottom');
});

test('bridge rectifier with filter: DC ≈ 8 − 1.4 V, small ripple', () => {
  const r = run('Full-wave bridge rectifier + filter', null, { settle: 0.1, probe: 'ch1' });
  assert.ok(r.max > 5 && r.max < 6.6, `peak ${r.max.toFixed(2)} (8 V − two diode drops − 50 Ω charging-pulse drop)`); assert.ok(r.max - r.min < 0.8, `ripple ${(r.max - r.min).toFixed(3)} V`);
});

test('zener regulator holds ≈ 5.1 V from 10 V and from 15 V', () => {
  const a = run('Zener voltage regulator', null, { probe: 'ch1', settle: 0.002 });
  near(a.avg, 5.1, 0.15, '10 V in');
  const b = run('Zener voltage regulator', (s, i) => (i.psu.ch1.v = 15), { probe: 'ch1', settle: 0.002 });
  near(b.avg, 5.15, 0.2, '15 V in');
});

test('common-emitter amplifier: bias point and inverting gain', () => {
  const r = run('Common-emitter amplifier', null, { settle: 0.6, window: 0.002, dt: 5e-6,
    probe: (n) => ({ out: n.ch2, inp: n.ch1, vc: (c) => c.v(n.nodeOfHole('d20')), vb: (c) => c.v(n.nodeOfHole('d21')) }) });
  const { out, inp, vc, vb } = r.res;
  near(vb.avg, 1.95, 0.2, 'base bias');
  near(vc.avg, 7.6, 0.6, 'collector bias');
  const gain = (out.max - out.min) / (inp.max - inp.min);
  assert.ok(gain > 90 && gain < 160, `gain ${gain.toFixed(1)}`);
});

test('inverting op-amp: gain −10, saturates near ±13.5 V', () => {
  const r = run('Inverting op-amp amplifier (gain −10)', null, { settle: 0.005, probe: (n) => ({ o: n.ch2, i: n.ch1 }) });
  near(r.res.o.max - r.res.o.min, 10000 / 1050, 0.15, 'output Vpp (Rin includes the 50 Ω source)');
  const s = run('Inverting op-amp amplifier (gain −10)', (st, i) => (i.fg.vpp = 6), { settle: 0.005 });
  near(s.max, 13.5, 0.3, '+sat'); near(s.min, -13.5, 0.3, '−sat');
});

test('NAND truth table via switches', () => {
  const out = (a, b) => run('NAND gate truth table', (st) => {
    const sw = st.parts.filter((p) => p.type === 'switch');
    sw[0].props.closed = !a; sw[1].props.closed = !b; // switch closed → input LOW
  }, { settle: 1e-4, window: 1e-4, dt: 1e-6, probe: 'ch1' }).avg;
  assert.ok(out(1, 1) < 0.5, 'A=1,B=1 → 0');
  assert.ok(out(0, 1) > 2.4, 'A=0,B=1 → 1');
  assert.ok(out(1, 0) > 2.4, 'A=1,B=0 → 1');
  assert.ok(out(0, 0) > 2.4, 'A=0,B=0 → 1');
});

test('RC charging reaches 63 % at t = RC', async () => {
  const { Circuit } = await import('../src/sim/circuit.js');
  const E = await import('../src/sim/elements.js');
  const c = new Circuit(); const a = c.newNode(), b = c.newNode();
  c.add(new E.NortonSource(a, 0, 1e-3, () => 10)); c.add(new E.Resistor(a, b, 1000)); c.add(new E.Capacitor(b, 0, 1e-6));
  c.finalize();
  while (c.t < 1e-3 - 1e-9) c.step(1e-6);
  near(c.v(b), 6.32, 0.05, 'v(RC)');
});

// ======================================================================================
// Device models. Each test builds parts straight from the catalog and checks a hand calculation.
// ======================================================================================
import { PARTS, defaultProps, resolveProps } from '../src/board/parts.js';
import { Circuit } from '../src/sim/circuit.js';
import * as E from '../src/sim/elements.js';

function bench() {
  const c = new Circuit();
  const b = {
    c,
    n: () => c.newNode(),
    part(type, nodes, props = {}) {
      const part = { type, props: { ...defaultProps(type), ...props } };
      const els = PARTS[type].build(c, nodes, resolveProps(type, part.props));
      return { els, part, mon: () => PARTS[type].monitor(els, part) };
    },
    V: (a, m, v, R = 1e-3) => c.add(new E.NortonSource(a, m, R, typeof v === 'function' ? v : () => v)),
    R: (a, m, r) => c.add(new E.Resistor(a, m, r)),
    run(T, dt, each) { if (!c.A) c.finalize(); const t1 = c.t + T - 1e-12; while (c.t < t1) { c.step(dt); each?.(c); } },
    v: (n) => c.v(n),
  };
  return b;
}
// Frequency from rising crossings of `level` while running for T.
function freqOf(b, probe, level, T, dt) {
  let last = null, first = null, lastT = null, k = 0;
  b.run(T, dt, (c) => { const v = probe(c); if (last !== null && last < level && v >= level) { if (first === null) first = c.t; else { lastT = c.t; k++; } } last = v; });
  return k ? k / (lastT - first) : 0;
}
const bits5 = (b, nodes, bits) => nodes.forEach((n, i) => b.V(n, 0, () => (bits()[i] ? 5 : 0), 50));

test('battery: 9 V, 0.5 Ω into 4 Ω → 2 A, 8 V at the terminals', () => {
  const b = bench(), p = b.n(); b.part('battery', [p, 0], { V: '9', R: '0.5' }); b.R(p, 0, 4); b.run(1e-4, 1e-5);
  near(b.v(p), 8, 0.01, 'terminal V');
});

test('current source: 10 mA into 1 kΩ = 10 V; into 10 kΩ clamps at 30 V compliance', () => {
  const b = bench(), p = b.n(); b.part('isource', [p, 0], { I: '10m', Vc: '30' }); b.R(p, 0, 1000); b.run(1e-4, 1e-5);
  near(b.v(p), 10, 0.02, '1k');
  const b2 = bench(), q = b2.n(); b2.part('isource', [q, 0], { I: '10m', Vc: '30' }); b2.R(q, 0, 10000); b2.run(1e-4, 1e-5);
  near(b2.v(q), 30, 0.05, 'compliance');
});

test('AC source + AC voltmeter: 12 V rms reads 12 V rms', () => {
  const b = bench(), p = b.n(); b.part('acsource', [p, 0], { V: '12', f: '50' }); b.R(p, 0, 1000);
  const m = b.part('acvoltmeter', [p, 0]); b.run(0.1, 1e-4); m.mon(); b.run(0.1, 1e-4);
  near(parseFloat(m.mon().text), 12, 0.05, 'Vrms');
});

test('three-phase star load: Vph = Vline/√3; two-wattmeter method gives 3·Vph²/R', () => {
  const b = bench(), [r, y, bl, nn, rL, yL, star] = [b.n(), b.n(), b.n(), b.n(), b.n(), b.n(), b.n()];
  b.part('threephase', [r, y, bl, nn], { V: '24', f: '50' });
  const w1 = b.part('wattmeter', [r, rL, rL, bl]), w2 = b.part('wattmeter', [y, yL, yL, bl]);
  b.R(rL, star, 100); b.R(yL, star, 100); b.R(bl, star, 100);
  const ln = b.part('acvoltmeter', [r, y]);
  b.run(0.04, 2e-5); w1.mon(); w2.mon(); ln.mon(); b.run(0.1, 2e-5);
  const P = parseFloat(w1.mon().text) + parseFloat(w2.mon().text);
  near(parseFloat(ln.mon().text), 24, 0.05, 'line voltage');
  near(P, (3 * (24 / Math.sqrt(3)) ** 2) / 100, 0.06, 'total power (W)');
});

test('wattmeter on an RL load (R = X = 10 Ω, 12 V rms): P = 7.2 W, PF = 0.707', () => {
  const b = bench(), p = b.n(), a = b.n(), x = b.n();
  b.part('acsource', [p, 0], { V: '12', f: '50' });
  const w = b.part('wattmeter', [p, a, p, 0]);
  b.R(a, x, 10); b.part('inductor', [x, 0], { L: String(10 / (2 * Math.PI * 50)), R: '0.001' });
  b.run(0.2, 2e-5); w.mon(); b.run(0.2, 2e-5);
  const r = w.mon();
  near(parseFloat(r.text), 7.2, 0.1, 'P');
  near(parseFloat(r.sub.split(' ')[1]), 0.707, 0.01, 'PF');
});

test('clock source: 10 Hz square wave between 0 and 5 V', () => {
  const b = bench(), p = b.n(); b.part('clock', [p, 0], { f: '10' }); b.R(p, 0, 1e6);
  near(freqOf(b, (c) => c.v(p), 2.5, 1, 1e-4), 10, 0.1, 'f');
});

test('real transformer: open-circuit secondary ≈ ratio × primary; DC is blocked', () => {
  const b = bench(), p = b.n(), s = b.n();
  b.part('acsource', [p, 0], { V: '12', f: '50' }); b.part('xfmr', [p, 0, s, 0], { ratio: '0.5' });
  const m = b.part('acvoltmeter', [s, 0]); b.run(0.1, 2e-5); m.mon(); b.run(0.1, 2e-5);
  near(parseFloat(m.mon().text), 6, 0.08, 'Vs rms');
  const d = bench(), q = d.n(), r = d.n(), s2 = d.n();
  d.V(q, 0, 10); d.R(q, r, 10); d.part('xfmr', [r, 0, s2, 0], { ratio: '1' }); d.R(s2, 0, 100); d.run(1, 1e-3);
  near(d.v(s2), 0, 0.01, 'secondary on DC');
});

test('variac at 50 % halves the voltage', () => {
  const b = bench(), p = b.n(), o = b.n();
  b.part('acsource', [p, 0], { V: '230', f: '50' }); b.part('variac', [p, 0, o], { pos: 0.5 }); b.R(o, 0, 1000);
  const m = b.part('acvoltmeter', [o, 0]); b.run(0.04, 5e-5); m.mon(); b.run(0.1, 5e-5);
  near(parseFloat(m.mon().text), 115, 0.5, 'Vout');
});

test('DC motor: 3000 rpm no-load at 12 V; 0.01 N·m load → I = T/k, speed drops by Ra·I/k', () => {
  const b = bench(), p = b.n(); b.V(p, 0, 12);
  const m = b.part('motor', [p, 0], { V: '12', rpm: '3000', Ra: '2', TL: '0' }); b.run(0.4, 1e-4);
  near(m.mon().rpm, 3000, 5, 'no-load rpm');
  const b2 = bench(), q = b2.n(); b2.V(q, 0, 12);
  const m2 = b2.part('motor', [q, 0], { V: '12', rpm: '3000', Ra: '2', TL: '0.01' }); b2.run(0.6, 1e-4);
  const k = 12 / (3000 * 2 * Math.PI / 60), I = 0.01 / k, w = (12 - 2 * I) / k;
  near(m2.mon().i, I, 0.005, 'armature current');
  near(m2.mon().rpm, w * 60 / (2 * Math.PI), 6, 'loaded rpm');
});

test('lamp: ~10× inrush, settles to rated current W/V', () => {
  const b = bench(), p = b.n(); b.V(p, 0, 12);
  const l = b.part('lamp', [p, 0], { V: '12', W: '5' });
  b.run(1e-5, 1e-5);
  near(l.els[0].current(b.c), 10 * 5 / 12, 0.1, 'inrush');
  b.run(1, 1e-4);
  near(l.els[0].current(b.c), 5 / 12, 0.005, 'hot current');
});

test('fuse holds half rating, blows at 3× after ≈ τ·ln(9/7) = 0.126 s; MCB trips instantly at 6×', () => {
  const b = bench(), p = b.n(), a = b.n(); b.V(p, 0, 5); const f = b.part('fuse', [p, a], { I: '1' }); b.R(a, 0, 10); b.run(2, 1e-3);
  assert.ok(!f.els[0].blown, 'held 0.5 A');
  const b2 = bench(), q = b2.n(), x = b2.n(); b2.V(q, 0, 3); const g = b2.part('fuse', [q, x], { I: '1' }); b2.R(x, 0, 1 - 0.1);
  let tBlow = null; b2.run(0.4, 1e-4, (c) => { if (g.els[0].blown && tBlow === null) tBlow = c.t; });
  assert.ok(tBlow > 0.09 && tBlow < 0.17, `blow time ${tBlow}`);
  const b3 = bench(), r = b3.n(), y = b3.n(); b3.V(r, 0, 12); const m = b3.part('breaker', [r, y], { I: '2' }); b3.R(y, 0, 1); b3.run(1e-3, 1e-4);
  assert.ok(m.els[0].blown, 'magnetic trip');
});

test('relay: 12 V coil pulls in after ≈ τ·ln(1/0.3) ≈ 6 ms, drops out when de-energised', () => {
  const b = bench(), cp = b.n(), com = b.n(), no = b.n(), nc = b.n(); let on = true;
  b.V(cp, 0, () => (on ? 12 : 0)); const r = b.part('relay', [cp, 0, com, nc, no], { V: '12' });
  b.V(com, 0, 5); b.R(no, 0, 1000); b.R(nc, 0, 1000);
  b.run(3e-3, 1e-5); assert.ok(b.v(no) < 0.1 && b.v(nc) > 4.9, 'still released at 3 ms');
  b.run(10e-3, 1e-5); assert.ok(b.v(no) > 4.9 && b.v(nc) < 0.1, 'pulled in by 13 ms');
  on = false; b.run(30e-3, 1e-5); assert.ok(b.v(no) < 0.1, 'released');
});

test('bridge rectifier: peak = Vpk − 2 diode drops', () => {
  const b = bench(), a = b.n(), c2 = b.n(), pos = b.n();
  b.part('acsource', [a, c2], { V: String(10 / Math.SQRT2), f: '50' }); b.part('bridge', [pos, a, c2, 0]); b.R(pos, 0, 1000);
  let mx = 0; b.run(0.04, 2e-5, (c) => (mx = Math.max(mx, c.v(pos))));
  near(mx, 10 - 1.45, 0.15, 'peak');
});

test('BJT capacitances: CE amplifier gain (vs generator setting) rolls off at high frequency', () => {
  const gainAt = (f, settle) => {
    const { state, inst } = exampleState('Common-emitter amplifier');
    const net = buildCircuit(state, inst), c = net.circuit;
    while (c.t < 0.6) c.step(5e-6);
    inst.fg.freq = f; const dt = 1 / f / 200;
    let mx = -1e9, mn = 1e9; const t0 = c.t;
    while (c.t < t0 + 6 / f) { c.step(dt); if (c.t > t0 + 3 / f) { const o = c.v(net.ch2); mx = Math.max(mx, o); mn = Math.min(mn, o); } }
    return (mx - mn) / inst.fg.vpp;
  };
  const gl = gainAt(1e3), gh = gainAt(1e7);
  assert.ok(gl > 90 && gh < gl * 0.6, `gain 1 kHz ${gl.toFixed(1)}, 10 MHz ${gh.toFixed(1)}`);
});

test('N-JFET: Id = Idss(1 + λVds) at Vgs = 0, cut off at Vgs = Vp', () => {
  const b = bench(), vdd = b.n(), d = b.n(); b.V(vdd, 0, 15); b.R(vdd, d, 1000); b.part('njfet', [d, 0, 0]); b.run(1e-4, 1e-5);
  near((15 - b.v(d)) / 1000, 0.00345 / 1.03, 2e-5, 'Id at Vgs=0');
  const b2 = bench(), v2 = b2.n(), d2 = b2.n(), g2 = b2.n(); b2.V(v2, 0, 15); b2.R(v2, d2, 1000); b2.V(g2, 0, -2); b2.part('njfet', [d2, g2, 0]); b2.run(1e-4, 1e-5);
  assert.ok((15 - b2.v(d2)) / 1000 < 1e-6, 'pinched off');
});

test('MOSFETs: saturation current K(Vgs − Vt)²(1 + λVds), N and P mirror each other', () => {
  const want = 0.4205 * 1.12 / (1 + 0.04205);
  const b = bench(), vdd = b.n(), d = b.n(), g = b.n(); b.V(vdd, 0, 12); b.V(g, 0, 5); b.R(vdd, d, 10); b.part('nmos', [d, g, 0]); b.run(1e-4, 1e-5);
  near((12 - b.v(d)) / 10, want, 0.002, 'NMOS Id');
  const p = bench(), s = p.n(), dd = p.n(), gg = p.n(); p.V(s, 0, 12); p.V(gg, 0, 7); p.R(dd, 0, 10);
  p.part('pmos', [dd, gg, s], { model: 'P small-signal (BS250-type)' }); p.run(1e-4, 1e-5);
  near(p.v(dd) / 10, 0.45 * 1.12 / 1.045, 0.003, 'PMOS Id (Vt 2.0 V: 0.05·3² = 0.45 A)');
});

test('IGBT: on at Vge = 15 V with ≈ 1 V drop, off at 0 V', () => {
  const b = bench(), vcc = b.n(), cN = b.n(), g = b.n(); let on = true;
  b.V(vcc, 0, 12); b.R(vcc, cN, 10); b.V(g, 0, () => (on ? 15 : 0)); b.part('igbt', [g, cN, 0]); b.run(1e-4, 1e-5);
  assert.ok(b.v(cN) > 0.5 && b.v(cN) < 1.2, `Vce(on) ${b.v(cN)}`);
  on = false; b.run(1e-4, 1e-5); near(b.v(cN), 12, 0.01, 'off');
});

test('SCR: latches with gate current, holds above Ih, drops out below it', () => {
  const b = bench(), vs = b.n(), a = b.n(), g = b.n(); let gate = 5, supply = 12;
  b.V(vs, 0, () => supply); b.R(vs, a, 100); b.V(g, 0, () => gate, 10000);
  b.part('scr', [0, a, g]); b.run(1e-3, 1e-5);
  assert.ok(b.v(a) < 1.2, `on: Vak ${b.v(a)}`);
  gate = 0; b.run(1e-3, 1e-5); assert.ok(b.v(a) < 1.2, 'latched with gate removed (120 mA > Ih)');
  supply = 1.2; b.run(1e-3, 1e-5); supply = 12; b.run(1e-3, 1e-5);
  near(b.v(a), 12, 0.01, 'turned off after current fell below Ih');
});

test('TRIAC: conducts both half-cycles when gated, blocks when not', () => {
  const peak = (gated) => {
    const b = bench(), s = b.n(), x = b.n(), g = b.n(); b.part('acsource', [s, 0], { V: String(20 / Math.SQRT2), f: '50' });
    b.R(s, x, 100); b.part('triac', [0, x, g]); if (gated) b.R(s, g, 1000);
    let mx = -1e9, mn = 1e9; b.run(0.04, 2e-5, (c) => { const i = (c.v(s) - c.v(x)) / 100; mx = Math.max(mx, i); mn = Math.min(mn, i); });
    return [mx, mn];
  };
  const [mx, mn] = peak(true); assert.ok(mx > 0.17 && mn < -0.17, `gated ±${mx.toFixed(3)}/${mn.toFixed(3)} A`);
  const [ox, on] = peak(false); assert.ok(ox < 1e-4 && on > -1e-4, 'blocked');
});

test('DIAC: blocks at 30 V, breaks over at 40 V and holds ≈ 27 V', () => {
  const b = bench(), s = b.n(), x = b.n(); let V = 30; b.V(s, 0, () => V); b.R(s, x, 10000); b.part('diac', [x, 0]); b.run(1e-3, 1e-5);
  near(b.v(x), 30, 0.01, 'blocking');
  V = 40; b.run(1e-3, 1e-5); near(b.v(x), 27, 0.05, 'on-state');
});

test('UJT relaxation oscillator: T ≈ RC·ln((V − Vv)/(V − Vp))', () => {
  const b = bench(), vbb = b.n(), e = b.n(), b1 = b.n();
  b.V(vbb, 0, 12); b.R(vbb, e, 47000); b.c.add(new E.Capacitor(e, 0, 100e-9)); b.part('ujt', [e, b1, vbb]); b.R(b1, 0, 47);
  b.run(0.02, 1e-6);
  const f = freqOf(b, (c) => c.v(b1), 1, 0.05, 1e-6);
  const Tm = 1 / f; assert.ok(Tm > 3.9e-3 && Tm < 5.2e-3, `period ${(Tm * 1e3).toFixed(2)} ms (≈ 4.6 ms)`);
});

test('regulators: 7805 holds 5 V and drops out 2 V below input; 7905 −5 V; 317 = 1.25(1 + R2/R1)', () => {
  const b = bench(), vin = b.n(), o = b.n(); let V = 9; b.V(vin, 0, () => V, 0.01); b.part('reg78', [vin, 0, o], { V: '5' }); b.R(o, 0, 100); b.run(1e-4, 1e-5);
  near(b.v(o), 5, 0.01, '7805 out'); near((V - b.v(vin)) / 0.01, 0.055, 0.002, 'input current = load + Iq');
  V = 6; b.run(1e-4, 1e-5); near(b.v(o), 4, 0.1, 'dropout');
  const n = bench(), ni = n.n(), no = n.n(); n.V(ni, 0, -9); n.part('reg79', [0, ni, no], { V: '5' }); n.R(no, 0, 100); n.run(1e-4, 1e-5);
  near(n.v(no), -5, 0.01, '7905 out');
  const a = bench(), ai = a.n(), ao = a.n(), adj = a.n(); a.V(ai, 0, 12); a.part('reg317', [adj, ao, ai]); a.R(ao, adj, 240); a.R(adj, 0, 720); a.run(1e-4, 1e-5);
  near(a.v(ao), 1.25 * 4 + 50e-6 * 720, 0.02, '317 out');
});

test('555 astable: f = 1.44 / ((R1 + 2 R2) C) = 686 Hz', () => {
  const b = bench(), vcc = b.n(), dis = b.n(), thr = b.n(), out = b.n();
  b.V(vcc, 0, 9); b.part('timer555', [0, thr, out, vcc, b.n(), thr, dis, vcc]);
  b.R(vcc, dis, 1000); b.R(dis, thr, 10000); b.c.add(new E.Capacitor(thr, 0, 100e-9)); b.R(out, 0, 10000);
  b.run(5e-3, 1e-6);
  near(freqOf(b, (c) => c.v(out), 4, 0.03, 1e-6), 1.44 / (21000 * 100e-9), 686 * 0.04, 'f');
});

test('comparator: open-collector output low only when IN+ < IN−', () => {
  const out = (vp, vn) => { const b = bench(), s = b.n(), ip = b.n(), im = b.n(), o = b.n(); b.V(s, 0, 5); b.V(ip, 0, vp); b.V(im, 0, vn); b.R(s, o, 1000);
    b.part('comparator', [0, ip, im, 0, b.n(), b.n(), o, s]); b.run(1e-4, 1e-6); return b.v(o); };
  near(out(2, 1), 5, 0.01, 'high'); assert.ok(out(1, 2) < 0.15, 'low');
});

test('dual op-amp: both halves as voltage followers', () => {
  const b = bench(), vp = b.n(), vn = b.n(), a = b.n(), c2 = b.n(), oa = b.n(), ob = b.n();
  b.V(vp, 0, 15); b.V(vn, 0, -15); b.V(a, 0, 2); b.V(c2, 0, -3);
  b.part('opamp2', [oa, oa, a, vn, c2, ob, ob, vp]); b.R(oa, 0, 10000); b.R(ob, 0, 10000); b.run(1e-3, 1e-6);
  near(b.v(oa), 2, 0.01, 'A'); near(b.v(ob), -3, 0.01, 'B');
});

// ---------- digital ----------
function chip(b, num, n) { const vcc = b.n(); b.V(vcc, 0, 5); const pins = Array.from({ length: n }, () => b.n()); return { vcc, pins, place(vccPin, gndPin) { pins[vccPin - 1] = vcc; pins[gndPin - 1] = 0; b.part('ttl' + num, pins); }, p: (k) => pins[k - 1] }; }

test('3- and 4-input gates (74x10/11/20/27)', () => {
  for (const [num, fn, ins, out, nIn] of [['10', (x) => !x.every(Boolean), [1, 2, 13], 12, 3], ['11', (x) => x.every(Boolean), [1, 2, 13], 12, 3],
    ['20', (x) => !x.every(Boolean), [1, 2, 4, 5], 6, 4], ['27', (x) => !x.some(Boolean), [1, 2, 13], 12, 3]]) {
    for (let k = 0; k < 1 << nIn; k++) {
      const b = bench(), ch = chip(b, num, 14); const x = ins.map((_, i) => !!(k & (1 << i)));
      ch.place(14, 7); bits5(b, ins.map(ch.p), () => x); b.R(ch.p(out), 0, 1e5); b.run(2e-5, 1e-6);
      assert.equal(b.v(ch.p(out)) > 2, fn(x), `74x${num} ${x}`);
    }
  }
});

test('74x14 Schmitt inverter: switches at 1.7 V rising and 0.9 V falling', () => {
  const b = bench(), ch = chip(b, '14', 14); ch.place(14, 7); let v = 0; b.V(ch.p(1), 0, () => v, 10); b.R(ch.p(2), 0, 1e5);
  const at = (x) => { v = x; b.run(1e-5, 1e-6); return b.v(ch.p(2)) > 2; };
  assert.equal(at(1.5), true); assert.equal(at(1.8), false); assert.equal(at(1.2), false); assert.equal(at(0.8), true);
});

test('74x74 D flip-flop wired as a toggle (Q̄ → D) halves the clock: 1 kHz → 500 Hz', () => {
  const b = bench(), ch = chip(b, '74', 14), clk = ch.p(3);
  ch.pins[1] = ch.pins[5]; ch.place(14, 7); // D1 (2) = Q̄1 (6)
  b.V(clk, 0, (t) => ((t * 1000) % 1 < 0.5 ? 5 : 0), 50); b.R(ch.p(5), 0, 1e5);
  b.run(2e-3, 1e-6); near(freqOf(b, (c) => c.v(ch.p(5)), 1.5, 0.02, 1e-6), 500, 5, 'Q');
});

test('74x76 JK flip-flop: J = K = 1 toggles on falling edges; PRE/CLR force it', () => {
  const b = bench(), ch = chip(b, '76', 16); ch.place(5, 13); b.V(ch.p(1), 0, (t) => ((t * 1000) % 1 < 0.5 ? 5 : 0), 50); b.R(ch.p(15), 0, 1e5);
  b.run(2e-3, 1e-6); near(freqOf(b, (c) => c.v(ch.p(15)), 1.5, 0.02, 1e-6), 500, 5, 'Q1');
  const d = bench(), c2 = chip(d, '76', 16); c2.place(5, 13); d.V(c2.p(3), 0, 0, 50); d.R(c2.p(15), 0, 1e5); d.run(1e-4, 1e-6);
  assert.ok(d.v(c2.p(15)) < 0.5, 'CLR low → Q = 0');
});

test('74x90 counts BCD and 74x93 counts binary after N falling clock edges', () => {
  for (const [num, mod, N] of [['90', 10, 13], ['93', 16, 21]]) {
    const b = bench(), ch = chip(b, num, 14); ch.pins[0] = ch.pins[11]; ch.place(5, 10); // CKB (1) = QA (12)
    b.V(ch.p(2), 0, 0, 50); b.V(ch.p(6), 0, 0, 50); // release resets (R0(1) low; R9(1) low)
    b.V(ch.p(14), 0, (t) => (t > 1e-4 && t < 1e-4 + N * 1e-4 && ((t - 1e-4) / 1e-4) % 1 >= 0.5 ? 0 : 5), 50);
    for (const k of [12, 9, 8, 11]) b.R(ch.p(k), 0, 1e5);
    b.run(1e-4 + N * 1e-4 + 2e-4, 1e-6);
    const val = [12, 9, 8, 11].reduce((s, k, i) => s + (b.v(ch.p(k)) > 2 ? 1 << i : 0), 0);
    assert.equal(val, N % mod, `74x${num}`);
  }
});

test('74x164 shifts the serial input in on rising edges', () => {
  const b = bench(), ch = chip(b, '164', 14); ch.place(14, 7); const pattern = [1, 0, 1, 1];
  let k = 0; b.V(ch.p(1), 0, (t) => (pattern[Math.min(3, Math.floor(t / 1e-4))] ? 5 : 0), 50);
  b.V(ch.p(8), 0, (t) => ((t / 1e-4) % 1 > 0.5 && t < 4e-4 ? 5 : 0), 50);
  b.run(5e-4, 1e-6);
  const q = [3, 4, 5, 6].map((p) => (b.v(ch.p(p)) > 2 ? 1 : 0)); // QA = newest
  assert.deepEqual(q, [1, 1, 0, 1]);
});

test('74x47 decodes BCD 5 to segments a, c, d, f, g (active LOW); LT̄ lights all', () => {
  const b = bench(), ch = chip(b, '47', 16); ch.place(16, 8); let lt = 5;
  bits5(b, [7, 1, 2, 6].map(ch.p), () => [1, 0, 1, 0]); b.V(ch.p(3), 0, () => lt, 50);
  const seg = { a: 13, b: 12, c: 11, d: 10, e: 9, f: 15, g: 14 }; for (const k in seg) b.R(ch.pins[4 - 1] === 0 ? 0 : b.n(), 0, 1), b.R(ch.vcc, ch.p(seg[k]), 1000);
  b.run(2e-5, 1e-6);
  const lit = Object.keys(seg).filter((k) => b.v(ch.p(seg[k])) < 1).join('');
  assert.equal(lit, 'acdfg');
  lt = 0; b.run(2e-5, 1e-6); assert.equal(Object.keys(seg).filter((k) => b.v(ch.p(seg[k])) < 1).length, 7);
});

test('74x138 decoder, 74x151 multiplexer and 74x83 adder truth checks', () => {
  const b = bench(), ch = chip(b, '138', 16); ch.place(16, 8); bits5(b, [1, 2, 3, 4, 5, 6].map(ch.p), () => [0, 1, 1, 0, 0, 1]);
  [15, 14, 13, 12, 11, 10, 9, 7].forEach((k) => b.R(ch.p(k), 0, 1e5)); b.run(2e-5, 1e-6);
  assert.deepEqual([15, 14, 13, 12, 11, 10, 9, 7].map((k) => b.v(ch.p(k)) > 2), [1, 1, 1, 1, 1, 1, 0, 1].map(Boolean), 'Y6̄ low');
  const m = bench(), mx = chip(m, '151', 16); mx.place(16, 8);
  const data = [0, 0, 0, 1, 0, 0, 0, 0]; bits5(m, [4, 3, 2, 1, 15, 14, 13, 12, 11, 10, 9, 7].map(mx.p), () => [...data, 1, 1, 0, 0]);
  m.R(mx.p(5), 0, 1e5); m.run(2e-5, 1e-6); assert.ok(m.v(mx.p(5)) > 2, 'Y = D3');
  const a = bench(), ad = chip(a, '83', 16); ad.place(5, 12); // 11 + 6 + 1 = 18 → Σ = 0010, C4 = 1
  bits5(a, [10, 8, 3, 1, 11, 7, 4, 16, 13].map(ad.p), () => [1, 1, 0, 1, 0, 1, 1, 0, 1]);
  [9, 6, 2, 15, 14].forEach((k) => a.R(ad.p(k), 0, 1e5)); a.run(2e-5, 1e-6);
  assert.deepEqual([9, 6, 2, 15, 14].map((k) => (a.v(ad.p(k)) > 2 ? 1 : 0)), [0, 1, 0, 0, 1]);
});

// ---------- sensors, opto, outputs ----------
test('LDR, NTC and strain gauge resistances', () => {
  const r = (type, props) => { const b = bench(), p = b.n(); b.V(p, 0, 1); const x = b.part(type, [p, 0], props); b.run(1e-5, 1e-5); return 1 / x.els[0].current(b.c); };
  near(r('ldr', { light: 0.5 }), 20e3 * Math.pow(10, -0.7), 1, 'LDR at 100 lx');
  near(r('ntc', { T: 25 }), 10e3, 1, 'NTC 25 °C');
  near(r('ntc', { T: 50 }), 10e3 * Math.exp(3950 * (1 / 323.15 - 1 / 298.15)), 1, 'NTC 50 °C');
  near(r('strain', { eps: 1000 }), 120.24, 0.003, 'strain gauge (+1 mΩ source)');
});

test('photodiode, phototransistor, optocoupler and solar cell', () => {
  const b = bench(), s = b.n(), k = b.n(); b.V(s, 0, 5); b.R(s, k, 10000); b.part('photodiode', [0, k], { light: 0.5 }); b.run(1e-4, 1e-5);
  near((5 - b.v(k)) / 10000, 1e-6, 2e-8, 'photocurrent 1 µA at 100 lx');
  const t = bench(), ts = t.n(), tc = t.n(); t.V(ts, 0, 5); t.R(ts, tc, 1000); t.part('phototransistor', [tc, 0], { light: 0.5 }); t.run(1e-4, 1e-5);
  near((5 - t.v(tc)) / 1000, 200e-6, 5e-6, 'Ic = β · 1 µA');
  const o = bench(), la = o.n(), cs = o.n(), cc = o.n(); o.V(la, 0, 5); const ra = o.n(); o.R(la, ra, 380); o.V(cs, 0, 5); o.R(cs, cc, 100);
  o.part('opto', [ra, 0, o.n(), 0, cc, o.n()], { ctr: '1' }); o.run(1e-4, 1e-6);
  const iled = (5 - o.v(ra)) / 380, ic = (5 - o.v(cc)) / 100; near(ic / iled, 1, 0.02, 'CTR');
  const sc = bench(), sp = sc.n(); sc.part('solar', [sp, 0], { light: 1 }); sc.R(sp, 0, 1e-3); sc.run(1e-4, 1e-5);
  near(sc.v(sp) / 1e-3, 0.5, 0.005, 'Isc');
  const so = bench(), op = so.n(); so.part('solar', [op, 0], { light: 1 }); so.R(op, 0, 1e7); so.run(1e-4, 1e-5);
  near(so.v(op), 1.3 * E.VT * Math.log(0.5 / 1e-10), 0.01, 'Voc');
});

test('thermocouple: 41 µV/°C above a 25 °C cold junction', () => {
  const b = bench(), p = b.n(); b.part('thermocouple', [p, 0], { T: 100 }); b.R(p, 0, 1e7); b.run(1e-5, 1e-5);
  near(b.v(p), 41e-6 * 75, 1e-6, 'emf');
});

test('buzzer sounds at 9 V; 7-segment display lights only the driven segment', () => {
  const b = bench(), p = b.n(); b.V(p, 0, 9); const z = b.part('buzzer', [p, 0]); b.run(1e-3, 1e-5); assert.ok(z.mon().on);
  const s = bench(), v = s.n(), a = s.n(); const pins = Array.from({ length: 10 }, () => s.n()); pins[2] = 0; pins[7] = 0;
  s.V(v, 0, 5); s.R(v, pins[6], 330); const d = s.part('sevenseg', pins); s.run(1e-3, 1e-5);
  const m = d.mon(); assert.ok(m.a > 5e-3 && m.b < 1e-6 && m.g < 1e-6, `a ${m.a}`);
});

test('galvanometer reads zero on a balanced bridge and swings with imbalance', () => {
  const reading = (rx) => { const b = bench(), s = b.n(), l = b.n(), r = b.n(); b.V(s, 0, 5);
    b.R(s, l, 1000); b.R(l, 0, 1000); b.R(s, r, 1000); b.part('rbox', [r, 0], { R: String(rx) });
    const g = b.part('galvanometer', [l, r]); b.run(1e-3, 1e-5); return g.mon().i; };
  near(reading(1000), 0, 1e-9, 'balanced'); assert.ok(reading(1100) < -1e-5 && reading(900) > 1e-5, 'unbalanced either way');
});

test('switches: push button (momentary), SPDT and DPDT', () => {
  const b = bench(), s = b.n(), o = b.n(); b.V(s, 0, 5); b.R(o, 0, 1000); const pb = b.part('button', [s, o]); b.run(1e-5, 1e-5);
  near(b.v(o), 0, 1e-3, 'released'); pb.els.live(resolveProps('button', { type: 'Normally open', pressed: true })); b.run(1e-5, 1e-5); near(b.v(o), 5, 0.01, 'pressed');
  const d = bench(), dv = d.n(), a1 = d.n(), b1 = d.n(); d.V(dv, 0, 5); d.R(a1, 0, 1000); d.R(b1, 0, 1000);
  const sw = d.part('dpdt', [a1, dv, b1, d.n(), d.n(), d.n()]); d.run(1e-5, 1e-5); assert.ok(d.v(a1) > 4.9 && d.v(b1) < 0.1);
  sw.els.live({ toA: false }); d.run(1e-5, 1e-5); assert.ok(d.v(b1) > 4.9 && d.v(a1) < 0.1);
});

// ---------- new experiments ----------
test('RC low-pass example: 0.707 at fc = 1/(2πRC)', () => {
  const r = run('RC low-pass filter (frequency response)', (s, i) => (i.fg.freq = 1 / (2 * Math.PI * 1e3 * 100e-9)), { settle: 0.005, window: 0.002, dt: 1e-6, probe: (n) => ({ o: n.ch2, i: n.ch1 }) });
  near((r.res.o.max - r.res.o.min) / (r.res.i.max - r.res.i.min), Math.SQRT1_2, 0.01, 'ratio at fc');
});

test('non-inverting example: gain 1 + Rf/Rg = 11', () => {
  const r = run('Non-inverting op-amp amplifier (gain 11)', null, { settle: 0.005, probe: (n) => ({ o: n.ch2, i: n.ch1 }) });
  near((r.res.o.max - r.res.o.min) / (r.res.i.max - r.res.i.min), 11, 0.1, 'gain');
});

test('555 example flashes at ≈ 1.9 Hz', () => {
  const { state, inst } = exampleState('555 astable (LED flasher)'); const net = buildCircuit(state, inst), c = net.circuit;
  let last = 0, rises = []; while (c.t < 3.2) { c.step(2e-4); const v = c.v(net.ch1); if (last < 2.5 && v >= 2.5) rises.push(c.t); last = v; }
  const f = (rises.length - 2) / (rises[rises.length - 1] - rises[1]);
  near(f, 1.44 / (76e3 * 10e-6), 0.1, 'flash rate');
});

test('7805 example: 5 V out at 9 V in, drops out at 6 V in', () => {
  near(run('7805 voltage regulator', null, { settle: 0.002, probe: 'ch2' }).avg, 5, 0.02, '9 V in');
  near(run('7805 voltage regulator', (s, i) => (i.psu.ch1.v = 6), { settle: 0.002, probe: 'ch2' }).avg, 4, 0.1, '6 V in');
});

test('MOSFET example: lamp off at 2 V gate, on (≈ rated current) at 5 V gate', () => {
  const lampI = (pos) => {
    const { state, inst } = exampleState('MOSFET lamp switch'); state.parts.find((p) => p.type === 'pot').props.pos = pos;
    const net = buildCircuit(state, inst), c = net.circuit; while (c.t < 0.6) c.step(1e-4);
    const id = state.parts.find((p) => p.type === 'lamp').id; return Math.abs(net.partEls[id].els[0].current(c));
  };
  assert.ok(lampI(0.4) < 1e-3, 'off'); near(lampI(1), 5 / 12, 0.01, 'on');
});

test('counter example counts clock edges in binary', () => {
  const { state, inst } = exampleState('4-bit binary counter (74x93)'); const net = buildCircuit(state, inst), c = net.circuit;
  while (c.t < 2.6) c.step(1e-3); // falling clock edges at 0.25, 0.75, 1.25, 1.75, 2.25 s → 5
  const bit = (h) => (c.v(net.nodeOfHole(h)) > 2 ? 1 : 0);
  assert.equal(bit('a42') + 2 * bit('d45') + 4 * bit('c46') + 8 * bit('c43'), 5);
});

test('Wheatstone example: galvanometer nulls when R3 = Rx', () => {
  const g = (R3) => {
    const { state, inst } = exampleState('Wheatstone bridge'); state.parts.find((p) => p.type === 'rbox').props.R = R3;
    const net = buildCircuit(state, inst), c = net.circuit; while (c.t < 1e-3) c.step(1e-5);
    const id = state.parts.find((p) => p.type === 'galvanometer').id; return net.partEls[id].els[0].current(c);
  };
  near(g('1.5k'), 0, 1e-9, 'balanced'); assert.ok(Math.abs(g('1k')) > 1e-4, 'unbalanced');
});

test('three-phase example: two wattmeters sum to 3·Vph²/R', () => {
  const { state, inst } = exampleState('Three-phase star load (two-wattmeter method)'); const net = buildCircuit(state, inst), c = net.circuit;
  const ws = state.parts.filter((p) => p.type === 'wattmeter').map((p) => net.partEls[p.id].els[2]);
  while (c.t < 0.04) c.step(2e-5); ws.forEach((w) => w.read()); while (c.t < 0.14) c.step(2e-5);
  near(ws[0].read().prod + ws[1].read().prod, 3 * (24 / Math.sqrt(3)) ** 2 / 100, 0.06, 'W1 + W2');
});

// ---------- microcontrollers and modules (src/board/mcu.js) ----------
import { holePos } from '../src/board/geometry.js';
import { defaultInstruments } from '../src/sim/netlist.js';

// A bench with parts at holes (pin at the part's origin) and wires; the generator is off.
function mbench(parts, wires = [], instMut) {
  const inst = defaultInstruments(); inst.fg.on = false; instMut?.(inst);
  const state = {
    parts: parts.map(([type, at, props], i) => { const q = holePos(at); return { id: 'p' + i, type, gx: q.gx, gy: q.gy, rot: 0, props: { ...defaultProps(type), ...props } }; }),
    wires: wires.map(([a, b], i) => ({ id: 'w' + i, a, b, color: 'red' })),
  };
  for (const p of state.parts) for (const hh of partPins(p)) assert.ok(hh, `${p.type} has a pin off the board`);
  const net = buildCircuit(state, inst), c = net.circuit;
  return { net, c, check: (i) => net.partEls['p' + i].els.check(), v: (hole) => c.v(net.nodeOfHole(hole)), run: (t, dt = 1e-5) => { while (c.t < t) c.step(dt); } };
}
const texts = (r) => r.checks.map((e) => e[1]).join(' | ');

test('LDO: regulates, drops out at Vin − drop, never sinks current back into its input', () => {
  const mk = (vin, hold) => {
    const c = new Circuit(), a = c.newNode(), o = c.newNode();
    c.add(new E.NortonSource(a, 0, 0.01, () => vin));
    const reg = c.add(new E.LDO(a, o, 0, { v: 5, drop: 1, imax: 1 }));
    if (hold) c.add(new E.NortonSource(o, 0, 10, () => hold)); else c.add(new E.Resistor(o, 0, 100));
    c.finalize(); for (let k = 0; k < 100; k++) c.step(1e-4);
    return { c, a, o, reg };
  };
  const r = mk(9); near(r.c.v(r.o), 5, 0.06, '9 V in → 5 V'); near(r.reg.i, 0.05, 0.001, '50 mA into 100 Ω');
  const d = mk(5.5); near(d.c.v(d.o), 4.5, 0.08, 'dropout: 5.5 − 1 V');
  const b = mk(0, 5); assert.ok(Math.abs(b.reg.i) < 1e-6, 'no reverse current'); near(b.c.v(b.o), 5, 0.01, 'output held by the other source');
});

test('PinDrive: Thevenin source f·Vrail behind R, current drawn from the rail', () => {
  const c = new Circuit(), rail = c.newNode(), pin = c.newNode();
  c.add(new E.NortonSource(rail, 0, 1e-3, () => 5));
  const d = c.add(new E.PinDrive(rail, pin, 0, 25, () => 1)); c.add(new E.Resistor(pin, 0, 475));
  c.finalize(); c.step(1e-5);
  near(c.v(pin), 4.75, 0.002, '5 V · 475 / 500'); near(d.current(c), 0.01, 1e-4, '10 mA sourced');
});

test('Nano-type on USB: test pin HIGH into 330 Ω gives V5·330/(330 + 25 Ω), check passes', () => {
  // Nano at c10: D13 = c10, GND = c23, 5V = c21. Resistor a6–a10, its far end wired to GND.
  const b = mbench([['mcuNano', 'c10', { testPin: 'D13', pattern: 'HIGH' }], ['resistor', 'a6', { R: '330' }]], [['b6', 'a23']]);
  b.run(2e-3);
  const v5 = b.v('a21') - b.v('a23'), vd = b.v('a10') - b.v('a23');
  assert.ok(v5 > 4.8 && v5 < 5.05, `5 V rail after the USB diode: ${v5}`);
  near(vd, v5 * 330 / 355, 0.02, 'D13');
  const r = b.check(0); assert.equal(r.lvl, 'ok', texts(r)); assert.ok(r.on);
});

test('3.3 V board: 5 V on a GPIO is flagged; the 5 V rail is not', () => {
  // 30-pin ESP32 at a10: VIN a10, GND a11, D13 a12. Bench +5 V onto D13, its ground to GND.
  const b = mbench([['mcuEsp32d', 'a10']], [['5V+', 'b12'], ['5V-', 'b11']]);
  b.run(1e-3);
  const r = b.check(0); assert.equal(r.lvl, 'bad'); assert.match(texts(r), /D13 at 5\.0\d V.*3\.3 V pin/);
  assert.doesNotMatch(texts(r), /VIN at/);
});

test('ultrasonic ranger: Echo stays high 58 µs per cm after a Trig pulse', () => {
  // Nano test pin D2 (g20) blinks at 10 Hz into Trig; the ranger runs from the Nano's 5V pin.
  const b = mbench([['mcuNano', 'c10', { testPin: 'D2', pattern: 'Blink 10 Hz' }], ['modSonar', 'a40', { cm: 20 }]],
    [['b21', 'b40'], ['h20', 'b41'], ['b23', 'b43']]);
  let high = 0; const dt = 2e-6;
  while (b.c.t < 0.06) { b.c.step(dt); if (b.v('b42') - b.v('b43') > 2.5) high += dt; }
  near(high, 20 * 58e-6, 1e-5, 'echo width');
});

test('40-pin SBC fed 4.5 V on its 5 V pins reports under-voltage', () => {
  const b = mbench([['sbc40', 'e10', { usb: false }]], [['P1+', 'a10'], ['P1-', 'a12']], (inst) => { inst.psu.ch1.v = 4.5; inst.psu.ch1.i = 3; });
  b.run(2e-3);
  const r = b.check(0); assert.equal(r.lvl, 'warn'); assert.match(texts(r), /Under-voltage/);
  near(b.v('j11') - b.v('a12'), 3.3, 0.06, '3V3 pin (pin 1) still regulated');
});

test('level shifter: LV1 high → HV1 at HV; LV1 grounded → HV1 pulled low through the MOSFET', () => {
  // Shifter at c30: HV1 c30, HV c32, GND c33 (top); LV1 g30, LV g32, GND g33 (bottom).
  const wires = [['5V+', 'a32'], ['5V-', 'a33'], ['P1+', 'j32'], ['P1-', 'j33']];
  const set = (inst) => { inst.psu.ch1.v = 3.3; };
  const hi = mbench([['modShifter', 'c30']], wires, set); hi.run(1e-3);
  near(hi.v('a30') - hi.v('a33'), 5, 0.01, 'HV1 idle'); near(hi.v('j30') - hi.v('j33'), 3.3, 0.01, 'LV1 idle');
  const lo = mbench([['modShifter', 'c30']], [...wires, ['j30', 'i33']], set); lo.run(1e-3);
  assert.ok(lo.v('a30') - lo.v('a33') < 0.3, `HV1 follows LV1 low: ${lo.v('a30') - lo.v('a33')}`);
});

test('relay module (active LOW): IN to GND closes COM–NO', () => {
  // Relay at a40: VCC a40, GND a41, IN a42, NO a44, COM a45, NC a46. COM fed from +5 V, 10 kΩ from NO to GND.
  const wires = [['5V+', 'b40'], ['5V-', 'b41'], ['c45', 'c40'], ['e48', 'e41']];
  const on = mbench([['modRelay', 'a40'], ['resistor', 'd44', { R: '10k' }]], [...wires, ['b42', 'c41']]); on.run(2e-3);
  near(on.v('b44') - on.v('b41'), 5, 0.01, 'NO energised'); assert.match(texts(on.check(0)), /energised/);
  const off = mbench([['modRelay', 'a40'], ['resistor', 'd44', { R: '10k' }]], wires); off.run(2e-3);
  assert.ok(off.v('b44') - off.v('b41') < 0.01, 'NO open when IN is high');
});

test('ACS712-type: OUT = VCC/2 + 185 mV/A × current through IP+ → IP−', () => {
  // ACS at a50: IP+ a50, IP− a51, VCC a53, OUT a54, GND a55. 1 V across 1 Ω + 1.2 mΩ shunt.
  const b = mbench([['modAcs712', 'a50'], ['resistor', 'h20', { R: '1' }]],
    [['P1+', 'b50'], ['b51', 'g20'], ['i24', 'P1-'], ['5V+', 'b53'], ['5V-', 'b55']], (inst) => { inst.psu.ch1.v = 1; inst.psu.ch1.i = 3; });
  b.run(1e-3);
  const I = 1 / 1.0012;
  near(b.v('b54') - b.v('b55'), 2.5 + 0.185 * I, 0.003, 'OUT');
});

test('every microcontroller and module builds, simulates and reports a check', () => {
  const types = Object.keys(PARTS).filter((t) => PARTS[t].checks);
  assert.ok(types.length >= 50, `${types.length} parts`);
  for (const t of types) {
    const pins = PARTS[t].pins, span = Math.max(...pins.map((q) => q.dy));
    const at = span ? 'abcde'[Math.max(3, 10 - span) - 3] + '2' : 'a2';
    const b = mbench([[t, at]]); b.run(1e-3, 2e-5);
    for (let k = 0; k < b.c.x.length; k++) assert.ok(isFinite(b.c.x[k]), `${t}: unknown ${k} is ${b.c.x[k]}`);
    const r = b.check(0); assert.ok(Array.isArray(r.checks) && r.checks.length, `${t}: no check`);
    if (PARTS[t].props.some((q) => q.key === 'usb')) assert.ok(r.on, `${t} should run from USB: ${texts(r)}`);
  }
});

// ---- microcontroller and module examples ----
function exBench(name) {
  const { state, inst } = exampleState(name), net = buildCircuit(state, inst), c = net.circuit;
  const V = (h) => c.v(net.nodeOfHole(h)), jack = (j) => state.wires.find((w) => w.a === j).b;
  const check = (type) => net.partEls[state.parts.find((p) => p.type === type).id].els.check();
  return { c, V, jack, check, run: (t, dt = 2e-4) => { while (c.t < t) c.step(dt); } };
}

test('PinDrive at a fractional level draws only its load current from the rail', () => {
  const c = new Circuit(), rail = c.newNode(), pin = c.newNode();
  const src = c.add(new E.NortonSource(rail, 0, 1, () => 5)); // 1 Ω source: any idle current would sag the rail
  c.add(new E.PinDrive(rail, pin, 0, 1, () => 0.05)); c.add(new E.Resistor(pin, 0, 1e6));
  c.finalize(); for (let k = 0; k < 5; k++) c.step(1e-5);
  near(c.v(pin), 0.25, 1e-3, '0.05 × 5 V'); near(c.v(rail), 5, 1e-3, 'rail not loaded');
});

test('examples: LM35 reads 10 mV/°C, ACS712 reads 2.5 V + 0.185 V/A, Nano rail undisturbed', () => {
  const t = exBench('Temperature sensor (LM35-type) on A0'); t.run(0.05);
  near(t.V(t.jack('DV')) - t.V(t.jack('DC')), 0.25, 0.002, 'LM35 at 25 °C');
  near(t.V('b21') - t.V('b23'), 4.96, 0.03, 'Nano 5 V'); assert.equal(t.check('modLm35').lvl, 'ok');
  const a = exBench('Current sensor (ACS712-type) on a lamp'); a.run(0.05);
  const out = a.V(a.jack('DV')) - a.V(a.jack('DC'));
  assert.ok(out > 2.55 && out < 2.6, `OUT ${out}: a 5 W lamp at 12 V draws ~0.42 A → 2.5 + 0.077 V`); assert.equal(a.check('modAcs712').lvl, 'ok');
});

test('examples: LED without a resistor is flagged; the 1k/2k divider keeps a 5 V echo at 3.3 V', () => {
  const m = exBench('Mistake: LED without a series resistor'); m.run(0.01);
  const r = m.check('mcuNano'); assert.equal(r.lvl, 'bad'); assert.match(r.checks[0][1], /D13 sourcing .* absolute maximum/);
  const d = exBench('5 V sensor into a 3.3 V board (divider)');
  let hi = 0; while (d.c.t < 0.12) { d.c.step(5e-6); hi = Math.max(hi, d.V('e46')); }
  near(hi, d.V('a10') * 2 / 3, 0.15, 'divided echo'); assert.equal(d.check('mcuEsp32d').lvl, 'ok');
});

test('smart irrigation example: soil 2.9 − 1.5·m on D34, DHT11 runs from 3V3, D26 LOW runs the pump, every check passes', () => {
  const t = exBench('Smart irrigation: one zone (ESP32)');
  t.run(0.25, 1e-3); // D26 HIGH: relay off, pump still
  near(t.V('b30') - t.V('a11'), 2.9 - 1.5 * 0.3, 0.03, 'soil AOUT at 30 % moisture');
  near(t.V('f28') - t.V('f30'), 3.3, 0.05, 'DHT11 supply from 3V3');
  for (const type of ['mcuEsp32d', 'modSoil', 'modRelay', 'modDht', 'modOled']) assert.equal(t.check(type).lvl, 'ok', `${type}: ${JSON.stringify(t.check(type).checks)}`);
  const vOff = t.V('f48') - t.V('f51');
  t.run(0.75, 1e-3); // D26 LOW: relay on, pump runs
  assert.ok(t.V('a16') - t.V('a11') < 0.5, 'D26 low');
  assert.ok(Math.abs(vOff) < 0.1 && t.V('f48') - t.V('f51') > 4.5, `pump volts off ${vOff}, on ${t.V('f48') - t.V('f51')}`);
  assert.equal(t.check('modRelay').lvl, 'ok');
});

test('isolated relay contacts are not flagged against the module GND when the load supply floats', () => {
  const t = exBench('Relay module switches a 12 V lamp');
  let worst = 'ok';
  while (t.c.t < 1.6) { t.c.step(2e-4); const l = t.check('modRelay').lvl; if (l === 'bad' || (l === 'warn' && worst !== 'bad')) worst = l; }
  assert.equal(worst, 'ok', texts(t.check('modRelay')));
});

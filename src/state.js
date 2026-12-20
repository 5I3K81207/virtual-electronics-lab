// Board state helpers: build state from examples, deep-merge instrument overrides.
import { EXAMPLES } from './examples.js';
import { holePos } from './board/geometry.js';
import { defaultProps } from './board/parts.js';
import { defaultInstruments } from './sim/netlist.js';

let uid = 1;
export const newId = (p) => p + (uid++) + '_' + Math.random().toString(36).slice(2, 6);

export function exampleState(name) {
  const ex = EXAMPLES[name];
  const parts = ex.parts.map((p) => {
    const pos = holePos(p.at);
    if (!pos) throw new Error(`Example "${name}": bad hole ${p.at}`);
    return { id: newId('p'), type: p.type, gx: pos.gx, gy: pos.gy, rot: p.rot || 0, props: { ...defaultProps(p.type), ...p.props } };
  });
  const wires = ex.wires.map((w) => ({ id: newId('w'), a: w.a, b: w.b, color: w.color || 'red' }));
  const inst = defaultInstruments();
  const o = ex.inst || {};
  if (o.fg) Object.assign(inst.fg, o.fg);
  if (o.psu) { if (o.psu.ch1) Object.assign(inst.psu.ch1, o.psu.ch1); if (o.psu.ch2) Object.assign(inst.psu.ch2, o.psu.ch2); if (o.psu.mode) inst.psu.mode = o.psu.mode; }
  if (o.scope) {
    if (o.scope.tdiv) inst.scope.tdiv = o.scope.tdiv;
    if (o.scope.vdiv) o.scope.vdiv.forEach((v, i) => (inst.scope.ch[i].vdiv = v));
    if (o.scope.trig) Object.assign(inst.scope.trig, o.scope.trig);
    if (o.scope.hmode) inst.scope.hmode = o.scope.hmode;
  }
  if (o.dmm) Object.assign(inst.dmm, o.dmm);
  return { state: { parts, wires }, inst, note: ex.note || '' };
}

// Advanced settings: display, simulation and startup preferences. Saved in localStorage, separate from the circuit.
// The panel opens from the gear tile at the right end of the parts dock.
import { h, knob, toggleBtn, segmented } from './widgets.js';
import { formatValue } from '../sim/units.js';

export const DEFAULTS = {
  // display
  rollSlowmo: true,     // roll mode slows the simulation so the trace scrolls at the roll speed
  rollSamples: 2000,    // simulation steps per screen while rolling
  sweepSamples: 500,    // … in sweep mode
  afterglow: 150,       // ms of phosphor afterglow behind a changing trace
  traceWidth: 1.5,      // px
  traceGlow: true,
  liveSweep: 0.12,      // s of real time per screen above which a sweep draws across the screen live
  autoRoll: 0.1,        // s/div from which Auto trigger rolls in sweep mode
  readoutHz: 5,         // meters, LEDs, pin voltages and the status bar refresh this many times a second
  // simulation
  frameBudget: 10,      // ms of simulation per animation frame
  maxSteps: 6000,       // steps per frame, at most
  maxIter: 60,          // Newton iterations per step
  abstol: 1e-6,
  reltol: 1e-4,
  maxHalvings: 4,
  acHz: 10,             // scope AC coupling corner
  buffer: 65536,        // capture memory, samples per channel
  // startup and status
  startup: 'blank',     // 'blank' | 'last'
  perf: false,          // frame rate and steps per frame in the status bar
};

export function loadSettings(key) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch { /* ignore */ }
  const out = { ...DEFAULTS };
  for (const k in DEFAULTS) if (typeof saved[k] === typeof DEFAULTS[k]) out[k] = saved[k];
  return out;
}

const ROLLS = [0.5, 1, 2, 5, 10, 20];
const fmtSamples = (v) => (v >= 1024 && v % 1024 === 0 ? v / 1024 + 'k' : String(v));

// Rows: [kind, key, label, hint, options]. kind: knob | toggle | seg. `apply` runs after a change.
function rows(app) {
  const S = app.inst.scope;
  return [
    ['Display', [
      ['knob', null, 'Roll speed', 'How fast the trace scrolls in Roll mode. Same as the scope\'s Speed knob.',
        { list: ROLLS, get: () => S.roll, set: (v) => { S.roll = v; app.scope.refresh(); app.save(); }, fmt: (v) => v + ' div/s' }],
      ['toggle', 'rollSlowmo', 'Slow motion', 'Roll mode slows the whole simulation so fast signals scroll at the roll speed. Off: always real time, and fast signals blur.'],
      ['knob', 'rollSamples', 'Roll resolution', 'Simulation steps per screen while rolling. More is smoother and more exact, and costs more time.',
        { list: [500, 1000, 2000, 5000, 10000, 20000], fmt: (v) => fmtSamples(v) + ' /screen' }],
      ['knob', 'sweepSamples', 'Sweep resolution', 'Simulation steps per screen in Sweep mode (the generator may ask for more).',
        { list: [200, 500, 1000, 2000, 5000, 10000], fmt: (v) => fmtSamples(v) + ' /screen' }],
      ['knob', 'afterglow', 'Afterglow', 'How long earlier screens fade behind a changing trace, like phosphor. 0 turns it off.',
        { min: 0, max: 1000, step: 10, fmt: (v) => v + ' ms' }],
      ['knob', 'traceWidth', 'Trace width', 'Line width of the scope traces.', { min: 0.5, max: 4, step: 0.25, fmt: (v) => v + ' px' }],
      ['toggle', 'traceGlow', 'Trace glow', 'Soft bloom around the traces and the beam dot.'],
      ['knob', 'liveSweep', 'Live sweep from', 'In Sweep mode, a screen that takes longer than this in real time draws across with a beam dot. Shorter screens show whole.',
        { list: [0.03, 0.06, 0.12, 0.25, 0.5, 1], unit: 's' }],
      ['knob', 'autoRoll', 'Auto roll from', 'In Sweep mode with Auto trigger, the scope rolls at this time/div and slower.',
        { list: [0.02, 0.05, 0.1, 0.2, 0.5, 1], fmt: (v) => formatValue(v, 's') + '/div' }],
      ['knob', 'readoutHz', 'Readout rate', 'Refresh rate of the meters, LEDs, pin voltages and status bar.', { min: 1, max: 30, step: 1, fmt: (v) => v + ' Hz' }],
    ]],
    ['Simulation', [
      ['knob', 'frameBudget', 'Frame budget', 'Time the simulation may take per animation frame. A heavy circuit that needs more falls behind real time.',
        { min: 2, max: 30, step: 1, fmt: (v) => v + ' ms' }],
      ['knob', 'maxSteps', 'Steps / frame', 'Upper limit on simulation steps per frame.',
        { list: [1000, 2000, 6000, 10000, 20000, 50000], fmt: fmtSamples }],
      ['knob', 'maxIter', 'Newton iterations', 'Iterations per step for nonlinear parts (diodes, transistors) before the step is halved.',
        { list: [10, 20, 40, 60, 100, 200], fmt: String }],
      ['knob', 'abstol', 'Abs. tolerance', 'Newton has converged when every voltage and current changes by less than this plus the relative tolerance.',
        { list: [1e-9, 1e-8, 1e-7, 1e-6, 1e-5, 1e-4, 1e-3], fmt: (v) => v.toExponential(0) }],
      ['knob', 'reltol', 'Rel. tolerance', 'Relative part of the convergence test.',
        { list: [1e-6, 1e-5, 1e-4, 1e-3, 1e-2], fmt: (v) => v.toExponential(0) }],
      ['knob', 'maxHalvings', 'Step halvings', 'A step that will not converge is split in half up to this many times, then accepted as it is (counted as a retry).',
        { min: 0, max: 8, step: 1, fmt: String }],
      ['knob', 'acHz', 'AC coupling', 'Corner frequency of the scope\'s AC input coupling. Lower keeps slow signals flatter.',
        { list: [1, 2, 5, 10, 20, 50, 100], unit: 'Hz' }],
      ['knob', 'buffer', 'Capture memory', 'Samples kept per channel. Changing it clears the screen.',
        { list: [16384, 65536, 262144, 1048576], fmt: (v) => fmtSamples(v) + ' pts' }],
    ]],
    ['Startup & status', [
      ['seg', 'startup', 'On startup', 'What the page opens with.', [['blank', 'Blank board'], ['last', 'Last session']]],
      ['toggle', 'perf', 'Performance', 'Show frame rate, steps per frame and frame time in the status bar.'],
    ]],
  ];
}

export class SettingsPanel {
  constructor(app, store) {
    this.app = app; this.store = store;
    this.el = h('div', { id: 'adv', hidden: '', role: 'dialog', 'aria-label': 'Advanced settings' });
    document.body.append(this.el);
    this.render();
    // capture phase: knobs stop their key events from bubbling
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.el.hidden) { e.stopPropagation(); this.close(); } }, true);
    document.addEventListener('pointerdown', (e) => { if (!this.el.hidden && !this.el.contains(e.target) && !this.anchor?.contains(e.target)) this.close(); });
    window.addEventListener('resize', () => this.place());
  }
  get cfg() { return this.app.cfg; }
  set(key, v) { this.cfg[key] = v; localStorage.setItem(this.store, JSON.stringify(this.cfg)); this.app.applySettings(key); }

  render() {
    this.ctrls = [];
    const keep = (c) => (this.ctrls.push(c), c);
    const body = rows(this.app).map(([title, list]) => h('section', {},
      h('div', { class: 'adv-sect' }, title),
      ...list.map(([kind, key, label, hint, o]) => {
        let ctl;
        if (kind === 'knob') {
          ctl = keep(knob({ label, get: () => this.cfg[key], set: (v) => this.set(key, v), def: key ? DEFAULTS[key] : 2, ...o }));
          ctl.classList.add('row');
        } else if (kind === 'toggle') ctl = keep(toggleBtn(label, () => this.cfg[key], (v) => this.set(key, v), true));
        else ctl = h('div', { class: 'adv-seg' }, h('span', { class: 'klbl' }, label), keep(segmented(o, () => this.cfg[key], (v) => this.set(key, v))));
        return h('div', { class: 'adv-row' }, ctl, h('p', {}, hint));
      })));
    const reset = h('button', { title: 'Put every setting back to its default', onclick: () => {
      const keys = Object.keys(DEFAULTS).filter((k) => this.cfg[k] !== DEFAULTS[k]);
      Object.assign(this.cfg, DEFAULTS); localStorage.removeItem(this.store);
      keys.forEach((k) => this.app.applySettings(k)); this.refresh();
      this.app.toast(keys.length ? 'Advanced settings are back to their defaults.' : 'All settings are already at their defaults.');
    } }, 'Reset');
    const x = h('button', { class: 'icon flat', title: 'Close (Esc)', 'aria-label': 'Close', onclick: () => this.close() });
    x.innerHTML = '<svg viewBox="0 0 16 16"><path d="M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5"/></svg>';
    this.el.replaceChildren(h('header', {}, h('h3', {}, 'Advanced settings'), h('div', { class: 'group' }, reset), x), h('div', { class: 'adv-b' }, ...body));
  }
  refresh() { this.ctrls.forEach((c) => c.refresh?.()); }

  toggle(anchor) { if (this.el.hidden) this.open(anchor); else this.close(); }
  open(anchor) {
    this.anchor = anchor; this.refresh();
    this.el.hidden = false; anchor?.classList.add('open'); this.place();
  }
  close() { this.el.hidden = true; this.anchor?.classList.remove('open'); }
  place() { // above the gear tile, kept on screen, like a dock stack
    if (this.el.hidden || !this.anchor) return;
    const ir = this.anchor.getBoundingClientRect(), top = this.anchor.closest('#dock').getBoundingClientRect().top;
    this.el.style.maxHeight = Math.max(200, Math.min(640, top - 60)) + 'px';
    const w = this.el.offsetWidth, cx = ir.left + ir.width / 2;
    this.el.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, cx - w / 2)) + 'px';
    this.el.style.bottom = window.innerHeight - top + 10 + 'px';
  }
}

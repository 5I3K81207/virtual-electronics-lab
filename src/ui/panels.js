// Function generator, DC power supply and multimeter front panels.
import { h, toggleBtn, segmented, knob, selector, waveIcon, cardHeader } from './widgets.js';
import { formatValue } from '../sim/units.js';

export function buildFG(root, app) {
  const fg = app.inst.fg, R = [];
  const keep = (w) => (R.push(w), w);
  const refresh = () => R.forEach((r) => r.refresh && r.refresh());
  const waves = [['sine', 'Sine'], ['square', 'Square'], ['triangle', 'Triangle'], ['ramp', 'Ramp'], ['pulse', 'Pulse'], ['dc', 'DC']];
  root.title = '50 Ω output resistance. The generator GND is earthed.';
  root.append(
    cardHeader('Function generator', keep(toggleBtn('Output', () => fg.on, (v) => (fg.on = v), true))),
    keep(segmented(waves.map(([k, t]) => [k, waveIcon(k), t]), () => fg.wave, (v) => (fg.wave = v))),
    h('div', { class: 'knobs grid3' },
      keep(knob({ label: 'Frequency', min: 0.01, max: 10e6, log: true, def: 1000, unit: 'Hz', digits: 6, get: () => fg.freq, set: (v) => (fg.freq = v) })),
      keep(knob({ label: 'Amplitude', min: 0.001, max: 20, log: true, def: 1, unit: 'Vpp', get: () => fg.vpp, set: (v) => (fg.vpp = v) })),
      keep(knob({ label: 'Offset', min: -10, max: 10, step: 0.01, def: 0, bipolar: true, unit: 'V', get: () => fg.offset, set: (v) => (fg.offset = v) })),
      keep(knob({ label: 'Duty', min: 1, max: 99, step: 1, def: 50, fmt: (v) => v.toFixed(0) + ' %', get: () => fg.duty, set: (v) => (fg.duty = v), enabled: () => fg.wave === 'square' || fg.wave === 'pulse' })),
      keep(knob({ label: 'Phase', min: -180, max: 180, step: 1, def: 0, bipolar: true, fmt: (v) => v.toFixed(0) + '°', get: () => fg.phase, set: (v) => (fg.phase = v) })),
      h('div', { class: 'knob' }, h('span', { class: 'klbl' }, 'Load'),
        keep(segmented([['HighZ', 'High-Z', 'The set amplitude appears on an open circuit'], ['50', '50 Ω', 'The set amplitude appears across a 50 Ω load']], () => fg.load, (v) => (fg.load = v), { vertical: true })))));
  root.addEventListener('ctl', refresh);
  refresh();
  return { refresh };
}

export function buildPSU(root, app) {
  const ps = app.inst.psu, R = [];
  const keep = (w) => (R.push(w), w);
  const disp = {};
  const ch = (k, label) => {
    const s = ps[k];
    disp[k] = { v: h('div', { class: 'ro' }, '0.00 V'), i: h('div', { class: 'ro small' }, '0.000 A'),
      cv: h('span', { class: 'lamp', title: 'Constant voltage' }), cc: h('span', { class: 'lamp', title: 'Constant current (limiting)' }) };
    return h('div', { class: 'psch' },
      h('div', { class: 'blk-h' }, h('span', { class: 'blk-t' }, label), h('span', { class: 'lamps' }, disp[k].cv, 'CV', disp[k].cc, 'CC')),
      disp[k].v, disp[k].i,
      h('div', { class: 'knobs' },
        keep(knob({ label: 'Voltage', min: 0, max: 30, step: 0.01, unit: 'V', get: () => s.v, set: (v) => (s.v = v) })),
        keep(knob({ label: 'Current', min: 0.001, max: 3, step: 0.001, unit: 'A', get: () => s.i, set: (v) => (s.i = v) }))));
  };
  // fixed rails: live current and a lamp (green = regulating, red = current-limited)
  const FIXED = [['v5', '+5 V', '3 A'], ['p15', '+15 V', '1 A'], ['n15', '−15 V', '1 A']];
  const fixed = {};
  const fixedRows = FIXED.map(([k, label, max]) => {
    fixed[k] = { i: h('span', { class: 'fxi' }, '0.000 A'), lamp: h('span', { class: 'lamp' }) };
    return h('div', { class: 'fxrow' }, fixed[k].lamp, h('span', {}, label), h('span', { class: 'muted' }, max + ' max'), fixed[k].i);
  });
  root.append(
    cardHeader('DC power supply', keep(toggleBtn('Output', () => ps.on, (v) => (ps.on = v), true))),
    h('div', { class: 'psuch' }, ch('ch1', 'CH1'), ch('ch2', 'CH2')),
    h('div', { class: 'psfixed', title: 'Fixed outputs on the jack panel: +5V / 5V GND and +15V / COM / −15V. They switch with Output.' },
      h('div', { class: 'blk-t' }, 'Fixed outputs'), ...fixedRows),
    h('div', { class: 'psfoot' },
      keep(segmented([['indep', 'Independent'], ['series', 'Series ±', 'CH1− joins CH2+ inside and CH2 tracks CH1, giving a ±V supply']], () => ps.mode, (v) => { ps.mode = v; app.rebuild(); }))));
  root.title = 'Two 0–30 V / 3 A channels, plus fixed +5 V / 3 A and ±15 V / 1 A. Outputs float: link − or COM to EARTH.';
  const refresh = () => R.forEach((r) => r.refresh && r.refresh());
  root.addEventListener('ctl', refresh);
  const update = () => {
    const sup = app.net && app.net.supplies; if (!sup) return;
    for (const k of ['ch1', 'ch2']) {
      const s = sup[k], d = disp[k], n = Math.max(1, s.n);
      const v = s.sumV / n, i = s.sumI / n; s.sumV = s.sumI = 0; s.n = 0;
      d.v.textContent = (ps.on ? v : 0).toFixed(2) + ' V';
      d.i.textContent = (ps.on ? Math.max(0, i) : 0).toFixed(3) + ' A';
      d.cv.className = 'lamp' + (ps.on && s.mode === 'CV' ? ' cv' : '');
      d.cc.className = 'lamp' + (ps.on && s.mode === 'CC' ? ' cc' : '');
    }
    for (const [k] of FIXED) {
      const s = sup[k], f = fixed[k]; if (!s) continue;
      const i = s.sumI / Math.max(1, s.n); s.sumV = s.sumI = 0; s.n = 0;
      f.i.textContent = (ps.on ? Math.max(0, i) : 0).toFixed(3) + ' A';
      f.lamp.className = 'lamp' + (!ps.on ? '' : s.mode === 'CC' ? ' cc' : ' cv');
    }
  };
  refresh();
  return { refresh, update };
}

const DMM_MODES = [['DCV', 'V⎓', 'DC volts'], ['ACV', 'V∿', 'AC volts (true RMS)'], ['DCA', 'mA⎓', 'DC current, in series'], ['ACA', 'mA∿', 'AC current, in series'],
  ['OHM', 'Ω', 'Resistance (autorange), circuit unpowered'], ['DIODE', '→|', 'Diode test'], ['CONT', '•))', 'Continuity beeper']];
const RANGES = [100, 1e3, 1e4, 1e5, 1e6, 1e7];

export function buildDMM(root, app) {
  const d = app.inst.dmm;
  const lcd = h('div', { class: 'ro big' }, '---');
  const sub = h('div', { class: 'foot' });
  const modes = selector({ options: DMM_MODES, get: () => d.mode, set: (v) => { d.mode = v; app.rebuild(); refresh(); } });
  const fuse = h('button', { class: 'danger fusebtn', onclick: () => { d.fuseOk = true; app.rebuild(); refresh(); } }, 'Replace fuse');
  root.title = 'V, Ω, diode and continuity: VΩ and COM jacks, in parallel. Current: mA and COM, in series (0.1 Ω shunt, 400 mA fuse).';
  const modeName = h('div', { class: 'foot' });
  root.append(cardHeader('Multimeter'), h('div', { class: 'dmm-l' }, lcd, modeName, sub, fuse), modes);
  const refresh = () => { modes.refresh(); fuse.hidden = d.fuseOk; modeName.textContent = DMM_MODES.find((m) => m[0] === d.mode)?.[2] || ''; };
  const update = () => {
    const rec = app.recorder; if (!app.net || rec.len < 2) return;
    // average over the most recent 0.2 s of simulated time (or whatever the buffer holds)
    const tEnd = rec.tEnd; let n = 0, sum = 0, sq = 0;
    for (let k = rec.len - 1; k >= 0; k--) { const i = rec.idx(k); if (tEnd - rec.t[i] > 0.2) break; const v = rec.m[i]; sum += v; sq += v * v; n++; }
    if (!n) return;
    const mean = sum / n, acrms = Math.sqrt(Math.max(0, sq / n - mean * mean));
    let text = '', note = '';
    const m = d.mode;
    if ((m === 'DCA' || m === 'ACA') && d.fuseOk && Math.abs(mean) + acrms > 0.4) { d.fuseOk = false; app.rebuild(); refresh(); app.toast('Multimeter fuse blown: the mA input was put across a voltage. Use VΩ for voltage; current goes in series.'); return; }
    if (m === 'DCV') text = formatValue(mean, 'V', 4);
    else if (m === 'ACV') { text = formatValue(acrms, 'V', 4); note = 'True RMS of the AC component'; }
    else if (m === 'DCA') text = d.fuseOk ? formatValue(mean, 'A', 4) : 'FUSE';
    else if (m === 'ACA') text = d.fuseOk ? formatValue(acrms, 'A', 4) : 'FUSE';
    else if (m === 'OHM' || m === 'CONT') {
      const Vt = 2, R = d.range, v = mean;
      const rx = v >= Vt * 0.999 ? Infinity : (v * R) / (Vt - v);
      if (m === 'OHM') { // autorange
        const want = RANGES.reduce((b, r) => (Math.abs(Math.log(r / rx)) < Math.abs(Math.log(b / rx)) ? r : b), RANGES[0]);
        if (isFinite(rx) && want !== d.range) { d.range = want; app.net.dmm.setRange?.(want); }
        if (!isFinite(rx) && d.range !== 1e7) { d.range = 1e7; app.net.dmm.setRange?.(1e7); }
      }
      if (m === 'CONT') { d.range = 100; app.net.dmm.setRange?.(100); }
      text = rx > 40e6 || rx < 0 ? 'OL' : formatValue(rx, 'Ω', 4);
      if (m === 'CONT') note = rx < 30 ? 'Continuity (beep)' : 'Open';
      if (Math.abs(acrms) > 0.01) note = 'Unstable: measure resistance with the circuit unpowered';
    } else if (m === 'DIODE') { text = mean > 2 ? 'OL' : formatValue(mean, 'V', 4); note = 'Test current ≈ 1 mA'; }
    lcd.textContent = text; sub.textContent = note || '';
  };
  refresh();
  return { refresh, update };
}

// 2-channel digital storage oscilloscope front panel + screen.
import { h, toggleBtn, segmented, knob, cardHeader } from './widgets.js';
import { formatValue, seq125 } from '../sim/units.js';

const VDIVS = seq125(1e-3, 100);
const TDIVS = seq125(1e-7, 1);
const DIV = 36, NX = 10, NY = 8, W = DIV * NX, H = DIV * NY;
const COL = ['#f2d94e', '#4ed6f2'], MATH = '#c9a3ff', CURSOR = '#e5e7eb';
const GRID = '#24262b', TICK = '#3a3d44';

export class Scope {
  constructor(root, app) {
    this.app = app; this.S = app.inst.scope; this.trace = null; this.status = 'AUTO';
    this.canvas = h('canvas', { width: W * devicePixelRatio, height: H * devicePixelRatio, style: `width:${W}px;height:${H}px` });
    this.ctx = this.canvas.getContext('2d'); this.ctx.scale(devicePixelRatio, devicePixelRatio);
    this.meas = h('div', { class: 'meas' });
    this.build(root);
    this.bindCursorDrag();
  }

  build(root) {
    const S = this.S, T = S.trig, R = [];
    const keep = (w) => (R.push(w), w);
    const blk = (head, ...body) => h('div', { class: 'blk' }, h('div', { class: 'blk-h' }, ...head), ...body);
    const chBlock = (k) => {
      const c = S.ch[k];
      return blk([keep(toggleBtn(`CH${k + 1}`, () => c.on, (v) => (c.on = v), COL[k])),
        keep(segmented([['DC', 'DC'], ['AC', 'AC'], ['GND', 'GND']], () => c.coupling, (v) => (c.coupling = v)))],
      h('div', { class: 'knobs' },
        keep(knob({ label: 'Volts/div', list: VDIVS, get: () => c.vdiv, set: (v) => (c.vdiv = v), unit: 'V' })),
        keep(knob({ label: 'Position', min: -4, max: 4, step: 0.1, def: 0, bipolar: true, get: () => c.pos, set: (v) => (c.pos = v), fmt: (v) => v.toFixed(1) + ' div' }))));
    };
    const vsrc = () => S.ch[T.src].vdiv;
    root.append(
      h('div', { class: 'screen' }, cardHeader('Oscilloscope',
          keep(toggleBtn('Run', () => S.run, (v) => (S.run = v), true)),
          h('button', { onclick: () => { S.run = true; T.mode = 'single'; this.armed = true; this.refresh(); }, title: 'Capture one triggered sweep' }, 'Single'),
          h('button', { onclick: () => this.autoset(), title: 'Fit the signals on screen and trigger on them' }, 'Autoset')),
        this.canvas, this.meas),
      h('div', { class: 'ctl' },
        chBlock(0), chBlock(1),
        blk([h('span', { class: 'blk-t' }, 'Horizontal')],
          h('div', { class: 'knobs' },
            keep(knob({ label: 'Time/div', list: TDIVS, get: () => S.tdiv, set: (v) => (S.tdiv = v), unit: 's' })),
            keep(knob({ label: 'Position', min: -5, max: 5, step: 0.1, def: 0, bipolar: true, get: () => S.hpos, set: (v) => (S.hpos = v), fmt: (v) => v.toFixed(1) + ' div' })))),
        blk([h('span', { class: 'blk-t' }, 'Trigger'),
          keep(segmented([['auto', 'Auto', 'Free-runs when there is no trigger'], ['normal', 'Norm', 'Waits for a trigger'], ['single', 'Single', 'One sweep, then stop']], () => T.mode, (v) => { T.mode = v; this.armed = v === 'single'; }))],
          h('div', { class: 'trig' },
            keep(knob({ label: 'Level', min: () => -5 * vsrc(), max: () => 5 * vsrc(), step: () => vsrc() / 25, def: 0, bipolar: true, get: () => T.level, set: (v) => (T.level = v), unit: 'V', digits: 3 })),
            h('div', { class: 'stack' },
              keep(segmented([[0, 'CH1', 'Trigger on channel 1'], [1, 'CH2', 'Trigger on channel 2']], () => T.src, (v) => (T.src = v))),
              keep(segmented([['rise', 'Rise ↑', 'Rising edge'], ['fall', 'Fall ↓', 'Falling edge']], () => T.slope, (v) => (T.slope = v))),
              h('button', { title: 'Set the level to the middle of the signal', onclick: () => this.level50() }, 'Level 50%')))),
        h('div', { class: 'blk wide' },
          h('div', { class: 'seg', title: 'Display' },
            keep(toggleBtn('X-Y', () => S.xy, (v) => (S.xy = v))),
            keep(toggleBtn('A−B', () => S.math, (v) => (S.math = v))),
            keep(toggleBtn('Measure', () => S.measure, (v) => (S.measure = v)))),
          h('div', { class: 'curs' }, h('span', { class: 'blk-t' }, 'Cursors'),
            keep(segmented([['off', 'Off'], ['time', 'T'], ['volt1', 'V1'], ['volt2', 'V2']], () => S.cursor, (v) => (S.cursor = v)))))));
    this.refreshers = R;
    root.addEventListener('ctl', () => this.refresh());
  }
  refresh() { this.refreshers.forEach((r) => r.refresh && r.refresh()); }

  // ---------- acquisition ----------
  acquire() {
    const S = this.S, rec = this.app.recorder;
    if (!S.run || rec.len < 4) { if (!S.run) this.status = 'STOP'; return; }
    const Hs = S.tdiv * NX, pre = (5 + S.hpos) / 10;
    const src = S.trig.src === 0 ? rec.a : rec.b, lvl = S.trig.level, rise = S.trig.slope === 'rise';
    const tEnd = rec.tEnd, tStart = rec.tStart;
    let tt = null;
    for (let k = rec.len - 1; k >= 1; k--) {
      const i = rec.idx(k), j = rec.idx(k - 1), t = rec.t[i];
      if (t + Hs * (1 - pre) > tEnd) continue;
      if (t - Hs * pre < tStart) break;
      const v0 = src[j], v1 = src[i];
      if (rise ? v0 < lvl && v1 >= lvl : v0 > lvl && v1 <= lvl) {
        tt = rec.t[j] + ((lvl - v0) / (v1 - v0 || 1)) * (t - rec.t[j]); break;
      }
    }
    const mode = S.trig.mode;
    if (tt === null) {
      if (mode === 'auto') { if (tEnd - tStart < Hs * 0.2) return; this.capture(Math.max(tStart, tEnd - Hs), Hs, false); this.status = 'AUTO'; }
      else this.status = 'WAIT';
      return;
    }
    if (mode === 'single' && !this.armed) { this.status = 'STOP'; return; }
    this.capture(tt - Hs * pre, Hs, true);
    this.status = "TRIG'D";
    if (mode === 'single') { this.armed = false; S.run = false; this.refresh(); }
  }

  capture(t0, Hs, trig) {
    const rec = this.app.recorder;
    let first = 0; // binary search on time (monotonic)
    let lo = 0, hi = rec.len - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (rec.t[rec.idx(m)] < t0) lo = m + 1; else hi = m; }
    first = Math.max(0, lo - 1);
    const t = [], a = [], b = [];
    for (let k = first; k < rec.len; k++) {
      const i = rec.idx(k), ti = rec.t[i];
      if (ti > t0 + Hs) { t.push(ti - t0); a.push(rec.a[i]); b.push(rec.b[i]); break; }
      t.push(ti - t0); a.push(rec.a[i]); b.push(rec.b[i]);
    }
    this.trace = { t, a, b, Hs, trig };
  }

  // ---------- drawing ----------
  draw() {
    const g = this.ctx, S = this.S;
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#0b0c0e'; g.fillRect(0, 0, W, H);
    g.strokeStyle = GRID; g.lineWidth = 1;
    for (let i = 0; i <= NX; i++) { g.beginPath(); g.moveTo(i * DIV + 0.5, 0); g.lineTo(i * DIV + 0.5, H); g.stroke(); }
    for (let i = 0; i <= NY; i++) { g.beginPath(); g.moveTo(0, i * DIV + 0.5); g.lineTo(W, i * DIV + 0.5); g.stroke(); }
    g.strokeStyle = TICK;
    for (let i = 0; i <= NX * 5; i++) { g.beginPath(); g.moveTo(i * DIV / 5, H / 2 - 3); g.lineTo(i * DIV / 5, H / 2 + 3); g.stroke(); }
    for (let i = 0; i <= NY * 5; i++) { g.beginPath(); g.moveTo(W / 2 - 3, i * DIV / 5); g.lineTo(W / 2 + 3, i * DIV / 5); g.stroke(); }

    const tr = this.trace;
    const yOf = (v, k) => H / 2 - (v / S.ch[k].vdiv + S.ch[k].pos) * DIV;
    if (tr && tr.t.length > 1) {
      if (S.xy) {
        g.fillStyle = COL[0];
        for (let i = 0; i < tr.t.length; i++) {
          const x = W / 2 + (tr.a[i] / S.ch[0].vdiv + S.ch[0].pos) * DIV, y = yOf(tr.b[i], 1);
          g.fillRect(x - 1, y - 1, 2, 2);
        }
      } else {
        const series = [];
        if (S.ch[0].on) series.push([tr.a, 0, COL[0]]);
        if (S.ch[1].on) series.push([tr.b, 1, COL[1]]);
        if (S.math) series.push([tr.a.map((v, i) => v - tr.b[i]), 0, MATH]);
        for (const [arr, k, col] of series) this.plot(tr, arr, (v) => yOf(v, k), col);
      }
    }
    // markers
    g.font = '11px ui-monospace, Menlo, monospace';
    S.ch.forEach((c, k) => { if (!c.on || S.xy) return; const y = yOf(0, k); g.fillStyle = COL[k]; g.fillText(`${k + 1}▶`, 2, Math.max(10, Math.min(H - 2, y + 4))); });
    if (!S.xy) {
      const ty = yOf(S.trig.level, S.trig.src); g.fillStyle = COL[S.trig.src];
      g.fillText('◀T', W - 20, Math.max(10, Math.min(H - 2, ty + 4)));
      const tx = W / 2 + S.hpos * DIV; g.fillStyle = CURSOR; g.fillText('▼', tx - 4, 10);
    }
    this.drawCursors(g);
    // status lines
    g.fillStyle = '#000000b0'; g.fillRect(0, H - 16, W, 16);
    g.fillStyle = this.status === 'STOP' ? '#f26d6d' : '#d4d4d8';
    g.fillText(this.status, 4, 12);
    const cs = S.ch.map((c, k) => (c.on ? `CH${k + 1} ${formatValue(c.vdiv, 'V')}/ ${c.coupling}` : '')).join('   ');
    g.fillStyle = '#a1a1aa';
    g.fillText(`${cs}   ${S.xy ? 'X-Y' : formatValue(S.tdiv, 's') + '/div'}   T: CH${S.trig.src + 1}${S.trig.slope === 'rise' ? '↑' : '↓'} ${formatValue(S.trig.level, 'V')}`, 4, H - 4);
    this.updateMeasurements();
  }

  plot(tr, arr, yOf, col) {
    const g = this.ctx, n = tr.t.length, sx = W / tr.Hs;
    g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath();
    if (n < W * 3) {
      for (let i = 0; i < n; i++) { const x = tr.t[i] * sx, y = yOf(arr[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); }
    } else { // peak-detect decimation: one vertical span per pixel column
      let col = -1, mn = 0, mx = 0, started = false;
      const flush = () => { if (col < 0) return; const y1 = yOf(mn), y2 = yOf(mx); if (!started) { g.moveTo(col, y1); started = true; } else g.lineTo(col, y1); g.lineTo(col, y2); };
      for (let i = 0; i < n; i++) {
        const c = Math.round(tr.t[i] * sx), v = arr[i];
        if (c !== col) { flush(); col = c; mn = mx = v; } else { if (v < mn) mn = v; if (v > mx) mx = v; }
      }
      flush();
    }
    g.stroke();
  }

  drawCursors(g) {
    const S = this.S, C = S.cur;
    if (S.cursor === 'off') return;
    g.setLineDash([4, 4]); g.strokeStyle = CURSOR; g.lineWidth = 1;
    g.fillStyle = CURSOR;
    if (S.cursor === 'time') {
      for (const x of [C.x1, C.x2]) { const px = W / 2 + x * DIV; g.beginPath(); g.moveTo(px, 0); g.lineTo(px, H); g.stroke(); }
      const dt = Math.abs(C.x2 - C.x1) * S.tdiv;
      g.fillText(`ΔT ${formatValue(dt, 's')}   1/ΔT ${formatValue(dt ? 1 / dt : NaN, 'Hz')}`, 60, 12);
    } else {
      const k = S.cursor === 'volt1' ? 0 : 1, c = S.ch[k];
      for (const y of [C.y1, C.y2]) { const py = H / 2 - y * DIV; g.beginPath(); g.moveTo(0, py); g.lineTo(W, py); g.stroke(); }
      const v1 = (C.y1 - c.pos) * c.vdiv, v2 = (C.y2 - c.pos) * c.vdiv;
      g.fillText(`CH${k + 1}  Y1 ${formatValue(v1, 'V')}  Y2 ${formatValue(v2, 'V')}  ΔV ${formatValue(Math.abs(v1 - v2), 'V')}`, 60, 12);
    }
    g.setLineDash([]);
  }

  bindCursorDrag() {
    let which = null;
    const pos = (e) => { const r = this.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    this.canvas.addEventListener('pointerdown', (e) => {
      const S = this.S, C = S.cur; if (S.cursor === 'off') return;
      const [x, y] = pos(e);
      if (S.cursor === 'time') which = Math.abs(W / 2 + C.x1 * DIV - x) < Math.abs(W / 2 + C.x2 * DIV - x) ? 'x1' : 'x2';
      else which = Math.abs(H / 2 - C.y1 * DIV - y) < Math.abs(H / 2 - C.y2 * DIV - y) ? 'y1' : 'y2';
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!which) return; const [x, y] = pos(e), C = this.S.cur;
      if (which[0] === 'x') C[which] = Math.max(-5, Math.min(5, (x - W / 2) / DIV)); else C[which] = Math.max(-4, Math.min(4, (H / 2 - y) / DIV));
    });
    this.canvas.addEventListener('pointerup', () => (which = null));
  }

  // ---------- measurements ----------
  stats(t, arr) {
    let mn = Infinity, mx = -Infinity, sum = 0, sq = 0, n = 0;
    for (let i = 0; i < arr.length; i++) { const v = arr[i]; if (v < mn) mn = v; if (v > mx) mx = v; sum += v; sq += v * v; n++; }
    const pp = mx - mn, mid = (mx + mn) / 2, hy = pp * 0.1;
    let state = arr[0] > mid, crossings = [];
    for (let i = 1; i < arr.length; i++) {
      if (!state && arr[i] > mid + hy) { state = true; crossings.push(t[i]); }
      else if (state && arr[i] < mid - hy) state = false;
    }
    const period = crossings.length >= 2 && pp > 1e-4 ? (crossings[crossings.length - 1] - crossings[0]) / (crossings.length - 1) : NaN;
    return { mn, mx, pp, avg: sum / n, rms: Math.sqrt(sq / n), period };
  }
  updateMeasurements() {
    const S = this.S, tr = this.trace;
    if (!S.measure || !tr || tr.t.length < 2) { this.meas.textContent = ''; return; }
    const f = (v, u) => formatValue(v, u, 3).padStart(9);
    const lines = [];
    S.ch.forEach((c, k) => {
      if (!c.on) return;
      const s = this.stats(tr.t, k ? tr.b : tr.a);
      lines.push(`CH${k + 1}  Vpp${f(s.pp, 'V')}  Avg${f(s.avg, 'V')}  RMS${f(s.rms, 'V')}  Freq${f(1 / s.period, 'Hz')}`);
    });
    this.meas.textContent = lines.join('\n');
  }

  latestStats(k) {
    const rec = this.app.recorder; if (rec.len < 4) return null;
    const t = [], v = [];
    for (let i = 0; i < rec.len; i++) { const j = rec.idx(i); t.push(rec.t[j]); v.push(k ? rec.b[j] : rec.a[j]); }
    return this.stats(t, v);
  }
  autoset() {
    const S = this.S, fg = this.app.inst.fg;
    const st = [this.latestStats(0), this.latestStats(1)];
    st.forEach((s, k) => {
      if (!s) return;
      const need = Math.max(s.pp / 6, Math.max(Math.abs(s.mx), Math.abs(s.mn)) / 3.8, 1e-3);
      S.ch[k].vdiv = VDIVS.find((v) => v >= need) || VDIVS[VDIVS.length - 1];
      S.ch[k].pos = 0; S.ch[k].on = true;
      if (S.ch[k].coupling === 'GND') S.ch[k].coupling = 'DC';
    });
    const best = (st[1]?.pp || 0) > (st[0]?.pp || 0) * 1.5 ? 1 : 0; // trigger on the clearer signal
    let period = st[best] && st[best].period;
    if (!(period > 0) && fg.on && fg.wave !== 'dc') period = 1 / fg.freq;
    S.tdiv = period > 0 ? (TDIVS.find((v) => v * NX >= 2.5 * period) || TDIVS[TDIVS.length - 1]) : 1e-3;
    S.hpos = 0; S.xy = false;
    S.trig.src = best; S.trig.mode = 'auto'; S.trig.slope = 'rise';
    S.trig.level = st[best] ? parseFloat(((st[best].mx + st[best].mn) / 2).toPrecision(3)) : 0;
    S.run = true;
    this.refresh();
  }
  level50() {
    const s = this.latestStats(this.S.trig.src);
    if (s) this.S.trig.level = parseFloat(((s.mx + s.mn) / 2).toPrecision(3));
    this.refresh();
  }
}

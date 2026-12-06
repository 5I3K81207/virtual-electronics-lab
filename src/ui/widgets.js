// DOM helpers for instrument front panels: buttons, segmented choices, rotary knobs and the selector switch.
import { parseValue, formatValue } from '../sim/units.js';

// Every control fires a bubbling 'ctl' event after it changes a setting, so a panel can refresh dependent controls.
const changed = (el) => el.dispatchEvent(new CustomEvent('ctl', { bubbles: true }));

export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') { if (v) e.className = v; }
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : document.createTextNode(k));
  return e;
}

// Wheel accumulator so trackpads don't spin values too fast.
function wheelSteps(e, store) {
  store.acc = (store.acc || 0) + e.deltaY;
  const n = Math.trunc(store.acc / 40);
  if (n) store.acc -= n * 40;
  return -n;
}

// On/off button. With `led` (true or a colour) it shows an indicator dot instead of a filled state.
export function toggleBtn(label, get, set, led) {
  const dot = led ? h('span', { class: 'led', style: typeof led === 'string' ? `--led:${led}` : null }) : null;
  const b = h('button', { class: led ? 'tog' : null, onclick: () => { set(!get()); refresh(); changed(b); } }, dot, label);
  const refresh = () => b.classList.toggle('on', !!get());
  b.refresh = refresh; refresh();
  return b;
}

// Segmented choice: one button per option, the current one highlighted.
export function segmented(options, get, set, { wrap = false, vertical = false } = {}) {
  const btns = options.map(([v, label, title]) => h('button', { title, onclick: () => { set(v); refresh(); changed(el); } }, label));
  const el = h('div', { class: 'seg' + (wrap ? ' wrap' : '') + (vertical ? ' vert' : '') }, ...btns);
  const refresh = () => btns.forEach((b, i) => b.classList.toggle('on', options[i][0] === get()));
  el.refresh = refresh; refresh();
  return el;
}

// Card title bar. Clicking the title collapses the card (the app listens for 'cardtoggle').
export function cardHeader(title, ...right) {
  const t = h('button', { class: 'card-t', title: 'Show or hide this instrument', onclick: (e) => {
    const card = e.currentTarget.closest('.card'); card.classList.toggle('collapsed');
    t.setAttribute('aria-expanded', String(!card.classList.contains('collapsed')));
    card.dispatchEvent(new CustomEvent('cardtoggle', { bubbles: true }));
  } }, h('span', { class: 'chev' }), h('h5', {}, title));
  t.querySelector('.chev').innerHTML = '<svg viewBox="0 0 10 10"><path d="M3.5 2 L6.5 5 L3.5 8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  t.setAttribute('aria-expanded', 'true');
  return h('div', { class: 'card-h' }, t, right.length ? h('div', { class: 'group' }, ...right) : null);
}

// ---------- rotary controls ----------
const SVGNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const val = (x) => (typeof x === 'function' ? x() : x);
const polar = (cx, cy, r, deg) => { const a = (deg * Math.PI) / 180; return [cx + r * Math.sin(a), cy - r * Math.cos(a)]; };
function arcPath(cx, cy, r, d0, d1) {
  if (Math.abs(d1 - d0) < 0.5) return '';
  const [x0, y0] = polar(cx, cy, r, d0), [x1, y1] = polar(cx, cy, r, d1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${Math.abs(d1 - d0) > 180 ? 1 : 0} ${d1 > d0 ? 1 : 0} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
const PFX = { p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9 };

// Leading engineering number in free text: "4.7k", "-2.5 V", "1 kHz", "100 mVpp", "50 %", "2u2".
export function readNumber(text) {
  const s = String(text).trim().replace(',', '.');
  const direct = parseValue(s); if (isFinite(direct)) return direct;
  const m = s.replace(/\s+/g, '').match(/^([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)([pnuµmkKMG])?/);
  return m ? parseFloat(m[1]) * (m[2] ? PFX[m[2]] : 1) : NaN;
}

// Turn by drag (up or right = more), mouse wheel or arrow keys. Shift = fine. Double-click the dial to reset.
function bindTurn(dial, { norm, toValue, nudge, reset, active }) {
  let drag = null;
  dial.addEventListener('pointerdown', (e) => {
    if (!active()) return;
    e.preventDefault(); dial.focus(); dial.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, n: norm() }; dial.classList.add('turning');
  });
  dial.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const d = ((e.clientX - drag.x) - (e.clientY - drag.y)) / 180 * (e.shiftKey ? 0.1 : 1);
    toValue(clamp(drag.n + d, 0, 1));
  });
  const end = () => { drag = null; dial.classList.remove('turning'); };
  dial.addEventListener('pointerup', end); dial.addEventListener('pointercancel', end);
  const ws = {};
  dial.addEventListener('wheel', (e) => { e.preventDefault(); if (!active()) return; const n = wheelSteps(e, ws); if (n) nudge(Math.sign(n), e.shiftKey, Math.abs(n)); }, { passive: false });
  dial.addEventListener('keydown', (e) => {
    const k = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
    e.stopPropagation();
    if (!k || !active()) return;
    e.preventDefault(); nudge(Math.sign(k), e.shiftKey, Math.abs(k));
  });
  dial.addEventListener('dblclick', () => active() && reset());
}

/**
 * Rotary knob with a typeable value underneath.
 *  stepped:    { list: [values] }                  snaps to detents (V/div, time/div)
 *  continuous: { min, max, log?, step? }           min/max may be functions
 * Common: label, get, set, unit, fmt, digits, def (double-click reset), bipolar (arc from 0), enabled(), inv (typed number → value)
 */
export function knob(o) {
  const { label, get, set, list, log = false, unit = '', digits = 4, bipolar = false, def, enabled, inv } = o;
  const fmt = o.fmt || ((v) => formatValue(v, unit, digits));
  const lo = () => val(o.min ?? 0), hi = () => val(o.max ?? 1);
  const dist = (a, b) => (a > 0 && b > 0 ? Math.abs(Math.log(a / b)) : Math.abs(a - b));
  const near = (v) => list.reduce((b, x, i) => (dist(x, v) < dist(list[b], v) ? i : b), 0);
  const toN = (v) => clamp(list ? near(v) / (list.length - 1) : log ? Math.log(v / lo()) / Math.log(hi() / lo()) : (v - lo()) / (hi() - lo()), 0, 1);
  const snap = (v) => { const st = val(o.step); if (st) v = Math.round(v / st) * st; return +clamp(v, lo(), hi()).toPrecision(10); };
  const fromN = (n) => list ? list[Math.round(n * (list.length - 1))]
    : snap(log ? +(lo() * Math.pow(hi() / lo(), n)).toPrecision(3) : lo() + n * (hi() - lo()));
  const active = () => !enabled || !!enabled();
  const apply = (v) => { if (!active() || !isFinite(v)) return refresh(); if (v !== get()) { set(v); refresh(); changed(el); } else refresh(); };

  const dial = svg('svg', { class: 'dial', viewBox: '0 0 40 40', tabindex: '0', role: 'slider', 'aria-label': label });
  const track = svg('path', { class: 'k-track', d: arcPath(20, 20, 17, -135, 135) });
  const fill = svg('path', { class: 'k-fill' });
  const ptr = svg('line', { class: 'k-ptr', x1: 20, y1: 9.5, x2: 20, y2: 15 });
  dial.append(track, fill, svg('circle', { class: 'k-body', cx: 20, cy: 20, r: 12.5 }), ptr);
  const inp = h('input', { type: 'text', class: 'kval', spellcheck: 'false', 'aria-label': label + ' value' });
  const el = h('div', { class: 'knob', title: `${label}: drag or scroll to turn (Shift = fine)${def !== undefined ? ', double-click to reset' : ''}. Click the value to type it.` },
    h('span', { class: 'klbl' }, label), dial, inp);

  const nudge = (dir, fine, times = 1) => {
    let v = get();
    for (let t = 0; t < times; t++) {
      if (list) { v = list[clamp(near(v) + dir, 0, list.length - 1)]; continue; }
      const st = val(o.step);
      let nv = fine && st ? v + dir * st : fromN(toN(v) + dir * (fine ? 0.002 : 0.02));
      if (st && nv === v) nv = snap(v + dir * st);
      v = nv;
    }
    apply(v);
  };
  bindTurn(dial, { norm: () => toN(get()), toValue: (n) => apply(fromN(n)), nudge, reset: () => def !== undefined && apply(def), active });
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = fmt(get()); inp.blur(); } });
  inp.addEventListener('focus', () => inp.select());
  inp.addEventListener('change', () => {
    let v = readNumber(inp.value);
    if (inv && isFinite(v)) v = inv(v);
    if (!isFinite(v)) return refresh();
    apply(list ? list[near(v)] : +clamp(v, lo(), hi()).toPrecision(10)); // typed values are kept exact, only clamped to the range
  });
  inp.addEventListener('blur', () => refresh());

  const refresh = () => {
    const v = get(), n = toN(v), a = -135 + 270 * n;
    const n0 = bipolar ? toN(0) : 0, a0 = -135 + 270 * n0;
    fill.setAttribute('d', arcPath(20, 20, 17, Math.min(a0, a), Math.max(a0, a)));
    ptr.setAttribute('transform', `rotate(${a.toFixed(1)} 20 20)`);
    dial.setAttribute('aria-valuetext', fmt(v));
    if (document.activeElement !== inp) inp.value = fmt(v);
    const on = active(); el.classList.toggle('off', !on); inp.disabled = !on; dial.setAttribute('tabindex', on ? '0' : '-1');
  };
  el.refresh = refresh; refresh();
  return el;
}

/** Rotary selector switch with its positions labelled around it (multimeter function dial). options: [[value, label, tooltip]] */
export function selector({ options, get, set, label = 'Function' }) {
  const n = options.length, span = Math.min(270, 45 * (n - 1)), W = 132, H = 92, cx = W / 2, cy = 49;
  const angle = (i) => (n > 1 ? -span / 2 + (i * span) / (n - 1) : 0);
  const idx = () => Math.max(0, options.findIndex((o) => o[0] === get()));
  const dial = svg('svg', { class: 'selector', viewBox: `0 0 ${W} ${H}`, width: W, height: H, tabindex: '0', role: 'slider', 'aria-label': label });
  const labels = options.map(([v, text, tip], i) => {
    const [x, y] = polar(cx, cy, 34, angle(i)), [tx, ty] = polar(cx, cy, 24.5, angle(i));
    const anchor = x < cx - 4 ? 'end' : x > cx + 4 ? 'start' : 'middle';
    const t = svg('text', { class: 'sel-lbl', x: x.toFixed(1), y: (y + 4).toFixed(1), 'text-anchor': anchor });
    t.textContent = text;
    if (tip) { const ti = svg('title'); ti.textContent = tip; t.append(ti); }
    t.addEventListener('pointerdown', (e) => e.stopPropagation());
    t.addEventListener('click', () => go(i));
    dial.append(svg('circle', { class: 'sel-tick', cx: tx.toFixed(1), cy: ty.toFixed(1), r: 1.3 }), t);
    return t;
  });
  const rotor = svg('g', {});
  rotor.append(svg('circle', { class: 'k-body', cx, cy, r: 18 }), svg('rect', { class: 'sel-grip', x: cx - 3.5, y: cy - 17, width: 7, height: 34, rx: 3.5 }),
    svg('line', { class: 'k-ptr', x1: cx, y1: cy - 14.5, x2: cx, y2: cy - 8 }));
  dial.append(rotor);
  const go = (i) => { i = clamp(i, 0, n - 1); if (options[i][0] !== get()) { set(options[i][0]); refresh(); changed(dial); } };
  bindTurn(dial, { norm: () => (n > 1 ? idx() / (n - 1) : 0), toValue: (u) => go(Math.round(u * (n - 1))), nudge: (d, _f, k = 1) => go(idx() + d * k), reset: () => {}, active: () => true });
  const refresh = () => {
    const i = idx();
    rotor.setAttribute('transform', `rotate(${angle(i)} ${cx} ${cy})`);
    labels.forEach((t, j) => t.classList.toggle('on', j === i));
    dial.setAttribute('aria-valuetext', options[i][1]);
  };
  dial.refresh = refresh; refresh();
  return dial;
}

// Tiny waveform glyphs for the generator's wave buttons.
const WAVES = {
  sine: 'M2 7C4.5 -1.5 7.5 -1.5 10 7S15.5 15.5 18 7',
  square: 'M2 11V3H7V11H13V3H18',
  triangle: 'M2 11L6 3L10 11L14 3L18 11',
  ramp: 'M2 11L9 3V11L16 3V11',
  pulse: 'M2 11H5V3H7V11H13V3H15V11H18',
  dc: 'M2 6H18',
};
export function waveIcon(kind) {
  const s = svg('svg', { class: 'wave', viewBox: '0 0 20 14', width: 20, height: 14 });
  s.append(svg('path', { d: WAVES[kind], fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  return s;
}

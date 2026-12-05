// Small DOM helpers for instrument front panels. Every control shares the same height and style (see .krow, .stepper).
import { parseValue, formatValue } from '../sim/units.js';

export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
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

// Labelled row: fixed-width label, control fills the rest.
export const krow = (label, ...ctl) => h('div', { class: 'krow' }, h('span', { class: 'lbl' }, label), ...ctl);

// Numeric entry: type with engineering units, or scroll to change the 2nd significant digit.
export function numField({ get, set, unit = '', min = -Infinity, max = Infinity, digits = 4 }) {
  const inp = h('input', { type: 'text', class: 'num', spellcheck: 'false' });
  const show = () => { if (document.activeElement !== inp) inp.value = formatValue(get(), unit, digits); };
  const commit = (v) => { if (isFinite(v)) set(Math.max(min, Math.min(max, v))); show(); };
  inp.addEventListener('change', () => commit(parseValue(inp.value)));
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); e.stopPropagation(); });
  inp.addEventListener('blur', show);
  const ws = {};
  inp.addEventListener('wheel', (e) => {
    e.preventDefault();
    const n = wheelSteps(e, ws); if (!n) return;
    const v = get();
    const stepBase = v === 0 ? (max - min > 100 ? 0.1 : 0.01) : Math.pow(10, Math.floor(Math.log10(Math.abs(v))) - 1);
    let nv = parseFloat((v + n * stepBase).toPrecision(10));
    if (v > 0 && nv <= 0 && min >= 0) nv = v / 10;
    commit(nv);
  }, { passive: false });
  inp.refresh = show; show();
  return inp;
}

function arrows(val, go) {
  const ws = {};
  val.addEventListener('wheel', (e) => { e.preventDefault(); const n = wheelSteps(e, ws); if (n) go(n); }, { passive: false });
  return h('div', { class: 'stepper' }, h('button', { onclick: () => go(-1), title: 'Decrease' }, '‹'), val, h('button', { onclick: () => go(1), title: 'Increase' }, '›'));
}

// ‹ value › selector over a list (1-2-5 knobs), also wheel-able.
export function stepper(list, get, set, fmt) {
  const val = h('span', { class: 'val' });
  const idx = () => { const v = get(); let best = 0; list.forEach((x, i) => { if (Math.abs(Math.log(x / v)) < Math.abs(Math.log(list[best] / v))) best = i; }); return best; };
  const go = (d) => { const i = Math.max(0, Math.min(list.length - 1, idx() + d)); set(list[i]); refresh(); };
  const refresh = () => (val.textContent = fmt(get()));
  const wrap = arrows(val, go);
  wrap.refresh = refresh; refresh();
  return wrap;
}

// Continuous adjust (position, level): ‹ value › with a fixed step.
export function nudger(get, set, stepFn, fmt) {
  const val = h('span', { class: 'val' });
  const refresh = () => (val.textContent = fmt(get()));
  const go = (n) => { set(parseFloat((get() + n * stepFn()).toPrecision(8))); refresh(); };
  const wrap = arrows(val, go);
  wrap.refresh = refresh; refresh();
  return wrap;
}

export function toggleBtn(label, get, set) {
  const b = h('button', { onclick: () => { set(!get()); refresh(); } }, label);
  const refresh = () => b.classList.toggle('on', !!get());
  b.refresh = refresh; refresh();
  return b;
}

export function cycleBtn(options, get, set, fmt = (x) => x) {
  const b = h('button', { onclick: () => { const i = options.indexOf(get()); set(options[(i + 1) % options.length]); refresh(); } });
  const refresh = () => (b.textContent = fmt(get()));
  b.refresh = refresh; refresh();
  return b;
}

// Segmented choice: one button per option, the current one highlighted.
export function segmented(options, get, set, { wrap = false } = {}) {
  const btns = options.map(([v, label, title]) => h('button', { title, onclick: () => { set(v); refresh(); } }, label));
  const el = h('div', { class: 'seg' + (wrap ? ' wrap' : '') }, ...btns);
  const refresh = () => btns.forEach((b, i) => b.classList.toggle('on', options[i][0] === get()));
  el.refresh = refresh; refresh();
  return el;
}

export function cardHeader(title, ...right) { return h('div', { class: 'card-h' }, h('h5', {}, title), right.length ? h('div', { class: 'group' }, ...right) : null); }

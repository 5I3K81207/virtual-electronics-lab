// "Circuit diagram" window: a live schematic of the breadboard floating over the board.
// Window controls: close, collapse (title bar only) and maximise; drag the title bar to move it, the corner to resize it.
// While docked at the left the breadboard view shifts right to stay clear of it; once dragged it floats freely.
// Inside: wheel to zoom, drag to pan, click a symbol to select that part on the board.
import { buildSchematic } from './schematic.js';

const KEY = 'virtual-lab-v1-circuit';

export class CircuitWindow {
  constructor(app) {
    this.app = app;
    this.el = document.getElementById('circuitWin');
    this.body = this.el.querySelector('.win-b');
    this.sub = this.el.querySelector('.win-sub');
    this.btn = document.getElementById('btnCircuit');
    this.mode = 'closed'; // closed | open | min | max
    this.moved = false; this.userView = false; this.sig = '';
    this.bindWindow(); this.bindView();
    new ResizeObserver(() => { if (this.mode === 'open' || this.mode === 'max') { if (!this.userView) this.fit(); this.inset(); } }).observe(this.el);
    const saved = localStorage.getItem(KEY);
    if (saved && saved !== 'closed') this.set(saved);
  }

  // ---------- window state ----------
  toggle() { this.set(this.mode === 'closed' ? 'open' : 'closed'); }
  set(mode) {
    this.mode = mode; localStorage.setItem(KEY, mode);
    if (mode === 'closed') { this.moved = false; this.el.style.cssText = ''; } // reopens docked at the left
    this.el.hidden = mode === 'closed';
    this.el.classList.toggle('min', mode === 'min');
    this.el.classList.toggle('max', mode === 'max');
    const max = this.el.querySelector('[data-act="max"]');
    max.title = mode === 'max' ? 'Restore' : 'Maximise'; max.setAttribute('aria-label', max.title);
    const min = this.el.querySelector('[data-act="min"]');
    min.title = mode === 'min' ? 'Expand' : 'Collapse'; min.setAttribute('aria-label', min.title);
    this.btn.classList.toggle('on', mode !== 'closed');
    this.btn.querySelector('span').textContent = mode === 'closed' ? 'Show circuit' : 'Hide circuit';
    if (mode !== 'closed') { this.sig = ''; this.update(); }
    this.inset();
  }
  inset() { // keep the breadboard clear of the window while it sits docked at the left
    const b = this.app.board;
    b.leftPad = this.mode === 'open' && !this.moved ? this.el.offsetLeft + this.el.offsetWidth + 12 : 0;
    this.el.parentElement.style.setProperty('--inset', b.leftPad + 'px'); // dock and zoom buttons centre on what is left
    b.insetChanged();
  }
  bindWindow() {
    this.el.querySelector('.win-ctl').addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act; if (!act) return;
      if (act === 'close') this.set('closed');
      if (act === 'min') this.set(this.mode === 'min' ? 'open' : 'min');
      if (act === 'max') this.set(this.mode === 'max' ? 'open' : 'max');
    });
    this.el.querySelector('.win-zoom').addEventListener('click', (e) => {
      const z = e.target.closest('[data-z]')?.dataset.z; if (!z) return;
      if (z === 'fit') { this.userView = false; this.fit(); } else this.zoom(z === 'in' ? 0.8 : 1.25);
    });
    const head = this.el.querySelector('.win-h');
    head.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) this.set(this.mode === 'max' ? 'open' : 'max'); });
    let drag = null;
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || this.mode === 'max') return;
      drag = { x: e.clientX - this.el.offsetLeft, y: e.clientY - this.el.offsetTop };
      head.setPointerCapture(e.pointerId); this.el.classList.add('dragging');
    });
    head.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const ws = this.el.parentElement;
      if (!this.moved) { // pulled off its dock: float as a smaller window so it can move freely
        this.moved = true;
        if (this.mode === 'open' && this.el.offsetHeight > ws.clientHeight * 0.7) this.el.style.height = Math.round(ws.clientHeight * 0.62) + 'px';
        this.inset();
      }
      const x = Math.max(0, Math.min(ws.clientWidth - this.el.offsetWidth, e.clientX - drag.x));
      const y = Math.max(0, Math.min(ws.clientHeight - this.el.offsetHeight, e.clientY - drag.y));
      this.el.style.left = x + 'px'; this.el.style.top = y + 'px';
    });
    const end = () => { drag = null; this.el.classList.remove('dragging'); };
    head.addEventListener('pointerup', end); head.addEventListener('pointercancel', end);
  }

  // ---------- schematic ----------
  signature() {
    const { state, inst } = this.app;
    return JSON.stringify([state.parts.map((p) => [p.id, p.type, p.gx, p.gy, p.rot, p.props]), state.wires.map((w) => [w.a, w.b]),
      [inst.fg.wave, inst.fg.freq, inst.fg.vpp, inst.fg.offset], [inst.psu.mode, inst.psu.ch1.v, inst.psu.ch2.v], inst.dmm.mode]);
  }
  update() {
    if (this.mode === 'closed' || this.mode === 'min') return;
    const sig = this.signature(); if (sig === this.sig) return;
    this.sig = sig;
    let r = null;
    try { r = buildSchematic(this.app.state, this.app.inst); } catch (err) { console.error(err); }
    if (!r) { this.body.innerHTML = '<div class="empty">Place parts and wire them on the breadboard: the circuit diagram draws itself here.</div>'; this.sub.textContent = ''; this.svg = null; return; }
    this.body.innerHTML = r.svg;
    this.svg = this.body.querySelector('svg');
    this.svg.removeAttribute('width'); this.svg.removeAttribute('height');
    const [x, y, w, hh] = this.svg.getAttribute('viewBox').split(' ').map(Number);
    this.nat = { x, y, w, h: hh };
    this.sub.textContent = `${r.count} component${r.count === 1 ? '' : 's'}`;
    if (this.userView && this.vb) this.apply(); else this.fit();
    this.mark();
  }
  mark() {
    if (!this.svg) return;
    const id = this.app.sel?.kind === 'part' ? this.app.sel.id : null;
    this.svg.querySelectorAll('.sch-comp[data-id]').forEach((g) => g.classList.toggle('sel', g.dataset.id === id));
  }
  fit() {
    if (!this.svg || !this.nat) return;
    const W = this.body.clientWidth || 1, H = this.body.clientHeight || 1, n = this.nat;
    const s = Math.max(n.w / W, n.h / H, 1 / 1.6); // never blow small circuits up past 160 %
    this.vb = { x: n.x - (W * s - n.w) / 2, y: n.y - (H * s - n.h) / 2, w: W * s, h: H * s };
    this.apply();
  }
  apply() { const v = this.vb; this.svg?.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`); }
  zoom(f, cx, cy) {
    if (!this.vb) return;
    const v = this.vb;
    if (cx === undefined) { cx = v.x + v.w / 2; cy = v.y + v.h / 2; }
    v.x = cx - (cx - v.x) * f; v.y = cy - (cy - v.y) * f; v.w *= f; v.h *= f;
    this.userView = true; this.apply();
  }
  bindView() {
    const b = this.body;
    const toSvg = (e) => { const r = b.getBoundingClientRect(), v = this.vb; return [v.x + ((e.clientX - r.left) / r.width) * v.w, v.y + ((e.clientY - r.top) / r.height) * v.h]; };
    b.addEventListener('wheel', (e) => {
      if (!this.vb) return; e.preventDefault();
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) { const [x, y] = toSvg(e); this.zoom(Math.exp(e.deltaY * 0.0015), x, y); }
      else { this.vb.x += e.deltaX * (this.vb.w / b.clientWidth); this.userView = true; this.apply(); }
    }, { passive: false });
    let pan = null;
    b.addEventListener('pointerdown', (e) => {
      if (!this.vb || e.button !== 0) return;
      pan = { x: e.clientX, y: e.clientY, vx: this.vb.x, vy: this.vb.y, moved: false, target: e.target };
      b.setPointerCapture(e.pointerId);
    });
    b.addEventListener('pointermove', (e) => {
      if (!pan) return;
      const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
      if (!pan.moved && Math.hypot(dx, dy) < 4) return;
      pan.moved = true; b.classList.add('panning');
      const s = this.vb.w / b.clientWidth;
      this.vb.x = pan.vx - dx * s; this.vb.y = pan.vy - dy * s; this.userView = true; this.apply();
    });
    b.addEventListener('pointerup', () => {
      if (pan && !pan.moved) { // a click: select the part under the pointer
        const g = pan.target.closest?.('.sch-comp[data-id]');
        if (g) this.app.select({ kind: 'part', id: g.dataset.id });
      }
      pan = null; b.classList.remove('panning');
    });
  }
}

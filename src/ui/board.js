// SVG breadboard: drawing, placing parts, wiring, dragging, hover inspection.
import { P, COLS, OX, OY, JACKS, JACK_BY_NAME, JACK_Y, allHoles, holeAt, holePos, px, rotate, stripKey, railHasHole } from '../board/geometry.js';
import { PARTS, resolveProps } from '../board/parts.js';
import { formatValue } from '../sim/units.js';

const NS = 'http://www.w3.org/2000/svg';
const WIRE_RGB = { red: '#d1342f', black: '#26262a', blue: '#2f5fd0', yellow: '#e2c21b', green: '#2f8f46', orange: '#e9781c', white: '#ececec', grey: '#8a8d94', cyan: '#1fa9c9', purple: '#8250c4' };

export class BoardView {
  constructor(svg, app) {
    this.svg = svg; this.app = app;
    this.view = { x: 0, y: 0, w: OX * 2 + COLS * P, h: 0 };
    this.pendingWire = null; this.drag = null; this.hoverHole = null; this.mouse = [0, 0];
    svg.innerHTML = `<defs><filter id="blur" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="6"/></filter></defs>
      <g id="lyBoard"></g><g id="lyParts"></g><g id="lyWires"></g><g id="lyOver"></g>`;
    this.lyBoard = svg.querySelector('#lyBoard'); this.lyParts = svg.querySelector('#lyParts');
    this.lyWires = svg.querySelector('#lyWires'); this.lyOver = svg.querySelector('#lyOver');
    this.drawBoard();
    this.fit();
    this.bindEvents();
    new ResizeObserver(() => this.resized()).observe(svg);
  }

  // ---------- static board ----------
  drawBoard() {
    const [x0, y0] = px(-1, -0.9), [x1, y1] = px(COLS, 17.9);
    let s = `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="14" class="boardbody"/>`;
    // centre channel
    const [, cy] = px(0, 8.5);
    s += `<rect x="${x0}" y="${cy - 6}" width="${x1 - x0}" height="12" class="channel"/>`;
    // rail stripes
    for (const [gy, col] of [[-0.6, '#4a72c9'], [1.6, '#cc4a44'], [15.4, '#cc4a44'], [17.6, '#4a72c9']]) {
      const [, y] = px(0, gy); s += `<line x1="${x0 + 10}" y1="${y}" x2="${x1 - 10}" y2="${y}" stroke="${col}" class="railline"/>`;
    }
    for (const [gy, t] of [[0, '−'], [1, '+'], [16, '+'], [17, '−']]) {
      const [x, y] = px(-0.5, gy); s += `<text x="${x}" y="${y + 4}" class="rowlbl" style="font-weight:bold;fill:${t === '+' ? '#cc4a44' : '#4a72c9'}">${t}</text>`;
    }
    'abcde'.split('').forEach((r, i) => { const [x, y] = px(-0.5, 3 + i); s += `<text x="${x}" y="${y + 3}" class="rowlbl">${r}</text>`; });
    'fghij'.split('').forEach((r, i) => { const [x, y] = px(-0.5, 10 + i); s += `<text x="${x}" y="${y + 3}" class="rowlbl">${r}</text>`; });
    for (let gx = 0; gx < COLS; gx += 1) if ((gx + 1) % 5 === 0 || gx === 0) {
      const [x, y] = px(gx, 2.2); s += `<text x="${x}" y="${y}" class="rowlbl">${gx + 1}</text>`;
      const [, y2] = px(gx, 15); s += `<text x="${x}" y="${y2 + 3}" class="rowlbl">${gx + 1}</text>`;
    }
    for (const h of allHoles()) {
      const [x, y] = px(h.gx, h.gy);
      s += `<rect x="${x - 4}" y="${y - 4}" width="8" height="8" rx="1.5" class="hole" data-hole="${h.name}"/>`;
    }
    // instrument jack panel
    const jmin = Math.min(...JACKS.map((j) => j[3])), jmax = Math.max(...JACKS.map((j) => j[3]));
    const [jx0, jy0] = px(jmin - 1.5, JACK_Y - 2.3), [jx1, jy1] = px(jmax + 1.5, JACK_Y + 1.3);
    s += `<rect x="${jx0}" y="${jy0}" width="${jx1 - jx0}" height="${jy1 - jy0}" rx="12" class="jackpanel"/>`;
    const groups = {};
    for (const [, , , gx, g] of JACKS) (groups[g] ||= []).push(gx);
    for (const [g, xs] of Object.entries(groups)) {
      const [x, y] = px((Math.min(...xs) + Math.max(...xs)) / 2, JACK_Y - 1.7);
      s += `<text x="${x}" y="${y}" class="grplbl">${g}</text>`;
    }
    for (const j of Object.values(JACK_BY_NAME)) {
      const [x, y] = px(j.gx, j.gy);
      s += `<g class="jack" data-hole="${j.name}"><circle cx="${x}" cy="${y}" r="9" fill="#141416" class="ring" stroke="${j.color}" stroke-width="3"/>
        <circle cx="${x}" cy="${y}" r="3.5" fill="#c9a227" data-hole="${j.name}"/>
        <text x="${x}" y="${y - 13}" class="jacklbl">${j.label}</text></g>`;
    }
    this.lyBoard.innerHTML = s;
  }

  // Fit the jack panel and breadboard into the area above the parts dock (bottomPad px). The view keeps the
  // element's aspect ratio so screen↔board scaling is the same in x and y.
  fit() {
    const [x0, y0] = px(-1.5, JACK_Y - 3), [x1, y1] = px(COLS + 0.5, 18.5);
    const W = this.svg.clientWidth || 1000, H = this.svg.clientHeight || 500;
    const pad = Math.min(this.bottomPad || 0, H * 0.4), lp = Math.min(this.leftPad || 0, W * 0.6); // room for the dock and a docked window
    const w = x1 - x0, h = y1 - y0, s = Math.max(w / Math.max(1, W - lp), h / Math.max(1, H - pad));
    this.view = { x: x0 - lp * s - ((W - lp) * s - w) / 2, y: y0 - ((H - pad) * s - h) / 2, w: W * s, h: H * s };
    this.autoFit = true;
    this.applyView();
  }
  insetChanged() { if (this.autoFit) this.fit(); }
  resized() {
    if (this.autoFit) return this.fit();
    const W = this.svg.clientWidth, H = this.svg.clientHeight; if (!W || !H) return;
    this.view.h = (this.view.w * H) / W; this.applyView();
  }
  applyView() {
    const v = this.view; this.svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
    this.svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  }
  zoom(f, cx, cy) {
    const v = this.view;
    if (cx === undefined) { cx = v.x + v.w / 2; cy = v.y + v.h / 2; }
    v.x = cx - (cx - v.x) * f; v.y = cy - (cy - v.y) * f; v.w *= f; v.h *= f;
    this.autoFit = false; this.applyView();
  }

  // ---------- dynamic drawing ----------
  render() { this.renderParts(); this.renderWires(); this.renderOverlay(); }

  partSvg(part, extraCls = '') {
    const def = PARTS[part.type];
    const [x, y] = px(part.gx, part.gy);
    const p = resolveProps(part.type, part.props);
    let body = def.draw(part, p);
    let pins = '';
    for (const pn of def.pins) pins += `<circle cx="${pn.dx * P}" cy="${pn.dy * P}" r="3.2" class="pindot"/>`;
    const sel = this.app.sel && this.app.sel.kind === 'part' && this.app.sel.id === part.id;
    return `<g class="part ${sel ? 'sel' : ''} ${extraCls}" data-part="${part.id || ''}" transform="translate(${x},${y}) rotate(${part.rot || 0})">
      ${body}${pins}</g>`;
  }
  renderParts() {
    this.lyParts.innerHTML = this.app.state.parts.map((p) => this.partSvg(p, this.app.invalid.has(p.id) ? 'ghost bad' : '')).join('');
    const g = this.lyParts.querySelector('.part.sel');
    if (g) { // outline sized to whatever the part drew
      const b = g.getBBox(), r = document.createElementNS(NS, 'rect');
      r.setAttribute('class', 'outline'); r.setAttribute('rx', 5);
      r.setAttribute('x', b.x - 6); r.setAttribute('y', b.y - 6); r.setAttribute('width', b.width + 12); r.setAttribute('height', b.height + 12);
      g.append(r);
    }
  }
  wirePath(a, b) {
    const pa = holePos(a), pb = holePos(b);
    if (!pa || !pb) return '';
    const [x1, y1] = px(pa.gx, pa.gy), [x2, y2] = px(pb.gx, pb.gy);
    const jack = JACK_BY_NAME[a] || JACK_BY_NAME[b];
    if (jack) {
      const sag = Math.min(80, 20 + Math.abs(x2 - x1) * 0.15);
      return `M ${x1} ${y1} C ${x1} ${y1 + sag}, ${x2} ${y2 - sag}, ${x2} ${y2}`;
    }
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, len = Math.hypot(x2 - x1, y2 - y1);
    const nx = -(y2 - y1) / (len || 1), ny = (x2 - x1) / (len || 1), bow = Math.min(25, len * 0.12);
    return `M ${x1} ${y1} Q ${mx + nx * bow} ${my + ny * bow - bow * 0.5}, ${x2} ${y2}`;
  }
  renderWires() {
    let s = '';
    for (const w of this.app.state.wires) {
      const d = this.wirePath(w.a, w.b); if (!d) continue;
      const col = WIRE_RGB[w.color] || w.color;
      const sel = this.app.sel && this.app.sel.kind === 'wire' && this.app.sel.id === w.id;
      const [ax, ay] = px(holePos(w.a).gx, holePos(w.a).gy), [bx, by] = px(holePos(w.b).gx, holePos(w.b).gy);
      s += `<g class="wire ${sel ? 'sel' : ''}" data-wire="${w.id}">
        <path d="${d}" stroke="#0007" stroke-width="6" class="wire"/>
        <path d="${d}" stroke="${col}" stroke-width="4" class="wire"/>
        <path d="${d}" stroke="transparent" stroke-width="8" class="wire"/>
        <circle cx="${ax}" cy="${ay}" r="3.5" fill="${col}" class="wireend"/><circle cx="${bx}" cy="${by}" r="3.5" fill="${col}" class="wireend"/></g>`;
    }
    this.lyWires.innerHTML = s;
  }
  renderOverlay() {
    let s = '';
    const app = this.app;
    if (app.placing) {
      const g = this.gridAt(this.mouse);
      const part = { type: app.placing.type, gx: g[0], gy: g[1], rot: app.placing.rot, props: app.placing.props };
      s += this.partSvg(part, 'ghost' + (this.validPlacement(part) ? '' : ' bad'));
    }
    if (this.drag && this.drag.moved) {
      const part = { ...this.drag.part, gx: this.drag.gx, gy: this.drag.gy };
      s += this.partSvg(part, 'ghost' + (this.validPlacement(part) ? '' : ' bad'));
    }
    if (this.pendingWire) {
      const pa = holePos(this.pendingWire); const [x1, y1] = px(pa.gx, pa.gy); const [x2, y2] = this.mouse;
      s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${WIRE_RGB[app.wireColor]}" stroke-width="3" stroke-dasharray="6 4" pointer-events="none"/>`;
    }
    this.lyOver.innerHTML = s;
    // strip highlight
    this.svg.querySelectorAll('.hole.hl, .hole.hl2').forEach((e) => e.classList.remove('hl', 'hl2'));
    if (this.hoverHole && !JACK_BY_NAME[this.hoverHole]) {
      const key = stripKey(this.hoverHole);
      const connected = app.connectedStrips(key);
      this.svg.querySelectorAll('.hole').forEach((e) => {
        const k = stripKey(e.dataset.hole);
        if (k === key) e.classList.add('hl'); else if (connected.has(k)) e.classList.add('hl2');
      });
    }
  }

  validPlacement(part) {
    return PARTS[part.type].pins.every((pn) => { const [dx, dy] = rotate([pn.dx, pn.dy], part.rot || 0); return holeAt(part.gx + dx, part.gy + dy); });
  }

  // ---------- events ----------
  toSvg(e) {
    const pt = this.svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const r = pt.matrixTransform(this.svg.getScreenCTM().inverse()); return [r.x, r.y];
  }
  gridAt([x, y]) { return [Math.round((x - OX) / P), Math.round((y - OY) / P)]; }
  holeFromEvent(e) {
    // Holes and jacks win over wires/parts drawn on top of them (a wire end sits exactly on its hole).
    for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
      const t = el.closest && el.closest('[data-hole]');
      if (t) return t.dataset.hole;
      if (el.closest && el.closest('[data-part]') && !el.classList.contains('pindot')) return null; // part body: grab the part
    }
    return null;
  }

  bindEvents() {
    const svg = this.svg, app = this.app;
    svg.addEventListener('pointermove', (e) => {
      this.mouse = this.toSvg(e);
      if (this.pan) {
        const s = this.view.w / svg.clientWidth;
        this.view.x = this.pan.vx - (e.clientX - this.pan.x) * s; this.view.y = this.pan.vy - (e.clientY - this.pan.y) * s; this.autoFit = false; this.applyView(); return;
      }
      if (this.drag) {
        const g = this.gridAt(this.mouse);
        const gx = g[0] - this.drag.off[0], gy = g[1] - this.drag.off[1];
        if (gx !== this.drag.part.gx || gy !== this.drag.part.gy) this.drag.moved = true;
        this.drag.gx = gx; this.drag.gy = gy;
      }
      const h = this.holeFromEvent(e);
      if (h !== this.hoverHole) { this.hoverHole = h; }
      app.showTooltip(h, e);
      this.renderOverlay();
    });
    svg.addEventListener('pointerleave', () => { this.hoverHole = null; app.showTooltip(null); this.renderOverlay(); });
    svg.addEventListener('pointerdown', (e) => {
      if (e.button === 1 || (e.button === 0 && e.shiftKey) || (e.button === 0 && e.target === svg && !app.placing && !this.pendingWire)) {
        this.pan = { x: e.clientX, y: e.clientY, vx: this.view.x, vy: this.view.y }; svg.setPointerCapture(e.pointerId);
        if (e.target === svg) app.select(null);
        return;
      }
      if (e.button === 2) { this.cancel(); return; }
      this.mouse = this.toSvg(e);
      if (app.placing) {
        const g = this.gridAt(this.mouse);
        const part = { type: app.placing.type, gx: g[0], gy: g[1], rot: app.placing.rot, props: { ...app.placing.props } };
        if (this.validPlacement(part)) app.addPart(part);
        return;
      }
      const hole = this.holeFromEvent(e);
      if (hole) {
        if (!this.pendingWire) { this.pendingWire = hole; }
        else if (hole !== this.pendingWire) { app.addWire(this.pendingWire, hole); this.pendingWire = null; }
        this.renderOverlay(); return;
      }
      const pg = e.target.closest('[data-part]');
      if (pg && pg.dataset.part) {
        const part = app.state.parts.find((p) => p.id === pg.dataset.part), def = PARTS[part.type];
        // manual double-click detection (the board re-renders between clicks, so native dblclick is unreliable)
        const now = performance.now();
        if (def.dbl && this.lastDown && this.lastDown.id === part.id && now - this.lastDown.t < 450) {
          this.lastDown = null;
          const change = def.dbl(resolveProps(part.type, part.props));
          app.pushUndo();
          for (const [k, v] of Object.entries(change)) app.setProp(part, k, v, true);
          if (!app.net.partEls[part.id]?.els.live) app.rebuild();
          this.renderParts(); app.renderProps(); app.save();
          return;
        }
        this.lastDown = { id: part.id, t: now };
        if (def.momentary) { this.pressed = part; app.setProp(part, def.momentary, true); }
        app.select({ kind: 'part', id: part.id });
        const g = this.gridAt(this.mouse);
        this.drag = { part, off: [g[0] - part.gx, g[1] - part.gy], gx: part.gx, gy: part.gy, moved: false };
        svg.setPointerCapture(e.pointerId); return;
      }
      const wg = e.target.closest('[data-wire]');
      if (wg) { app.select({ kind: 'wire', id: wg.dataset.wire }); return; }
      this.cancel(); app.select(null);
    });
    svg.addEventListener('pointerup', () => {
      this.pan = null;
      if (this.pressed) { app.setProp(this.pressed, PARTS[this.pressed.type].momentary, false); this.pressed = null; }
      if (this.drag) {
        const d = this.drag; this.drag = null;
        if (d.moved) {
          const moved = { ...d.part, gx: d.gx, gy: d.gy };
          if (this.validPlacement(moved)) app.movePart(d.part.id, d.gx, d.gy);
        }
        this.renderOverlay();
      }
    });
    svg.addEventListener('contextmenu', (e) => { e.preventDefault(); this.cancel(); });
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const pg = e.target.closest('[data-part]');
      const part = pg && app.state.parts.find((p) => p.id === pg.dataset.part);
      const knob = part && PARTS[part.type].knob;
      if (knob && !e.ctrlKey) {
        const pr = PARTS[part.type].props.find((q) => q.key === knob), lo = pr.min ?? 0, hi = pr.max ?? 1;
        const step = pr.step || (hi - lo) / 50, cur = Number(part.props[knob] ?? pr.def);
        const v = Math.max(lo, Math.min(hi, parseFloat((cur - Math.sign(e.deltaY) * step).toPrecision(8))));
        app.setProp(part, knob, v); return;
      }
      if (e.ctrlKey || e.metaKey) { const [cx, cy] = this.toSvg(e); this.zoom(Math.exp(e.deltaY * 0.01), cx, cy); return; }
      const s = this.view.w / svg.clientWidth;
      this.view.x += e.deltaX * s; this.view.y += e.deltaY * s; this.autoFit = false; this.applyView();
    }, { passive: false });
  }
  cancel() { this.pendingWire = null; this.app.stopPlacing(); this.renderOverlay(); }
}

export { WIRE_RGB, formatValue, railHasHole };

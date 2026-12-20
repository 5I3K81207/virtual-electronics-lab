// Application shell: state, undo, simulation loop, palette, properties panel, persistence.
import { BoardView, WIRE_RGB } from './board.js';
import { Scope } from './scope.js';
import { buildFG, buildPSU, buildDMM } from './panels.js';
import { CircuitWindow } from './circuit.js';
import { h, knob, popMenu, waveList } from './widgets.js';
import { PARTS, GROUPS, defaultProps, resolveProps, pinLabels } from '../board/parts.js';
import { buildCircuit, defaultInstruments, partPins } from '../sim/netlist.js';
import { Recorder } from '../sim/recorder.js';
import { EXAMPLES, EXAMPLE_GROUPS } from '../examples.js';
import { exampleState, newId } from '../state.js';
import { stripKey, JACK_BY_NAME, EARTHED } from '../board/geometry.js';
import { formatValue } from '../sim/units.js';
import { SettingsPanel, loadSettings } from './settings.js';

const STORE = 'virtual-lab-v1';
// Keyboard labels follow the platform: ⌘ on macOS, Ctrl on Windows and Linux.
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const KEYS = MAC ? { undo: '⌘Z', redo: '⇧⌘Z', save: '⌘S', open: '⌘O', del: '⌫' } : { undo: 'Ctrl+Z', redo: 'Ctrl+Y', save: 'Ctrl+S', open: 'Ctrl+O', del: 'Del' };

// Toolbar icons (16 × 16, stroked; class "solid" fills).
const ICON = {
  play: '<path d="M5.25 3.6V12.4L12.4 8Z" class="solid"/>',
  pause: '<rect x="4.25" y="3.75" width="2.5" height="8.5" rx=".8" class="solid"/><rect x="9.25" y="3.75" width="2.5" height="8.5" rx=".8" class="solid"/>',
  moon: '<path d="M13 9.6A5.3 5.3 0 1 1 6.4 3A4.3 4.3 0 0 0 13 9.6Z"/>',
  sun: '<circle cx="8" cy="8" r="2.75"/><path d="M8 1.75V3M8 13V14.25M1.75 8H3M13 8H14.25M3.6 3.6L4.45 4.45M11.55 11.55L12.4 12.4M3.6 12.4L4.45 11.55M11.55 4.45L12.4 3.6"/>',
  close: '<path d="M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5"/>',
  chev: '<path d="M6 4L10 8L6 12"/>',
};
const icon = (name) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 16 16'); s.innerHTML = ICON[name]; return s; };

// Line glyphs for the dock tiles (32 × 32, stroked in the text colour).
const DOCK_GLYPHS = {
  'Sources & passives': '<path d="M3 16H9L11 11L14 21L17 11L20 21L23 11L25 16H29"/>',
  'Switches & protection': '<path d="M3 20H9.5M10.5 19.4L21 12M22.5 20H29"/><circle cx="10" cy="20" r="1.6"/><circle cx="22" cy="20" r="1.6"/>',
  'Semiconductors': '<path d="M3 16H11M11 9.5V22.5L21 16Z M21 9.5V22.5M21 16H29"/>',
  'Integrated circuits': '<rect x="10" y="6" width="12" height="20" rx="1.5"/><path d="M14 6A2 2 0 0 0 18 6M6 10H10M6 14H10M6 18H10M6 22H10M22 10H26M22 14H26M22 18H26M22 22H26"/>',
  'Sensors & outputs': '<circle cx="16" cy="13" r="7"/><path d="M13 13L16 16L19 13M13.5 20V25H18.5V20M14 27.5H18"/>',
  'Meters': '<path d="M5 22A11 11 0 0 1 27 22M16 22L22 13M8.5 16.5L10 17.5M16 11V12.8M23.5 16.5L22 17.5"/><circle cx="16" cy="22" r="1.6"/>',
  'Microcontrollers': '<rect x="5" y="9" width="22" height="14" rx="2"/><rect x="12.5" y="12.5" width="7" height="7" rx="1"/><path d="M2.5 14H5M2.5 18H5M8 6V9M12 6V9M16 6V9M20 6V9M24 6V9M8 23V26M12 23V26M16 23V26M20 23V26M24 23V26"/>',
  'Modules': '<rect x="6" y="5" width="20" height="16" rx="2"/><circle cx="12" cy="13" r="3.5"/><circle cx="20" cy="13" r="3.5"/><path d="M10 21V27M14 21V27M18 21V27M22 21V27"/>',
  search: '<circle cx="14" cy="14" r="6.5"/><path d="M19 19L25.5 25.5"/>',
  settings: '<path d="M6 10H17M23 10H26M6 22H9M15 22H26"/><circle cx="20" cy="10" r="3"/><circle cx="12" cy="22" r="3"/>',
  default: '<rect x="8" y="8" width="16" height="16" rx="3"/>',
};
const WIRE_COLORS = ['red', 'black', 'blue', 'yellow', 'green', 'orange', 'white', 'grey', 'cyan', 'purple'];

class App {
  constructor() {
    this.state = { parts: [], wires: [] };
    this.inst = defaultInstruments();
    this.sel = null; this.placing = null; this.wireColor = 'red';
    this.undoStack = []; this.redoStack = [];
    this.cfg = loadSettings(STORE + '-settings');
    this.invalid = new Set(); this.recorder = new Recorder(this.cfg.buffer); this.recorder.acHz = this.cfg.acHz; this.paused = false;
    this.note = '';
    this.load();
    this.board = new BoardView(document.getElementById('board'), this);
    this.scope = new Scope(document.getElementById('scope'), this);
    this.fg = buildFG(document.getElementById('fgen'), this);
    this.psu = buildPSU(document.getElementById('psu'), this);
    this.dmm = buildDMM(document.getElementById('dmm'), this);
    this.applyTheme(localStorage.getItem(STORE + '-theme'));
    this.circuit = new CircuitWindow(this);
    this.settings = new SettingsPanel(this, STORE + '-settings');
    this.buildDock(); this.bindTopbar(); this.bindKeys(); this.bindSplitter();
    this.rebuild(); this.board.render(); this.renderProps();
    this.lastFrame = performance.now(); this.lastSlow = 0; this.simRate = 0;
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---------- persistence ----------
  load() {
    try {
      const saved = this.cfg.startup === 'last' && JSON.parse(localStorage.getItem(STORE));
      if (saved && saved.state) { this.state = saved.state; this.mergeInst(saved.inst); this.note = saved.note || ''; return; }
    } catch { /* ignore corrupt storage */ }
    this.applyExample('Blank board', false); // opens on an empty board unless advanced settings say to restore the last session
  }
  mergeInst(src) {
    if (!src) return;
    const d = defaultInstruments();
    const deep = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k]) deep(a[k], b[k]); else if (Array.isArray(b[k]) && Array.isArray(a[k])) b[k].forEach((x, i) => (typeof x === 'object' ? Object.assign(a[k][i], x) : (a[k][i] = x))); else a[k] = b[k]; } };
    deep(d, src); this.inst = d;
  }
  save() { localStorage.setItem(STORE, JSON.stringify({ state: this.state, inst: this.inst, note: this.note })); }

  applyExample(name, rebuild = true) {
    const ex = exampleState(name);
    if (rebuild) this.pushUndo();
    this.state = ex.state; this.note = ex.note; this.noteOpen = false;
    // keep the same instrument objects (panels hold references) but overwrite their values
    const fresh = ex.inst;
    if (this.inst) {
      Object.assign(this.inst.fg, fresh.fg);
      Object.assign(this.inst.psu.ch1, fresh.psu.ch1); Object.assign(this.inst.psu.ch2, fresh.psu.ch2);
      this.inst.psu.mode = fresh.psu.mode; this.inst.psu.on = true;
      const S = this.inst.scope, F = fresh.scope;
      S.tdiv = F.tdiv; S.hpos = 0; S.run = true; S.xy = false; S.math = false;
      F.ch.forEach((c, i) => Object.assign(S.ch[i], c));
      Object.assign(S.trig, F.trig);
      S.hmode = F.hmode; // every example opens in its own horizontal mode (Roll unless it asks for Sweep)
      if (fresh.dmm.mode !== this.inst.dmm.mode) Object.assign(this.inst.dmm, { mode: fresh.dmm.mode, range: fresh.dmm.range });
    } else this.inst = fresh;
    this.sel = null;
    if (rebuild) this.afterChange(true);
  }

  // ---------- edits ----------
  pushUndo() {
    this.undoStack.push(JSON.stringify(this.state)); if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
  }
  undo() { if (!this.undoStack.length) return; this.redoStack.push(JSON.stringify(this.state)); this.state = JSON.parse(this.undoStack.pop()); this.sel = null; this.afterChange(); }
  redo() { if (!this.redoStack.length) return; this.undoStack.push(JSON.stringify(this.state)); this.state = JSON.parse(this.redoStack.pop()); this.sel = null; this.afterChange(); }
  afterChange(refreshPanels = false) {
    this.rebuild(); this.board.render(); this.renderProps(); this.save(); this.circuit?.update();
    if (refreshPanels) { this.scope.refresh(); this.fg.refresh(); this.psu.refresh(); this.dmm.refresh(); }
  }

  addPart(part) {
    this.pushUndo();
    const p = { ...part, id: newId('p') };
    this.state.parts.push(p);
    this.sel = { kind: 'part', id: p.id };
    if (!this.placingSticky) this.stopPlacing();
    this.afterChange();
  }
  movePart(id, gx, gy) { this.pushUndo(); const p = this.state.parts.find((q) => q.id === id); p.gx = gx; p.gy = gy; this.afterChange(); }
  addWire(a, b) {
    if (this.state.wires.some((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a))) return;
    this.pushUndo(); const w = { id: newId('w'), a, b, color: this.wireColor }; this.state.wires.push(w); this.afterChange();
  }
  deleteSelected() {
    if (!this.sel) return;
    this.pushUndo();
    if (this.sel.kind === 'part') this.state.parts = this.state.parts.filter((p) => p.id !== this.sel.id);
    else this.state.wires = this.state.wires.filter((w) => w.id !== this.sel.id);
    this.sel = null; this.afterChange();
  }
  rotateSelected() {
    if (this.placing) { this.placing.rot = (this.placing.rot + 90) % 360; this.board.renderOverlay(); return; }
    if (this.sel?.kind !== 'part') return;
    const p = this.state.parts.find((q) => q.id === this.sel.id);
    const rot = (p.rot + 90) % 360;
    if (!this.board.validPlacement({ ...p, rot })) { this.toast('No room to rotate here: a lead would land off the board.'); return; }
    this.pushUndo(); p.rot = rot; this.afterChange();
  }
  // Change one property. Parts with els.live apply it in place (no restart); others rebuild the circuit.
  // quiet: only store and apply it (the caller re-renders).
  setProp(part, key, value, quiet = false) {
    part.props[key] = value;
    const live = this.net?.partEls[part.id]?.els.live;
    const handled = live ? live(resolveProps(part.type, part.props)) !== false : false; // live() returns false to ask for a rebuild
    if (!handled && !quiet) this.rebuild();
    if (quiet) return;
    this.board.renderParts(); this.save();
    if (this.sel?.id === part.id) { if (PARTS[part.type].props.find((q) => q.key === key)?.kind === 'range') this.syncPropInputs(part); else this.renderProps(); }
  }
  select(sel) { this.sel = sel; this.board.render(); this.renderProps(); this.circuit?.mark(); }
  startPlacing(type) { this.placing = { type, rot: 0, props: defaultProps(type) }; this.sel = null; this.board.pendingWire = null; this.renderPalette(); this.renderProps(); }
  stopPlacing() { if (!this.placing) return; this.placing = null; this.renderPalette(); }

  // ---------- simulation ----------
  rebuild() {
    this.net = buildCircuit(this.state, this.inst);
    this.applySolver();
    this.pinAt = {}; // hole → "part pin" for the hover tooltip (board headers have dozens of pins)
    for (const part of this.state.parts) {
      const labels = pinLabels(part.type, part.props), name = PARTS[part.type].name.replace(/ \(.*\)$/, '');
      if (labels.length > 3) partPins(part).forEach((hole, i) => hole && (this.pinAt[hole] = `${name} · ${labels[i]}`));
    }
    this.invalid = new Set(this.net.invalid);
    this.recorder.clear();
    this.reverseCaps = new Set();
  }
  applySolver() {
    const c = this.net.circuit, k = this.cfg;
    c.maxIter = k.maxIter; c.abstol = k.abstol; c.reltol = k.reltol; c.maxHalvings = k.maxHalvings;
  }
  // Called by the advanced settings panel after `key` changes.
  applySettings(key) {
    const k = this.cfg;
    if (['maxIter', 'abstol', 'reltol', 'maxHalvings'].includes(key)) this.applySolver();
    else if (key === 'acHz') this.recorder.acHz = k.acHz;
    else if (key === 'buffer' && this.recorder.cap !== k.buffer) {
      const gen = this.recorder.gen || 0;
      this.recorder = new Recorder(k.buffer); this.recorder.acHz = k.acHz; this.recorder.gen = gen + 1;
    } else if (key === 'traceWidth' || key === 'traceGlow' || key === 'afterglow') this.scope.glow = [];
    else if (key === 'perf' || key === 'readoutHz') this.slowUpdate();
    this.scope.refresh();
  }
  chooseDt() {
    const S = this.inst.scope, fg = this.inst.fg, sweep = S.tdiv * 10;
    let dt = sweep / (this.scope?.rolling() ? this.cfg.rollSamples : this.cfg.sweepSamples); // rolling: more samples per screen so the scroll is smooth
    if (fg.on && fg.wave !== 'dc') dt = Math.min(dt, 1 / fg.freq / (fg.wave === 'sine' ? 100 : 200));
    return Math.max(dt, sweep / 20000, 1e-9);
  }
  frame(now) {
    const realDt = Math.min(0.1, (now - this.lastFrame) / 1000); this.lastFrame = now;
    if (!this.paused && this.net) {
      const c = this.net.circuit, dt = this.chooseDt(), k = this.scope.timeScale();
      // real time, like a real bench (slow sweeps draw across the screen as they happen), or slow motion while the
      // scope rolls; the frame budget caps heavy circuits
      const target = realDt * k + (this.lag || 0);
      const t0 = c.t, start = performance.now(), coup = this.inst.scope.ch.map((x) => x.coupling);
      const { ch1, ch2, dmm } = this.net;
      let steps = 0;
      while (c.t - t0 < target && steps < this.cfg.maxSteps) {
        c.step(dt);
        this.recorder.push(c.t, c.v(ch1), c.v(ch2), dmm.read(c), coup, dt);
        steps++;
        if ((steps & 63) === 0 && performance.now() - start > this.cfg.frameBudget) break;
      }
      this.lag = Math.max(-0.1 * k, Math.min(0.1 * k, target - (c.t - t0))); // carry the remainder so long steps stay locked to the clock
      this.simRate = 0.9 * this.simRate + 0.1 * ((c.t - t0) / Math.max(realDt, 1e-3));
      this.stepsPerFrame = steps; this.frameMs = performance.now() - start;
    }
    this.fps = 0.95 * (this.fps || 60) + 0.05 * (1 / Math.max(realDt, 1e-3));
    this.scope.acquire(); this.scope.draw();
    if (now - this.lastSlow > 1000 / this.cfg.readoutHz) { this.lastSlow = now; this.slowUpdate(); }
    requestAnimationFrame((t) => this.frame(t));
  }
  slowUpdate() {
    this.psu.update(); this.dmm.update();
    let dirty = false, persist = false;
    for (const part of this.state.parts) {
      const pe = this.net.partEls[part.id], mon = PARTS[part.type].monitor; if (!pe || !mon) continue;
      const sim = mon(pe.els, part);
      if (sim === undefined || sim === null) continue;
      if (sim.changed) { persist = true; dirty = true; continue; } // a fuse blew or a breaker tripped: keep it in the saved state
      const key = JSON.stringify(sim);
      if (key !== part.simKey) { part.sim = sim; part.simKey = key; dirty = true; }
    }
    if (persist) { this.save(); if (this.sel) this.renderProps(); }
    if (dirty) this.board.renderParts();
    this.updatePinVoltages(); this.renderChecks(); this.circuit.update();
    const c = this.net.circuit;
    const bad = this.invalid.size ? `<span class="bad">${this.invalid.size} part(s) off the board</span>` : '';
    const perf = this.cfg.perf ? `<span>${Math.round(this.fps || 0)} fps · ${this.stepsPerFrame || 0} steps/frame · ${(this.frameMs || 0).toFixed(1)} ms</span>` : '';
    const fail = c.stats.failures ? `<span class="bad">convergence retries: ${c.stats.failures}</span>` : '';
    document.getElementById('statusInfo').innerHTML =
      `<span>${this.stopped ? 'Stopped' : this.paused ? 'Paused' : 'Running'} · t = ${formatValue(c.t, 's')}</span><span>Speed ${formatValue(this.simRate, 's', 2)}/s</span>
       <span>Step ${formatValue(this.chooseDt(), 's', 2)}</span><span>${this.state.parts.length} parts · ${this.state.wires.length} wires · ${c.size} unknowns</span>${perf}${bad}${fail}`;
  }

  // ---------- inspection ----------
  connectedStrips(key) {
    const parent = {}; const find = (k) => { while (parent[k] && parent[k] !== k) k = parent[k]; return k; };
    const union = (a, b) => { parent[a] ||= a; parent[b] ||= b; a = find(a); b = find(b); if (a !== b) parent[a] = b; };
    for (const e of EARTHED) union(e, 'GND');
    for (const w of this.state.wires) union(stripKey(w.a), stripKey(w.b));
    parent[key] ||= key;
    const r = find(key), out = new Set();
    for (const k in parent) if (find(k) === r) out.add(k);
    return out;
  }
  showTooltip(hole, e) {
    const tip = document.getElementById('tooltip');
    if (!hole || !this.net) { tip.hidden = true; return; }
    const node = this.net.nodeOfHole(hole);
    const v = this.net.circuit.v(node);
    const j = JACK_BY_NAME[hole];
    const pin = this.pinAt?.[hole];
    tip.textContent = `${j ? j.group + ' ' + j.label : hole}${pin ? '  ' + pin : ''}  ${node === 0 ? 'earth (0 V)' : formatValue(v, 'V', 4)}`;
    const r = document.getElementById('workspace').getBoundingClientRect();
    tip.style.left = e.clientX - r.left + 14 + 'px'; tip.style.top = e.clientY - r.top + 14 + 'px'; tip.hidden = false;
  }
  toast(msg) {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const t = h('div', { class: 'toast' }, msg);
    document.body.append(t); setTimeout(() => t.remove(), 5000);
  }
  applyTheme(theme) {
    const dark = theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const b = document.getElementById('btnTheme');
    if (b) { b.replaceChildren(icon(dark ? 'sun' : 'moon')); b.title = dark ? 'Switch to the light theme' : 'Switch to the dark theme'; }
  }

  // ---------- side panels ----------
  // ---------- parts dock ----------
  // A dock at the bottom of the board: one tile per group. Hovering magnifies the tiles and opens a stack above
  // the tile listing that group's parts under type sub-headings. The search tile (or "/") searches every part.
  buildDock() {
    const dock = document.getElementById('dock'), stack = document.getElementById('stack');
    waveList(stack, '.part-row');
    const byCat = {};
    for (const [type, def] of Object.entries(PARTS)) (byCat[def.cat] ||= []).push([type, def]);
    for (const c in byCat) byCat[c].sort((a, b) => a[1].name.localeCompare(b[1].name, undefined, { numeric: true }));
    const known = GROUPS.flatMap((g) => g[1]);
    const groups = [...GROUPS, ...Object.keys(byCat).filter((c) => !known.includes(c)).map((c) => [c, [c]])];
    this.groupOf = {};
    for (const [title, cats] of groups) for (const c of cats) for (const [t] of byCat[c] || []) this.groupOf[t] = title;

    const tile = (key, title, glyph) => {
      const b = h('button', { class: 'dock-i', 'aria-label': title, 'data-key': key }, h('span', { class: 'tile' }), h('span', { class: 'dock-tip' }, title));
      b.querySelector('.tile').innerHTML = `<svg viewBox="0 0 32 32">${glyph}</svg>`;
      return b;
    };
    const icons = groups.map(([title]) => tile(title, title, DOCK_GLYPHS[title] || DOCK_GLYPHS.default));
    const searchIcon = tile('search', 'Search parts  /', DOCK_GLYPHS.search);
    const gearIcon = tile('settings', 'Advanced settings', DOCK_GLYPHS.settings);
    gearIcon.addEventListener('click', () => { close(true); this.settings.toggle(gearIcon); });
    dock.replaceChildren(...icons, h('span', { class: 'dock-sep' }), searchIcon, gearIcon);
    const all = [...icons, searchIcon], mag = [...all, gearIcon]; // the gear opens on click only, not on hover
    this.dockIcons = icons;

    // stack contents
    const row = (type, def) => {
      const b = h('button', { class: 'part-row' + (this.placing?.type === type ? ' on' : ''), title: def.info || def.name, 'data-type': type, onclick: () => {
        this.placing?.type === type ? this.stopPlacing() : this.startPlacing(type);
        close(true);
      } }, h('span', { class: 'pr-t' }, ...nameParts(def.name)));
      return b;
    };
    const nameParts = (name) => { // "Nano-type board (ATmega328P)" → name, then the bracket muted
      const i = name.indexOf(' ('); return i < 0 ? [name] : [name.slice(0, i), h('span', { class: 'pr-s' }, name.slice(i))];
    };
    const cols = (el) => { // 1–3 columns of about 11 lines each; sections stay whole, so drop columns they would leave empty
      const secs = [...el.children].map((s) => s.querySelectorAll('.part-row, .sub-h').length), lines = secs.reduce((a, b) => a + b, 0);
      let n = Math.max(1, Math.min(3, Math.ceil(lines / 11)));
      const cap = Math.max(...secs, Math.ceil(lines / n));
      let used = secs.length ? 1 : 0, fill = 0;
      for (const k of secs) { if (fill && fill + k > cap) { used++; fill = 0; } fill += k; }
      n = Math.max(1, Math.min(n, used));
      const longest = Math.max(0, ...[...el.querySelectorAll('.part-row')].map((r) => r.textContent.length));
      const w = Math.round(Math.min(290, Math.max(206, longest * 6.2 + 24)));
      el.style.columnCount = n; el.style.width = n * w + 'px'; return el;
    };
    const section = (cat, list, showHead) => h('div', { class: 'sub' }, showHead ? h('div', { class: 'sub-h' }, cat) : null, ...list.map(([t, d]) => row(t, d)));
    const groupBody = (title) => {
      const cats = groups.find((g) => g[0] === title)[1].filter((c) => byCat[c]);
      const n = cats.reduce((k, c) => k + byCat[c].length, 0);
      return [h('div', { class: 'stack-h' }, h('span', {}, title), h('span', { class: 'count' }, String(n))),
        cols(h('div', { class: 'stack-b' }, ...cats.map((c) => section(c, byCat[c], cats.length > 1))))];
    };
    const search = h('input', { id: 'partSearch', type: 'search', placeholder: 'Search parts', autocomplete: 'off', spellcheck: 'false' });
    const results = h('div', { class: 'stack-b' });
    const runSearch = () => {
      const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const secs = [];
      for (const [title, cats] of groups) for (const c of cats) {
        const hits = (byCat[c] || []).filter(([t, d]) => words.every((w) => (d.name + ' ' + c + ' ' + title + ' ' + t).toLowerCase().includes(w)));
        if (hits.length) secs.push(section(c, hits, true));
      }
      results.replaceChildren(...(secs.length ? secs : [h('div', { class: 'empty' }, 'No matching parts.')]));
      cols(results); results.style.width = Math.max(412, parseFloat(results.style.width)) + 'px';
      if (openKey === 'search') place(searchIcon);
    };
    search.addEventListener('input', runSearch);
    search.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { search.value = ''; close(true); }
      if (e.key === 'Enter') results.querySelector('.part-row')?.click();
    });

    // open / close
    let openKey = null, openT = 0, closeT = 0;
    const place = (icon) => { // the stack floats above the dock over the whole page, like a macOS stack
      const ir = icon.getBoundingClientRect(), top = dock.getBoundingClientRect().top;
      stack.style.maxHeight = Math.max(160, top - 60) + 'px';
      const sw = stack.offsetWidth, cx = ir.left + ir.width / 2;
      const left = Math.max(8, Math.min(window.innerWidth - sw - 8, cx - sw / 2));
      stack.style.left = left + 'px'; stack.style.setProperty('--arrow', cx - left + 'px');
      stack.style.bottom = window.innerHeight - top + 10 + 'px';
    };
    const open = (key) => {
      clearTimeout(closeT); clearTimeout(openT);
      if (openKey === key) return;
      openKey = key;
      if (key === 'search') { stack.replaceChildren(h('div', { class: 'stack-h' }, search), results); runSearch(); }
      else stack.replaceChildren(...groupBody(key));
      stack.className = key === 'search' ? 'search' : '';
      stack.hidden = false;
      all.forEach((i) => i.classList.toggle('open', i.dataset.key === key));
      place(all.find((i) => i.dataset.key === key));
      if (key === 'search') search.focus();
    };
    const close = (now) => {
      clearTimeout(openT); clearTimeout(closeT);
      const doIt = () => { openKey = null; stack.hidden = true; all.forEach((i) => i.classList.remove('open')); };
      if (now) doIt(); else closeT = setTimeout(() => { if (openKey === 'search' && document.activeElement === search && search.value) return; doIt(); }, 320);
    };
    this.openSearch = () => { open('search'); search.select(); };

    for (const i of all) {
      i.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'mouse') return; clearTimeout(openT); openT = setTimeout(() => open(i.dataset.key), openKey ? 0 : 110); });
      i.addEventListener('pointerleave', () => clearTimeout(openT));
      i.addEventListener('click', () => (openKey === i.dataset.key && i.dataset.key !== 'search' ? close(true) : open(i.dataset.key)));
    }
    for (const el of [dock, stack]) {
      el.addEventListener('pointerenter', () => clearTimeout(closeT));
      el.addEventListener('pointerleave', () => close());
    }
    document.addEventListener('pointerdown', (e) => { if (openKey && !stack.contains(e.target) && !dock.contains(e.target)) close(true); });

    // magnification: tiles grow with closeness to the pointer, measured against their resting positions
    const BASE = 40, GROW = 0.5, REACH = 110;
    let rest = null;
    dock.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      if (!rest) rest = mag.map((i) => { const r = i.getBoundingClientRect(); return r.left + r.width / 2; });
      mag.forEach((i, k) => {
        const d = Math.abs(e.clientX - rest[k]) / REACH;
        const sc = 1 + GROW * (d < 1 ? Math.cos((d * Math.PI) / 2) ** 2 : 0);
        i.style.setProperty('--sz', (BASE * sc).toFixed(1) + 'px');
      });
    });
    dock.addEventListener('pointerleave', () => { rest = null; mag.forEach((i) => i.style.removeProperty('--sz')); });

    this.board.bottomPad = 78;
    this.board.fit();
  }
  renderPalette() {
    const g = this.placing && this.groupOf[this.placing.type];
    (this.dockIcons || []).forEach((i) => i.classList.toggle('active', i.dataset.key === g));
    document.querySelectorAll('#stack .part-row').forEach((b) => b.classList.toggle('on', b.dataset.type === this.placing?.type));
  }

  // Inspector: floats at the top right of the board while placing or editing. With nothing selected it shrinks to an
  // "About this experiment" pill (only when the loaded experiment has notes).
  renderProps() {
    const el = document.getElementById('props'); el.innerHTML = ''; this.pinSpans = null; this.propKnobs = [];
    el.hidden = false; el.className = '';
    const head = (title, onClose) => h('div', { class: 'insp-h' }, h('h3', {}, title),
      h('button', { class: 'icon flat', title: 'Close (Esc)', 'aria-label': 'Close', onclick: onClose }, icon('close')));
    if (this.placing) {
      const def = PARTS[this.placing.type];
      el.append(head(def.name, () => { this.stopPlacing(); this.renderProps(); }), h('p', { class: 'info' }, 'Click a hole to drop it — the first lead goes where you click. R rotates, Esc cancels.'), def.info ? h('p', { class: 'info' }, def.info) : null);
      return;
    }
    if (this.sel?.kind === 'part') {
      const part = this.state.parts.find((p) => p.id === this.sel.id); if (!part) return;
      const def = PARTS[part.type];
      el.append(head(def.name, () => this.select(null)));
      if (def.info) el.append(h('p', { class: 'info' }, def.info));
      const pins = this.net.partEls[part.id];
      for (const pr of def.props) {
        if (pr.hidden) continue;
        let input;
        const cur = part.props[pr.key] ?? pr.def;
        if (pr.kind === 'select') input = popMenu({ items: pr.options.map((o) => [o, o]), get: () => part.props[pr.key] ?? pr.def, set: (v) => { this.pushUndo(); this.setProp(part, pr.key, v); } });
        else if (pr.kind === 'range') {
          const k = knob({ label: pr.label, min: pr.min ?? 0, max: pr.max ?? 1, step: pr.step ?? 0.005, def: pr.def, fmt: pr.fmt || ((v) => String(v)), inv: pr.inv,
            get: () => Number(part.props[pr.key] ?? pr.def), set: (v) => this.setProp(part, pr.key, v) });
          k.classList.add('row'); this.propKnobs.push(k);
          el.append(h('div', { class: 'field' }, k));
          continue;
        } else if (pr.kind === 'bool') {
          input = h('input', { type: 'checkbox', onchange: () => { this.pushUndo(); this.setProp(part, pr.key, input.checked); } }); input.checked = !!cur;
          input.dataset.key = pr.key;
          el.append(h('div', { class: 'field check' }, h('label', {}, input, pr.label)));
          continue;
        } else {
          input = h('input', { type: 'text', value: cur, spellcheck: 'false', onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') input.blur(); },
            onchange: () => {
              const v = resolveProps(part.type, { ...part.props, [pr.key]: input.value })[pr.key];
              if (!isFinite(v) || (!pr.signed && !(v > 0))) { this.toast('Could not read that value. Try 4.7k, 100n, 10u, 2.2M…'); input.value = part.props[pr.key]; return; }
              this.pushUndo(); this.setProp(part, pr.key, input.value); this.renderProps();
            } });
        }
        input.dataset.key = pr.key;
        const right = pr.unit ? h('span', {}, pr.unit) : null;
        el.append(h('div', { class: 'field' }, h('label', {}, h('span', {}, pr.label), right), input));
      }
      if (def.checks && pins) {
        this.checkEl = h('ul', { class: 'checks' }); this.checkKey = null;
        el.append(h('div', { class: 'sect' }, 'Connection check'), this.checkEl);
        this.renderChecks();
      } else this.checkEl = null;
      if (pins) {
        const labels = pinLabels(part.type, part.props);
        this.pinSpans = labels.map(() => h('span', {}, '—'));
        el.append(h('div', { class: 'sect' }, 'Pin voltages'),
          h('div', { class: 'pins' }, ...labels.flatMap((l, i) => [h('span', {}, l), this.pinSpans[i]])));
        this.updatePinVoltages();
      } else el.append(h('p', { class: 'info warnline' }, 'A lead is off the board: move or rotate this part.'));
      el.append(h('div', { class: 'actions' }, h('button', { onclick: () => this.rotateSelected() }, 'Rotate'), h('button', { class: 'danger', onclick: () => this.deleteSelected() }, 'Delete')));
      return;
    }
    if (this.sel?.kind === 'wire') {
      const w = this.state.wires.find((x) => x.id === this.sel.id); if (!w) return;
      const sel = popMenu({ items: WIRE_COLORS.map((c) => [c, c]), get: () => w.color, set: (v) => { this.pushUndo(); w.color = v; this.afterChange(); }, swatch: (c) => WIRE_RGB[c] });
      el.append(head('Wire', () => this.select(null)), h('p', { class: 'info' }, `${w.a} ↔ ${w.b}`), h('div', { class: 'field' }, h('label', {}, h('span', {}, 'Colour')), sel),
        h('div', { class: 'actions' }, h('span'), h('button', { class: 'danger', onclick: () => this.deleteSelected() }, 'Delete')));
      return;
    }
    if (!this.note) { el.hidden = true; return; }
    el.className = 'pill' + (this.noteOpen ? ' open' : '');
    el.append(h('button', { class: 'note-t', 'aria-expanded': String(!!this.noteOpen), onclick: () => { this.noteOpen = !this.noteOpen; this.renderProps(); } },
      icon('chev'), 'About this experiment'));
    if (this.noteOpen) el.append(h('p', { class: 'note-b' }, this.note));
  }
  updatePinVoltages() {
    if (this.sel?.kind !== 'part' || !this.pinSpans) return;
    const pe = this.net?.partEls[this.sel.id]; if (!pe) return;
    pe.nodes.forEach((n, i) => { if (this.pinSpans[i]) { const v = this.net.circuit.v(n); this.pinSpans[i].textContent = formatValue(Math.abs(v) < 1e-6 ? 0 : v, 'V', 4); } });
  }
  renderChecks() { // the selected part's connection check (microcontrollers and modules), refreshed with the readouts
    if (!this.checkEl || this.sel?.kind !== 'part') return;
    const part = this.state.parts.find((p) => p.id === this.sel.id), list = part?.sim?.checks;
    if (!list) { this.checkEl.replaceChildren(h('li', { class: 'off' }, 'Checking…')); return; }
    const key = JSON.stringify(list); if (key === this.checkKey) return; this.checkKey = key;
    this.checkEl.replaceChildren(...list.map(([lvl, text]) => h('li', { class: lvl }, text)));
  }
  syncPropInputs() { (this.propKnobs || []).forEach((k) => k.refresh()); }

  // run: simulate; pause: freeze where it is; stop: reset to t = 0 and hold.
  setRun(mode) {
    if (mode === 'stop') { this.rebuild(); this.scope.trace = null; }
    this.paused = mode !== 'run'; this.stopped = mode === 'stop';
    const run = document.getElementById('btnRun');
    run.replaceChildren(icon(this.paused ? 'play' : 'pause'));
    run.title = (this.paused ? 'Run' : 'Pause') + ' (Space)'; run.setAttribute('aria-label', this.paused ? 'Run' : 'Pause');
    document.getElementById('btnStop').disabled = this.stopped;
    if (this.net) this.slowUpdate();
  }

  bindTopbar() {
    // experiments: a pop-out menu that opens on hover, grouped like the dock's stacks
    const grouped = EXAMPLE_GROUPS.flatMap(([, names]) => names), rest = Object.keys(EXAMPLES).filter((k) => k !== 'Blank board' && !grouped.includes(k));
    const exItems = [['Blank board', 'Blank board', 'An empty breadboard with default instruments'],
      ...[...EXAMPLE_GROUPS, ...(rest.length ? [['More', rest]] : [])].flatMap(([head, names]) => [{ head }, ...names.filter((n) => EXAMPLES[n]).map((n) => [n, n])])];
    const exMenu = popMenu({ items: exItems, get: () => null, set: (v) => this.applyExample(v), placeholder: 'Experiments', hover: true, colWidth: 330,
      title: 'Load a ready-made experiment', cls: 'wide' });
    exMenu.id = 'exampleSelect'; document.getElementById('exampleSelect').replaceWith(exMenu);
    const wireMenu = popMenu({ items: Object.keys(WIRE_RGB).map((c) => [c, c]), get: () => this.wireColor, set: (v) => (this.wireColor = v),
      swatch: (c) => WIRE_RGB[c], hover: true, title: 'Colour for new wires' });
    wireMenu.id = 'wireColor'; document.getElementById('wireColor').replaceWith(wireMenu);
    document.getElementById('btnUndo').onclick = () => this.undo();
    document.getElementById('btnRedo').onclick = () => this.redo();
    document.getElementById('btnNew').onclick = () => { this.applyExample('Blank board'); this.toast(`New project. ${KEYS.undo} brings the previous board back.`); };
    document.getElementById('btnClear').onclick = () => {
      if (!this.state.parts.length && !this.state.wires.length) return this.toast('The board is already empty.');
      this.pushUndo(); this.state = { parts: [], wires: [] }; this.note = ''; this.sel = null; this.afterChange();
      this.toast(`Board cleared. ${KEYS.undo} undoes it.`);
    };
    document.getElementById('btnCircuit').onclick = () => this.circuit.toggle();
    document.getElementById('btnUndo').title = `Undo (${KEYS.undo})`;
    document.getElementById('btnRedo').title = `Redo (${KEYS.redo})`;
    document.getElementById('btnSave').title += ` (${KEYS.save})`;
    document.getElementById('btnLoad').title += ` (${KEYS.open})`;
    document.querySelector('#status .keys').innerHTML = [['R', 'rotate'], [KEYS.del, 'delete'], ['Esc', 'cancel'], [KEYS.undo, 'undo'], [KEYS.redo, 'redo'],
      ['Space', 'play / pause'], ['C', 'circuit'], ['/', 'search']].map(([k, v]) => `<span><kbd>${k}</kbd> ${v}</span>`).join('');
    document.getElementById('btnTheme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem(STORE + '-theme', t); this.applyTheme(t); };
    document.getElementById('btnSave').onclick = () => {
      const blob = new Blob([JSON.stringify({ state: this.state, inst: this.inst, note: this.note }, null, 1)], { type: 'application/json' });
      const a = h('a', { href: URL.createObjectURL(blob), download: 'circuit.json' }); a.click(); URL.revokeObjectURL(a.href);
    };
    const fi = document.getElementById('fileInput');
    document.getElementById('btnLoad').onclick = () => fi.click();
    fi.onchange = async () => {
      try {
        const d = JSON.parse(await fi.files[0].text());
        this.pushUndo(); this.state = d.state; this.note = d.note || '';
        this.mergeInst(d.inst); this.save(); location.reload(); // panels rebind to the loaded settings
      } catch { this.toast('That file is not a saved circuit.'); }
      fi.value = '';
    };
    document.getElementById('btnRun').onclick = () => this.setRun(this.paused ? 'run' : 'pause');
    document.getElementById('btnStop').onclick = () => this.setRun('stop');
    this.setRun('run');
    document.getElementById('btnHelp').onclick = () => document.getElementById('help').showModal();
    document.getElementById('zoomCtl').addEventListener('click', (e) => {
      const z = e.target.dataset.zoom; if (z === 'in') this.board.zoom(0.8); else if (z === 'out') this.board.zoom(1.25); else if (z === 'fit') this.board.fit();
    });
  }
  bindSplitter() {
    const handle = document.getElementById('splitter'), layout = document.getElementById('layout'), inst = document.getElementById('instruments');
    // Collapsed instrument cards are remembered; the bench then shrinks to fit what is left open.
    const shut = new Set(JSON.parse(localStorage.getItem(STORE + '-cards') || '[]'));
    for (const c of inst.querySelectorAll('.card')) if (shut.has(c.id)) { c.classList.add('collapsed'); c.querySelector('.card-t')?.setAttribute('aria-expanded', 'false'); }
    const fitBench = () => { // tall enough for the open cards, never more than 55 % of the window
      layout.style.setProperty('--inst-h', '0px');
      layout.style.setProperty('--inst-h', Math.round(Math.min(window.innerHeight * 0.55, Math.max(60, inst.scrollHeight))) + 'px');
    };
    inst.addEventListener('cardtoggle', () => {
      localStorage.setItem(STORE + '-cards', JSON.stringify([...inst.querySelectorAll('.card.collapsed')].map((c) => c.id)));
      localStorage.removeItem(STORE + '-split'); fitBench(); this.board.fit();
    });
    const saved = Number(localStorage.getItem(STORE + '-split'));
    if (saved) layout.style.setProperty('--inst-h', saved + 'px'); else fitBench();
    let drag = null;
    handle.addEventListener('pointerdown', (e) => { drag = { y: e.clientY, h: document.getElementById('instruments').offsetHeight }; handle.setPointerCapture(e.pointerId); });
    handle.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const hgt = Math.max(60, Math.min(window.innerHeight - 48 - 26 - 220, drag.h + (e.clientY - drag.y))); // instruments sit above the splitter
      layout.style.setProperty('--inst-h', hgt + 'px'); localStorage.setItem(STORE + '-split', hgt);
    });
    handle.addEventListener('pointerup', () => (drag = null));
  }
  bindKeys() {
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); }
      else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); document.getElementById('btnSave').click(); }
      else if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); document.getElementById('btnLoad').click(); }
      else if (mod) return;
      else if (e.key === 'c' || e.key === 'C') this.circuit.toggle();
      else if (e.key === 'r' || e.key === 'R') this.rotateSelected();
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.deleteSelected(); }
      else if (e.key === 'Escape') { this.board.cancel(); this.select(null); }
      else if (e.key === ' ') { e.preventDefault(); this.setRun(this.paused ? 'run' : 'pause'); }
      else if (e.key === '/') { e.preventDefault(); this.openSearch(); }
    });
  }
}

window.lab = new App();

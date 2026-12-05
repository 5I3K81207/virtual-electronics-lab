// Application shell: state, undo, simulation loop, palette, properties panel, persistence.
import { BoardView } from './board.js';
import { Scope } from './scope.js';
import { buildFG, buildPSU, buildDMM } from './panels.js';
import { h } from './widgets.js';
import { PARTS, CATEGORIES, defaultProps, resolveProps, pinLabels } from '../board/parts.js';
import { buildCircuit, defaultInstruments } from '../sim/netlist.js';
import { Recorder } from '../sim/recorder.js';
import { EXAMPLES } from '../examples.js';
import { exampleState, newId } from '../state.js';
import { stripKey, JACK_BY_NAME, EARTHED } from '../board/geometry.js';
import { formatValue } from '../sim/units.js';

const STORE = 'virtual-lab-v1';
const WIRE_COLORS = ['red', 'black', 'blue', 'yellow', 'green', 'orange', 'white', 'grey', 'cyan', 'purple'];
const FRAME_BUDGET_MS = 10, MAX_STEPS = 6000;

class App {
  constructor() {
    this.state = { parts: [], wires: [] };
    this.inst = defaultInstruments();
    this.sel = null; this.placing = null; this.wireColor = 'red';
    this.undoStack = []; this.redoStack = [];
    this.invalid = new Set(); this.recorder = new Recorder(); this.paused = false;
    this.note = '';
    this.load();
    this.board = new BoardView(document.getElementById('board'), this);
    this.scope = new Scope(document.getElementById('scope'), this);
    this.fg = buildFG(document.getElementById('fgen'), this);
    this.psu = buildPSU(document.getElementById('psu'), this);
    this.dmm = buildDMM(document.getElementById('dmm'), this);
    this.applyTheme(localStorage.getItem(STORE + '-theme'));
    this.buildPalette(); this.bindTopbar(); this.bindKeys(); this.bindSplitter();
    this.rebuild(); this.board.render(); this.renderProps();
    this.lastFrame = performance.now(); this.lastSlow = 0; this.simRate = 0;
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---------- persistence ----------
  load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE));
      if (saved && saved.state) { this.state = saved.state; this.mergeInst(saved.inst); this.note = saved.note || ''; return; }
    } catch { /* ignore corrupt storage */ }
    this.applyExample('Half-wave rectifier', false);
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
    this.state = ex.state; this.note = ex.note;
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
    this.rebuild(); this.board.render(); this.renderProps(); this.save();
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
    if (live) live(resolveProps(part.type, part.props)); else if (!quiet) this.rebuild();
    if (quiet) return;
    this.board.renderParts(); this.save();
    if (this.sel?.id === part.id) { if (PARTS[part.type].props.find((q) => q.key === key)?.kind === 'range') this.syncPropInputs(part); else this.renderProps(); }
  }
  select(sel) { this.sel = sel; this.board.render(); this.renderProps(); }
  startPlacing(type) { this.placing = { type, rot: 0, props: defaultProps(type) }; this.sel = null; this.board.pendingWire = null; this.renderPalette(); this.renderProps(); }
  stopPlacing() { if (!this.placing) return; this.placing = null; this.renderPalette(); }

  // ---------- simulation ----------
  rebuild() {
    this.net = buildCircuit(this.state, this.inst);
    this.invalid = new Set(this.net.invalid);
    this.recorder.clear();
    this.reverseCaps = new Set();
  }
  chooseDt() {
    const S = this.inst.scope, fg = this.inst.fg, sweep = S.tdiv * 10;
    let dt = sweep / 500;
    if (fg.on && fg.wave !== 'dc') dt = Math.min(dt, 1 / fg.freq / (fg.wave === 'sine' ? 100 : 200));
    return Math.max(dt, sweep / 20000, 1e-9);
  }
  frame(now) {
    const realDt = Math.min(0.1, (now - this.lastFrame) / 1000); this.lastFrame = now;
    if (!this.paused && this.net) {
      const c = this.net.circuit, dt = this.chooseDt(), sweep = this.inst.scope.tdiv * 10;
      const target = Math.max(sweep * 1.2, realDt); // aim for real time; the frame budget caps heavy circuits
      const t0 = c.t, start = performance.now(), coup = this.inst.scope.ch.map((x) => x.coupling);
      const { ch1, ch2, dmm } = this.net;
      let steps = 0;
      while (c.t - t0 < target && steps < MAX_STEPS) {
        c.step(dt);
        this.recorder.push(c.t, c.v(ch1), c.v(ch2), dmm.read(c), coup, dt);
        steps++;
        if ((steps & 63) === 0 && performance.now() - start > FRAME_BUDGET_MS) break;
      }
      this.simRate = 0.9 * this.simRate + 0.1 * ((c.t - t0) / Math.max(realDt, 1e-3));
      this.stepsPerFrame = steps;
    }
    this.scope.acquire(); this.scope.draw();
    if (now - this.lastSlow > 200) { this.lastSlow = now; this.slowUpdate(); }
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
    this.updatePinVoltages();
    const c = this.net.circuit;
    const bad = this.invalid.size ? `<span class="bad">${this.invalid.size} part(s) off the board</span>` : '';
    const fail = c.stats.failures ? `<span class="bad">convergence retries: ${c.stats.failures}</span>` : '';
    document.getElementById('status').innerHTML =
      `<span>${this.paused ? 'Paused' : 'Running'} · t = ${formatValue(c.t, 's')}</span><span>Speed ${formatValue(this.simRate, 's', 2)}/s</span>
       <span>Step ${formatValue(this.chooseDt(), 's', 2)}</span><span>${this.state.parts.length} parts · ${this.state.wires.length} wires · ${c.size} unknowns</span>${bad}${fail}`;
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
    tip.textContent = `${j ? j.group + ' ' + j.label : hole}  ${node === 0 ? 'earth (0 V)' : formatValue(v, 'V', 4)}`;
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
  }

  // ---------- side panels ----------
  buildPalette() {
    const list = document.getElementById('partList'), search = document.getElementById('partSearch');
    const closed = new Set(JSON.parse(localStorage.getItem(STORE + '-closed') || '[]'));
    this.palBtns = {};
    const byCat = {};
    for (const [type, def] of Object.entries(PARTS)) (byCat[def.cat] ||= []).push([type, def]);
    const cats = [...CATEGORIES, ...Object.keys(byCat).filter((c) => !CATEGORIES.includes(c))].filter((c) => byCat[c]);
    const sections = cats.map((cat) => {
      const rows = byCat[cat].map(([type, def]) => {
        const b = h('button', { class: 'part-row', title: def.info || def.name, onclick: () => (this.placing?.type === type ? this.stopPlacing() : this.startPlacing(type)) }, def.name);
        b.dataset.search = (def.name + ' ' + cat + ' ' + type).toLowerCase();
        this.palBtns[type] = b; return b;
      });
      const count = h('span', { class: 'count' }, String(rows.length));
      const head = h('button', { class: 'cat-h', onclick: () => {
        sec.classList.toggle('closed');
        sec.classList.contains('closed') ? closed.add(cat) : closed.delete(cat);
        localStorage.setItem(STORE + '-closed', JSON.stringify([...closed]));
      } }, h('svg', { class: 'chev', viewBox: '0 0 8 8' }), cat, count);
      head.querySelector('svg').innerHTML = '<path d="M1 2.5 L4 5.5 L7 2.5" stroke="currentColor" stroke-width="1.4" fill="none"/>';
      const sec = h('div', { class: 'cat' + (closed.has(cat) ? ' closed' : '') }, head, h('div', { class: 'cat-b' }, ...rows));
      sec.rows = rows; sec.count = count; sec.cat = cat;
      return sec;
    });
    const empty = h('div', { class: 'empty', hidden: '' }, 'No matching parts.');
    list.replaceChildren(...sections, empty);
    const filter = () => {
      const q = search.value.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
      let any = false;
      for (const sec of sections) {
        let n = 0;
        for (const r of sec.rows) { const ok = words.every((w) => r.dataset.search.includes(w)); r.hidden = !ok; n += ok; }
        sec.hidden = n === 0; sec.count.textContent = String(n); any ||= n > 0;
        sec.classList.toggle('closed', q ? false : closed.has(sec.cat));
      }
      empty.hidden = any;
    };
    search.addEventListener('input', filter);
    search.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { search.value = ''; filter(); search.blur(); }
      if (e.key === 'Enter') { const first = Object.values(this.palBtns).find((b) => !b.hidden && !b.closest('.cat').hidden); first?.click(); }
    });
  }
  renderPalette() { for (const [t, b] of Object.entries(this.palBtns)) b.classList.toggle('on', this.placing?.type === t); }

  renderProps() {
    const el = document.getElementById('props'); el.innerHTML = ''; this.pinSpans = null;
    if (this.placing) {
      const def = PARTS[this.placing.type];
      el.append(h('h3', {}, def.name), h('p', { class: 'info' }, 'Click a hole to drop it — the first lead goes where you click. R rotates, Esc cancels.'), def.info ? h('p', { class: 'info' }, def.info) : null);
      return;
    }
    if (this.sel?.kind === 'part') {
      const part = this.state.parts.find((p) => p.id === this.sel.id); if (!part) return;
      const def = PARTS[part.type];
      el.append(h('h3', {}, def.name));
      if (def.info) el.append(h('p', { class: 'info' }, def.info));
      const pins = this.net.partEls[part.id];
      for (const pr of def.props) {
        if (pr.hidden) continue;
        let input;
        const cur = part.props[pr.key] ?? pr.def;
        if (pr.kind === 'select') { input = h('select', { onchange: () => { this.pushUndo(); this.setProp(part, pr.key, input.value); } }, ...pr.options.map((o) => h('option', o === cur ? { selected: '' } : {}, o))); }
        else if (pr.kind === 'range') {
          input = h('input', { type: 'range', min: pr.min ?? 0, max: pr.max ?? 1, step: pr.step ?? 0.005, value: cur, oninput: () => this.setProp(part, pr.key, Number(input.value)) });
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
        const right = pr.kind === 'range' ? h('span', { class: 'rangeval' }, (pr.fmt || ((v) => v))(Number(cur))) : pr.unit ? h('span', {}, pr.unit) : null;
        el.append(h('div', { class: 'field' }, h('label', {}, h('span', {}, pr.label), right), input));
      }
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
      const sel = h('select', { onchange: () => { this.pushUndo(); w.color = sel.value; this.afterChange(); } },
        ...WIRE_COLORS.map((c) => h('option', c === w.color ? { selected: '' } : {}, c)));
      el.append(h('h3', {}, 'Wire'), h('p', { class: 'info' }, `${w.a} ↔ ${w.b}`), h('div', { class: 'field' }, h('label', {}, h('span', {}, 'Colour')), sel),
        h('div', { class: 'actions' }, h('span'), h('button', { class: 'danger', onclick: () => this.deleteSelected() }, 'Delete')));
      return;
    }
    el.append(h('h3', {}, 'Bench'), this.note ? h('div', { class: 'note' }, this.note) : null,
      h('p', { class: 'info' }, 'Pick a part on the left, or click one on the board to edit it. Hover any hole to see what it connects to and its voltage.'),
      h('div', { class: 'sect' }, 'Shortcuts'),
      h('div', { class: 'pins' }, ...[['R', 'rotate'], ['Delete', 'remove'], ['Esc', 'cancel'], ['⌘Z', 'undo'], ['⇧⌘Z', 'redo'], ['Space', 'pause'], ['/', 'search parts']].flatMap(([k, v]) => [h('span', {}, k), h('span', {}, v)])));
  }
  updatePinVoltages() {
    if (this.sel?.kind !== 'part' || !this.pinSpans) return;
    const pe = this.net?.partEls[this.sel.id]; if (!pe) return;
    pe.nodes.forEach((n, i) => { if (this.pinSpans[i]) this.pinSpans[i].textContent = formatValue(this.net.circuit.v(n), 'V', 4); });
  }
  syncPropInputs(part) {
    const el = document.getElementById('props'), def = PARTS[part.type];
    el.querySelectorAll('input[type=range]').forEach((i) => {
      const k = i.dataset.key, pr = def.props.find((q) => q.key === k);
      if (Number(i.value) !== Number(part.props[k])) i.value = part.props[k];
      const lbl = i.parentElement.querySelector('.rangeval'); if (lbl) lbl.textContent = (pr.fmt || ((v) => v))(Number(part.props[k]));
    });
  }

  bindTopbar() {
    const sel = document.getElementById('exampleSelect');
    sel.append(h('option', { value: '' }, 'Load an experiment…'), ...Object.keys(EXAMPLES).map((k) => h('option', { value: k }, k)));
    sel.addEventListener('change', () => { if (sel.value) { this.applyExample(sel.value); sel.value = ''; } });
    document.getElementById('btnUndo').onclick = () => this.undo();
    document.getElementById('btnRedo').onclick = () => this.redo();
    document.getElementById('btnClear').onclick = () => { this.pushUndo(); this.state = { parts: [], wires: [] }; this.note = ''; this.sel = null; this.afterChange(); };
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
    document.getElementById('wireColor').onchange = (e) => (this.wireColor = e.target.value);
    const pb = document.getElementById('btnPause');
    pb.onclick = () => { this.paused = !this.paused; pb.textContent = this.paused ? 'Resume' : 'Pause'; pb.classList.toggle('on', this.paused); };
    document.getElementById('btnHelp').onclick = () => document.getElementById('help').showModal();
    document.getElementById('zoomCtl').addEventListener('click', (e) => {
      const z = e.target.dataset.zoom; if (z === 'in') this.board.zoom(0.8); else if (z === 'out') this.board.zoom(1.25); else if (z === 'fit') this.board.fit();
    });
  }
  bindSplitter() {
    const handle = document.getElementById('splitter'), layout = document.getElementById('layout');
    const saved = Number(localStorage.getItem(STORE + '-split'));
    layout.style.setProperty('--inst-h', (saved || Math.round(Math.min(470, Math.max(260, window.innerHeight * 0.47)))) + 'px');
    let drag = null;
    handle.addEventListener('pointerdown', (e) => { drag = { y: e.clientY, h: document.getElementById('instruments').offsetHeight }; handle.setPointerCapture(e.pointerId); });
    handle.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const hgt = Math.max(120, Math.min(window.innerHeight - 200, drag.h - (e.clientY - drag.y)));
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
      else if (e.key === 'r' || e.key === 'R') this.rotateSelected();
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.deleteSelected(); }
      else if (e.key === 'Escape') { this.board.cancel(); this.select(null); }
      else if (e.key === ' ') { e.preventDefault(); document.getElementById('btnPause').click(); }
      else if (e.key === '/') { e.preventDefault(); document.getElementById('partSearch').focus(); }
    });
  }
}

window.lab = new App();

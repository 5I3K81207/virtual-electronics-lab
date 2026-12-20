# Virtual Electronics Lab — notes for Claude

Zero-dependency ES-module web app. `npm start` serves it on http://localhost:5173; `npm test` runs node:test checks.
Keep it dependency-free unless the user asks otherwise.

## Architecture
- `src/sim/circuit.js`: MNA. Node 0 = earth. Unknowns = node voltages then branch currents. Each element implements
  `stamp(c)` (called every Newton iteration), optional `accept(c)` (after a converged step), `reject(c)`, `nonlinear`, `branches`.
  Helpers: `c.G(a,b,g)` conductance, `c.I(from,to,i)` current source, `c.row(node, Ieq, [n1,g1,n2,g2...])` linearised
  nonlinear current, `c.M(i,j,v)` raw entry. `c.v(n)` = current iterate, `c.vp(n)` = last accepted step, `c.dt`, `c.tNow`.
  Set `c.limited = true` when you clamp a junction voltage so the iteration continues.
- `src/sim/netlist.js`: union-find over breadboard strips and jacks → nodes; builds part elements and instruments.
  Earthed jacks: FG−, CH1G, CH2G, EARTH. DC supply outputs float (realistic).
- `src/board/geometry.js`: jacks are listed in `JACK_LIST` and shifted by `JACK_SHIFT` so the jack panel stays centred over the
  breadboard; add jacks to the list and the centring follows.
- `src/board/parts.js`: one entry per part: `pins` (grid offsets at rotation 0), `props`, `build(c, nodes, props)`,
  `draw(part, props)` returning SVG in local coordinates (pin 1 at origin, 1 grid unit = 20 px). Optional `els.live(props)`
  lets a property change apply without rebuilding (pots, switches). Optional `monitor(els, part)` returns `part.sim` for
  live readouts (~5×/s); `knob` names the range prop the mouse wheel turns; `dbl(props)` is the double-click action;
  `momentary` names a bool prop held true while pressed. `cat` must be one of `CATEGORIES`. Draw with the shared helpers (`module`, `dip`, `to92`, `to220`,
  `axial`, `readout`) so parts stay visually consistent.
- `src/board/mcu.js`: microcontroller boards, chips, single-board computers and modules (`SPECS`, merged into `PARTS` by
  `mcuParts()`, categories `MCU_CATEGORIES`). No firmware runs: a spec describes pins (`rows` for two-row boards, `row` for modules,
  `dip`), `rails` (pin label → rail), `supply` (USB, diodes, `regs` → `LDO`, quiescent `load`, `limits`), `io` (levels, drive, pulls,
  5 V-tolerant pins) and optional `behave(ctx, h)` for module behaviour. `buildPart` returns els with `check()` → `part.sim`
  (`{on, lvl, checks}`), shown as the inspector's "Connection check" and the board's status LED and badge (`checks: true` in the
  part entry). Real modules use "-type" names. Pins without a connection leak 10 MΩ to the part's GND, and the part's GND is
  earthed through 1 Ω on USB (the host is earthed) or 1 MΩ otherwise, so a floating board stays well conditioned.
  `els.live(props)` may return false to ask for a full rebuild (e.g. a model or power change).
- `LDO` (elements.js) only sources current; its error voltage is limited like a diode junction, and in current limit its slope is
  floored (chord step). `PinDrive` is a logic or analog output: a Thevenin source f·V(rail) behind R referred to GND, its sourced
  current (from the last step) drawn from the rail; f = null for high-Z. Don't model outputs as a rail-to-GND divider: at a
  fractional f that draws a large idle current.
- TTL chips are specs in `CHIPS` (parts.js) run by the generic `Digital` element: inputs read the previous step,
  `fn(I, S)` returns outputs by pin number, state `S` holds numbers only. Edges are ignored for 3 steps after power-up.
- Behavioural devices with state (thyristors, relay, UJT, fuse, 555) change state in `accept()`, so the change applies
  from the next step; keep it that way rather than switching inside `stamp()`.
- `src/ui/schematic.js`: `buildSchematic(state, inst)` turns the breadboard into a schematic SVG. It computes nets with its own
  union-find (never call `net.nodeOfHole` here: it would add circuit nodes). Symbols live in `SYM` (two-terminal symbols are drawn
  horizontally with pins at (0,0) and (60,0)); `symbolFor(type, p)` maps a part type to one, unknown types fall back to a labelled `box`.
  A new part type should get a symbol there and a designator in `PREFIX` (mcu.js parts carry `sch` and draw as a labelled box). Layout: columns by BFS from the sources, orthogonal routing
  in the channels between columns, net-label tags for supply rails and pins it cannot reach.
- `src/ui/circuit.js`: the floating "Circuit diagram" window (close / collapse / maximise, drag, resize, zoom and pan). While docked
  at the left it sets `board.leftPad` and the workspace's `--inset` so the board, dock and zoom buttons centre on the free space.
- `src/ui/settings.js`: advanced settings (`DEFAULTS`, saved under `virtual-lab-v1-settings`, read as `app.cfg`), opened from the gear
  tile at the end of the dock. A tunable display or simulation constant belongs there rather than as a literal; a change calls
  `app.applySettings(key)`. The page opens on 'Blank board' unless `cfg.startup` is 'last' (the autosave is kept either way).
- `src/ui/app.js`: state, undo, simulation loop (time step from scope time/div and generator frequency, 10 ms frame budget).
  The loop runs at `scope.timeScale()` simulated seconds per real second (`lag` carries the remainder between frames): real time,
  or slow motion while the scope rolls. Never faster than real time; don't make it run ahead to fill a sweep.
- `src/ui/scope.js`: Horizontal mode `S.hmode` is 'roll' (default: the trace scrolls right to left at `S.roll` div/s, and the
  whole simulation slows to match, shown as "slow motion 1:N") or 'sweep'. In sweep mode `acquire()` picks roll (Auto, ≥ 100 ms/div), live sweep (`sweep()`: a screen takes > 0.12 s of real time;
  `live` is the sweep in progress, `prev` the last complete one) or fast (`fast()`: newest complete triggered screen).
  Measurements use `trace`, the last complete screen. Afterglow redraws the screens of the last 150 ms (`glow`), not a fading canvas.

## UI
- Minimal, neutral theme with light/dark tokens in `css/style.css` (`:root` and `[data-theme="dark"]`). One accent colour.
  All buttons, selects and inputs share `--h` height and `--r` radius; buttons are filled `--btn` (a visibly darker grey than the cards, so they read as clickable; selected `.on` buttons use `--btn-active`) (cards use `--r-card`, inner pills `--r-in`; motion uses `--ease`). Group action buttons with `.group`; choices use
  `segmented()` (`.seg`: neutral track, raised pill for the selected option). On/off uses `toggleBtn(..., led)` with an
  indicator dot. Don't use the accent for chrome: no blue borders, fills or focus rings (focus uses `--focus`); the accent is only
  for board highlights. Physical things (wires, LEDs, scope traces) keep their real colours.
- Continuous or stepped settings use `knob()` from `src/ui/widgets.js`: drag, wheel or arrow keys turn it, and the value under it can be typed
  (typed values are exact, only clamped). Use `list` for 1-2-5 detents, `min/max/log/step` for continuous, and `inv` to map a typed
  number back (e.g. % → fraction). Range props in parts get a knob in the inspector automatically; give them `fmt`
  and, when the display differs from the stored value, `inv`. The multimeter function dial is `selector()`.
- No native `<select>`: lists of choices use `popMenu()` (widgets.js), a button that opens a glass pop-out panel like the dock's
  stacks (sub-headings with `{ head }`, colour dots with `swatch`, `hover: true` for toolbar menus that open on hover).
  Every pop-out surface (dock stacks, advanced settings, menus) shares the `.glass-pop` look and the `pop` animation.
  Dropdown buttons (`.pm-btn`) rise 3 px with the `--lift` shadow on hover and while open, echoing the dock; keep it that subtle.
  Rows in open menus and dock stacks swell with closeness to the pointer (`waveList(box, sel)` in widgets.js sets `--w` on each row;
  CSS scales only the row's content, so rows never reflow). A new pop-out list should call it too.
- Controls fire a bubbling `ctl` event after a change, so a panel can refresh dependent controls (e.g. trigger level range).
- Layout: instruments on top (in `.rack`: cards stretch to a shared top and bottom edge on wide screens), breadboard below.
  The inspector (`#props`) floats over the board's top right while placing or editing; otherwise it is the experiment-notes pill
  or hidden. Toolbar icons are inline SVG in `ICON` (app.js); run / pause / stop go through `setRun()`. Shortcuts live in the status bar,
  generated in `bindTopbar` from `KEYS` so they read ⌘ on macOS and Ctrl elsewhere. Clear keeps the instruments; New loads 'Blank board'.
  The experiments menu groups examples by `EXAMPLE_GROUPS` (examples.js); add a new example to a group there. An example's `inst`
  may set `scope.hmode` ('sweep' for fast single events; it opens in Roll otherwise) and `dmm.mode`. Give slow or static examples a
  slow timebase (e.g. 0.2 s/div): the time step follows the scope, and 200 µs/div makes the simulation crawl.
  Parts are picked from a macOS-style dock floating at the bottom of the board (`buildDock` in app.js): one tile per entry in `GROUPS` (parts.js), with a line glyph
  in `DOCK_GLYPHS`. Hovering a tile opens a stack (`#stack`, fixed over the page) listing the group's parts under their `cat`
  sub-headings. A new group needs a glyph. `board.bottomPad` keeps `fit()` clear of the dock.

## Conventions
- Device values in SI; props of kind `value` are strings like "4.7k" parsed by `units.js`.
- No brand names or logos in the UI. Generic part types (e.g. "741-type") are fine.
- Every new device model needs a test in `test/engine.test.js` against a hand calculation (remember the generator's 50 Ω).
- Examples in `src/examples.js` must pass the "no pin collisions / all pins on holes" test.

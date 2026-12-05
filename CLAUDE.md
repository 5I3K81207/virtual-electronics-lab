# Virtual Electrical Lab — notes for Claude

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
- `src/board/parts.js`: one entry per part: `pins` (grid offsets at rotation 0), `props`, `build(c, nodes, props)`,
  `draw(part, props)` returning SVG in local coordinates (pin 1 at origin, 1 grid unit = 20 px). Optional `els.live(props)`
  lets a property change apply without rebuilding (pots, switches). Optional `monitor(els, part)` returns `part.sim` for
  live readouts (~5×/s); `knob` names the range prop the mouse wheel turns; `dbl(props)` is the double-click action;
  `momentary` names a bool prop held true while pressed. Draw with the shared helpers (`module`, `dip`, `to92`, `to220`,
  `axial`, `readout`) so parts stay visually consistent. `cat` must be one of `CATEGORIES`.
- TTL chips are specs in `CHIPS` (parts.js) run by the generic `Digital` element: inputs read the previous step,
  `fn(I, S)` returns outputs by pin number, state `S` holds numbers only. Edges are ignored for 3 steps after power-up.
- Behavioural devices with state (thyristors, relay, UJT, fuse, 555) change state in `accept()`, so the change applies
  from the next step; keep it that way rather than switching inside `stamp()`.
- `src/ui/app.js`: state, undo, simulation loop (time step from scope time/div and generator frequency, 10 ms frame budget).

## UI
- Minimal, neutral theme with light/dark tokens in `css/style.css` (`:root` and `[data-theme="dark"]`). One accent colour.
  All buttons, selects and inputs share `--h` height and `--r` radius; group related buttons with `.group`/`.seg`.
  No new colours for chrome: reuse the tokens. Physical things (wires, LEDs, scope traces) keep their real colours.

## Conventions
- Device values in SI; props of kind `value` are strings like "4.7k" parsed by `units.js`.
- No brand names or logos in the UI. Generic part types (e.g. "741-type") are fine.
- Every new device model needs a test in `test/engine.test.js` against a hand calculation (remember the generator's 50 Ω).
- Examples in `src/examples.js` must pass the "no pin collisions / all pins on holes" test.

# Virtual Electronics Lab

A browser-based electronics lab bench. You wire real-looking parts on a breadboard and measure the
circuit with an oscilloscope, function generator, DC supply and multimeter. Every reading comes from a circuit
simulator (modified nodal analysis with Newton-Raphson), so circuits behave the way you built them, mistakes included.
The simulation runs in real time (the status bar shows the speed; very heavy circuits run slower).

There are no dependencies and no build step: plain ES modules in the browser.

## Run it

```bash
npm start          # serves on http://localhost:5173
npm test           # 58 checks against hand calculations
```

You need Node 18 or newer. Any static file server works too, because the app is just `index.html` plus `src/`.

## The bench

| Instrument | What it does |
|---|---|
| Oscilloscope (2 ch) | Live display: fast time bases show a steady triggered trace with a phosphor glow and afterglow; slower ones draw each sweep across the screen with a beam dot; from 100 ms/div (Auto) the trace rolls in from the right. V/div, position, DC/AC/GND coupling, time/div, horizontal position, trigger source, slope, level and auto/normal/single modes, run/stop, Autoset, X-Y, CH1−CH2, time and voltage cursors, measurements (Vpp, average, RMS, frequency). 1 MΩ inputs, earthed ground clips. |
| Function generator | Sine, square, triangle, ramp, pulse and DC. Frequency, amplitude, offset, duty, phase, High-Z/50 Ω load setting. 50 Ω output, earthed GND. |
| DC power supply | 2 × 0–30 V with current limit (CV/CC indicators), independent or series-tracking (±V), plus fixed +5 V and ±15 V. Outputs float until you wire them. |
| Multimeter | DC/AC volts (true RMS), DC/AC mA (0.1 Ω shunt, 400 mA fuse that blows), ohms (autorange), diode test and continuity. |

## Components (86)

| Category | Parts |
|---|---|
| Sources | Battery (with internal resistance), DC voltage source, DC current source (with compliance), AC source, three-phase star source, TTL clock |
| Passive | Resistor, potentiometer, decade R/C/L boxes, ceramic and electrolytic capacitors, inductor, centre-tapped transformer (ideal), 2-winding transformer (coupled inductors: magnetising current, leakage, copper loss), variac |
| Switches & protection | SPST, SPDT, DPDT, push button (NO/NC, momentary), relay (SPDT, 5/12/24 V coil), fuse, miniature circuit breaker (thermal + magnetic trip) |
| Diodes | Si/Ge/Schottky diodes, Zener (2.7–15 V), LEDs (5 colours), bridge rectifier |
| Transistors | NPN/PNP BJTs (with junction and diffusion capacitance), N/P JFETs, N/P MOSFETs (small-signal and power), IGBT, UJT |
| Thyristors | SCR, TRIAC, DIAC |
| Analog ICs | Op-amp (741, JFET-input), dual op-amp, comparator (open collector), 555 timer, 78xx / 79xx / 317-type regulators |
| Digital ICs (TTL) | 74x00, 02, 04, 08, 10, 11, 14 (Schmitt), 20, 27, 32, 86 gates; 74x74 D and 74x76 JK flip-flops; 74x90 decade and 74x93 binary counters; 74x164 shift register; 74x47 / 74x48 7-segment decoders; 74x138 decoder; 74x151 multiplexer; 74x83 adder |
| Sensors & opto | LDR, NTC thermistor, photodiode, phototransistor, optocoupler, solar cell, type-K thermocouple, strain gauge |
| Output devices | Incandescent lamp (thermal inrush), active buzzer, 7-segment display (CC/CA), permanent-magnet DC motor (back-EMF, inertia, load torque) |
| Meters | DC and AC (true RMS) panel voltmeters and ammeters, wattmeter (power, power factor), centre-zero galvanometer, earth link |

Generic part types such as "741-type" are used throughout. There are no brand names.

## Ready-made experiments

Half-wave and bridge rectifiers, clippers, clamper, Zener regulator, CE amplifier, inverting and non-inverting
op-amp amplifiers, NAND truth table, RC low-pass frequency response, 555 astable, 7805 regulator, MOSFET lamp switch,
4-bit counter, Wheatstone bridge, and three-phase power by the two-wattmeter method.

## Using it

- **Place a part.** Point at a group in the dock at the bottom of the board; its parts pop up above it. Pick one, then click a hole. `/` (or the magnifier) searches every part. `R` rotates and `Esc` cancels.
- **Wire.** Click a hole or instrument jack, then a second one. Hover any hole to see what it connects to and its voltage.
- **Operate.** Double-click switches, fuses and breakers. Press and hold push buttons. Scroll over knobs: potentiometers, variacs, and the light or temperature of sensors.
- **Edit.** Click a part (or wire) to open the inspector at the top right of the board, with its values, live pin voltages, Rotate and Delete. Values take engineering notation: `4.7k`, `100n`, `2u2`. Experiments with notes show an **About this experiment** pill there instead.
- **Circuit diagram.** **Show circuit** (or `C`) opens a live schematic of the breadboard in a window over the board, redrawn whenever you change the wiring. Scroll to zoom, drag to pan, and click a symbol to select its part. The window has close, collapse and maximise controls, and you can drag it by its title bar or resize it from the corner. The auto-layout is tidy for lab-sized circuits and gets busier as circuits grow.
- **Clear and New.** **Clear** removes every part and wire but keeps the instrument settings. **New** also resets the instruments. Undo brings either one back.
- **Run, pause, stop.** The icon buttons at the top right: undo and redo, run/pause (`Space`), stop (resets the simulation to t = 0), theme and help. The status bar shows simulation time and the keyboard shortcuts. Shortcuts follow your platform: `Ctrl+Z` / `Ctrl+Y` / `Ctrl+S` / `Ctrl+O` on Windows and Linux, `⌘Z` / `⇧⌘Z` / `⌘S` / `⌘O` on macOS.
- **Knobs.** Instrument and part controls are rotary knobs. Drag up or down, or scroll, to turn one (`Shift` for fine steps), and double-click to reset it. For an exact value, click the readout under the knob and type it, e.g. `1.234 kHz`.
- **Layout.** Instruments sit above the breadboard; drag the divider between them to resize. Click an instrument's title to collapse it, and the bench shrinks to fit what is left open.
- **Theme.** Light and dark themes follow your system; the Theme button overrides it.

## Model limits (read these before trusting a number)

- Backward-Euler integration slightly damps LC ringing. It is fine for lab-style RC, RL, rectifier and switching work.
- BJTs use Ebers–Moll with constant junction capacitances and a forward transit time. There is no Early effect.
- FETs are square-law (level-1) models with channel-length modulation. There is no gate capacitance.
- Op-amps have single-pole gain-bandwidth, a slew-rate limit, and outputs that saturate 1.5 V from the rails. Offset and bias currents aren't modelled.
- Digital chips have a one-time-step propagation delay and no fan-out limits. Floating TTL inputs read HIGH.
- Thyristors, the DIAC and the UJT are behavioural: they latch on trigger and drop out below their holding or valley current.
- Regulators have no current limit or thermal shutdown.
- The centre-tapped transformer and the variac are ideal and pass DC. Use the 2-winding transformer for realistic behaviour.
- The DC motor is a permanent-magnet machine. Induction motors and mains-side wiring aren't included.

## Code map

```
src/sim/circuit.js    MNA matrix, Newton-Raphson, adaptive step retry
src/sim/elements.js   device models (passives, sources, magnetics, motor, lamp, fuse, diodes, BJT, FET,
                      thyristors, op-amp, regulator, 555, comparator, generic digital chip, meters)
src/sim/models.js     device parameters
src/sim/netlist.js    breadboard → circuit (strips, wires, instruments)
src/board/geometry.js breadboard + jack layout and connectivity
src/board/parts.js    part catalog: pins, properties, model build, SVG drawing, live monitors  ← add parts here
src/ui/schematic.js   breadboard → schematic (symbols, layered placement, orthogonal routing)
src/ui/circuit.js     the circuit-diagram window
src/ui/*              board view, scope, generator/supply/DMM panels, app shell
src/examples.js       ready-made experiments
test/engine.test.js   checks against hand calculations
```

### Adding a part

Add one entry to `PARTS` in `src/board/parts.js` with:

- `pins`: grid offsets
- `props`: editable values
- `build(c, nodes, props)`: adds elements to the circuit
- `draw(part, props)`: returns SVG

Optional fields:

- `monitor(els, part)`: live readouts
- `knob`: a property the mouse wheel turns
- `dbl(props)`: double-click action
- `momentary`: a property held true while the part is pressed

Then add a test in `test/engine.test.js` that checks the part against a hand calculation.

## License

No licence is granted: all rights reserved. Do not copy, modify or redistribute this code without permission.

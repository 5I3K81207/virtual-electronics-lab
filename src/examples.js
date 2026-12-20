// Ready-made experiments. Parts are anchored at a hole (pin 1 position) with a rotation.
// Each example only overrides the instrument settings it needs.
const P = (type, at, rot = 0, props = {}) => ({ type, at, rot, props });
const W = (a, b, color) => ({ a, b, color });

export const EXAMPLES = {
  'Blank board': { parts: [], wires: [] },

  'Half-wave rectifier': {
    note: 'FG 10 Vpp sine → Si diode → 1 kΩ load. CH1 = input, CH2 = output across the load. Expect the positive half only, about 0.7 V lower.',
    parts: [P('diode', 'b5'), P('resistor', 'c9')],
    wires: [W('FG+', 'a5', 'red'), W('d13', 't-14', 'black'), W('EARTH', 't-2', 'green'), W('CH1', 'e5', 'yellow'), W('CH2', 'e9', 'cyan')],
    inst: { fg: { wave: 'sine', freq: 1000, vpp: 10, offset: 0 }, scope: { tdiv: 2e-4, vdiv: [2, 2], trig: { src: 0, level: 0 } } },
  },

  'Full-wave bridge rectifier + filter': {
    note: 'The generator output is earthed, so an isolating 1:1 transformer feeds the bridge. Remove the 100 µF capacitor to see the unfiltered full-wave output; change the load to see ripple grow.',
    parts: [P('transformer', 'a2', 0, { ratio: '1' }),
      P('diode', 'f15'), P('diode', 'g23', 180), P('diode', 'h11'), P('diode', 'i27', 180),
      P('resistor', 'c35', 0, { R: '1k' }), P('electrolytic', 'd37', 0, { C: '100u' })],
    wires: [W('FG+', 'b2', 'red'), W('FG-', 'b4', 'black'), W('c7', 'j15', 'orange'), W('c11', 'j23', 'orange'),
      W('j11', 'j27', 'blue'), W('j19', 'a35', 'red'), W('i11', 'a39', 'blue'), W('b35', 'b37', 'red'),
      W('EARTH', 'e39', 'green'), W('CH1', 'e35', 'yellow'), W('CH2', 'd7', 'cyan')],
    inst: { fg: { wave: 'sine', freq: 1000, vpp: 16, offset: 0 }, scope: { tdiv: 5e-4, vdiv: [2, 5], trig: { src: 1, level: 0 } } },
  },

  'Positive clipper (shunt diode)': {
    note: 'Series 1 kΩ, diode to ground. The output cannot rise above about +0.7 V. Flip the diode to clip the negative half instead.',
    parts: [P('resistor', 'b5'), P('diode', 'c9')],
    wires: [W('FG+', 'a5', 'red'), W('d13', 't-14', 'black'), W('EARTH', 't-2', 'green'), W('CH1', 'e5', 'yellow'), W('CH2', 'e9', 'cyan')],
    inst: { fg: { wave: 'sine', freq: 1000, vpp: 10, offset: 0 }, scope: { tdiv: 2e-4, vdiv: [2, 2], trig: { src: 0, level: 0 } } },
  },

  'Biased clipper (+2 V reference)': {
    note: 'Diode cathode tied to the supply CH1 set to 2 V. Output clips at about 2.7 V. Turn the supply voltage to move the clipping level.',
    parts: [P('resistor', 'b5'), P('diode', 'c9')],
    wires: [W('FG+', 'a5', 'red'), W('d13', 'P1+', 'red'), W('P1-', 't-20', 'black'), W('EARTH', 't-2', 'green'),
      W('CH1', 'e5', 'yellow'), W('CH2', 'e9', 'cyan')],
    inst: { fg: { wave: 'sine', freq: 1000, vpp: 10, offset: 0 }, psu: { ch1: { v: 2, i: 0.2 } }, scope: { tdiv: 2e-4, vdiv: [2, 2], trig: { src: 0, level: 0 } } },
  },

  'Negative clamper': {
    note: 'Series 10 µF, diode to ground, 100 kΩ load. The waveform keeps its shape but shifts down so its peak sits at about +0.7 V (from about +0.7 V to −9.3 V).',
    parts: [P('electrolytic', 'b5', 0, { C: '10u' }), P('diode', 'c7'), P('resistor', 'd7', 0, { R: '100k' })],
    wires: [W('FG+', 'a5', 'red'), W('a11', 't-12', 'black'), W('EARTH', 't-2', 'green'), W('CH1', 'c5', 'yellow'), W('CH2', 'e7', 'cyan')],
    inst: { fg: { wave: 'sine', freq: 1000, vpp: 10, offset: 0 }, scope: { tdiv: 2e-4, vdiv: [2, 2], trig: { src: 0, level: 0 } } },
  },

  'Zener voltage regulator': {
    note: 'Supply 10 V → 220 Ω → 5.1 V Zener ∥ 1 kΩ load. Vary the supply from 6 V to 15 V and watch the output on CH1 (or with the DMM).',
    parts: [P('resistor', 'b5', 0, { R: '220' }), P('zener', 'c13', 180, { Vz: '5.1' }), P('resistor', 'd9', 0, { R: '1k' })],
    wires: [W('P1+', 'a5', 'red'), W('P1-', 't-20', 'black'), W('e13', 't-14', 'black'), W('EARTH', 't-2', 'green'), W('CH1', 'a9', 'yellow')],
    inst: { psu: { ch1: { v: 10, i: 0.5 } }, scope: { tdiv: 1e-3, vdiv: [2, 2], trig: { src: 0, level: 1 } } },
  },

  'Common-emitter amplifier': {
    note: 'VCC = 12 V, R1 47 kΩ / R2 10 kΩ divider bias, RC 3.3 kΩ, RE 1 kΩ bypassed by 470 µF, 10 kΩ load. 20 mVpp in gives about 2.5 Vpp out, inverted. Remove the bypass capacitor to see the gain drop to about 2.5.',
    parts: [P('npn', 'e20'), P('resistor', 't+21', 90, { R: '47k' }), P('resistor', 'b18', 270, { R: '10k' }),
      P('resistor', 't+20', 90, { R: '3.3k' }), P('resistor', 'b24', 270, { R: '1k' }),
      P('electrolytic', 'a24', 0, { C: '470u' }), P('electrolytic', 'f17', 180, { C: '10u' }),
      P('electrolytic', 'f30', 0, { C: '10u' }), P('resistor', 'g32', 0, { R: '10k' })],
    wires: [W('a18', 'a21', 'orange'), W('d22', 'd24', 'orange'), W('b26', 't-26', 'black'), W('FG+', 'g15', 'red'),
      W('h17', 'b21', 'orange'), W('d20', 'g30', 'orange'), W('h36', 'b-36', 'black'), W('t-3', 'b-3', 'black'),
      W('EARTH', 't-2', 'green'), W('P1+', 't+5', 'red'), W('P1-', 't-4', 'black'), W('CH1', 'i15', 'yellow'), W('CH2', 'i32', 'cyan')],
    inst: { fg: { wave: 'sine', freq: 1000, vpp: 0.02, offset: 0 }, psu: { ch1: { v: 12, i: 0.5 } },
      scope: { tdiv: 2e-4, vdiv: [0.01, 1], trig: { src: 0, level: 0 } } },
  },

  'Inverting op-amp amplifier (gain −10)': {
    note: '±15 V supply, Rin 1 kΩ, Rf 10 kΩ. 1 Vpp in → 10 Vpp out, inverted. Raise the input past 2.7 Vpp to see the output saturate near ±13.5 V; raise the frequency to see slew-rate distortion.',
    parts: [P('opamp', 'e20'), P('resistor', 'h13', 0, { R: '1k' }), P('resistor', 'g21', 0, { R: '10k' })],
    wires: [W('a21', '15+', 'red'), W('j23', '15-', 'blue'), W('15C', 't-8', 'black'), W('EARTH', 't-2', 'green'),
      W('t-3', 'b-3', 'black'), W('j22', 'b-23', 'black'), W('FG+', 'g13', 'red'), W('i17', 'i21', 'orange'),
      W('h25', 'c22', 'orange'), W('CH1', 'j13', 'yellow'), W('CH2', 'd22', 'cyan')],
    inst: { fg: { wave: 'sine', freq: 1000, vpp: 1, offset: 0 }, scope: { tdiv: 2e-4, vdiv: [0.5, 5], trig: { src: 0, level: 0 } } },
  },

  'NAND gate truth table': {
    note: '74x00 on +5 V. Inputs A (pin 1) and B (pin 2) float HIGH; close a switch to pull that input LOW. The LED shows the output (pin 3). Double-click a switch to flip it.',
    parts: [P('ttl00', 'e20'), P('switch', 'h30'), P('switch', 'h35'), P('led', 'f40', 0, { color: 'red' }), P('resistor', 'g41', 0, { R: '330' })],
    wires: [W('a20', '5V+', 'red'), W('j26', '5V-', 'black'), W('5V-', 'EARTH', 'green'), W('EARTH', 'b-2', 'green'),
      W('g20', 'g30', 'yellow'), W('i32', 'b-32', 'black'), W('g21', 'g35', 'white'), W('i37', 'b-38', 'black'),
      W('i22', 'i40', 'orange'), W('h45', 'b-45', 'black'), W('CH1', 'j22', 'yellow'), W('CH2', 'j20', 'cyan')],
    inst: { scope: { tdiv: 1e-3, vdiv: [2, 2], trig: { src: 0, level: 1.5 } } },
  },

  'RC low-pass filter (frequency response)': {
    note: 'R = 1 kΩ, C = 100 nF: corner frequency fc = 1/(2πRC) ≈ 1.59 kHz. Sweep the generator frequency: at fc the output (CH2) is 0.707 × the input (CH1) and lags by 45°. Use X-Y to see the phase ellipse.',
    parts: [P('resistor', 'b5', 0, { R: '1k' }), P('capacitor', 'c9', 0, { C: '100n' })],
    wires: [W('FG+', 'a5', 'red'), W('d11', 't-11', 'black'), W('EARTH', 't-2', 'green'), W('CH1', 'e5', 'yellow'), W('CH2', 'e9', 'cyan')],
    inst: { fg: { wave: 'sine', freq: 1000, vpp: 2, offset: 0 }, scope: { tdiv: 2e-4, vdiv: [0.5, 0.5], trig: { src: 0, level: 0 } } },
  },

  'Non-inverting op-amp amplifier (gain 11)': {
    note: '±15 V supply, Rf = 10 kΩ, Rg = 1 kΩ: gain = 1 + Rf/Rg = 11, in phase. 1 Vpp in → 11 Vpp out.',
    parts: [P('opamp', 'e20'), P('resistor', 'g17', 0, { R: '1k' }), P('resistor', 'h21', 0, { R: '10k' })],
    wires: [W('a21', '15+', 'red'), W('j23', '15-', 'blue'), W('15C', 't-8', 'black'), W('EARTH', 't-2', 'green'), W('t-3', 'b-3', 'black'),
      W('j17', 'b-17', 'black'), W('i25', 'c22', 'orange'), W('FG+', 'i22', 'red'), W('CH1', 'j22', 'yellow'), W('CH2', 'd22', 'cyan')],
    inst: { fg: { wave: 'sine', freq: 1000, vpp: 1, offset: 0 }, scope: { tdiv: 2e-4, vdiv: [0.5, 5], trig: { src: 0, level: 0 } } },
  },

  '555 astable (LED flasher)': {
    note: 'R1 = 10 kΩ, R2 = 33 kΩ, C = 10 µF on +5 V: f = 1.44 / ((R1 + 2R2) C) ≈ 1.9 Hz, high for (R1 + R2)/(R1 + 2R2) ≈ 57 % of the time. CH1 = output, CH2 = capacitor swinging between 1/3 and 2/3 VCC.',
    parts: [P('timer555', 'e29'), P('resistor', 't+30', 90, { R: '10k' }), P('resistor', 'b26', 0, { R: '33k' }),
      P('electrolytic', 'h26', 0, { C: '10u' }), P('resistor', 'h31', 0, { R: '330' }), P('led', 'g35', 0, { color: 'red' })],
    wires: [W('5V+', 't+5', 'red'), W('5V-', 't-5', 'black'), W('EARTH', 't-2', 'green'), W('t+6', 'b+6', 'red'), W('t-4', 'b-4', 'black'),
      W('a29', 't+29', 'red'), W('j29', 'b-29', 'black'), W('j32', 'b+32', 'red'), W('a26', 'a31', 'orange'), W('b31', 'i30', 'orange'),
      W('j26', 'j30', 'orange'), W('i28', 'b-28', 'black'), W('j36', 'b-36', 'black'), W('CH1', 'i31', 'yellow'), W('CH2', 'g26', 'cyan')],
    inst: { scope: { tdiv: 0.1, vdiv: [2, 2], trig: { src: 0, level: 2.5 } } },
  },

  'Microcontroller: blink an LED': {
    note: 'A Nano-type board on USB power. Its test pin D13 blinks at 1 Hz (select the board to change the pin or pattern) and drives a red LED through 330 Ω to GND. No program runs: the board only drives its test pin, so you can check the wiring. The connection check in the inspector flags overloads, 5 V on 3.3 V pins and missing power. CH1 = D13.',
    parts: [P('mcuNano', 'c10', 0, { testPin: 'D13', pattern: 'Blink 1 Hz' }), P('resistor', 'a6', 0, { R: '330' }), P('led', 'b6', 0, { color: 'red' })],
    wires: [W('a7', 't-7', 'black'), W('a23', 't-23', 'black'), W('CH1', 'b10', 'yellow'), W('CH1G', 't-26', 'black')],
    inst: { scope: { tdiv: 0.2, vdiv: [2, 2], trig: { src: 0, level: 2.5 } } },
  },

  '7805 voltage regulator': {
    note: 'Supply CH1 → 7805 → 100 Ω load. The output holds 5.00 V for any input above about 7 V; below that the regulator drops out (output ≈ input − 2 V). Turn the supply from 5 V to 15 V; the multimeter reads the output.',
    parts: [P('reg78', 'b20', 0, { V: '5' }), P('resistor', 'd22', 0, { R: '100' })],
    wires: [W('P1+', 'a20', 'red'), W('P1-', 't-14', 'black'), W('EARTH', 't-2', 'green'), W('a21', 't-21', 'black'), W('e26', 't-27', 'black'),
      W('DV', 'e22', 'red'), W('DC', 't-30', 'black'), W('CH1', 'c20', 'yellow'), W('CH2', 'a22', 'cyan')],
    inst: { psu: { ch1: { v: 9, i: 0.5 } }, scope: { tdiv: 1e-3, vdiv: [5, 2], trig: { src: 0, level: 1 } } },
  },

  'MOSFET lamp switch': {
    note: 'A power N-MOSFET switches a 12 V / 5 W lamp. Scroll over the potentiometer to raise the gate voltage (CH1): the lamp starts to conduct above Vgs(th) ≈ 3 V and is fully on by about 4.5 V. The panel ammeter shows the lamp current — watch the inrush when it switches on.',
    parts: [P('nmos', 'c30', 0, { model: 'N power (TO-220)' }), P('lamp', 'b31', 0, { V: '12', W: '5' }), P('ammeter', 'c35'),
      P('pot', 'h26', 0, { R: '10k', pos: 0.4 })],
    wires: [W('P1+', 't+40', 'red'), W('P1-', 't-15', 'black'), W('5V-', 't-16', 'black'), W('EARTH', 't-2', 'green'), W('t-3', 'b-3', 'black'),
      W('d34', 'd35', 'red'), W('a38', 't+38', 'red'), W('d32', 't-32', 'black'), W('j26', 'b-26', 'black'), W('j28', '5V+', 'red'),
      W('i27', 'd30', 'orange'), W('CH1', 'e30', 'yellow'), W('CH2', 'e31', 'cyan')],
    inst: { psu: { ch1: { v: 12, i: 3 } }, scope: { tdiv: 0.05, vdiv: [2, 5], trig: { src: 0, level: 1 } } },
  },

  '4-bit binary counter (74x93)': {
    note: 'A 2 Hz clock drives a 74x93 (QA linked to CKB). The LEDs show the count in binary: QA (top left) is the least significant bit, then QB (top right), QC, QD. CH1 = clock, CH2 = QA at half the clock rate.',
    parts: [P('ttl93', 'e40'), P('clock', 'b36', 0, { f: '2' }),
      P('resistor', 'c47', 0, { R: '330' }), P('led', 'b51', 0, { color: 'red' }),
      P('resistor', 'c53', 0, { R: '330' }), P('led', 'b57', 0, { color: 'yellow' }),
      P('resistor', 'h47', 0, { R: '330' }), P('led', 'g51', 0, { color: 'green' }),
      P('resistor', 'h53', 0, { R: '330' }), P('led', 'g57', 0, { color: 'blue' })],
    wires: [W('5V+', 'b+5', 'red'), W('5V-', 't-4', 'black'), W('EARTH', 't-2', 'green'), W('t-3', 'b-3', 'black'),
      W('j44', 'b+44', 'red'), W('a44', 't-44', 'black'), W('j41', 'b-41', 'black'), W('b42', 'i40', 'orange'),
      W('c36', 'c40', 'white'), W('a38', 't-38', 'black'),
      W('c42', 'd47', 'orange'), W('d45', 'd53', 'orange'), W('c46', 'i47', 'orange'), W('c43', 'i53', 'orange'),
      W('a52', 't-52', 'black'), W('a58', 't-58', 'black'), W('j52', 'b-52', 'black'), W('j58', 'b-58', 'black'),
      W('CH1', 'd36', 'yellow'), W('CH2', 'a42', 'cyan')],
    inst: { scope: { tdiv: 0.5, vdiv: [5, 5], trig: { src: 0, level: 2.5 } } },
  },

  'Wheatstone bridge': {
    note: 'Ratio arms R1 = R2 = 1 kΩ (top half), decade box R3 and unknown Rx (bottom half). Adjust the R BOX until the galvanometer reads zero; then Rx = R3 · R2 / R1. (Here Rx = 1.5 kΩ.)',
    parts: [P('resistor', 'b10', 0, { R: '1k' }), P('resistor', 'c14', 0, { R: '1k' }), P('rbox', 'g10', 0, { R: '1k' }),
      P('resistor', 'h14', 0, { R: '1.5k' }), P('galvanometer', 'a24', 0, { fs: '50u' })],
    wires: [W('P1+', 'a10', 'red'), W('P1-', 't-8', 'black'), W('EARTH', 't-2', 'green'), W('t-3', 'b-3', 'black'), W('e10', 'f10', 'red'),
      W('a18', 't-18', 'black'), W('j18', 'b-18', 'black'), W('d14', 'd24', 'orange'), W('i14', 'd27', 'white')],
    inst: { psu: { ch1: { v: 5, i: 0.2 } } },
  },

  'Three-phase star load (two-wattmeter method)': {
    note: '24 V (line) three-phase supply into a balanced 100 Ω star load. Wattmeter 1 in line R, wattmeter 2 in line Y, both pressure coils referred to line B. Total power = W1 + W2 = 3 Vph² / R ≈ 5.76 W. Change one load resistor to unbalance it.',
    parts: [P('threephase', 'j3', 0, { V: '24', f: '50' }), P('wattmeter', 'a12'), P('wattmeter', 'a22'),
      P('resistor', 'c30', 0, { R: '100' }), P('resistor', 'd38', 180, { R: '100' }), P('resistor', 'g30', 0, { R: '100' })],
    wires: [W('i3', 'b12', 'red'), W('i5', 'b22', 'yellow'), W('d14', 'd16', 'red'), W('d24', 'd26', 'yellow'),
      W('g7', 'e18', 'blue'), W('f7', 'e28', 'blue'), W('h7', 'j30', 'blue'), W('c14', 'a30', 'red'), W('c24', 'a38', 'yellow'),
      W('e34', 'f34', 'black'), W('i9', 'b-9', 'black'), W('EARTH', 'b-2', 'green'), W('CH1', 'h3', 'yellow'), W('CH2', 'h5', 'cyan')],
    inst: { scope: { tdiv: 5e-3, vdiv: [10, 10], trig: { src: 0, level: 0 } } },
  },
};

// Sub-headings for the experiments menu. An experiment left out of every group is listed under 'More'.
export const EXAMPLE_GROUPS = [
  ['Diodes', ['Half-wave rectifier', 'Full-wave bridge rectifier + filter', 'Positive clipper (shunt diode)',
    'Biased clipper (+2 V reference)', 'Negative clamper', 'Zener voltage regulator']],
  ['Amplifiers & filters', ['Common-emitter amplifier', 'Inverting op-amp amplifier (gain −10)',
    'Non-inverting op-amp amplifier (gain 11)', 'RC low-pass filter (frequency response)']],
  ['Digital & timing', ['NAND gate truth table', '4-bit binary counter (74x93)', '555 astable (LED flasher)']],
  ['Microcontrollers', ['Microcontroller: blink an LED']],
  ['Power & measurement', ['7805 voltage regulator', 'MOSFET lamp switch', 'Wheatstone bridge', 'Three-phase star load (two-wattmeter method)']],
];

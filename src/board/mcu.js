// Microcontroller boards, bare microcontroller chips, single-board computers and plug-in modules.
// No firmware runs. Each part is an electrical model of the board: its real header pinout, onboard regulators,
// USB power, quiescent current, pull-ups and fixed outputs, plus one optional "test pin" that a board can drive
// (HIGH, LOW, blink, PWM, input with pull-up) to check LED, button and sensor wiring. Its monitor runs a
// connection check: supply voltages against the part's limits, 5 V on 3.3 V pins, overloaded regulators and pins,
// back-powering through I/O pins, and missing pull-ups. The inspector lists the result; the board shows a badge.
//
// A spec describes one part:
//   rows: [topLabels, bottomLabels], span   two headers `span` holes apart (pins numbered top row, then bottom row)
//   dip: [pin1Label … pinNLabel]           DIP package straddling the channel (pin 1 bottom left, counter-clockwise)
//   row: [labels], xs                       single header; xs = column of each pin (default 0, 1, 2 …)
//   rails: { label: railName }              power pins (GND → 'gnd'); same rail pins are tied on the PCB
//   supply: { nominal: { rail: V }, logic, regs: [{ from, to, v, drop, imax, name }], usb: rail, diodes: [[a, b]],
//             load: [[rail, A]], limits: { rail: [recMin, recMax, absMax] }, brown }
//   io: { maxIn (V, or 'rel' = logic rail + 0.5), tol: [5 V-tolerant labels], analog: { label: maxV }, R, iRec, iAbs,
//         pulls: { label: [Ω, rail | 'gnd'] }, inputOnly: [], noTest: [], skip: [] }
//   outs: { label: { f(p, vRail, c) → 0…1 | null, rail, R } }   fixed outputs from the part's own props
//   needsHigh: { label: message }           pins that must be pulled high (data lines, enables)
//   ties: [[labelA, labelB]]                pins joined on the PCB; repeated I/O labels are joined automatically
//   behave(ctx, h)                          extra elements and state (see the ultrasonic ranger)
//   variants: { name: overrides }           a Model select; overrides merge over the spec
import * as E from '../sim/elements.js';
import { DIODES } from '../sim/models.js';
import { P } from './geometry.js';

const SCHOTTKY = DIODES['Schottky'];
const BSS138 = { Vt: 1.3, K: 0.15, lambda: 0.01 };
const STD_RAILS = { GND: 'gnd', G: 'gnd', AGND: 'gnd', '5V': 'v5', '3V3': 'v3', '3.3V': 'v3', VIN: 'vin', IOREF: 'v5' };
const PATTERNS = ['HIGH', 'LOW', 'Blink 1 Hz', 'Blink 10 Hz', 'PWM 1 kHz, 25 %', 'PWM 1 kHz, 75 %', 'Input with pull-up'];
const PATTERN_F = {
  HIGH: () => 1, LOW: () => 0,
  'Blink 1 Hz': (t) => ((t % 1) < 0.5 ? 1 : 0), 'Blink 10 Hz': (t) => ((t % 0.1) < 0.05 ? 1 : 0),
  'PWM 1 kHz, 25 %': (t) => ((t % 1e-3) < 0.25e-3 ? 1 : 0), 'PWM 1 kHz, 75 %': (t) => ((t % 1e-3) < 0.75e-3 ? 1 : 0),
};
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const V = (x) => `${x.toFixed(2)} V`;
const mA = (x) => `${(x * 1000).toFixed(x < 0.01 ? 1 : 0)} mA`;
const range = (a, b, pre = '') => Array.from({ length: b - a + 1 }, (_, i) => pre + (a + i));
const ROWS = 'abcdefghij';

// ---------- families: electrical characteristics shared by many boards ----------
const AVR5 = { maxIn: 5.5, R: 25, iRec: 0.02, iAbs: 0.04 };
const IO33 = { maxIn: 3.6, R: 35, iRec: 0.012, iAbs: 0.028 };
const uno5 = (vinMax = 12, vinAbs = 20) => ({
  nominal: { v5: 5, v3: 3.3, vin: 9 }, logic: 'v5', usb: 'v5',
  regs: [{ from: 'vin', to: 'v5', v: 5, drop: 1.0, imax: 0.8, name: '5 V regulator' }, { from: 'v5', to: 'v3', v: 3.3, drop: 0.3, imax: 0.15, name: '3.3 V regulator' }],
  load: [['v5', 0.045]], limits: { vin: [7, vinMax, vinAbs], v5: [4.5, 5.5, 6], v3: [3.0, 3.6, 3.9] },
});
const espSupply = (load = 0.05, imax = 0.8) => ({
  nominal: { v5: 5, v3: 3.3 }, logic: 'v3', usb: 'v5',
  regs: [{ from: 'v5', to: 'v3', v: 3.3, drop: 1.1, imax, name: '3.3 V regulator' }],
  load: [['v3', load]], limits: { v5: [4.4, 6, 12], v3: [3.0, 3.6, 3.6] },
});
const nano33 = (name) => ({
  name, logic: 'v3',
  supply: { nominal: { v5: 5, v3: 3.3, vin: 9 }, logic: 'v3', usb: 'v5',
    regs: [{ from: 'vin', to: 'v3', v: 3.3, drop: 0.4, imax: 0.6, name: '3.3 V buck regulator' }, { from: 'v5', to: 'v3', v: 3.3, drop: 0.4, imax: 0.6, name: '3.3 V regulator (USB)' }],
    load: [['v3', 0.02]], limits: { vin: [4.5, 21, 21], v5: [4.5, 5.5, 5.8], v3: [3.0, 3.6, 3.6] } },
  io: { ...IO33, R: 60, iRec: 0.007, iAbs: 0.014 },
});

// ---------- the catalogue ----------
const NANO_TOP = ['D13', '3V3', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', '5V', 'RST', 'GND', 'VIN'];
const NANO_BOT = ['D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'GND', 'RST', 'D0', 'D1'];
const UNO_TOP = ['SCL', 'SDA', 'AREF', 'GND', ...range(0, 13).reverse().map((k) => 'D' + k)];
const UNO_BOT = ['NC', 'IOREF', 'RESET', '3V3', '5V', 'GND', 'GND', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
const evens = (a, b) => Array.from({ length: (b - a) / 2 + 1 }, (_, i) => 'D' + (a + 2 * i));
const MEGA_TOP = ['SCL', 'SDA', 'AREF', 'GND', ...range(0, 13).reverse().map((k) => 'D' + k), ...range(14, 21, 'D'), '5V', ...evens(22, 52), 'GND'];
const MEGA_BOT = ['NC', 'IOREF', 'RESET', '3V3', '5V', 'GND', 'GND', 'VIN', ...range(0, 15, 'A'), '5V', ...evens(23, 53), 'GND'];
const DUE_BOT = ['NC', 'IOREF', 'RESET', '3V3', '5V', 'GND', 'GND', 'VIN', ...range(0, 11, 'A'), 'DAC0', 'DAC1', 'CANRX', 'CANTX', '5V', ...evens(23, 53), 'GND'];
const SBC40_TOP = ['5V', '5V', 'GND', 'GPIO14', 'GPIO15', 'GPIO18', 'GND', 'GPIO23', 'GPIO24', 'GND', 'GPIO25', 'GPIO8', 'GPIO7', 'GPIO1', 'GND', 'GPIO12', 'GND', 'GPIO16', 'GPIO20', 'GPIO21'];
const SBC40_BOT = ['3V3', 'GPIO2', 'GPIO3', 'GPIO4', 'GND', 'GPIO17', 'GPIO27', 'GPIO22', '3V3', 'GPIO10', 'GPIO9', 'GPIO11', 'GND', 'GPIO0', 'GPIO5', 'GPIO6', 'GPIO13', 'GPIO19', 'GPIO26', 'GND'];

export const SPECS = {
  // ===== microcontroller boards =====
  mcuNano: {
    name: 'Nano-type board', cat: 'Microcontroller boards', title: 'NANO', chip: 'ATmega328P', color: '#1d5fa0',
    rows: [NANO_TOP, NANO_BOT], span: 6, rails: { ...STD_RAILS }, test: true,
    supply: { ...uno5(), regs: [{ from: 'vin', to: 'v5', v: 5, drop: 1.1, imax: 0.5, name: '5 V regulator' }, { from: 'v5', to: 'v3', v: 3.3, drop: 0.3, imax: 0.05, name: '3.3 V output (USB chip)' }], load: [['v5', 0.02]] },
    io: { ...AVR5, pulls: { RST: [10e3, 'v5'] }, inputOnly: ['A6', 'A7'], analog: { AREF: 5.5 } },
    variants: {
      'ATmega328P (Nano-type)': {},
      'ATmega4809 (Nano Every-type)': { chip: 'ATmega4809' },
      'SAMD21, 3.3 V (Nano 33 IoT-type)': { chip: 'SAMD21', ...nano33() },
      'nRF52840, 3.3 V (Nano 33 BLE-type)': { chip: 'nRF52840', ...nano33(), io: { ...IO33, R: 80, iRec: 0.002, iAbs: 0.01 } },
      'ESP32-S3, 3.3 V (Nano ESP32-type)': { chip: 'ESP32-S3', ...nano33(), io: { ...IO33 } },
    },
    blurb: 'Pins 1–15 along one edge, 16–30 along the other; RST pins are joined on the board.',
  },
  mcuUno: {
    name: 'Uno-type board', cat: 'Microcontroller boards', title: 'UNO', chip: 'ATmega328P', color: '#1b6f96',
    rows: [UNO_TOP, UNO_BOT], span: 3, offBot: 4, rails: { ...STD_RAILS }, test: true, ties: [['SDA', 'A4'], ['SCL', 'A5']],
    supply: uno5(), io: { ...AVR5, pulls: { RESET: [10e3, 'v5'] }, analog: { AREF: 5.5 }, skip: ['NC'] },
    variants: {
      'ATmega328P (Uno-type)': {},
      'ATmega32U4 (Leonardo-type)': { chip: 'ATmega32U4', ties: [['SDA', 'D2'], ['SCL', 'D3']] },
      'RA4M1 (Uno R4-type)': { chip: 'RA4M1', supply: { ...uno5(24, 24), limits: { vin: [6, 24, 24], v5: [4.5, 5.5, 6], v3: [3.0, 3.6, 3.9] } }, io: { ...AVR5, iRec: 0.008, iAbs: 0.02, pulls: { RESET: [10e3, 'v5'] }, skip: ['NC'] } },
    },
    blurb: 'The headers of a shield-style board, shown as two rows across the channel. SDA/SCL are the same pins as A4/A5 (Leonardo-type: D2/D3).',
  },
  mcuMega: {
    name: 'Mega-type board (ATmega2560)', cat: 'Microcontroller boards', title: 'MEGA 2560', chip: 'ATmega2560', color: '#1b6f96',
    rows: [MEGA_TOP, MEGA_BOT], span: 3, rails: { ...STD_RAILS }, test: true, ties: [['SDA', 'D20'], ['SCL', 'D21']],
    supply: { ...uno5(), load: [['v5', 0.07]] }, io: { ...AVR5, pulls: { RESET: [10e3, 'v5'] }, analog: { AREF: 5.5 }, skip: ['NC'] },
    blurb: 'All 86 header pins, including the 2 × 18 double header, as two rows across the channel. SDA/SCL are D20/D21.',
  },
  mcuDue: {
    name: 'Due-type board (SAM3X8E, 3.3 V)', cat: 'Microcontroller boards', title: 'DUE 3.3 V', chip: 'SAM3X8E', color: '#1b6f96',
    rows: [MEGA_TOP.map((l) => (l === 'SCL' ? 'SCL1' : l === 'SDA' ? 'SDA1' : l)), DUE_BOT], span: 3, rails: { ...STD_RAILS, IOREF: 'v3' }, test: true,
    supply: { ...uno5(), regs: [{ from: 'vin', to: 'v5', v: 5, drop: 1.0, imax: 0.8, name: '5 V regulator' }, { from: 'v5', to: 'v3', v: 3.3, drop: 0.3, imax: 0.8, name: '3.3 V regulator' }], logic: 'v3', load: [['v3', 0.08]] },
    io: { maxIn: 3.6, R: 60, iRec: 0.003, iAbs: 0.015, pulls: { RESET: [10e3, 'v3'] }, analog: { AREF: 3.6 }, skip: ['NC'] },
    blurb: 'Mega layout, but 3.3 V logic: its pins are not 5 V tolerant. Watch out for 5 V sensors.',
  },
  mcuProMini: {
    name: 'Pro Mini-type board (ATmega328P)', cat: 'Microcontroller boards', title: 'PRO MINI', chip: 'ATmega328P', color: '#b3261e',
    rows: [['TXO', 'RXI', 'RST', 'GND', ...range(2, 9, 'D')], ['RAW', 'GND', 'RST', 'VCC', 'A3', 'A2', 'A1', 'A0', 'D13', 'D12', 'D11', 'D10']], span: 6,
    rails: { GND: 'gnd', RAW: 'raw', VCC: 'vcc' }, test: true,
    supply: { nominal: { vcc: 5, raw: 9 }, logic: 'vcc', regs: [{ from: 'raw', to: 'vcc', v: 5, drop: 0.35, imax: 0.15, name: 'onboard regulator' }],
      load: [['vcc', 0.015]], limits: { raw: [5.5, 12, 12], vcc: [4.5, 5.5, 6] } },
    io: { ...AVR5, pulls: { RST: [10e3, 'vcc'] } },
    variants: {
      '5 V, 16 MHz': {},
      '3.3 V, 8 MHz': { supply: { nominal: { vcc: 3.3, raw: 5 }, logic: 'vcc', regs: [{ from: 'raw', to: 'vcc', v: 3.3, drop: 0.35, imax: 0.15, name: 'onboard regulator' }],
        load: [['vcc', 0.01]], limits: { raw: [3.7, 12, 12], vcc: [3.0, 3.6, 6] } }, io: { ...AVR5, maxIn: 3.8, pulls: { RST: [10e3, 'vcc'] } } },
    },
    blurb: 'No USB: power it from RAW (through the regulator) or VCC, and program it with a USB-serial adapter.',
  },
  mcuEsp32: {
    name: 'ESP32 dev board (38-pin)', cat: 'Microcontroller boards', title: 'ESP32-DevKitC', chip: 'ESP32-WROOM', color: '#202124',
    rows: [['5V', 'CMD', 'SD3', 'SD2', 'IO13', 'GND', 'IO12', 'IO14', 'IO27', 'IO26', 'IO25', 'IO33', 'IO32', 'IO35', 'IO34', 'VN', 'VP', 'EN', '3V3'],
      ['CLK', 'SD0', 'SD1', 'IO15', 'IO2', 'IO0', 'IO4', 'IO16', 'IO17', 'IO5', 'IO18', 'IO19', 'GND', 'IO21', 'RX0', 'TX0', 'IO22', 'IO23', 'GND']],
    span: 10, rails: { ...STD_RAILS }, test: true, supply: espSupply(),
    io: { ...IO33, pulls: { EN: [10e3, 'v3'], IO0: [10e3, 'v3'] }, inputOnly: ['IO34', 'IO35', 'VP', 'VN'], noTest: ['CMD', 'CLK', 'SD0', 'SD1', 'SD2', 'SD3'] },
    blurb: 'Wide: it leaves one free row of holes on one side. GPIO 34–39 (VP, VN) are inputs only; SD0–3, CMD and CLK belong to the flash chip. Not 5 V tolerant.',
  },
  mcuEsp32d: {
    name: 'ESP32 dev board (30-pin)', cat: 'Microcontroller boards', title: 'ESP32 DEVKIT', chip: 'ESP32-WROOM', color: '#202124',
    rows: [['VIN', 'GND', 'D13', 'D12', 'D14', 'D27', 'D26', 'D25', 'D33', 'D32', 'D35', 'D34', 'VN', 'VP', 'EN'],
      ['3V3', 'GND', 'D15', 'D2', 'D4', 'RX2', 'TX2', 'D5', 'D18', 'D19', 'D21', 'RX0', 'TX0', 'D22', 'D23']],
    span: 10, rails: { ...STD_RAILS, VIN: 'v5' }, test: true, supply: espSupply(),
    io: { ...IO33, pulls: { EN: [10e3, 'v3'] }, inputOnly: ['D34', 'D35', 'VP', 'VN'] },
    blurb: 'VIN is the 5 V net (USB through a diode). D34, D35, VP and VN are inputs only. Not 5 V tolerant.',
  },
  mcuEsp32s3: {
    name: 'ESP32-S3 dev board (44-pin)', cat: 'Microcontroller boards', title: 'ESP32-S3', chip: 'ESP32-S3', color: '#202124',
    rows: [['G', '5V', 'IO14', 'IO13', 'IO12', 'IO11', 'IO10', 'IO9', 'IO46', 'IO3', 'IO8', 'IO18', 'IO17', 'IO16', 'IO15', 'IO7', 'IO6', 'IO5', 'IO4', 'RST', '3V3', '3V3'],
      ['G', 'G', 'IO19', 'IO20', 'IO21', 'IO47', 'IO48', 'IO45', 'IO0', 'IO35', 'IO36', 'IO37', 'IO38', 'IO39', 'IO40', 'IO41', 'IO42', 'IO2', 'IO1', 'RX', 'TX', 'G']],
    span: 10, rails: { ...STD_RAILS }, test: true, supply: espSupply(0.06),
    io: { ...IO33, pulls: { RST: [10e3, 'v3'], IO0: [10e3, 'v3'] }, noTest: ['IO35', 'IO36', 'IO37'] },
    blurb: 'IO19/IO20 are the native USB pins; IO35–37 are used by octal PSRAM on some modules. Not 5 V tolerant.',
  },
  mcuEsp32c3: {
    name: 'ESP32-C3 mini board', cat: 'Microcontroller boards', title: 'ESP32-C3', chip: 'C3', color: '#202124',
    rows: [['IO5', 'IO6', 'IO7', 'IO8', 'IO9', 'IO10', 'IO20', 'IO21'], ['5V', 'GND', '3V3', 'IO4', 'IO3', 'IO2', 'IO1', 'IO0']],
    span: 6, rails: { ...STD_RAILS }, test: true, supply: espSupply(0.03, 0.5), io: { ...IO33 },
    blurb: 'Thumb-size RISC-V board. IO20/IO21 are the UART pins. Not 5 V tolerant.',
  },
  mcuEspCam: {
    name: 'ESP32 camera board', cat: 'Microcontroller boards', title: 'ESP32-CAM', chip: 'CAM', color: '#202124',
    rows: [['5V', 'GND', 'IO12', 'IO13', 'IO15', 'IO14', 'IO2', 'IO4'], ['3V3', 'IO16', 'IO0', 'GND', 'VCC', 'U0R', 'U0T', 'GND']],
    span: 9, rails: { ...STD_RAILS, VCC: 'v3' }, test: true, supply: { ...espSupply(0.1), usb: null },
    io: { ...IO33, pulls: { IO0: [10e3, 'v3'] } },
    blurb: 'No USB: power from 5 V (it needs about 300 mA with the camera and Wi-Fi on) and program through U0R/U0T. IO0 to GND enters the bootloader. VCC is an output (3.3 V).',
  },
  mcuNodeMcu: {
    name: 'ESP8266 dev board (NodeMCU-type)', cat: 'Microcontroller boards', title: 'ESP8266', chip: 'ESP-12E', color: '#202124',
    rows: [['VIN', 'GND', 'RST', 'EN', '3V3', 'GND', 'CLK', 'SD0', 'CMD', 'SD1', 'SD2', 'SD3', 'RSV', 'RSV', 'A0'],
      ['3V3', 'GND', 'TX', 'RX', 'D8', 'D7', 'D6', 'D5', 'GND', '3V3', 'D4', 'D3', 'D2', 'D1', 'D0']],
    span: 9, rails: { ...STD_RAILS, VIN: 'v5' }, test: true, supply: espSupply(0.07),
    io: { ...IO33, R: 40, iRec: 0.012, iAbs: 0.02, pulls: { RST: [12e3, 'v3'], EN: [12e3, 'v3'], D3: [12e3, 'v3'], D4: [12e3, 'v3'], D8: [12e3, 'gnd'] },
      analog: { A0: 3.3 }, skip: ['RSV'], noTest: ['CLK', 'SD0', 'CMD', 'SD1', 'SD2', 'SD3'] },
    blurb: 'A0 reads 0–3.3 V through an onboard divider. D3, D4 must be high and D8 low at boot (pull resistors fitted). Not 5 V tolerant.',
  },
  mcuD1mini: {
    name: 'ESP8266 mini board (D1 mini-type)', cat: 'Microcontroller boards', title: 'D1 MINI', chip: 'ESP8266', color: '#1e3a8a',
    rows: [['3V3', 'D8', 'D7', 'D6', 'D5', 'D0', 'A0', 'RST'], ['5V', 'G', 'D4', 'D3', 'D2', 'D1', 'RX', 'TX']],
    span: 9, rails: { ...STD_RAILS }, test: true, supply: espSupply(0.07, 0.5),
    io: { ...IO33, R: 40, iRec: 0.012, iAbs: 0.02, pulls: { RST: [10e3, 'v3'], D3: [10e3, 'v3'], D4: [10e3, 'v3'], D8: [10e3, 'gnd'] }, analog: { A0: 3.2 } },
    blurb: 'A0 reads 0–3.2 V through an onboard divider. Not 5 V tolerant.',
  },
  mcuEsp01: {
    name: 'ESP-01 Wi-Fi module (ESP8266)', cat: 'Microcontroller boards', title: 'ESP-01', chip: '8266', color: '#202124',
    rows: [['TX', 'EN', 'RST', '3V3'], ['GND', 'IO2', 'IO0', 'RX']], span: 3, rails: { GND: 'gnd', '3V3': 'v3' }, test: true,
    supply: { nominal: { v3: 3.3 }, logic: 'v3', load: [['v3', 0.07]], limits: { v3: [3.0, 3.6, 3.6] } },
    io: { ...IO33, R: 40, iRec: 0.012, iAbs: 0.02 },
    needsHigh: { EN: 'EN is low: the chip stays off. Tie EN to 3.3 V (10 kΩ).', RST: 'RST is low: the chip is held in reset. Pull RST up to 3.3 V.' },
    blurb: 'Its 2 × 4 header shorts on a breadboard, so it is shown on an adapter across the channel. 3.3 V only, no regulator: 5 V destroys it, and it draws up to 300 mA on Wi-Fi.',
  },
  mcuPico: {
    name: 'Pico-type board (RP2040)', cat: 'Microcontroller boards', title: 'PICO', chip: 'RP2040', color: '#2f7d3a',
    rows: [['VBUS', 'VSYS', 'GND', '3V3_EN', '3V3', 'ADC_VREF', 'GP28', 'AGND', 'GP27', 'GP26', 'RUN', 'GP22', 'GND', 'GP21', 'GP20', 'GP19', 'GP18', 'GND', 'GP17', 'GP16'],
      ['GP0', 'GP1', 'GND', 'GP2', 'GP3', 'GP4', 'GP5', 'GND', 'GP6', 'GP7', 'GP8', 'GP9', 'GND', 'GP10', 'GP11', 'GP12', 'GP13', 'GND', 'GP14', 'GP15']],
    span: 7, rails: { ...STD_RAILS, VBUS: 'vbus', VSYS: 'vsys' }, test: true,
    supply: { nominal: { vbus: 5, vsys: 5, v3: 3.3 }, logic: 'v3', usb: 'vbus', diodes: [['vbus', 'vsys']],
      regs: [{ from: 'vsys', to: 'v3', v: 3.3, drop: -2, imax: 0.3, name: '3.3 V buck-boost' }], load: [['v3', 0.025]],
      limits: { vbus: [4.5, 5.25, 5.5], vsys: [1.8, 5.5, 5.5], v3: [3.0, 3.6, 3.6] } },
    io: { maxIn: 3.6, R: 80, iRec: 0.004, iAbs: 0.012, pulls: { RUN: [50e3, 'v3'], '3V3_EN': [100e3, 'vsys'], ADC_VREF: [200, 'v3'] }, analog: { GP26: 3.6, GP27: 3.6, GP28: 3.6, '3V3_EN': 5.5 } },
    variants: {
      'RP2040 (Pico-type)': {},
      'RP2040 + Wi-Fi (Pico W-type)': { chip: 'RP2040 W', supply: { load: [['v3', 0.05]] } },
      'RP2350, 5 V tolerant (Pico 2-type)': { chip: 'RP2350', io: { maxIn: 3.6, R: 80, iRec: 0.004, iAbs: 0.012, tol: 'all', pulls: { RUN: [50e3, 'v3'], '3V3_EN': [100e3, 'vsys'], ADC_VREF: [200, 'v3'] }, analog: { GP26: 3.6, GP27: 3.6, GP28: 3.6 } } },
    },
    blurb: 'Power from USB (VBUS), or 1.8–5.5 V into VSYS; the 3V3 pin gives up to 300 mA. GPIO drive defaults to 4 mA. GP26–28 are the ADC inputs.',
  },
  mcuBluePill: {
    name: 'STM32 "blue pill"-type board (F103C8)', cat: 'Microcontroller boards', title: 'STM32F103', chip: 'F103C8', color: '#1d4fae',
    rows: [['B12', 'B13', 'B14', 'B15', 'A8', 'A9', 'A10', 'A11', 'A12', 'A15', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', '5V', 'GND', '3V3'],
      ['VB', 'C13', 'C14', 'C15', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'B0', 'B1', 'B10', 'B11', 'R', 'GND', 'GND', '3V3']],
    span: 6, rails: { ...STD_RAILS }, test: true,
    supply: { nominal: { v5: 5, v3: 3.3 }, logic: 'v3', usb: 'v5', regs: [{ from: 'v5', to: 'v3', v: 3.3, drop: 0.3, imax: 0.15, name: '3.3 V regulator' }],
      load: [['v3', 0.03]], limits: { v5: [4.5, 5.5, 6], v3: [3.0, 3.6, 4.0] } },
    io: { maxIn: 3.6, R: 40, iRec: 0.008, iAbs: 0.025, tol: ['A8', 'A9', 'A10', 'A11', 'A12', 'A15', 'B3', 'B4', 'B6', 'B7', 'B8', 'B9', 'B10', 'B11', 'B12', 'B13', 'B14', 'B15'],
      pulls: { R: [10e3, 'v3'] }, analog: { VB: 3.6 } },
    blurb: 'Pins marked FT in the data sheet (most of port B and A8–A15) take 5 V; A0–A7, B0, B1, B5 and C13–C15 do not. C13 has the onboard LED.',
  },
  mcuBlackPill: {
    name: 'STM32 "black pill"-type board (F411)', cat: 'Microcontroller boards', title: 'STM32F411', chip: 'F411CE', color: '#1c1c1e',
    rows: [['5V', 'GND', '3V3', 'B10', 'B2', 'B1', 'B0', 'A7', 'A6', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'R', 'C15', 'C14', 'C13', 'VB'],
      ['B12', 'B13', 'B14', 'B15', 'A8', 'A9', 'A10', 'A11', 'A12', 'A15', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', '5V', 'GND', '3V3']],
    span: 6, rails: { ...STD_RAILS }, test: true,
    supply: { nominal: { v5: 5, v3: 3.3 }, logic: 'v3', usb: 'v5', regs: [{ from: 'v5', to: 'v3', v: 3.3, drop: 0.3, imax: 0.15, name: '3.3 V regulator' }],
      load: [['v3', 0.03]], limits: { v5: [4.5, 5.5, 6], v3: [3.0, 3.6, 4.0] } },
    io: { maxIn: 3.6, R: 40, iRec: 0.008, iAbs: 0.025, pulls: { R: [10e3, 'v3'] }, analog: { VB: 3.6 } },
    blurb: 'Checked as 3.3 V logic throughout (the 5 V-tolerant pins are not modelled): keep signals at 3.3 V.',
  },
  mcuTeensy: {
    name: 'Teensy-type board (i.MX RT1062)', cat: 'Microcontroller boards', title: 'TEENSY 4.0', chip: 'RT1062', color: '#2c7a3d',
    rows: [['VIN', 'GND', '3V3', ...range(13, 23).reverse()], ['GND', ...range(0, 12)]], span: 6,
    rails: { ...STD_RAILS }, test: true,
    supply: { nominal: { vin: 5, v3: 3.3 }, logic: 'v3', usb: 'vin', regs: [{ from: 'vin', to: 'v3', v: 3.3, drop: 0.3, imax: 0.25, name: '3.3 V regulator' }],
      load: [['v3', 0.1]], limits: { vin: [3.6, 5.5, 6], v3: [3.0, 3.6, 3.6] } },
    io: { maxIn: 3.6, R: 50, iRec: 0.006, iAbs: 0.01 },
    blurb: 'Pins are numbered 0–23. Fast and power-hungry (about 100 mA). Not 5 V tolerant.',
  },
  mcuXiao: {
    name: 'Thumb-size board (SAMD21, XIAO-type)', cat: 'Microcontroller boards', title: 'XIAO', chip: 'SAMD21', color: '#202124',
    rows: [['5V', 'GND', '3V3', 'D10', 'D9', 'D8', 'D7'], ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6']], span: 6,
    rails: { ...STD_RAILS }, test: true,
    supply: { nominal: { v5: 5, v3: 3.3 }, logic: 'v3', usb: 'v5', regs: [{ from: 'v5', to: 'v3', v: 3.3, drop: 0.25, imax: 0.2, name: '3.3 V regulator' }],
      load: [['v3', 0.015]], limits: { v5: [4.5, 5.5, 6], v3: [3.0, 3.6, 3.6] } },
    io: { maxIn: 3.6, R: 60, iRec: 0.007, iAbs: 0.014 },
    blurb: 'D4/D5 are SDA/SCL, D6/D7 TX/RX, D8–D10 SPI. Not 5 V tolerant.',
  },

  // ===== bare microcontroller chips =====
  mcu328p: {
    name: 'ATmega328P microcontroller (DIP-28)', cat: 'Microcontroller chips', title: 'ATmega328P', color: '#26272b', chipStyle: true,
    dip: ['RESET', 'PD0', 'PD1', 'PD2', 'PD3', 'PD4', 'VCC', 'GND', 'XTAL1', 'XTAL2', 'PD5', 'PD6', 'PD7', 'PB0', 'PB1', 'PB2', 'PB3', 'PB4', 'PB5', 'AVCC', 'AREF', 'GND', 'PC0', 'PC1', 'PC2', 'PC3', 'PC4', 'PC5'],
    rails: { GND: 'gnd', VCC: 'vcc' }, test: true,
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.01]], limits: { vcc: [1.8, 5.5, 6] }, brown: 1.8 },
    io: { maxIn: 'rel', R: 25, iRec: 0.02, iAbs: 0.04, skip: ['XTAL1', 'XTAL2'] },
    needsHigh: { RESET: 'RESET is low: the chip is held in reset. Pull it up to VCC with 10 kΩ.' },
    extraCheck: (h) => { const d = Math.abs(h.vpin('AVCC') - h.vr('vcc')); return d > 0.3 ? [['bad', `AVCC at ${V(h.vpin('AVCC'))} but VCC at ${V(h.vr('vcc'))}: connect AVCC to VCC even if you do not use the ADC.`]] : []; },
    blurb: 'The bare chip of Uno/Nano-type boards. Pin 1 (dot) is RESET. Connect both GND pins and AVCC; it runs on its internal 8 MHz clock without a crystal.',
  },
  mcuTiny85: {
    name: 'ATtiny85 microcontroller (DIP-8)', cat: 'Microcontroller chips', title: 'ATtiny85', color: '#26272b', chipStyle: true,
    dip: ['PB5', 'PB3', 'PB4', 'GND', 'PB0', 'PB1', 'PB2', 'VCC'], rails: { GND: 'gnd', VCC: 'vcc' }, test: true,
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.005]], limits: { vcc: [1.8, 5.5, 6] }, brown: 1.8 },
    io: { maxIn: 'rel', R: 25, iRec: 0.02, iAbs: 0.04 },
    blurb: 'PB5 is also RESET (internal pull-up). Pin 1 is at the dot.',
  },
  mcu8051: {
    name: '8051-type microcontroller (DIP-40)', cat: 'Microcontroller chips', title: '89S52 (8051)', color: '#26272b', chipStyle: true,
    dip: [...range(0, 7, 'P1.'), 'RST', ...range(0, 7, 'P3.'), 'XTAL2', 'XTAL1', 'GND', ...range(0, 7, 'P2.'), 'PSEN', 'ALE', 'EA', ...range(0, 7, 'P0.').reverse(), 'VCC'],
    rails: { GND: 'gnd', VCC: 'vcc' }, test: true,
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.015]], limits: { vcc: [4.0, 5.5, 6.6] }, brown: 3.5 },
    io: { maxIn: 'rel', R: 300, iRec: 0.01, iAbs: 0.015, skip: ['XTAL1', 'XTAL2'] },
    needsHigh: { EA: 'EA is low: the chip runs from external memory. Tie EA to VCC to run the internal flash.' },
    extraCheck: (h) => (h.vpin('RST') > 0.5 * h.vr('vcc') ? [['warn', 'RST is high: the chip is held in reset (8051 reset is active HIGH; use 10 µF to VCC and 10 kΩ to GND).']] : []),
    blurb: 'Classic 40-pin 8051. Port 0 needs external pull-ups when used as I/O; reset is active HIGH.',
  },
  mcuPic84: {
    name: 'PIC16F84A-type microcontroller (DIP-18)', cat: 'Microcontroller chips', title: 'PIC16F84A', color: '#26272b', chipStyle: true,
    dip: ['RA2', 'RA3', 'RA4', 'MCLR', 'VSS', 'RB0', 'RB1', 'RB2', 'RB3', 'RB4', 'RB5', 'RB6', 'RB7', 'VDD', 'OSC2', 'OSC1', 'RA0', 'RA1'],
    rails: { VSS: 'gnd', VDD: 'vcc' }, test: true,
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.002]], limits: { vcc: [4.0, 5.5, 7.5] }, brown: 3 },
    io: { maxIn: 'rel', R: 30, iRec: 0.02, iAbs: 0.025, skip: ['OSC1', 'OSC2'] },
    needsHigh: { MCLR: 'MCLR is low: the chip is held in reset. Pull it up to VDD with 10 kΩ.' },
    blurb: 'RA4 is open-drain. Needs a crystal or RC on OSC1/OSC2 to run.',
  },

  // ===== single-board computers =====
  sbc40: {
    name: '40-pin single-board computer (Pi-type)', cat: 'Single-board computers', title: '40-PIN SBC', chip: 'SoC', color: '#2e7d32',
    rows: [SBC40_TOP, SBC40_BOT], span: 3, rails: { ...STD_RAILS }, test: true, usbLabel: 'Own power supply (USB-C)',
    supply: { nominal: { v5: 5, v3: 3.3 }, logic: 'v3', usb: 'v5', usbV: 5.4, usbI: 3,
      regs: [{ from: 'v5', to: 'v3', v: 3.3, drop: 0.4, imax: 0.5, name: '3.3 V rail' }], load: [['v5', 0.6]],
      limits: { v5: [4.75, 5.25, 6], v3: [3.0, 3.6, 3.6] } },
    io: { maxIn: 3.6, R: 50, iRec: 0.008, iAbs: 0.016, pulls: { GPIO2: [1.8e3, 'v3'], GPIO3: [1.8e3, 'v3'] }, noTest: ['GPIO0', 'GPIO1'] },
    variants: {
      'Pi 4-type': {}, 'Pi 5-type': { supply: { load: [['v5', 0.8]] } }, 'Pi 3-type': { supply: { load: [['v5', 0.4]] } },
      'Pi Zero 2-type': { supply: { load: [['v5', 0.12]] } },
    },
    lowV5: 'Under-voltage: the 5 V rail is below 4.75 V, so the board throttles or resets. Use a 5.1 V, 3 A supply.',
    blurb: 'Header pins 1–40 through a T-shaped breakout: even pins (5 V side) on top, odd pins below. GPIO is 3.3 V only, never 5 V; GPIO2/3 have 1.8 kΩ pull-ups. GPIO0/1 are reserved for the HAT EEPROM.',
  },
  sbcBone: {
    name: 'BeagleBone-type computer (P9 header)', cat: 'Single-board computers', title: 'P9 HEADER', chip: 'AM335x', color: '#202124',
    rows: [['GND', '3V3', 'VDD_5V', 'SYS_5V', 'SYS_RESET', 'P9_12', 'P9_14', 'P9_16', 'P9_18', 'P9_20', 'P9_22', 'P9_24', 'P9_26', 'P9_28', 'P9_30', 'VDD_ADC', 'GNDA_ADC', 'AIN5', 'AIN3', 'AIN1', 'P9_42', 'GND', 'GND'],
      ['GND', '3V3', 'VDD_5V', 'SYS_5V', 'PWR_BUT', 'P9_11', 'P9_13', 'P9_15', 'P9_17', 'P9_19', 'P9_21', 'P9_23', 'P9_25', 'P9_27', 'P9_29', 'P9_31', 'AIN4', 'AIN6', 'AIN2', 'AIN0', 'P9_41', 'GND', 'GND']],
    span: 3, rails: { GND: 'gnd', GNDA_ADC: 'gnd', '3V3': 'v3', VDD_5V: 'vdd5', SYS_5V: 'sys5', VDD_ADC: 'vadc' }, test: true, usbLabel: 'Own power supply (5 V barrel)',
    supply: { nominal: { vdd5: 5, sys5: 5, v3: 3.3, vadc: 1.8 }, logic: 'v3', usb: 'vdd5', usbI: 2,
      regs: [{ from: 'vdd5', to: 'sys5', v: 5.5, drop: 0, imax: 1, name: 'SYS_5V switch' }, { from: 'sys5', to: 'v3', v: 3.3, drop: 0.3, imax: 0.25, name: '3.3 V rail' },
        { from: 'v3', to: 'vadc', v: 1.8, drop: 0.2, imax: 0.01, name: '1.8 V ADC reference' }],
      load: [['sys5', 0.4]], limits: { vdd5: [4.75, 5.25, 5.5], sys5: [4.5, 5.25, 5.5], v3: [3.0, 3.6, 3.6] } },
    io: { maxIn: 3.6, R: 60, iRec: 0.006, iAbs: 0.008, pulls: { SYS_RESET: [10e3, 'v3'], PWR_BUT: [10e3, 'sys5'] },
      analog: { PWR_BUT: 5.5, AIN0: 1.8, AIN1: 1.8, AIN2: 1.8, AIN3: 1.8, AIN4: 1.8, AIN5: 1.8, AIN6: 1.8 }, noTest: ['PWR_BUT', 'SYS_RESET'] },
    blurb: 'The P9 expansion header, odd pins below and even pins on top. The analog inputs AIN0–6 take 0–1.8 V only: more damages the processor. GPIO is 3.3 V.',
  },

  // ===== sensor modules =====
  modSonar: {
    name: 'Ultrasonic ranger (HC-SR04-type)', cat: 'Sensor modules', title: 'ULTRASONIC', color: '#1d4fae', h: 46, deco: 'sonar',
    row: ['VCC', 'Trig', 'Echo', 'GND'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.015]], limits: { vcc: [4.5, 5.5, 6] } },
    io: { maxIn: 5.5 }, props: [{ key: 'cm', label: 'Distance', kind: 'range', min: 2, max: 450, step: 1, def: 50, fmt: (v) => v + ' cm' }], knob: 'cm',
    behave: (ctx, h) => {
      const st = { hi: false, t0: 0, a: Infinity, b: -1 }, trig = h.pin('Trig');
      h.add({ stamp() {}, accept(c) {
        if (!h.powered(c)) { st.hi = false; st.b = -1; return; }
        const v = c.v(trig) - c.v(h.gnd), t = c.t;
        if (v > 2) { if (!st.hi) { st.hi = true; st.t0 = t; } }
        else if (st.hi) {
          st.hi = false;
          if (t - st.t0 >= 9e-6 && t > st.b) { const d = ctx.p.cm; st.a = t + 250e-6; st.b = st.a + (d > 400 ? 0.038 : d * 58e-6); }
        }
      } });
      h.drive('Echo', (c) => (c.tNow >= st.a && c.tNow < st.b ? 1 : 0), 'vcc', 50);
    },
    blurb: 'A pulse of 10 µs or more on Trig starts a ping; Echo then goes high for 58 µs per cm (38 ms with no echo). Echo is a 5 V signal: divide it down for a 3.3 V board.',
  },
  modPir: {
    name: 'PIR motion sensor (HC-SR501-type)', cat: 'Sensor modules', title: 'PIR', color: '#1f7a3a', h: 50, deco: 'dome',
    row: ['VCC', 'OUT', 'GND'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5, v3: 3.3 }, logic: 'vcc', regs: [{ from: 'vcc', to: 'v3', v: 3.3, drop: 1.0, imax: 0.1, name: '3.3 V regulator' }],
      load: [['v3', 0.00006]], limits: { vcc: [4.5, 20, 20] }, brown: 4 },
    outs: { OUT: { f: (p) => (p.motion ? 1 : 0), rail: 'v3', R: 300 } },
    props: [{ key: 'motion', label: 'Motion detected', kind: 'bool', def: false }], dbl: (p) => ({ motion: !p.motion }),
    blurb: 'OUT goes to 3.3 V while motion is detected (double-click the sensor to toggle). Safe for 3.3 V and 5 V boards.',
  },
  modDht: {
    name: 'Temperature/humidity module (DHT-type, 3-pin)', cat: 'Sensor modules', title: 'DHT22', color: '#1d4fae', h: 40,
    row: ['+', 'OUT', '−'], rails: { '+': 'vcc', '−': 'gnd' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.0015]], limits: { vcc: [3.3, 5.5, 6] }, brown: 2.9 },
    io: { maxIn: 'rel', pulls: { OUT: [10e3, 'vcc'] } },
    variants: { 'DHT22 (AM2302)': {}, 'DHT11': { title: 'DHT11', supply: { limits: { vcc: [3.0, 5.5, 6] } } } },
    blurb: 'Single-wire data with the 10 kΩ pull-up already on the module.',
  },
  modDhtBare: {
    name: 'Temperature/humidity sensor (DHT22-type, 4-pin)', cat: 'Sensor modules', title: 'DHT22', color: '#f2f2f0', dark: true, h: 44,
    row: ['VCC', 'DATA', 'NC', 'GND'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.0015]], limits: { vcc: [3.3, 5.5, 6] }, brown: 2.9 },
    io: { maxIn: 'rel', skip: ['NC'] }, needsHigh: { DATA: 'DATA idles low: the bare sensor needs a 4.7–10 kΩ pull-up from DATA to VCC.' },
    blurb: 'The bare sensor: add a 4.7–10 kΩ pull-up from DATA to VCC.',
  },
  modDs18b20: {
    name: 'Digital thermometer (DS18B20-type, TO-92)', cat: 'Sensor modules', to92: 'DS18B20',
    row: ['GND', 'DQ', 'VDD'], rails: { GND: 'gnd', VDD: 'vcc' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.001]], limits: { vcc: [3.0, 5.5, 6] } },
    io: { maxIn: 'rel' }, needsHigh: { DQ: 'DQ idles low: the 1-Wire bus needs a 4.7 kΩ pull-up from DQ to VDD.' },
    blurb: 'Flat face towards you: GND, DQ, VDD. 1-Wire bus: a 4.7 kΩ pull-up from DQ to VDD is required.',
  },
  modLm35: {
    name: 'Analog temperature sensor (LM35-type)', cat: 'Sensor modules', to92: 'LM35',
    row: ['+VS', 'VOUT', 'GND'], rails: { '+VS': 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.00006]], limits: { vcc: [4, 20, 35] }, brown: 4 },
    outs: { VOUT: { f: (p, v) => (v > 0 ? clamp01((0.01 * p.T) / v) : 0), R: 1 } },
    props: [{ key: 'T', label: 'Temperature', kind: 'range', min: 0, max: 150, step: 0.5, def: 25, fmt: (v) => v + ' °C' }], knob: 'T',
    blurb: 'VOUT = 10 mV/°C (250 mV at 25 °C). Flat face towards you: +VS, VOUT, GND.',
  },
  modTmp36: {
    name: 'Analog temperature sensor (TMP36-type)', cat: 'Sensor modules', to92: 'TMP36',
    row: ['+VS', 'VOUT', 'GND'], rails: { '+VS': 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 3.3 }, logic: 'vcc', load: [['vcc', 0.00005]], limits: { vcc: [2.7, 5.5, 5.5] }, brown: 2.7 },
    outs: { VOUT: { f: (p, v) => (v > 0 ? clamp01((0.5 + 0.01 * p.T) / v) : 0), R: 1 } },
    props: [{ key: 'T', label: 'Temperature', kind: 'range', min: -40, max: 125, step: 0.5, def: 25, fmt: (v) => v + ' °C' }], knob: 'T',
    blurb: 'VOUT = 500 mV + 10 mV/°C (750 mV at 25 °C). Works from 3.3 V boards.',
  },
  modBme280: {
    name: 'Pressure/humidity sensor breakout (BME280-type, 3.3 V)', cat: 'Sensor modules', title: 'BME280', color: '#6b2fa0', h: 40,
    row: ['VCC', 'GND', 'SCL', 'SDA', 'CSB', 'SDO'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 3.3 }, logic: 'vcc', load: [['vcc', 0.0004]], limits: { vcc: [1.71, 3.6, 4.25] }, brown: 1.7 },
    io: { maxIn: 'rel', pulls: { SCL: [10e3, 'vcc'], SDA: [10e3, 'vcc'], CSB: [10e3, 'vcc'] } },
    blurb: 'The common small breakout with no regulator: 3.3 V only. I²C with 10 kΩ pull-ups; SDO to GND gives address 0x76, to VCC 0x77.',
  },
  modMpu6050: {
    name: 'Accelerometer/gyro module (MPU-6050-type)', cat: 'Sensor modules', title: 'MPU-6050', color: '#1d4fae', h: 40,
    row: ['VCC', 'GND', 'SCL', 'SDA', 'XDA', 'XCL', 'AD0', 'INT'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5, v3: 3.3 }, logic: 'v3', regs: [{ from: 'vcc', to: 'v3', v: 3.3, drop: 0.3, imax: 0.1, name: '3.3 V regulator' }],
      load: [['v3', 0.004]], limits: { vcc: [3.3, 5.5, 6] }, brown: 2.4 },
    io: { maxIn: 5.5, pulls: { SCL: [4.7e3, 'v3'], SDA: [4.7e3, 'v3'], AD0: [4.7e3, 'gnd'] } },
    outs: { INT: { f: () => 0, rail: 'v3', R: 100 } },
    blurb: 'Onboard 3.3 V regulator and 4.7 kΩ I²C pull-ups to 3.3 V, so it suits 3.3 V and 5 V boards. AD0 picks address 0x68/0x69.',
  },
  modTof: {
    name: 'Time-of-flight distance sensor (VL53L0X-type)', cat: 'Sensor modules', title: 'VL53L0X', color: '#6b2fa0', h: 40,
    row: ['VIN', 'GND', 'SCL', 'SDA', 'GPIO1', 'XSHUT'], rails: { VIN: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5, v28: 2.8 }, logic: 'v28', regs: [{ from: 'vcc', to: 'v28', v: 2.8, drop: 0.3, imax: 0.1, name: '2.8 V regulator' }],
      load: [['v28', 0.019]], limits: { vcc: [2.6, 5.5, 6] }, brown: 2.4 },
    io: { maxIn: 5.5, pulls: { SCL: [10e3, 'v28'], SDA: [10e3, 'v28'], GPIO1: [10e3, 'v28'], XSHUT: [10e3, 'v28'] } },
    blurb: 'I²C at address 0x29 with level-shifted pull-ups; hold XSHUT low to switch it off.',
  },
  modSoil: {
    name: 'Soil moisture sensor (capacitive)', cat: 'Sensor modules', title: 'SOIL', color: '#202124', h: 52, deco: 'probe',
    row: ['GND', 'VCC', 'AOUT'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5, v3: 3.3 }, logic: 'v3', regs: [{ from: 'vcc', to: 'v3', v: 3.3, drop: 0.3, imax: 0.1, name: '3.3 V regulator' }],
      load: [['v3', 0.005]], limits: { vcc: [3.3, 5.5, 6] }, brown: 2.8 },
    outs: { AOUT: { f: (p, v) => (v > 0 ? clamp01((2.9 - 1.5 * p.m) / v) : 0), rail: 'v3', R: 1000 } },
    props: [{ key: 'm', label: 'Moisture', kind: 'range', min: 0, max: 1, step: 0.01, def: 0.4, fmt: (v) => Math.round(v * 100) + ' %' }], knob: 'm',
    blurb: 'AOUT falls as the soil gets wetter: about 2.9 V dry, 1.4 V in water.',
  },
  modGas: {
    name: 'Gas sensor module (MQ-2-type)', cat: 'Sensor modules', title: 'MQ-2', color: '#1d4fae', h: 50, deco: 'can',
    row: ['VCC', 'GND', 'DO', 'AO'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.16]], limits: { vcc: [4.8, 5.2, 6] }, brown: 4 },
    outs: { AO: { f: (p) => 0.1 + 0.8 * p.gas, R: 1000 }, DO: { f: (p) => (0.1 + 0.8 * p.gas > p.thr ? 0 : 1), R: 1000 } },
    props: [{ key: 'gas', label: 'Gas level', kind: 'range', min: 0, max: 1, step: 0.01, def: 0.1, fmt: (v) => Math.round(v * 100) + ' %' },
      { key: 'thr', label: 'DO threshold', kind: 'range', min: 0.1, max: 0.9, step: 0.01, def: 0.5, fmt: (v) => Math.round(v * 100) + ' % of VCC' }], knob: 'gas',
    blurb: 'Its heater draws about 160 mA from 5 V: more than a board\'s 5 V pin should give for long. AO rises with gas; DO goes LOW above the threshold.',
  },
  modSound: {
    name: 'Sound sensor module (microphone + comparator)', cat: 'Sensor modules', title: 'SOUND', color: '#a32020', h: 44, deco: 'mic',
    row: ['AO', 'GND', 'VCC', 'DO'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.004]], limits: { vcc: [3.3, 5.5, 6] }, brown: 3 },
    outs: { AO: { f: (p) => 0.5 + 0.45 * p.level, R: 1000 }, DO: { f: (p) => (p.level > p.thr ? 1 : 0), R: 1000 } },
    props: [{ key: 'level', label: 'Sound level', kind: 'range', min: 0, max: 1, step: 0.01, def: 0, fmt: (v) => Math.round(v * 100) + ' %' },
      { key: 'thr', label: 'DO threshold', kind: 'range', min: 0, max: 1, step: 0.01, def: 0.5, fmt: (v) => Math.round(v * 100) + ' %' }], knob: 'level',
    blurb: 'AO sits at half supply and swings with sound; DO goes HIGH above the threshold set by the trimmer.',
  },
  modIr: {
    name: 'IR receiver, 38 kHz (VS1838-type)', cat: 'Sensor modules', to92: 'IR 38k',
    row: ['OUT', 'GND', 'VCC'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.0015]], limits: { vcc: [2.7, 5.5, 6] }, brown: 2.5 },
    io: { pulls: { OUT: [30e3, 'vcc'] }, maxIn: 'rel' },
    blurb: 'OUT idles HIGH (internal pull-up) and pulses LOW while a 38 kHz remote signal arrives.',
  },
  modTouch: {
    name: 'Capacitive touch pad (TTP223-type)', cat: 'Sensor modules', title: 'TOUCH', color: '#a32020', h: 44, deco: 'pad',
    row: ['GND', 'VCC', 'SIG'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 3.3 }, logic: 'vcc', load: [['vcc', 0.002]], limits: { vcc: [2.0, 5.5, 6] }, brown: 2 },
    outs: { SIG: { f: (p) => (p.touch ? 1 : 0), R: 200 } },
    props: [{ key: 'touch', label: 'Touched', kind: 'bool', def: false }], momentary: 'touch',
    blurb: 'SIG goes HIGH (to VCC) while the pad is touched: press and hold it on the board.',
  },
  modAcs712: {
    name: 'Current sensor module (ACS712-type)', cat: 'Sensor modules', title: 'ACS712', color: '#a32020', h: 44,
    row: ['IP+', 'IP−', 'VCC', 'OUT', 'GND'], xs: [0, 1, 3, 4, 5], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.01]], limits: { vcc: [4.5, 5.5, 8] }, brown: 4 },
    io: { skip: ['IP+', 'IP−'] }, // the isolated current path is not judged against the module's GND
    variants: { '5 A (185 mV/A)': { sens: 0.185, amax: 5 }, '20 A (100 mV/A)': { sens: 0.1, amax: 20 }, '30 A (66 mV/A)': { sens: 0.066, amax: 30 } },
    behave: (ctx, h, S) => {
      const a = h.pin('IP+'), b = h.pin('IP−'), Rs = 1.2e-3;
      h.add(new E.Resistor(a, b, Rs));
      const amps = (c) => (c.vp(a) - c.vp(b)) / Rs;
      h.drive('OUT', (c) => clamp01(0.5 + (S.sens * amps(c)) / 5), 'vcc', 20);
      h.check((c) => { const i = (c.v(a) - c.v(b)) / Rs; return Math.abs(i) > S.amax ? [['warn', `${i.toFixed(1)} A through IP+/IP−: above the ${S.amax} A range.`]] : []; });
    },
    blurb: 'Hall-effect sensor: the measured current flows IP+ → IP− through 1.2 mΩ, isolated from the output. OUT = VCC/2 + sensitivity × current.',
  },
  modIna219: {
    name: 'Current/power monitor breakout (INA219-type)', cat: 'Sensor modules', title: 'INA219', color: '#6b2fa0', h: 40,
    row: ['VCC', 'GND', 'SCL', 'SDA', 'VIN+', 'VIN−'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 3.3 }, logic: 'vcc', load: [['vcc', 0.001]], limits: { vcc: [3.0, 5.5, 6] }, brown: 2.8 },
    io: { maxIn: 'rel', pulls: { SCL: [10e3, 'vcc'], SDA: [10e3, 'vcc'] }, analog: { 'VIN+': 26, 'VIN−': 26 } },
    behave: (ctx, h) => {
      const a = h.pin('VIN+'), b = h.pin('VIN−');
      h.add(new E.Resistor(a, b, 0.1));
      h.check((c) => { const i = (c.v(a) - c.v(b)) / 0.1; return Math.abs(i) > 3.2 ? [['warn', `${i.toFixed(2)} A through the 0.1 Ω shunt: above its 3.2 A range.`]] : []; });
    },
    blurb: 'High-side monitor: put VIN+ → VIN− in series with the load (0.1 Ω shunt, up to 26 V and 3.2 A). I²C with 10 kΩ pull-ups.',
  },
  modAds1115: {
    name: '16-bit ADC breakout (ADS1115-type)', cat: 'Sensor modules', title: 'ADS1115', color: '#1d4fae', h: 40,
    row: ['VDD', 'GND', 'SCL', 'SDA', 'ADDR', 'ALRT', 'A0', 'A1', 'A2', 'A3'], rails: { VDD: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 3.3 }, logic: 'vcc', load: [['vcc', 0.0002]], limits: { vcc: [2.0, 5.5, 7] }, brown: 2 },
    io: { maxIn: 'rel', pulls: { SCL: [10e3, 'vcc'], SDA: [10e3, 'vcc'], ADDR: [10e3, 'gnd'] } },
    blurb: 'Analog inputs must stay between GND and VDD (+0.3 V). 10 kΩ pull-ups on SCL/SDA; ADDR to GND = 0x48.',
  },
  // ===== communication & storage =====
  modHc05: {
    name: 'Bluetooth serial module (HC-05-type)', cat: 'Comms & storage modules', title: 'BLUETOOTH', color: '#1d4fae', h: 46,
    row: ['STATE', 'RXD', 'TXD', 'GND', 'VCC', 'EN'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5, v3: 3.3 }, logic: 'v3', regs: [{ from: 'vcc', to: 'v3', v: 3.3, drop: 0.3, imax: 0.1, name: '3.3 V regulator' }],
      load: [['v3', 0.03]], limits: { vcc: [3.6, 6, 6] }, brown: 3 },
    io: { maxIn: 3.6 }, outs: { TXD: { f: () => 1, rail: 'v3', R: 100 }, STATE: { f: () => 0, rail: 'v3', R: 100 } },
    blurb: 'Supply 3.6–6 V, but the RXD pin is 3.3 V logic: feed it from a 5 V board through a divider (1 kΩ / 2 kΩ). TXD idles HIGH at 3.3 V.',
  },
  modGps: {
    name: 'GPS receiver module (NEO-6M-type)', cat: 'Comms & storage modules', title: 'GPS', color: '#1d4fae', h: 46, deco: 'patch',
    row: ['VCC', 'RX', 'TX', 'GND'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5, v3: 3.3 }, logic: 'v3', regs: [{ from: 'vcc', to: 'v3', v: 3.3, drop: 0.3, imax: 0.15, name: '3.3 V regulator' }],
      load: [['v3', 0.045]], limits: { vcc: [3.3, 5.5, 6] }, brown: 2.8 },
    io: { maxIn: 3.6 }, outs: { TX: { f: () => 1, rail: 'v3', R: 100 } },
    blurb: 'UART at 9600 baud. TX idles HIGH at 3.3 V; RX is 3.3 V logic, so divide a 5 V board\'s TX down.',
  },
  modRfid: {
    name: 'RFID reader (RC522-type, 3.3 V)', cat: 'Comms & storage modules', title: 'RFID', color: '#1d4fae', h: 54, deco: 'coil',
    row: ['SDA', 'SCK', 'MOSI', 'MISO', 'IRQ', 'GND', 'RST', '3.3V'], rails: { '3.3V': 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 3.3 }, logic: 'vcc', load: [['vcc', 0.026]], limits: { vcc: [2.5, 3.6, 4.0] }, brown: 2.5 },
    io: { maxIn: 3.6 },
    blurb: '3.3 V only: never connect its 3.3V pin to 5 V. SPI; SDA is the chip select.',
  },
  modNrf24: {
    name: '2.4 GHz radio module (nRF24L01-type)', cat: 'Comms & storage modules', title: 'nRF24L01', color: '#202124', h: 44, deco: 'antenna',
    row: ['GND', 'VCC', 'CE', 'CSN', 'SCK', 'MOSI', 'MISO', 'IRQ'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 3.3 }, logic: 'vcc', load: [['vcc', 0.012]], limits: { vcc: [1.9, 3.6, 3.6] }, brown: 1.9 },
    io: { maxIn: 5.25 },
    blurb: 'Supply 1.9–3.6 V (put 10 µF across VCC–GND), but its inputs tolerate 5 V. Its 2 × 4 header is shown on an adapter.',
  },
  modSd: {
    name: 'microSD card module (5 V, level-shifted)', cat: 'Comms & storage modules', title: 'microSD', color: '#1d4fae', h: 50, deco: 'sd',
    row: ['GND', 'VCC', 'MISO', 'MOSI', 'SCK', 'CS'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5, v3: 3.3 }, logic: 'v3', regs: [{ from: 'vcc', to: 'v3', v: 3.3, drop: 1.0, imax: 0.2, name: '3.3 V regulator' }],
      load: [['v3', 0.03]], limits: { vcc: [4.5, 5.5, 6] }, brown: 3 },
    io: { maxIn: 5.5 },
    blurb: 'Regulator and level shifter on board: needs 5 V on VCC (from 3.3 V the card may not start). SPI.',
  },
  modFtdi: {
    name: 'USB-serial adapter (6-pin)', cat: 'Comms & storage modules', title: 'USB-SERIAL', color: '#a32020', h: 44, deco: 'usb',
    row: ['GND', 'CTS', 'VCC', 'TXD', 'RXD', 'DTR'], rails: { GND: 'gnd', VCC: 'v5' },
    supply: { nominal: { v5: 5, v3: 3.3 }, logic: 'v5', usb: 'v5', load: [['v5', 0.015]], limits: { v5: [4.5, 5.5, 6] } }, usbLabel: 'Plugged into USB',
    io: { maxIn: 5.5 }, outs: { TXD: { f: () => 1, R: 100 }, DTR: { f: () => 1, R: 100 } },
    variants: {
      '5 V jumper': {},
      '3.3 V jumper': { rails: { GND: 'gnd', VCC: 'v3' }, supply: { nominal: { v5: 5, v3: 3.3 }, logic: 'v3', usb: 'v5', regs: [{ from: 'v5', to: 'v3', v: 3.3, drop: 0.3, imax: 0.05, name: '3.3 V output' }],
        load: [['v5', 0.015]], limits: { v3: [3.0, 3.6, 4] } }, io: { maxIn: 3.6 } },
    },
    blurb: 'Programs boards without USB: GND–GND, TXD → RX, RXD ← TX, DTR through 100 nF to RESET. VCC powers the target (the jumper picks 5 V or 3.3 V).',
  },
  modRtc: {
    name: 'Real-time clock module (DS3231-type)', cat: 'Comms & storage modules', title: 'RTC', color: '#1d4fae', h: 46, deco: 'cell',
    row: ['32K', 'SQW', 'SCL', 'SDA', 'VCC', 'GND'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 3.3 }, logic: 'vcc', load: [['vcc', 0.0002]], limits: { vcc: [2.3, 5.5, 6] }, brown: 2.3 },
    io: { maxIn: 'rel', pulls: { SCL: [4.7e3, 'vcc'], SDA: [4.7e3, 'vcc'], SQW: [4.7e3, 'vcc'], '32K': [4.7e3, 'vcc'] } },
    blurb: 'I²C address 0x68. Its 4.7 kΩ pull-ups go to VCC: power it from 3.3 V when the board is 3.3 V.',
  },
  // ===== displays, input & power =====
  modOled: {
    name: 'OLED display 0.96" (SSD1306-type, I²C)', cat: 'Displays, input & power modules', title: 'OLED', color: '#1d4fae', h: 64, deco: 'oled',
    row: ['GND', 'VCC', 'SCL', 'SDA'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5, v3: 3.3 }, logic: 'v3', regs: [{ from: 'vcc', to: 'v3', v: 3.3, drop: 0.3, imax: 0.1, name: '3.3 V regulator' }],
      load: [['v3', 0.02]], limits: { vcc: [3.3, 5.5, 6] }, brown: 2.8 },
    io: { maxIn: 5.5, pulls: { SCL: [4.7e3, 'v3'], SDA: [4.7e3, 'v3'] } },
    blurb: 'I²C address 0x3C. Check the pin order printed on yours: some swap GND and VCC.',
  },
  modLcd: {
    name: 'LCD 16×2 with I²C backpack (PCF8574-type)', cat: 'Displays, input & power modules', title: 'LCD 16×2', color: '#1d4fae', h: 64, deco: 'lcd',
    row: ['GND', 'VCC', 'SDA', 'SCL'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.025]], limits: { vcc: [4.5, 5.5, 6] }, brown: 4 },
    io: { maxIn: 'rel', pulls: { SDA: [4.7e3, 'vcc'], SCL: [4.7e3, 'vcc'] } },
    blurb: '5 V display. Its I²C pull-ups go to 5 V, which is too much for a 3.3 V board\'s pins: use a level shifter there.',
  },
  modMax7219: {
    name: 'LED matrix 8×8 (MAX7219-type)', cat: 'Displays, input & power modules', title: '8×8 MATRIX', color: '#a32020', h: 60, deco: 'matrix',
    row: ['VCC', 'GND', 'DIN', 'CS', 'CLK'], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.03]], limits: { vcc: [4.0, 5.5, 6] }, brown: 4 },
    io: { maxIn: 'rel' },
    blurb: 'SPI-style input. With every LED on it draws over 300 mA: power the matrix from the supply, not a board pin.',
  },
  modWs2812: {
    name: 'Addressable RGB LED (WS2812B-type)', cat: 'Displays, input & power modules', title: 'RGB', color: '#202124', h: 36, deco: 'pixel',
    row: ['5V', 'DIN', 'DOUT', 'GND'], rails: { '5V': 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.001]], limits: { vcc: [3.5, 5.3, 6] }, brown: 3.5 },
    io: { maxIn: 'rel' }, outs: { DOUT: { f: () => 0, R: 50 } },
    blurb: 'DIN needs at least 0.7 × VDD (3.5 V at 5 V) for a HIGH, so a 3.3 V board needs a level shifter or a lower VDD. Up to 60 mA per LED at full white.',
  },
  modJoystick: {
    name: 'Joystick module (2-axis + button)', cat: 'Displays, input & power modules', title: 'JOYSTICK', color: '#202124', h: 54, deco: 'stick',
    row: ['GND', '+5V', 'VRx', 'VRy', 'SW'], rails: { GND: 'gnd', '+5V': 'vcc' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', limits: { vcc: [3.0, 5.5, 6] }, brown: 2 },
    io: { maxIn: 'rel' },
    props: [{ key: 'x', label: 'X position', kind: 'range', min: 0, max: 1, step: 0.01, def: 0.5, fmt: (v) => Math.round(v * 100) + ' %' },
      { key: 'y', label: 'Y position', kind: 'range', min: 0, max: 1, step: 0.01, def: 0.5, fmt: (v) => Math.round(v * 100) + ' %' },
      { key: 'pressed', label: 'Button pressed', kind: 'bool', def: false }], momentary: 'pressed', knob: 'x',
    behave: (ctx, h) => {
      const vcc = h.rail('vcc'), R = 10e3, pots = {};
      for (const ax of ['x', 'y']) {
        const w = h.pin(ax === 'x' ? 'VRx' : 'VRy');
        pots[ax] = [h.add(new E.Resistor(vcc, w, 1)), h.add(new E.Resistor(w, h.gnd, 1))];
      }
      const sw = h.add(new E.Switch(h.pin('SW'), h.gnd, false));
      const set = (p) => {
        for (const ax of ['x', 'y']) { const x = Math.max(0.005, Math.min(0.995, p[ax])); pots[ax][0].R = R * (1 - x); pots[ax][1].R = R * x; }
        sw.closed = !!p.pressed;
      };
      set(ctx.p); ctx.onLive = set; ctx.liveKeys = ['x', 'y', 'pressed'];
    },
    blurb: 'Two 10 kΩ pots between +5V and GND (VRx, VRy at mid-scale when centred) and a push button from SW to GND: use INPUT_PULLUP.',
  },
  modEncoder: {
    name: 'Rotary encoder module (KY-040-type)', cat: 'Displays, input & power modules', title: 'ENCODER', color: '#202124', h: 50, deco: 'knob',
    row: ['GND', '+', 'SW', 'DT', 'CLK'], rails: { GND: 'gnd', '+': 'vcc' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', limits: { vcc: [3.0, 5.5, 6] }, brown: 2 },
    io: { maxIn: 'rel', pulls: { CLK: [10e3, 'vcc'], DT: [10e3, 'vcc'] } },
    props: [{ key: 'pressed', label: 'Button pressed', kind: 'bool', def: false }], momentary: 'pressed',
    behave: (ctx, h) => { const sw = h.add(new E.Switch(h.pin('SW'), h.gnd, !!ctx.p.pressed)); ctx.onLive = (p) => (sw.closed = !!p.pressed); ctx.liveKeys = ['pressed']; },
    blurb: 'CLK and DT have 10 kΩ pull-ups to + and sit HIGH at a detent. SW shorts to GND when pressed (no pull-up fitted: use INPUT_PULLUP).',
  },
  modKeypad: {
    name: 'Matrix keypad 4×4', cat: 'Displays, input & power modules', title: 'KEYPAD 4×4', color: '#202124', h: 60, deco: 'keys',
    row: ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4'],
    props: [{ key: 'key', label: 'Key held', kind: 'select', options: ['none', '1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'], def: 'none' }],
    behave: (ctx, h) => {
      const keys = ['1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'], sw = {};
      keys.forEach((k, i) => (sw[k] = h.add(new E.Switch(h.pin('R' + (1 + Math.floor(i / 4))), h.pin('C' + (1 + (i % 4))), ctx.p.key === k))));
      ctx.onLive = (p) => keys.forEach((k) => (sw[k].closed = p.key === k)); ctx.liveKeys = ['key'];
      h.check(() => (ctx.p.key === 'none' ? [['ok', 'Passive switch matrix: no key held.']]
        : [['ok', `Key ${ctx.p.key} connects R${1 + Math.floor(keys.indexOf(ctx.p.key) / 4)} to C${1 + (keys.indexOf(ctx.p.key) % 4)}.`]]));
    },
    blurb: 'Passive: each key joins one row line to one column line. Scan it with rows as outputs and columns as INPUT_PULLUP.',
  },
  modServo: {
    name: 'Micro servo (SG90-type)', cat: 'Displays, input & power modules', title: 'SERVO', color: '#1d4fae', h: 46, deco: 'servo',
    row: ['GND', 'V+', 'SIG'], rails: { GND: 'gnd', 'V+': 'vcc' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.01]], limits: { vcc: [4.8, 6, 7.2] }, brown: 4 },
    io: { maxIn: 6 },
    blurb: 'Brown GND, red V+, orange signal (50 Hz pulses of 1–2 ms). It pulls 100–650 mA when moving: give it its own 5 V supply with a common ground.',
  },
  modRelay: {
    name: 'Relay module, 1 channel (5 V)', cat: 'Displays, input & power modules', title: 'RELAY', color: '#1d4fae', h: 52, deco: 'relay',
    row: ['VCC', 'GND', 'IN', 'NO', 'COM', 'NC'], xs: [0, 1, 2, 4, 5, 6], rails: { VCC: 'vcc', GND: 'gnd' },
    supply: { nominal: { vcc: 5 }, logic: 'vcc', load: [['vcc', 0.002]], limits: { vcc: [4.5, 5.5, 6] }, brown: 3.5 },
    io: { maxIn: 'rel', skip: ['NO', 'COM', 'NC'] }, // isolated contacts: not judged against the module's GND
    variants: { 'Active LOW (IN low = on)': { activeLow: true }, 'Active HIGH': { activeLow: false } },
    behave: (ctx, h, S) => {
      const vcc = h.rail('vcc'), inp = h.pin('IN'), st = { on: false };
      if (S.activeLow) h.add(new E.Resistor(vcc, inp, 1.2e3)); else h.add(new E.Resistor(inp, h.gnd, 1.2e3));
      const no = h.add(new E.Switch(h.pin('COM'), h.pin('NO'), false)), nc = h.add(new E.Switch(h.pin('COM'), h.pin('NC'), true));
      h.add({ stamp(c) { if (st.on) c.G(vcc, h.gnd, 1 / 70); }, accept(c) {
        const v = c.v(inp) - c.v(h.gnd), on = h.powered(c) && (S.activeLow ? v < 1.5 : v > 2.5);
        st.on = on; no.closed = on; nc.closed = !on;
      } });
      ctx.relay = st;
      h.check(() => [['ok', st.on ? 'Relay energised: COM connected to NO (coil draws about 70 mA).' : 'Relay off: COM connected to NC.']]);
    },
    blurb: 'IN drives an optocoupler and transistor; the coil draws about 70 mA from VCC. COM/NO/NC switch up to 250 V AC / 10 A.',
  },
  modShifter: {
    name: 'Logic level shifter, 4 channel (BSS138-type)', cat: 'Displays, input & power modules', title: 'LEVEL SHIFTER', color: '#a32020',
    rows: [['HV1', 'HV2', 'HV', 'GND', 'HV3', 'HV4'], ['LV1', 'LV2', 'LV', 'GND', 'LV3', 'LV4']], span: 6, rails: { GND: 'gnd', HV: 'hv', LV: 'lv' },
    supply: { nominal: { hv: 5, lv: 3.3 }, logic: 'lv', limits: { hv: [1.8, 10, 10], lv: [1.0, 5, 10] }, brown: 1 },
    io: { maxIn: 1e9 },
    behave: (ctx, h) => {
      const hv = h.rail('hv'), lv = h.rail('lv');
      for (const k of [1, 2, 3, 4]) {
        const a = h.pin('LV' + k), b = h.pin('HV' + k);
        h.add(new E.FET(b, lv, a, BSS138)); h.add(new E.Diode(a, b, DIODES['Si signal (1N4148-type)']));
        h.add(new E.Resistor(a, lv, 10e3)); h.add(new E.Resistor(b, hv, 10e3));
      }
      h.check((c) => {
        const vh = c.v(hv) - c.v(h.gnd), vl = c.v(lv) - c.v(h.gnd), out = [];
        if (vl > 0.5 && vh > 0.5 && vl > vh + 0.1) out.push(['bad', `LV (${V(vl)}) is above HV (${V(vh)}): swap them. LV is the low-voltage side.`]);
        for (const k of [1, 2, 3, 4]) {
          const x = c.v(h.pin('HV' + k)) - c.v(h.gnd); if (x > vh + 0.6 && vh > 0.5) out.push(['bad', `HV${k} at ${V(x)} is above HV (${V(vh)}).`]);
          const y = c.v(h.pin('LV' + k)) - c.v(h.gnd); if (y > vl + 0.6 && vl > 0.5) out.push(['bad', `LV${k} at ${V(y)} is above LV (${V(vl)}): drive the high side from HV${k} instead.`]);
        }
        if (vh < 0.5 || vl < 0.5) out.push(['off', `Connect both supplies: HV ${V(vh)}, LV ${V(vl)} (and GND).`]);
        else if (!out.length) out.push(['ok', `Shifting ${V(vl)} ↔ ${V(vh)} on four bidirectional channels.`]);
        return out;
      });
    },
    blurb: 'Each channel is a MOSFET with 10 kΩ pull-ups on both sides, so it works both ways (I²C included). HV = the 5 V side, LV = the 3.3 V side.',
  },
  modLdo: {
    name: '3.3 V regulator module (AMS1117-type)', cat: 'Displays, input & power modules', title: 'AMS1117 3.3', color: '#1d4fae', h: 40,
    row: ['VIN', 'GND', 'VOUT'], rails: { VIN: 'vin', GND: 'gnd', VOUT: 'v3' },
    supply: { nominal: { vin: 5, v3: 3.3 }, logic: 'v3', regs: [{ from: 'vin', to: 'v3', v: 3.3, drop: 1.1, imax: 0.8, name: 'regulator' }],
      load: [['v3', 0.005]], limits: { vin: [4.5, 12, 15] } },
    blurb: 'Gives 3.3 V from 4.5–12 V (dropout about 1.1 V), up to 800 mA with cooling.',
  },
};

// ---------- layout ----------
function layoutOf(S) {
  const pins = [];
  if (S.rows) {
    const [top, bot] = S.rows, span = S.span;
    top.forEach((l, i) => l !== null && pins.push({ dx: i + (S.offTop || 0), dy: 0, label: l, row: 0 }));
    bot.forEach((l, i) => l !== null && pins.push({ dx: i + (S.offBot || 0), dy: span, label: l, row: 1 }));
    return { pins, span, kind: 'board' };
  }
  if (S.dip) {
    const n = S.dip.length, half = n / 2;
    S.dip.forEach((l, k) => pins.push(k < half ? { dx: k, dy: 3, label: l, row: 1 } : { dx: n - 1 - k, dy: 0, label: l, row: 0 }));
    return { pins, span: 3, kind: 'dip' };
  }
  S.row.forEach((l, i) => pins.push({ dx: S.xs ? S.xs[i] : i, dy: 0, label: l, row: i < S.row.length / 2 ? 0 : 1 }));
  return { pins, span: 0, kind: S.to92 ? 'to92' : 'module' };
}
// Rows the top header may sit in, for the placement hint (holes a–e are grid rows 3–7, f–j 10–14).
function placeHint(L) {
  if (L.kind === 'module' || L.kind === 'to92') return 'Plug its header into one row of holes.';
  const ok = []; for (let g = 3; g <= 7; g++) if (g + L.span >= 10 && g + L.span <= 14) ok.push(ROWS[g - 3]);
  return `Straddle the centre channel with the top header in row ${ok.join(' or ')}.`;
}

function merged(spec, p) {
  const v = spec.variants ? spec.variants[p.model] || {} : {};
  return { ...spec, ...v, supply: spec.supply || v.supply ? { ...spec.supply, ...(v.supply || {}) } : null, io: { ...(spec.io || {}), ...(v.io || {}) }, rails: v.rails || spec.rails };
}

// ---------- build ----------
function buildPart(spec, L, c, n, p) {
  const S = merged(spec, p), sup = S.supply || null, io = S.io || {}, all = [], drives = [], checks = [];
  const add = (el) => (all.push(c.add(el)), el);
  const labels = L.pins.map((q) => q.label), idx = (l) => labels.indexOf(l);
  const rails = {}, railLabel = {};
  labels.forEach((l, i) => {
    const r = S.rails?.[l]; if (!r) return;
    if (rails[r] === undefined) { rails[r] = n[i]; railLabel[r] = l; } else add(new E.Resistor(n[i], rails[r], 0.02));
  });
  const rail = (r) => (rails[r] !== undefined ? rails[r] : (rails[r] = c.newNode()));
  const gnd = rail('gnd');
  const ctx = { p: { ...p }, onLive: null, liveKeys: [] };
  const logic = sup?.logic, vnom = sup ? sup.nominal[logic] : 0, brown = sup ? (sup.brown ?? 0.75 * vnom) : 0;
  const powered = (cc) => !!sup && cc.vp(rail(logic)) - cc.vp(gnd) > brown;
  const isIO = (l) => !S.rails?.[l] && !(io.skip || []).includes(l);

  // PCB ties: repeated I/O labels and listed pairs
  const firstIO = {};
  labels.forEach((l, i) => { if (!isIO(l)) return; if (firstIO[l] === undefined) firstIO[l] = i; else add(new E.Resistor(n[i], n[firstIO[l]], 0.02)); });
  for (const [a, b] of S.ties || []) if (idx(a) >= 0 && idx(b) >= 0) add(new E.Resistor(n[idx(a)], n[idx(b)], 0.02));
  // input leakage (10 MΩ to the part's GND): an unconnected pin sits at the part's ground, not at earth. And the part's
  // GND is referenced to earth through 1 MΩ (stray leakage, like a scope probe): a board on a floating bench supply is
  // otherwise an island held only by GMIN, where round-off in its common mode keeps Newton from converging.
  if (Object.values(S.rails || {}).includes('gnd')) {
    labels.forEach((l, i) => { if (isIO(l) && firstIO[l] === i) add(new E.Resistor(n[i], gnd, 1e7)); });
    if (!(sup?.usb && p.usb)) add(new E.Resistor(gnd, 0, 1e6));
  }

  // power: USB, diodes, regulators, quiescent load
  let usbD = null; const regs = [];
  if (sup) {
    if (sup.usb && p.usb) {
      const u = c.newNode();
      add(new E.NortonSource(u, gnd, 0.05, () => sup.usbV || 5.25)); usbD = add(new E.Diode(u, rail(sup.usb), SCHOTTKY));
      add(new E.Resistor(gnd, 0, 1)); // the USB host's ground is earthed (and an earthed board keeps the solve well conditioned)
    }
    for (const [a, b] of sup.diodes || []) add(new E.Diode(rail(a), rail(b), SCHOTTKY));
    for (const g of sup.regs || []) regs.push({ ...g, el: add(new E.LDO(rail(g.from), rail(g.to), gnd, { iq: 0.003, ...g })) });
    for (const [r, amps] of sup.load || []) add(new E.Resistor(rail(r), gnd, sup.nominal[r] / amps));
  }
  for (const [l, [ohm, r]] of Object.entries(io.pulls || {})) labels.forEach((x, i) => x === l && add(new E.Resistor(n[i], r === 'gnd' ? gnd : rail(r), ohm)));

  // outputs
  const vrp = (cc, r) => cc.vp(rail(r)) - cc.vp(gnd);
  const drive = (l, f, r = logic, R = 100, test = false) => {
    const i = idx(l); if (i < 0) return null;
    const el = add(new E.PinDrive(rail(r), n[i], gnd, R, (cc) => (powered(cc) ? f(cc) : null)));
    drives.push({ label: l, el, test }); return el;
  };
  for (const [l, o] of Object.entries(S.outs || {})) drive(l, (cc) => o.f(ctx.p, vrp(cc, o.rail || logic), cc), o.rail || logic, o.R ?? 100);
  if (S.test && p.testPin && p.testPin !== 'none' && idx(p.testPin) >= 0) {
    if (p.pattern === 'Input with pull-up') drive(p.testPin, () => 1, logic, 35e3, true);
    else { const f = PATTERN_F[p.pattern] || PATTERN_F.HIGH; drive(p.testPin, (cc) => f(cc.tNow), logic, io.R || 25, true); }
  }

  // helpers for behaviours and checks
  const h = { gnd, rail, add, powered, drive, pin: (l) => n[idx(l)], check: (fn) => checks.push(fn) };
  S.behave?.(ctx, h, S);

  const vr = (r) => c.v(rail(r)) - c.v(gnd), vpin = (l) => c.v(n[idx(l)]) - c.v(gnd);
  const check = () => {
    const out = [];
    const add2 = (lvl, text) => out.push([lvl, text]);
    if (sup) {
      const vl = vr(logic), on = vl > brown;
      // supply pins against their limits
      for (const [r, [lo, hi, abs]] of Object.entries(sup.limits || {})) {
        if (railLabel[r] === undefined) continue;
        const v = vr(r), name = railLabel[r];
        if (v > abs + 0.02) add2('bad', `${name} at ${V(v)}: above the ${abs} V absolute maximum. This damages the part.`);
        else if (v > hi + 0.02) add2('warn', `${name} at ${V(v)}: above the recommended ${hi} V.`);
        else if (v > 0.5 && v < lo - 0.02 && (on || r === logic)) add2('warn', r === 'v5' && S.lowV5 ? S.lowV5 : `${name} at ${V(v)}: below the ${lo} V it needs.`);
      }
      if (!on) {
        const src = [sup.usb && !p.usb ? `switch on ${S.usbLabel || 'USB power'} in the inspector` : null,
          ...Object.entries(sup.limits || {}).filter(([r]) => railLabel[r] !== undefined).map(([r, [lo, hi]]) => `${railLabel[r]} ${lo}–${hi} V`)].filter(Boolean);
        add2('off', `Not powered (${railLabel[logic] || 'logic rail'} at ${V(vl)}). Power it: ${src.join(', ')}; and connect GND.`);
      }
      for (const g of regs) {
        const i = g.el.i, src = vr(g.from);
        if (i > g.imax * 0.95) add2('warn', `${g.name} at its limit: ${mA(i)} drawn, ${mA(g.imax)} max. Use a separate supply for the load.`);
        else if (on && src > 0.5 && g.drop > 0 && vr(g.to) < g.v - 0.15 && src < g.v + g.drop) add2('warn', `${railLabel[g.from] || g.from} at ${V(src)} is too low for the ${g.v} V ${g.name} (needs about ${(g.v + g.drop).toFixed(1)} V).`);
      }
      if (usbD && usbD.i > (sup.usbI || 0.5)) add2('warn', sup.usbI ? `Drawing ${mA(usbD.i)}: more than the ${sup.usbI} A supply gives.` : `Drawing ${mA(usbD.i)} from USB: a USB 2 port gives 500 mA.`);
      // I/O levels
      const maxIn = io.maxIn === 'rel' ? Math.max(0.5, vl + 0.5) : io.maxIn ?? vnom + 0.3;
      const seen = new Set();
      labels.forEach((l, i) => {
        if (!isIO(l) || seen.has(l)) return; seen.add(l);
        const v = c.v(n[i]) - c.v(gnd);
        const max = io.analog?.[l] ?? (io.tol === 'all' || (io.tol || []).includes(l) ? 5.5 : maxIn);
        if (v > max + 0.05) add2('bad', `${l} at ${V(v)}: above the ${max.toFixed(1)} V the pin can take.${max < 4 && v > 4 ? ' This is a 3.3 V pin: use a level shifter or a divider.' : ''}`);
        else if (v < -0.4) add2('bad', `${l} at ${V(v)}: below GND.`);
        else if (!on && v > 0.6 && !(io.analog?.[l] > 10)) add2('warn', `${l} at ${V(v)} while the part is unpowered: it back-powers the chip through its protection diodes.`);
      });
      for (const d of drives) {
        const i = d.el.current(c), a = Math.abs(i), dir = i > 0 ? 'sourcing' : 'sinking';
        if (!d.test || !(io.iAbs > 0)) continue;
        if (a > io.iAbs) add2('bad', `${d.label} ${dir} ${mA(a)}: over the ${mA(io.iAbs)} absolute maximum. Add a series resistor.`);
        else if (a > io.iRec) add2('warn', `${d.label} ${dir} ${mA(a)}: above the recommended ${mA(io.iRec)}.`);
      }
      if (on) for (const [l, msg] of Object.entries(S.needsHigh || {})) if (idx(l) >= 0 && vpin(l) < 0.3 * vl) add2('warn', msg);
      if (on) for (const e of S.extraCheck?.({ vr, vpin }) || []) add2(...e);
    }
    for (const fn of checks) for (const e of fn(c)) add2(...e);
    if (sup && !out.some((e) => e[0] !== 'ok')) {
      const rs = Object.keys(sup.nominal).filter((r) => r !== 'gnd' && railLabel[r] !== undefined && Math.abs(vr(r)) > 0.05).map((r) => `${railLabel[r] || r} ${V(vr(r))}`);
      out.unshift(['ok', `Powered: ${rs.join(', ')}. All pins within limits.`]);
    }
    const order = { bad: 0, warn: 1, off: 2, ok: 3 };
    out.sort((a, b) => order[a[0]] - order[b[0]]);
    const lvl = out.length ? out[0][0] : 'ok';
    return { on: sup ? vr(logic) > brown : true, lvl, n: out.filter((e) => e[0] === 'bad' || e[0] === 'warn').length, checks: out.slice(0, 12), relay: ctx.relay?.on };
  };
  all.check = check;
  all.live = (np) => {
    // props that only change behaviour apply in place; anything else (model, power, test pin) rebuilds
    const changed = Object.keys(np).filter((k) => np[k] !== ctx.p[k]);
    if (changed.some((k) => !(ctx.liveKeys.includes(k) || (spec.props || []).some((q) => q.key === k && q.kind === 'range')))) return false;
    Object.assign(ctx.p, np); ctx.onLive?.(ctx.p);
    return true;
  };
  return all;
}

// ---------- drawing ----------
const SHORT = { ADC_VREF: 'VREF', '3V3_EN': '3V3E', SYS_5V: 'S5V', VDD_5V: 'VDD5', VDD_ADC: 'VADC', GNDA_ADC: 'AGND', SYS_RESET: 'RST', PWR_BUT: 'PWR', IOREF: 'IORF', RESET: 'RST' };
const short = (l) => SHORT[l] || l.replace(/^(GPIO|GP|IO)(\d+)$/, '$2').replace(/^P9_/, '');
function status(sim, x, y) {
  let s = `<circle cx="${x}" cy="${y}" r="3.2" class="${sim?.on ? 'pwr-on' : 'pwr-off'}"/>`;
  if (sim && (sim.lvl === 'bad' || sim.lvl === 'warn')) {
    s += `<g transform="translate(${x - 14},${y})"><circle r="6.5" class="${sim.lvl === 'bad' ? 'badge-bad' : 'badge-warn'}"/><text y="3.2" class="badge-t">!</text></g>`;
  }
  return s;
}
function deco(kind, cx, cy, w) {
  switch (kind) {
    case 'sonar': return [-1, 1].map((k) => `<circle cx="${cx + k * 22}" cy="${cy}" r="14" class="dec-metal"/><circle cx="${cx + k * 22}" cy="${cy}" r="9" class="dec-mesh"/>`).join('');
    case 'dome': return `<path d="M ${cx - 18} ${cy + 10} A 18 18 0 0 1 ${cx + 18} ${cy + 10} Z" class="dec-dome"/>`;
    case 'can': return `<circle cx="${cx}" cy="${cy}" r="15" class="dec-metal"/><circle cx="${cx}" cy="${cy}" r="10" class="dec-mesh"/>`;
    case 'mic': return `<circle cx="${cx - 12}" cy="${cy}" r="8" class="dec-metal"/><rect x="${cx + 4}" y="${cy - 6}" width="12" height="12" rx="2" class="dec-trim"/>`;
    case 'pad': return `<circle cx="${cx}" cy="${cy}" r="10" class="dec-pad"/>`;
    case 'probe': return `<rect x="${cx - 8}" y="${cy - 10}" width="16" height="20" rx="3" class="dec-chip"/>`;
    case 'patch': return `<rect x="${cx - 11}" y="${cy - 11}" width="22" height="22" rx="2" class="dec-patch"/>`;
    case 'coil': return `<rect x="${cx - 26}" y="${cy - 12}" width="52" height="24" rx="5" class="dec-coil"/>`;
    case 'antenna': return `<path d="M ${cx - 20} ${cy} h 8 v -8 h 8 v 8 h 8 v -8 h 8 v 8 h 8" class="dec-trace"/>`;
    case 'sd': return `<rect x="${cx - 14}" y="${cy - 10}" width="28" height="20" rx="2" class="dec-metal"/>`;
    case 'usb': return `<rect x="${cx - 12}" y="${cy - 8}" width="24" height="16" rx="2" class="dec-metal"/>`;
    case 'cell': return `<circle cx="${cx}" cy="${cy}" r="12" class="dec-metal"/>`;
    case 'oled': return `<rect x="${cx - w / 2 + 8}" y="${cy - 16}" width="${w - 16}" height="30" rx="2" class="dec-screen"/>`;
    case 'lcd': return `<rect x="${cx - w / 2 + 6}" y="${cy - 15}" width="${w - 12}" height="26" rx="2" class="dec-lcd"/>`;
    case 'matrix': return Array.from({ length: 16 }, (_, i) => `<circle cx="${cx - 18 + (i % 4) * 12}" cy="${cy - 14 + Math.floor(i / 4) * 9}" r="3.4" class="dec-led"/>`).join('');
    case 'pixel': return `<rect x="${cx - 8}" y="${cy - 8}" width="16" height="16" rx="2" class="dec-pixel"/>`;
    case 'stick': return `<circle cx="${cx}" cy="${cy}" r="15" class="dec-metal"/><circle cx="${cx}" cy="${cy}" r="9" class="dec-cap"/>`;
    case 'knob': return `<circle cx="${cx}" cy="${cy}" r="13" class="dec-metal"/><circle cx="${cx}" cy="${cy}" r="6" class="dec-cap"/>`;
    case 'keys': return Array.from({ length: 16 }, (_, i) => `<rect x="${cx - 26 + (i % 4) * 14}" y="${cy - 18 + Math.floor(i / 4) * 9}" width="10" height="7" rx="1.5" class="dec-key"/>`).join('');
    case 'servo': return `<rect x="${cx - 22}" y="${cy - 10}" width="44" height="20" rx="3" class="dec-servo"/><circle cx="${cx + 12}" cy="${cy}" r="5" class="dec-cap"/>`;
    case 'relay': return `<rect x="${cx - 20}" y="${cy - 13}" width="40" height="26" rx="2" class="dec-relay"/>`;
    default: return '';
  }
}
function drawPart(spec, L, part, p) {
  const S = merged(spec, p), sim = part.sim, xs = L.pins.map((q) => q.dx);
  const x0 = Math.min(...xs) * P - 11, x1 = Math.max(...xs) * P + 11, w = x1 - x0, cx = (x0 + x1) / 2;
  const lbl = (x, y, l) => `<text x="${x}" y="${y}" class="${S.dark ? 'pcb-lbl dark' : 'pcb-lbl'}">${esc(short(l))}</text>`;
  if (L.kind === 'to92') {
    return [0, 1, 2].map((i) => `<line x1="${i * P}" y1="0" x2="${P}" y2="-10" class="leg"/>`).join('') +
      `<path d="M 2 -10 H ${2 * P - 2} V -24 A 18 14 0 0 0 2 -24 Z" class="pkg"/>` + `<text x="${P}" y="-16" class="pkglabel">${esc(S.to92)}</text>` +
      L.pins.map((q) => `<text x="${q.dx * P}" y="12" class="pin sm">${esc(short(q.label))}</text>`).join('') + status(sim, 2 * P + 6, -22);
  }
  if (L.kind === 'module') {
    const h = S.h || 44, top = -8 - h;
    let s = L.pins.map((q) => `<line x1="${q.dx * P}" y1="0" x2="${q.dx * P}" y2="-8" class="leg"/>`).join('');
    s += `<rect x="${x0}" y="${top}" width="${w}" height="${h}" rx="4" fill="${S.color}" class="pcb"/>`;
    s += L.pins.map((q) => `<rect x="${q.dx * P - 3.5}" y="-13" width="7" height="5" rx="1" class="hdr"/>` + lbl(q.dx * P, -16, q.label)).join('');
    s += `<text x="${cx}" y="${top + 11}" class="${S.dark ? 'pcb-title dark' : 'pcb-title'}">${esc(S.title)}</text>`;
    if (S.deco) s += deco(S.deco, cx, top + 11 + (h - 34) / 2 + 4, w);
    if (ctxRelay(sim)) s += `<circle cx="${x0 + 8}" cy="${top + 8}" r="2.6" class="ind-on"/>`;
    return s + status(sim, x1 - 8, top + 8);
  }
  const sp = L.span * P;
  if (L.kind === 'dip') {
    const half = L.pins.length / 2;
    let s = '';
    for (let k = 0; k < half; k++) s += `<line x1="${k * P}" y1="${sp}" x2="${k * P}" y2="${sp - 6}" class="leg"/><line x1="${k * P}" y1="0" x2="${k * P}" y2="6" class="leg"/>`;
    s += `<rect x="-9" y="6" width="${(half - 1) * P + 18}" height="${sp - 12}" rx="3" class="ic"/>`;
    s += `<path d="M -9 ${sp / 2 - 5} a 5 5 0 0 1 0 10" class="notch"/><circle cx="0" cy="${sp - 14}" r="2" class="dot1"/>`;
    s += L.pins.map((q) => `<text x="${q.dx * P}" y="${q.dy ? sp - 9 : 14}" class="pcb-lbl ic">${esc(short(q.label).replace(/^P(?=[A-D]\d)/, ''))}</text>`).join('');
    s += `<text x="${((half - 1) * P) / 2}" y="${sp / 2 + 3.5}" class="pcb-title ic">${esc(S.title)}</text>`;
    return s + status(sim, (half - 1) * P + 2, sp / 2);
  }
  // two-row board: the PCB covers both headers, gold pins in black headers, labels inside the edges
  let s = `<rect x="${x0}" y="-11" width="${w}" height="${sp + 22}" rx="5" fill="${S.color}" class="pcb"/>`;
  const mid = sp / 2;
  if (S.supply?.usb && L.span >= 6) s += `<rect x="${x0 - 9}" y="${mid - 9}" width="17" height="18" rx="2.5" class="usbc"/>`;
  else if (S.supply?.usb) s += `<rect x="${x0 - 9}" y="${mid - 7}" width="14" height="14" rx="2" class="usbc"/>`;
  L.pins.forEach((q) => {
    const x = q.dx * P, y = q.dy * P;
    s += `<rect x="${x - 5}" y="${y - 5}" width="10" height="10" rx="1" class="hdr"/><rect x="${x - 2}" y="${y - 2}" width="4" height="4" class="hdrpin"/>`;
    s += lbl(x, q.row ? y - 8 : y + 14, q.label);
  });
  if (L.span >= 6 && S.chip) s += `<rect x="${cx - 18}" y="${mid - 13}" width="36" height="26" rx="2" class="chip"/><text x="${cx}" y="${mid + 3}" class="pcb-lbl">${esc(S.chip)}</text>`;
  const ty = L.span >= 6 ? mid - 18 : mid + 3.5;
  s += `<text x="${L.span >= 6 ? cx : x0 + 12}" y="${ty}" class="pcb-title"${L.span >= 6 ? '' : ' text-anchor="start"'}>${esc(S.title)}</text>`;
  return s + status(sim, x1 - 9, mid);
}
const ctxRelay = (sim) => !!sim?.relay;

// ---------- schematic block ----------
function schOf(L, S) {
  const left = [], right = [], top = [], bottom = [];
  L.pins.forEach((q, i) => {
    const r = S.rails?.[q.label];
    if (r === 'gnd') bottom.push(i); else if (r) top.push(i); else (q.row ? right : left).push(i);
  });
  return { left, right, top, bottom, title: S.title || S.to92 };
}

// ---------- catalogue entries ----------
export function mcuParts() {
  const out = {};
  for (const [type, spec] of Object.entries(SPECS)) {
    const L = layoutOf(spec);
    const labels = L.pins.map((q) => q.label);
    const io = spec.io || {}, props = [];
    if (spec.variants) props.push({ key: 'model', label: 'Model', kind: 'select', options: Object.keys(spec.variants), def: Object.keys(spec.variants)[0] });
    if (spec.supply?.usb) props.push({ key: 'usb', label: spec.usbLabel || 'USB power', kind: 'bool', def: true });
    if (spec.test) {
      const skip = new Set([...(io.inputOnly || []), ...(io.noTest || []), ...(io.skip || [])]);
      const opts = [...new Set(labels.filter((l) => !spec.rails?.[l] && !skip.has(l) && !/^(X|OSC)/.test(l)))];
      props.push({ key: 'testPin', label: 'Test pin', kind: 'select', options: ['none', ...opts], def: 'none' },
        { key: 'pattern', label: 'Test pin output', kind: 'select', options: PATTERNS, def: 'Blink 1 Hz' });
    }
    props.push(...(spec.props || []));
    const info = [spec.blurb, placeHint(L), spec.test ? 'No program runs: set a Test pin to drive one pin and check your wiring.' : '',
      'Select it to see its connection check.'].filter(Boolean).join(' ');
    out[type] = {
      name: spec.name, cat: spec.cat, pins: L.pins.map((q) => ({ dx: q.dx, dy: q.dy, label: q.label })), props, info,
      build: (c, n, p) => buildPart(spec, L, c, n, p),
      draw: (part, p) => drawPart(spec, L, part, p),
      monitor: (els) => els.check?.(),
      sch: schOf(L, spec), knob: spec.knob, momentary: spec.momentary, dbl: spec.dbl, checks: true,
    };
  }
  return out;
}
export const MCU_CATEGORIES = ['Microcontroller boards', 'Microcontroller chips', 'Single-board computers', 'Sensor modules', 'Comms & storage modules', 'Displays, input & power modules'];

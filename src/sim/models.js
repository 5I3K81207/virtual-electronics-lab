// Device model parameters. Generic, lab-typical values (no vendor data).

export const DIODES = {
  'Si rectifier (1N400x-type)': { Is: 7e-9, n: 1.9 },      // ~0.7 V at 10 mA
  'Si signal (1N4148-type)':    { Is: 2.5e-9, n: 1.75 },
  'Germanium':                  { Is: 2e-6, n: 1.3 },        // ~0.25-0.3 V
  'Schottky':                   { Is: 5e-7, n: 1.05 },       // ~0.3 V
};

export const LEDS = {
  red:    { Is: 1e-18, n: 1.9, color: '#ff2a2a' },
  green:  { Is: 1e-21, n: 1.9, color: '#2aff4a' },
  yellow: { Is: 1e-19, n: 1.9, color: '#ffd42a' },
  blue:   { Is: 1e-27, n: 2.0, color: '#3a7bff' },
  white:  { Is: 1e-27, n: 2.0, color: '#f4f6ff' },
};

export function zenerModel(Vz) {
  // Bv = voltage where reverse current reaches 5 mA (≈ nominal Vz at test current)
  return { Is: 5e-9, n: 1.8, Bv: Vz, Ibv: 5e-3, nz: 1.2 };
}
export const ZENER_VOLTAGES = [2.7, 3.3, 4.7, 5.1, 5.6, 6.2, 6.8, 8.2, 9.1, 10, 12, 15];

// Cje / Cjc: junction capacitances; Tf: forward transit time (diffusion capacitance gm·Tf, sets fT ≈ 1/(2π Tf)).
// Together they give amplifiers their high-frequency roll-off (Miller effect).
export const BJTS = {
  'NPN general purpose (BC547-type)': { Is: 1e-14, Bf: 200, Br: 3, Cje: 10e-12, Cjc: 4e-12, Tf: 0.5e-9 },
  'NPN switching (2N2222-type)':      { Is: 1e-14, Bf: 150, Br: 6, Cje: 20e-12, Cjc: 8e-12, Tf: 0.4e-9 },
  'NPN power (TO-220)':               { Is: 1e-12, Bf: 50, Br: 2, Cje: 300e-12, Cjc: 100e-12, Tf: 30e-9 },
  'PNP general purpose (BC557-type)': { Is: 1e-14, Bf: 200, Br: 3, Cje: 10e-12, Cjc: 5e-12, Tf: 0.6e-9, pnp: true },
  'PNP switching (2N2907-type)':      { Is: 1e-14, Bf: 150, Br: 6, Cje: 20e-12, Cjc: 8e-12, Tf: 0.5e-9, pnp: true },
  'PNP power (TO-220)':               { Is: 1e-12, Bf: 50, Br: 2, Cje: 300e-12, Cjc: 100e-12, Tf: 30e-9, pnp: true },
};

// Square-law FETs. Vt and K in the polarity frame (P devices: voltages negated). Id(sat) = K·(Vgs − Vt)².
export const MOSFETS = {
  'N small-signal (2N7000-type)': { Vt: 2.1, K: 0.05, lambda: 0.01 },
  'N power (TO-220)':             { Vt: 3.0, K: 3, lambda: 0.005 },
  'P small-signal (BS250-type)':  { Vt: 2.0, K: 0.05, lambda: 0.01, pch: true },
  'P power (TO-220)':             { Vt: 3.0, K: 2, lambda: 0.005, pch: true },
};
// JFETs: Vt = pinch-off voltage Vp (polarity frame, negative), K = Idss / Vp².
const jfet = (Idss, Vp, pch) => ({ Vt: Vp, K: Idss / (Vp * Vp), lambda: 0.01, pch, jfet: true, Idss });
export const JFETS = {
  'N-channel (2N5457-type)': jfet(3e-3, -1.8, false),
  'N-channel (BFW10-type)':  jfet(8e-3, -4, false),
  'P-channel (2N5460-type)': jfet(3e-3, -2.5, true),
};

export const THYRISTORS = {
  SCR:   { Von: 0.9, Ron: 0.05, Ih: 5e-3, Igt: 200e-6, Vbo: 400, bidir: false },
  TRIAC: { Von: 1.1, Ron: 0.05, Ih: 10e-3, Igt: 5e-3, Vbo: 400, bidir: true },
};
export const DIAC = { Vbo: 32, Vhold: 27, Ron: 10, Ih: 1e-3 };
// UJT (2N2646-type): interbase 7 kΩ, intrinsic stand-off ratio 0.6, peak 5 µA, valley 4 mA.
export const UJT = { RBB: 7000, eta: 0.6, Ip: 5e-6, Iv: 4e-3, Ron: 20 };

export const REGULATORS = {
  pos: { drop: 2.0, Iq: 5e-3, p: 1 },
  neg: { drop: 1.5, Iq: 3e-3, p: -1 },
  adj: { drop: 1.5, Iq: 50e-6, p: 1, Vnom: 1.25 },
};

export const OPAMPS = {
  '741-type': { A0: 2e5, GBW: 1e6, SR: 0.5e6, headroom: 1.5, Ro: 75, Rin: 2e6 },
  'Fast JFET-input (TL071-type)': { A0: 2e5, GBW: 3e6, SR: 13e6, headroom: 1.5, Ro: 75, Rin: 1e12 },
  'General purpose (358-type)': { A0: 1e5, GBW: 1e6, SR: 0.3e6, headroom: 1.5, Ro: 75, Rin: 2e6 },
};

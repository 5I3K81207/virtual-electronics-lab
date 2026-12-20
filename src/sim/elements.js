// Circuit element models. Each element: { stamp(c), accept?(c), reject?(c), nonlinear?, branches? }
// Convention for c.row(node, Ieq, coeffs): current leaving `node` INTO the device = Ieq + Σ g·V.

export const VT = 0.025852; // thermal voltage at 300 K

function safeExp(x) {
  if (x > 80) { const e = Math.exp(80); return [e * (1 + x - 80), e]; }
  const e = Math.exp(x); return [e, e];
}

// SPICE junction-voltage limiting: keeps Newton from overshooting the exponential.
export function pnjlim(vnew, vold, vt, vcrit) {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
    if (vold > 0) {
      const arg = 1 + (vnew - vold) / vt;
      vnew = arg > 0 ? vold + vt * Math.log(arg) : vcrit;
    } else {
      vnew = vt * Math.log(vnew / vt);
    }
    return [vnew, true];
  }
  return [vnew, false];
}

// ---------------- linear ----------------
export class Resistor {
  constructor(a, b, R) { this.a = a; this.b = b; this.R = R; this.sumI = 0; this.n = 0; }
  stamp(c) { c.G(this.a, this.b, 1 / Math.max(this.R, 1e-6)); }
  current(c) { return (c.v(this.a) - c.v(this.b)) / Math.max(this.R, 1e-6); }
  accept(c) { this.sumI += this.current(c); this.n++; }
}

export class Capacitor {
  constructor(a, b, C, v0 = 0) { this.a = a; this.b = b; this.C = C; this.vprev = v0; }
  stamp(c) {
    const g = this.C / c.dt;
    c.G(this.a, this.b, g);
    c.I(this.a, this.b, -g * this.vprev);
  }
  accept(c) { this.vprev = c.v(this.a) - c.v(this.b); }
}

export class Inductor {
  constructor(a, b, L) { this.a = a; this.b = b; this.L = L; this.iprev = 0; }
  stamp(c) {
    const g = c.dt / this.L;
    c.G(this.a, this.b, g);
    c.I(this.a, this.b, this.iprev);
  }
  accept(c) { this.iprev += (c.dt / this.L) * (c.v(this.a) - c.v(this.b)); }
}

export class Switch {
  constructor(a, b, closed) { this.a = a; this.b = b; this.closed = closed; }
  stamp(c) { c.G(this.a, this.b, this.closed ? 100 : 1e-10); }
}

// Norton source: EMF e(t) behind resistance Ro, between plus and minus nodes.
export class NortonSource {
  constructor(p, m, Ro, emf) { this.p = p; this.m = m; this.Ro = Ro; this.emf = emf; this.enabled = () => true; }
  stamp(c) {
    if (!this.enabled()) { c.G(this.p, this.m, 1e-10); return; }
    const g = 1 / this.Ro;
    c.G(this.p, this.m, g);
    c.I(this.m, this.p, this.emf(c.tNow) * g);
  }
}

// Bench-supply channel: constant voltage until the current limit, then constant current.
export class SupplyChannel {
  constructor(p, m, settings, isOn) {
    this.p = p; this.m = m; this.s = settings; this.isOn = isOn;
    this.Rs = 0.002; this.mode = 'CV'; this.sumI = 0; this.sumV = 0; this.n = 0;
    this.nonlinear = true;
  }
  stamp(c) {
    if (!this.isOn()) { c.G(this.p, this.m, 1e-10); return; }
    const vset = this.s.v, ilim = Math.max(this.s.i, 1e-4);
    const vpn = c.v(this.p) - c.v(this.m);
    const icv = (vset - vpn) / this.Rs;
    if (this.mode === 'CV' && icv > ilim * 1.0001) { this.mode = 'CC'; c.limited = true; }
    else if (this.mode === 'CC' && vpn > vset) { this.mode = 'CV'; c.limited = true; }
    if (this.mode === 'CV') {
      c.G(this.p, this.m, 1 / this.Rs);
      c.I(this.m, this.p, vset / this.Rs);
    } else {
      c.G(this.p, this.m, 1e-9);
      c.I(this.m, this.p, ilim);
    }
  }
  accept(c) {
    const vpn = c.v(this.p) - c.v(this.m);
    const i = !this.isOn() ? 0 : this.mode === 'CV' ? (this.s.v - vpn) / this.Rs : this.s.i;
    this.sumI += i; this.sumV += vpn; this.n++;
  }
}

// Ideal centre-tapped transformer: (s1-ct) = (ct-s2) = (n/2)(p1-p2)
export class Transformer {
  constructor(p1, p2, s1, ct, s2, ratio) {
    Object.assign(this, { p1, p2, s1, ct, s2, ratio }); this.branches = 2;
  }
  stamp(c) {
    const m = this.ratio / 2, i = (n) => n - 1;
    const sec = [[this.s1, this.ct], [this.ct, this.s2]];
    sec.forEach(([hi, lo], k) => {
      const br = c.bi(this, k);
      c.M(i(hi), br, 1); c.M(i(lo), br, -1);
      c.M(i(this.p1), br, -m); c.M(i(this.p2), br, m);
      c.M(br, i(hi), 1); c.M(br, i(lo), -1);
      c.M(br, i(this.p1), -m); c.M(br, i(this.p2), m);
    });
  }
}

// ---------------- nonlinear ----------------
// Diode (Shockley) with optional Zener breakdown. Covers Si, Ge, Schottky, LED, Zener.
export class Diode {
  constructor(a, k, model) {
    this.a = a; this.k = k; this.m = model; this.nonlinear = true;
    this.vt = model.n * VT;
    this.vcrit = this.vt * Math.log(this.vt / (Math.SQRT2 * model.Is));
    if (model.Bv) {
      this.vtz = (model.nz || 1.2) * VT;
      this.vcritz = this.vtz * Math.log(this.vtz / (Math.SQRT2 * model.Ibv));
    }
    this.vdLast = 0; this.vdAcc = 0; this.i = 0; this.sumI = 0; this.n = 0;
  }
  stamp(c) {
    const m = this.m;
    let vd = c.v(this.a) - c.v(this.k), lim = false;
    if (m.Bv && vd < 0) {
      [vd, lim] = (() => {
        const [u, l] = pnjlim(-vd - m.Bv, -this.vdLast - m.Bv, this.vtz, this.vcritz);
        return [-u - m.Bv, l];
      })();
    } else {
      [vd, lim] = pnjlim(vd, this.vdLast, this.vt, this.vcrit);
    }
    if (lim) c.limited = true;
    this.vdLast = vd;
    const [e, de] = safeExp(vd / this.vt);
    let id = m.Is * (e - 1) + 1e-12 * vd;
    let gd = (m.Is / this.vt) * de + 1e-12;
    if (m.Bv) {
      const [ez, dez] = safeExp(-(vd + m.Bv) / this.vtz);
      id -= m.Ibv * ez;
      gd += (m.Ibv / this.vtz) * dez;
    }
    this.id = id;
    c.G(this.a, this.k, gd);
    c.I(this.a, this.k, id - gd * vd);
  }
  accept() { this.vdAcc = this.vdLast; this.i = this.id; this.sumI += this.id; this.n++; }
  reject() { this.vdLast = this.vdAcc; }
}

// Bipolar transistor, Ebers–Moll transport model. polarity +1 NPN, −1 PNP.
export class BJT {
  constructor(cN, bN, eN, model) {
    Object.assign(this, { cN, bN, eN, m: model }); this.p = model.pnp ? -1 : 1;
    this.nonlinear = true;
    this.vcrit = VT * Math.log(VT / (Math.SQRT2 * model.Is));
    this.vbeLast = 0; this.vbcLast = 0; this.acc = [0, 0];
    this.Tf = model.Tf || 0; this.qf = 0; this.qfNew = 0; // forward transit time: base charge Tf·If (diffusion capacitance)
  }
  stamp(c) {
    const p = this.p, m = this.m;
    const vb = c.v(this.bN), vc = c.v(this.cN), ve = c.v(this.eN);
    let [vbe, l1] = pnjlim(p * (vb - ve), this.vbeLast, VT, this.vcrit);
    let [vbc, l2] = pnjlim(p * (vb - vc), this.vbcLast, VT, this.vcrit);
    if (l1 || l2) c.limited = true;
    this.vbeLast = vbe; this.vbcLast = vbc;
    const [ef, def] = safeExp(vbe / VT), [er, der] = safeExp(vbc / VT);
    const If = m.Is * (ef - 1), Ir = m.Is * (er - 1);
    const gf = (m.Is / VT) * def + 1e-12, gr = (m.Is / VT) * der + 1e-12;
    const Ic = If - Ir * (1 + 1 / m.Br);
    let Ib = If / m.Bf + Ir / m.Br;
    const c_be = gf, c_bc = -gr * (1 + 1 / m.Br);
    let b_be = gf / m.Bf;
    const b_bc = gr / m.Br;
    if (this.Tf) { // charging current of the stored base charge, backward Euler: i = Tf (If − If,prev) / dt
      const k = this.Tf / c.dt; this.qfNew = If; Ib += k * (If - this.qf); b_be += k * gf;
    }
    this.ic = p * Ic; this.ib = p * Ib;
    const put = (node, f, fbe, fbc) => {
      const Ieq = p * (f - fbe * vbe - fbc * vbc);
      c.row(node, Ieq, [this.bN, fbe + fbc, this.eN, -fbe, this.cN, -fbc]);
    };
    put(this.cN, Ic, c_be, c_bc);
    put(this.bN, Ib, b_be, b_bc);
    put(this.eN, -(Ic + Ib), -(c_be + b_be), -(c_bc + b_bc));
  }
  accept() { this.acc = [this.vbeLast, this.vbcLast]; this.qf = this.qfNew; }
  reject() { [this.vbeLast, this.vbcLast] = this.acc; }
}

// Op-amp: single-pole gain (A0, GBW), slew-rate limit, outputs saturate short of the supply pins.
export class OpAmp {
  constructor(inp, inn, out, vpos, vneg, model) {
    Object.assign(this, { inp, inn, out, vpos, vneg, m: model });
    this.nonlinear = true; this.s = 0; this.sNew = 0;
  }
  stamp(c) {
    const m = this.m, dt = c.dt;
    const wp = (2 * Math.PI * m.GBW) / m.A0;
    const alpha = 1 / (1 + dt * wp), beta = (dt * wp * m.A0) / (1 + dt * wp);
    const vd = c.v(this.inp) - c.v(this.inn);
    const Vp = c.v(this.vpos), Vn = c.v(this.vneg);
    const L = m.SR * dt;
    const D = (alpha - 1) * this.s + beta * vd;
    const tD = Math.tanh(D / L);
    const vint = this.s + L * tD;
    const dvint_dvd = beta * (1 - tD * tD);
    const mid = (Vp + Vn) / 2;
    let half = (Vp - Vn) / 2 - m.headroom, dhalf = 0.5;
    if (half < 0.05) { half = 0.05; dhalf = 0; }
    const u = vint / half, th = Math.tanh(u), sech2 = 1 - th * th;
    const g = mid + half * th;
    const dg_dvd = sech2 * dvint_dvd;
    const k = th - u * sech2;
    const dg_dVp = 0.5 + dhalf * k, dg_dVn = 0.5 - dhalf * k;
    this.sNew = vint; this.half = half;
    const go = 1 / m.Ro;
    const Vo = c.v(this.out);
    const I0 = (Vo - g) * go;
    const cf = [this.out, go, this.inp, -dg_dvd * go, this.inn, dg_dvd * go, this.vpos, -dg_dVp * go, this.vneg, -dg_dVn * go];
    let lin = 0;
    for (let i = 0; i < cf.length; i += 2) lin += cf[i + 1] * c.v(cf[i]);
    c.row(this.out, I0 - lin, cf);
    c.G(this.inp, this.inn, 1 / m.Rin);
  }
  accept() {
    const lim = 4 * (this.half || 1); // anti-windup: allow full saturation, limit recovery delay
    this.s = Math.max(-lim, Math.min(lim, this.sNew));
  }
}


// ---------------- magnetics ----------------
// Ideal two-winding transformer: (s1-s2) = ratio·(p1-p2). ratio may be a function (variac wiper).
export class IdealTransformer {
  constructor(p1, p2, s1, s2, ratio) { Object.assign(this, { p1, p2, s1, s2, ratio }); this.branches = 1; }
  stamp(c) {
    const m = typeof this.ratio === 'function' ? this.ratio() : this.ratio, i = (n) => n - 1, br = c.bi(this);
    c.M(i(this.s1), br, 1); c.M(i(this.s2), br, -1); c.M(i(this.p1), br, -m); c.M(i(this.p2), br, m);
    c.M(br, i(this.s1), 1); c.M(br, i(this.s2), -1); c.M(br, i(this.p1), -m); c.M(br, i(this.p2), m);
  }
}

// Coupled inductors (real transformer): v1 = L1 di1/dt + M di2/dt, v2 = M di1/dt + L2 di2/dt.
// Branch currents enter the dotted terminals p1 and s1. Blocks DC, has magnetising current and leakage.
export class CoupledInductors {
  constructor(p1, p2, s1, s2, L1, L2, k) {
    Object.assign(this, { p1, p2, s1, s2, L1, L2 }); this.Mu = k * Math.sqrt(L1 * L2);
    this.branches = 2; this.i1 = 0; this.i2 = 0;
  }
  stamp(c) {
    const i = (n) => n - 1, b1 = c.bi(this, 0), b2 = c.bi(this, 1), dt = c.dt;
    const a = this.L1 / dt, m = this.Mu / dt, d = this.L2 / dt;
    c.M(i(this.p1), b1, 1); c.M(i(this.p2), b1, -1); c.M(i(this.s1), b2, 1); c.M(i(this.s2), b2, -1);
    c.M(b1, i(this.p1), 1); c.M(b1, i(this.p2), -1); c.M(b1, b1, -a); c.M(b1, b2, -m); c.b[b1] += -a * this.i1 - m * this.i2;
    c.M(b2, i(this.s1), 1); c.M(b2, i(this.s2), -1); c.M(b2, b1, -m); c.M(b2, b2, -d); c.b[b2] += -m * this.i1 - d * this.i2;
  }
  accept(c) { this.i1 = c.ib(this, 0); this.i2 = c.ib(this, 1); }
}

// ---------------- electromechanical ----------------
// Permanent-magnet DC motor: Va = Ra·i + La·di/dt + k·ω,  J·dω/dt = k·i − B·ω − T_load.
// The speed update is folded into the step (semi-implicit), so the motor is stable at any time step.
export class DCMotor {
  constructor(a, b, m, load) { Object.assign(this, { a, b, m }); this.load = load; this.branches = 1; this.i = 0; this.w = 0; }
  torque() { return this.load() * Math.tanh(this.w / 2); } // load opposes rotation, smooth through zero
  stamp(c) {
    const m = this.m, dt = c.dt, br = c.bi(this), I = (n) => n - 1;
    const wPred = this.w + (dt / m.J) * (-m.B * this.w - this.torque());
    const Req = m.Ra + m.La / dt + (m.k * m.k * dt) / m.J;
    c.M(I(this.a), br, 1); c.M(I(this.b), br, -1);
    c.M(br, I(this.a), 1); c.M(br, I(this.b), -1); c.M(br, br, -Req);
    c.b[br] += -(m.La / dt) * this.i + m.k * wPred;
  }
  accept(c) {
    const m = this.m, i = c.ib(this);
    this.w += (c.dt / m.J) * (m.k * i - m.B * this.w - this.torque());
    this.i = i;
  }
}

// Relay contact controller: reads the coil inductor current, moves the contacts on the next step.
export class RelayCtl {
  constructor(coil, no, nc, iPull, iDrop) { Object.assign(this, { coil, no, nc, iPull, iDrop }); this.on = false; }
  stamp() {}
  accept() {
    const i = Math.abs(this.coil.iprev);
    if (!this.on && i > this.iPull) this.on = true; else if (this.on && i < this.iDrop) this.on = false;
    if (this.no) this.no.closed = this.on;
    if (this.nc) this.nc.closed = !this.on;
  }
}

// ---------------- loads & protection ----------------
// Incandescent lamp: tungsten is ~10× more resistive hot than cold. Filament temperature x (0 cold, 1 at
// rated power) follows the dissipated power with a thermal time constant, giving inrush and slow glow.
export class Lamp {
  constructor(a, b, V, W) {
    Object.assign(this, { a, b }); this.Pr = W; this.Rhot = (V * V) / W; this.Rc = this.Rhot / 10;
    this.x = 0; this.R = this.Rc; this.tau = 0.06;
  }
  stamp(c) { c.G(this.a, this.b, 1 / this.R); }
  current(c) { return (c.v(this.a) - c.v(this.b)) / this.R; }
  accept(c) {
    const v = c.v(this.a) - c.v(this.b), P = (v * v) / this.R;
    this.x = Math.max(0, this.x + Math.min(1, c.dt / this.tau) * (P / this.Pr - this.x));
    this.R = this.Rc * (1 + 9 * this.x);
  }
}

// Fuse / miniature circuit breaker. Thermal element y tracks (I/In)² with time constant tau; it opens when
// y > 2 (so it never opens at rated current, opens in seconds at 2×, in milliseconds at 10×).
// mag > 0 adds an instantaneous (magnetic) trip at mag × rating, as in an MCB.
export class Fuse {
  constructor(a, b, { rating, R = 0.05, blown = false, tau = 0.5, mag = 0 }, onOpen) {
    Object.assign(this, { a, b, rating, R, blown, tau, mag, onOpen }); this.y = 0;
  }
  stamp(c) { c.G(this.a, this.b, this.blown ? 1e-9 : 1 / this.R); }
  accept(c) {
    if (this.blown) return;
    const i = (c.v(this.a) - c.v(this.b)) / this.R, r = i / this.rating;
    this.y += Math.min(1, c.dt / this.tau) * (r * r - this.y);
    if (this.y > 2 || (this.mag && Math.abs(r) > this.mag)) { this.blown = true; this.onOpen?.(); }
  }
}

// ---------------- thyristors ----------------
// SCR (bidir=false) or TRIAC (bidir=true) between a (anode/MT2) and k (cathode/MT1). Gate junction(s) are
// separate Diode elements, added to the circuit before this one; gate current = Σ sign·diode current.
// Latches on when gate current > Igt (or |V| > Vbo), stays on until the main current falls below Ih.
export class Thyristor {
  constructor(a, k, gates, m) { Object.assign(this, { a, k, gates, m }); this.on = false; this.dir = 1; }
  stamp(c) {
    if (!this.on) { c.G(this.a, this.k, 1e-9); return; }
    const g = 1 / this.m.Ron;
    c.G(this.a, this.k, g); c.I(this.a, this.k, -this.dir * this.m.Von * g);
  }
  current(c) { return this.on ? (c.v(this.a) - c.v(this.k) - this.dir * this.m.Von) / this.m.Ron : 0; }
  accept(c) {
    const m = this.m, v = c.v(this.a) - c.v(this.k);
    if (this.on) { if (this.dir * this.current(c) < m.Ih) this.on = false; return; }
    let ig = 0; for (const [d, s] of this.gates) ig += s * (d.id || 0);
    const gateFire = (m.bidir ? Math.abs(ig) : ig) > m.Igt;
    if (m.bidir ? (gateFire && Math.abs(v) > m.Von) || Math.abs(v) > m.Vbo : (gateFire && v > m.Von) || v > m.Vbo) {
      this.on = true; this.dir = v >= 0 ? 1 : -1;
    }
  }
}

// DIAC: blocks until |V| exceeds the breakover voltage, then snaps back to a lower holding voltage.
export class Diac {
  constructor(a, b, m) { Object.assign(this, { a, b, m }); this.on = false; this.dir = 1; }
  stamp(c) {
    if (!this.on) { c.G(this.a, this.b, 1e-9); return; }
    const g = 1 / this.m.Ron; c.G(this.a, this.b, g); c.I(this.a, this.b, -this.dir * this.m.Vhold * g);
  }
  accept(c) {
    const m = this.m, v = c.v(this.a) - c.v(this.b);
    if (this.on) { if (this.dir * (v - this.dir * m.Vhold) / m.Ron < m.Ih) this.on = false; }
    else if (Math.abs(v) > m.Vbo) { this.on = true; this.dir = v >= 0 ? 1 : -1; }
  }
}

// UJT controller: emitter diode into the interbase node; RB1 collapses when the emitter current passes the
// peak current Ip and recovers when it falls below the valley current Iv (negative-resistance region).
export class UJTCtl {
  constructor(diode, rb1, m) { Object.assign(this, { diode, rb1, m }); this.on = false; }
  stamp() {}
  accept() {
    const ie = this.diode.id || 0;
    if (!this.on && ie > this.m.Ip) this.on = true; else if (this.on && ie < this.m.Iv) this.on = false;
    this.rb1.R = this.on ? this.m.Ron : this.m.RB1;
  }
}

// ---------------- field-effect transistors ----------------
// Square-law FET (MOSFET level 1 / JFET). Parameters in the polarity frame: N devices as written, P devices
// with all voltages negated (so a P-MOSFET with Vgs(th) = −2 V has Vt = 2). Source/drain swap automatically.
export class FET {
  constructor(d, g, s, m) { Object.assign(this, { d, g, s, m }); this.p = m.pch ? -1 : 1; this.nonlinear = true; this.id = 0; }
  stamp(c) {
    const p = this.p, m = this.m, G = this.g;
    let D = this.d, S = this.s, vd = c.v(D), vs = c.v(S);
    if (p * (vd - vs) < 0) { [D, S] = [S, D]; [vd, vs] = [vs, vd]; }
    const vg = c.v(G), vgs = p * (vg - vs), vds = p * (vd - vs), vov = vgs - m.Vt;
    const lam = m.lambda || 0, cl = 1 + lam * vds;
    let id = 0, gm = 0, gds = 0;
    if (vov > 0) {
      if (vds < vov) {
        const f = 2 * vov * vds - vds * vds;
        id = m.K * f * cl; gm = 2 * m.K * vds * cl; gds = m.K * (2 * vov - 2 * vds) * cl + m.K * f * lam;
      } else { id = m.K * vov * vov * cl; gm = 2 * m.K * vov * cl; gds = m.K * vov * vov * lam; }
    }
    id += 1e-9 * vds; gds += 1e-9;
    const Ieq = p * id - gm * (vg - vs) - gds * (vd - vs);
    c.row(D, Ieq, [G, gm, D, gds, S, -gm - gds]);
    c.row(S, -Ieq, [G, -gm, D, -gds, S, gm + gds]);
    this.idNow = D === this.d ? p * id : -p * id; // current into the drain pin
  }
  accept() { this.id = this.idNow; }
}

// ---------------- analog ICs ----------------
// Linear regulator (78xx, 79xx, 317-type). Pass element from IN to OUT holds p·(OUT − REF) = Vnom, or drops out
// to (IN − REF − dropout) smoothly. Quiescent / adjust-pin current Iq flows from IN into REF.
export class Regulator {
  constructor(inN, refN, outN, m) { Object.assign(this, { inN, refN, outN, m }); this.branches = 1; this.nonlinear = true; }
  stamp(c) {
    const m = this.m, p = m.p, I = (n) => n - 1, br = c.bi(this), s = 0.05;
    const sp = (y) => { if (y > 30 * s) return [y, 1]; const e = Math.exp(y / s); return [s * Math.log1p(e), e / (1 + e)]; };
    const x = p * (c.v(this.inN) - c.v(this.refN));
    const [u, du] = sp(x - m.drop), [w, dw] = sp(m.Vnom - u);
    const f = m.Vnom - w, fd = dw * du;
    c.M(I(this.inN), br, 1); c.M(I(this.outN), br, -1);
    c.M(br, I(this.outN), p); c.M(br, I(this.refN), -p + fd * p); c.M(br, I(this.inN), -fd * p);
    c.b[br] += f - fd * x;
    const xq = p * (c.vp(this.inN) - c.vp(this.refN));
    c.I(this.inN, this.refN, p * m.Iq * Math.max(0, Math.min(1, xq / 2)));
  }
  current(c) { return c.ib(this); }
}

// Onboard low-dropout regulator. It only sources current: Vout follows min(v, Vin − drop) (smoothed) through gm
// (0.05 Ω), saturating at imax, so a rail that is already held up from elsewhere (USB, an external 5 V) is not
// pulled down and nothing flows backwards into the input. i = current from in to out.
// Convergence: the off side is an exponential tail (softplus) whose error voltage is step-limited near and below zero,
// like a diode's junction limiting; in current limit the Jacobian slope is floored (a chord step: the converged point is
// unchanged) so an unloaded output does not leap to imax/gmin.
const softplus = (x, s) => (x > 30 * s ? [x, 1] : x < -30 * s ? [s * Math.exp(x / s), Math.exp(x / s)] : [s * Math.log1p(Math.exp(x / s)), 1 / (1 + Math.exp(-x / s))]);
export class LDO {
  constructor(inN, outN, gnd, { v, drop = 1, imax = 1, iq = 0, gm = 20 }) {
    Object.assign(this, { inN, outN, gnd, v, drop, imax, iq, gm }); this.nonlinear = true;
    this.i = 0; this.iNow = 0; this.eLast = 0; this.eAcc = 0;
  }
  stamp(c) {
    const { inN, outN, gnd, gm, imax } = this, vg = c.v(gnd), vin = c.v(inN) - vg;
    const [spA, dA] = softplus(vin - this.drop - this.v, 0.05);
    const target = vin - this.drop - spA;                 // smooth min(v, vin − drop)
    let e = target - (c.v(outN) - vg);
    // junction-style limiting of the error voltage on the exponential (off) side, width S = 2 mV
    const el = this.eLast, S = 0.002, e0 = e;
    if (e > el && el < 0) {
      if (el < -20 * S) e = Math.min(e, -2 * S);                    // from fully off: step to the edge of the tail
      else if (e > el + 2 * S) e = el + S * Math.log1p((e - el) / S);
    } else if (e < el && e < 0 && el > -20 * S) {
      e = el >= 0 ? -S * Math.log1p(-e / S) : el - S * Math.log1p((el - e) / S);
    }
    if (e !== e0) c.limited = true;
    this.eLast = e;
    const vout = target - e;                               // the output voltage this linearisation is taken at
    const [k, dk] = softplus(e, S);
    const y = gm * k, i = (y * imax) / (y + imax);
    const di = Math.max(((imax * imax) / ((y + imax) * (y + imax))) * gm * dk, Math.min(gm, imax / 0.5) * dk);
    const gIn = di * (1 - dA), gOut = -di, gG = -(gIn + gOut);
    const Ieq = i - gIn * vin - gOut * vout;              // voltages relative to gnd
    c.row(inN, Ieq, [inN, gIn, outN, gOut, gnd, gG]);
    c.row(outN, -Ieq, [inN, -gIn, outN, -gOut, gnd, -gG]);
    this.iNow = i;
    c.G(outN, gnd, 1e-4); // feedback divider: keeps an unloaded output defined
    // quiescent current: iq above 2 V, ohmic below (linearised, so a floating input settles instead of drifting)
    if (this.iq) {
      const gq = vin < 2 ? this.iq / 2 : 0, iq = vin < 2 ? vin * gq : this.iq;
      c.row(inN, iq - gq * vin, [inN, gq, gnd, -gq]); c.row(gnd, -(iq - gq * vin), [inN, -gq, gnd, gq]);
    }
  }
  accept() { this.i = this.iNow; this.eAcc = this.eLast; }
  reject() { this.eLast = this.eAcc; }
}

// Logic or analog output pin: a Thevenin source f·(V(hi) − V(lo)) behind R, referred to lo. getF(c) → 0…1, or null for high
// impedance (input / unpowered). The current it sources is drawn from the hi rail (as of the last step, so the stamp stays
// linear) and returned to lo, so it shows up on the board's supply; an unloaded pin draws nothing, whatever f is.
export class PinDrive {
  constructor(hi, pin, lo, R, getF) { Object.assign(this, { hi, pin, lo, R, getF }); this.f = null; this.iSrc = 0; this.iNow = 0; }
  stamp(c) {
    const f = (this.f = this.getF(c));
    if (f === null || f === undefined) { this.iNow = 0; return; }
    const G = 1 / this.R, fG = f * G;
    c.G(this.pin, this.lo, G);
    c.row(this.pin, 0, [this.hi, -fG, this.lo, fG]); // f·G·(V(hi) − V(lo)) pushed into the pin…
    c.row(this.lo, 0, [this.hi, fG, this.lo, -fG]);  // …taken from lo
    c.I(this.hi, this.lo, this.iSrc);                 // sourced current drawn from the rail instead
  }
  accept(c) { this.iSrc = Math.max(0, this.current(c)); }
  // current out of the pin into the outside circuit (positive = sourcing)
  current(c) {
    const f = this.f; if (f === null || f === undefined) return 0;
    return (f * (c.v(this.hi) - c.v(this.lo)) - (c.v(this.pin) - c.v(this.lo))) / this.R;
  }
}

// 555 timer. Internal 5k-5k-5k divider sets CV = 2/3 VCC. Comparators read the previous step:
// RESET low → Q=0; TRIG < CV/2 → Q=1; THR > CV → Q=0. OUT ≈ VCC−1.7 V high, 0.1 V low; DISCH shorts when Q=0.
export class Timer555 {
  constructor(n) { this.n = n; this.q = false; this.qNew = false; }
  stamp(c) {
    const { gnd, trig, out, reset, cv, thr, dis, vcc } = this.n;
    c.G(vcc, cv, 1 / 5000); c.G(cv, gnd, 1 / 10000); c.G(vcc, gnd, 1 / 20000);
    c.G(reset, vcc, 1e-5); // weak pull-up so an unconnected RESET reads high
    const vg = c.vp(gnd), V = c.vp(vcc) - vg, powered = V > 3;
    let q = this.q;
    if (!powered) q = false;
    else {
      const vcv = c.vp(cv) - vg;
      if (c.vp(reset) - vg < 0.7) q = false;
      else if (c.vp(trig) - vg < vcv / 2) q = true;
      else if (c.vp(thr) - vg > vcv) q = false;
    }
    this.qNew = q;
    if (powered) { const vo = q ? Math.max(0, V - 1.7) : 0.1; c.G(out, gnd, 1 / 10); c.I(gnd, out, vo / 10); }
    c.G(dis, gnd, q || !powered ? 1e-9 : 1 / 10);
  }
  accept() { this.q = this.qNew; }
}

// Open-collector voltage comparator (311-type): output transistor OUT→EMIT is on when IN+ < IN−.
export class Comparator {
  constructor(inp, inn, out, emit, vpos, vneg) { Object.assign(this, { inp, inn, out, emit, vpos, vneg }); }
  stamp(c) {
    c.G(this.vpos, this.vneg, 1 / 20000);
    const powered = c.vp(this.vpos) - c.vp(this.vneg) > 3;
    const low = powered && c.vp(this.inp) < c.vp(this.inn);
    c.G(this.out, this.emit, low ? 1 / 20 : 1e-9);
  }
}

// ---------------- digital ICs ----------------
// Generic TTL chip. spec = { vcc, gnd, ins: [pin…], fn(I, S) → { pin: true | false | null }, oc?, pullup?, init? }
// Inputs are read from the previous accepted step (one-step propagation delay); I = { b: bits by pin,
// v: volts by pin, r(pin): rising edge, f(pin): falling edge }. State S is a plain object of numbers.
// Outputs: true → ~3.5 V via 100 Ω (or open with oc, or 2 kΩ pull-up with pullup), false → 0.2 V via 30 Ω,
// null → high impedance. Unconnected inputs read HIGH.
export class Digital {
  constructor(pinNode, spec) { this.np = pinNode; this.spec = spec; this.st = spec.init ? spec.init() : {}; this.prev = null; this.pend = null; this.outs = {}; this.age = 0; }
  stamp(c) {
    const s = this.spec, np = this.np, VCC = np(s.vcc), GND = np(s.gnd);
    c.G(VCC, GND, 1 / 5000);
    for (const p of s.ins) c.G(np(p), VCC, 1 / 20000);
    const vg = c.vp(GND), vcc = c.vp(VCC) - vg;
    if (vcc < 4) { this.pend = null; this.age = 0; return; }
    const v = {}, b = {};
    for (const p of s.ins) { v[p] = c.vp(np(p)) - vg; b[p] = v[p] > 1.4; }
    // power-on settle: ignore edges for the first steps while the chip's own outputs come up
    const prev = this.age < 3 || !this.prev ? b : this.prev;
    const st = { ...this.st };
    const out = s.fn({ b, v, r: (p) => b[p] && !prev[p], f: (p) => !b[p] && prev[p] }, st);
    this.pend = { b, st }; this.outs = out;
    for (const k in out) {
      const hi = out[k], n = np(+k);
      if (hi === null || hi === undefined) continue;
      if (hi) {
        if (s.oc) continue;
        const Ro = s.pullup ? 2000 : 100, vh = s.pullup ? vcc : Math.min(3.5, vcc - 1.2);
        c.G(n, GND, 1 / Ro); c.I(GND, n, vh / Ro);
      } else { c.G(n, GND, 1 / 30); c.I(GND, n, 0.2 / 30); }
    }
  }
  accept() { if (this.pend) { this.prev = this.pend.b; this.st = this.pend.st; this.age++; } }
}

// ---------------- light & sensing ----------------
// Current source whose value is re-read every step: photocurrents, optocoupler transfer.
export class CurrentFn {
  constructor(from, to, getI) { Object.assign(this, { from, to, getI }); }
  stamp(c) { c.I(this.from, this.to, this.getI()); }
}

// Time-weighted statistics of probe functions, for panel meters. read() returns and resets.
export class Averager {
  constructor(fns, product) { this.fns = fns; this.product = product; this.reset(); }
  reset() { this.T = 0; this.s = {}; this.q = {}; this.pq = 0; for (const k in this.fns) { this.s[k] = 0; this.q[k] = 0; } }
  stamp() {}
  accept(c) {
    const dt = c.dt, val = {};
    this.T += dt;
    for (const k in this.fns) { const v = this.fns[k](c); val[k] = v; this.s[k] += v * dt; this.q[k] += v * v * dt; }
    if (this.product) this.pq += val[this.product[0]] * val[this.product[1]] * dt;
  }
  read() {
    if (!(this.T > 0)) return null;
    const out = { T: this.T };
    for (const k in this.fns) { out[k] = this.s[k] / this.T; out[k + 'rms'] = Math.sqrt(Math.max(0, this.q[k] / this.T)); }
    if (this.product) out.prod = this.pq / this.T;
    this.reset();
    return out;
  }
}

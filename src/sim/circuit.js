// Modified Nodal Analysis transient solver with Newton-Raphson for nonlinear devices.
// Node 0 is ground (earth). Matrix unknowns: node voltages 1..N-1, then branch currents.
// Integration: Backward Euler (robust with switching diodes).

const GMIN_NODE = 1e-9; // tiny conductance from every node to ground: keeps floating nets solvable

export class Circuit {
  constructor() {
    this.nodeCount = 1;
    this.elements = [];
    this.branchCount = 0;
    this.t = 0;
    this.dt = 1e-6;
    this.limited = false;
    this.stats = { steps: 0, failures: 0 };
    // Newton-Raphson and step control; the app's advanced settings may change them
    this.maxIter = 60;      // iterations per step before the step is halved
    this.abstol = 1e-6;     // convergence: |Δx| ≤ abstol + reltol·|x| for every unknown
    this.reltol = 1e-4;
    this.maxHalvings = 4;   // a step that will not converge is halved up to this many times, then accepted as is
  }

  newNode() { return this.nodeCount++; }

  add(el) {
    el.branchBase = this.branchCount;
    this.branchCount += el.branches || 0;
    this.elements.push(el);
    return el;
  }

  finalize() {
    const n = (this.size = this.nodeCount - 1 + this.branchCount);
    this.A = new Float64Array(n * n);
    this.b = new Float64Array(n);
    this.x = new Float64Array(n);
    this.xPrev = new Float64Array(n);
    this.xNew = new Float64Array(n);
    this.perm = new Int32Array(n);
    this.nonlinear = this.elements.some((e) => e.nonlinear);
    for (const e of this.elements) e.init?.(this);
    return this;
  }

  // ---- accessors ----
  v(node) { return node === 0 ? 0 : this.x[node - 1]; }          // current NR iterate
  vp(node) { return node === 0 ? 0 : this.xPrev[node - 1]; }     // last accepted step
  bi(el, k = 0) { return this.nodeCount - 1 + el.branchBase + k; } // matrix index of branch
  ib(el, k = 0) { return this.x[this.bi(el, k)]; }

  // ---- stamping helpers (node numbers, ground skipped) ----
  G(a, b, g) {
    const A = this.A, n = this.size;
    if (a) A[(a - 1) * n + a - 1] += g;
    if (b) A[(b - 1) * n + b - 1] += g;
    if (a && b) { A[(a - 1) * n + b - 1] -= g; A[(b - 1) * n + a - 1] -= g; }
  }
  // element draws current i out of node `from` and returns it into node `to`
  I(from, to, i) {
    if (from) this.b[from - 1] -= i;
    if (to) this.b[to - 1] += i;
  }
  // Linearised current leaving `node` into a device: I = Ieq + sum(g_k * V_k)
  row(node, Ieq, coeffs) {
    if (!node) return;
    const r = node - 1, n = this.size;
    this.b[r] -= Ieq;
    for (let k = 0; k < coeffs.length; k += 2) {
      const c = coeffs[k];
      if (c) this.A[r * n + c - 1] += coeffs[k + 1];
    }
  }
  // raw matrix entry by matrix index
  M(i, j, val) { if (i >= 0 && j >= 0) this.A[i * this.size + j] += val; }
  idx(node) { return node - 1; } // -1 for ground

  // ---- time stepping ----
  step(dt) {
    this._adaptive(dt, 0);
    this.stats.steps++;
  }

  _adaptive(dt, depth) {
    if (this._solve(dt)) return;
    if (depth < this.maxHalvings) {
      this._adaptive(dt / 2, depth + 1);
      this._adaptive(dt / 2, depth + 1);
    } else {
      this.stats.failures++;
      this._accept(dt); // give up gracefully: keep last iterate
    }
  }

  _solve(dt) {
    this.dt = dt;
    const tNew = this.t + dt;
    this.tNow = tNew;
    const maxIter = this.nonlinear ? this.maxIter : 1;
    let converged = false;
    for (let it = 0; it < maxIter; it++) {
      this.A.fill(0); this.b.fill(0);
      this.limited = false;
      const n = this.size;
      for (let i = 0; i < this.nodeCount - 1; i++) this.A[i * n + i] += GMIN_NODE;
      for (const e of this.elements) e.stamp(this);
      if (!this._lu()) break;
      let ok = true;
      const x = this.x, xn = this.xNew;
      for (let i = 0; i < n; i++) {
        const d = Math.abs(xn[i] - x[i]);
        if (d > this.abstol + this.reltol * Math.abs(xn[i])) ok = false;
        x[i] = xn[i];
      }
      if (!this.nonlinear) { converged = true; break; }
      if (ok && !this.limited && it > 0) { converged = true; break; }
    }
    if (!converged) {
      this.x.set(this.xPrev);
      for (const e of this.elements) e.reject?.(this);
      return false;
    }
    this._accept(dt);
    return true;
  }

  _accept(dt) {
    this.dt = dt;
    this.t += dt;
    for (const e of this.elements) e.accept?.(this);
    this.xPrev.set(this.x);
  }

  // Dense LU with partial pivoting, solves A xNew = b in place. Returns false if singular.
  _lu() {
    const n = this.size, A = this.A, b = this.b, x = this.xNew;
    for (let k = 0; k < n; k++) {
      let p = k, max = Math.abs(A[k * n + k]);
      for (let i = k + 1; i < n; i++) {
        const v = Math.abs(A[i * n + k]);
        if (v > max) { max = v; p = i; }
      }
      if (max < 1e-30) { A[k * n + k] = 1e-30; p = k; }
      if (p !== k) {
        for (let j = 0; j < n; j++) { const t = A[k * n + j]; A[k * n + j] = A[p * n + j]; A[p * n + j] = t; }
        const t = b[k]; b[k] = b[p]; b[p] = t;
      }
      const piv = A[k * n + k];
      for (let i = k + 1; i < n; i++) {
        const f = A[i * n + k] / piv;
        if (f === 0) continue;
        for (let j = k + 1; j < n; j++) A[i * n + j] -= f * A[k * n + j];
        b[i] -= f * b[k];
      }
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = b[i];
      for (let j = i + 1; j < n; j++) s -= A[i * n + j] * x[j];
      x[i] = s / A[i * n + i];
      if (!isFinite(x[i])) return false;
    }
    return true;
  }
}

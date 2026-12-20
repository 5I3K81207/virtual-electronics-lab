// Ring buffer of scope/DMM samples, one per simulation step.
export class Recorder {
  constructor(cap = 1 << 16) {
    this.cap = cap; this.t = new Float64Array(cap);
    this.a = new Float32Array(cap); this.b = new Float32Array(cap); this.m = new Float32Array(cap);
    this.head = 0; this.len = 0;
    this.hp = [{ y: 0, x: 0 }, { y: 0, x: 0 }];
    this.acHz = 10; // AC coupling corner frequency
  }
  clear() { this.gen = (this.gen || 0) + 1; this.head = 0; this.len = 0; this.hp = [{ y: 0, x: 0 }, { y: 0, x: 0 }]; }
  // coupling: 'DC' | 'AC' (high-pass at acHz, like the scope's input capacitor) | 'GND'
  push(t, v1, v2, meter, coup, dt) {
    const vals = [v1, v2].map((v, k) => {
      if (coup[k] === 'GND') return 0;
      if (coup[k] === 'AC') {
        const h = this.hp[k], rc = 1 / (2 * Math.PI * this.acHz), al = rc / (rc + dt);
        h.y = al * (h.y + v - h.x); h.x = v; return h.y;
      }
      this.hp[k].x = v; this.hp[k].y = 0; return v;
    });
    const i = this.head;
    this.t[i] = t; this.a[i] = vals[0]; this.b[i] = vals[1]; this.m[i] = meter;
    this.head = (i + 1) % this.cap; this.len = Math.min(this.len + 1, this.cap);
  }
  idx(k) { return (this.head - this.len + k + this.cap) % this.cap; } // k = 0 oldest
  get tStart() { return this.len ? this.t[this.idx(0)] : 0; }
  get tEnd() { return this.len ? this.t[this.idx(this.len - 1)] : 0; }
}

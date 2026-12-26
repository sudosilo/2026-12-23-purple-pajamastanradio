// PURPLE EDIT: raises or lowers one layer without changing its speed. At zero it only holds the sound for the same short moment, so all layers stay together.
class Pitch extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'semis', defaultValue: 0, minValue: -12, maxValue: 12, automationRate: 'k-rate' }]; }
  constructor() { super(); const k = sampleRate / 44100; this.N = 16384; this.b = [new Float32Array(this.N), new Float32Array(this.N)]; this.w = 0; this.F = Math.round(640 * k); this.lo = Math.round(700 * k); this.hi = Math.round(3300 * k); this.mid = Math.round(1800 * k); this.d = this.mid; this.e = 0; this.f = 0; this.off = false; this.port.onmessage = () => { this.off = true; }; }
  at(c, p) { const N = this.N, i = Math.floor(p), t = p - i, b = this.b[c], a = b[(i - 1 + N) % N], x = b[(i + N) % N], y = b[(i + 1 + N) % N], z = b[(i + 2 + N) % N]; return x + .5 * t * (y - a + t * (2 * a - 5 * x + 4 * y - z + t * (3 * (x - y) + z - a))); }
  // Looks for the place where the wave lines up best, so the jump back is hard to hear.
  best(to, room) { const N = this.N, L = this.b[0], R = this.b[1], n = this.w, from = Math.round(n - this.d); let top = -2, pick = to; for (let d = to - room; d <= to + room; d += 3) { let s = 0, a = 1e-9, q = 1e-9; const o = n - d; for (let i = -900; i < 0; i += 5) { const u = (from + i + N * 2) % N, v = (o + i + N * 2) % N, x = L[u] + R[u], y = L[v] + R[v]; s += x * y; a += x * x; q += y * y; } const c = s / Math.sqrt(a * q); if (c > top) { top = c; pick = d; } } return pick; }
  process([inp], [out], { semis }) {
    const s = semis[0], r = Math.abs(s) < .01 ? 1 : 2 ** (s / 12), m = out[0].length, N = this.N;
    for (let i = 0; i < m; i++) {
      this.b[0][this.w % N] = inp[0]?.[i] || 0; this.b[1][this.w % N] = (inp[1] || inp[0])?.[i] || 0;
      if (!this.f) { let to = 0; const room = Math.round(this.lo * .8); if (r === 1) { if (this.d !== this.mid) to = this.mid; } else if (r > 1 && this.d < this.lo) to = this.best(this.hi - room, room); else if (r < 1 && this.d > this.hi) to = this.best(this.lo + room, room); if (to) { this.e = to; this.f = this.F; } }
      const g = this.f ? this.f / this.F : 1, p = this.w - this.d; for (let c = 0; c < out.length; c++) { let v = r === 1 && Number.isInteger(this.d) ? this.b[c][((p % N) + N) % N] : this.at(c, p); if (this.f) v = v * g + this.at(c, this.w - this.e) * (1 - g); out[c][i] = v; }
      this.d -= r - 1; if (this.f) { this.e -= r - 1; if (!--this.f) this.d = r === 1 ? Math.round(this.e) : this.e; } this.w++;
    }
    return !this.off;
  }
}
registerProcessor('pitch', Pitch);

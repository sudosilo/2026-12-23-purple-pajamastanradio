// PURPLE EDIT: turns what is on the air into bar heights for the listening page, twenty times a second, and keeps the last thirty seconds.
import { RATE, BLOCK } from './audio.js';
export const N = 64, FPS = 20; const W = 2048, KEEP = FPS * 30, LO = 50, HI = 14000;
const win = Float32Array.from({ length: W }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / W)), cs = Float32Array.from({ length: W / 2 }, (_, i) => Math.cos(2 * Math.PI * i / W)), sn = Float32Array.from({ length: W / 2 }, (_, i) => Math.sin(2 * Math.PI * i / W)), rev = Uint16Array.from({ length: W }, (_, i) => { let r = 0; for (let b = 1, k = W >> 1; b < W; b <<= 1, k >>= 1) if (i & b) r |= k; return r; });
const edge = Array.from({ length: N + 1 }, (_, i) => LO * (HI / LO) ** (i / N) * W / RATE);
export class Bars {
  constructor() { this.seq = 0; this.ring = Buffer.alloc(KEEP * N); this.re = new Float32Array(W); this.im = new Float32Array(W); this.old = new Float32Array(W); }
  add(b) {
    const m = new Float32Array(W + BLOCK); m.set(this.old); for (let i = 0; i < BLOCK; i++) m[W + i] = (b.readInt16LE(i * 4) + b.readInt16LE(i * 4 + 2)) / 65536; this.old = m.slice(-W);
    for (let k = 1; k <= 2; k++) this.frame(m, W + Math.round(BLOCK * k / 2) - W);
  }
  frame(m, at) {
    const { re, im } = this; for (let i = 0; i < W; i++) { re[rev[i]] = m[at + i] * win[i]; im[i] = 0; }
    for (let s = 2; s <= W; s <<= 1) for (let i = 0, h = s >> 1, q = W / s; i < W; i += s) for (let j = 0; j < h; j++) { const c = cs[j * q], d = sn[j * q], a = i + j, b = a + h, x = re[b] * c + im[b] * d, y = im[b] * c - re[b] * d; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; }
    const o = (this.seq++ % KEEP) * N; for (let n = 0; n < N; n++) { const a = Math.floor(edge[n]), z = Math.max(a + 1, Math.ceil(edge[n + 1])); let top = 0; for (let i = a; i < z; i++) top = Math.max(top, re[i] * re[i] + im[i] * im[i]); const db = 10 * Math.log10(top * 16 / W / W + 1e-12); this.ring[o + n] = Math.max(0, Math.min(255, Math.round((db + 75 + n * .25) * 3.6))); }
  }
  // Everything after the frame a phone already has.
  since(n) { const from = Math.max(this.seq - KEEP, Number.isInteger(n) && n >= 0 && n <= this.seq ? n : this.seq - FPS * 7, 0), out = Buffer.alloc((this.seq - from) * N); for (let i = from; i < this.seq; i++) this.ring.copy(out, (i - from) * N, (i % KEEP) * N, (i % KEEP + 1) * N); return { seq: this.seq, n: N, fps: FPS, d: out.toString('base64') }; }
}

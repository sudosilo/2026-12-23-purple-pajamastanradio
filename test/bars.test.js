import test from 'node:test'; import assert from 'node:assert/strict'; import { Bars, N } from '../src/bars.js';
test('a tone lights its own bar, silence stays flat, and a phone only gets what it is missing', () => {
  const b = new Bars(), mk = f => { const o = Buffer.alloc(4410 * 4); for (let i = 0; i < 4410; i++) { const v = f ? Math.round(12000 * Math.sin(2 * Math.PI * f * i / 44100)) : 0; o.writeInt16LE(v, i * 4); o.writeInt16LE(v, i * 4 + 2); } return o; };
  for (let i = 0; i < 5; i++) b.add(mk(0)); let r = b.since(-1); assert.equal(r.seq, 10); assert.ok(Buffer.from(r.d, 'base64').every(v => !v)); const t0 = performance.now(); for (let i = 0; i < 400; i++) b.add(mk(1000)); console.log('# ms for 40 s of sound', Math.round(performance.now() - t0));
  const d = Buffer.from(b.since(b.seq - 1).d, 'base64'); assert.equal(d.length, N); assert.ok(Math.abs(d.indexOf(Math.max(...d)) - Math.floor(N * Math.log(1000 / 50) / Math.log(280))) <= 1); assert.ok(d[60] < 40); assert.equal(Buffer.from(b.since(0).d, 'base64').length, 600 * N); assert.equal(b.since(b.seq).d, '');
});

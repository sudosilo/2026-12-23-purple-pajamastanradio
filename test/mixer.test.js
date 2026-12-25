import test from 'node:test'; import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url'; import { Mixer, inspect, decodeVoice, RATE, BLOCK } from '../src/audio.js';
const fx = f => fileURLToPath(new URL('./fx/' + f, import.meta.url));
const tone = (b, f) => { let r = 0, i = 0; const n = b.length / 4; for (let k = 0; k < n; k++) { const s = (b.readInt16LE(k * 4) + b.readInt16LE(k * 4 + 2)) / 65536, w = 2 * Math.PI * f * k / RATE; r += s * Math.cos(w); i += s * Math.sin(w); } return 2 * Math.hypot(r, i) / n; };
const rms = b => { let s = 0; for (let i = 0; i < b.length; i += 2) s += (b.readInt16LE(i) / 32768) ** 2; return Math.sqrt(s / (b.length / 2)); };
async function play(m, blocks, each) { const out = []; for (let n = 0; n < blocks; n++) { for (let t = 0; t < 400 && [m.a, m.b].some(d => d && !d.done && d.left < RATE * 18); t++) await new Promise(r => setTimeout(r, 5)); each?.(n); out.push(m.block()); if (m.asked) await new Promise(r => setTimeout(r, 1)); } m.stop(); return out; }
const songs = async () => Promise.all([1, 2, 3].map(async i => ({ id: 's' + i, kind: 'song', title: 'S' + i, path: fx(`song ${i}.mp3`), f: 180 + i * 40, ...await inspect(fx(`song ${i}.mp3`)) })));

test('songs of different loudness come out level, with no gap between them', async () => {
  const s = await songs(); let n = 0; const m = new Mixer({ next: () => s[n++ % 3], junction: () => null });
  const out = await play(m, 800); const start = out.findIndex(b => rms(b) > 0.05);
  const quiet = out.slice(start + 3).filter(b => rms(b) < 0.03).length; assert.equal(quiet, 0, 'no dead air');
  const l = [tone(out[start + 100], 220), tone(out[start + 400], 260), tone(out[start + 660], 300)];
  assert.ok(Math.max(...l) / Math.min(...l) < 1.15, 'level: ' + l);
});
test('music drops under the voice, keeps playing, and comes back', async () => {
  const s = await songs(), v = await decodeVoice(fx('voice.mp3')); const m = new Mixer({ next: () => s[0], junction: () => null });
  const out = await play(m, 200, n => { if (n === 80) m.say(v); });
  const before = tone(out[70], 220), under = tone(out[110], 220), after = tone(out[170], 220);
  assert.ok(tone(out[110], 2500) > 0.1, 'voice heard'); assert.ok(under > 0.01, 'music still there'); assert.ok(Math.abs(under / before - 0.2) < 0.03, 'duck ' + under / before); assert.ok(after / before > 0.97);
  for (let i = 81; i < 170; i++) { const j = Math.abs(tone(out[i], 220) - tone(out[i - 1], 220)) / before; assert.ok(j < 0.3, 'smooth at ' + i + ' ' + j); }
});
test('DJ talks across the join of two songs', async () => {
  const s = await songs(), v = await decodeVoice(fx('voice.mp3')); let n = 0; const m = new Mixer({ next: () => s[n++ % 3], junction: async () => v });
  const out = await play(m, 330); const talk = out.map((b, i) => tone(b, 2500) > 0.05 ? i : -1).filter(i => i >= 0);
  assert.ok(talk.length > 55 && talk.length < 65, 'voice length ' + talk.length); assert.ok(tone(out[talk[0] + 2], 220) > 0.01); assert.ok(tone(out[talk.at(-1)], 260) > 0.01);
});
test('voice never lands on a commercial', async () => {
  const s = await songs(), v = await decodeVoice(fx('voice.mp3')), ad = { id: 'ad', kind: 'promo', title: 'ad', path: fx('ad.mp3'), ...await inspect(fx('ad.mp3')) };
  const q = [s[0], ad, s[1]]; const m = new Mixer({ next: () => q.shift() || s[2], junction: async (a, b) => b === ad ? v : null });
  const out = await play(m, 420); assert.ok(out.some(b => tone(b, 5000) > 0.05), 'ad played'); assert.ok(out.some(b => tone(b, 2500) > 0.05), 'voice played');
  assert.equal(out.filter(b => tone(b, 5000) > 0.01 && tone(b, 2500) > 0.01).length, 0);
});
test('a broken file is stepped over and an empty library stays quiet', async () => {
  const s = await songs(); const q = [{ id: 'x', kind: 'song', title: 'x', path: '/nope.mp3', gain: 1 }, s[0]]; let dry = 0;
  const m = new Mixer({ next: () => q.shift() || s[1], junction: () => null }); m.on('dry', () => dry++);
  const out = await play(m, 60); assert.ok(rms(out[50]) > 0.05); assert.equal(dry, 1);
  const e = new Mixer({ next: () => null, junction: () => null }); assert.equal(rms((await play(e, 30)).at(-1)), 0);
});

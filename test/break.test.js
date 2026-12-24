import { Mixer, RATE } from '../src/audio.js'; import assert from 'node:assert/strict'; import test from 'node:test'; import { spawnSync } from 'node:child_process'; import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os';
const d = mkdtempSync(tmpdir() + '/mix-'), tone = (n, f, s) => { spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `sine=${f}:r=44100:d=${s}`, '-af', 'volume=6', d + '/' + n + '.wav']); return d + '/' + n + '.wav'; };
const pitch = b => { let c = 0; for (let i = 4; i < b.length; i += 4) if (b.readInt16LE(i) >= 0 && b.readInt16LE(i - 4) < 0) c++; return c / (b.length / 4 / RATE); };
const loud = b => { let s = 0; for (let i = 0; i < b.length; i += 4) s += b.readInt16LE(i) ** 2; return Math.sqrt(s / (b.length / 4)); };
test('an ad breaks into a long mix and the mix picks up where it stopped', async () => {
  const song = { id: 's', kind: 'song', title: 's', path: tone('s', 200, 60), gain: 1 }, ad = { id: 'a', kind: 'promo', title: 'a', path: tone('a', 1000, 4), gain: 1 };
  let given = false, first = true; const log = [];
  const m = new Mixer({ next: () => first ? (first = false, song) : null, junction: async () => null, breakIn: (it, at) => !given && at > 5 ? (given = true, ad) : null });
  for (const e of ['start', 'end', 'back', 'dry']) m.on(e, it => log.push([e, it.id, m.position]));
  const out = []; for (let i = 0; i < 700; i++) { out.push(m.block()); await new Promise(r => setTimeout(r, 4)); }
  assert.deepEqual(log.map(l => l[0] + l[1]), ['starts', 'starta', 'enda', 'backs', 'ends']);
  const adBlocks = out.map((b, i) => [i, pitch(b), loud(b)]).filter(x => x[1] > 900); assert.ok(adBlocks.length >= 38 && adBlocks.length <= 41, 'ad blocks ' + adBlocks.length);
  const songSound = out.filter(b => loud(b) > 20 && pitch(b) < 400).length / 10; assert.ok(Math.abs(songSound - 60) < 1.2, 'song seconds heard ' + songSound);
  const i = adBlocks[0][0]; assert.ok(loud(out[i - 25]) > 4 * loud(out[i - 1]), 'the song fades before the ad'); assert.ok(out.slice(i - 20, i + 80).every(b => loud(b) < 32000)); m.stop();
});

// PURPLE EDIT: the vibe slider, from a listener's slide to the admin page and through a restart.
import test from 'node:test'; import assert from 'node:assert/strict'; import { spawn, execFileSync } from 'node:child_process'; import { mkdtempSync, mkdirSync, copyFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { fileURLToPath } from 'node:url';
const wait = ms => new Promise(r => setTimeout(r, ms));
test('vibes', { timeout: 60000 }, async t => {
  const data = mkdtempSync(join(tmpdir(), 'vb-')); mkdirSync(join(data, 'song')); for (const i of [1, 2]) copyFileSync(fileURLToPath(new URL(`./fx/song ${i}.mp3`, import.meta.url)), join(data, 'song', `song ${i}.mp3`)); execFileSync('bash', ['-c', `touch -d '1 hour ago' ${data}/song/*`]);
  const B = 'http://127.0.0.1:8730'; let st; const up = async () => { st = spawn('node', [fileURLToPath(new URL('../src/server.js', import.meta.url))], { stdio: 'inherit', env: { ...process.env, PORT: 8730, STATION_DATA: data, DESK_PASSWORD: 'pw', KEEP_FREE_GB: '1' } }); for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/now'); return; } catch { await wait(200); } } }; await up(); t.after(() => st.kill());
  const ab = new AbortController(); for (const l of ['phone-one', 'phone-two']) fetch(B + '/stream?l=' + l, { signal: ab.signal }).then(async r => { for await (const _ of r.body); }).catch(() => {}); await wait(9000);
  const slide = async o => { const r = await fetch(B + '/api/vibe', { method: 'POST', body: JSON.stringify(o) }); assert.equal(r.headers.get('access-control-allow-origin'), '*'); return r.status; }, now = async () => (await fetch(B + '/api/now')).json(), track = (await now()).track; assert.ok(track);
  const a = { track, l: 'phone-one', who: 'person-aaaaaaaa' }, b = { track, l: 'phone-two', who: 'person-bbbbbbbb' };
  assert.equal(await slide({ ...a, v: 20 }), 200); assert.equal(await slide({ ...a, v: 90 }), 200); assert.equal(await slide({ ...b, v: 30 }), 200);
  assert.equal(await slide({ ...a, v: 101 }), 400); assert.equal(await slide({ ...a, v: 'x' }), 400); assert.equal(await slide({ ...a, who: 'x', v: 5 }), 400); assert.equal(await slide({ ...a, l: 'not-here', v: 5 }), 409); assert.equal(await slide({ ...a, track: 'nope', v: 5 }), 409);
  const see = async () => { const r = await fetch(B + '/api/login', { method: 'POST', headers: { 'x-station': '1' }, body: '{"password":"pw"}' }), cookie = r.headers.get('set-cookie').split(';')[0]; return (await fetch(B + '/api/admin', { headers: { cookie } })).json(); };
  let s = await see(), v = Object.values(s.vibes.tracks)[0]; assert.deepEqual([s.vibes.people, s.vibes.slides, v.vibe, v.people, v.up, v.down], [2, 3, 43, 2, 0, 1]); assert.ok(s.vibes.recent[0].at >= 2 && s.vibes.recent[0].at < 12); assert.equal(s.vibes.recent[0].who, 2); assert.ok(!JSON.stringify(s).includes('person-'), 'no raw ids');
  let c = 0; for (let i = 0; i < 35; i++) if (await slide({ ...a, v: 50 }) === 429) c++; assert.equal(c, 7, 'pace limit');
  st.kill(); await wait(500); await up(); s = await see(); assert.equal(s.vibes.people, 2); assert.equal(s.vibes.slides, 31); ab.abort();
});

test('one slide drifts, and weak stretches get times', async () => {
  const { Vibes } = await import('../src/vibes.js'), v = new Vibes('/nowhere'), s = { x: { title: 'X', seconds: 200 } }, add = (w, at, val, t) => v.take({ t, w, id: 'x', v: val, at });
  add('a', 60, 0, 1e6); add('b', 100, 100, 1e6); let r = v.report(i => s[i]).tracks.x; assert.equal(r.step, 5); const m = new Map(r.moments.map(q => [q[0], q[1]])); assert.equal(m.get(60), 0); assert.equal(m.get(90), 25); assert.equal(m.get(115), 67); assert.ok(!m.has(165)); assert.equal(r.lows.length, 1); assert.deepEqual([r.lows[0].from, r.lows[0].to, r.lows[0].people], [60, 100, 1]);
  add('a', 80, 100, 1e6 + 20000); r = v.report(i => s[i]).tracks.x; assert.deepEqual([r.lows[0].from, r.lows[0].to], [60, 80], 'a new slide ends the old one'); assert.equal(r.vibe, 75);
});

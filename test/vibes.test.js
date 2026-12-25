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
  let s = await see(), v = Object.values(s.vibes.tracks)[0]; assert.deepEqual([s.vibes.people, s.vibes.slides, v.vibe, v.people, v.up, v.down], [2, 3, 60, 2, 1, 1]); assert.ok(s.vibes.recent[0].at >= 2 && s.vibes.recent[0].at < 12); assert.equal(s.vibes.recent[0].who, 2); assert.ok(!JSON.stringify(s).includes('person-'), 'no raw ids');
  let c = 0; for (let i = 0; i < 35; i++) if (await slide({ ...a, v: 50 }) === 429) c++; assert.equal(c, 7, 'pace limit');
  st.kill(); await wait(500); await up(); s = await see(); assert.equal(s.vibes.people, 2); assert.equal(s.vibes.slides, 31); ab.abort();
});

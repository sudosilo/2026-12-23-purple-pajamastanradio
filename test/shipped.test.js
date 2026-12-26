import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import { spawn } from 'node:child_process'; import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { fileURLToPath } from 'node:url';
test('the shipped banner goes in once, shows first, and stays gone when deleted', async () => {
  const data = mkdtempSync(join(tmpdir(), 'st-')), B = 'http://127.0.0.1:8740'; let st;
  const up = async () => { st = spawn('node', [fileURLToPath(new URL('../src/server.js', import.meta.url))], { stdio: 'inherit', env: { ...process.env, PORT: 8740, STATION_DATA: data, DESK_PASSWORD: 'pw' } }); for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/now'); return; } catch { await new Promise(r => setTimeout(r, 200)); } } }, down = () => new Promise(r => { st.once('exit', r); st.kill('SIGKILL'); });
  const spot = async () => (await fetch(B + '/api/spot')).json();
  writeFileSync(join(data, 'spots.json'), JSON.stringify([{ id: 'bluebelt01', kind: 'sponsor', on: true, title: 'Blue Belt', link: 'https://mohave.wtf/ninja', rate: 0, max: 0 }, { id: 'adsterra01', kind: 'code', on: true, code: 'old', size: '320x50', rate: 0, max: 0 }])); writeFileSync(join(data, 'shipped-ads.json'), '["adsterra01"]'); // a station that has the first banner
  try {
    await up(); assert.ok(!readFileSync(join(data, 'spots.json'), 'utf8').includes('adsterra01')); let s = await spot(); assert.deepEqual([s.id, s.w, s.h, s.paid], ['adsterra02', 320, 50, true]);
    const html = await new Promise(ok => http.get({ port: 8740, path: '/frame?id=adsterra02', headers: { host: 'spot.x' } }, r => { let b = ''; r.on('data', c => b += c).on('end', () => ok(b)); })); assert.match(html, /563c0b8e3c2ea275da7a669e92fac87f/); assert.match(html, /<\/script><\/body>/);
    await down(); const f = join(data, 'spots.json'); writeFileSync(f, JSON.stringify(JSON.parse(readFileSync(f)).filter(x => x.id !== 'adsterra02'))); await up(); assert.equal((await spot()).id, 'bluebelt01');
  } finally { await down(); }
});

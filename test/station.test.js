// Runs the whole station against stand-in ElevenLabs, script AI, YouTube counts and a YouTube receiver.
import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process'; import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, statSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { fileURLToPath } from 'node:url';
const fx = f => fileURLToPath(new URL('./fx/' + f, import.meta.url)), wait = ms => new Promise(r => setTimeout(r, ms));
test('whole station', { timeout: 150000 }, async t => {
  const seen = { voice: [], ai: [] }; let aiText = f => `It's ${f.time} with ${f.listeners.map(x => x.count + ' on ' + x.name).join(', ')}.`;
  const fake = http.createServer(async (q, r) => { let b = ''; for await (const c of q) b += c;
    if (q.url.startsWith('/v1/text-to-speech/')) { (/Mic check/.test(b) ? [] : seen.voice).push({ key: q.headers['xi-api-key'], ...JSON.parse(b) }); r.setHeader('content-type', 'audio/mpeg'); return r.end(readFileSync(fx('voice.mp3'))); }
    r.setHeader('content-type', 'application/json');
    if (q.url === '/v1/messages') { const f = JSON.parse(JSON.parse(b).messages[0].content); seen.ai.push(f); return r.end(JSON.stringify({ content: [{ type: 'text', text: aiText(f) }] })); }
    if (q.url.startsWith('/youtube/')) return r.end(JSON.stringify({ items: [{ liveStreamingDetails: { actualStartTime: 'x', concurrentViewers: '5' } }] }));
    r.end(JSON.stringify({ data: { viewers: 34 } })); }).listen(8611);
  const data = mkdtempSync(join(tmpdir(), 'st-')), flv = join(data, 'got.flv'); mkdirSync(join(data, 'song')); for (const i of [1, 2]) copyFileSync(fx(`song ${i}.mp3`), join(data, 'song', `song ${i}.mp3`));
  execFileSync('touch', ['-d', '1 hour ago', join(data, 'song', 'song 1.mp3'), join(data, 'song', 'song 2.mp3')]);
  const yt = spawn('ffmpeg', ['-v', 'error', '-y', '-listen', '1', '-i', 'rtmp://127.0.0.1:8612/live2/secretkey', '-c', 'copy', flv], { stdio: ['pipe', 'ignore', 'inherit'] });
  const env = { ...process.env, PORT: 8610, STATION_DATA: data, DESK_PASSWORD: 'pw', VOICE_BASE: 'http://127.0.0.1:8611', AI_BASE: 'http://127.0.0.1:8611', YT_BASE: 'http://127.0.0.1:8611', KEEP_FREE_GB: '1' };
  const st = spawn('node', [fileURLToPath(new URL('../src/server.js', import.meta.url))], { env, stdio: 'inherit' });
  t.after(() => { st.kill(); fake.close(); fake.closeAllConnections(); yt.kill('SIGKILL'); });
  const B = 'http://127.0.0.1:8610'; for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/now'); break; } catch { await wait(250); } }
  let cookie = ''; const api = async (p, b, h = {}) => { const r = await fetch(B + '/api/' + p, { method: b ? 'POST' : 'GET', headers: { cookie, 'x-station': '1', ...h }, body: b ? JSON.stringify(b) : undefined }); if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; return { s: r.status, j: await r.json() }; };
  assert.equal((await api('state')).s, 401); assert.equal((await api('skip', {})).s, 401); assert.equal((await api('login', { password: 'no' })).s, 401); assert.equal((await api('login', { password: 'pw' })).s, 200);
  assert.equal((await api('skip', {}, { 'x-station': '' })).s, 403);
  // three phones, one of them with two connections
  const ears = []; const listen = async id => { const c = new AbortController(); const r = await fetch(`${B}/stream?l=${id}`, { signal: c.signal }); const e = { c, chunks: [], t0: Date.now() }; (async () => { try { for await (const x of r.body) e.chunks.push(x); } catch {} })(); ears.push(e); return e; };
  await listen('phone-aaaa'); await listen('phone-aaaa'); await listen('phone-bbbb'); const c3 = await listen('phone-cccc'); await wait(300);
  assert.equal((await api('now')).j.listeners, 3); c3.c.abort(); await wait(300); assert.equal((await api('now')).j.listeners, 2);
  const r = await api('settings', { voiceKey: 'vk', voiceId: 'v1', aiKey: 'ak', siteName: 'our website', sites: [{ name: 'YouTube', kind: 'youtube', send: true, server: 'rtmp://127.0.0.1:8612/live2', streamKey: 'secretkey', video: 'abcdefghijk', countKey: 'g' }, { name: 'Potato', kind: 'other', countUrl: 'http://127.0.0.1:8611/potato', countPath: 'data.viewers' }] });
  assert.equal(r.s, 200); assert.ok(!/vk|"ak"|secretkey/.test(JSON.stringify(r.j)), 'keys never come back'); assert.equal(r.j.sites[0].streamKey, true);
  await api('settings', { sites: r.j.sites, voiceKey: true }); assert.equal((await api('settings', {})).j.sites[0].streamKey, true, 'saving again keeps keys');
  await wait(2500); assert.equal((await api('now')).j.listeners, 41);
  assert.equal((await api('talk', {})).s, 200); assert.match(seen.voice[0].text, /2 on our website, 5 on YouTube, 34 on Potato/); assert.equal(seen.voice[0].key, 'vk'); await wait(8500);
  aiText = () => 'We have 9000 fans.'; assert.equal((await api('talk', {})).s, 200); assert.ok(!seen.voice[1].text.includes('9000')); assert.match(seen.voice[1].text, /34 listeners on Potato/); await wait(1000);
  const up = await fetch(B + '/api/upload?kind=song&name=' + encodeURIComponent('../../evil song.mp3'), { method: 'PUT', headers: { cookie, 'x-station': '1' }, body: readFileSync(fx('song 3.mp3')) }); const uj = await up.json(); assert.equal(uj.name, 'evil song.mp3'); assert.equal(uj.title, 'Test Song 3');
  const bad = await fetch(B + '/api/upload?kind=song&name=x.mp3', { method: 'PUT', headers: { cookie, 'x-station': '1' }, body: 'not sound' }); assert.equal(bad.status, 400);
  const was = (await api('now')).j.title; await api('skip', {}); await wait(3000); assert.notEqual((await api('now')).j.title, was);
  await wait(12000);
  const e = ears[0], secs = (Date.now() - e.t0) / 1000, bytes = Buffer.concat(e.chunks); const { writeFileSync } = await import('node:fs'); const mp3 = join(data, 'got.mp3'); writeFileSync(mp3, bytes);
  const got = bytes.length * 8 / 192000; assert.ok(got > secs - 2.5 && got < secs + 6, `stream keeps pace ${got} vs ${secs}`);
  const chk = execFileSync('bash', ['-c', `ffmpeg -v info -i ${mp3} -af silencedetect=n=-45dB:d=0.4 -f null - 2>&1 | grep -c silence_start || true`]).toString().trim(); assert.ok(Number(chk) <= 1, 'gaps ' + chk);
  const stt = (await api('state')).j; assert.equal(stt.feeds[0].status, 'sending', JSON.stringify(stt.feeds)); assert.ok(!JSON.stringify(stt).includes('secretkey'));
  console.log('station', execFileSync('bash', ['-c', `ps -o rss=,time=,etime=,args= --ppid ${st.pid} | cut -c1-90; ps -o rss=,time=,etime= -p ${st.pid}`]).toString());
  yt.stdin.write('q'); await wait(1500); const pr = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,duration', '-show_entries', 'format=duration', '-of', 'json', flv])); console.log(JSON.stringify(pr)); assert.deepEqual(pr.streams.map(s => s.codec_name).sort(), ['aac', 'h264']); assert.ok(Number(pr.format.duration) > 15);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', '10', '-i', flv, '-frames:v', '1', '/tmp/yt.png']); console.log('problems', JSON.stringify(stt.problems));
  for (const x of ears) x.c.abort();
});

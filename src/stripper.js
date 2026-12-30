// PURPLE EDIT: takes the vocals off songs in the garbage disposal, one at a time, in the background. Uses Demucs, which Smash Bender already put on this server.
import { promises as fs, existsSync, mkdirSync, writeFileSync, utimesSync } from 'node:fs'; import { spawn } from 'node:child_process'; import { join, basename } from 'node:path';
const DATA = process.env.STATION_DATA || '/var/lib/station', DIR = join(DATA, 'disposal'), JOBS = join(DIR, '.jobs'), PY = process.env.DEMUCS_PY || '/opt/smash-bender/venv/bin/python', TMP = join(DIR, '.strip'); mkdirSync(JOBS, { recursive: true });
const run = (c, a, ms) => new Promise((ok, no) => { const p = spawn(c, a, { stdio: ['ignore', 'ignore', 'pipe'] }); let e = ''; const t = setTimeout(() => p.kill('SIGKILL'), ms); p.stderr.on('data', d => { e = (e + d).slice(-1500); }); p.on('error', x => { clearTimeout(t); no(x); }); p.on('close', n => { clearTimeout(t); n ? no(new Error(e.trim().split('\n').pop() || 'stopped')) : ok(); }); });
async function one(j) {
  const src = join(DIR, basename(j.name)), out = join(JOBS, j.k + '.mp3'), wav = join(TMP, 'in.wav'); await fs.rm(TMP, { recursive: true, force: true }); await fs.mkdir(TMP); let r;
  try { await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', 'file:' + src, '-map', '0:a:0', '-ac', '2', '-ar', '44100', wav], 3e5); await run(PY, ['-m', 'demucs', '--two-stems', 'vocals', '-n', 'htdemucs', '--segment', '7', '-j', '1', '-o', TMP, wav], 36e5); const cut = join(TMP, 'htdemucs', 'in', 'no_vocals.wav'); await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', cut, '-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3', out], 3e5); r = { ok: true, file: j.k + '.mp3' }; } catch (e) { console.error(j.name + ': ' + e.message); r = { ok: false }; }
  await fs.rm(TMP, { recursive: true, force: true }); if (!existsSync(join(JOBS, j.k + '.json'))) { await fs.rm(out, { force: true }); return; } // called off while it ran
  await fs.writeFile(join(JOBS, j.k + '.done.tmp'), JSON.stringify(r)); await fs.rename(join(JOBS, j.k + '.done.tmp'), join(JOBS, j.k + '.done')); await fs.rm(join(JOBS, j.k + '.json'), { force: true });
}
for (;;) {
  const beat = join(JOBS, '.beat'); writeFileSync(beat, ''); const t = setInterval(() => { const n = new Date(); try { utimesSync(beat, n, n); } catch {} }, 20000);
  const list = []; for (const f of await fs.readdir(JOBS)) if (f.endsWith('.json')) try { list.push(JSON.parse(await fs.readFile(join(JOBS, f), 'utf8'))); } catch {} list.sort((a, b) => a.at - b.at); if (list[0]) await one(list[0]); clearInterval(t); if (!list[0]) await new Promise(r => setTimeout(r, Number(process.env.STRIP_WAIT || 10000)));
}

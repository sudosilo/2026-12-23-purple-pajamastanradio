// ORANGE PHONE EDIT: puts finished layer zips on the station from the back end, using the station's own cutter
import { promises as fs, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
const [app, data, list] = process.argv.slice(2), here = join(list, '..'), jobs = readFileSync(list, 'utf8').split(/\r?\n/).filter(Boolean), sleep = ms => new Promise(r => setTimeout(r, ms));
// the station's own cutter stops at 30 minutes, so this uses a copy of it that allows an hour. The station's file is not changed.
const own = readFileSync(join(app, 'src/stems.js'), 'utf8'), long = own.replace("'-t', '1800'", "'-t', '3600'"); if (long === own && own.includes("'1800'")) throw new Error('The cutter changed, nothing was done');
const copy = join(here, '.cutter-' + process.pid + '.mjs'); await fs.writeFile(copy, long);
const { Stems } = await import(copy), tag = x => x, read = (f, d) => existsSync(join(data, f)) ? JSON.parse(readFileSync(join(data, f), 'utf8')) : d;
const work = join(data, 'layers-work'), made = {}; await fs.rm(work, { recursive: true, force: true }); mkdirSync(work);
const lib = read('library.json', {}), box = {}, st = new Stems(work, (f, d) => box[f] ?? d, (f, v) => { box[f] = v; }, tag, m => console.log('PROBLEM ' + m));
try {
  for (const job of jobs) {
    const [title, name, md5] = job.split('='), zip = join(here, name), song = Object.values(lib).find(x => x.kind === 'song' && x.title === title); if (!song) { console.log('NOT ON STATION ' + title); continue; }
    if (read('stems.json', {})[song.id]) { console.log('LAYERS ALREADY ON ' + title); continue; }
    if (execFileSync('md5sum', [zip]).toString().slice(0, 32) !== md5) { console.log('DAMAGED ' + name); continue; }
    const batch = 'layers' + String(Object.keys(made).length + 1).padStart(6, '0'), box1 = st.inbox(batch); await fs.copyFile(zip, join(box1, '0~all.zip')); console.log('CUTTING ' + title); st.start(song.id, { title, seconds: song.seconds }, batch);
    while (st.state(song.id).working) await sleep(300); const s = st.state(song.id); if (s.error || !st.has(song.id)) { console.log('FAILED ' + title + ' ' + s.error); continue; }
    made[song.id] = st.have[song.id]; console.log('CUT ' + title + ': ' + s.names.join(', ') + (s.note ? ' NOTE ' + s.note : ''));
  }
  if (!Object.keys(made).length) { console.log('NOTHING CHANGED'); process.exitCode = 1; }
  else {
    const svc = a => execFileSync('systemctl', [a, 'station']); svc('stop');
    try {
      const f = join(data, 'stems.json'), all = read('stems.json', {}), old = []; if (existsSync(f)) await fs.copyFile(f, f + '.before-layers'); mkdirSync(join(data, 'stems'), { recursive: true });
      for (const [id, h] of Object.entries(made)) { await fs.rename(join(work, 'stems', h.dir), join(data, 'stems', h.dir)); if (all[id]) old.push(all[id].dir); all[id] = h; }
      await fs.writeFile(f + '.new', JSON.stringify(all, null, 2)); await fs.rename(f + '.new', f); for (const d of old) if (/^[0-9a-f]{16}$/.test(d)) await fs.rm(join(data, 'stems', d), { recursive: true, force: true });
      execFileSync('chown', ['-R', 'station:station', join(data, 'stems'), f]);
    } finally { svc('start'); } console.log('LAYERS ON');
  }
} finally { await fs.rm(work, { recursive: true, force: true }); await fs.rm(copy, { force: true }); }

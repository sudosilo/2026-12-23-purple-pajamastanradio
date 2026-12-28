// PURPLE EDIT: songs in layers. A song's stems are cut into short pieces, so a phone can load a few seconds of every layer at a time.
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { promises as fs, appendFileSync, readFileSync, createReadStream, createWriteStream, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { createInflateRaw } from 'node:zlib';
import { join, basename, extname } from 'node:path';
export const LEN = 6, PAD = 0.1; // each piece is six seconds, with a tenth of a second spare at both ends for a clean join
const RATE = 44100, MOST = 16, bad = (m, code = 400) => Object.assign(new Error(m), { code }), SOUND = new Set(['.mp3', '.wav', '.m4a', '.flac', '.ogg', '.opus', '.aac']);
const ff = a => new Promise((ok, no) => { const p = spawn('nice', ['-n', '12', 'ffmpeg', '-nostdin', '-v', 'error', '-y', ...a], { stdio: ['ignore', 'ignore', 'pipe'] }); let e = ''; p.stderr.on('data', d => { if (e.length < 2000) e += d; }); p.on('error', no); p.on('close', c => c ? no(new Error('That layer would not open as sound')) : ok()); });
const plain = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// "4 Bass.wav" and "My Song (Bass).mp3" both come out as Bass. A full mix in the same folder comes out empty and is left out.
export function layerName(file, title) {
  let n = basename(file, extname(file)).replace(/_/g, ' ').trim(); const p = /[([]([^()[\]]+)[)\]]\s*(\d*)$/.exec(n); if (p && !/^\d+$/.test(p[1])) n = (p[1] + ' ' + p[2]).trim();
  n = n.replace(/^\d+\s*[-.]?\s*(?=\D)/, ''); const t = plain(title), low = plain(n); if (!low || low === t) return '';
  if (t && low.startsWith(t + ' ')) { const cut = n.toLowerCase().indexOf(title.toLowerCase()) === 0 ? n.slice(title.length) : low.slice(t.length); n = cut.replace(/^[\s\-.]+/, '').replace(/^\d+\s*[-.]?\s*(?=\D)/, ''); }
  if (/^(master|mix|full mix|full song|mixdown|original)$/.test(plain(n))) return ''; n = n.replace(/[^\p{L}\p{N} &'\/-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40); return n && n[0].toUpperCase() + n.slice(1);
}

// Opens a zip without any outside program.
export async function unzip(file, dir) {
  const h = await fs.open(file), out = []; try {
    const size = (await h.stat()).size, n = Math.min(size, 65557), end = Buffer.alloc(n); await h.read(end, 0, n, size - n); const e = end.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])); if (e < 0) throw bad('That zip is broken or did not finish');
    const cs = end.readUInt32LE(e + 12), co = end.readUInt32LE(e + 16); if (co === 0xffffffff || co + cs > size || cs > 5e6) throw bad('That zip is a kind I cannot open'); const d = Buffer.alloc(cs); await h.read(d, 0, cs, co);
    for (let i = 0, k = 0; i + 46 <= cs && d.readUInt32LE(i) === 0x02014b50; k++) {
      const how = d.readUInt16LE(i + 10), flag = d.readUInt16LE(i + 8), packed = d.readUInt32LE(i + 20), real = d.readUInt32LE(i + 24), a = d.readUInt16LE(i + 28), b = d.readUInt16LE(i + 30), c = d.readUInt16LE(i + 32), at = d.readUInt32LE(i + 42), name = d.toString('utf8', i + 46, i + 46 + a); i += 46 + a + b + c;
      if (name.endsWith('/') || /(^|\/)(__MACOSX|\.)/.test(name) || !SOUND.has(extname(name).toLowerCase()) || !packed) continue;
      if (flag & 1) throw bad('That zip has a password on it'); if (![0, 8].includes(how) || real > 1.5e9 || at + 30 > size) throw bad('That zip is a kind I cannot open'); if (out.length >= 40) throw bad('That zip has too many files in it');
      const l = Buffer.alloc(30); await h.read(l, 0, 30, at); const from = at + 30 + l.readUInt16LE(26) + l.readUInt16LE(28), to = join(dir, k + extname(name).toLowerCase()); let sum = 0;
      const cap = new Transform({ transform(x, _, cb) { sum += x.length; cb(sum > real + 10 ? bad('That zip is broken or did not finish') : null, x); } });
      await pipeline([createReadStream(file, { start: from, end: from + packed - 1 }), ...(how ? [createInflateRaw()] : []), cap, createWriteStream(to)]).catch(x => { throw x.code === 400 ? x : bad('That zip is broken or did not finish'); }); out.push({ path: to, name: basename(name) });
    }
  } finally { await h.close(); } return out;
}

const RANGE = { level: [0, 200, 100], pitch: [-6, 6, 0], bass: [-12, 12, 0], treble: [-12, 12, 0] };
export class Stems {
  constructor(dir, load, save, tag, problem) {
    this.dir = join(dir, 'stems'); mkdirSync(this.dir, { recursive: true }); for (const f of readdirSync(this.dir)) if (f.startsWith('.')) rmSync(join(this.dir, f), { recursive: true, force: true }); // half finished uploads from before a restart
    Object.assign(this, { save, tag, problem, have: load('stems.json', {}), done: load('stemsdone.json', {}), jobs: new Map(), line: Promise.resolve(), file: join(dir, 'mixes.jsonl'), log: new Map(), people: new Map(), pace: new Map() });
    try { for (const l of readFileSync(this.file, 'utf8').split('\n')) { try { const r = JSON.parse(l); if (r.id && r.w && r.s) this.take(r); } catch {} } } catch {}
  }
  has(id) { return !!this.have[id]; }
  list(id) { const h = this.have[id]; return h && { len: LEN, pad: PAD, seconds: h.seconds, stems: h.stems.map(s => ({ k: s.k, name: s.name, has: s.has })) }; }
  piece(id, k, n) { const h = this.have[id], s = h?.stems.find(x => x.k === k); return s && s.has[n] ? join(this.dir, h.dir, `${k}-${n}.mp3`) : null; }
  inbox(batch) { if (!/^[a-z0-9]{10,24}$/.test(batch || '')) throw bad('That upload did not read right'); const d = join(this.dir, '.in-' + batch); mkdirSync(d, { recursive: true }); return d; }
  job(id) { return this.jobs.get(id) || null; }
  state(id) { const h = this.have[id], j = this.jobs.get(id); return { names: h?.stems.map(s => s.name) || [], note: h?.note || '', working: j && !j.error ? j.say : '', error: j?.error || '' }; }
  // Pieces get cut one song at a time, in the background, so the music never waits on it.
  start(id, song, batch) {
    const inbox = this.inbox(batch); if (!readdirSync(inbox).length) throw bad('No files came through'); if (this.jobs.get(id) && !this.jobs.get(id).error) throw bad('Still working on that song', 409); const j = { say: 'Waiting its turn', error: '' }; this.jobs.set(id, j);
    this.line = this.line.then(() => this.build(id, song, inbox, j)).then(() => this.jobs.delete(id), e => { j.error = e.code === 400 ? e.message : 'The layers would not cut'; if (e.code !== 400) this.problem('Stems: ' + e.message); }).finally(() => fs.rm(inbox, { recursive: true, force: true }));
  }
  async build(id, song, inbox, j) {
    j.say = 'Opening the files'; let files = [];
    for (const f of (await fs.readdir(inbox)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) { const p = join(inbox, f), name = f.replace(/^\d+~/, ''); if (extname(f).toLowerCase() === '.zip') { const d = join(inbox, '.' + randomBytes(4).toString('hex')); await fs.mkdir(d); files.push(...await unzip(p, d)); await fs.rm(p); } else files.push({ path: p, name }); }
    files = files.map(f => ({ ...f, layer: layerName(f.name, song.title) })).filter(f => f.layer).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })); if (!files.length) throw bad('No layers in there, only a full mix or files that are not sound'); if (files.length > MOST) throw bad(`That is ${files.length} layers. ${MOST} is the most`);
    const dir = randomBytes(8).toString('hex'), to = join(this.dir, dir), tmp = join(inbox, 'cut.wav'), stems = [], used = new Set(); let seconds = 0, quiet = 0; await fs.mkdir(to);
    try {
      for (const [i, f] of files.entries()) {
        j.say = `Cutting ${f.layer}, ${i + 1} of ${files.length}`;
        await ff(['-i', 'file:' + f.path, '-map', '0:a:0', '-af', `aresample=${RATE},adelay=${PAD * 1000}:all=1`, '-ac', '2', '-t', '1800', '-c:a', 'pcm_s16le', '-fflags', '+bitexact', '-f', 'wav', tmp]); await fs.rm(f.path, { force: true });
        const h = await fs.open(tmp), has = []; let long; try { const total = (await h.stat()).size - 44, step = LEN * RATE * 4, buf = Buffer.alloc(step); long = total / 4 / RATE - PAD; for (let n = 0; n * LEN < long; n++) { const { bytesRead } = await h.read(buf, 0, step, 44 + n * step); let top = 0; for (let q = 0; q + 1 < bytesRead; q += 2) { const v = Math.abs(buf.readInt16LE(q)); if (v > top) top = v; } has.push(top > 40 ? 1 : 0); } } finally { await h.close(); }
        if (!has.some(Boolean)) { quiet++; continue; } // an empty layer is no use to anyone
        let name = f.layer; for (let n = 2; used.has(name.toLowerCase()); n++) name = f.layer + ' ' + n; used.add(name.toLowerCase()); const k = randomBytes(5).toString('hex'), outs = []; has.forEach((on, n) => { if (on) outs.push(['-ss', String(n * LEN), '-t', String(LEN + PAD * 2), '-c:a', 'libmp3lame', '-b:a', '128k', '-id3v2_version', '0', '-f', 'mp3', join(to, `${k}-${n}.mp3`)]); });
        for (let n = 0; n < outs.length; n += 30) await ff(['-i', tmp, ...outs.slice(n, n + 30).flat()]); stems.push({ k, name, has }); seconds = Math.max(seconds, long);
      }
      if (!stems.length) throw bad('Every layer in there was silent');
    } catch (e) { await fs.rm(to, { recursive: true, force: true }); throw e; }
    const off = Math.round(seconds - song.seconds), old = this.have[id]; this.have[id] = { dir, seconds, stems, at: Date.now(), note: Math.abs(off) > 2 ? `These layers run ${Math.abs(off)} seconds ${off > 0 ? 'longer' : 'shorter'} than the song, so they may not line up with it` : '' }; this.save('stems.json', this.have);
    if (old) this.onDrop?.(old); if (old) setTimeout(() => fs.rm(join(this.dir, old.dir), { recursive: true, force: true }), 6e4).unref(); // someone may be mid song
  }
  async drop(id) { const h = this.have[id]; this.jobs.delete(id); if (!h) return; this.onDrop?.(h); delete this.have[id]; this.save('stems.json', this.have); await fs.rm(join(this.dir, h.dir), { recursive: true, force: true }); }

  /* ---------- what listeners change ---------- */
  take(r) { const k = r.id + '\n' + r.n.toLowerCase(); if (!this.log.has(k)) this.log.set(k, new Map()); this.log.get(k).set(r.w, r); if (!this.people.has(r.w)) this.people.set(r.w, this.people.size + 1); }
  add(who, id, k, set) {
    const s = this.have[id]?.stems.find(x => x.k === k); if (!s) throw bad('That layer is gone', 409); const v = {}; for (const [f, [lo, hi, mid]] of Object.entries(RANGE)) { const x = Number(set?.[f] ?? mid); if (!Number.isFinite(x) || x < lo || x > hi) throw bad('That change did not read right'); v[f] = Math.round(x * 10) / 10; }
    const now = Date.now(), w = createHash('sha256').update('vibe ' + who).digest('base64url').slice(0, 12), last = (this.pace.get(w) || []).filter(t => now - t < 60000); if (last.length >= 60) throw bad('Easy on the sliders', 429); if (this.pace.size > 5000) this.pace.clear(); last.push(now); this.pace.set(w, last);
    const r = { t: now, w, id, n: s.name, s: v }; this.take(r); appendFileSync(this.file, JSON.stringify(r) + '\n');
  }
  settle(id, name) { this.done[id + '\n' + String(name).toLowerCase()] = Date.now(); this.save('stemsdone.json', this.done); }
  // One vote per person per layer, their latest. A layer put back to normal is a vote for leaving it alone.
  fixes(byId) {
    const out = []; for (const [k, m] of this.log) { const [id] = k.split('\n'), x = byId(id), v = [...m.values()].filter(r => r.t > (this.done[k] || 0)); if (!x || !v.length) continue;
      const wants = []; for (const [f, [, , mid]] of Object.entries(RANGE)) { const all = v.map(r => r.s[f] - mid), up = all.filter(a => a > 0), down = all.filter(a => a < 0), side = up.length >= down.length ? up : down; if (!side.length) continue; wants.push({ what: f, by: Math.round(side.reduce((a, b) => a + b, 0) / side.length * 10) / 10, people: side.length, against: (side === up ? down : up).length }); }
      if (wants.length) out.push({ id, title: x.title, layer: v[0].n, tried: v.length, last: Math.max(...v.map(r => r.t)), wants: wants.sort((a, b) => b.people - a.people) }); }
    return out.sort((a, b) => b.wants[0].people - a.wants[0].people || b.last - a.last).slice(0, 300);
  }
}

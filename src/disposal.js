// PURPLE EDIT: the garbage disposal. A bucket of unsorted songs that plays only from this server. A downvote takes a song out of the bucket, and nothing is deleted until the owner says so.
import { createHash } from 'node:crypto'; import { promises as fs, mkdirSync, createReadStream, createWriteStream, existsSync, renameSync, appendFileSync, writeFileSync } from 'node:fs'; import { execFile } from 'node:child_process'; import { join, extname, basename } from 'node:path';
const EXT = new Set(['.mp3', '.wav', '.m4a', '.flac', '.ogg', '.opus', '.aac']), MIME = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.aac': 'audio/aac' };
export const LIMIT = Number(process.env.DISPOSAL_GB || 9) * 1e9; const LONGEST = 15 * 60;
const bad = (m, code = 400) => Object.assign(new Error(m), { code }), kOf = n => createHash('sha256').update('disposal ' + n).digest('base64url').replace(/[-_]/g, 'x').slice(0, 14);
const probe = f => new Promise((ok, no) => execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:format_tags=title:stream=codec_type', '-of', 'json', 'file:' + f], { timeout: 30000 }, (e, out) => { try { const j = JSON.parse(out); if (e || !j.streams?.some(s => s.codec_type === 'audio')) throw 0; ok({ seconds: Number(j.format.duration) || 0, title: String(j.format.tags?.title || j.format.tags?.TITLE || '').trim().slice(0, 150) }); } catch { no(bad('That file would not open as sound')); } }));
export class Disposal {
  // o: load, save, clean(name), free(), keepFree, promote(path, name, title), canStrip()
  constructor(dir, o) { Object.assign(this, o); this.root = dir; this.dir = join(dir, 'disposal'); this.jobs = join(this.dir, '.jobs'); mkdirSync(this.jobs, { recursive: true }); this.all = this.load('disposal.json', {}); this.votes = join(dir, 'disposal-votes.jsonl'); this.pace = new Map(); this.busy = false; }
  keep() { clearTimeout(this.t); this.t = setTimeout(() => this.save('disposal.json', this.all), 300); }
  flush() { clearTimeout(this.t); this.save('disposal.json', this.all); }
  get(k) { const x = Object.hasOwn(this.all, String(k)) && this.all[k]; if (!x) throw bad('That song is gone', 404); return x; }
  path(x) { return join(this.dir, x.name); }
  bytes() { return Object.values(this.all).reduce((s, x) => s + x.size, 0); }
  async add(name) { const p = join(this.dir, name), st = await fs.stat(p), i = await probe(p), k = kOf(name); this.all[k] = { k, name, size: st.size, title: i.title || basename(name, extname(name)).replace(/_+/g, ' ').trim(), seconds: i.seconds, pile: 'in', added: Date.now(), by: {}, plays: 0 }; this.keep(); return this.all[k]; }
  // Finds songs copied straight into the folder, and picks up what the stripper finished.
  async scan() {
    if (this.busy) return; this.busy = true; try {
      const here = new Set(); for (const f of await fs.readdir(this.dir)) { if (f.startsWith('.') || !EXT.has(extname(f).toLowerCase())) continue; here.add(kOf(f)); if (this.all[kOf(f)]) continue; const st = await fs.stat(join(this.dir, f)).catch(() => null); if (!st || Date.now() - st.mtimeMs < 5000) continue; await this.add(f).catch(() => { this.all[kOf(f)] = { k: kOf(f), name: f, size: st.size, title: f, seconds: 0, pile: 'trash', note: 'Would not open as sound', added: Date.now(), by: {}, plays: 0 }; this.keep(); }); }
      for (const k of Object.keys(this.all)) if (!here.has(k)) { delete this.all[k]; this.keep(); }
      for (const f of await fs.readdir(this.jobs)) if (f.endsWith('.done')) { const k = f.slice(0, -5); let r = {}; try { r = JSON.parse(await fs.readFile(join(this.jobs, f), 'utf8')); } catch {} await fs.rm(join(this.jobs, f), { force: true }); await this.stripped(k, r); }
      for (const x of Object.values(this.all)) if (x.pile === 'strip' && !existsSync(join(this.jobs, x.k + '.json')) && !existsSync(join(this.jobs, x.k + '.done'))) this.ask(x);
    } finally { this.busy = false; }
  }
  ask(x) { const f = join(this.jobs, x.k + '.json'); writeFileSync(f + '.tmp', JSON.stringify({ k: x.k, name: x.name, at: x.asked || Date.now() })); renameSync(f + '.tmp', f); }
  async stripped(k, r) {
    const x = this.all[k]; if (!x || x.pile !== 'strip') { if (r.file) await fs.rm(join(this.jobs, basename(r.file)), { force: true }); return; }
    if (!r.ok || !r.file) { x.pile = 'trash'; x.note = 'The vocals would not come off'; this.keep(); return; }
    let name = basename(x.name, extname(x.name)) + ' no vocals.mp3'; for (let i = 2; existsSync(join(this.dir, name)); i++) name = `${basename(x.name, extname(x.name))} no vocals ${i}.mp3`; await fs.rename(join(this.jobs, basename(r.file)), join(this.dir, name)); const n = await this.add(name); n.title = x.title + ', no vocals'; n.from = k; x.pile = 'done'; x.note = 'The version with no vocals is in the bucket'; this.keep();
  }
  pick(not) { const a = Object.values(this.all), skip = new Set(not), deal = p => { const all = a.filter(x => x.pile === p), fresh = all.filter(x => !skip.has(x.k)); if (fresh.length) return fresh; const other = all.filter(x => x.k !== not.at(-1)); return other.length ? other : all; }; let c = deal('in'); if (!c.length) c = deal('keep'); const x = c[Math.floor(Math.random() * c.length)]; return { left: a.filter(q => q.pile === 'in').length, song: x ? { k: x.k, title: x.title, seconds: x.seconds, kept: x.pile === 'keep' } : null }; }
  vote(who, k, v, at) {
    if (!/^[\w-]{12,60}$/.test(String(who || '')) || ![1, -1, 0].includes(v)) throw bad('That vote did not read right'); const x = this.get(k), w = createHash('sha256').update('vibe ' + who).digest('base64url').slice(0, 12), now = Date.now(), last = (this.pace.get(w) || []).filter(t => now - t < 60000); if (last.length >= 60) throw bad('Easy on the buttons', 429); if (this.pace.size > 5000) this.pace.clear(); last.push(now); this.pace.set(w, last);
    if (!['in', 'keep', 'trash'].includes(x.pile)) throw bad('That one is already being dealt with', 409); if (v) x.by[w] = v; else delete x.by[w]; const all = Object.values(x.by); if (!x.owner || v) x.pile = all.includes(-1) ? 'trash' : all.includes(1) ? 'keep' : 'in'; if (v) { x.owner = false; delete x.note; }
    appendFileSync(this.votes, JSON.stringify({ t: now, w, k, name: x.name, v, at: Math.max(0, Math.round(Number(at) || 0)) }) + '\n'); this.keep(); return { pile: x.pile };
  }
  async decide(k, what) {
    const x = this.get(k); if (what === 'delete') { await fs.rm(join(this.jobs, k + '.json'), { force: true }); await fs.rm(this.path(x), { force: true }); delete this.all[k]; } else if (what === 'promote') { await this.promote(this.path(x), x.name, x.title); delete this.all[k]; }
    else if (what === 'strip') { if (!this.canStrip()) throw bad('The stripper is not running on this server', 409); if (x.seconds > LONGEST) throw bad('That one is over 15 minutes, too long to strip', 409); x.pile = 'strip'; x.asked = Date.now(); delete x.note; this.ask(x); } else if (['trash', 'keep', 'in'].includes(what)) { if (x.pile === 'strip') await fs.rm(join(this.jobs, k + '.json'), { force: true }); x.pile = what; x.owner = true; if (what === 'in') x.by = {}; delete x.note; } else throw bad('That button did not read right'); this.keep();
  }
  async empty() { let n = 0, b = 0; for (const x of Object.values(this.all)) if (x.pile === 'trash') { b += x.size; n++; await this.decide(x.k, 'delete'); } this.flush(); return { n, bytes: b }; }
  async report() { const a = Object.values(this.all), ups = x => Object.values(x.by).filter(v => v > 0).length, downs = x => Object.values(x.by).filter(v => v < 0).length; return { limit: LIMIT, used: this.bytes(), room: Math.max(0, Math.min(LIMIT - this.bytes(), await this.free() - this.keepFree)), strip: this.canStrip(), songs: a.map(x => ({ k: x.k, title: x.title, name: x.name, seconds: x.seconds, size: x.size, pile: x.pile, note: x.note || '', added: x.added, plays: x.plays, up: ups(x), down: downs(x) })) }; }
  async file(req, res, k) {
    const x = this.get(k), f = this.path(x), st = await fs.stat(f), type = MIME[extname(x.name).toLowerCase()], m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); let a = 0, z = st.size - 1; if (m && (m[1] || m[2])) { if (m[1]) { a = +m[1]; if (m[2]) z = Math.min(z, +m[2]); } else a = Math.max(0, st.size - +m[2]); if (a > z) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); } }
    if (!m || a === 0) { x.plays++; this.keep(); } res.writeHead(m ? 206 : 200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': z - a + 1, 'cache-control': 'private, max-age=3600', ...(m ? { 'content-range': `bytes ${a}-${z}/${st.size}` } : {}) }); if (req.method === 'HEAD') return res.end(); const s = createReadStream(f, { start: a, end: z }); s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); s.pipe(res);
  }
  async take(req, raw) {
    let name = this.clean(raw); const e = extname(name), size = Number(req.headers['content-length'] || 0); if (!name || !EXT.has(e.toLowerCase())) throw bad('That is not a sound file I can play'); if (!size) throw bad('Empty file', 411); if (size > 300e6) throw bad('That file is over 300 MB', 413); if (this.bytes() + size > LIMIT) throw bad('The bucket is full. Empty the trash first', 507); if (await this.free() - size < this.keepFree) throw bad('The server is down to the space saved for other projects', 507);
    const same = Object.values(this.all).find(x => x.name === name && x.size === size); if (same) { req.resume(); return { already: true }; } const b = basename(name, e); for (let i = 2; existsSync(join(this.dir, name)); i++) name = `${b} ${i}${e}`; const tmp = join(this.dir, '.' + kOf(name + Date.now()) + '.part');
    try { await new Promise((ok, no) => { const w = createWriteStream(tmp); req.on('aborted', () => { w.destroy(); no(bad('The upload stopped partway')); }); req.on('error', no); w.on('error', no); w.on('finish', ok); req.pipe(w); }); await probe(tmp); await fs.rename(tmp, join(this.dir, name)); await this.add(name); return { ok: true }; } catch (x) { await fs.rm(tmp, { force: true }); throw x; }
  }
}

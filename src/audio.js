// Sound tools: decoding, loudness, and the mixer that never stops.
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';

export const RATE = 44100, FRAME = 4, BLOCK = 4410; // 100 ms of 16-bit stereo
const LOOKAHEAD = RATE * FRAME * 25;

export function run(cmd, args, input) {
  return new Promise((ok, bad) => {
    const p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = []; let err = '';
    p.stdout.on('data', d => out.push(d));
    p.stderr.on('data', d => { err = (err + d).slice(-8000); });
    p.on('error', bad);
    p.stdin.on('error', () => {});
    p.on('close', c => c === 0 ? ok({ out: Buffer.concat(out), err }) : bad(new Error(`${cmd} failed: ${err.slice(-300)}`)));
    p.stdin.end(input);
  });
}

export async function inspect(file) {
  const probe = JSON.parse((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:format_tags=title:stream=codec_type', '-of', 'json', 'file:' + file])).out);
  if (!probe.streams?.some(s => s.codec_type === 'audio')) throw new Error('No sound in that file');
  const { err } = await run('nice', ['-n', '10', 'ffmpeg', '-hide_banner', '-nostats', '-i', 'file:' + file, '-map', '0:a:0', '-af', 'ebur128=framelog=quiet', '-f', 'null', '-']);
  const m = [...err.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop();
  const loud = m ? Number(m[1]) : -16;
  return { seconds: Number(probe.format.duration) || 0, title: (probe.format.tags?.title || probe.format.tags?.TITLE || '').trim(),
    gain: loud < -60 ? 1 : 10 ** (Math.max(-12, Math.min(12, -16 - loud)) / 20) };
}

// Short speech is decoded whole, levelled, and kept in memory.
export async function decodeVoice(src) {
  const isBuf = Buffer.isBuffer(src);
  const { out } = await run('ffmpeg', ['-v', 'error', '-i', isBuf ? 'pipe:0' : 'file:' + src, '-map', '0:a:0', '-t', '120',
    '-af', 'loudnorm=I=-14:TP=-2:LRA=7', '-f', 's16le', '-ac', '2', '-ar', String(RATE), '-'], isBuf ? src : undefined);
  if (out.length < RATE * FRAME * 0.2) throw new Error('Voice clip is empty');
  return out;
}

class Deck {
  constructor(item) {
    this.item = item; this.q = []; this.size = 0; this.off = 0; this.played = 0; this.done = false;
    this.fadeOut = 0; this.fadeLen = 0; this.env = 1; this.envTo = 1;
    this.p = spawn('ffmpeg', ['-v', 'error', '-i', 'file:' + item.path, '-map', '0:a:0', '-f', 's16le', '-ac', '2', '-ar', String(RATE), '-'], { stdio: ['ignore', 'pipe', 'ignore'] });
    this.p.stdout.on('data', d => { if (this.done) return; this.q.push(d); this.size += d.length; if (this.size > LOOKAHEAD) this.p.stdout.pause(); });
    this.p.stdout.on('end', () => this.finish());
    this.p.on('error', () => this.finish());
  }
  get left() { return Math.floor((this.size) / FRAME); }
  finish() {
    if (this.done) return;
    let b = Buffer.concat(this.q); b = b.subarray(this.off); let n = Math.floor(b.length / FRAME) * FRAME;
    // Dead air at the end of a song is cut so the next one lands on time.
    while (n >= FRAME && Math.abs(b.readInt16LE(n - 4)) < 60 && Math.abs(b.readInt16LE(n - 2)) < 60) n -= FRAME;
    this.q = n ? [b.subarray(0, n)] : []; this.off = 0; this.size = n; this.done = true;
  }
  cut(frames) {
    if (!this.done) { this.finish(); this.p.stdout.destroy(); this.p.kill('SIGKILL'); }
    const n = Math.min(this.size, frames * FRAME); const b = Buffer.concat(this.q).subarray(this.off, this.off + n);
    this.q = n ? [b] : []; this.off = 0; this.size = n;
  }
  close() { this.done = true; this.q = []; this.size = 0; this.p.stdout.destroy(); this.p.kill('SIGKILL'); }
  // Adds up to n frames into mix, scaled by gain(i).
  add(mix, n, gain) {
    let i = 0;
    while (i < n && this.size >= FRAME) {
      const h = this.q[0];
      if (h.length - this.off < FRAME) { // a sample split across two chunks
        const rest = h.subarray(this.off); this.q.shift(); this.off = 0;
        if (!this.q.length) { this.q.push(rest); break; }
        this.q[0] = Buffer.concat([rest, this.q[0]]); continue;
      }
      const g = gain(i);
      mix[i * 2] += h.readInt16LE(this.off) * g; mix[i * 2 + 1] += h.readInt16LE(this.off + 2) * g;
      this.off += FRAME; this.size -= FRAME; i++;
      if (this.off >= h.length) { this.q.shift(); this.off = 0; }
    }
    this.played += i;
    if (!this.done && this.size < LOOKAHEAD * 0.8) this.p.stdout.resume();
    return i;
  }
}

/* The mixer. brain supplies:
   next()                      -> item {id,path,kind,title,gain} or null
   junction(current,next)      -> promise of a voice buffer or null (called about 25 s before a song ends)
   breakIn(item, seconds)      -> an ad to play in the middle of this long song, or null. The song picks up where it stopped.
   Events: back(item) when the song returns, and block(Buffer), start(item), end(item), voice(bool), dry(item) */
export class Mixer extends EventEmitter {
  constructor(brain, opts = {}) {
    super(); this.brain = brain; this.o = { crossfade: 3, duck: 0.2, ...opts };
    this.a = null; this.b = null; this.old = []; this.voice = null; this.pending = null; this.level = 1;
    this.hold = null; this.cutIn = null; this.asked = false; this.frames = 0; this.fails = 0; this.retryAt = 0;
  }
  start() { this.t0 = performance.now(); this.made = 0; this.timer = setInterval(() => this.catchUp(), 40); }
  stop() { clearInterval(this.timer); [this.a, this.b, this.hold, this.cutIn, ...this.old].forEach(d => d?.close()); this.a = this.b = this.hold = this.cutIn = null; this.old = []; }
  catchUp() {
    const due = (performance.now() - this.t0) / 100;
    if (due - this.made > 50) this.made = due - 1; // the machine slept; do not race to catch up
    while (this.made < due) { this.emit('block', this.block()); this.made++; }
  }
  get current() { return this.a?.item || null; }
  get position() { return (this.a?.played || 0) / RATE; }
  say(pcm) { this.pending = { pcm, now: true }; }
  get talking() { return !!(this.voice || this.pending); }
  skip() { if (!this.a) return; if (this.cutIn) { this.cutIn.close(); this.cutIn = null; this.a.envTo = 1; } if (!this.hold) this.prepare(); this.a.cut(RATE * 1.5); }
  prepare() {
    if (this.b) return;
    const it = this.brain.next(); if (!it) return;
    this.b = new Deck(it);
    if (this.a?.item.kind === 'song' && !this.asked) {
      this.asked = true;
      Promise.resolve(this.brain.junction(this.a.item, it)).then(pcm => { if (pcm && !this.pending) this.pending = { pcm, now: false }; }).catch(() => {});
    }
  }
  // BLUE PHONE EDIT: ad breaks inside long mixes
  midSong() {
    const a = this.a;
    if (this.hold) { // the ad is on
      if (!a.done || a.left > 0.15 * RATE) return;
      if (a.played < RATE / 2 && !a.left) this.emit('dry', a.item);
      a.fadeLen = a.fadeOut = Math.max(1, a.left); this.old.push(a); this.emit('end', a.item);
      this.a = this.hold; this.hold = null; this.a.envTo = 1; this.emit('back', this.a.item); return;
    }
    if (a.item.kind !== 'song' || a.done || this.b) { if (this.cutIn) { this.cutIn.close(); this.cutIn = null; a.envTo = 1; } return; }
    if (!this.cutIn) { if (this.voice || this.pending) return; const it = this.brain.breakIn?.(a.item, a.played / RATE); if (it) this.cutIn = new Deck(it); return; }
    if (this.cutIn.done && !this.cutIn.left) { this.emit('dry', this.cutIn.item); this.cutIn = null; a.envTo = 1; return; }
    if (this.voice || !(this.cutIn.left > RATE || this.cutIn.done)) return;
    a.envTo = 0; if (a.env > 0) return;
    this.hold = a; this.a = this.cutIn; this.cutIn = null; this.emit('start', this.a.item);
  }
  swap() {
    if (this.a) { const x = this.a; x.fadeLen = x.fadeOut = Math.max(1, x.left); this.old.push(x); this.emit('end', x.item); }
    this.a = this.b; this.b = null; this.asked = false; this.emit('start', this.a.item);
  }
  block() {
    const mix = new Float32Array(BLOCK * 2), o = this.o;
    this.frames += BLOCK;
    if (!this.a) {
      if (!this.b && this.frames >= this.retryAt) { this.prepare(); this.retryAt = this.frames + RATE; }
      if (this.b && (this.b.left > RATE || this.b.done)) this.swap();
    }
    if (this.a) this.midSong();
    if (this.a && !this.hold) {
      const a = this.a;
      if (a.done) {
        this.prepare();
        const bothSongs = a.item.kind === 'song' && this.b?.item.kind === 'song';
        const lap = (bothSongs ? o.crossfade : 0.15) * RATE;
        const ready = this.b && (this.b.left > RATE || this.b.done);
        if (a.left <= lap && ready) {
          if (a.played < RATE / 2 && !a.left) { this.fails++; this.emit('dry', a.item); } else this.fails = 0;
          this.swap();
          if (this.fails > 5) { this.retryAt = this.frames + RATE * 5; }
        } else if (!a.left && !this.b) { this.emit('end', a.item); this.a = null; }
      }
    }
    // The voice may only come in over a song, never over a commercial.
    if (this.pending && !this.voice && this.a?.item.kind === 'song') {
      const secs = this.pending.pcm.length / FRAME / RATE, lead = Math.min(secs * 0.6, 9);
      const nearEnd = this.a.done && this.a.left / RATE <= lead + o.crossfade;
      const nextIsAd = this.b && this.b.item.kind !== 'song';
      const adTime = this.a.done && this.a.left / RATE <= secs + 1.8;
      const early = !this.asked; // the song already changed while the line was being written
      if (this.pending.now || early || (nextIsAd ? adTime : nearEnd)) { this.voice = { pcm: this.pending.pcm, at: -Math.round(RATE * 0.45) }; this.pending = null; this.emit('voice', true); }
    }
    const ducking = !!this.voice, down = (1 - o.duck) / (RATE * 0.4), up = (1 - o.duck) / (RATE * 1.3);
    const lv = new Float32Array(BLOCK);
    for (let i = 0; i < BLOCK; i++) {
      const on = ducking && this.voice.at + i < this.voice.pcm.length / FRAME - RATE * 0.1;
      this.level = on ? Math.max(o.duck, this.level - down) : Math.min(1, this.level + up);
      lv[i] = this.level;
    }
    if (this.a) { const d = this.a, e0 = d.env, es = (d.envTo > e0 ? 1 : d.envTo < e0 ? -1 : 0) / (RATE * 1.5), ev = i => Math.max(0, Math.min(1, e0 + es * i)); d.env = ev(BLOCK);
      const g = this.a.item.gain ?? 1, p = this.a.played, fi = this.a.item.kind === 'song' ? RATE * 0.25 : 1; this.a.add(mix, BLOCK, i => g * lv[i] * ev(i) * Math.min(1, (p + i) / fi)); }
    for (const d of this.old) { const g = d.item.gain ?? 1; const n = d.add(mix, BLOCK, i => g * lv[i] * Math.cos(Math.PI / 2 * (1 - Math.max(0, d.fadeOut - i) / d.fadeLen))); d.fadeOut -= n; if (!n || !d.left) d.close(), d.gone = true; }
    this.old = this.old.filter(d => !d.gone);
    if (this.voice) {
      const v = this.voice, total = v.pcm.length / FRAME;
      for (let i = Math.max(0, -v.at); i < BLOCK && v.at + i < total; i++) { const k = (v.at + i) * FRAME; mix[i * 2] += v.pcm.readInt16LE(k); mix[i * 2 + 1] += v.pcm.readInt16LE(k + 2); }
      v.at += BLOCK; if (v.at >= total) { this.voice = null; this.emit('voice', false); }
    }
    const out = Buffer.allocUnsafe(BLOCK * FRAME);
    for (let i = 0; i < mix.length; i++) { // soft ceiling instead of a harsh clip
      let s = mix[i] / 32768; const m = Math.abs(s);
      if (m > 0.8) s = Math.sign(s) * (0.8 + 0.19 * Math.tanh((m - 0.8) / 0.19));
      out.writeInt16LE(Math.round(s * 32767), i * 2);
    }
    return out;
  }
}

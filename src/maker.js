// PURPLE EDIT: makes and changes commercials. Everything lands in a draft first, so nothing changes on air until you keep it.
import { randomBytes } from 'node:crypto';
import { promises as fs, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { run } from './audio.js';
const BASE = () => process.env.VOICE_BASE || 'https://api.elevenlabs.io';
const bad = (m, code = 400) => Object.assign(new Error(m), { code });
const num = (v, lo, hi, d) => { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) ? d : Math.max(lo, Math.min(hi, n)); };
const OUT = ['-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '44100', '-ac', '2', '-y'];

export class Maker {
  constructor(dir) { this.dir = join(dir, 'draft'); mkdirSync(this.dir, { recursive: true }); this.voices = null; }
  path(id) { if (!/^[a-f0-9]{12}$/.test(String(id))) throw bad('That draft is gone', 404); return join(this.dir, id + '.mp3'); }
  async tidy() { for (const f of await fs.readdir(this.dir)) { const p = join(this.dir, f), s = await fs.stat(p).catch(() => null); if (s && Date.now() - s.mtimeMs > 864e5) await fs.rm(p, { force: true }); } }
  async voiceList(key) {
    if (!key) return []; if (this.voices?.key === key && Date.now() - this.voices.t < 6e5) return this.voices.list;
    const r = await fetch(BASE() + '/v1/voices', { headers: { 'xi-api-key': key }, signal: AbortSignal.timeout(12000) }); if (!r.ok) throw bad(`ElevenLabs answered ${r.status}`, 502);
    const list = ((await r.json()).voices || []).map(v => ({ id: v.voice_id, name: v.name, mine: v.category !== 'premade' })).sort((a, b) => b.mine - a.mine || a.name.localeCompare(b.name)); this.voices = { key, t: Date.now(), list }; return list;
  }
  async speak(text, voice, s) {
    const r = await fetch(`${BASE()}/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, { method: 'POST', signal: AbortSignal.timeout(60000), headers: { 'content-type': 'application/json', 'xi-api-key': s.voiceKey }, body: JSON.stringify({ text, model_id: s.adModel }) });
    if (!r.ok) throw bad(r.status === 401 ? 'ElevenLabs did not take the key' : r.status === 402 || r.status === 429 ? 'ElevenLabs says you are out of tokens or going too fast' : `ElevenLabs answered ${r.status}`, 502); return Buffer.from(await r.arrayBuffer());
  }
  async mix(voice, bed, from, level) {
    const id = randomBytes(6).toString('hex'), out = this.path(id), v = join(this.dir, id + '.voice'); await fs.writeFile(v, voice);
    try {
      if (!bed) await run('ffmpeg', ['-v', 'error', '-i', 'file:' + v, '-af', 'loudnorm=I=-15:TP=-1.5:LRA=7', ...OUT, 'file:' + out]);
      else {
        const secs = Number((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', 'file:' + v])).out) + 2.8;
        await run('ffmpeg', ['-v', 'error', '-i', 'file:' + v, '-ss', String(num(from, 0, 36000, 0)), '-t', String(secs), '-i', 'file:' + bed, '-filter_complex',
          `[0:a]loudnorm=I=-15:TP=-2:LRA=7,aresample=44100,aformat=channel_layouts=stereo,adelay=1000:all=1,apad=pad_dur=1.8,asplit[v][k];[1:a]loudnorm=I=-18:TP=-2,aresample=44100,aformat=channel_layouts=stereo,volume=${num(level, 0, 100, 50) / 50},afade=t=in:d=0.4,afade=t=out:st=${(secs - 1.4).toFixed(2)}:d=1.4[m];[m][k]sidechaincompress=threshold=0.02:ratio=8:attack=80:release=700[b];[b][v]amix=inputs=2:normalize=0:duration=longest,alimiter=limit=0.9[o]`, '-map', '[o]', '-t', String(secs), ...OUT, 'file:' + out]);
      }
    } finally { await fs.rm(v, { force: true }); }
    return id;
  }
  async trim(src, b) {
    const a = num(b.start, 0, 36000, 0), z = num(b.end, 0, 36000, 0), db = num(b.volume, -20, 12, 0); if (z && z - a < 1) throw bad('That leaves less than a second'); const id = randomBytes(6).toString('hex');
    await run('ffmpeg', ['-v', 'error', '-i', 'file:' + src, '-map', '0:a:0', '-af', `atrim=start=${a}${z ? ':end=' + z : ''},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,volume=${db}dB,alimiter=limit=0.95`, ...OUT, 'file:' + this.path(id)]); return id;
  }
}

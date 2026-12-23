// Listener counts and video feeds for the other streaming sites.
import { spawn } from 'node:child_process';
import { writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const videoId = v => (String(v || '').match(/(?:v=|youtu\.be\/|\/live\/|\/video\/)([\w-]{11})/) || String(v || '').match(/^([\w-]{11})$/) || [])[1] || '';

export async function countFor(site) {
  if (site.kind === 'youtube') {
    const id = videoId(site.video); if (!id || !site.countKey) return null;
    const r = await fetch(`${process.env.YT_BASE || 'https://www.googleapis.com'}/youtube/v3/videos?part=liveStreamingDetails&id=${id}`, { headers: { 'x-goog-api-key': site.countKey }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`YouTube answered ${r.status}`);
    const d = (await r.json()).items?.[0]?.liveStreamingDetails;
    if (!d || d.actualEndTime || !d.actualStartTime) return null;
    return Number(d.concurrentViewers || 0); // YouTube leaves the number out at zero
  }
  if (!site.countUrl) return null;
  const r = await fetch(site.countUrl, { signal: AbortSignal.timeout(8000), headers: site.countKey ? { authorization: 'Bearer ' + site.countKey } : {} });
  if (!r.ok) throw new Error(`${site.name} answered ${r.status}`);
  const v = String(site.countPath || '').split('.').filter(Boolean).reduce((o, k) => o?.[k], await r.json());
  if (v === undefined || v === null || !Number.isFinite(Number(v))) throw new Error(`${site.name} sent no number`);
  return Math.max(0, Math.round(Number(v)));
}

export class Feed {
  constructor(site, dir) { this.site = site; this.dir = dir; this.status = 'starting'; this.wait = 2000; this.dropped = 0; this.open(); }
  open() {
    const text = join(this.dir, 'nowplaying.txt'); if (!existsSync(text)) writeFileSync(text, ' ');
    const cover = join(this.dir, 'cover.jpg'), has = existsSync(cover);
    const url = this.site.server.replace(/\/+$/, '') + (this.site.streamKey ? '/' + this.site.streamKey : '');
    const pic = has ? ['-re', '-loop', '1', '-framerate', '10', '-i', 'file:' + cover] : ['-re', '-f', 'lavfi', '-i', 'color=c=0xF6F1E7:s=1280x720:r=10'];
    const f = `[1:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:-1:-1:color=0xF6F1E7,setsar=1[bg];[0:a]asplit[s][w];[w]showwaves=s=1280x360:mode=cline:rate=10:draw=full:scale=sqrt:colors=0x6C3BD1[wv];[bg][wv]overlay=0:120:shortest=0[m];[m]drawtext=textfile=${text}:reload=1:expansion=none:fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:fontsize=46:fontcolor=0x2A1748:box=1:boxcolor=0xF6F1E7@0.85:boxborderw=14:x=(w-tw)/2:y=h-140[v]`;
    this.p = spawn('ffmpeg', ['-v', 'error', '-thread_queue_size', '512', '-f', 's16le', '-ac', '2', '-ar', '44100', '-i', 'pipe:0', ...pic, '-filter_complex', f, '-map', '[v]', '-map', '[s]',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-threads', '1', '-b:v', '1500k', '-maxrate', '1500k', '-bufsize', '3000k', '-g', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-f', 'flv', url], { stdio: ['pipe', 'ignore', 'pipe'] });
    this.p.stdin.on('error', () => {});
    let err = ''; this.p.stderr.on('data', d => { err = (err + d).slice(-400); });
    const up = Date.now(); this.good = setTimeout(() => { this.status = 'sending'; }, 6000);
    const down = () => {
      if (this.ended) return; this.ended = true; clearTimeout(this.good); if (this.closed) return;
      if (Date.now() - up > 60000) this.wait = 2000;
      this.status = 'reconnecting'; this.problem = /resolve|refused|timed out|unreachable/i.test(err) ? 'That stream address did not answer' : 'The site hung up. The stream key may be wrong, or the show there was ended';
      this.timer = setTimeout(() => { this.ended = false; this.open(); }, this.wait); this.wait = Math.min(60000, this.wait * 2);
    };
    this.p.on('error', down); this.p.on('close', down);
  }
  write(b) { if (this.p.stdin.destroyed || this.p.stdin.writableLength > 1764000) { this.dropped++; return; } this.p.stdin.write(b); }
  close() { this.closed = true; clearTimeout(this.timer); clearTimeout(this.good); this.p.stdin.destroy(); this.p.kill('SIGKILL'); }
}

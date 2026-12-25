// PURPLE EDIT: the vibe slider. Every slide is kept with who made it, which track, and how far into the track it was.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const LAG = 5; // a listener hears the station about this many seconds late

export class Vibes {
  constructor(dir) { this.file = join(dir, 'vibes.jsonl'); this.log = []; this.people = new Map(); this.pace = new Map();
    try { for (const l of readFileSync(this.file, 'utf8').split('\n')) { try { const r = JSON.parse(l); if (r.id && r.w) this.take(r); } catch {} } } catch {} }
  take(r) { this.log.push(r); if (!this.people.has(r.w)) this.people.set(r.w, this.people.size + 1); }
  add(who, id, v, at) {
    const now = Date.now(), w = createHash('sha256').update('vibe ' + who).digest('base64url').slice(0, 12), last = (this.pace.get(w) || []).filter(t => now - t < 60000); if (last.length >= 30) return false;
    if (this.pace.size > 5000) this.pace.clear(); last.push(now); this.pace.set(w, last);
    const r = { t: now, w, id, v, at: Math.max(0, Math.round(at - LAG)) }; this.take(r); appendFileSync(this.file, JSON.stringify(r) + '\n'); return true;
  }
  // One person is one vote on a track, their latest. The moments keep every slide.
  report(byId) {
    const tracks = {};
    for (const r of this.log) { const a = tracks[r.id] ||= { last: new Map(), slides: 0, spots: [] }; a.last.set(r.w, r.v); a.slides++; a.spots.push([r.at, r.v]); }
    const mean = l => Math.round(l.reduce((a, b) => a + b, 0) / l.length);
    return { people: this.people.size, slides: this.log.length,
      tracks: Object.fromEntries(Object.entries(tracks).map(([id, a]) => { const v = [...a.last.values()], len = byId(id)?.seconds || 0, step = Math.max(15, Math.ceil(len / 24)), b = {}; for (const [at, x] of a.spots) (b[Math.floor(at / step)] ||= []).push(x);
        return [id, { vibe: mean(v), people: v.length, slides: a.slides, up: v.filter(x => x > 55).length, down: v.filter(x => x < 45).length, moments: Object.entries(b).map(([k, l]) => [k * step, mean(l), l.length]) }]; })),
      recent: this.log.slice(-60).reverse().map(r => ({ t: r.t, who: this.people.get(r.w), id: r.id, title: byId(r.id)?.title || 'A track that is gone', v: r.v, at: r.at })) };
  }
}

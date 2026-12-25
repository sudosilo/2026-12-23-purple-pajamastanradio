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
  // The slider drifts back to the middle, a full slide in a minute. So one slide speaks for the stretch of music it drifts through.
  report(byId) {
    const tracks = {}, last = new Map(), REST = 60;
    for (const r of this.log) {
      const a = tracks[r.id] ||= { who: new Map(), runs: [] }, p = a.who.get(r.w) || [0, 0]; p[0] += r.v; p[1]++; a.who.set(r.w, p);
      const k = r.w + ' ' + r.id, was = last.get(k), run = { w: r.w, at: r.at, v: r.v, t: r.t, len: REST * Math.abs(r.v - 50) / 50 }; if (was && r.t - was.t < was.len * 1000) was.len = (r.t - was.t) / 1000; last.set(k, run); a.runs.push(run);
    }
    const mean = l => Math.round(l.reduce((a, b) => a + b, 0) / l.length);
    return { people: this.people.size, slides: this.log.length,
      tracks: Object.fromEntries(Object.entries(tracks).map(([id, a]) => {
        const v = [...a.who.values()].map(([s, n]) => s / n), len = byId(id)?.seconds || 0, step = Math.max(5, Math.ceil(len / 120)), b = new Map();
        for (const r of a.runs) for (let k = Math.floor(r.at / step); k === Math.floor(r.at / step) || k * step < r.at + r.len; k++) { if (len && k * step >= len) break; const gone = Math.max(0, k * step - r.at) / REST * 50, x = r.v > 50 ? Math.max(50, r.v - gone) : Math.min(50, r.v + gone); if (!b.has(k)) b.set(k, new Map()); b.get(k).set(r.w, x); }
        const moments = [...b].sort((x, y) => x[0] - y[0]).map(([k, m]) => [k * step, mean([...m.values()]), m.size]), lows = [];
        for (const [t, x, n] of moments) { if (x >= 42) continue; const l = lows.at(-1); if (l && t <= l.to + step) { l.to = t + step; l.v = Math.min(l.v, x); l.people = Math.max(l.people, n); } else lows.push({ from: t, to: t + step, v: x, people: n }); }
        return [id, { vibe: mean(v), people: v.length, slides: a.runs.length, up: v.filter(x => x > 55).length, down: v.filter(x => x < 45).length, step, moments, lows: lows.map(l => ({ ...l, to: len ? Math.min(len, l.to) : l.to })) }];
      })),
      recent: this.log.slice(-60).reverse().map(r => ({ t: r.t, who: this.people.get(r.w), id: r.id, title: byId(r.id)?.title || 'A track that is gone', v: r.v, at: r.at })) };
  }
}

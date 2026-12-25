// PURPLE EDIT: who came to the page, who listened, and what the page ads did.
import { createHash, randomBytes } from 'node:crypto';
import { local } from './schedule.js';

export class Views {
  constructor(load, save, tz) { this.load = load; this.save = save; this.tz = tz; this.d = load('views.json', { days: {} }); this.d.days ||= {}; this.salt = randomBytes(16); this.seen = new Map(); this.dirty = false; }
  day() {
    const k = local(Date.now(), this.tz()).date; if (this.k !== k) { this.k = k; this.seen.clear(); this.salt = randomBytes(16); }
    return this.d.days[k] ||= { views: 0, people: 0, listens: 0, seconds: 0, ads: {} };
  }
  who(ip) { return createHash('sha256').update(this.salt).update(String(ip)).digest('base64url').slice(0, 16); }
  // True the first `max` times one visitor does something in `ms`. Keeps one phone from running up the numbers.
  fresh(key, ms, max = 1) {
    const now = Date.now(), a = (this.seen.get(key) || []).filter(t => now - t < ms); if (a.length >= max) return false;
    if (this.seen.size > 50000) this.seen.clear(); a.push(now); this.seen.set(key, a); return true;
  }
  view(ip) { const d = this.day(), w = this.who(ip); if (!this.fresh('v' + w, 18e5)) return; d.views++; if (this.fresh('p' + w, 864e5)) d.people++; this.dirty = true; }
  ad(ip, id, what) {
    const d = this.day(), w = this.who(ip), a = d.ads[id] ||= { v: 0, t: 0 };
    if (what === 'tap') { if (!this.fresh('t' + w + id, 6e5)) return; a.t++; } else { if (!this.fresh('a' + w + id, 36e5, 30) || !this.fresh('b' + w + id, 20000)) return; a.v++; }
    this.dirty = true;
  }
  listen(seconds) { if (seconds < 10) return; const d = this.day(); d.listens++; d.seconds += Math.round(seconds); this.dirty = true; }
  total(id) { let v = 0, t = 0; for (const d of Object.values(this.d.days)) { const a = d.ads[id]; if (a) { v += a.v; t += a.t; } } v += this.d.old?.[id]?.v || 0; t += this.d.old?.[id]?.t || 0; return { v, t }; }
  flush() {
    if (!this.dirty) return; this.dirty = false; const ks = Object.keys(this.d.days).sort();
    for (const k of ks.slice(0, -400)) { for (const [id, a] of Object.entries(this.d.days[k].ads)) { const o = (this.d.old ||= {})[id] ||= { v: 0, t: 0 }; o.v += a.v; o.t += a.t; } delete this.d.days[k]; }
    this.save('views.json', this.d);
  }
  report(n = 30) { const out = [], today = local(Date.now(), this.tz()).date, base = Date.parse(today + 'T12:00:00Z'); for (let i = n - 1; i >= 0; i--) { const k = new Date(base - i * 864e5).toISOString().slice(0, 10), d = this.d.days[k]; out.push({ day: k, views: d?.views || 0, people: d?.people || 0, listens: d?.listens || 0, seconds: d?.seconds || 0, ads: d?.ads || {} }); } return out; }
}

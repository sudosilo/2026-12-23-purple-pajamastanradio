// PURPLE EDIT: the station's side of the second servers. A new one can only listen in after you allow it in the admin panel.
import { createHash, timingSafeEqual, randomBytes } from 'node:crypto';
const h = s => createHash('sha256').update(s).digest('hex'), same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export class Reservoirs {
  constructor(load, save, { views, test }) { this.load = load; this.save = save; this.views = views; this.test = test; this.all = load('reservoirs.json', {}); this.live = new Map(); this.boot = randomBytes(6).toString('hex'); }
  keep() { this.save('reservoirs.json', this.all); }
  known(host, key) { const r = Object.hasOwn(this.all, host) && this.all[host]; return r && same(r.key, h(key)) ? r : null; }
  lets(host, key) { return !!this.known(host || '', key || '')?.ok; }
  // The address has the server's own number in it, and the call must come from that same number.
  hear(b, key, ip) {
    const host = String(b.host || ''), m = /^radio\.(\d+-\d+-\d+-\d+)\.sslip\.io$/.exec(host); if (!(m && m[1].replaceAll('-', '.') === ip) && !(this.test && /^127\.0\.0\.1:\d+$/.test(host))) return { code: 400, error: 'That address does not match the server calling' };
    if (!/^[\w-]{40,60}$/.test(key || '')) return { code: 403, error: 'No' }; let r = this.known(host, key);
    if (!r) { if (Object.hasOwn(this.all, host) && this.all[host].ok) return { code: 403, error: 'No' }; const wait = Object.keys(this.all).filter(k => !this.all[k].ok); if (!Object.hasOwn(this.all, host) && wait.length >= 5) return { code: 429, error: 'Too many waiting' }; r = this.all[host] = { key: h(key), ok: false, asked: Date.now() }; this.keep(); }
    if (!r.ok) return { code: 200, ok: false };
    const num = x => Number.isFinite(Number(x)) ? Math.max(0, Number(x)) : 0; this.live.set(host, { t: Date.now(), ids: new Set((Array.isArray(b.ids) ? b.ids : []).slice(0, 5000).filter(i => typeof i === 'string' && /^[\w-]{8,40}$/.test(i))), full: !!b.full, used: num(b.used), cap: num(b.cap), most: num(b.most), state: String(b.state || '').slice(0, 20) });
    for (const s of (Array.isArray(b.ended) ? b.ended : []).slice(0, 5000)) if (Number.isFinite(s) && s >= 0 && s < 1e6) this.views.listen(s); return { code: 200, ok: true };
  }
  fresh() { const now = Date.now(); return [...this.live].filter(([k, v]) => now - v.t < 16000 && this.all[k]?.ok); }
  has(id) { return this.fresh().some(([, v]) => v.ids.has(id)); }
  count(here) { const s = new Set(); for (const [, v] of this.fresh()) for (const i of v.ids) if (!here.has(i)) s.add(i); return s.size; }
  url(k) { return (k.startsWith('127.') ? 'http://' : 'https://') + k + '/'; }
  open() { return this.fresh().filter(([, v]) => !v.full && v.state === 'live').sort((a, b) => a[1].ids.size / (a[1].most || 1) - b[1].ids.size / (b[1].most || 1)).map(([k]) => this.url(k)); }
  hosts() { return Object.keys(this.all).filter(k => this.all[k].ok).map(k => this.url(k).slice(0, -1)); }
  list() { return Object.entries(this.all).map(([host, r]) => { const v = this.live.get(host), on = v && Date.now() - v.t < 16000; return { host, ok: r.ok, asked: r.asked, on: !!on, listeners: on ? v.ids.size : 0, full: !!v?.full, used: v?.used || 0, cap: v?.cap || 0, most: v?.most || 0, state: v?.state || '' }; }); }
  set(host, ok) { if (!Object.hasOwn(this.all, host)) throw Object.assign(new Error('That server is gone'), { code: 404 }); if (ok) this.all[host].ok = true; else { delete this.all[host]; this.live.delete(host); } this.keep(); }
}

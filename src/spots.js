// PURPLE EDIT: the ad on the listening page. A sponsor ad is words and a picture. A network ad is the code an ad company gives you.
import { randomBytes } from 'node:crypto';
import { promises as fs, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const bad = m => Object.assign(new Error(m), { code: 400 });
const SIZES = { '300x250': [300, 250], '320x50': [320, 50], '320x100': [320, 100], '300x50': [300, 50] };

export class Spots {
  constructor(dir, load, save, views, first) { this.dir = join(dir, 'spots'); mkdirSync(this.dir, { recursive: true }); this.save = save; this.views = views; this.list = load('spots.json', null) || first; this.turn = 0; }
  // PURPLE EDIT: ads that ship with the station go in once each, so one you delete or change stays that way.
  ship(ads, done, keep) { const add = ads.filter(a => !done.includes(a.id)); if (!add.length) return; for (const { replaces, ...a } of add) { this.list = this.list.filter(s => s.id !== replaces); if (!this.list.some(s => s.id === a.id)) this.list.push(a); } this.save('spots.json', this.list); keep([...done, ...add.map(a => a.id)]); }
  live() { return this.list.filter(s => s.on && (s.kind === 'code' ? s.code : s.title && s.link) && !(s.max && this.views.total(s.id).v >= s.max)); }
  // Ads that pay go first. Your own game ads only fill the space when nothing paid is running.
  next(skip) { const l = this.live(), paid = l.filter(s => s.kind === 'code' || s.rate > 0), pool = paid.length ? paid : l; if (!pool.length) return null; let s = pool[this.turn++ % pool.length]; if (s.id === skip && pool.length > 1) s = pool[this.turn++ % pool.length]; return s; }
  show(s, frame) { if (!s) return {}; if (s.kind === 'code') { const [w, h] = SIZES[s.size] || SIZES['300x250']; return { id: s.id, kind: 'code', frame: frame + 'frame?id=' + s.id, w, h, more: this.live().length > 1, paid: true }; } return { id: s.id, kind: 'sponsor', title: s.title, text: s.text, button: s.button, link: s.link, pic: s.pic ? 'api/pic?id=' + s.id + '&v=' + s.pic : '', more: this.live().length > 1, paid: s.rate > 0 }; }
  async put(b) {
    if (b.remove) { this.list = this.list.filter(s => s.id !== b.id); await fs.rm(join(this.dir, String(b.id).replace(/\W/g, '') + '.jpg'), { force: true }); this.save('spots.json', this.list); return {}; }
    const old = this.list.find(s => s.id === b.id), str = (k, m) => (b[k] === undefined ? old?.[k] || '' : String(b[k])).trim().slice(0, m);
    const s = { id: old?.id || randomBytes(5).toString('hex'), kind: (b.kind || old?.kind) === 'code' ? 'code' : 'sponsor', on: b.on === undefined ? old?.on ?? true : !!b.on, name: str('name', 80), title: str('title', 80), text: str('text', 200), button: str('button', 30), link: str('link', 500), code: str('code', 20000), size: SIZES[b.size] ? b.size : old?.size || '300x250', pic: old?.pic || 0,
      rate: Math.max(0, Math.min(1000, Number(b.rate ?? old?.rate) || 0)), max: Math.max(0, Math.min(1e9, Math.round(Number(b.max ?? old?.max) || 0))) };
    if (s.link && !/^[a-z]+:/i.test(s.link)) s.link = 'https://' + s.link;
    if (s.kind === 'sponsor') { if (!s.title) throw bad('The ad needs a headline'); let u; try { u = new URL(s.link); } catch { throw bad('That link did not read right'); } if (!/^https?:$/.test(u.protocol)) throw bad('That link did not read right'); } else if (!s.code) throw bad('Paste the code from the ad company first');
    s.name ||= s.title || 'Ad company code'; s.button ||= 'Take a look';
    if (typeof b.picture === 'string') { if (!b.picture) { s.pic = 0; await fs.rm(join(this.dir, s.id + '.jpg'), { force: true }); } else { const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(b.picture), f = m && Buffer.from(m[1], 'base64'); if (!f || f[0] !== 0xff || f[1] !== 0xd8 || f.length > 500000) throw bad('That picture did not read right'); await fs.writeFile(join(this.dir, s.id + '.jpg'), f); s.pic = Date.now(); } }
    if (old) this.list[this.list.indexOf(old)] = s; else this.list.push(s); this.save('spots.json', this.list); return s;
  }
  pic(id) { return this.list.some(s => s.id === id && s.pic) ? fs.readFile(join(this.dir, id + '.jpg')) : null; }
  frame(id) { const s = this.list.find(x => x.id === id && x.kind === 'code' && x.on); return s ? `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>html,body{margin:0;overflow:hidden;background:#fff}</style></head><body>${s.code}</body></html>` : null; }
  report() { return this.list.map(s => { const n = this.views.total(s.id); return { ...s, views: n.v, taps: n.t, earned: Math.round(n.v / 1000 * s.rate * 100) / 100, state: !s.on ? 'off' : s.max && n.v >= s.max ? 'done' : 'on' }; }); }
}

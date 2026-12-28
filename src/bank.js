// ORANGE PHONE EDIT: the bank. Keeps the song on the air and the next two on this server, and everything else in the vault.
import { promises as fs, existsSync, renameSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { Vault, fileSource, packSource, unpack } from './vault.js';
export const AHEAD = 2, LINGER = Number(process.env.VAULT_LINGER ?? 120) * 1000;
export class Bank {
  // o: dir, load, save, library(), saveLibrary(), stems, tag, problem, playing() -> ids on the decks, pick() -> next song or null
  constructor(o) { Object.assign(this, o); this.vault = new Vault(this.load('vault.json', null)); this.line = this.load('line.json', []); this.busy = false; this.seen = new Map(); this.uses = new Map(); this.fails = new Map(); this.trash = this.load('vaulttrash.json', []); this.again = false; }
  get on() { return this.vault.on; }
  file(x) { return join(this.dir, x.kind, x.name); }
  here(x) { return existsSync(this.file(x)); }
  ok(id) { const x = this.library()[id]; return !!x && x.kind === 'song' && x.on && !x.bad; }
  layersReady(id) { const h = this.stems.have[id]; return !!h && (!this.on || existsSync(join(this.stems.dir, h.dir))); }
  keep() { this.save('line.json', this.line); }
  fill() { const was = this.line.join(); this.line = this.line.filter(id => this.ok(id)); while (this.line.length < AHEAD) { const x = this.pick(); if (!x) break; this.line.push(x.id); } if (was !== this.line.join()) this.keep(); }
  // The first song in line that is on this server. If the vault is slow, something else that is here plays instead of silence.
  next() {
    this.fill(); const lib = this.library(); let i = this.line.findIndex(id => this.here(lib[id])), id;
    if (i >= 0) [id] = this.line.splice(i, 1); else { const spare = Object.values(lib).filter(x => this.ok(x.id) && this.here(x)), other = spare.filter(x => !this.playing().includes(x.id)); id = (other.length ? other : spare).sort((a, b) => (this.seen.get(a.id) || 0) - (this.seen.get(b.id) || 0))[0]?.id; if (id) this.problem('The next song is still on its way from the vault, so another one took its place'); }
    if (id) this.seen.set(id, Date.now()); this.fill(); this.keep(); this.poke(); return id ? lib[id] : null;
  }
  first(id) { this.line = [id, ...this.line.filter(x => x !== id)]; this.keep(); this.poke(); }
  replan() { this.line = []; this.fill(); this.poke(); }
  poke() { if (this.on) setTimeout(() => this.tick(), 50).unref(); }
  forget(meta) { if (meta) { this.trash.push(meta); this.save('vaulttrash.json', this.trash); this.poke(); } }
  // Borrow a song that may be away, for a preview bed.
  async borrow(id, f) { const x = this.library()[id]; this.uses.set(id, (this.uses.get(id) || 0) + 1); try { if (!this.here(x) && x.vault) await this.song(x); return await f(this.file(x)); } finally { this.uses.set(id, this.uses.get(id) - 1); } }
  song(x) { this.coming ||= new Map(); let p = this.coming.get(x.id); if (!p) { const t = join(this.dir, 'song', '.' + randomBytes(6).toString('hex') + '.part'); p = this.vault.get(x.vault, t).then(() => { if (this.library()[x.id] === x) renameSync(t, this.file(x)); else return fs.rm(t, { force: true }); }).finally(() => this.coming.delete(x.id)); this.coming.set(x.id, p); } return p; }
  async layers(id, h) {
    const t = join(this.stems.dir, '.' + randomBytes(6).toString('hex')), d = t + '.d'; try { await this.vault.get(h.vault, t); await fs.mkdir(d); await unpack(t, d); if (this.stems.have[id] === h && !existsSync(join(this.stems.dir, h.dir))) renameSync(d, join(this.stems.dir, h.dir)); } finally { await fs.rm(t, { force: true }); await fs.rm(d, { recursive: true, force: true }); }
  }
  wanted() { return new Set([...this.playing(), ...this.line, ...[...this.uses].filter(([, n]) => n > 0).map(([id]) => id)]); }
  async tick() {
    if (!this.on) return; if (this.busy) { this.again = true; return; } this.busy = true;
    try {
      this.fill(); const now = Date.now(), lib = this.library(), layersHere = h => existsSync(join(this.stems.dir, h.dir)); for (const id of this.wanted()) this.seen.set(id, now);
      // Bring in what plays next, songs before layers.
      const want = [...this.wanted()].map(id => lib[id]).filter(Boolean); for (const x of want) if (!this.here(x) && x.vault) try { await this.song(x); this.fails.delete(x.id); } catch (e) { const n = (this.fails.get(x.id) || 0) + 1; this.fails.set(x.id, n); this.problem(`Vault: ${x.title}: ${e.message}`); if (n >= 3) { this.fails.delete(x.id); this.line = this.line.filter(id => id !== x.id); this.fill(); } }
      for (const x of want) { const h = this.stems.have[x.id]; if (h?.vault && !layersHere(h)) await this.layers(x.id, h); }
      // Let go of what is safely in the vault and not needed.
      const away = id => !this.wanted().has(id) && now - (this.seen.get(id) || 0) > LINGER;
      for (const x of Object.values(lib)) if (x.kind === 'song' && away(x.id)) { if (x.vault && this.here(x)) await fs.rm(this.file(x), { force: true }); const h = this.stems.have[x.id]; if (h?.vault && layersHere(h)) await fs.rm(join(this.stems.dir, h.dir), { recursive: true, force: true }); }
      // Send one thing up that is not there yet, then look again.
      const s = Object.values(lib).find(x => x.kind === 'song' && !x.bad && !x.vault && this.here(x));
      if (s) { const v = await this.vault.put(`song/${this.tag(s.id)}-${randomBytes(3).toString('hex')}`, await fileSource(this.file(s))); if (this.library()[s.id] === s && s.size === v.size) { s.vault = v; this.saveLibrary(); } else this.trash.push(v); this.again = true; }
      else { const e = Object.entries(this.stems.have).find(([id, h]) => !h.vault && lib[id] && layersHere(h)); if (e) { const [id, h] = e, v = await this.vault.put('stems/' + h.dir, await packSource(join(this.stems.dir, h.dir))); if (this.stems.have[id] === h) { h.vault = v; this.save('stems.json', this.stems.have); } else this.trash.push(v); this.again = true; } }
      while (this.trash.length) { await this.vault.drop(this.trash[0]); this.trash.shift(); this.save('vaulttrash.json', this.trash); }
    } catch (e) { this.again = false; this.problem('Vault: ' + e.message); } finally { this.busy = false; if (this.again) { this.again = false; this.poke(); } }
  }
  report() { const lib = this.library(), all = Object.values(lib).filter(x => x.kind === 'song' && !x.bad), h = Object.entries(this.stems.have).filter(([id]) => lib[id]); return { ready: this.line.filter(id => lib[id] && this.here(lib[id])).length, songs: all.length, stored: all.filter(x => x.vault).length, layers: h.length, layersStored: h.filter(([, v]) => v.vault).length }; }
}

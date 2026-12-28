// ORANGE PHONE EDIT: the vault. Songs and their layers live in Cloudflare R2, and the server keeps only the few it needs next.
// R2 is reached through a small worker of our own, so no storage key ever sits here, only the worker's password.
import http from 'node:http';
import https from 'node:https';
import { createHash } from 'node:crypto';
import { promises as fs, createReadStream, createWriteStream } from 'node:fs';
import { join, dirname } from 'node:path';
import { finished } from 'node:stream/promises';
export const PART = Number(process.env.VAULT_PART || 50e6); // a free worker takes at most 100 MB at a time

// A plain file, read in ranges.
export async function fileSource(path) { return { size: (await fs.stat(path)).size, read: (a, b) => b > a ? createReadStream(path, { start: a, end: b - 1 }) : [] }; }
// A folder of small files as one long file: the length of the list, the list, then every file end to end.
export async function packSource(dir) {
  const names = (await fs.readdir(dir)).sort(), list = []; for (const n of names) list.push([n, (await fs.stat(join(dir, n))).size]);
  const j = Buffer.from(JSON.stringify(list)), head = Buffer.alloc(4 + j.length); head.writeUInt32LE(j.length); j.copy(head, 4); const at = []; let size = head.length; for (const [n, s] of list) { at.push([n, size, size + s]); size += s; }
  return { size, async *read(a, b) { if (a < head.length) yield head.subarray(a, Math.min(b, head.length)); for (const [n, x, y] of at) if (y > a && x < b && y > x) yield* createReadStream(join(dir, n), { start: Math.max(a, x) - x, end: Math.min(b, y) - x - 1 }); } };
}
export async function unpack(file, dir) {
  const h = await fs.open(file); try {
    const n = Buffer.alloc(4); await h.read(n, 0, 4, 0); const len = n.readUInt32LE(0); if (len > 5e6) throw new Error('That pack is broken'); const j = Buffer.alloc(len); await h.read(j, 0, len, 4); let at = 4 + len;
    for (const [name, size] of JSON.parse(j)) { if (!/^[\w.-]+$/.test(name) || size > 5e7) throw new Error('That pack is broken'); const b = Buffer.alloc(size); if ((await h.read(b, 0, size, at)).bytesRead !== size) throw new Error('That pack is short'); await fs.writeFile(join(dir, name), b); at += size; }
  } finally { await h.close(); }
}

export class Vault {
  constructor(cfg) { this.url = String(cfg?.url || '').replace(/\/$/, ''); this.token = cfg?.token || ''; this.on = /^https?:\/\//.test(this.url) && !!this.token; }
  call(method, key, { headers = {}, body, size } = {}) {
    return new Promise((ok, no) => {
      const u = new URL(this.url + '/' + key.split('/').map(encodeURIComponent).join('/')), req = (u.protocol === 'https:' ? https : http).request(u, { method, headers: { authorization: 'Bearer ' + this.token, ...headers, ...(size === undefined ? {} : { 'content-length': size }) } }, ok);
      req.setTimeout(60000, () => req.destroy(new Error('The vault went quiet'))); req.on('error', no); if (!body) return req.end();
      (async () => { for await (const c of body) { if (req.destroyed) return; if (!req.write(c)) await new Promise(r => { const go = () => { req.off('drain', go); req.off('close', go); r(); }; req.on('drain', go); req.on('close', go); }); } req.end(); })().catch(e => req.destroy(e));
    });
  }
  async done(res) { let s = ''; for await (const c of res) if (s.length < 500) s += c; if (res.statusCode >= 300) throw new Error(`The vault said ${res.statusCode} ${s.slice(0, 120)}`); return s; }
  // Every part is checked by its md5 on arrival, so a half sent song can never count as stored.
  async put(key, src) {
    const parts = []; for (let a = 0, i = 0; i === 0 || a < src.size; a += PART, i++) {
      const b = Math.min(src.size, a + PART), h = createHash('md5'); for await (const c of src.read(a, b)) h.update(c); const md5 = h.digest('hex');
      const got = await this.done(await this.call('PUT', `${key}.${i}`, { headers: { 'x-md5': md5 }, body: src.read(a, b), size: b - a })); if (got.trim() !== `${b - a} ${md5}`) throw new Error('The vault did not keep that file whole'); parts.push(md5);
    } return { key, size: src.size, part: PART, parts };
  }
  async get(meta, to) {
    await fs.mkdir(dirname(to), { recursive: true }); const w = createWriteStream(to), end = finished(w); end.catch(() => {});
    try {
      for (const [i, md5] of meta.parts.entries()) { const res = await this.call('GET', `${meta.key}.${i}`); if (res.statusCode !== 200) await this.done(res); const h = createHash('md5'); for await (const c of res) { h.update(c); if (!w.write(c)) await Promise.race([new Promise(r => w.once('drain', r)), end]); } if (h.digest('hex') !== md5) throw new Error('That song came back damaged'); }
      w.end(); await end;
    } catch (e) { w.destroy(); await fs.rm(to, { force: true }); throw e; }
  }
  async drop(meta) { for (let i = 0; i < meta.parts.length; i++) await this.done(await this.call('DELETE', `${meta.key}.${i}`)); }
}

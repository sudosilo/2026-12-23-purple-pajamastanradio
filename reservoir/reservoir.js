// PURPLE EDIT: the reservoir. Takes one copy of the station and hands it to a crowd of listeners from a second server.
// If the station goes quiet it plays back its own tape of the last hours. It stops handing out sound before the free monthly allowance runs out.
import http from 'node:http'; import { randomBytes } from 'node:crypto'; import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync, readdirSync, rmSync, appendFileSync } from 'node:fs'; import { join } from 'node:path';
const E = process.env, STATION = E.STATION_URL || 'https://station.167-233-137-169.sslip.io/', HOST = E.RESERVOIR_HOST || '', PORT = Number(E.PORT || 8480), DATA = E.RESERVOIR_DATA || '/var/lib/reservoir', MOST = Number(E.MOST_LISTENERS || 200), CAP = Number(E.MONTH_CAP_GB || 9000) * 1e9, QUIET = Number(E.QUIET_MS || 6000), TAPE_MIN = Number(E.TAPE_MINUTES || 360);
const RATE = 24000, HEAD = 96000, TAPE = join(DATA, 'tape'); mkdirSync(TAPE, { recursive: true });
const KEYF = join(DATA, 'key'); if (!existsSync(KEYF)) writeFileSync(KEYF, randomBytes(32).toString('base64url'), { mode: 0o600 }); const KEY = readFileSync(KEYF, 'utf8').trim();
const month = () => new Date().toISOString().slice(0, 7); let used = { month: month(), bytes: 0 }; try { used = JSON.parse(readFileSync(join(DATA, 'used.json'), 'utf8')); } catch {}
const saveUsed = () => { const f = join(DATA, 'used.json'); writeFileSync(f + '.tmp', JSON.stringify(used)); renameSync(f + '.tmp', f); };
const spend = n => { if (used.month !== month()) used = { month: month(), bytes: 0 }; used.bytes += n * 1.06; }, full = () => used.month === month() && used.bytes > CAP;
let recent = [], size = 0, last = 0, boot = '', state = 'starting', ended = []; const lines = new Map(), crowd = () => { let n = 0; for (const s of lines.values()) n += s.size; return n; };
function pour(d, tape) {
  if (!d.length) return; recent.push(d); size += d.length; while (size - recent[0].length > HEAD) size -= recent.shift().length;
  let n = 0; const over = full(); for (const s of lines.values()) for (const r of s) { if (over || r.writableLength > 1200000) r.destroy(); else { r.write(d); n++; } } if (n) spend(d.length * n);
  if (!tape) try { appendFileSync(join(TAPE, Math.floor(Date.now() / 60000) + '.mp3'), d); } catch {}
}

/* ---------- one copy from the station ---------- */
async function pull() {
  for (;;) {
    const ac = new AbortController(); let dog;
    try {
      const pet = () => { clearTimeout(dog); dog = setTimeout(() => ac.abort(), 10000); }; pet();
      const r = await fetch(STATION + 'stream?reservoir=' + encodeURIComponent(HOST), { headers: { 'x-reservoir': KEY }, signal: ac.signal });
      if (r.status === 403) { state = 'waiting'; await r.body?.cancel(); } else if (r.ok) {
        state = 'live'; const b = r.headers.get('x-boot') || ''; let skip = b === boot && last ? Math.max(0, Number(r.headers.get('x-head') || 0) - Math.floor((Date.now() - last) / 1000 * RATE)) : 0; boot = b; // do not replay seconds that already went out
        for await (const c of r.body) { pet(); let d = Buffer.from(c); if (skip) { const k = Math.min(skip, d.length); skip -= k; d = d.subarray(k); } last = Date.now(); reel = null; pour(d); }
      }
    } catch {} finally { clearTimeout(dog); ac.abort(); }
    if (state === 'live') state = 'lost'; await new Promise(r => setTimeout(r, state === 'waiting' ? 5000 : 1000));
  }
}

/* ---------- the tape ---------- */
let reel = null, owed = 0, lastTick = Date.now();
const shelf = () => readdirSync(TAPE).filter(f => /^\d+\.mp3$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b));
setInterval(() => {
  const now = Date.now(), dt = Math.min(1000, now - lastTick); lastTick = now; if (!last && !shelf().length || now - last < QUIET || state === 'waiting') return;
  if (!reel) { const s = shelf(); if (!s.length) return; reel = { list: s, i: 0, buf: Buffer.alloc(0) }; owed = 0; }
  owed += dt / 1000 * RATE; if (reel.buf.length < owed) { const f = reel.list[reel.i++ % reel.list.length]; try { reel.buf = Buffer.concat([reel.buf, readFileSync(join(TAPE, f))]); } catch {} }
  const n = Math.min(Math.floor(owed), reel.buf.length); pour(reel.buf.subarray(0, n), true); reel.buf = reel.buf.subarray(n); owed -= n;
}, 250);
setInterval(() => { if (reel) return; const s = shelf(); for (const f of s.slice(0, Math.max(0, s.length - TAPE_MIN))) rmSync(join(TAPE, f), { force: true }); }, 60000);

/* ---------- telling the station who is here ---------- */
async function report() {
  const gone = ended.splice(0, 2000);
  try { const r = await fetch(STATION + 'api/reservoir', { method: 'POST', headers: { 'x-reservoir': KEY }, body: JSON.stringify({ host: HOST, ids: [...lines.keys()].slice(0, 5000), ended: gone, full: full() || crowd() >= MOST, used: Math.round(used.bytes), cap: CAP, most: MOST, state }), signal: AbortSignal.timeout(8000) }); if (!r.ok) throw 0; } catch { ended = [...gone, ...ended].slice(0, 5000); }
}
let soon; const hurry = () => { clearTimeout(soon); soon = setTimeout(report, 400); }; setInterval(report, 5000); setInterval(saveUsed, 20000); for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { saveUsed(); process.exit(0); });

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), all = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
  if (u.pathname === '/health') { res.writeHead(200, { ...all, 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, state, tape: !!reel, listeners: lines.size, full: full(), usedGB: Math.round(used.bytes / 1e9), capGB: CAP / 1e9 })); }
  if (u.pathname !== '/stream' || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404, all); return res.end(); }
  if (full() || crowd() >= MOST || !size) { res.writeHead(503, all); return res.end(); }
  res.writeHead(200, { ...all, 'content-type': 'audio/mpeg', 'x-accel-buffering': 'no', connection: 'close' }); if (req.method === 'HEAD') return res.end();
  const l = u.searchParams.get('l') || '', id = /^[\w-]{8,40}$/.test(l) ? l : randomBytes(8).toString('hex'); req.socket.setNoDelay(true); for (const c of recent) res.write(c); spend(size);
  if (!lines.has(id)) lines.set(id, new Set()); lines.get(id).add(res); if (lines.size < 50) hurry(); const t0 = Date.now(); let done = false;
  const bye = () => { if (done) return; done = true; if (ended.length < 5000) ended.push(Math.round((Date.now() - t0) / 1000)); const s = lines.get(id); if (s) { s.delete(res); if (!s.size) lines.delete(id); } }; res.on('close', bye); res.on('error', bye);
});
server.requestTimeout = 0; server.listen(PORT, '127.0.0.1', () => console.log('reservoir on', PORT)); report(); pull();

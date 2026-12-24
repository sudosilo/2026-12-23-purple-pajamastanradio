import http from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { promises as fs, readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, createWriteStream, appendFileSync } from 'node:fs';
import { join, extname, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Mixer, inspect, decodeVoice } from './audio.js';
import { writeScript, speak, clock } from './dj.js';
import { countFor, Feed } from './sites.js';
import { clean, status, local, choose, report, audience, SHELF } from './schedule.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.STATION_DATA || join(ROOT, 'data');
const PORT = Number(process.env.PORT || 8470), HOST = process.env.HOST || '127.0.0.1';
const KEEP_FREE = Number(process.env.KEEP_FREE_GB ?? 5) * 1e9;
const KINDS = ['song', 'promo', 'dj'], EXT = new Set(['.mp3', '.wav', '.m4a', '.flac', '.ogg', '.opus', '.aac']);
for (const k of KINDS) mkdirSync(join(DATA, k), { recursive: true });

/* ---------- saved things ---------- */
const load = (f, d) => { try { return JSON.parse(readFileSync(join(DATA, f), 'utf8')); } catch { return d; } };
let libVer = Date.now();
const save = (f, v) => { if (f === 'library.json') libVer++; const p = join(DATA, f); writeFileSync(p + '.tmp', JSON.stringify(v, null, 1), { mode: 0o600 }); renameSync(p + '.tmp', p); };
const DEFAULTS = { stationName: 'The Station', djName: 'your DJ', djStyle: 'dry, playful, short', timezone: 'America/Los_Angeles', siteName: 'our website',
  djEvery: 3, promoEvery: 4, promoMinutes: 30, breakIn: true, hourly: true, order: 'shuffle', liveDj: true, onlyWithListeners: true, dailyCharacters: 20000,
  voiceKey: '', voiceId: '', voiceModel: 'eleven_flash_v2_5', aiKey: '', aiModel: 'claude-haiku-5-5', sites: [] };
const SECRETS = ['voiceKey', 'aiKey'], SITE_SECRETS = ['streamKey', 'countKey'];
let settings = { ...DEFAULTS, ...load('settings.json', {}) };
let library = load('library.json', {});
let spent = load('spent.json', { day: '', chars: 0 });
const auth = load('auth.json', null) || (() => {
  const pw = process.env.DESK_PASSWORD || randomBytes(9).toString('base64url'); const salt = randomBytes(16).toString('hex');
  const a = { salt, hash: scryptSync(pw, salt, 32).toString('hex') }; save('auth.json', a);
  if (!process.env.DESK_PASSWORD) console.log('DESK PASSWORD: ' + pw); return a;
})();
const problems = []; const problem = m => { if (!m || problems[0]?.m === m) return; problems.unshift({ t: Date.now(), m }); problems.length = Math.min(problems.length, 12); console.error(m); };

/* ---------- library ---------- */
const cleanName = n => basename(String(n)).normalize('NFKC').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/^\.+/, '').replace(/\s+/g, ' ').trim().slice(-120);
const titleOf = f => basename(f, extname(f)).replace(/[_]+/g, ' ').trim();
async function addFile(kind, name) {
  const id = kind + '/' + name, path = join(DATA, kind, name), st = await fs.stat(path);
  if (library[id]?.size === st.size) return library[id];
  const i = await inspect(path);
  library[id] = { ...library[id], id, kind, name, size: st.size, title: library[id]?.title || i.title || titleOf(name), seconds: i.seconds, gain: i.gain, on: true, plays: library[id]?.plays || 0, crowd: library[id]?.crowd || 0, added: Date.now() };
  if (kind === 'promo' && !library[id].sched) seedAd(library[id]);
  save('library.json', library); return library[id];
}
// A new ad sits on the shelf until it is put on the calendar, unless the station came with a plan for it.
const PLANS = (() => { try { return JSON.parse(readFileSync(join(ROOT, 'promo', 'plans.json'), 'utf8')); } catch { return {}; } })();
function seedAd(x) { const p = PLANS[x.name]; if (p) x.title = p.title; x.link = p?.link || ''; x.sched = clean(p ? { weight: p.weight } : { grid: SHELF }); }
let scanning = false;
async function scan() {
  if (scanning) return; scanning = true;
  try {
    const seen = new Set();
    for (const k of KINDS) for (const f of await fs.readdir(join(DATA, k))) {
      if (f.startsWith('.') || !EXT.has(extname(f).toLowerCase())) continue; seen.add(k + '/' + f);
      if (library[k + '/' + f]) continue;
      const st = await fs.stat(join(DATA, k, f)); if (Date.now() - st.mtimeMs < 5000) continue; // still being copied in
      await addFile(k, f).catch(e => { problem(`${f}: ${e.message}`); library[k + '/' + f] = { id: k + '/' + f, kind: k, name: f, size: st.size, title: titleOf(f), seconds: 0, gain: 1, on: false, bad: true, plays: 0, crowd: 0 }; });
    }
    let gone = false; for (const id in library) if (!seen.has(id) && !existsSync(join(DATA, id))) { delete library[id]; gone = true; }
    if (gone) save('library.json', library);
  } catch (e) { problem('Scan: ' + e.message); } finally { scanning = false; }
}
const of = kind => Object.values(library).filter(x => x.kind === kind && x.on && !x.bad);
const asItem = x => ({ id: x.id, kind: x.kind, title: x.title, gain: x.gain, path: join(DATA, x.kind, x.name) });

/* ---------- what plays next ---------- */
let lastBreak = Date.now(), adQueue = [];
const ready = () => of('promo').filter(x => status(x, Date.now(), settings.timezone) === 'on');
const picked = new Map();
function takeAd() {
  let a; while (!a && adQueue.length) a = library[adQueue.shift()];
  a ||= choose(ready(), x => picked.get(x.id) ?? x.last ?? 0, Date.now()); if (!a) return null;
  picked.set(a.id, Date.now()); sincePromo = 0; lastBreak = Date.now(); return asItem(a);
}
const minutesDue = () => settings.promoMinutes > 0 && Date.now() - lastBreak >= settings.promoMinutes * 6e4;
let bag = [], sincePromo = 0, sinceDj = 0, played = [], djTurn = 0, lastId = '', lastHour = -1, queued = [];
function nextSong() {
  while (queued.length) { const x = library[queued.shift()]; if (x) return x; }
  const all = of('song'); if (!all.length) return null;
  bag = bag.filter(id => library[id]?.on && !library[id].bad);
  if (!bag.length) {
    bag = all.map(x => x.id);
    if (settings.order === 'shuffle') for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    else bag.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    if (bag.length > 1 && bag[0] === lastId) bag.push(bag.shift());
  }
  return library[bag.shift()];
}
const brain = {
  next() {
    if (mixer.current?.kind !== 'promo' && (adQueue.length || minutesDue() || settings.promoEvery > 0 && sincePromo >= settings.promoEvery)) { const ad = takeAd(); if (ad) return ad; }
    const s = nextSong(); if (!s) return null; lastId = s.id; return asItem(s);
  },
  // Only long mixes get broken into. Anything shorter than ten minutes waits for its own end.
  breakIn(song, at) {
    const left = (library[song.id]?.seconds || 0) - at; if (left < 45) return null;
    if (adQueue.length) return takeAd();
    return settings.breakIn && minutesDue() && at > 60 && (library[song.id]?.seconds || 0) > 600 ? takeAd() : null;
  },
  junction(cur, next) {
    if (!settings.djEvery || sinceDj < settings.djEvery) return null;
    sinceDj = 0; const heard = played.slice(-settings.djEvery); played = [];
    return makeLine(heard, next.kind === 'song' ? next.title : '');
  },
};
const mixer = new Mixer(brain);

/* ---------- listeners ---------- */
const lines = new Map(); // id -> Set of open connections
const crowd = () => lines.size;
const counts = {}; // other sites: name -> {count, at}
const liveSites = () => [{ name: settings.siteName, count: crowd() }, ...settings.sites.filter(s => counts[s.id] && Date.now() - counts[s.id].at < 150000).map(s => ({ name: s.name, count: counts[s.id].count }))];
const total = () => liveSites().reduce((n, s) => n + s.count, 0);
async function poll() {
  await Promise.all(settings.sites.map(async s => {
    try { const c = await countFor(s); if (c === null) delete counts[s.id]; else counts[s.id] = { count: c, at: Date.now() }; }
    catch (e) { problem('Listener count: ' + e.message); }
  }));
}

/* ---------- the DJ ---------- */
const said = [];
async function makeLine(heard, next, force = false) {
  const s = settings, voiceReady = s.liveDj && s.voiceKey && s.voiceId;
  if (voiceReady && (force || !s.onlyWithListeners || total() > 0)) {
    try {
      await Promise.race([poll(), new Promise(r => setTimeout(r, 2500))]); // freshest numbers, but never hold up the show
      const f = { station: s.stationName, dj: s.djName, time: clock(new Date(), s.timezone), sites: liveSites(), total: total(), played: heard, next };
      const w = await writeScript(f, s); problem(w.problem);
      const day = new Date().toISOString().slice(0, 10); if (spent.day !== day) spent = { day, chars: 0 };
      if (spent.chars + w.text.length > s.dailyCharacters) throw new Error('Daily voice limit reached, so recorded clips take over until tomorrow');
      const mp3 = await speak(w.text, s); spent.chars += w.text.length; save('spent.json', spent);
      const pcm = await decodeVoice(mp3); said.unshift({ t: Date.now(), text: w.text, by: w.by }); said.length = Math.min(said.length, 20); return pcm;
    } catch (e) { problem('DJ: ' + e.message); }
  }
  const clips = of('dj'); if (!clips.length) return null;
  const c = clips[djTurn++ % clips.length]; said.unshift({ t: Date.now(), text: c.title, by: 'recorded clip' }); said.length = Math.min(said.length, 20);
  return decodeVoice(join(DATA, 'dj', c.name));
}
let making = false;
async function talkNow() {
  if (making || mixer.talking) return 'The DJ is already on it';
  if (mixer.current?.kind !== 'song') return 'The DJ needs a song playing first';
  making = true;
  try { const pcm = await makeLine(played.slice(-settings.djEvery), '', true); if (!pcm) return 'The DJ needs a voice key or a recorded clip first'; mixer.say(pcm); return ''; }
  catch (e) { return e.message; } finally { making = false; }
}

/* ---------- show log ---------- */
let history = []; try { history = readFileSync(join(DATA, 'listeners.jsonl'), 'utf8').trim().split('\n').slice(-1440).map(l => JSON.parse(l)); } catch {}
let songCrowd = [];
const nowFile = it => { writeFileSync(join(DATA, 'nowplaying.txt.tmp'), (it.kind === 'song' ? it.title : settings.stationName).slice(0, 48) || ' '); renameSync(join(DATA, 'nowplaying.txt.tmp'), join(DATA, 'nowplaying.txt')); };
mixer.on('start', it => {
  songCrowd = []; mixer.startedAt = Date.now(); nowFile(it);
  if (it.kind === 'promo' && library[it.id]) { const x = library[it.id], d = local(Date.now(), settings.timezone).date; x.last = Date.now(); x.today = { date: d, n: (x.today?.date === d ? x.today.n : 0) + 1 }; save('library.json', library); }
  if (it.kind === 'song') { sincePromo++; sinceDj++; played.push(it.title); played = played.slice(-10); }
});
mixer.on('back', it => { songCrowd = []; nowFile(it); });
mixer.on('end', it => { const x = library[it.id]; if (!x) return; if (it.kind === 'promo') { const p = { t: Date.now(), id: it.id, title: it.title, n: Math.round((songCrowd.length ? songCrowd.reduce((a, b) => a + b, 0) / songCrowd.length : total()) * 100) / 100 }; adLog.push(p); appendFileSync(join(DATA, 'ads.jsonl'), JSON.stringify(p) + '\n'); } x.plays++; x.crowd += songCrowd.length ? songCrowd.reduce((a, b) => a + b, 0) / songCrowd.length : total(); save('library.json', library); });
mixer.on('dry', it => { if (library[it.id]) { library[it.id].bad = true; problem(`${it.title} would not play, so it is benched`); } });
const every = (ms, f) => setInterval(f, ms).unref();
every(5000, () => songCrowd.push(total()));
every(30000, poll); every(60000, scan); every(36e5, learn); every(6e5, countLinks);
every(60000, () => { const h = { t: Date.now(), n: total(), s: Object.fromEntries(liveSites().map(x => [x.name, x.count])), song: mixer.current?.title || '' }; history.push(h); history = history.slice(-1440); appendFileSync(join(DATA, 'listeners.jsonl'), JSON.stringify(h) + '\n'); });
every(1000, () => { const d = new Date(), h = d.getUTCHours(); if (lastHour < 0) lastHour = h; if (h !== lastHour && mixer.current?.kind === 'song') { lastHour = h; if (settings.hourly && d.getUTCMinutes() < 5) talkNow().then(problem); } });

/* ---------- ad numbers ---------- */
let adLog = []; try { adLog = readFileSync(join(DATA, 'ads.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(p => p.t > Date.now() - 40 * 864e5); } catch {}
let heat = { avg: Array.from({ length: 7 }, () => Array(24).fill(null)), minutes: 0 };
async function learn() {
  try { const since = Date.now() - 28 * 864e5, rows = (await fs.readFile(join(DATA, 'listeners.jsonl'), 'utf8')).split('\n').flatMap(l => { try { const r = JSON.parse(l); return r.t > since ? [r] : []; } catch { return []; } }); heat = audience(rows, settings.timezone); } catch (e) { if (e.code !== 'ENOENT') problem('Listener history: ' + e.message); }
}
// Visits and plays from the address an ad says out loud, read from the launch page's own counter.
let linkCounts = load('links.json', {}); const WEB = process.env.WEB_BASE || 'https://mohave.wtf', COUNTER = process.env.COUNT_BASE || 'https://2026-10-30-orange-scores.vercel.app';
async function countLinks() {
  const links = [...new Set(Object.values(library).filter(x => x.kind === 'promo').map(x => x.link).filter(l => /^mohave\.wtf\/[\w\-/?=]{1,80}$/.test(l || '')))]; if (!links.length) return;
  try {
    const all = (await (await fetch(COUNTER + '/api/hit', { signal: AbortSignal.timeout(15000) })).json()).visits || {}, day = local(Date.now(), settings.timezone).date;
    for (const l of links) {
      const path = l.slice(10), r = await fetch(WEB + path, { redirect: 'manual', signal: AbortSignal.timeout(10000) }), u = new URL(r.headers.get('location') || path, WEB), m = /^\/launch\/([\w-]+)$/.exec(u.pathname); if (!m) continue;
      const from = u.searchParams.get('from') || 'direct', c = linkCounts[l] ||= { days: {} }; c.visits = all[`launch.${m[1]}/v.${from}`] || 0; c.starts = all[`launch.${m[1]}/c.${from}.play`] || 0;
      c.days[day] = [c.visits, c.starts]; const keys = Object.keys(c.days).sort(); for (const k of keys.slice(0, -40)) delete c.days[k];
    }
    save('links.json', linkCounts);
  } catch (e) { problem('Ad visits: ' + e.message); }
}
function adState() {
  const now = Date.now(), tz = settings.timezone, sums = report(adLog, now, tz), ads = Object.values(library).filter(x => x.kind === 'promo').sort((a, b) => a.added - b.added || a.id.localeCompare(b.id)), can = ready();
  const next = adQueue.length ? library[adQueue[0]] : choose(can, x => picked.get(x.id) ?? x.last ?? 0, now);
  return { station: settings.stationName, now, today: local(now, tz), tz, promoEvery: settings.promoEvery, promoMinutes: settings.promoMinutes, breakIn: settings.breakIn, lastBreak, songsSince: sincePromo, song: mixer.current?.kind === 'promo' ? '' : mixer.current?.title || '', onAir: mixer.current?.kind === 'promo' ? mixer.current.id : '', listeners: total(), next: next?.title || '', audience: heat, links: linkCounts,
    ads: ads.map(x => ({ id: x.id, title: x.title, seconds: x.seconds, on: x.on, link: x.link || '', sched: x.sched || clean(), status: status(x, now, tz), queued: adQueue.includes(x.id), numbers: sums[x.id] || { plays: 0, heard: 0, weekPlays: 0, weekHeard: 0, days: {} } })) };
}

/* ---------- sending sound out ---------- */
let enc, recent = [], recentSize = 0;
function openEncoder() {
  enc = spawn('ffmpeg', ['-v', 'error', '-f', 's16le', '-ac', '2', '-ar', '44100', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '192k', '-reservoir', '0', '-write_xing', '0', '-id3v2_version', '0', '-flush_packets', '1', '-f', 'mp3', 'pipe:1'], { stdio: ['pipe', 'pipe', 'inherit'] });
  enc.stdin.on('error', () => {});
  enc.stdout.on('data', d => {
    recent.push(d); recentSize += d.length; while (recentSize - recent[0].length > 96000) recentSize -= recent.shift().length; // 4 s head start for new listeners
    for (const set of lines.values()) for (const res of set) { if (res.writableLength > 1200000) res.destroy(); else res.write(d); }
  });
  let over = false; const again = () => { if (over || closing) return; over = true; problem('Encoder restarted'); setTimeout(openEncoder, 500); };
  enc.on('error', again); enc.on('close', again);
}
let closing = false; const feeds = new Map();
function setFeeds() {
  const want = new Map(settings.sites.filter(s => s.send && s.server).map(s => [s.id, s]));
  for (const [id, f] of feeds) { const w = want.get(id); if (!w || w.server !== f.site.server || w.streamKey !== f.site.streamKey) { f.close(); feeds.delete(id); } }
  for (const [id, s] of want) if (!feeds.has(id)) feeds.set(id, new Feed(s, DATA));
}
mixer.on('block', b => { if (!enc.stdin.destroyed && enc.stdin.writableLength < 1764000) enc.stdin.write(b); for (const f of feeds.values()) f.write(b); });

/* ---------- web ---------- */
const sessions = new Map(Object.entries(load('sessions.json', {}))); const tries = [];
const sha = s => createHash('sha256').update(s).digest('hex');
const signedIn = req => { const t = /(?:^|;\s*)desk=([\w-]+)/.exec(req.headers.cookie || '')?.[1]; return !!t && (sessions.get(sha(t)) || 0) > Date.now(); };
const json = (res, code, v) => { const b = JSON.stringify(v); res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(b); };
const body = async req => { let s = ''; for await (const c of req) { s += c; if (s.length > 100000) throw Object.assign(new Error('Too big'), { code: 413 }); } try { return JSON.parse(s || '{}'); } catch { throw Object.assign(new Error('Bad request'), { code: 400 }); } };
const pub = () => { const it = mixer.current; return { station: settings.stationName, title: it ? (it.kind === 'song' ? it.title : 'A word from the station') : '', kind: it?.kind || 'quiet', listeners: total(), talking: !!mixer.voice }; };
const hide = () => { const s = structuredClone(settings); for (const k of SECRETS) s[k] = !!s[k]; for (const x of s.sites) for (const k of SITE_SECRETS) x[k] = !!x[k]; return s; };
const disk = async () => { const s = await fs.statfs(DATA); return s.bavail * s.bsize; };

function applySettings(n) {
  const s = { ...settings };
  for (const [k, d] of Object.entries(DEFAULTS)) {
    if (!(k in n) || k === 'sites') continue; const v = n[k];
    if (SECRETS.includes(k)) { if (typeof v === 'string') s[k] = v.trim(); continue; } // true/false means leave it alone
    if (typeof d === 'boolean') s[k] = !!v; else if (typeof d === 'number') { if (Number.isFinite(+v)) s[k] = Math.max(0, Math.min(1e6, Math.round(+v))); } else if (String(v).trim()) s[k] = String(v).trim().slice(0, 300);
  }
  try { new Intl.DateTimeFormat('en', { timeZone: s.timezone }); } catch { throw Object.assign(new Error('That time zone name is not real'), { code: 400 }); }
  if (Array.isArray(n.sites)) s.sites = n.sites.slice(0, 10).map(x => {
    const old = settings.sites.find(o => o.id === x.id) || {}; const str = (k, m = 500) => String(x[k] ?? '').trim().slice(0, m);
    const out = { id: old.id || randomBytes(4).toString('hex'), name: str('name', 60) || 'Another site', kind: x.kind === 'youtube' ? 'youtube' : 'other', send: !!x.send, server: str('server'), video: str('video'), countUrl: str('countUrl'), countPath: str('countPath', 100) };
    if (out.server && !/^rtmps?:\/\//.test(out.server)) throw Object.assign(new Error('A stream address starts with rtmp'), { code: 400 });
    if (out.countUrl && !/^https?:\/\//.test(out.countUrl)) throw Object.assign(new Error('A count address starts with https'), { code: 400 });
    for (const k of SITE_SECRETS) out[k] = typeof x[k] === 'string' ? x[k].trim() : old[k] || ''; return out;
  });
  settings = s; save('settings.json', s); setFeeds(); poll();
}

async function upload(req, res, kind, raw) {
  let name = cleanName(raw); if (!KINDS.includes(kind) || !name || !EXT.has(extname(name).toLowerCase())) return json(res, 400, { error: 'That is not a sound file I can play' });
  const size = Number(req.headers['content-length'] || 0); if (!size) return json(res, 411, { error: 'Empty file' });
  if (size > 300e6) return json(res, 413, { error: 'That file is over 300 MB' });
  if (await disk() - size < KEEP_FREE) return json(res, 507, { error: 'The server is down to the space saved for other projects' });
  const b = basename(name, extname(name)), e = extname(name); for (let i = 2; existsSync(join(DATA, kind, name)); i++) name = `${b} ${i}${e}`;
  const tmp = join(DATA, kind, '.' + randomBytes(6).toString('hex') + '.part');
  try {
    await new Promise((ok, bad) => { const w = createWriteStream(tmp); let n = 0; req.on('data', d => { n += d.length; if (n > size) req.destroy(); }); req.on('aborted', () => bad(new Error('Upload stopped'))); req.on('error', bad); w.on('error', bad); w.on('finish', ok); req.pipe(w); });
    await inspect(tmp); await fs.rename(tmp, join(DATA, kind, name)); json(res, 200, await addFile(kind, name));
  } catch (err) { await fs.rm(tmp, { force: true }); if (!res.headersSent && !res.destroyed) json(res, 400, { error: /ffprobe|ffmpeg/.test(err.message) ? 'That file would not open as sound' : err.message }); }
}

const PAGES = { '/': 'index.html', '/desk': 'public/desk.html', '/ads': 'public/ads.html' };
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'), p = u.pathname;
    res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'same-origin');
    if (p === '/stream') {
      if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, {});
      res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'no-store', 'access-control-allow-origin': '*', 'x-accel-buffering': 'no', connection: 'close' });
      if (req.method === 'HEAD') return res.end();
      if (crowd() >= 2000) return res.end();
      const id = /^[\w-]{8,40}$/.test(u.searchParams.get('l') || '') ? u.searchParams.get('l') : randomBytes(8).toString('hex');
      req.socket.setNoDelay(true); for (const c of recent) res.write(c);
      if (!lines.has(id)) lines.set(id, new Set()); lines.get(id).add(res);
      const bye = () => { const s = lines.get(id); if (s) { s.delete(res); if (!s.size) lines.delete(id); } }; res.on('close', bye); res.on('error', bye); return;
    }
    if (p === '/api/now') { res.setHeader('access-control-allow-origin', '*'); return json(res, 200, pub()); }
    if (PAGES[p] && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-frame-options': 'SAMEORIGIN', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'" });
      return res.end(await fs.readFile(join(ROOT, PAGES[p])));
    }
    if (!p.startsWith('/api/')) return json(res, 404, { error: 'Nothing here' });
    if (req.method !== 'GET' && req.headers['x-station'] !== '1') return json(res, 403, { error: 'Blocked' });
    if (p === '/api/login' && req.method === 'POST') {
      const now = Date.now(); while (tries.length && now - tries[0] > 300000) tries.shift();
      if (tries.length >= 15) return json(res, 429, { error: 'Too many tries. Wait five minutes.' });
      const { password } = await body(req), h = scryptSync(String(password || ''), auth.salt, 32);
      if (!timingSafeEqual(h, Buffer.from(auth.hash, 'hex'))) { tries.push(now); return json(res, 401, { error: 'Wrong password' }); }
      const t = randomBytes(24).toString('base64url'); for (const [k, v] of sessions) if (v < now) sessions.delete(k);
      sessions.set(sha(t), now + 90 * 864e5); save('sessions.json', Object.fromEntries(sessions));
      res.setHeader('set-cookie', `desk=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7776000${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`); return json(res, 200, { ok: true });
    }
    if (!signedIn(req)) return json(res, 401, { error: 'Sign in first' });
    if (p === '/api/state') return json(res, 200, { ...pub(), position: mixer.position, seconds: library[mixer.current?.id]?.seconds || 0, sites: liveSites(), feeds: settings.sites.map(s => ({ id: s.id, name: s.name, status: feeds.get(s.id)?.status || 'off', problem: feeds.get(s.id)?.problem || '' })),
      said, problems, histVer: history.at(-1)?.t || 0, history: Number(u.searchParams.get('hist')) === (history.at(-1)?.t || 0) ? undefined : history.map(h => [h.t, h.n]), spent: spent.day === new Date().toISOString().slice(0, 10) ? spent.chars : 0, ads: Object.fromEntries(Object.values(library).filter(x => x.kind === 'promo').map(x => [x.id, status(x, Date.now(), settings.timezone)])), free: await disk(), keep: KEEP_FREE, libVer, library: Number(u.searchParams.get('lib')) === libVer ? undefined : Object.values(library).map(({ gain, ...x }) => x), settings: hide() });
    if (p === '/api/ads') return json(res, 200, adState());
    if (p === '/api/listen') {
      const id = u.searchParams.get('id') || '', x = Object.hasOwn(library, id) && library[id]; if (!x) return json(res, 404, { error: 'That one is gone' });
      const f = await fs.readFile(join(DATA, x.kind, x.name)); if (f.length > 60e6) return json(res, 413, { error: 'Too long to preview' });
      const type = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac' }[extname(x.name).toLowerCase()] || 'audio/ogg', r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
      if (r && +r[1] < f.length) { const end = Math.min(r[2] ? +r[2] : f.length - 1, f.length - 1); res.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${r[1]}-${end}/${f.length}`, 'content-length': end - r[1] + 1 }); return res.end(f.subarray(+r[1], end + 1)); }
      res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': f.length }); return res.end(f);
    }
    if (req.method === 'PUT' && p === '/api/upload') return await upload(req, res, u.searchParams.get('kind'), u.searchParams.get('name') || '');
    if (req.method !== 'POST') return json(res, 405, {});
    const b = await body(req);
    if (p === '/api/skip') { mixer.skip(); return json(res, 200, { ok: true }); }
    if (p === '/api/talk') { const e = await talkNow(); return json(res, e ? 409 : 200, e ? { error: e } : { ok: true }); }
    if (p === '/api/settings') { applySettings(b); return json(res, 200, hide()); }
    if (p === '/api/item') {
      const x = Object.hasOwn(library, b.id) && library[b.id]; if (!x) return json(res, 404, { error: 'That one is gone' });
      if (b.remove) { await fs.rm(join(DATA, x.kind, x.name), { force: true }); delete library[x.id]; }
      if (typeof b.on === 'boolean') { x.on = b.on; if (b.on) x.bad = false; }
      if (typeof b.title === 'string' && b.title.trim()) x.title = b.title.trim().slice(0, 150);
      if (b.sched && x.kind === 'promo') x.sched = clean({ ...x.sched, ...b.sched });
      if (typeof b.link === 'string' && x.kind === 'promo') { x.link = b.link.trim().replace(/^https?:\/\//, '').slice(0, 100); countLinks(); }
      if (b.now && x.kind === 'promo') { if (x.bad) throw Object.assign(new Error('That one would not play'), { code: 409 }); if (!adQueue.includes(x.id)) adQueue.push(x.id); }
      if (b.next && x.kind === 'song') queued.push(x.id);
      save('library.json', library); return json(res, 200, { ok: true });
    }
    json(res, 404, { error: 'Nothing here' });
  } catch (e) { if (!res.headersSent) json(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: e.code ? e.message : 'Something broke' }); if (!e.code) problem(e.message); }
});
server.requestTimeout = 0; server.headersTimeout = 20000;

const quit = () => { if (closing) return; closing = true; mixer.stop(); for (const f of feeds.values()) f.close(); enc.kill('SIGKILL'); process.exit(0); };
process.on('SIGTERM', quit); process.on('SIGINT', quit);
for (const x of Object.values(library)) if (x.kind === 'promo' && !x.sched?.grid) { if (PLANS[x.name]) seedAd(x); else { x.sched = clean(); x.link ||= ''; } } // ads from before the calendar carry on
save('library.json', library);
await scan(); await learn(); countLinks(); openEncoder(); setFeeds(); poll(); mixer.start();
server.listen(PORT, HOST, () => console.log(`Station on ${HOST}:${PORT}`));

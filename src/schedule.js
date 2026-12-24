// BLUE PHONE EDIT: the ad calendar. When each ad may play, how often, and who heard it.
// A plan is { from, to, grid, weight, max, goal }. from and to are exact moments. grid is one number per weekday, Sunday first,
// with one bit per hour, read in the station's own time zone. An ad with an empty grid sits on the shelf.
export const ALWAYS = Array(7).fill(0xffffff), SHELF = Array(7).fill(0);
const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const bad = m => Object.assign(new Error(m), { code: 400 });

export function clean(s = {}) {
  const when = v => { if (v === '' || v == null) return 0; const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 4e12) throw bad('That date did not read right'); return Math.round(n); };
  const whole = (v, top) => Math.max(0, Math.min(top, Math.round(Number(v) || 0)));
  let grid = s.grid;
  if (grid === undefined) grid = ALWAYS;
  if (!Array.isArray(grid) || grid.length !== 7 || grid.some(n => !Number.isInteger(n) || n < 0 || n > 0xffffff)) throw bad('That calendar did not read right');
  const out = { from: when(s.from), to: when(s.to), grid: [...grid], weight: [0.5, 1, 2].includes(Number(s.weight)) ? Number(s.weight) : 1, max: whole(s.max, 1000), goal: whole(s.goal, 1e6) };
  if (out.from && out.to && out.to <= out.from) throw bad('It ends before it starts');
  return out;
}

const fmt = new Map();
export function local(t, tz) {
  let f = fmt.get(tz); if (!f) fmt.set(tz, f = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }));
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map(x => [x.type, x.value]));
  return { day: NAMES.indexOf(p.weekday), hour: Number(p.hour), date: `${p.year}-${p.month}-${p.day}` };
}

// 'on' means it may play right now. Anything else says why not.
export function status(x, now, tz) {
  if (x.bad) return 'broken'; if (!x.on) return 'off';
  const s = x.sched || clean(); if (!s.grid.some(Boolean)) return 'shelf';
  if (s.from && now < s.from) return 'waiting'; if (s.to && now >= s.to) return 'over';
  const l = local(now, tz); if (!(s.grid[l.day] >> l.hour & 1)) return 'hours';
  if (s.max && x.today?.date === l.date && x.today.n >= s.max) return 'full';
  return 'on';
}

// Whoever is most overdue goes next. An ad set to play more is overdue sooner.
export function choose(ads, last, now) {
  const due = x => (now - (last(x) || 0)) * (x.sched?.weight || 1);
  return ads.reduce((m, x) => !m || due(x) > due(m) ? x : m, null);
}

// Turns the play log into plays and listens by ad and by day.
export function report(log, now, tz, days = 35) {
  const out = {}, start = now - days * 864e5;
  for (const p of log) {
    if (p.t < start) continue; const d = local(p.t, tz).date, a = out[p.id] ||= { plays: 0, heard: 0, weekPlays: 0, weekHeard: 0, days: {} }, k = a.days[d] ||= { p: 0, h: 0, at: [] };
    a.plays++; a.heard += p.n; k.p++; k.h += p.n; k.at.push(p.t); if (p.t > now - 7 * 864e5) { a.weekPlays++; a.weekHeard += p.n; }
  }
  return out;
}

// Average listeners for each hour of the week, from one reading a minute.
export function audience(readings, tz) {
  const sum = Array.from({ length: 7 }, () => Array(24).fill(0)), n = Array.from({ length: 7 }, () => Array(24).fill(0)); let key = -1, l;
  for (const r of readings) { const h = Math.floor(r.t / 9e5); if (h !== key) { key = h; l = local(r.t, tz); } sum[l.day][l.hour] += r.n; n[l.day][l.hour]++; }
  return { avg: sum.map((d, i) => d.map((v, h) => n[i][h] ? Math.round(v / n[i][h] * 100) / 100 : null)), minutes: n.flat().reduce((a, b) => a + b, 0) };
}

// BLUE PHONE EDIT: when each ad is allowed on the air.
// A schedule is { from, to, days, start, end, max }. from and to are exact moments, days and hours are read in the station's own time zone.
export const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const bad = m => Object.assign(new Error(m), { code: 400 });

export function clean(s = {}) {
  const when = v => { if (v === '' || v == null) return 0; const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 4e12) throw bad('That date did not read right'); return Math.round(n); };
  const hour = v => { if (!v) return ''; if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw bad('That time did not read right'); return v; };
  const out = { from: when(s.from), to: when(s.to), days: [...new Set((Array.isArray(s.days) ? s.days : []).map(Number))].filter(d => Number.isInteger(d) && d >= 0 && d <= 6).sort(), start: hour(s.start), end: hour(s.end), max: Math.max(0, Math.min(1000, Math.round(Number(s.max) || 0))) };
  if (out.days.length === 7) out.days = [];
  if (out.from && out.to && out.to <= out.from) throw bad('It ends before it starts');
  if (!!out.start !== !!out.end) throw bad('Pick both hours or leave both empty');
  if (out.start && out.start === out.end) throw bad('Those two hours are the same');
  return out;
}

export function local(t, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t)).map(x => [x.type, x.value]));
  return { day: NAMES.indexOf(p.weekday), hm: `${p.hour}:${p.minute}`, date: `${p.year}-${p.month}-${p.day}` };
}

// 'on' means it may play right now. Anything else says why not.
export function status(x, now, tz) {
  if (x.bad) return 'broken'; if (!x.on) return 'benched';
  const s = x.sched || {}; if (s.from && now < s.from) return 'waiting'; if (s.to && now >= s.to) return 'over';
  const l = local(now, tz); let day = l.day;
  if (s.start) {
    const late = s.start > s.end; // runs past midnight, so the small hours belong to the day before
    if (late ? l.hm < s.start && l.hm >= s.end : l.hm < s.start || l.hm >= s.end) return 'hours';
    if (late && l.hm < s.end) day = (day + 6) % 7;
  }
  if (s.days?.length && !s.days.includes(day)) return 'day';
  if (s.max && x.today?.date === l.date && x.today.n >= s.max) return 'full';
  return 'on';
}

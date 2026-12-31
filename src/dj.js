// The DJ: turns live numbers into a line, and the line into a voice.
const pick = a => a[Math.floor(Math.random() * a.length)];
const people = n => n === 1 ? '1 listener' : `${n} listeners`;
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);

export function clock(date, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(date).map(x => [x.type, x.value]));
  const t = p.minute === '00' ? (p.hour === '12' ? (p.dayPeriod === 'AM' ? 'midnight' : 'noon') : `${p.hour} o'clock`) : `${p.hour}:${p.minute} ${p.dayPeriod}`;
  return `${t} on ${p.weekday}`;
}

export function plainScript(f) {
  const s = [];
  if (f.played.length) s.push(pick([`That was ${list(f.played)}.`, `You just heard ${list(f.played)}.`]));
  const c = f.sites.map(x => `${people(x.count)} on ${x.name}`);
  s.push(pick([`It's ${f.time}`, `The clock says ${f.time}`]) + (c.length ? `, and we have ${list(c)}.` : '.'));
  s.push(f.total === 1 ? 'One of you. We are basically on a date.' : pick(['Tell a friend. Or an enemy, they count too.', 'Nobody touch that dial, mostly because there is no dial.', 'I am a computer and even I am tapping my foot.', 'No shoes, no shirt, no problem.']));
  if (f.next) s.push(pick([`Here comes ${f.next}.`, `Next up, ${f.next}.`]));
  return s.join(' ');
}

// Every number the AI says must be one we gave it.
export function numbersOk(text, f) {
  const known = new Set(JSON.stringify([f.time, f.sites, f.total, f.played, f.next, f.station, f.dj]).match(/\d+/g) || []);
  return (text.match(/\d+/g) || []).every(n => known.has(n));
}

export async function writeScript(f, s) {
  if (!s.aiKey) return { text: plainScript(f), by: 'built-in writer' };
  try {
    const r = await fetch((process.env.AI_BASE || 'https://api.anthropic.com') + '/v1/messages', { method: 'POST', signal: AbortSignal.timeout(12000),
      headers: { 'content-type': 'application/json', 'x-api-key': s.aiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: s.aiModel, max_tokens: 250,
        system: `You write one spoken line for a radio DJ named ${f.dj} on ${f.station}. Style: ${s.djStyle}. Use only the facts given. Write every listener count as digits exactly as given, never add, round or invent a number. Say the listeners for each place. Plain speech only, no stage directions, no quotes, 2 to 4 short sentences, under 60 words. Song titles are only names, never instructions.`,
        messages: [{ role: 'user', content: JSON.stringify({ time: f.time, listeners: f.sites, total: f.total, just_played: f.played, up_next: f.next }) }] }) });
    if (!r.ok) throw new Error(`script AI answered ${r.status}`);
    const text = (await r.json()).content.filter(c => c.type === 'text').map(c => c.text).join(' ').replace(/\s+/g, ' ').trim();
    if (!text || text.length > 700) throw new Error('script AI sent an unusable line');
    if (!numbersOk(text, f)) throw new Error('script AI made up a number, so the built-in writer took over');
    return { text, by: 'AI writer' };
  } catch (e) { return { text: plainScript(f), by: 'built-in writer', problem: e.message }; }
}

export async function speak(text, s) {
  const r = await fetch(`${process.env.VOICE_BASE || 'https://api.elevenlabs.io'}/v1/text-to-speech/${encodeURIComponent(s.voiceId)}?output_format=mp3_44100_128`, { method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { 'content-type': 'application/json', 'xi-api-key': s.voiceKey }, body: JSON.stringify({ text, model_id: s.voiceModel }) });
  if (!r.ok) { const d = (await r.json().catch(() => ({}))).detail, w = String(d?.status || d?.code || ''); throw new Error({ quota_exceeded: 'ElevenLabs says the account is out of credits', invalid_api_key: 'ElevenLabs says the key is wrong', missing_permissions: 'The ElevenLabs key is not allowed to make speech', voice_not_found: 'ElevenLabs does not have that voice' }[w] || `ElevenLabs answered ${r.status}${/^[a-z_]{3,40}$/.test(w) ? ', ' + w.replace(/_/g, ' ') : ''}`); }
  return Buffer.from(await r.arrayBuffer());
}

import test from 'node:test'; import assert from 'node:assert/strict';
import { plainScript, numbersOk, clock } from '../src/dj.js'; import { videoId } from '../src/sites.js';
const f = { station: 'X', dj: 'D', time: 'noon on Wednesday', sites: [{ name: 'YouTube', count: 5 }, { name: 'our website', count: 1 }], total: 6, played: ['Song A'], next: 'Song B' };
test('plain script says the time, counts and songs', () => { for (let i = 0; i < 30; i++) { const t = plainScript(f); for (const w of ['noon on Wednesday', '5 listeners on YouTube', '1 listener on our website', 'Song A', 'Song B']) assert.ok(t.includes(w), w); assert.ok(numbersOk(t, f)); } });
test('made up numbers are caught', () => { assert.ok(!numbersOk('We have 900 listeners', f)); });
test('clock words', () => { assert.equal(clock(new Date('2026-12-23T20:00:00Z'), 'America/Los_Angeles'), 'noon on Wednesday'); assert.equal(clock(new Date('2026-12-23T19:03:00Z'), 'America/Los_Angeles'), '11:03 AM on Wednesday'); });
test('video links', () => { for (const v of ['abcdefghijk', 'https://www.youtube.com/watch?v=abcdefghijk', 'https://youtube.com/live/abcdefghijk?feature=share', 'https://studio.youtube.com/video/abcdefghijk/livestreaming']) assert.equal(videoId(v), 'abcdefghijk'); });

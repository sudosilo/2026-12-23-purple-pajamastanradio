// PURPLE EDIT: plays a song from its layers on the listener's own phone, so every layer can be changed while it plays.
class Layers {
  constructor(home) { this.home = home; this.on = false; }
  async open(track, live, ended) {
    this.track = track; this.live = live; this.ended = ended; const C = window.AudioContext || window.webkitAudioContext; this.ctx ||= new C({ latencyHint: 'playback' }); this.ctx.resume();
    const r = await fetch(this.home + 'api/layers?track=' + track); if (!r.ok) throw new Error('no layers'); this.info = await r.json();
    if (this.bend === undefined) this.bend = await (this.ctx.audioWorklet?.addModule('pitch.js') ?? Promise.reject()).then(() => true, () => false);
    this.out = this.ctx.createGain(); this.out.gain.value = 0; this.vol = this.ctx.createGain(); this.vol.gain.value = this.loud ?? 1; const cap = this.ctx.createDynamicsCompressor(); Object.assign(cap.threshold, { value: -3 }); cap.knee.value = 2; cap.ratio.value = 20; cap.attack.value = .003; cap.release.value = .15; this.cap = cap;
    this.out.connect(cap).connect(this.vol).connect(this.ctx.destination); this.rows = this.info.stems.map(s => { const c = this.ctx, o = { ...s, set: { level: 100, pitch: 0, bass: 0, treble: 0 } }; o.in = c.createGain(); o.lo = c.createBiquadFilter(); o.lo.type = 'lowshelf'; o.lo.frequency.value = 220; o.hi = c.createBiquadFilter(); o.hi.type = 'highshelf'; o.hi.frequency.value = 3500; o.g = c.createGain(); o.g.gain.value = this.info.gain;
      if (this.bend) { o.p = new AudioWorkletNode(c, 'pitch', { outputChannelCount: [2] }); o.in.connect(o.p).connect(o.lo); } else o.in.connect(o.lo); o.an = c.createAnalyser(); o.an.fftSize = 2048; o.an.smoothingTimeConstant = .6; o.db = new Float32Array(o.an.frequencyBinCount); o.lo.connect(o.hi).connect(o.g).connect(this.out); o.g.connect(o.an); return o; });
    this.got = new Map(); this.src = new Set(); return this.rows;
  }
  // Waits until the pieces it needs are here, then comes in at the spot the live station has reached by then.
  async begin() {
    const L = this.info.len, my = this.run = {}; this.on = true; let at = this.live() + 1.5; if (at < 0) at = 0;
    for (let go = 0; ; go++) { const n = Math.floor(at / L); await Promise.all([this.fetch(n), at % L > L - 3 ? this.fetch(n + 1) : 0]); if (this.run !== my) return false; const now = Math.max(0, this.live()); if (Math.floor(now / L) <= n + (at % L > L - 3 ? 1 : 0)) { at = Math.max(at, now); break; } if (go > 3) throw new Error('too slow'); at = now + 2; }
    if (at > this.info.seconds - 3) throw new Error('nearly over'); this.zero = this.ctx.currentTime + Math.max(.06, at - this.live()) - at; this.next = Math.floor(at / L); this.pump(); this.timer = setInterval(() => this.pump(), 500); this.at = at; return Math.max(0, this.zero + at - this.ctx.currentTime);
  }
  get position() { return this.ctx.currentTime - this.zero; }
  fetch(n) {
    if (n * this.info.len >= this.info.seconds) return Promise.resolve([]); if (this.got.has(n)) return this.got.get(n);
    const one = async (s, k = 0) => { if (!s.has[n]) return null; try { const r = await fetch(`${this.home}api/layer?track=${this.track}&k=${s.k}&n=${n}`); if (!r.ok) throw new Error(r.status); return await this.ctx.decodeAudioData(await r.arrayBuffer()); } catch (e) { if (k > 2 || !this.on) throw e; await new Promise(r => setTimeout(r, 400 * 2 ** k)); return one(s, k + 1); } };
    const p = Promise.all(this.rows.map(s => one(s))); p.catch(() => {}); this.got.set(n, p); return p;
  }
  pump() {
    const L = this.info.len, my = this.run; if (this.position > this.info.seconds - .2) return this.ended('over');
    while (this.next * L < this.position + 14 && this.next * L < this.info.seconds) { const n = this.next++; this.fetch(n).then(b => { if (this.run === my) this.put(n, b); }, () => { if (this.run === my) this.ended('lost'); }); this.got.delete(n - 2); }
  }
  put(n, bufs) {
    const L = this.info.len, X = .006, c = this.ctx, from = this.zero + n * L - X, end = this.zero + (n + 1) * L + X, now = c.currentTime + .01, late = Math.max(0, now - from); if (now > end - .05) return;
    bufs.forEach((b, i) => { if (!b) return; const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.connect(g).connect(this.rows[i].in); const t = from + late; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 2 * X); g.gain.setValueAtTime(1, end - 2 * X); g.gain.linearRampToValueAtTime(0, end); s.start(t, this.info.pad - X + late); s.stop(end + .01); this.src.add(s); s.onended = () => { this.src.delete(s); g.disconnect(); }; });
  }
  fade(to, sec, wait = 0) { const g = this.out.gain, t = this.ctx.currentTime + wait; g.cancelScheduledValues(0); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(to, t + sec); }
  change(s, f, v) { s.set[f] = v; const t = this.ctx.currentTime, a = (p, x) => p.setTargetAtTime(x, t, .03); if (f === 'level') a(s.g.gain, this.info.gain * v / 100); else if (f === 'bass') a(s.lo.gain, v); else if (f === 'treble') a(s.hi.gain, v); else if (s.p) s.p.parameters.get('semis').value = v; }
  volume(v) { this.loud = v; if (this.vol) this.vol.gain.value = v; }
  close(sec = .5) { if (!this.out) return; this.on = false; this.run = null; clearInterval(this.timer); this.fade(0, sec); const o = this.out, v = this.vol, S = [...this.src], R = this.rows; this.out = this.vol = null; this.got.clear(); this.src = new Set(); setTimeout(() => { S.forEach(s => { try { s.stop(); } catch {} }); R.forEach(r => { r.p?.port.postMessage(0); r.g.disconnect(); }); o.disconnect(); v.disconnect(); if (!this.on && !this.out) this.ctx.suspend(); }, sec * 1000 + 100); }
}

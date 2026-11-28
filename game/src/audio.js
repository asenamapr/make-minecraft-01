// Every sound is synthesised in WebAudio when it plays: no audio files, no network. Blocks have a
// short noisy crunch, gems a rising bell, the flip a swept whoosh, and the ending screens their own
// little tunes.

export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.wind = null;
    this.windFilter = null;
    this.flipped = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Ctx) return null;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.32;
    // A gentle limiter keeps a burst of block breaks from clipping.
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.knee.value = 12;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.18;
    this.master.connect(limiter).connect(this.ctx.destination);
    this.startWind();
    return this.ctx;
  }

  /** Silence everything, wind included, without tearing down the graph. */
  setMuted(muted) {
    this.muted = Boolean(muted);
    if (!this.master || !this.ctx) return;
    const gain = this.master.gain;
    gain.cancelScheduledValues(this.ctx.currentTime);
    gain.setValueAtTime(gain.value, this.ctx.currentTime);
    gain.linearRampToValueAtTime(this.muted ? 0 : 0.32, this.ctx.currentTime + 0.12);
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /** A quiet looping wind under the game, higher and thinner once gravity turns over. */
  startWind() {
    if (this.wind || !this.ctx) return;
    const ctx = this.ctx;
    const frames = Math.floor(ctx.sampleRate * 4);
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < frames; i += 1) {
      // Brown-ish noise is softer than white noise for a wind bed.
      last = (last + (Math.random() * 2 - 1) * 0.06) * 0.995;
      data[i] = last;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const gain = ctx.createGain();
    gain.gain.value = 0.5;
    source.connect(filter).connect(gain).connect(this.master);
    source.start();
    this.wind = source;
    this.windFilter = filter;
  }

  setFlip(flipped) {
    if (flipped === this.flipped) return;
    this.flipped = flipped;
    if (!this.windFilter || !this.ctx) return;
    // Slide the wind's filter over a moment so the world turning over is audible.
    this.windFilter.frequency.cancelScheduledValues(this.ctx.currentTime);
    this.windFilter.frequency.linearRampToValueAtTime(
      flipped ? 980 : 420,
      this.ctx.currentTime + 0.7,
    );
  }

  noise(duration, gain, filterHz, type = 'lowpass') {
    const ctx = this.ensure();
    if (!ctx) return;
    const frames = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterHz;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(gain, ctx.currentTime);
    amp.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    source.connect(filter).connect(amp).connect(this.master);
    source.start();
  }

  tone(freq, duration, gain = 0.2, type = 'sine', when = 0, glide = null) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (glide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, glide), t + duration);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.02, duration * 0.2));
    amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(amp).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  play(name, colorHint = 0) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx) return;
    switch (name) {
      case 'break':
        this.noise(0.16, 0.7, 620 + (colorHint % 520) + Math.random() * 120);
        this.tone(110 + (colorHint % 90) + Math.random() * 20, 0.1, 0.12, 'triangle', 0, 60);
        break;
      case 'place':
        this.tone(320, 0.06, 0.18, 'square', 0, 220);
        this.noise(0.05, 0.25, 1800);
        break;
      case 'mine':
        this.noise(0.04, 0.2 + Math.random() * 0.06, 1050 + Math.random() * 500);
        break;
      case 'crystal':
        this.tone(660, 0.22, 0.2, 'sine');
        this.tone(880, 0.24, 0.18, 'sine', 0.07);
        this.tone(1320, 0.3, 0.14, 'sine', 0.14);
        this.noise(0.2, 0.12, 4200, 'highpass');
        break;
      case 'flip':
        this.noise(0.55, 0.5, 320, 'bandpass');
        this.tone(180, 0.5, 0.16, 'sine', 0, 720);
        this.tone(90, 0.55, 0.12, 'triangle', 0.02, 240);
        break;
      case 'jump':
        this.tone(260, 0.1, 0.1, 'triangle', 0, 380);
        break;
      case 'hurt':
        this.tone(220, 0.35, 0.28, 'sawtooth', 0, 70);
        this.noise(0.3, 0.4, 260);
        break;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.5, 0.2, 'sine', i * 0.12));
        [523, 784].forEach((f) => this.tone(f * 2, 0.8, 0.08, 'triangle', 0.5));
        break;
      case 'fail':
        [240, 190, 150].forEach((f, i) => this.tone(f, 0.4, 0.2, 'triangle', i * 0.18, f * 0.8));
        break;
      case 'gate':
        this.tone(300, 1.2, 0.12, 'sine', 0, 900);
        this.noise(1.0, 0.2, 2400, 'highpass');
        break;
      case 'ui':
        this.tone(540, 0.08, 0.12, 'square');
        break;
    }
  }
}

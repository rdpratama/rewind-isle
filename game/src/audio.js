// Rewind Isle's sounds: every effect is synthesised with WebAudio, no
// audio files, no network. A tiny envelope helper turns an oscillator into
// a thock, a chime or a whoosh. Sound starts only after the player's first
// click (browsers require a gesture), and M mutes everything.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  /** Create the context on first user gesture; safe to call any time. */
  ensure() {
    if (!this.ctx) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  /** One oscillator note with an exponential decay envelope. */
  tone(freq, dur, type = 'sine', gain = 0.12, slideTo = null, delay = 0) {
    if (this.muted || !this.ctx) return;
    try {
      const t0 = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t0 + dur);
      g.gain.setValueAtTime(gain, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    } catch {
      // Audio is decoration; a failure never stops the game.
    }
  }

  /** A short filtered noise burst, for mining and footsteps. */
  noise(dur, gain = 0.15, freq = 1200, delay = 0) {
    if (this.muted || !this.ctx) return;
    try {
      const t0 = this.ctx.currentTime + delay;
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gain, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.ctx.destination);
      src.start(t0);
    } catch {
      // Audio is decoration; a failure never stops the game.
    }
  }

  mine() { this.noise(0.09, 0.2, 900); this.tone(140, 0.08, 'triangle', 0.1, 70); }
  place() { this.tone(320, 0.07, 'square', 0.07, 240); this.noise(0.05, 0.08, 2400); }
  shard() { this.tone(880, 0.16, 'sine', 0.14); this.tone(1318, 0.22, 'sine', 0.12, null, 0.09); this.tone(1760, 0.3, 'sine', 0.1, null, 0.18); }
  rewind() { this.tone(1200, 0.55, 'sawtooth', 0.05, 140); this.tone(600, 0.5, 'sine', 0.08, 1800); }
  fall() { this.tone(500, 0.7, 'sine', 0.12, 90); }
  click() { this.tone(660, 0.05, 'square', 0.06); }
  win() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.28, 'sine', 0.13, null, i * 0.13)); }
  lose() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.11, null, i * 0.16)); }
  denied() { this.tone(180, 0.12, 'square', 0.08, 140); }
}

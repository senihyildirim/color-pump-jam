// Tiny synthesized sound effects (WebAudio). No audio files.

const POP_SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

export class Sfx {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.lastPour = 0;
    this.lastPop = 0;
    this.streak = 0;
  }

  // Browsers only allow audio after a user gesture; call this from one.
  unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  ready() {
    return this.enabled && this.ctx && this.ctx.state === 'running';
  }

  tone({ freq, to = freq, dur = 0.12, type = 'sine', gain = 0.2, delay = 0 }) {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to !== freq) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  noiseBuffer() {
    if (!this.noise) {
      const length = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    return this.noise;
  }

  // A band of noise that sweeps from one pitch to another.
  hiss({ from, to, dur, gain, q = 1.2, delay = 0 }) {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + dur);
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.06, dur * 0.3));
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(amp).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  // A bottle leaves the rack for a slot.
  whoosh() {
    this.hiss({ from: 500, to: 2400, dur: 0.3, gain: 0.16 });
    this.tone({ freq: 392, to: 587, dur: 0.1, type: 'triangle', gain: 0.14 });
  }

  // It lands in the slot.
  dock() {
    this.tone({ freq: 220, to: 150, dur: 0.09, type: 'sine', gain: 0.2 });
    this.tone({ freq: 880, dur: 0.05, type: 'triangle', gain: 0.07 });
  }

  // Water runs into a tank: the pitch climbs as it fills, with a glug for
  // every cell. Pours that start together share one sound.
  pour(units, dur) {
    if (!this.ready() || this.ctx.currentTime - this.lastPour < 0.05) return;
    this.lastPour = this.ctx.currentTime;
    this.hiss({ from: 700, to: 1900, dur, gain: 0.1, q: 2.2 });
    const step = (dur - 0.12) / units;
    for (let i = 0; i < units; i++) {
      const freq = 300 * 2 ** ((i * 2) / 12);
      this.tone({ freq, to: freq * 1.7, dur: 0.08, type: 'sine', gain: 0.13, delay: 0.1 + i * step });
    }
  }

  // A full tank pops. Pops in quick succession climb a scale.
  pop() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPop < 0.03) return;
    this.streak = now - this.lastPop < 1.6 ? this.streak + 1 : 0;
    this.lastPop = now;
    const semis = POP_SCALE[Math.min(this.streak, POP_SCALE.length - 1)];
    const freq = 523.25 * 2 ** (semis / 12);
    this.tone({ freq, to: freq * 1.5, dur: 0.13, type: 'triangle', gain: 0.24 });
    this.tone({ freq: freq * 2, dur: 0.2, type: 'sine', gain: 0.1, delay: 0.05 });
    this.hiss({ from: 2600, to: 900, dur: 0.2, gain: 0.12, q: 0.8 });
  }

  // Tanks drop onto the ones below.
  land() {
    this.tone({ freq: 130, to: 80, dur: 0.1, type: 'sine', gain: 0.2 });
  }

  // An empty bottle goes.
  leave() {
    this.tone({ freq: 700, to: 1100, dur: 0.08, type: 'sine', gain: 0.09 });
  }

  thud() {
    this.tone({ freq: 150, to: 85, dur: 0.12, type: 'sine', gain: 0.24 });
  }

  // The slots are nearly full.
  warn() {
    this.tone({ freq: 880, to: 660, dur: 0.14, type: 'triangle', gain: 0.16 });
  }

  click() {
    this.tone({ freq: 660, to: 880, dur: 0.07, type: 'triangle', gain: 0.18 });
  }

  win() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
      this.tone({ freq, dur: 0.28, type: 'triangle', gain: 0.24, delay: i * 0.09 });
    });
  }

  lose() {
    [392, 330, 262, 196].forEach((freq, i) => {
      this.tone({ freq, to: freq * 0.94, dur: 0.3, type: 'sine', gain: 0.24, delay: i * 0.14 });
    });
  }
}

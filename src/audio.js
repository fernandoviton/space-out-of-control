// Fully synthesized sound effects (WebAudio), no audio files needed.
import { STORE } from './storage.js';

export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem(STORE.muted) === '1';
    this.last = {};
    this.volume = 0.55;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem(STORE.muted, this.muted ? '1' : '0');
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    return this.muted;
  }

  out(pan) {
    const ctx = this.ctx;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan || 0;
      p.connect(this.master);
      return p;
    }
    return this.master;
  }

  tone({ type = 'sine', f0 = 440, f1 = f0, dur = 0.2, vol = 0.2, pan = 0, attack = 0.005, delay = 0 }) {
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.out(pan));
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noise({ dur = 0.3, vol = 0.3, type = 'lowpass', f0 = 2000, f1 = f0, q = 1, pan = 0, attack = 0.005, delay = 0 }) {
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.out(pan));
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  play(name, pan = 0) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const minGap = name === 'blaster' || name === 'arc' ? 0.045 : 0.03;
    if (this.last[name] && now - this.last[name] < minGap) return;
    this.last[name] = now;
    const T = (o) => this.tone({ pan, ...o });
    const N = (o) => this.noise({ pan, ...o });
    switch (name) {
      case 'blaster':
        T({ type: 'square', f0: 1500, f1: 420, dur: 0.08, vol: 0.05 });
        T({ type: 'sine', f0: 900, f1: 300, dur: 0.09, vol: 0.07 });
        break;
      case 'scatter':
        N({ dur: 0.16, vol: 0.32, type: 'bandpass', f0: 3000, f1: 700, q: 0.8 });
        T({ type: 'square', f0: 260, f1: 60, dur: 0.12, vol: 0.08 });
        break;
      case 'orb':
        T({ type: 'sine', f0: 190, f1: 50, dur: 0.55, vol: 0.38 });
        T({ type: 'sawtooth', f0: 380, f1: 110, dur: 0.3, vol: 0.06 });
        N({ dur: 0.35, vol: 0.2, f0: 1400, f1: 200 });
        break;
      case 'missile':
        N({ dur: 0.4, vol: 0.18, type: 'bandpass', f0: 500, f1: 2400, q: 1.5 });
        T({ type: 'triangle', f0: 220, f1: 660, dur: 0.22, vol: 0.06 });
        break;
      case 'flak':
        N({ dur: 0.32, vol: 0.38, type: 'bandpass', f0: 1800, f1: 400, q: 0.7 });
        T({ type: 'square', f0: 170, f1: 40, dur: 0.22, vol: 0.1 });
        break;
      case 'arc':
        N({ dur: 0.1, vol: 0.22, type: 'bandpass', f0: 3800, f1: 2200, q: 2 });
        T({ type: 'sawtooth', f0: 800 + Math.random() * 900, f1: 180, dur: 0.08, vol: 0.06 });
        break;
      case 'emp':
        T({ type: 'sine', f0: 1100, f1: 40, dur: 0.85, vol: 0.32 });
        N({ dur: 1.0, vol: 0.32, f0: 5000, f1: 300 });
        T({ type: 'square', f0: 60, f1: 30, dur: 0.6, vol: 0.08 });
        break;
      case 'mine':
        T({ type: 'sine', f0: 700, f1: 520, dur: 0.08, vol: 0.09 });
        T({ type: 'triangle', f0: 120, f1: 80, dur: 0.1, vol: 0.12 });
        break;
      case 'mineArm':
        T({ type: 'square', f0: 1400, f1: 1400, dur: 0.05, vol: 0.04 });
        T({ type: 'square', f0: 1900, f1: 1900, dur: 0.05, vol: 0.04, delay: 0.07 });
        break;
      case 'singularity':
        T({ type: 'sine', f0: 70, f1: 28, dur: 1.5, vol: 0.45, attack: 0.05 });
        T({ type: 'sawtooth', f0: 140, f1: 40, dur: 1.1, vol: 0.06, attack: 0.05 });
        N({ dur: 0.9, vol: 0.12, type: 'bandpass', f0: 300, f1: 2400, q: 3 });
        break;
      case 'blink':
        T({ type: 'sine', f0: 320, f1: 2400, dur: 0.18, vol: 0.14 });
        T({ type: 'triangle', f0: 640, f1: 3600, dur: 0.15, vol: 0.06 });
        break;
      case 'phaseOn':
        T({ type: 'sine', f0: 900, f1: 180, dur: 0.32, vol: 0.14 });
        N({ dur: 0.3, vol: 0.08, type: 'bandpass', f0: 1200, f1: 400, q: 4 });
        break;
      case 'phaseOff':
        T({ type: 'sine', f0: 180, f1: 900, dur: 0.25, vol: 0.12 });
        break;
      case 'drone':
        T({ type: 'triangle', f0: 400, f1: 900, dur: 0.18, vol: 0.08 });
        T({ type: 'triangle', f0: 500, f1: 1100, dur: 0.18, vol: 0.06, delay: 0.1 });
        break;
      case 'droneShot':
        T({ type: 'square', f0: 2000, f1: 900, dur: 0.05, vol: 0.03 });
        break;
      case 'hit':
        N({ dur: 0.14, vol: 0.32, f0: 1800, f1: 300 });
        T({ type: 'sine', f0: 140, f1: 60, dur: 0.14, vol: 0.2 });
        break;
      case 'boomSmall':
        N({ dur: 0.5, vol: 0.4, f0: 1600, f1: 150 });
        T({ type: 'sine', f0: 110, f1: 40, dur: 0.35, vol: 0.25 });
        break;
      case 'boomBig':
        N({ dur: 2.2, vol: 0.9, f0: 2400, f1: 60, attack: 0.01 });
        T({ type: 'sine', f0: 90, f1: 25, dur: 1.6, vol: 0.7 });
        N({ dur: 1.2, vol: 0.4, type: 'bandpass', f0: 600, f1: 90, q: 1, delay: 0.15 });
        break;
      case 'pop':
        N({ dur: 0.18, vol: 0.2, f0: 2500, f1: 400 });
        break;
      case 'rock':
        N({ dur: 0.35, vol: 0.3, type: 'lowpass', f0: 900, f1: 120 });
        break;
      case 'clang':
        T({ type: 'triangle', f0: 240, f1: 170, dur: 0.25, vol: 0.14 });
        N({ dur: 0.1, vol: 0.18, type: 'bandpass', f0: 2500, f1: 1500, q: 2 });
        break;
      case 'bump':
        T({ type: 'sine', f0: 100, f1: 45, dur: 0.25, vol: 0.3 });
        N({ dur: 0.2, vol: 0.2, f0: 900, f1: 120 });
        break;
      case 'warp':
        T({ type: 'sine', f0: 90, f1: 1300, dur: 0.6, vol: 0.12, attack: 0.05 });
        N({ dur: 0.6, vol: 0.1, type: 'bandpass', f0: 300, f1: 4000, q: 2 });
        break;
      case 'ui':
        T({ type: 'square', f0: 660, f1: 660, dur: 0.04, vol: 0.04 });
        break;
      case 'select':
        T({ type: 'square', f0: 660, f1: 990, dur: 0.08, vol: 0.05 });
        T({ type: 'square', f0: 990, f1: 1320, dur: 0.1, vol: 0.05, delay: 0.07 });
        break;
      case 'fanfare': {
        const notes = [523, 659, 784, 1046];
        notes.forEach((f, i) => T({ type: 'square', f0: f, f1: f, dur: 0.22, vol: 0.06, delay: i * 0.12 }));
        T({ type: 'triangle', f0: 1046, f1: 1046, dur: 0.8, vol: 0.08, delay: 0.5 });
        break;
      }
    }
  }
}

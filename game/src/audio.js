// DEADLINE — Soldiers vs Zombies: WebAudio sound bank.
// Every sound is synthesized with oscillators and filtered noise; no audio
// files are shipped, so the game loads nothing over the network.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
  }

  // Browsers only let audio start after a user gesture: build the context
  // lazily on the first call that follows one, and resume it if suspended.
  ensure() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.22;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return true;
    } catch {
      return false;
    }
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.22;
  }

  tone(freq, dur, type, vol, slideTo) {
    if (this.muted || !this.ensure()) return;
    try {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type || 'square';
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      g.gain.setValueAtTime(vol || 0.5, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    } catch { /* audio is cosmetic; never break the game */ }
  }

  noise(dur, vol, lowFreq) {
    if (this.muted || !this.ensure()) return;
    try {
      const t = this.ctx.currentTime;
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = lowFreq || 1200;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol || 0.5, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.master);
      src.start(t);
    } catch { /* cosmetic */ }
  }

  // One short crack per weapon, pitched so each gun reads differently.
  shoot(weapon) {
    if (weapon === 'sniper') this.tone(1400, 0.09, 'square', 0.35, 220);
    else if (weapon === 'shotgun') this.noise(0.12, 0.5, 900);
    else if (weapon === 'lmg') this.tone(700, 0.05, 'square', 0.22, 320);
    else if (weapon === 'flamethrower') this.noise(0.16, 0.28, 2400);
    else if (weapon === 'grenadier') { this.tone(300, 0.12, 'triangle', 0.4, 110); this.noise(0.08, 0.3, 800); }
    else if (weapon === 'railgunner') this.tone(1900, 0.14, 'sawtooth', 0.3, 240);
    else if (weapon === 'cryogunner') this.tone(1250, 0.12, 'sine', 0.3, 2300);
    else if (weapon === 'rpg') { this.noise(0.25, 0.5, 700); this.tone(130, 0.22, 'sawtooth', 0.4, 55); }
    else this.tone(880, 0.06, 'square', 0.3, 300);
  }

  zombieHit() { this.noise(0.07, 0.25, 700); }
  zombieDie() { this.tone(160, 0.25, 'sawtooth', 0.3, 55); }
  explode() { this.noise(0.4, 0.7, 500); this.tone(90, 0.35, 'sine', 0.5, 40); }
  coin() { this.tone(1180, 0.07, 'sine', 0.25, 1560); }
  deploy() { this.tone(320, 0.1, 'triangle', 0.4, 520); }
  skill() { this.tone(220, 0.4, 'sawtooth', 0.3, 880); }
  freeze() { this.tone(1400, 0.5, 'sine', 0.3, 2400); }
  roar() { this.tone(70, 0.8, 'sawtooth', 0.55, 45); this.noise(0.7, 0.3, 300); }
  hurt() { this.tone(200, 0.2, 'sawtooth', 0.4, 90); }
  stageClear() { this.tone(523, 0.12, 'triangle', 0.4); this.tone(659, 0.12, 'triangle', 0.4); this.tone(784, 0.25, 'triangle', 0.4); }
  gameOver() { this.tone(320, 0.9, 'sawtooth', 0.4, 60); }
  victory() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.22, 'triangle', 0.4), i * 130)); }
}

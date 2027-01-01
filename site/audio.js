// All sound is made on the spot. The ticking is a pulsar, a star that flashes like clockwork, set to the
// real spin of the Vela pulsar (11.2 turns a second). It speeds up with depth, as it would in reality.
const VELA = 11.2;

export class Sound {
  constructor() {
    this.muted = false;
    try { this.muted = localStorage.getItem('muted') === '1'; } catch {}
  }

  /** Browsers only allow sound after a tap or key press, so this runs on the first one. */
  wake() {
    if (this.ctx) { if (this.ctx.state !== 'running' && !document.hidden) this.ctx.resume()?.catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.out = ctx.createGain();
    this.out.gain.value = this.muted ? 0 : 0.8;
    const squash = ctx.createDynamicsCompressor();
    this.out.connect(squash).connect(ctx.destination);

    const harmonics = 160; // sharp enough for a phone's speaker, which plays little below 500 Hz
    const wave = ctx.createPeriodicWave(new Float32Array(harmonics).fill(1, 1), new Float32Array(harmonics));
    this.pulsar = ctx.createOscillator();
    this.pulsar.setPeriodicWave(wave);
    this.pulsar.frequency.value = VELA;
    this.pulsarGain = ctx.createGain();
    this.pulsarGain.gain.value = 0;
    const soft = ctx.createBiquadFilter();
    soft.type = 'lowpass';
    soft.frequency.value = 2600;
    this.pulsar.connect(soft).connect(this.pulsarGain).connect(this.out);
    this.pulsar.start();

    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0;
    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.value = 180;
    this.drones = [48.99, 49.3, 73.5].map((f) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(this.droneFilter);
      o.start();
      return [o, f];
    });
    this.droneFilter.connect(this.droneGain).connect(this.out);
  }

  toggle() {
    this.muted = !this.muted;
    try { localStorage.setItem('muted', this.muted ? '1' : '0'); } catch {}
    if (this.ctx) this.out.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  /** depth: 0 far away to 1 at the horizon; rate: how fast far-off clocks run; light: what is left of the sky in a fall. */
  set(playing, rate, depth, light = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.pulsar.frequency.setTargetAtTime(VELA * Math.min(rate, 150), t, 0.05); // in a fall the ticks run together into a rising tone
    this.pulsarGain.gain.setTargetAtTime(playing ? (0.04 + 0.2 * depth) * light * Math.min(1, 9 / rate) : 0, t, light < 1 ? 0.04 : 0.2);
    this.droneGain.gain.setTargetAtTime(playing ? (0.05 + 0.10 * depth) * light : 0.025, t, light < 1 ? 0.06 : 0.3);
    this.droneFilter.frequency.setTargetAtTime(150 + 900 * depth * depth, t, 0.1);
    for (const [o, f] of this.drones) o.frequency.setTargetAtTime(f * Math.pow(rate, 0.35), t, 0.1);
  }

  note(freq, gain, length, type = 'sine', to = freq, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + length + 0.05);
  }

  /** The name's long fall: a tone and rushing air that sink, circling from ear to ear. Call each frame; null ends it. */
  slide(front) {
    if (!this.ctx) return;
    const { ctx } = this, t = ctx.currentTime;
    if (!front) {
      if (this.sliding) { const s = this.sliding; this.sliding = null; s.gain.gain.setTargetAtTime(0, t, 0.12); s.parts.forEach((p) => p.stop(t + 0.8)); setTimeout(() => s.pan.disconnect(), 1200); }
      return;
    }
    if (!this.sliding) {
      if (!this.hiss) {
        this.hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = this.hiss.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      const gain = ctx.createGain(), pan = ctx.createStereoPanner(), air = ctx.createBufferSource(), band = ctx.createBiquadFilter(), tone = ctx.createOscillator(), soft = ctx.createGain();
      gain.gain.value = 0;
      air.buffer = this.hiss; air.loop = true;
      band.type = 'bandpass'; band.Q.value = 1.4;
      tone.type = 'triangle'; soft.gain.value = 0.35;
      air.connect(band).connect(gain); tone.connect(soft).connect(gain); gain.connect(pan).connect(this.out);
      air.start(); tone.start();
      this.sliding = { gain, pan, band, tone, parts: [air, tone] };
    }
    const s = this.sliding, k = front.k;
    s.gain.gain.setTargetAtTime((0.02 + 0.2 * k * k) * (0.25 + 0.75 * front.left), t, 0.05);
    if (k >= 1) s.since ??= t; // the front end is in and turns no more, but what follows it still does
    s.pan.pan.setTargetAtTime(Math.sin(front.a + 14 * (t - (s.since ?? t))) * 0.85, t, 0.03);
    s.band.frequency.setTargetAtTime(500 + 2600 * k * (1 - k * 0.75), t, 0.04);
    s.tone.frequency.setTargetAtTime(420 * Math.sqrt(Math.max(0.01, 1 - 1 / Math.max(1.02, front.r))) ** 1.6, t, 0.04);
  }

  swallow(i) {
    this.note(190 - i * 14, 0.4, 0.5, 'sine', 32);
    this.note(1174.7 * 2 ** (-[0, 3, 5, 7, 10, 12][i] / 12), 0.13, 0.45, 'triangle', 220); // the part small speakers can play
  }
  /** Let go, now: two rising knocks that cut through the wind. */
  warn() { this.note(1174.7, 0.16, 0.2, 'triangle'); this.note(1760, 0.2, 0.34, 'triangle', 1760, 0.085); }
  fell() { this.note(320, 0.4, 1.8, 'sine', 22); this.note(110, 0.25, 2.2, 'triangle', 25); }
  late() { [7, 4, 0].forEach((s, i) => this.note(262 * 2 ** (s / 12), 0.12, 1.1, 'triangle', undefined, i * 0.2)); }
}

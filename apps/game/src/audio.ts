/**
 * Synthesized bus audio (WebAudio, no assets): diesel idle hum whose pitch
 * follows speed, dual-tone horn, and a door air hiss. Starts on the first
 * user interaction, as browsers require.
 */
export class BusAudio {
  private ctx: AudioContext | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private master: GainNode | null = null;
  muted = false;

  /** Call from a keydown/click handler. Safe to call repeatedly. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(this.ctx.destination);

    // engine: two detuned saws through a lowpass, gain tied to throttle
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 420;
    filter.Q.value = 2.5;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = "sawtooth";
    this.engineOsc.frequency.value = 46;
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = "square";
    this.engineOsc2.frequency.value = 23;
    this.engineOsc.connect(filter);
    this.engineOsc2.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();
    this.engineOsc2.start();
  }

  /** speed01: 0..1 of top speed; throttle01: 0..1 pedal. */
  updateEngine(speed01: number, throttle01: number, running: boolean) {
    if (!this.ctx || !this.engineOsc || !this.engineOsc2 || !this.engineGain) return;
    const t = this.ctx.currentTime;
    const rpm = 0.18 + speed01 * 0.82 + throttle01 * 0.12;
    const freq = 42 + rpm * 95;
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.08);
    this.engineOsc2.frequency.setTargetAtTime(freq / 2, t, 0.08);
    const gain = running ? 0.035 + throttle01 * 0.05 + speed01 * 0.03 : 0;
    this.engineGain.gain.setTargetAtTime(gain, t, 0.12);
  }

  horn() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    for (const freq of [370, 466]) {
      const osc = this.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = freq;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = freq * 2;
      filter.Q.value = 1.2;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.03);
      gain.gain.setValueAtTime(0.11, t + 0.42);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.62);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.7);
    }
  }

  doorHiss() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.55);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 2600;
    filter.Q.value = 0.7;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t);
  }

  /** Short coin/fare blip when a passenger pays. */
  fareCoin() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    for (const [freq, at] of [[1320, 0], [1760, 0.07]] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0, t + at);
      gain.gain.linearRampToValueAtTime(0.07, t + at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + at + 0.16);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t + at);
      osc.stop(t + at + 0.2);
    }
  }

  /** Soft boarding chatter: a few short filtered voice-like blips. */
  chatter() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = 300 + Math.random() * 260;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 900 + Math.random() * 700;
      filter.Q.value = 2;
      const gain = this.ctx.createGain();
      const at = t + i * 0.11 + Math.random() * 0.04;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.035, at + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.12);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      osc.start(at);
      osc.stop(at + 0.16);
    }
  }

  /** Rival bus horn: lower and shorter than the player's. */
  rivalHorn() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    for (const freq of [311, 392]) {
      const osc = this.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = freq;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = freq * 2;
      filter.Q.value = 1.1;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.05, t + 0.03);
      gain.gain.setValueAtTime(0.05, t + 0.24);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.45);
    }
  }

  /** Small success jingle at the finish. */
  finishJingle() {
    if (!this.ctx || !this.master) return;
    const master = this.master;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    [523, 659, 784, 1047].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      const at = t + i * 0.14;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.09, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.42);
      osc.connect(gain);
      gain.connect(master);
      osc.start(at);
      osc.stop(at + 0.5);
    });
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.03);
    }
  }
}

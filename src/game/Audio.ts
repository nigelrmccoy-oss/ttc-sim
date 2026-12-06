/**
 * Synthesised train audio for a TR-style 6-car subway consist.
 * All sounds are generated algorithmically; no samples are used.
 *
 * Model:
 * - Electric traction: motor hum (fundamental + 2nd harmonic) and inverter tone
 * - Rolling: brown-noise loop with speed-dependent filtering and rail joints
 * - Contactors: clicks when lever changes from/to zero
 */

export class TrainAudio {
  private readonly context: AudioContext;
  private readonly masterGain: GainNode;
  private readonly tractionGain: GainNode;
  private readonly rollingGain: GainNode;
  private readonly contactorGain: GainNode;

  private motorOsc1: OscillatorNode | null = null;
  private motorOsc2: OscillatorNode | null = null;
  private inverterOsc: OscillatorNode | null = null;
  private rollingNode: AudioBufferSourceNode | null = null;
  private rollingFilter: BiquadFilterNode | null = null;
  private rollingBandpass: BiquadFilterNode | null = null;

  private lastLever = 0;
  private lastChainage = 0;
  private readonly rollingBuffer: AudioBuffer;

  private _started = false;

  get started(): boolean {
    return this._started;
  }

  set started(value: boolean) {
    this._started = value;
  }

  muted = false;

  constructor() {
    // Create AudioContext lazily in start()
    let ctx: AudioContext;
    try {
      ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    } catch (e) {
      ctx = new AudioContext();
    }

    this.context = ctx;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0;
    this.tractionGain = ctx.createGain();
    this.rollingGain = ctx.createGain();
    this.contactorGain = ctx.createGain();

    this.masterGain.connect(ctx.destination);
    this.tractionGain.connect(this.masterGain);
    this.rollingGain.connect(this.masterGain);
    this.contactorGain.connect(this.masterGain);

    // Create brown-noise buffer for rolling sound
    this.rollingBuffer = this.createBrownNoiseBuffer(ctx, 5.0); // 5 second buffer

    this._started = false;
  }

  start(): void {
    if (this.started) return;

    try {
      this.context.resume();
      this.masterGain.gain.setValueAtTime(1, 0);
      this._started = true;
    } catch (e) {
      // AudioContext resume can fail in headless environments
      this._started = false;
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.masterGain.gain.setValueAtTime(m ? 0 : 1, 0.05);
  }

  update(vMs: number, lever: number, inTunnel: boolean, dt: number): void {
    if (!this.started || this.muted) return;

    const ctx = this.context;
    const now = ctx.currentTime;

    // Handle traction sounds
    this.updateTraction(vMs, lever, inTunnel, now);

    // Handle rolling sounds
    this.updateRolling(vMs, inTunnel, now);

    // Handle contactor clicks
    this.updateContactors(lever, now);

    // Update last state
    this.lastLever = lever;
  }

  private updateTraction(vMs: number, lever: number, inTunnel: boolean, now: number): void {
    const ctx = this.context;
    const absLever = Math.abs(lever);
    const isPowering = lever > 0.1;
    const isBraking = lever < -0.1;

    // Motor hum: fundamental + 2nd harmonic
    const motorGain = (isPowering || isBraking) ? 0.18 * absLever : 0.02;
    const motorPitch = 45 + 255 * Math.min(1, vMs / 24.4); // ESTIMATE

    if (!this.motorOsc1) {
      this.motorOsc1 = ctx.createOscillator();
      this.motorOsc1.type = 'sine';
      this.motorOsc1.connect(this.tractionGain);
      this.motorOsc1.start();
    }

    if (!this.motorOsc2) {
      this.motorOsc2 = ctx.createOscillator();
      this.motorOsc2.type = 'sine';
      this.motorOsc2.connect(this.tractionGain);
      this.motorOsc2.start();
    }

    this.motorOsc1.frequency.setTargetAtTime(motorPitch, now, 0.05);
    this.motorOsc2.frequency.setTargetAtTime(motorPitch * 2, now, 0.05);

    // Apply gentle low-pass to motor hum
    let motorFilter = this.tractionGain as any as BiquadFilterNode;
    if (!(this.tractionGain instanceof BiquadFilterNode)) {
      motorFilter = ctx.createBiquadFilter();
      this.motorOsc1.disconnect();
      this.motorOsc2.disconnect();
      this.motorOsc1.connect(motorFilter);
      this.motorOsc2.connect(motorFilter);
      motorFilter.connect(this.tractionGain);
    }
    motorFilter.type = 'lowpass';
    motorFilter.frequency.setTargetAtTime(900, now, 0.05);

    this.tractionGain.gain.setTargetAtTime(motorGain, now, 0.05);

    // Inverter tone
    const inverterGain = (isPowering || isBraking) ? 0.04 * absLever : 0;
    const inverterPitch = 1100 + 1200 * Math.min(1, vMs / 16.67); // ESTIMATE: 1100-2300 Hz

    if (!this.inverterOsc) {
      this.inverterOsc = ctx.createOscillator();
      this.inverterOsc.type = 'sine';
      this.inverterOsc.connect(this.tractionGain);
      this.inverterOsc.start();
    }

    this.inverterOsc.frequency.setTargetAtTime(inverterPitch, now, 0.05);
    this.inverterOsc.connect(this.tractionGain); // Share gain node

    // Fade out inverter tone above 60 km/h
    const speedFactor = Math.max(0, 1 - Math.min(1, (vMs - 16.67) / 16.67)); // 60 km/h = 16.67 m/s
    const finalInverterGain = inverterGain * speedFactor;
    this.tractionGain.gain.setTargetAtTime(finalInverterGain, now, 0.05);
  }

  private updateRolling(vMs: number, inTunnel: boolean, now: number): void {
    const ctx = this.context;
    const rollingGain = vMs > 0.1 ? Math.min(1, vMs / 10) * (inTunnel ? 1.4125 : 1) : 0; // +3 dB in tunnel

    // Create rolling sound node if needed
    if (!this.rollingNode || this.rollingNode.playbackRate.value === 0 && vMs > 0.1) {
      if (this.rollingNode) this.rollingNode.stop();

      this.rollingNode = ctx.createBufferSource();
      this.rollingNode.buffer = this.rollingBuffer;
      this.rollingNode.loop = true;
      this.rollingNode.playbackRate.setValueAtTime(0, now);
    }

    if (this.rollingNode && !this.rollingNode.playbackRate.value && vMs > 0.1) {
      this.rollingNode.start(now);
    }

    // Set playback rate based on speed
    const playbackRate = Math.max(0, Math.min(4, vMs / 5)); // ESTIMATE: scale factor
    if (this.rollingNode) {
      this.rollingNode.playbackRate.setTargetAtTime(playbackRate, now, 0.05);
    }

    // Create filters if needed
    if (!this.rollingFilter) {
      this.rollingFilter = ctx.createBiquadFilter();
      this.rollingFilter.type = 'lowpass';
    }

    if (!this.rollingBandpass) {
      this.rollingBandpass = ctx.createBiquadFilter();
      this.rollingBandpass.type = 'bandpass';
    }

    // Connect rolling sound: source -> lowpass -> bandpass -> gain
    if (this.rollingNode) {
      this.rollingNode.disconnect();
      this.rollingNode.connect(this.rollingFilter);
    }

    this.rollingFilter.connect(this.rollingBandpass);
    this.rollingBandpass.connect(this.rollingGain);

    // Set filter frequencies based on speed
    const lowpassFreq = 250 + 400 * Math.min(1, vMs / 10); // 250-650 Hz
    const bandpassFreq = 1200; // Fixed at 1.2 kHz

    this.rollingFilter.frequency.setTargetAtTime(lowpassFreq, now, 0.05);
    this.rollingBandpass.frequency.setTargetAtTime(bandpassFreq, now, 0.05);
    this.rollingBandpass.Q.setTargetAtTime(2, now, 0.05); // Q value for bandpass

    // Apply tunnel-specific adjustments
    if (inTunnel) {
      this.rollingFilter.frequency.setTargetAtTime(lowpassFreq * 0.9, now, 0.05); // Slightly lower
    }

    this.rollingGain.gain.setTargetAtTime(rollingGain, now, 0.05);
  }

  private updateContactors(lever: number, now: number): void {
    const ctx = this.context;
    const leverChanged = Math.abs(lever) > 0.1 && Math.abs(this.lastLever) < 0.1;

    if (leverChanged) {
      // Create contactor click: low-passed noise
      const noise = ctx.createBufferSource();
      const noiseBuffer = ctx.createBuffer(1, 1024, ctx.sampleRate);
      const noiseData = noiseBuffer.getChannelData(0);

      for (let i = 0; i < noiseData.length; i++) {
        noiseData[i] = Math.random() * 2 - 1;
      }

      noise.buffer = noiseBuffer;
      noise.loop = false;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1000, now);
      filter.Q.setValueAtTime(1, now);

      noise.connect(filter);
      filter.connect(this.contactorGain);

      noise.start(now);
      noise.stop(now + 0.015); // 15 ms click

      // Gain envelope for click
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.setTargetAtTime(0.3, now, 0.005);
      gain.gain.setTargetAtTime(0, now + 0.015, 0.01);

      filter.connect(gain);
      gain.connect(this.contactorGain);
    }
  }

  private createBrownNoiseBuffer(ctx: AudioContext, duration: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = duration * sampleRate;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    // Create brown noise by integrating white noise
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = last + (white - last) * 0.02; // Low-pass filter to create brown noise
      data[i] = last * 0.5; // Scale down
    }

    return buffer;
  }
}

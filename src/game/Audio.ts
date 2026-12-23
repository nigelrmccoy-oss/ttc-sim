/**
 * Synthesised train audio for a TR-style 6-car subway consist.
 * All sounds are generated algorithmically; no samples are used.
 *
 * Model:
 * - Electric traction: motor hum (fundamental + 2nd harmonic) and inverter tone
 * - Rolling: brown-noise loop with speed-dependent filtering and rail joints
 * - Contactors: clicks when lever changes from/to zero
 */

/** Mix levels in dB (ESTIMATE, set by ear). TTC 97. */
export const MIX = {
  chimeDb: -6,        // chimes -6 dBFS peak
  motorDb: -14,       // motor bus
  rollingDb: -18,     // rolling bus
  tunnelDb: 3,        // tunnel boost on the rolling bus
  tunnelEchoDb: -12,  // slap-back echo level
  tunnelEchoS: 0.06,  // slap-back delay 60 ms (no convolver)
  duckDb: -6,         // chimes duck the motor by 6 dB
  duckS: 1.0,         // for 1 s
} as const;

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export class TrainAudio {
  private readonly context: AudioContext;
  private readonly masterGain: GainNode;
  private readonly tractionGain: GainNode;
  private readonly rollingGain: GainNode;
  private readonly contactorGain: GainNode;
  private readonly compressor: DynamicsCompressorNode;
  private readonly motorMix: GainNode;
  private readonly rollingMix: GainNode;
  private readonly chimeGain: GainNode;
  private readonly tunnelEcho: DelayNode;
  private readonly tunnelEchoGain: GainNode;

  private motorOsc1: OscillatorNode | null = null;
  private motorOsc2: OscillatorNode | null = null;
  private inverterOsc: OscillatorNode | null = null;
  private rollingNode: AudioBufferSourceNode | null = null;
  private rollingFilter: BiquadFilterNode | null = null;
  private rollingBandpass: BiquadFilterNode | null = null;

  private lastLever = 0;
  private lastChainage = 0;
  private lastSpeed = 0;
  private readonly rollingBuffer: AudioBuffer;
  private gongOscillators: OscillatorNode[] = [];

  private _started = false;
  private _mode: 'subway' | 'lrt' | 'streetcar' | 'bus' | null = null;

  get started(): boolean {
    return this._started;
  }

  set started(value: boolean) {
    this._started = value;
  }

  muted = false;

  setMode(mode: 'subway' | 'lrt' | 'streetcar' | 'bus'): void {
    this._mode = mode;
  }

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

    // Master bus: masterGain -> compressor -> destination (TTC 97).
    this.compressor = ctx.createDynamicsCompressor();
    this.masterGain.connect(this.compressor);
    this.compressor.connect(ctx.destination);

    this.motorMix = ctx.createGain();
    this.motorMix.gain.value = dbToGain(MIX.motorDb);
    this.tractionGain.connect(this.motorMix);
    this.motorMix.connect(this.masterGain);

    this.rollingMix = ctx.createGain();
    this.rollingMix.gain.value = dbToGain(MIX.rollingDb);
    this.rollingGain.connect(this.rollingMix);
    this.rollingMix.connect(this.masterGain);

    // Tunnel slap-back: rolling -> delay 60 ms -> -12 dB, opened only in tunnels.
    this.tunnelEcho = ctx.createDelay(0.5);
    this.tunnelEcho.delayTime.value = MIX.tunnelEchoS;
    this.tunnelEchoGain = ctx.createGain();
    this.tunnelEchoGain.gain.value = 0;
    this.rollingGain.connect(this.tunnelEcho);
    this.tunnelEcho.connect(this.tunnelEchoGain);
    this.tunnelEchoGain.connect(this.masterGain);

    this.chimeGain = ctx.createGain();
    this.chimeGain.gain.value = dbToGain(MIX.chimeDb);
    this.chimeGain.connect(this.masterGain);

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

    // Handle gong for streetcar/lrt when starting from stop
    if (this._mode && ['streetcar', 'lrt'].includes(this._mode) && vMs > 0.5 && this.lastSpeed <= 0.5) {
      this.gong(2);
    }

    this.lastSpeed = vMs;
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
    const rollingGain = vMs > 0.1 ? Math.min(1, vMs / 10) : 0;
    // Tunnel: +3 dB on the rolling bus plus the slap-back echo (TTC 97).
    this.rollingMix.gain.setTargetAtTime(dbToGain(MIX.rollingDb + (inTunnel ? MIX.tunnelDb : 0)), now, 0.3);
    this.tunnelEchoGain.gain.setTargetAtTime(inTunnel ? dbToGain(MIX.tunnelEchoDb) : 0, now, 0.3);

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

    // Handle flange squeal for streetcar mode
    if (this._mode === 'streetcar') {
      this.updateFlangeSqueal(vMs, inTunnel, now);
    }
  }

  private updateFlangeSqueal(vMs: number, inTunnel: boolean, now: number): void {
    const ctx = this.context;
    const isSquealing = vMs > 2.0; // Only squeal above 2 m/s

    if (!isSquealing) return;

    // Create noise source for flange squeal
    const noise = ctx.createBufferSource();
    const noiseBuffer = ctx.createBuffer(1, 4096, ctx.sampleRate);
    const noiseData = noiseBuffer.getChannelData(0);

    // Generate band-limited noise (2.5-4 kHz)
    for (let i = 0; i < noiseData.length; i++) {
      // Simple band-pass filter approximation
      const t = i / ctx.sampleRate;
      const freq = 3000 + Math.sin(t * 10) * 500; // Slow wobble
      noiseData[i] = (Math.random() * 2 - 1) * 0.1 * Math.sin(2 * Math.PI * freq * t);
    }

    noise.buffer = noiseBuffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(3250, now); // Center at 3.25 kHz
    filter.Q.setValueAtTime(1.5, now); // Q factor for bandwidth

    noise.connect(filter);
    filter.connect(this.rollingGain);

    noise.start(now);

    // Set gain - very low to avoid harshness
    const squealGain = 0.02 * Math.min(1, vMs / 10);
    this.rollingGain.gain.setTargetAtTime(squealGain, now, 0.05);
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

  /**
   * Door chime (original synthesis): a two-tone electronic chime through the chime bus.
   * Ducks the motor bus by 6 dB for 1 s.
   */
  chime(kind: 'open' | 'close' = 'close'): void {
    if (!this.started || this.muted) return;
    try {
      const ctx = this.context;
      const now = ctx.currentTime;
      const tones = kind === 'open' ? [880, 1174.7] : [1174.7, 880]; // ESTIMATE pitches
      tones.forEach((f, i) => {
        const t0 = now + i * 0.18;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t0);
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.5, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.35);
        osc.connect(g);
        g.connect(this.chimeGain);
        osc.start(t0);
        osc.stop(t0 + 0.4);
      });
      // Duck the motor by 6 dB, hold, then release over the rest of the 1 s.
      const base = dbToGain(MIX.motorDb);
      const m = this.motorMix.gain;
      m.cancelScheduledValues(now);
      m.setTargetAtTime(base * dbToGain(MIX.duckDb), now, 0.02);
      m.setTargetAtTime(base, now + MIX.duckS * 0.7, 0.1);
    } catch (e) {
      // No audio device: stay silent rather than throw.
    }
  }

  gong(strikes = 2): void {
    if (!this.started || this.muted) return;

    const ctx = this.context;
    const now = ctx.currentTime;
    const baseFreq = 1050; // ESTIMATE: base frequency for streetcar gong
    const attackTime = 0.002; // 2 ms attack
    const decayTime = 0.9; // 0.9 s decay on fundamental

    // Clear any existing gong oscillators
    this.gongOscillators.forEach(osc => {
      if (osc) osc.stop(now);
    });
    this.gongOscillators = [];

    for (let strike = 0; strike < strikes; strike++) {
      const strikeTime = now + strike * 0.28; // ESTIMATE: 0.28 s between strikes

      // Create 4 partials for bell-like sound
      const frequencies = [
        baseFreq,
        baseFreq * 2.76, // ESTIMATE: inharmonic partial
        baseFreq * 5.40, // ESTIMATE: inharmonic partial
        baseFreq * 8.93  // ESTIMATE: inharmonic partial
      ];

      const gains = [0.5, 0.3, 0.15, 0.1]; // Relative amplitudes

      frequencies.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, strikeTime);

        // Connect and start
        osc.connect(gain);
        gain.connect(this.contactorGain);

        // Envelope: attack then exponential decay
        gain.gain.setValueAtTime(0, strikeTime);
        gain.gain.linearRampToValueAtTime(0.1 * gains[i], strikeTime + attackTime);

        const decayRate = i === 0 ? decayTime : decayTime * 0.3; // Faster decay on higher partials
        gain.gain.exponentialRampToValueAtTime(0.001, strikeTime + attackTime + decayRate);

        osc.start(strikeTime);
        osc.stop(strikeTime + decayRate + attackTime + 0.1); // Small buffer

        this.gongOscillators.push(osc);
      });
    }
  }

  // ---- TTC 13: door chime and door thud (original synthesis, never sampled) ----
  // Note choice follows public descriptions of the door-close tones (see DoorCycle.ts header).

  /** One chime note: sine plus a soft triangle, 8 ms attack, exponential decay. */
  private chimeNote(freq: number, at: number, ringS: number): void {
    const ctx = this.context;
    for (const [type, level] of [['sine', 0.16], ['triangle', 0.05]] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, at);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(level, at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, at + ringS);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(at);
      osc.stop(at + ringS + 0.05);
    }
  }

  /** Door chime. Open: single G5 for 0.65 s. Close: G5-E5-C5, 0.30 s apart, 0.72 s ring (last 0.95 s). */
  chime(kind: 'open' | 'close'): void {
    if (!this.started || this.muted) return;
    try {
      const now = this.context.currentTime;
      if (kind === 'open') {
        this.chimeNote(783.99, now, 0.65);
      } else {
        this.chimeNote(783.99, now, 0.72);
        this.chimeNote(659.26, now + 0.3, 0.72);
        this.chimeNote(523.25, now + 0.6, 0.95);
      }
    } catch { /* audio unavailable */ }
  }

  /** Short low-passed noise burst for 'close-seated'. */
  thud(): void {
    if (!this.started || this.muted) return;
    try {
      const ctx = this.context;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.rollingBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 220;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.35, now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      src.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.16);
    } catch { /* audio unavailable */ }
  }
}

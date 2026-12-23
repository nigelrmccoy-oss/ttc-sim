import * as THREE from 'three';
import type { Track } from './Track';

/** Bus mode motion and body (TTC 40). The bus follows a route shape it is given, like a train follows track. */

export const BUS_MAX_ACCEL = 1.2; // m/s^2, ESTIMATE
export const BUS_SERVICE_BRAKE = 1.5; // m/s^2, ESTIMATE
export const BUS_EMERGENCY_BRAKE = 2.5; // m/s^2, ESTIMATE
export const BUS_MAX_KMH = 60; // ESTIMATE
export const BUS_LANE_OFFSET_M = 1.8; // right of the route centreline, ESTIMATE
export const BUS_KNEEL_M = 0.1;
export const BUS_LENGTH_M = 12.2; // ESTIMATE: standard 40 ft bus
const BUS_JERK = 1.0; // m/s^3, ESTIMATE
const ROLL_RESIST = 0.08; // m/s^2, ESTIMATE

export interface BusState { s: number; v: number; aCmd: number; aNet: number }

export type BusPropulsion = 'diesel' | 'hybrid' | 'electric';

export function busPropulsionFromUrl(search = typeof location !== 'undefined' ? location.search : ''): BusPropulsion {
  const p = new URLSearchParams(search).get('bus');
  return p === 'hybrid' || p === 'electric' ? p : 'diesel';
}

/** Small longitudinal model: lever -1..1, emergency flag. */
export class BusPhysics {
  readonly state: BusState;
  lever = 0;
  emergency = false;

  constructor(startS = 0) {
    this.state = { s: startS, v: 0, aCmd: 0, aNet: 0 };
  }

  step(dt: number): void {
    const st = this.state;
    const l = Math.max(-1, Math.min(1, this.lever));
    let target: number;
    if (this.emergency) target = -BUS_EMERGENCY_BRAKE;
    else if (l > 0) target = l * BUS_MAX_ACCEL * Math.max(0, 1 - (st.v / (BUS_MAX_KMH / 3.6)) ** 4);
    else if (l < 0) target = l * BUS_SERVICE_BRAKE;
    else target = st.v > 0.05 ? -ROLL_RESIST : 0;
    st.aCmd = target;
    const da = target - st.aNet;
    const maxDa = BUS_JERK * dt * (this.emergency ? 3 : 1);
    st.aNet += Math.max(-maxDa, Math.min(maxDa, da));
    const v0 = st.v;
    st.v = Math.max(0, st.v + st.aNet * dt);
    if (st.v === 0 && st.aNet < 0) st.aNet = 0;
    st.s += ((v0 + st.v) / 2) * dt;
    const vmax = BUS_MAX_KMH / 3.6;
    if (st.v > vmax) st.v = vmax;
  }
}

export type BusDoorPhase = 'closed' | 'front-open' | 'both-open';

/** Bus body: box model offset into the right lane, kneels at stops, front door then rear door. */
export class BusBody {
  readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly frontDoor: THREE.Mesh;
  private readonly rearDoor: THREE.Mesh;
  private kneel = 0;
  doorPhase: BusDoorPhase = 'closed';
  private doorT = 0;

  constructor() {
    const paint = new THREE.MeshStandardMaterial({ color: 0xb3202a, roughness: 0.5 }); // generic red, no logos
    const glass = new THREE.MeshStandardMaterial({ color: 0x1c2833, roughness: 0.2, metalness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x202225, roughness: 0.9 });
    const L = BUS_LENGTH_M, W = 2.55, H = 3.0;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(W, 2.4, L), paint);
    hull.position.y = 1.65;
    const windows = new THREE.Mesh(new THREE.BoxGeometry(W + 0.02, 0.9, L - 1.2), glass);
    windows.position.y = 2.25;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(W - 0.1, 0.25, L - 0.4), paint);
    roof.position.y = H + 0.05;
    this.body.add(hull, windows, roof);
    for (const [x, z] of [[-W / 2, L * 0.32], [W / 2, L * 0.32], [-W / 2, -L * 0.3], [W / 2, -L * 0.3]] as const) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 16), dark);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.5, z);
      this.body.add(wheel);
    }
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x2b3a4a, roughness: 0.3 });
    this.frontDoor = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.1, 0.9), doorMat);
    this.frontDoor.position.set(W / 2 + 0.01, 1.5, L / 2 - 1.0);
    this.rearDoor = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.1, 1.2), doorMat);
    this.rearDoor.position.set(W / 2 + 0.01, 1.5, -L * 0.15);
    this.body.add(this.frontDoor, this.rearDoor);
    this.group.add(this.body);
  }

  /** Place the bus at chainage s, BUS_LANE_OFFSET_M to the right of the centreline. */
  place(track: Track, s: number): void {
    const p = track.poseAt(s);
    this.group.position.set(p.x - p.tz * BUS_LANE_OFFSET_M, p.y, p.z + p.tx * BUS_LANE_OFFSET_M);
    this.group.rotation.y = Math.atan2(p.tx, p.tz);
  }

  requestDoorsOpen(): void {
    if (this.doorPhase === 'closed') { this.doorPhase = 'front-open'; this.doorT = 0; }
  }

  requestDoorsClose(): void {
    this.doorPhase = 'closed';
    this.doorT = 0;
  }

  /** atStop: stopped at a stop. Kneel and open front door, then rear door 0.6 s later (ESTIMATE). */
  update(dt: number, atStop: boolean): void {
    this.kneel += ((atStop ? 1 : 0) - this.kneel) * Math.min(1, dt * 2);
    this.body.position.y = -BUS_KNEEL_M * this.kneel;
    if (this.doorPhase !== 'closed') {
      this.doorT += dt;
      if (this.doorPhase === 'front-open' && this.doorT >= 0.6) this.doorPhase = 'both-open';
    }
    const frontOpen = this.doorPhase !== 'closed' ? 1 : 0;
    const rearOpen = this.doorPhase === 'both-open' ? 1 : 0;
    this.frontDoor.position.x += ((2.55 / 2 + 0.01 + frontOpen * 0.9) - this.frontDoor.position.x) * Math.min(1, dt * 5);
    this.rearDoor.position.x += ((2.55 / 2 + 0.01 + rearOpen * 1.2) - this.rearDoor.position.x) * Math.min(1, dt * 5);
  }

  get kneeling(): boolean { return this.kneel > 0.5; }
}

/** Original synthesised bus audio. Silent until a user gesture calls start(); never throws without AudioContext. */
export class BusAudio {
  readonly propulsion: BusPropulsion;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private motorGain: GainNode | null = null;
  private motorOsc: OscillatorNode | null = null;
  private rumbleOsc: OscillatorNode | null = null;
  private sources: AudioScheduledSourceNode[] = [];
  started = false;
  muted = false;

  constructor(propulsion: BusPropulsion = busPropulsionFromUrl()) {
    this.propulsion = propulsion;
  }

  start(): void {
    if (this.started) return;
    try {
      if (typeof AudioContext === 'undefined') return;
      const ctx = new AudioContext();
      this.ctx = ctx;
      void ctx.resume().catch(() => undefined);
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.8;
      master.connect(ctx.destination);
      this.master = master;

      if (this.propulsion !== 'electric') {
        // Diesel rumble: filtered noise + 30-90 Hz sine, gentle. Hybrid is quieter.
        const level = this.propulsion === 'diesel' ? 1 : 0.45;
        const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = buf.getChannelData(0);
        let last = 0;
        for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
        const noise = ctx.createBufferSource();
        noise.buffer = buf; noise.loop = true;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = 180;
        const rg = ctx.createGain();
        rg.gain.value = 0.25 * level;
        noise.connect(lp); lp.connect(rg); rg.connect(master);
        noise.start();
        const osc = ctx.createOscillator();
        osc.type = 'sine'; osc.frequency.value = 35;
        const og = ctx.createGain();
        og.gain.value = 0.12 * level;
        osc.connect(og); og.connect(master);
        osc.start();
        this.sources.push(noise, osc);
        this.rumbleOsc = osc;
      }
      if (this.propulsion !== 'diesel') {
        // Electric motor hum: smooth sine, no harsh tones.
        const osc = ctx.createOscillator();
        osc.type = 'sine'; osc.frequency.value = 80;
        const g = ctx.createGain();
        g.gain.value = 0;
        osc.connect(g); g.connect(master);
        osc.start();
        this.sources.push(osc);
        this.motorOsc = osc;
        this.motorGain = g;
      }
      this.started = true;
    } catch {
      this.started = false;
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  update(vMs: number, lever: number): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const f = Math.min(1, vMs / (BUS_MAX_KMH / 3.6));
    if (this.rumbleOsc) this.rumbleOsc.frequency.setTargetAtTime(35 + 50 * f + 5 * Math.max(0, lever), now, 0.2); // 35..90 Hz
    if (this.motorOsc && this.motorGain) {
      this.motorOsc.frequency.setTargetAtTime(80 + 320 * f, now, 0.15);
      this.motorGain.gain.setTargetAtTime(0.02 + 0.06 * f + 0.03 * Math.max(0, lever), now, 0.15);
    }
  }

  /** Short two-tone synth door beep (ESTIMATE, original). */
  doorBeep(): void {
    if (!this.started || !this.ctx || !this.master || this.muted) return;
    const ctx = this.ctx;
    const master = this.master;
    [880, 660].forEach((freq, i) => {
      const t = ctx.currentTime + i * 0.16;
      const osc = ctx.createOscillator();
      osc.type = 'sine'; osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(g); g.connect(master);
      osc.start(t); osc.stop(t + 0.16);
    });
  }
}

/**
 * Longitudinal train physics for a TR-style 6-car subway consist.
 *
 * Every numeric constant below marked ESTIMATE is a placeholder chosen to feel plausible,
 * not a published TTC/manufacturer figure. Replace with sourced values as they are found.
 *
 * Model: a single combined controller (lever -1..+1: negative = service brake, positive =
 * power) sets a target acceleration. The applied acceleration follows that target with a
 * jerk limit (m/s^3), which is what makes starts and stops smooth. Traction is capped by a
 * constant-power curve above base speed. Running resistance uses a Davis-style A + B v + C v^2.
 */

/** Mode-specific defaults for vehicle characteristics. */
export const MODE_DEFAULTS = {
  subway: {
    consistLengthM: 138, // ESTIMATE: Line 1 T1 6-car sets are ~138 m
    carCount: 6,
    massKg: 240_000, // ESTIMATE: loaded mass
    lineSpeedKmh: 80, // Existing Line 1 values
    vmaxKmh: 88, // ESTIMATE: absolute top speed
  },
  lrt: {
    consistLengthM: 61, // ESTIMATE: Line 5 Flexity Freedom 2-car about 61 m
    carCount: 2,
    massKg: 100_000, // ESTIMATE: lighter LRT vehicles
    lineSpeedKmh: 80, // ESTIMATE: max 80 km/h in tunnel, 60 on surface
    vmaxKmh: 85, // ESTIMATE: slightly lower than subway
  },
  streetcar: {
    consistLengthM: 30.2, // Wikipedia: Flexity Outlook is 30.2 m
    carCount: 1,
    massKg: 45_000, // ESTIMATE: streetcar weight
    lineSpeedKmh: 70, // ESTIMATE: max 70 km/h, 25 km/h through special work
    vmaxKmh: 75, // ESTIMATE: slightly lower than subway
  },
  bus: {
    consistLengthM: 12.2, // ESTIMATE: standard bus length
    carCount: 1,
    massKg: 18_000, // ESTIMATE: bus weight
    lineSpeedKmh: 60, // ESTIMATE: max 60 km/h (city streets 50)
    vmaxKmh: 65, // ESTIMATE: lower top speed for buses
  },
} as const;

/** Default to subway mode values to maintain Line 1 behavior. */
export const CONSIST_LENGTH_M = MODE_DEFAULTS.subway.consistLengthM;
export const CAR_COUNT = MODE_DEFAULTS.subway.carCount;
export const CAR_LENGTH_M = CONSIST_LENGTH_M / CAR_COUNT;
export const MASS_KG = MODE_DEFAULTS.subway.massKg;
/** ESTIMATE: max line speed used for the sim (km/h). */
export const LINE_SPEED_KMH = MODE_DEFAULTS.subway.lineSpeedKmh;
/** ESTIMATE: absolute top speed of the vehicle model (km/h). */
export const VMAX_KMH = MODE_DEFAULTS.subway.vmaxKmh;
/** ESTIMATE: initial (low-speed) traction acceleration, m/s^2. */
export const MAX_TRACTION_ACCEL = 1.1;
/** ESTIMATE: base speed where traction switches to constant power, m/s (~36 km/h). */
export const BASE_SPEED_MS = 10;
/** ESTIMATE: full service brake deceleration, m/s^2. */
export const MAX_SERVICE_BRAKE = 1.3;
/** ESTIMATE: emergency brake deceleration, m/s^2. */
export const EMERGENCY_BRAKE = 1.6;
/** ESTIMATE: comfort jerk limit for traction/service braking, m/s^3. */
export const JERK_LIMIT = 1.0; // Tuned to 1.0 m/s^3 for snappier notch response
/** ESTIMATE: jerk limit applied when the emergency brake is active, m/s^3. */
export const EMERGENCY_JERK_LIMIT = 3.0;
/** ESTIMATE: Davis resistance coefficients, expressed as deceleration (m/s^2): A + B v + C v^2. */
export const DAVIS_A = 0.012;
export const DAVIS_B = 0.0004;
export const DAVIS_C = 0.00006;

export const kmh = (ms: number) => ms * 3.6;
export const ms = (kmhValue: number) => kmhValue / 3.6;

/** Get mode-specific constants for a given mode. */
export function getModeDefaults(mode: keyof typeof MODE_DEFAULTS) {
  return MODE_DEFAULTS[mode];
}

/** Get the consist length for a given mode. */
export function getConsistLength(mode: keyof typeof MODE_DEFAULTS = 'subway'): number {
  return getModeDefaults(mode).consistLengthM;
}

/** Standard gravity, m/s^2. */
export const GRAVITY = 9.81;

/** Along-track acceleration from gravity on a grade (rise/run). Uphill (positive grade) decelerates. */
export function gradeAccel(grade: number): number {
  return -GRAVITY * Math.sin(Math.atan(grade));
}

export interface PhysicsState {
  /** chainage of the head of the train along the line, metres */
  s: number;
  /** speed, m/s (forward only for now; no reverser yet) */
  v: number;
  /** applied (jerk-limited) controller acceleration, m/s^2, excluding resistance */
  aCmd: number;
  /** net acceleration last step, m/s^2 */
  aNet: number;
}

/** ESTIMATE: traction fades linearly to zero over this band below VMAX (speed governor). */
export const GOVERNOR_BAND_KMH = 4;

export function tractionLimit(v: number, vmaxMs: number = ms(VMAX_KMH)): number {
  const base = v <= BASE_SPEED_MS ? MAX_TRACTION_ACCEL : (MAX_TRACTION_ACCEL * BASE_SPEED_MS) / v;
  const fade = Math.max(0, Math.min(1, (vmaxMs - v) / ms(GOVERNOR_BAND_KMH)));
  return base * fade;
}

export function resistance(v: number): number {
  if (v <= 0) return 0;
  return DAVIS_A + DAVIS_B * v + DAVIS_C * v * v;
}

/** Target controller acceleration for a lever position (-1..1) at speed v. */
export function targetAccel(lever: number, v: number, emergency: boolean): number {
  if (emergency) return -EMERGENCY_BRAKE;
  const l = Math.max(-1, Math.min(1, lever));
  if (l > 0) return l * tractionLimit(v);
  return l * MAX_SERVICE_BRAKE;
}

export class TrainPhysics {
  state: PhysicsState;
  lever = 0;
  emergency = false;
  /** Current grade under the train (rise/run), set by the game each step. */
  grade = 0;
  /** Scale factor for traction force (0..1), set by line voltage. */
  powerScale = 1;
  /** Mode-specific maximum speed (km/h) for this train. */
  vmaxKmh: number;

  constructor(startChainage = 0, mode: keyof typeof MODE_DEFAULTS = 'subway') {
    const defaults = getModeDefaults(mode);
    this.vmaxKmh = defaults.vmaxKmh;
    this.state = { s: startChainage, v: 0, aCmd: 0, aNet: 0 };
  }

  step(dt: number): void {
    const st = this.state;
    const target = targetAccel(this.lever, st.v, this.emergency);
    const j = (this.emergency ? EMERGENCY_JERK_LIMIT : JERK_LIMIT) * dt;
    st.aCmd += Math.max(-j, Math.min(j, target - st.aCmd));
    // Traction must also respect the power curve immediately (it can drop as speed rises).
    if (st.aCmd > 0) st.aCmd = Math.min(st.aCmd, tractionLimit(st.v, ms(this.vmaxKmh)) * this.powerScale);
    let a = st.aCmd - resistance(st.v) + gradeAccel(this.grade);
    let v = st.v + a * dt;
    if (v <= 0) {
      // No reverser yet: at rest the brakes hold the train (no roll-back on grades), and it only
      // moves off once traction beats the grade.
      v = 0;
      if (a < 0) a = 0;
    }
    st.s += ((st.v + v) / 2) * dt;
    st.v = v;
    st.aNet = a;
  }
}

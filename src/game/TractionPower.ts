/**
 * TTC Line 1 traction power model: 600 V DC third rail.
 *
 * Model: substations inject 600 V DC; the running rails form a loop with resistance per km.
 * Traction load draws current, causing voltage sag. Auxiliary loads (HVAC, lights) draw constant
 * power. Regenerative braking is accepted up to UMAX_V; excess is blended to friction braking.
 *
 * Constants marked ESTIMATE are placeholders chosen to feel plausible, not published TTC figures.
 * Replace with sourced values as they become available.
 */

export const UN_V = 600;          // Nominal third-rail voltage
export const UMIN_V = 400;        // ESTIMATE: minimum voltage before traction cuts out
export const UMAX_V = 720;        // ESTIMATE: maximum voltage for regen acceptance
export const LOOP_OHM_PER_KM = 0.15; // ESTIMATE: loop resistance (likely conservative; third rail < catenary)
export const AUX_LOAD_KW = 6 * 25; // ESTIMATE: 6 cars × 25 kW HVAC/aux
export const MIN_FEED_DISTANCE_M = 50; // Minimum distance to consider a substation feed

export interface SubstationSite {
  /** chainage (metres from Vaughan) */
  s: number;
  /** name for debugging */
  name?: string;
}

export interface PowerSample {
  /** voltage at the train, V */
  volts: number;
  /** current drawn from the loop, A */
  amps: number;
  /** power drawn from the loop (positive = traction), kW */
  lineKw: number;
  /** voltage band */
  band: 'low' | 'nominal' | 'regen';
  /** traction scale factor (0..1) */
  tractionScale: number;
  /** share of regen that could not be accepted (0..1) */
  regenShare?: number;
}

/**
 * Equivalent resistance between the train and the nearest substation(s).
 * Two nearest sites are considered in parallel.
 */
export function equivalentResistanceOhm(s: number, sites: SubstationSite[]): number {
  if (sites.length === 0) return Infinity;

  const distances = sites.map(site => Math.max(MIN_FEED_DISTANCE_M, Math.abs(s - site.s)));
  const sorted = [...distances].sort((a, b) => a - b);

  // Two nearest in parallel
  if (sorted.length >= 2) {
    const r1 = LOOP_OHM_PER_KM * sorted[0] / 1000;
    const r2 = LOOP_OHM_PER_KM * sorted[1] / 1000;
    return 1 / ((1 / r1) + (1 / r2));
  }

  return LOOP_OHM_PER_KM * sorted[0] / 1000;
}

/**
 * Sample traction power at a given position and load.
 *
 * Solves V = UN - I·R with I = P / V using fixed-point iteration.
 * Regenerative braking is accepted up to UMAX_V; excess is blended to friction braking.
 */
export function samplePower({ s, tractionW, sites }: { s: number; tractionW: number; sites: SubstationSite[] }): PowerSample {
  const r = equivalentResistanceOhm(s, sites);
  if (r === Infinity) return { volts: UN_V, amps: 0, lineKw: 0, band: 'nominal', tractionScale: 1 };

  // Fixed-point iteration for V = UN - I·R, I = P / V
  let v = UN_V;
  let p = tractionW + AUX_LOAD_KW; // Total power (traction + aux)

  // 3 iterations should be enough for convergence
  for (let i = 0; i < 3; i++) {
    const iCurrent = p / v;
    v = UN_V - iCurrent * r;
    if (v <= 0) break; // Voltage collapse
  }

  // Clamp to valid range
  v = Math.max(UMIN_V, Math.min(UMAX_V, v));

  const iCurrent = p / v;
  const lineKw = iCurrent * v / 1000;

  // Determine voltage band
  let band: 'low' | 'nominal' | 'regen';
  if (tractionW < 0) {
    // Regenerative braking
    if (v >= UMAX_V) {
      band = 'regen';
    } else {
      // Excess regen blended to friction braking
      const maxRegenKw = (UMAX_V - UN_V) / r * 1000;
      const acceptedRegen = Math.min(-tractionW, maxRegenKw);
      const regenShare = 1 - (acceptedRegen / -tractionW);
      return {
        volts: v,
        amps: iCurrent,
        lineKw: lineKw,
        band: 'regen',
        tractionScale: 0,
        regenShare
      };
    }
  } else if (v < UMIN_V) {
    band = 'low';
  } else {
    band = 'nominal';
  }

  // Traction scale factor
  const tractionScale = Math.min(1, v / UN_V);

  return {
    volts: v,
    amps: iCurrent,
    lineKw: lineKw,
    band,
    tractionScale
  };
}

/**
 * TTC 15 · ATC/CBTC-style speed supervision core.
 *
 * Supervises civil speed limits with a braking curve, warning and penalty brake.
 * Simplified: no other trains.
 */

export interface AtcState {
  /** current limit under the train's head, km/h */
  limitKmh: number;
  /** target limit ahead that requires braking, km/h (0 if none) */
  targetKmh: number;
  /** chainage where the target limit applies, metres */
  targetS: number;
  /** speed ceiling from the braking curve, km/h */
  ceilingKmh: number;
  /** warning flag (true when speed exceeds ceiling + 3 km/h) */
  warn: boolean;
  /** penalty brake flag (true when speed exceeds ceiling + 8 km/h) */
  penalty: boolean;
}

export class Atc {
  private sections: { s0: number; s1: number; limitKmh: number }[];
  private decel: number;
  private releaseRequested = false;

  constructor(sections: { s0: number; s1: number; limitKmh: number }[], decel = 0.8) {
    this.sections = sections;
    this.decel = decel;
  }

  update(s: number, v: number, consistLen = 138): AtcState {
    // Find the current limit under the train's head
    const currentLimit = this.findCurrentLimit(s);

    // Find the next lower limit within braking distance + 200 m
    const target = this.findTargetLimit(s, v);

    // Calculate speed ceiling from braking curve: sqrt(vt² + 2·decel·d)
    const brakingDist = (v * v) / (2 * this.decel);
    const searchEnd = s + brakingDist + 200;
    const ceiling = this.findCeiling(s, searchEnd);

    // Determine warning and penalty flags
    const warn = v > ceiling + 3;
    const penalty = warn && v > ceiling + 8;

    return {
      limitKmh: currentLimit,
      targetKmh: target.limitKmh,
      targetS: target.s,
      ceilingKmh: ceiling,
      warn,
      penalty
    };
  }

  releasePenalty(): void {
    this.releaseRequested = true;
  }

  private findCurrentLimit(s: number): number {
    let currentLimit = Infinity;
    for (const section of this.sections) {
      if (s >= section.s0 && s <= section.s1) {
        currentLimit = Math.min(currentLimit, section.limitKmh);
      }
    }
    return currentLimit === Infinity ? 80 : currentLimit; // Default to line speed
  }

  private findTargetLimit(s: number, v: number): { limitKmh: number; s: number } {
    const brakingDist = (v * v) / (2 * this.decel);
    const searchEnd = s + brakingDist + 200;

    let targetLimit = 0;
    let targetS = -1;

    for (const section of this.sections) {
      if (section.s0 > s && section.s0 <= searchEnd) {
        if (targetLimit === 0 || section.limitKmh < targetLimit) {
          targetLimit = section.limitKmh;
          targetS = section.s0;
        }
      }
    }

    return { limitKmh: targetLimit, s: targetS };
  }

  private findCeiling(s: number, searchEnd: number): number {
    let minCeiling = Infinity;

    for (const section of this.sections) {
      if (section.s0 > s && section.s0 <= searchEnd) {
        const d = section.s0 - s;
        const ceiling = Math.sqrt(2 * this.decel * d);
        minCeiling = Math.min(minCeiling, ceiling);
      }
    }

    return minCeiling === Infinity ? 80 : minCeiling; // Default to line speed
  }
}

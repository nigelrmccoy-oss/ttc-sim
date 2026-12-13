/**
 * Scoring system for TTC TS1a train simulator activities.
 *
 * Tracks performance metrics including:
 * - Stop accuracy (vs STOP_TOLERANCE_M)
 * - Overspeed (vs LINE_SPEED_KMH)
 * - Harsh braking/jerk
 * - Dwell time accuracy
 * - Timetable adherence
 *
 * Total score: 0-100 with weighted breakdown.
 */

import { LINE_SPEED_KMH, ms } from './Physics';

/** Tolerance for stopping at stations (metres). */
export const STOP_TOLERANCE_M = 5.0;

/** Weighting constants for scoring components (0-1). */
export const WEIGHTS = {
  stopAccuracy: 0.3,
  speedCompliance: 0.25,
  smoothness: 0.2,
  dwellTime: 0.15,
  timetable: 0.1
} as const;

/** Maximum allowed jerk for smooth operation (m/s^3). */
export const MAX_SMOOTH_JERK = 1.5;

/** Minimum dwell time at stations (seconds). */
export const MIN_DWELL_TIME_S = 15;

/** Maximum dwell time at stations (seconds). */
export const MAX_DWELL_TIME_S = 45;

export interface ScoreState {
  /** Current total score (0-100). */
  total: number;
  /** Breakdown of component scores. */
  breakdown: {
    stopAccuracy: number;
    speedCompliance: number;
    smoothness: number;
    dwellTime: number;
    timetable: number;
  };
  /** List of penalties applied. */
  penalties: Array<{
    type: 'overspeed' | 'harshBrake' | 'poorStop' | 'badDwell' | 'late';
    value: number;
    message: string;
  }>;
}

export interface StopEvent {
  /** Chainage where stop should occur (metres). */
  targetChainage: number;
  /** Actual chainage where train stopped (metres). */
  actualChainage: number;
}

export interface DwellEvent {
  /** Chainage of station. */
  stationChainage: number;
  /** Time spent at station (seconds). */
  dwellTime: number;
}

export interface SpeedViolation {
  /** Current speed (m/s). */
  currentSpeed: number;
  /** Line speed limit (m/s). */
  lineSpeedLimit: number;
  /** Duration of violation (seconds). */
  duration: number;
}

export interface JerkEvent {
  /** Jerk value (m/s^3). */
  jerk: number;
  /** Duration of harsh jerk (seconds). */
  duration: number;
}

export class TrainScore {
  private state: ScoreState = {
    total: 100,
    breakdown: {
      stopAccuracy: 100,
      speedCompliance: 100,
      smoothness: 100,
      dwellTime: 100,
      timetable: 100
    },
    penalties: []
  };

  /** Record a stop event (station arrival). */
  recordStop(stop: StopEvent): void {
    const error = Math.abs(stop.actualChainage - stop.targetChainage);
    let penalty = 0;

    if (error > STOP_TOLERANCE_M) {
      const excess = error - STOP_TOLERANCE_M;
      // Penalty scales with excess distance beyond tolerance
      penalty = Math.min(30, (excess / 10) * 5);
      this.state.penalties.push({
        type: 'poorStop',
        value: penalty,
        message: `Stopped ${error.toFixed(1)}m from target (tolerance: ${STOP_TOLERANCE_M}m)`
      });
    }

    // Update stop accuracy score
    const newScore = Math.max(0, 100 - penalty);
    this.state.breakdown.stopAccuracy =
      (this.state.breakdown.stopAccuracy + newScore) / 2;
    this.updateTotal();
  }

  /** Record a speed violation. */
  recordSpeedViolation(violation: SpeedViolation): void {
    const excessSpeed = violation.currentSpeed - violation.lineSpeedLimit;
    // Penalty scales with excess speed and duration
    const penalty = Math.min(20, (excessSpeed * violation.duration) / 5);
    this.state.penalties.push({
      type: 'overspeed',
      value: penalty,
      message: `Overspeed by ${excessSpeed.toFixed(1)} m/s for ${violation.duration.toFixed(1)}s`
    });

    // Update speed compliance score
    const newScore = Math.max(0, 100 - penalty);
    this.state.breakdown.speedCompliance =
      (this.state.breakdown.speedCompliance + newScore) / 2;
    this.updateTotal();
  }

  /** Record a harsh jerk event. */
  recordJerk(jerk: JerkEvent): void {
    const excessJerk = Math.abs(jerk.jerk) - MAX_SMOOTH_JERK;
    if (excessJerk > 0) {
      // Penalty scales with excess jerk and duration
      const penalty = Math.min(15, (excessJerk * jerk.duration) / 2);
      this.state.penalties.push({
        type: 'harshBrake',
        value: penalty,
        message: `Harsh ${jerk.jerk > 0 ? 'acceleration' : 'braking'} (${Math.abs(jerk.jerk).toFixed(1)} m/s³)`
      });

      // Update smoothness score
      const newScore = Math.max(0, 100 - penalty);
      this.state.breakdown.smoothness =
        (this.state.breakdown.smoothness + newScore) / 2;
      this.updateTotal();
    }
  }

  /** Record dwell time at a station. */
  recordDwell(dwell: DwellEvent): void {
    let penalty = 0;

    if (dwell.dwellTime < MIN_DWELL_TIME_S) {
      const shortfall = MIN_DWELL_TIME_S - dwell.dwellTime;
      penalty = Math.min(15, (shortfall / 5) * 3);
      this.state.penalties.push({
        type: 'badDwell',
        value: penalty,
        message: `Too short dwell time (${dwell.dwellTime.toFixed(1)}s, min ${MIN_DWELL_TIME_S}s)`
      });
    } else if (dwell.dwellTime > MAX_DWELL_TIME_S) {
      const excess = dwell.dwellTime - MAX_DWELL_TIME_S;
      penalty = Math.min(10, (excess / 10) * 2);
      this.state.penalties.push({
        type: 'badDwell',
        value: penalty,
        message: `Too long dwell time (${dwell.dwellTime.toFixed(1)}s, max ${MAX_DWELL_TIME_S}s)`
      });
    }

    // Update dwell time score
    const newScore = Math.max(0, 100 - penalty);
    this.state.breakdown.dwellTime =
      (this.state.breakdown.dwellTime + newScore) / 2;
    this.updateTotal();
  }

  /** Record timetable adherence (late arrival). */
  recordTimetableLate(lateSeconds: number): void {
    // Penalty scales with lateness
    const penalty = Math.min(10, Math.sqrt(lateSeconds) / 2);
    this.state.penalties.push({
      type: 'late',
      value: penalty,
      message: `Arrived ${lateSeconds.toFixed(1)}s late`
    });

    // Update timetable score
    const newScore = Math.max(0, 100 - penalty);
    this.state.breakdown.timetable =
      (this.state.breakdown.timetable + newScore) / 2;
    this.updateTotal();
  }

  /** Get current score state. */
  getState(): ScoreState {
    return { ...this.state };
  }

  /** Reset all scores to perfect. */
  reset(): void {
    this.state = {
      total: 100,
      breakdown: {
        stopAccuracy: 100,
        speedCompliance: 100,
        smoothness: 100,
        dwellTime: 100,
        timetable: 100
      },
      penalties: []
    };
  }

  /** Calculate weighted total score. */
  private updateTotal(): void {
    this.state.total = Math.round(
      WEIGHTS.stopAccuracy * this.state.breakdown.stopAccuracy +
      WEIGHTS.speedCompliance * this.state.breakdown.speedCompliance +
      WEIGHTS.smoothness * this.state.breakdown.smoothness +
      WEIGHTS.dwellTime * this.state.breakdown.dwellTime +
      WEIGHTS.timetable * this.state.breakdown.timetable
    );
  }
}

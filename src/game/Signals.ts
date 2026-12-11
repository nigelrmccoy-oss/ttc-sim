// TTC Signal System implementation
// Based on ion-LRT signals but adapted for TTC Line 1 operations

export type SignalAspect = 'red' | 'amber' | 'green';
export type SignalKind = 'block' | 'bar' | 'switch' | 'traffic';

export interface SignalDef {
    id: string;
    s: number; // position in metres
    kind: SignalKind;
    side: 'left' | 'right';
    basis: string; // source of signal definition
}

export const SIGNAL_GROUP_GAP_M = 30;
export const SIGNAL_GROUP_MAX_SPAN_M = 60;

export const LRV_AMBER_BRAKE_MS2 = 1.0;
export const AMBER_REACTION_S = 1.0;
export const AMBER_MAX_S = 9;

export const SIGNAL_NEAR_M = 12;
export const SIGNAL_MAX_LATERAL_M = 30;
export const SIGNAL_OTHER_LINE_MARGIN_M = 3;
export const SIGNAL_SHARED_CORRIDOR_M = 15;

export const TSP_EXTENSION_S = 10; // ESTIMATE: TSP extension duration in seconds
export const DEFAULT_CYCLE_S = 90; // ESTIMATE: default cycle time for bar/traffic signals

// Speed limits from TTC Physics constants
const VMAX_KMH = 88; // From Physics.ts
const LINE_SPEED_KMH = 80; // From Physics.ts

export function groupSignals<T extends SignalDef>(signals: T[], gapM = SIGNAL_GROUP_GAP_M): T[] {
    if (signals.length === 0) return [];

    const groups: T[][] = [];
    let currentGroup: T[] = [signals[0]];

    for (let i = 1; i < signals.length; i++) {
        const prevPos = signals[i-1].s;
        const currPos = signals[i].s;

        if (currPos - prevPos <= gapM) {
            currentGroup.push(signals[i]);
        } else {
            groups.push(currentGroup);
            currentGroup = [signals[i]];
        }
    }

    groups.push(currentGroup);
    return groups.flat();
}

export function lrvAmberS(approachKmh: number, downGrade = 0, brake = LRV_AMBER_BRAKE_MS2): number {
    // Calculate amber time based on approach speed
    const v = approachKmh / 3.6; // convert to m/s
    const brakingDistance = (v * v) / (2 * brake);
    const reactionTime = AMBER_REACTION_S;
    const maxTime = AMBER_MAX_S;

    const calculatedTime = Math.min(
        (brakingDistance + (v * reactionTime)) / v,
        maxTime
    );

    return Math.max(0, calculatedTime);
}

export function signalAppliesToLine(d: number, dOther = Infinity, sep = Infinity): boolean {
    // Check if a signal applies to the current line based on distance and separation
    return d <= SIGNAL_NEAR_M &&
           (dOther > SIGNAL_OTHER_LINE_MARGIN_M || sep > SIGNAL_SHARED_CORRIDOR_M);
}

export function signalsForLine(signals: SignalDef[], trainS: number, direction: 'forward' | 'backward' = 'forward'): SignalDef[] {
    // Filter signals that apply to the current line based on train position
    return signals.filter(signal => {
        const d = Math.abs(trainS - signal.s);
        return signalAppliesToLine(d);
    });
}

export function crossedOnRed(opts: {
    prevAlongM: number | undefined;
    alongM: number;
    aspect: SignalAspect;
    inStreetRow: boolean;
}): boolean {
    // Check if train crossed a red signal
    if (opts.aspect !== 'red') return false;

    if (opts.prevAlongM === undefined) return false;

    const prevSignal = opts.inStreetRow ? opts.prevAlongM : opts.alongM;
    return opts.alongM > prevSignal && opts.aspect === 'red';
}

export function aspectAtTime(
    signal: SignalDef,
    simTime: number,
    trainS: number,
    inStreetRow: boolean
): SignalAspect {
    // Determine signal aspect based on time and position
    switch (signal.kind) {
        case 'block':
            return determineBlockAspect(signal, trainS);
        case 'bar':
        case 'traffic':
            return determineCycleAspect(signal, simTime, trainS, inStreetRow);
        case 'switch':
            return 'green'; // Switch signals default to green
        default:
            return 'red';
    }
}

function determineBlockAspect(signal: SignalDef, trainS: number): SignalAspect {
    // Block signal logic - simplified for single train operation
    // In real TTC, this would check block occupancy and timetable conflicts
    return 'green'; // ESTIMATE: default to green for now
}

function determineCycleAspect(
    signal: SignalDef,
    simTime: number,
    trainS: number,
    inStreetRow: boolean
): SignalAspect {
    // Cycle-based signals (bar/traffic) with TSP extension
    const cycleTime = DEFAULT_CYCLE_S;
    const tspRange = SIGNAL_NEAR_M + 10; // ESTIMATE: TSP range

    // Check if train is within TSP range
    const distanceToSignal = Math.abs(trainS - signal.s);
    const hasTspExtension = distanceToSignal <= tspRange;

    // Calculate phase based on time and TSP status
    const phase = (simTime / cycleTime) % 1;
    const greenDuration = hasTspExtension ? 0.7 : 0.5; // ESTIMATE: longer green with TSP

    if (phase < greenDuration) {
        return 'green';
    } else if (phase < greenDuration + 0.1) { // ESTIMATE: amber duration
        return 'amber';
    } else {
        return 'red';
    }
}

export function tspGreenBias(opts: {
    signal: SignalDef;
    trainS: number;
    inStreetRow: boolean;
}): number {
    // Calculate TSP green bias factor (0-1)
    const distanceToSignal = Math.abs(opts.trainS - opts.signal.s);
    const tspRange = SIGNAL_NEAR_M + 10; // ESTIMATE

    if (distanceToSignal > tspRange) return 0;
    if (distanceToSignal <= SIGNAL_NEAR_M) return 1;

    // Linear interpolation between SIGNAL_NEAR_M and tspRange
    const range = tspRange - SIGNAL_NEAR_M;
    const distFromNear = distanceToSignal - SIGNAL_NEAR_M;
    return 1 - (distFromNear / range);
}

export function redSignalViolation(opts: {
    signal: SignalDef;
    trainS: number;
    speedKmh: number;
}): boolean {
    // Check if train is violating a red signal
    const aspect = aspectAtTime(
        opts.signal,
        0, // Use current time from caller
        opts.trainS,
        false // inStreetRow - use caller's value
    );

    return aspect === 'red' && opts.speedKmh > 0;
}

export function shouldHoldForRed(opts: {
    signal: SignalDef;
    trainS: number;
    speedKmh: number;
}): boolean {
    // Determine if train should hold for red signal
    const aspect = aspectAtTime(
        opts.signal,
        0, // Use current time from caller
        opts.trainS,
        false // inStreetRow - use caller's value
    );

    return aspect === 'red' && opts.speedKmh > 5; // ESTIMATE: hold if moving faster than 5 km/h
}

export class SignalSystem {
    private signals: SignalDef[] = [];
    private aspects: Map<string, SignalAspect> = new Map();
    private lastUpdateTime: number = 0;

    load(defs: SignalDef[]): void {
        this.signals = [...defs];
        // Initialize all aspects to red
        this.aspects = new Map(defs.map(s => [s.id, 'red']));
    }

    update(trainS: number, dt: number, simTime: number): Map<string, SignalAspect> {
        // Update signal aspects based on train position and time
        const newAspects = new Map<string, SignalAspect>();

        for (const signal of this.signals) {
            const aspect = aspectAtTime(signal, simTime, trainS, false);
            newAspects.set(signal.id, aspect);
        }

        this.aspects = newAspects;
        this.lastUpdateTime = simTime;
        return this.aspects;
    }

    nextSignal(trainS: number): SignalDef | undefined {
        // Find the next signal ahead of the train
        const aheadSignals = this.signals.filter(s => s.s > trainS);
        if (aheadSignals.length === 0) return undefined;

        // Return the closest signal ahead
        return aheadSignals.reduce((closest, current) =>
            (current.s - trainS) < (closest.s - trainS) ? current : closest
        );
    }

    crossedOnRed(prevS: number | undefined, currentS: number): boolean {
        // Check if train crossed any red signal since last update
        for (const [id, aspect] of this.aspects) {
            const signal = this.signals.find(s => s.id === id);
            if (!signal) continue;

            const opts = {
                prevAlongM: prevS,
                alongM: currentS,
                aspect,
                inStreetRow: false // ESTIMATE
            };

            if (crossedOnRed(opts)) {
                return true;
            }
        }

        return false;
    }
}

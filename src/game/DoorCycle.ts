export const DOOR_TIMING = {
  closeMotionStartS: 0.85, // ESTIMATE: Door motion starts 0.85 seconds after the close chime
  closeMotionDurS: 2.0,    // ESTIMATE: Door motion duration is 2.0 seconds
  closeLockDelayS: 0.10,   // ESTIMATE: Door locks 0.10 seconds after the close motion is complete
  openMotionStartS: 0.22,  // ESTIMATE: Door motion starts 0.22 seconds after the open chime
  openMotionDurS: 1.80,   // ESTIMATE: Door motion duration is 1.80 seconds
};

export type DoorPhase = 'closed' | 'opening' | 'open' | 'closing';

export class DoorCycle {
  phase: DoorPhase = 'closed';
  t: number = 0;

  requestOpen(canOpen: boolean): boolean {
    if (canOpen && this.phase === 'closed') {
      this.phase = 'opening';
      this.t = 0;
      return true;
    }
    return false;
  }

  requestClose(): void {
    if (this.phase === 'open') {
      this.phase = 'closing';
      this.t = 0;
    }
  }

  update(dt: number): DoorEvent[] {
    const events: DoorEvent[] = [];
    this.t += dt;

    switch (this.phase) {
      case 'closed':
        if (this.t >= DOOR_TIMING.closeMotionStartS) {
          this.phase = 'opening';
          events.push('open-chime');
        }
        break;
      case 'opening':
        if (this.t >= DOOR_TIMING.closeMotionStartS + DOOR_TIMING.closeMotionDurS) {
          this.phase = 'open';
          events.push('open-motion');
        }
        break;
      case 'open':
        if (this.t >= DOOR_TIMING.openMotionStartS + DOOR_TIMING.openMotionDurS) {
          this.phase = 'closing';
          events.push('close-chime');
        }
        break;
      case 'closing':
        if (this.t >= DOOR_TIMING.openMotionStartS + DOOR_TIMING.openMotionDurS + DOOR_TIMING.closeLockDelayS) {
          this.phase = 'closed';
          events.push('close-motion', 'close-seated', 'close-locked');
        }
        break;
    }

    return events;
  }

  get locked(): boolean {
    return this.phase === 'closed';
  }

  get tractionAllowed(): boolean {
    return this.phase === 'closed' && this.locked;
  }
}

export type DoorEvent = 'open-chime' | 'open-motion' | 'opened' | 'close-chime' | 'close-motion' | 'close-seated' | 'close-locked';

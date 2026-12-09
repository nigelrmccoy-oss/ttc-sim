/**
 * Keyboard + gamepad input. Produces a combined lever (-1 full service brake .. +1 full power).
 * Keyboard: W/ArrowUp moves the lever toward power, S/ArrowDown toward brake (rate-limited, so
 * holding a key notches smoothly), X snaps to coast, Space toggles the emergency brake.
 * Gamepad (standard mapping): RT (button 7) = power, LT (button 6) = brake; left stick Y (axis 1)
 * notches the lever at LEVER_RATE_PER_S, dead zone ESTIMATE 0.18 with power 1.6 curve;
 * D-pad 12/13: ±0.1 per press; A (0) coast; B (1) emergency toggle; Y (3) camera; X (2) doors open;
 * LB (4) doors close; View (8) mute.
 */
export const LEVER_RATE_PER_S = 0.8;

/**
 * Shape a value with inner/outer dead zones and gamma curve.
 * @param v Input value (-1 to 1)
 * @param inner Inner dead zone radius (0 to 1)
 * @param outer Outer dead zone radius (0 to 1, typically close to 1)
 * @param gamma Power curve exponent (1 = linear, >1 = more sensitive at edges)
 * @returns Shaped value (-1 to 1)
 */
function shape(v: number, inner: number, outer: number, gamma: number): number {
  const absV = Math.abs(v);
  if (absV <= inner) return 0;
  if (absV >= outer) return Math.sign(v);
  // Rescale from [inner, outer] to [0, 1] and apply gamma curve
  const t = (absV - inner) / (outer - inner);
  return Math.sign(v) * Math.pow(t, gamma);
}

export interface PadMapping {
  lever?: number;
  notch: number;
  coast: boolean;
  emergencyToggle: boolean;
  camera: boolean;
  doorsOpen: boolean;
  doorsClose: boolean;
  mute: boolean;
}

/**
 * Pure gamepad mapping function.
 * @param buttons Array of button values (0-1)
 * @param axes Array of axis values (-1 to 1)
 * @param prev Previous buttons array for press-edge detection
 * @returns Mapping result with optional lever override and action flags
 */
export function mapPad(buttons: readonly number[], axes: readonly number[], prev: readonly number[]): PadMapping {
  const result: PadMapping = {
    notch: 0,
    coast: false,
    emergencyToggle: false,
    camera: false,
    doorsOpen: false,
    doorsClose: false,
    mute: false,
  };

  // Trigger dead zone ESTIMATE: inner 0.06, outer 0.97 with linear response
  const rt = buttons[7] ?? 0;
  const lt = buttons[6] ?? 0;
  if (rt > 0 || lt > 0) {
    result.lever = Math.max(-1, Math.min(1, shape(rt - lt, 0.06, 0.97, 1)));
  }

  // Left stick Y axis (axis 1), dead zone ESTIMATE 0.18 with power 1.6 curve
  const stickY = axes[1] ?? 0;
  if (Math.abs(stickY) > 0) {
    result.notch = shape(stickY, 0.18, 1, 1.6);
  }

  // D-pad: buttons 12 (up) and 13 (down)
  const up = buttons[12] ?? 0;
  const down = buttons[13] ?? 0;
  if (up > 0.5) result.notch = Math.min(1, result.notch + 0.1);
  if (down > 0.5) result.notch = Math.max(-1, result.notch - 0.1);

  // Action buttons
  result.coast = (buttons[0] ?? 0) > 0.5;
  result.emergencyToggle = ((buttons[1] ?? 0) > 0.5) && ((prev[1] ?? 0) <= 0.5);
  result.camera = ((buttons[3] ?? 0) > 0.5) && ((prev[3] ?? 0) <= 0.5);
  result.doorsOpen = ((buttons[2] ?? 0) > 0.5) && ((prev[2] ?? 0) <= 0.5);
  result.doorsClose = ((buttons[4] ?? 0) > 0.5) && ((prev[4] ?? 0) <= 0.5);
  result.mute = ((buttons[8] ?? 0) > 0.5) && ((prev[8] ?? 0) <= 0.5);

  return result;
}

export interface VibrationActuator {
  playEffect(effect: GamepadEffectParameters): void;
}

export interface GamepadEffectParameters {
  strongMagnitude?: number;
  weakMagnitude?: number;
  duration?: number;
  weakRumble?: boolean;
}

export class Input {
  lever = 0;
  emergency = false;
  cameraToggled = false;
  doorsOpenPressed = false;
  doorsClosePressed = false;
  mutePressed = false;
  private held = new Set<string>();
  private prevButtons: number[] = [];
  private vibrationActuator: VibrationActuator | null = null;

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.repeat) { this.held.add(e.code); return; }
      this.held.add(e.code);
      if (e.code === 'Space') { this.emergency = !this.emergency; e.preventDefault(); }
      if (e.code === 'KeyX') this.lever = 0;
      if (e.code === 'KeyC') this.cameraToggled = true;
    });
    target.addEventListener('keyup', (e) => this.held.delete(e.code));
    target.addEventListener('blur', () => this.held.clear());

    // Initialize vibration actuator for rumble
    if ('vibration' in navigator && navigator.vibration) {
      this.vibrationActuator = navigator.vibration as VibrationActuator;
    }
  }

  update(dt: number): void {
    const up = this.held.has('KeyW') || this.held.has('ArrowUp');
    const down = this.held.has('KeyS') || this.held.has('ArrowDown');
    if (up && !down) this.lever = Math.min(1, this.lever + LEVER_RATE_PER_S * dt);
    if (down && !up) this.lever = Math.max(-1, this.lever - LEVER_RATE_PER_S * dt);

    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    for (const pad of pads) {
      if (!pad) continue;

      // Map gamepad inputs
      const mapping = mapPad(
        [...pad.buttons.map(b => b?.value ?? 0)],
        pad.axes,
        [...this.prevButtons]
      );

      // Apply lever override if present
      if (mapping.lever !== undefined) {
        this.lever = mapping.lever;
      }

      // Apply notch changes
      if (mapping.notch !== 0) {
        this.lever = Math.max(-1, Math.min(1, this.lever + mapping.notch));
      }

      // Handle action flags with press-edge detection
      this.cameraToggled ||= mapping.camera;
      this.doorsOpenPressed ||= mapping.doorsOpen;
      this.doorsClosePressed ||= mapping.doorsClose;
      this.mutePressed ||= mapping.mute;

      // Toggle emergency brake on button press
      if (mapping.emergencyToggle) {
        this.emergency = !this.emergency;
      }

      // Coast button resets lever to 0
      if (mapping.coast) {
        this.lever = 0;
      }

      // Update previous buttons for next frame
      this.prevButtons = pad.buttons.map(b => b?.value ?? 0);
      break;
    }
  }

  consumeCameraToggle(): boolean {
    const t = this.cameraToggled;
    this.cameraToggled = false;
    return t;
  }

  consumeDoorsOpen(): boolean {
    const t = this.doorsOpenPressed;
    this.doorsOpenPressed = false;
    return t;
  }

  consumeDoorsClose(): boolean {
    const t = this.doorsClosePressed;
    this.doorsClosePressed = false;
    return t;
  }

  consumeMute(): boolean {
    const t = this.mutePressed;
    this.mutePressed = false;
    return t;
  }

  /**
   * Trigger rumble effect. No-op if vibration API is not supported.
   * @param kind Type of rumble effect to trigger
   */
  rumble(kind: 'penalty' | 'doors'): void {
    if (!this.vibrationActuator) return;

    try {
      const effect: GamepadEffectParameters = {};
      if (kind === 'penalty') {
        // Stronger, longer rumble for penalty brake
        effect.strongMagnitude = 1.0;
        effect.weakMagnitude = 0.5;
        effect.duration = 500;
        effect.weakRumble = true; // ESTIMATE: may not be supported on all devices
      } else {
        // Shorter, lighter rumble for door lock
        effect.strongMagnitude = 0.3;
        effect.weakMagnitude = 0.1;
        effect.duration = 200;
        effect.weakRumble = true; // ESTIMATE: may not be supported on all devices
      }

      this.vibrationActuator.playEffect(effect);
    } catch (e) {
      // Silently fail if effect creation fails
      console.debug('Gamepad rumble not supported:', e);
    }
  }
}

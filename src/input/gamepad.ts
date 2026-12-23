/**
 * A controller in the browser's "standard" layout (Xbox order). Browsers don't send controller
 * events; the state has to be read ("polled") every frame.
 */
export const BUTTON = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  View: 8,
  Menu: 9,
  Up: 12,
  Down: 13,
  Left: 14,
  Right: 15,
} as const;

export type ButtonName = keyof typeof BUTTON;

/** Trigger values below this count as zero. */
const TRIGGER_DEAD_ZONE = 0.04;

export class Gamepad {
  /** performance.now() of the last real use (for "last used device"). */
  lastUsed = -Infinity;
  connected = false;
  steer = 0;
  throttle = 0;
  brake = 0;
  /** The left stick, dead zone applied but not shaped (for menus): -1..1, down is positive. */
  stickX = 0;
  stickY = 0;
  /** The left stick as the controller reports it (settings screen: shows the dead zone). */
  rawX = 0;
  rawY = 0;
  /** Stick movement below this counts as zero (sticks never rest exactly at the centre). Settings. */
  deadZone = 0.12;
  /** Steering response, 1–10 (settings): how much a small stick movement steers. */
  sensitivity = 5;
  readonly #held = new Set<ButtonName>();
  readonly #pressed = new Set<ButtonName>();
  #pad: globalThis.Gamepad | null = null;

  /** What the browser reports, for the info line (helps when a controller isn't picked up). */
  status = 'no controller seen (press a button)';

  /** Reads the first connected controller in the standard layout. Call once per frame. */
  poll(): void {
    this.#pressed.clear();
    if (typeof navigator.getGamepads !== 'function') {
      this.status = 'controllers blocked by the browser (needs https or localhost)';
      this.connected = false;
      return;
    }
    const pads = [...navigator.getGamepads()].filter((p): p is globalThis.Gamepad => p !== null && p.connected);
    // Only the standard (Xbox-order) layout is supported. An Xbox controller over Bluetooth on
    // Windows can show up in another order, with the triggers as sticks; over USB it's standard.
    const pad = pads.find((p) => p.mapping === 'standard') ?? null;
    this.#pad = pad;
    this.connected = pad !== null;
    if (pad) this.status = pad.id.slice(0, 60);
    else if (pads.length > 0) this.status = 'controller in an unknown layout (try a USB cable)';
    if (!pad) {
      this.steer = this.throttle = this.brake = this.stickX = this.stickY = 0;
      this.#held.clear();
      return;
    }

    this.rawX = pad.axes[0] ?? 0;
    this.rawY = pad.axes[1] ?? 0;
    this.stickX = this.#deadZone(this.rawX);
    this.stickY = this.#deadZone(pad.axes[1] ?? 0);
    this.steer = this.#shape(this.stickX);
    this.throttle = trigger(pad.buttons[BUTTON.RT]?.value ?? 0);
    this.brake = trigger(pad.buttons[BUTTON.LT]?.value ?? 0);

    let active = this.stickX !== 0 || this.stickY !== 0 || this.throttle > 0 || this.brake > 0;
    for (const name of Object.keys(BUTTON) as ButtonName[]) {
      const down = pad.buttons[BUTTON[name]]?.pressed ?? false;
      if (down && !this.#held.has(name)) this.#pressed.add(name);
      if (down) {
        this.#held.add(name);
        active = true;
      } else this.#held.delete(name);
    }
    if (active) this.lastUsed = performance.now();
  }

  isDown(name: ButtonName): boolean {
    return this.#held.has(name);
  }

  /** Pressed since the previous poll. */
  wasPressed(name: ButtonName): boolean {
    return this.#pressed.has(name);
  }

  /** Whether this browser can make the controller vibrate (Chrome and Edge can). */
  get canVibrate(): boolean {
    return typeof this.#pad?.vibrationActuator?.playEffect === 'function';
  }

  /** Vibration: the strong (low, heavy) and weak (high, buzzy) motors, 0..1, for some ms. */
  rumble(strong: number, weak: number, ms: number): void {
    const actuator = this.#pad?.vibrationActuator;
    if (!actuator || typeof actuator.playEffect !== 'function') return;
    actuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
  }

  /** Below the dead zone: 0; above it, rescaled so the full range is still reached. */
  #deadZone(x: number): number {
    const a = Math.abs(x);
    if (a < this.deadZone) return 0;
    return Math.sign(x) * Math.min(1, (a - this.deadZone) / (1 - this.deadZone));
  }

  /**
   * A gentle curve: small stick movements give finer steering, full movement still gives full
   * lock. Sensitivity 5 is out = t × (0.45 + 0.55 t); higher is closer to straight (more
   * response near the centre), lower more curved.
   */
  #shape(x: number): number {
    const t = Math.abs(x);
    const a = Math.min(1, 0.09 * this.sensitivity);
    return Math.sign(x) * t * (a + (1 - a) * t);
  }
}

function trigger(v: number): number {
  return v < TRIGGER_DEAD_ZONE ? 0 : Math.min(1, (v - TRIGGER_DEAD_ZONE) / (1 - TRIGGER_DEAD_ZONE));
}

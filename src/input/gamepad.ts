/**
 * A controller in the browser's "standard" layout (Xbox order). Browsers don't send controller
 * events; the state has to be read ("polled") every frame.
 */
export const BUTTON = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LT: 6,
  RT: 7,
  View: 8,
  Menu: 9,
} as const;

export type ButtonName = keyof typeof BUTTON;

/** Stick movement below this counts as zero (sticks never rest exactly at the centre). */
export const STICK_DEAD_ZONE = 0.12;
/** Trigger values below this count as zero. */
const TRIGGER_DEAD_ZONE = 0.04;

export class Gamepad {
  /** performance.now() of the last real use (for "last used device"). */
  lastUsed = -Infinity;
  connected = false;
  steer = 0;
  throttle = 0;
  brake = 0;
  readonly #held = new Set<ButtonName>();
  readonly #pressed = new Set<ButtonName>();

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
    this.connected = pad !== null;
    if (pad) this.status = pad.id.slice(0, 60);
    else if (pads.length > 0) this.status = 'controller in an unknown layout (try a USB cable)';
    if (!pad) {
      this.steer = this.throttle = this.brake = 0;
      this.#held.clear();
      return;
    }

    this.steer = shapeStick(pad.axes[0] ?? 0);
    this.throttle = trigger(pad.buttons[BUTTON.RT]?.value ?? 0);
    this.brake = trigger(pad.buttons[BUTTON.LT]?.value ?? 0);

    let active = this.steer !== 0 || this.throttle > 0 || this.brake > 0;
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
}

/**
 * Dead zone, then a gentle curve: small stick movements give finer steering, full movement
 * still gives full lock.
 */
function shapeStick(x: number): number {
  const a = Math.abs(x);
  if (a < STICK_DEAD_ZONE) return 0;
  const t = Math.min(1, (a - STICK_DEAD_ZONE) / (1 - STICK_DEAD_ZONE));
  return Math.sign(x) * t * (0.45 + 0.55 * t);
}

function trigger(v: number): number {
  return v < TRIGGER_DEAD_ZONE ? 0 : Math.min(1, (v - TRIGGER_DEAD_ZONE) / (1 - TRIGGER_DEAD_ZONE));
}

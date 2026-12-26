/**
 * The input format: the only way into the car. Every device (gamepad, keyboard, touch and tilt,
 * later recorded replays) is turned into this, once per simulation tick.
 */
export type CarInput = {
  /** -1 full left … 0 straight … +1 full right. */
  steer: number;
  /** 0 … 1. */
  throttle: number;
  /** 0 … 1. When stopped, holding the brake engages reverse. */
  brake: number;
  handbrake: boolean;
  /** One gear up or down in this tick (manual gearbox only; the automatic ignores it). */
  shift: -1 | 0 | 1;
};

export const NO_INPUT: Readonly<CarInput> = { steer: 0, throttle: 0, brake: 0, handbrake: false, shift: 0 };

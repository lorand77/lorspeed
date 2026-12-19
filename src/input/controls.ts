import type { CarInput } from '../sim/input.ts';
import { Gamepad } from './gamepad.ts';
import { Keyboard } from './keyboard.ts';

export type Device = 'gamepad' | 'keyboard';

/** One-off actions, outside the car input. */
export type Action = 'camera' | 'reset' | 'restart' | 'pause';

/** Keyboard steering: how fast the steering builds up and returns, in full-locks per second. */
const KEY_STEER_RATE = 2.2;
const KEY_RETURN_RATE = 4;

/**
 * Turns the keyboard and the controller into the input format and actions, and remembers which
 * device was used last (button prompts will follow it).
 */
export class Controls {
  readonly keyboard: Keyboard;
  readonly gamepad = new Gamepad();
  #keySteer = 0;

  constructor(target: Window) {
    this.keyboard = new Keyboard(target);
  }

  get device(): Device {
    return this.gamepad.lastUsed > this.keyboard.lastUsed ? 'gamepad' : 'keyboard';
  }

  /** Once per frame, before anything reads the controls. */
  poll(): void {
    this.gamepad.poll();
  }

  /** Once per frame, after everything has read the controls. */
  endFrame(): void {
    this.keyboard.endFrame();
  }

  /** Actions pressed this frame. */
  actions(): Set<Action> {
    const k = this.keyboard;
    const g = this.gamepad;
    const out = new Set<Action>();
    if (k.wasPressed('KeyC') || g.wasPressed('Y')) out.add('camera');
    if (k.wasPressed('Backspace') || g.wasPressed('X')) out.add('reset');
    if (k.wasPressed('KeyR') || g.wasPressed('View')) out.add('restart');
    if (k.wasPressed('Escape') || g.wasPressed('Menu')) out.add('pause');
    return out;
  }

  /** Held: look behind the car. */
  lookingBack(): boolean {
    return this.gamepad.isDown('B') || this.keyboard.isDown('KeyB');
  }

  /** The car input for one simulation tick (dt seconds). */
  carInput(dt: number): CarInput {
    const k = this.keyboard;
    // Keyboard steering builds up over time instead of jumping to full lock, and returns faster.
    const target = (k.isDown('KeyD', 'ArrowRight') ? 1 : 0) - (k.isDown('KeyA', 'ArrowLeft') ? 1 : 0);
    const rate = target === 0 || target * this.#keySteer < 0 ? KEY_RETURN_RATE : KEY_STEER_RATE;
    const step = rate * dt;
    this.#keySteer += Math.max(-step, Math.min(step, target - this.#keySteer));

    if (this.device === 'gamepad') {
      const g = this.gamepad;
      return { steer: g.steer, throttle: g.throttle, brake: g.brake, handbrake: g.isDown('A') };
    }
    return {
      steer: this.#keySteer,
      throttle: k.isDown('KeyW', 'ArrowUp') ? 1 : 0,
      brake: k.isDown('KeyS', 'ArrowDown') ? 1 : 0,
      handbrake: k.isDown('Space'),
    };
  }
}

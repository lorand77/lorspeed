import type { CarInput } from '../sim/input.ts';
import { Gamepad } from './gamepad.ts';
import { Keyboard } from './keyboard.ts';
import { Touch } from './touch.ts';

/** tilt, touch: a phone or tablet, steered by tilting it or with the slider on the screen. */
export type Device = 'gamepad' | 'keyboard' | 'tilt' | 'touch';

/** Driven and tapped with the fingers. */
export const byTouch = (device: Device) => device === 'tilt' || device === 'touch';

/** One-off actions, outside the car input. */
export type Action = 'camera' | 'reset' | 'restart' | 'pause';

/** Menu navigation: one step on press, then repeats after REPEAT_DELAY every REPEAT_EVERY ms. */
const REPEAT_DELAY = 400;
const REPEAT_EVERY = 110;
const DIRECTIONS = ['up', 'down', 'left', 'right'] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** Menu input for one frame; prevTab/nextTab: LB/RB or Q/E (tabs, as on the log-in screen). */
export type Nav = Record<Direction | 'confirm' | 'back' | 'prevTab' | 'nextTab', boolean>;

/** Keyboard steering: how fast the steering builds up and returns, in full-locks per second. */
const KEY_STEER_RATE = 2.2;
const KEY_RETURN_RATE = 4;

/**
 * Turns the keyboard, the controller and a phone's touches and tilt into the input format and actions, and remembers which
 * device was used last (button prompts follow it).
 */
export class Controls {
  readonly keyboard: Keyboard;
  readonly gamepad = new Gamepad();
  readonly touch: Touch;
  #keySteer = 0;
  /** Gear changes pressed and not yet given to a tick: up minus down. */
  #shifts = 0;
  readonly #nextRepeat: Record<Direction, number> = { up: -1, down: -1, left: -1, right: -1 };

  /** `container`: where the buttons for touch go. */
  constructor(target: Window, container: HTMLElement) {
    this.keyboard = new Keyboard(target);
    this.touch = new Touch(container);
  }

  get device(): Device {
    const { gamepad, keyboard, touch } = this;
    if (touch.lastUsed > gamepad.lastUsed && touch.lastUsed > keyboard.lastUsed) return touch.device;
    return gamepad.lastUsed > keyboard.lastUsed ? 'gamepad' : 'keyboard';
  }

  /** Once per frame, before anything reads the controls. */
  poll(): void {
    this.gamepad.poll();
    // Kept until a tick takes them: on a fast screen some frames have no tick.
    if (this.gamepad.wasPressed('RB') || this.keyboard.wasPressed('KeyE')) this.#shifts++;
    if (this.gamepad.wasPressed('LB') || this.keyboard.wasPressed('KeyQ')) this.#shifts--;
  }

  /** Once per frame, after everything has read the controls. */
  endFrame(): void {
    this.keyboard.endFrame();
    this.touch.endFrame();
  }

  /** Actions pressed this frame. */
  actions(): Set<Action> {
    const k = this.keyboard;
    const g = this.gamepad;
    const t = this.touch;
    const out = new Set<Action>();
    if (k.wasPressed('KeyC') || g.wasPressed('Y')) out.add('camera');
    if (k.wasPressed('Backspace') || g.wasPressed('X') || t.wasPressed('reset')) out.add('reset');
    if (k.wasPressed('KeyR') || g.wasPressed('View')) out.add('restart');
    if (k.wasPressed('Escape') || g.wasPressed('Menu') || t.wasPressed('pause')) out.add('pause');
    return out;
  }

  /** Menu input this frame (directions repeat while held). */
  nav(now: number): Nav {
    this.#shifts = 0; // LB and RB are the menus' here
    const k = this.keyboard;
    const g = this.gamepad;
    const held: Record<Direction, boolean> = {
      up: k.isDown('ArrowUp', 'KeyW') || g.isDown('Up') || g.stickY < -0.5,
      down: k.isDown('ArrowDown', 'KeyS') || g.isDown('Down') || g.stickY > 0.5,
      left: k.isDown('ArrowLeft', 'KeyA') || g.isDown('Left') || g.stickX < -0.5,
      right: k.isDown('ArrowRight', 'KeyD') || g.isDown('Right') || g.stickX > 0.5,
    };
    const nav: Nav = { up: false, down: false, left: false, right: false, confirm: false, back: false, prevTab: false, nextTab: false };
    for (const d of DIRECTIONS) {
      if (!held[d]) this.#nextRepeat[d] = -1;
      else if (this.#nextRepeat[d] < 0) {
        nav[d] = true;
        this.#nextRepeat[d] = now + REPEAT_DELAY;
      } else if (now >= this.#nextRepeat[d]) {
        nav[d] = true;
        this.#nextRepeat[d] = now + REPEAT_EVERY;
      }
    }
    // A key tapped and released between two frames still counts.
    const tapped: Record<Direction, boolean> = {
      up: k.wasPressed('ArrowUp', 'KeyW'),
      down: k.wasPressed('ArrowDown', 'KeyS'),
      left: k.wasPressed('ArrowLeft', 'KeyA'),
      right: k.wasPressed('ArrowRight', 'KeyD'),
    };
    for (const d of DIRECTIONS) if (tapped[d] && !held[d]) nav[d] = true;
    nav.confirm = g.wasPressed('A') || k.wasPressed('Enter', 'NumpadEnter', 'Space');
    nav.back = g.wasPressed('B') || k.wasPressed('Escape', 'Backspace');
    nav.prevTab = g.wasPressed('LB') || k.wasPressed('KeyQ');
    nav.nextTab = g.wasPressed('RB') || k.wasPressed('KeyE');
    return nav;
  }

  /** Screen buttons (finish screen), pressed this frame. */
  menuPressed(name: 'confirm' | 'next' | 'board' | 'login' | 'back'): boolean {
    const k = this.keyboard;
    const g = this.gamepad;
    if (name === 'confirm') return g.wasPressed('A') || k.wasPressed('Enter', 'NumpadEnter');
    if (name === 'next') return g.wasPressed('X') || k.wasPressed('KeyN');
    if (name === 'board') return g.wasPressed('Y') || k.wasPressed('KeyL');
    if (name === 'login') return g.wasPressed('X') || k.wasPressed('KeyL');
    return g.wasPressed('B') || k.wasPressed('Escape');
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

    const shift = Math.sign(this.#shifts) as -1 | 0 | 1;
    this.#shifts -= shift;

    const { device } = this;
    if (byTouch(device)) return { ...this.touch.input(), shift };
    if (device === 'gamepad') {
      const g = this.gamepad;
      return { steer: g.steer, throttle: g.throttle, brake: g.brake, handbrake: g.isDown('A'), shift };
    }
    return {
      steer: this.#keySteer,
      throttle: k.isDown('KeyW', 'ArrowUp') ? 1 : 0,
      brake: k.isDown('KeyS', 'ArrowDown') ? 1 : 0,
      handbrake: k.isDown('Space'),
      shift,
    };
  }
}

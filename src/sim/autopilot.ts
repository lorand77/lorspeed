import { Quaternion, Vector3 } from 'three';
import type { CarState } from './car.ts';
import type { CarInput } from './input.ts';
import type { Stage } from './stage.ts';

/**
 * A simple, careful driver: steers at the road centre a little ahead, slows down for bends.
 * For tests and screenshots; the AI drivers that set medal times (milestone 5) start from it.
 */
export class Autopilot {
  readonly #stage: Stage;
  #hint = -1;
  readonly #local = new Vector3();
  readonly #inverse = new Quaternion();

  constructor(stage: Stage) {
    this.#stage = stage;
  }

  input(state: CarState): CarInput {
    const stage = this.#stage;
    const here = stage.project(state.position.x, state.position.z, this.#hint);
    this.#hint = here.index;
    const ahead = stage.at(here.s + 8 + Math.abs(state.speed) * 0.6).position;
    this.#local.copy(ahead).sub(state.position).applyQuaternion(this.#inverse.copy(state.rotation).invert());
    const steer = Math.max(-1, Math.min(1, 2.5 * Math.atan2(this.#local.z, this.#local.x)));
    // Target speed from how much the road turns in the next 40 m.
    const bend = stage.at(here.s + 40).direction.angleTo(here.direction);
    const target = Math.max(9, 30 - 40 * bend);
    const fast = state.speed > target;
    return { steer, throttle: fast ? 0 : 1, brake: fast && state.speed > target + 3 ? 0.6 : 0, handbrake: false };
  }
}

import { Quaternion, Vector3 } from 'three';
import type { CarState } from './car.ts';
import type { CarInput } from './input.ts';
import { GRAVITY } from './physics.ts';
import type { Stage } from './stage.ts';

/**
 * How briskly a driver takes the bends: the sideways force held in a bend and the braking before
 * it, in g. The car can do about 1.2 g in a bend and 1.1 g braking; a good player uses most of it.
 */
export type Pace = { cornerG: number; brakeG: number };

/** A good, clean driver: the yardstick that cutting across the grass must not beat (test/cuts.test.ts). */
export const BRISK: Pace = { cornerG: 1.0, brakeG: 0.8 };

/** How far ahead a paced driver looks for bends, m: enough to brake from top speed. */
const LOOK_AHEAD = 220;
const LOOK_STEP = 5;
/** Fastest a paced driver plans to go, m/s (about 200 km/h). */
const TOP = 55;

/** How sharply the road bends at s, 1/m (1 ÷ the radius). */
function curvature(stage: Stage, s: number): number {
  const a = stage.at(s - 5).direction;
  const b = stage.at(s + 5).direction;
  return Math.abs(a.x * b.z - a.z * b.x) / 10; // sine of the turn ≈ the turn, over 10 m
}

/**
 * The fastest a driver at this pace can be going at s and still make every bend ahead: each bend's
 * speed (cornerG at its radius), plus what braking can take off on the way there.
 */
export function paceSpeed(stage: Stage, s: number, pace: Pace): number {
  let v = TOP;
  for (let d = 0; d <= LOOK_AHEAD; d += LOOK_STEP) {
    const k = curvature(stage, s + d);
    const bend = k > 1e-5 ? Math.sqrt((pace.cornerG * GRAVITY) / k) : TOP;
    v = Math.min(v, Math.sqrt(bend * bend + 2 * pace.brakeG * GRAVITY * d));
  }
  return v;
}

/**
 * A simple driver: steers at the road centre a little ahead, slows down for bends. Careful by
 * default (for screenshots, demos and the benchmark); with a pace, as fast as that pace allows
 * (tests). The AI drivers that set medal times (milestone 5) start from it.
 */
export class Autopilot {
  readonly #stage: Stage;
  readonly #pace: Pace | null;
  #hint = -1;
  readonly #local = new Vector3();
  readonly #inverse = new Quaternion();

  constructor(stage: Stage, pace: Pace | null = null) {
    this.#stage = stage;
    this.#pace = pace;
  }

  input(state: CarState): CarInput {
    const stage = this.#stage;
    const here = stage.project(state.position.x, state.position.z, this.#hint);
    this.#hint = here.index;
    const ahead = stage.at(here.s + 8 + Math.abs(state.speed) * 0.6).position;
    this.#local.copy(ahead).sub(state.position).applyQuaternion(this.#inverse.copy(state.rotation).invert());
    const steer = Math.max(-1, Math.min(1, 2.5 * Math.atan2(this.#local.z, this.#local.x)));
    if (this.#pace) {
      const target = paceSpeed(stage, here.s, this.#pace);
      const over = state.speed - target;
      return { steer, throttle: over > 0 ? 0 : 1, brake: over > 0.5 ? Math.min(1, over / 3) : 0, handbrake: false, shift: 0 };
    }
    // Careful: a target speed from how much the road turns in the next 40 m.
    const bend = stage.at(here.s + 40).direction.angleTo(here.direction);
    const target = Math.max(9, 30 - 40 * bend);
    const fast = state.speed > target;
    return { steer, throttle: fast ? 0 : 1, brake: fast && state.speed > target + 3 ? 0.6 : 0, handbrake: false, shift: 0 };
  }
}

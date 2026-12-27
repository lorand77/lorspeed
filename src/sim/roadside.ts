/**
 * What stands beside the road on every stage, worked out from the road itself (not stored in the
 * stage file): the roadside posts and the checkpoints' flags, which the car knocks over, and the
 * start and finish banners' poles, which are solid. The physics and the renderer
 * (src/render/polesView.ts, stageView.ts) use the same lists, so what you hit is what you see.
 */

import { Quaternion, Vector3 } from 'three';
import type { Car } from './car.ts';
import type { GroundShape, Vec } from './ground.ts';
import type { Stage } from './stage.ts';
import type { CarTuning } from './tuning.ts';

/** A post or a flag's pole: where its foot is, and the road's direction there (unit, horizontal). */
export type Pole = Vec & { kind: 'post' | 'flag'; dx: number; dz: number };

/** Sizes, m; `offset` is the distance from the asphalt's edge. */
export const POLES = {
  post: { height: 0.95, radius: 0.06, offset: 1.0 },
  flag: { height: 4.7, radius: 0.06, offset: 1.4 },
} as const;
export const BANNER_POLE = { height: 5.6, radius: 0.1, offset: 1.4 };
/** Roadside posts: one on each side every this many metres. */
const POST_SPACING = 40;

/**
 * What knocking one over costs: this much speed, m/s (2.5 km/h), but never more than this share
 * of the car's speed, so a crawling car isn't stopped.
 */
export const KNOCK = { speedLoss: 0.7, mostOfSpeed: 0.1 };

/** One point on each side of the road at distance s, `offset` m from the asphalt. */
function bothSides(stage: Stage, s: number, offset: number): (Vec & { dx: number; dz: number })[] {
  const { position: p, direction: d } = stage.at(s);
  return [-1, 1].map((side) => {
    const off = side * (stage.width / 2 + offset);
    return { x: p.x - d.z * off, y: p.y, z: p.z + d.x * off, dx: d.x, dz: d.z };
  });
}

/** Everything the car can knock over: the posts, then two flags per checkpoint (the finish has its banner). */
export function knockablePoles(stage: Stage): Pole[] {
  const out: Pole[] = [];
  for (let s = 0; s < stage.length; s += POST_SPACING) for (const p of bothSides(stage, s, POLES.post.offset)) out.push({ kind: 'post', ...p });
  for (const s of stage.data.checkpoints.slice(0, -1)) for (const p of bothSides(stage, s, POLES.flag.offset)) out.push({ kind: 'flag', ...p });
  return out;
}

/** The banners' poles, for the physics. */
export function bannerShapes(stage: Stage): GroundShape[] {
  const { height, radius, offset } = BANNER_POLE;
  return [stage.data.start, stage.data.checkpoints[stage.data.checkpoints.length - 1]].flatMap((s) =>
    bothSides(stage, s, offset).map(({ x, y, z }): GroundShape => ({ kind: 'post', centre: { x, y: y + height / 2, z }, radius, halfHeight: height / 2, surface: 'concrete', look: 'scenery' })),
  );
}

/** A pole knocked over: which one, when, and how the car hit it. */
export type Knock = {
  /** Index in the list of poles. */
  pole: number;
  /** The simulation's tick count when it was hit. */
  tick: number;
  /** The car's velocity over the ground, m/s. */
  vx: number;
  vz: number;
  /** Which side of the car's path the pole stood on: 1 right, -1 left. */
  side: 1 | -1;
};

/** Poles further than this from the car (its middle) can't touch it, m. */
const REACH = 3;

/**
 * The poles that can be knocked over. They aren't in the physics world: each tick the car's body
 * is checked against those still standing. A hit takes a little speed and the pole is down until
 * the next start; its flight is only drawn.
 */
export class KnockablePoles {
  readonly poles: readonly Pole[];
  /** The poles down, in the order they were hit. A new list after a restart. */
  knocks: Knock[] = [];
  readonly #tuning: CarTuning;
  readonly #down: boolean[];
  readonly #inverse = new Quaternion();
  readonly #foot = new Vector3();
  readonly #along = new Vector3();

  constructor(poles: readonly Pole[], tuning: CarTuning) {
    this.poles = poles;
    this.#tuning = tuning;
    this.#down = poles.map(() => false);
  }

  /** All standing again. */
  restart(): void {
    this.#down.fill(false);
    this.knocks = [];
  }

  /** After the physics step. */
  tick(car: Car, ticks: number): void {
    const { position, rotation } = car.state;
    for (let i = 0; i < this.poles.length; i++) {
      if (this.#down[i]) continue;
      const p = this.poles[i];
      const x = p.x - position.x;
      const z = p.z - position.z;
      if (x * x + z * z > REACH * REACH) continue;
      // The pole as a line in the car's own frame, against the car's two boxes.
      const { height, radius } = POLES[p.kind];
      this.#inverse.copy(rotation).invert();
      const foot = this.#foot.set(x, p.y - position.y, z).applyQuaternion(this.#inverse);
      const along = this.#along.set(0, height, 0).applyQuaternion(this.#inverse);
      if (!this.#tuning.colliders.some((box) => crosses(foot, along, box, radius))) continue;

      this.#down[i] = true;
      const v = car.body.linvel();
      this.knocks.push({ pole: i, tick: ticks, vx: v.x, vz: v.z, side: v.x * z - v.z * x < 0 ? -1 : 1 });
      const speed = Math.sqrt(v.x * v.x + v.z * v.z);
      if (speed < 0.01) continue;
      const push = (-this.#tuning.mass * Math.min(KNOCK.speedLoss, KNOCK.mostOfSpeed * speed)) / speed;
      car.body.applyImpulse({ x: v.x * push, y: 0, z: v.z * push }, true);
    }
  }
}

/**
 * Whether the line from `foot` to `foot + along` passes through a box grown by `radius`: for each
 * axis, the stretch of the line (0..1) between the box's two faces; it crosses if all three overlap.
 */
function crosses(foot: Vec, along: Vec, box: { centre: Vec; half: Vec }, radius: number): boolean {
  let from = 0;
  let to = 1;
  for (const axis of ['x', 'y', 'z'] as const) {
    const start = foot[axis] - box.centre[axis];
    const half = box.half[axis] + radius;
    const step = along[axis];
    if (step < 1e-9 && step > -1e-9) {
      if (start > half || start < -half) return false;
      continue;
    }
    const a = (-half - start) / step;
    const b = (half - start) / step;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  }
  return from <= to;
}

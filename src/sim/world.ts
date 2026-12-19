import type { Collider, World } from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { Car } from './car.ts';
import type { CarInput } from './input.ts';
import { GRAVITY, loadPhysics, TICK_SECONDS, type Rapier } from './physics.ts';
import { SURFACES, type Surface } from './surfaces.ts';
import type { Ground } from './testGround.ts';
import { CAR, type CarTuning } from './tuning.ts';

/**
 * The whole simulation: the physics world, the ground and the car. One `tick()` is 1/60 s.
 * Runs the same in the browser and in Node (tests).
 */
export class SimWorld {
  readonly rapier: Rapier;
  readonly world: World;
  readonly ground: Ground;
  readonly car: Car;
  /** Ticks since the start. */
  ticks = 0;
  readonly #surfaces = new Map<number, Surface>();
  readonly #startPosition: Vector3;
  readonly #startRotation = new Quaternion();

  static async create(ground: Ground, tuning: CarTuning = CAR): Promise<SimWorld> {
    return new SimWorld(await loadPhysics(), ground, tuning);
  }

  private constructor(rapier: Rapier, ground: Ground, tuning: CarTuning) {
    this.rapier = rapier;
    this.ground = ground;
    this.world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = TICK_SECONDS;

    for (const shape of ground.shapes) {
      let desc;
      if (shape.kind === 'box') {
        desc = rapier.ColliderDesc.cuboid(shape.half.x, shape.half.y, shape.half.z).setTranslation(
          shape.centre.x,
          shape.centre.y,
          shape.centre.z,
        );
      } else if (shape.kind === 'hull') {
        desc = rapier.ColliderDesc.convexHull(new Float32Array(shape.points.flatMap((p) => [p.x, p.y, p.z])));
        if (!desc) throw new Error('Bad ramp shape');
      } else {
        // Rapier's capsule stands along y; turn it a quarter turn about x to lie along z.
        desc = rapier.ColliderDesc.capsule(shape.halfLength, shape.radius)
          .setTranslation(shape.centre.x, shape.centre.y, shape.centre.z)
          .setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 });
      }
      desc.setFriction(0.8);
      const collider = this.world.createCollider(desc);
      this.#surfaces.set(collider.handle, shape.surface);
    }

    this.#startPosition = new Vector3(ground.start.x, ground.start.y, ground.start.z);
    this.car = new Car(rapier, this.world, tuning, this.#startPosition, this.#startRotation);
  }

  /** The grip of whatever a wheel is standing on (1 if unknown). */
  readonly gripOf = (collider: Collider | null): number => {
    const surface = collider ? this.#surfaces.get(collider.handle) : undefined;
    return surface ? SURFACES[surface].grip : 1;
  };

  tick(input: CarInput): void {
    this.car.update(input, TICK_SECONDS, this.gripOf);
    this.world.step();
    this.car.readState();
    this.ticks++;
  }

  /** Back to the start line, standing still. */
  restart(): void {
    this.car.place(this.#startPosition, this.#startRotation);
    this.ticks = 0;
  }

  /** Puts the car back on its wheels where it is. */
  resetCar(): void {
    const p = this.car.state.position;
    const ray = new this.rapier.Ray({ x: p.x, y: p.y + 10, z: p.z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, 100, true, undefined, undefined, undefined, this.car.body);
    this.car.resetUpright(hit ? p.y + 10 - hit.timeOfImpact : 0);
  }

  free(): void {
    this.world.free();
  }
}

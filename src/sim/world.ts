import type { Collider, World } from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { Car } from './car.ts';
import type { CarInput } from './input.ts';
import { GRAVITY, loadPhysics, TICK_SECONDS, type Rapier } from './physics.ts';
import { SURFACES, type Surface } from './surfaces.ts';
import type { Ground } from './ground.ts';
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
      } else if (shape.kind === 'heightfield') {
        // Rapier's heightfield is centred on its position, rows along z and columns along x, with
        // the heights column by column; the stage stores them row by row, so transpose.
        const { nx, nz, cell } = shape;
        const heights = new Float32Array(nx * nz);
        for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) heights[ix * nz + iz] = shape.heights[iz * nx + ix];
        const size = { x: (nx - 1) * cell, y: 1, z: (nz - 1) * cell };
        desc = rapier.ColliderDesc.heightfield(nz - 1, nx - 1, heights, size, rapier.HeightFieldFlags.FIX_INTERNAL_EDGES)
          .setTranslation(shape.x0 + size.x / 2, 0, shape.z0 + size.z / 2);
      } else if (shape.kind === 'mesh') {
        desc = rapier.ColliderDesc.trimesh(shape.vertices, shape.indices, rapier.TriMeshFlags.FIX_INTERNAL_EDGES);
      } else if (shape.kind === 'post') {
        desc = rapier.ColliderDesc.cylinder(shape.halfHeight, shape.radius).setTranslation(shape.centre.x, shape.centre.y, shape.centre.z);
      } else if (shape.kind === 'block') {
        desc = rapier.ColliderDesc.cuboid(shape.half.x, shape.half.y, shape.half.z)
          .setTranslation(shape.centre.x, shape.centre.y, shape.centre.z)
          .setRotation(shape.rotation);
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
    if (ground.startRotation) this.#startRotation.copy(ground.startRotation);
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

  /** Puts the car somewhere, standing still (a reset to the road). */
  placeCar(pose: { position: Vector3; rotation: Quaternion }): void {
    this.car.place(pose.position, pose.rotation);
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

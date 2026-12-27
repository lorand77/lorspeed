import type { Collider, ColliderDesc, World } from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { Car } from './car.ts';
import type { CarInput } from './input.ts';
import { GRAVITY, loadPhysics, TICK_SECONDS, type Rapier } from './physics.ts';
import { KnockablePoles } from './roadside.ts';
import { VERGE_WIDTH, type Surface } from './surfaces.ts';
import type { Ground } from './ground.ts';
import { CAR, type CarTuning } from './tuning.ts';

/**
 * Posts and blocks (tree trunks, the banners' poles, walls, rails, buildings) are sorted into squares this
 * many metres across, and only the squares around the car are in the physics world. Rapier spends
 * a little time on every collider at every step, even on ones that never move: on Tuscany 1, its
 * 7,174 colliders made a step cost 0.73 ms against 0.08 ms for the terrain and road alone
 * (measured in Node), and about ten times that on the Xbox, where it was most of each frame.
 */
const SQUARE = 50;
/** Squares on each side of the car's square that are in the world: all within 100 m of the car. */
const NEAR = 2;
/** Squares are taken out only this far away: a car driving along a square's edge would otherwise
 * add and remove the same ones again and again. */
const FAR = 3;

/** One square's posts and blocks: how to make each collider, and the colliders while it's in. */
type Square = { x: number; z: number; parts: { desc: ColliderDesc; surface: Surface }[]; colliders: Collider[] | null };

/**
 * The whole simulation: the physics world, the ground and the car. One `tick()` is 1/60 s.
 * Runs the same in the browser and in Node (tests).
 */
export class SimWorld {
  readonly rapier: Rapier;
  readonly world: World;
  readonly ground: Ground;
  readonly car: Car;
  /** The posts and flags beside the road, and which are knocked over. */
  readonly poles: KnockablePoles;
  /** Ticks since the start. */
  ticks = 0;
  readonly #surfaces = new Map<number, Surface>();
  readonly #startPosition: Vector3;
  readonly #startRotation = new Quaternion();
  readonly #squares = new Map<string, Square>();
  /** The square the car was in when the squares were last brought up to date. */
  #carSquare = '';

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
      if (shape.kind === 'post' || shape.kind === 'block') {
        const x = Math.floor(shape.centre.x / SQUARE);
        const z = Math.floor(shape.centre.z / SQUARE);
        const key = `${x},${z}`;
        let square = this.#squares.get(key);
        if (!square) this.#squares.set(key, (square = { x, z, parts: [], colliders: null }));
        square.parts.push({ desc, surface: shape.surface });
        continue;
      }
      this.#add(desc, shape.surface);
    }

    this.#startPosition = new Vector3(ground.start.x, ground.start.y, ground.start.z);
    if (ground.startRotation) this.#startRotation.copy(ground.startRotation);
    this.car = new Car(rapier, this.world, tuning, this.#startPosition, this.#startRotation);
    this.poles = new KnockablePoles(ground.poles ?? [], tuning);
    this.#updateSquares();
  }

  #add(desc: ColliderDesc, surface: Surface): Collider {
    const collider = this.world.createCollider(desc);
    this.#surfaces.set(collider.handle, surface);
    return collider;
  }

  /** Puts the squares near the car into the world and takes the far ones out (see SQUARE). */
  #updateSquares(): void {
    const p = this.car.body.translation();
    const x = Math.floor(p.x / SQUARE);
    const z = Math.floor(p.z / SQUARE);
    const key = `${x},${z}`;
    if (key === this.#carSquare) return;
    this.#carSquare = key;
    for (const square of this.#squares.values()) {
      const away = Math.max(Math.abs(square.x - x), Math.abs(square.z - z));
      if (away <= NEAR && !square.colliders) square.colliders = square.parts.map(({ desc, surface }) => this.#add(desc, surface));
      else if (away > FAR && square.colliders) {
        for (const collider of square.colliders) {
          this.#surfaces.delete(collider.handle);
          this.world.removeCollider(collider, false);
        }
        square.colliders = null;
      }
    }
  }

  /** What a wheel is standing on, touching the ground at (x, z): field ground near the road is the verge. */
  readonly surfaceOf = (collider: Collider | null, x: number, z: number): Surface => {
    const surface = (collider && this.#surfaces.get(collider.handle)) || 'asphalt';
    const edge = this.ground.roadEdgeDistance;
    return surface === 'field' && edge && edge(x, z) < VERGE_WIDTH ? 'verge' : surface;
  };

  tick(input: CarInput): void {
    this.#updateSquares(); // first: the car may have been moved (a reset, a restart)
    this.car.update(input, TICK_SECONDS, this.surfaceOf);
    this.world.step();
    this.car.readState();
    this.ticks++;
    this.poles.tick(this.car, this.ticks);
  }

  /** Back to the start line, standing still, with every post and flag up again. */
  restart(): void {
    this.car.place(this.#startPosition, this.#startRotation);
    this.poles.restart();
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

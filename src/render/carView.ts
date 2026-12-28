import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import carUrl from '../../assets/cars/asti-stradale-89.glb?url';
import type { CarState } from '../sim/car.ts';
import { CAR } from '../sim/tuning.ts';
import type { StripesId } from './paints.ts';
import { Stripes } from './stripes.ts';
import { readSunMap } from './sunMap.ts';

/** The body's material: its colour is the paint (paints.ts). */
const PAINT_MATERIAL = 'APGRPA89_Bodymat';
/** Parody badges and number plates: hidden until the asset tool removes them. */

/** What the renderer keeps of a tick, to draw in between two ticks. */
type Snapshot = {
  position: THREE.Vector3;
  rotation: THREE.Quaternion;
  wheels: { steering: number; spin: number; centreY: number }[];
};

type WheelRig = {
  /** Moves up and down with the suspension and turns with the steering. */
  steer: THREE.Object3D;
  /** Child of `steer`: rolls the wheel. */
  spin: THREE.Object3D;
};

function snapshotOf(state: CarState, into?: Snapshot): Snapshot {
  const s = into ?? {
    position: new THREE.Vector3(),
    rotation: new THREE.Quaternion(),
    wheels: state.wheels.map(() => ({ steering: 0, spin: 0, centreY: 0 })),
  };
  s.position.copy(state.position);
  s.rotation.copy(state.rotation);
  state.wheels.forEach((w, i) => Object.assign(s.wheels[i], { steering: w.steering, spin: w.spin, centreY: w.centreY }));
  return s;
}

/** The body's jiggle on bumpy ground at full shake: up and down (m), roll and pitch (rad). */
const SHAKE = { lift: 0.025, roll: 0.01, pitch: 0.008 };

/**
 * Joins the parts of the car that never move against each other (body panels, glass, lights,
 * interior, underside) into one shape per material. The model has 29 parts and each costs a draw
 * call, twice with the shadow: handing draw calls over to the graphics card is much of each frame
 * on the Xbox. The wheels and brake calipers (under the `moving` pivots) stay separate.
 */
function mergeFixedParts(model: THREE.Object3D, moving: Set<THREE.Object3D>): void {
  model.updateMatrixWorld(true);
  const toModel = model.matrixWorld.clone().invert();
  const groups = new Map<THREE.Material, THREE.Mesh[]>();
  const visit = (o: THREE.Object3D) => {
    if (moving.has(o)) return;
    if (o instanceof THREE.Mesh && !Array.isArray(o.material)) {
      const list = groups.get(o.material) ?? [];
      list.push(o);
      groups.set(o.material, list);
    }
    for (const child of o.children) visit(child);
  };
  visit(model);
  for (const [material, meshes] of groups) {
    if (meshes.length < 2) continue;
    const geometries = meshes.map((m) => m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toModel, m.matrixWorld)));
    const merged = mergeGeometries(geometries);
    if (!merged) continue; // parts with different kinds of data: leave them as they are
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `car: ${material.name}`;
    mesh.castShadow = mesh.receiveShadow = true;
    model.add(mesh);
    for (const m of meshes) {
      m.removeFromParent();
      m.geometry.dispose();
    }
  }
}

/**
 * The Asti on screen. The simulation runs at 60 ticks a second; the screen may draw more often
 * (or unevenly), so each frame the car is drawn part-way between the last two ticks
 * ("interpolation"): positions by straight-line blending, rotations with a quaternion blend
 * (slerp), which turns smoothly along the shortest way.
 */
export class CarView {
  #shake = 0;
  #shakeTime = 0;
  readonly #jiggle = new THREE.Euler();
  readonly #jiggleQ = new THREE.Quaternion();
  readonly root = new THREE.Group();
  readonly #wheels: WheelRig[] = [];
  readonly #paint: THREE.MeshStandardMaterial;
  readonly #stripes: Stripes;
  #prev: Snapshot;
  #curr: Snapshot;

  private constructor(model: THREE.Object3D, state: CarState, paint: THREE.MeshStandardMaterial) {
    this.#paint = paint;
    this.#stripes = new Stripes(paint);
    this.root.add(model);
    for (const w of CAR.wheels) {
      const wheel = model.getObjectByName(`AstiStradale89_WheelStock_${w.name}`);
      const caliper = model.getObjectByName(`AstiStradale89_CaliperStock_${w.name}`);
      if (!wheel || !caliper || !wheel.parent) throw new Error(`Car model: wheel ${w.name} not found`);
      // Put each wheel in two pivots at its centre: the outer one steers, the inner one rolls.
      // The brake caliper steers with the wheel but doesn't roll.
      const steer = new THREE.Object3D();
      steer.position.copy(wheel.position);
      const spin = new THREE.Object3D();
      wheel.parent.add(steer);
      steer.add(spin, caliper);
      spin.add(wheel);
      wheel.position.set(0, 0, 0);
      caliper.position.set(0, 0, 0);
      this.#wheels.push({ steer, spin });
    }
    mergeFixedParts(model, new Set(this.#wheels.map((w) => w.steer)));
    // Dark in the shade of a rock (Arches), also where no real shadow is drawn.
    model.traverse((o) => {
      if (o instanceof THREE.Mesh) for (const m of [o.material as THREE.Material | THREE.Material[]].flat()) readSunMap(m);
    });
    this.#prev = snapshotOf(state);
    this.#curr = snapshotOf(state);
    this.update(1);
  }

  static async load(state: CarState): Promise<CarView> {
    const gltf = await new GLTFLoader().loadAsync(carUrl);
    // The model's own frame (node "RootNode") is the car's: +x forward, +y up. Its parents only
    // convert from the modelling tool's axes (and add a tiny tilt), so take RootNode on its own.
    const model = gltf.scene.getObjectByName('RootNode');
    if (!model) throw new Error('Car model: RootNode not found');
    model.removeFromParent();
    let paint: THREE.MeshStandardMaterial | null = null;
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = true;
      o.receiveShadow = true;
      const material = o.material as THREE.MeshStandardMaterial;
      if (material.name === PAINT_MATERIAL) paint = material;
      // Once a picture is on the graphics card, free the browser's decoded copy (memory: the Xbox).
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture && typeof ImageBitmap !== 'undefined' && value.image instanceof ImageBitmap) {
          const bitmap = value.image;
          value.onUpdate = () => bitmap.close();
        }
      }
    });
    if (!paint) throw new Error('Car model: paint not found');
    return new CarView(model, state, paint);
  }

  /** The body's colour, "#rrggbb": seen from the next frame on. */
  setPaint(colour: string): void {
    this.#paint.color.set(colour);
  }

  /** The racing stripes (paints.ts) and their colour, "#rrggbb": seen from the next frame on. */
  setStripes(id: StripesId, colour: string): void {
    this.#stripes.set(id, colour);
  }

  /**
   * The whole car as one shape, only points and which way they face (no colours or pictures), the
   * wheels straight and at rest: the ghost is drawn from it (ghostView.ts). Call before driving.
   */
  wholeShape(): THREE.BufferGeometry {
    this.root.updateMatrixWorld(true);
    const toCar = this.root.matrixWorld.clone().invert();
    const points: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    const v = new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Matrix3();
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const { position, normal } = (o.geometry as THREE.BufferGeometry).attributes;
      const index = (o.geometry as THREE.BufferGeometry).index;
      const first = points.length / 3;
      turn.getNormalMatrix(matrix.multiplyMatrices(toCar, o.matrixWorld));
      for (let i = 0; i < position.count; i++) {
        points.push(...v.fromBufferAttribute(position, i).applyMatrix4(matrix));
        normals.push(...v.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize());
      }
      for (let i = 0; i < (index?.count ?? position.count); i++) indices.push(first + (index ? index.getX(i) : i));
    });
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    shape.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    shape.setIndex(indices);
    return shape;
  }

  /** After each simulation tick. */
  push(state: CarState): void {
    const older = this.#prev;
    this.#prev = this.#curr;
    this.#curr = snapshotOf(state, older);
  }

  /** After a jump in position (restart, reset): no blending from the old place. */
  snap(state: CarState): void {
    snapshotOf(state, this.#prev);
    snapshotOf(state, this.#curr);
    this.update(1);
  }

  /**
   * Bumpy ground (the verge, the fields): 0..1, every frame. The car's body jiggles a little;
   * the cameras follow the drawn car, so the view shakes with it. Drawing only: the physics
   * stays smooth (and the same everywhere).
   */
  shake(amount: number, dt: number): void {
    this.#shake += (amount - this.#shake) * Math.min(1, dt * 10);
    this.#shakeTime += dt;
  }

  /** Draws the car `alpha` (0..1) of the way from the previous tick to the latest. */
  update(alpha: number): void {
    const a = this.#prev;
    const b = this.#curr;
    this.root.position.lerpVectors(a.position, b.position, alpha);
    this.root.quaternion.slerpQuaternions(a.rotation, b.rotation, alpha);
    if (this.#shake > 0.001) {
      // A few wobbles at unrelated rates: uneven, never a steady buzz.
      const t = this.#shakeTime;
      const k = this.#shake;
      this.root.position.y += k * SHAKE.lift * (0.6 * Math.sin(t * 53) + 0.4 * Math.sin(t * 31 + 1));
      this.#jiggle.set(k * SHAKE.roll * Math.sin(t * 41 + 2), 0, k * SHAKE.pitch * Math.sin(t * 37));
      this.root.quaternion.multiply(this.#jiggleQ.setFromEuler(this.#jiggle));
    }
    this.#wheels.forEach((rig, i) => {
      const wa = a.wheels[i];
      const wb = b.wheels[i];
      rig.steer.position.y = wa.centreY + (wb.centreY - wa.centreY) * alpha;
      rig.steer.rotation.y = wa.steering + (wb.steering - wa.steering) * alpha;
      // Rolling forwards (+x) turns the wheel backwards about its axle (+z).
      rig.spin.rotation.z = -(wa.spin + (wb.spin - wa.spin) * alpha);
    });
  }
}

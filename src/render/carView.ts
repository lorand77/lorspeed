import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import carUrl from '../../assets/cars/asti-stradale-89.glb?url';
import type { CarState } from '../sim/car.ts';
import { CAR } from '../sim/tuning.ts';

/** The car's paint until the colour picker exists (milestone 5). */
export const DEFAULT_PAINT = '#1e5bd8';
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

/**
 * The Asti on screen. The simulation runs at 60 ticks a second; the screen may draw more often
 * (or unevenly), so each frame the car is drawn part-way between the last two ticks
 * ("interpolation"): positions by straight-line blending, rotations with a quaternion blend
 * (slerp), which turns smoothly along the shortest way.
 */
export class CarView {
  readonly root = new THREE.Group();
  readonly #wheels: WheelRig[] = [];
  #prev: Snapshot;
  #curr: Snapshot;

  /** A soft dark patch under the car, for when real shadows are off (Low graphics). */
  readonly #blob: THREE.Mesh;

  private constructor(model: THREE.Object3D, state: CarState) {
    this.root.add(model);
    this.#blob = blobShadow();
    this.root.add(this.#blob);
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
    this.#prev = snapshotOf(state);
    this.#curr = snapshotOf(state);
    this.update(1);
  }

  static async load(state: CarState, paint = DEFAULT_PAINT): Promise<CarView> {
    const gltf = await new GLTFLoader().loadAsync(carUrl);
    // The model's own frame (node "RootNode") is the car's: +x forward, +y up. Its parents only
    // convert from the modelling tool's axes (and add a tiny tilt), so take RootNode on its own.
    const model = gltf.scene.getObjectByName('RootNode');
    if (!model) throw new Error('Car model: RootNode not found');
    model.removeFromParent();
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = true;
      o.receiveShadow = true;
      const material = o.material as THREE.MeshStandardMaterial;
      if (material.name === PAINT_MATERIAL) material.color.set(paint);
    });
    return new CarView(model, state);
  }

  /** Show the blob shadow (when the sun's shadows are off). */
  setBlobShadow(visible: boolean): void {
    this.#blob.visible = visible;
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

  /** Draws the car `alpha` (0..1) of the way from the previous tick to the latest. */
  update(alpha: number): void {
    const a = this.#prev;
    const b = this.#curr;
    this.root.position.lerpVectors(a.position, b.position, alpha);
    this.root.quaternion.slerpQuaternions(a.rotation, b.rotation, alpha);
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

/** A dark rounded patch the size of the car, fading at its edges, just above the ground. */
function blobShadow(): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d')!;
  const gradient = g.createRadialGradient(64, 32, 4, 64, 32, 64);
  gradient.addColorStop(0, 'rgba(0,0,0,0.6)');
  gradient.addColorStop(0.7, 'rgba(0,0,0,0.45)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  g.setTransform(1, 0, 0, 0.5, 0, 16); // squash the circle into an oval
  g.fillStyle = gradient;
  g.fillRect(0, -32, 128, 128);
  const material = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 2.9).rotateX(-Math.PI / 2), material);
  mesh.position.y = 0.04;
  mesh.visible = false;
  return mesh;
}

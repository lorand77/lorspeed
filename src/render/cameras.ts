import * as THREE from 'three';

export type CameraMode = 'chase' | 'bonnet';

/** Chase camera, from docs/look.md: behind, up, looking a little ahead of the car. */
const CHASE = { behind: 8.5, up: 3.6, lookAhead: 7, fov: 58 };
/** How quickly the chase camera swings round behind the car (higher = stiffer), per second. */
const CHASE_FOLLOW = 4;
/** Bonnet camera: on the bonnet, just in front of the windscreen (car frame). */
const BONNET = { at: new THREE.Vector3(0.95, 1.1, 0), backAt: new THREE.Vector3(-2.2, 1.05, 0), fov: 70 };

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

/**
 * The two cameras. The chase camera doesn't copy the car's rotation directly (that would shake
 * and roll with every bump); it eases towards the car's heading, so it trails a little in
 * corners and slides, which shows the car's angle.
 */
export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(CHASE.fov, 1, 0.1, 2000);
  mode: CameraMode = 'chase';
  /** Direction the chase camera looks along (flat, unit length). */
  readonly #heading = new THREE.Vector3(1, 0, 0);
  readonly #tmp = new THREE.Vector3();
  readonly #target = new THREE.Vector3();

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  toggle(): void {
    this.mode = this.mode === 'chase' ? 'bonnet' : 'chase';
  }

  /** Jump straight behind the car (after a restart or reset). */
  snap(rotation: THREE.Quaternion): void {
    const forward = this.#tmp.copy(X).applyQuaternion(rotation).setY(0);
    if (forward.lengthSq() > 1e-6) this.#heading.copy(forward.normalize());
  }

  update(position: THREE.Vector3, rotation: THREE.Quaternion, dt: number, lookBack: boolean): void {
    const cam = this.camera;
    if (this.mode === 'bonnet') {
      const fov = BONNET.fov;
      if (cam.fov !== fov) {
        cam.fov = fov;
        cam.updateProjectionMatrix();
      }
      cam.position.copy(lookBack ? BONNET.backAt : BONNET.at).applyQuaternion(rotation).add(position);
      cam.up.copy(Y).applyQuaternion(rotation);
      const forward = this.#tmp.copy(X).applyQuaternion(rotation).multiplyScalar(lookBack ? -10 : 10);
      cam.lookAt(this.#target.copy(cam.position).add(forward));
      // Keep the chase camera ready for when it's switched back.
      this.snap(rotation);
      return;
    }

    if (cam.fov !== CHASE.fov) {
      cam.fov = CHASE.fov;
      cam.updateProjectionMatrix();
    }
    // Ease the heading towards where the car points (exponential smoothing: frame-rate independent).
    const forward = this.#tmp.copy(X).applyQuaternion(rotation).setY(0);
    if (forward.lengthSq() > 1e-6) {
      forward.normalize();
      this.#heading.lerp(forward, 1 - Math.exp(-CHASE_FOLLOW * dt)).normalize();
    }
    const dir = lookBack ? this.#tmp.copy(this.#heading).negate() : this.#tmp.copy(this.#heading);
    cam.up.copy(Y);
    cam.position.copy(position).addScaledVector(dir, -CHASE.behind);
    cam.position.y += CHASE.up;
    cam.lookAt(this.#target.copy(position).addScaledVector(dir, CHASE.lookAhead));
  }
}

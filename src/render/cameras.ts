import * as THREE from 'three';

/** orbit: circles the car slowly (behind the menus). */
export type CameraMode = 'chase' | 'bonnet' | 'orbit';

/** Chase camera, from docs/look.md: behind, up, looking a little ahead of the car. */
const CHASE = { behind: 8.5, up: 3.6, lookAhead: 7, fov: 58 };
/** How quickly the chase camera swings round behind the car (higher = stiffer), per second. */
const CHASE_FOLLOW = 4;
/** Bonnet camera: on the bonnet, just in front of the windscreen (car frame). */
const ORBIT = { radius: 6.5, up: 1.6, lookUp: 0.7, fov: 45, speed: 0.08 };
const BONNET = { at: new THREE.Vector3(0.95, 1.1, 0), backAt: new THREE.Vector3(-2.2, 1.05, 0), fov: 70 };

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

/**
 * The two cameras. The chase camera doesn't copy the car's rotation directly (that would shake
 * and roll with every bump); it eases towards the car's heading, so it trails a little in
 * corners and slides, which shows the car's angle.
 */
export class CameraRig {
  // Near plane 0.3 m: keeps depth precise far away (the road lies 5 cm above the terrain).
  readonly camera = new THREE.PerspectiveCamera(CHASE.fov, 1, 0.3, 3000);
  mode: CameraMode = 'chase';
  /** Ground height under a point, if known: the chase camera stays above it. */
  ground: ((x: number, z: number) => number) | null = null;
  /** Direction the chase camera looks along (flat, unit length). */
  readonly #heading = new THREE.Vector3(1, 0, 0);
  readonly #tmp = new THREE.Vector3();
  readonly #target = new THREE.Vector3();

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Orbit camera angle, radians (0 = in front of the car). */
  orbitAngle = 0.7;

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
    if (this.mode === 'orbit') {
      if (cam.fov !== ORBIT.fov) {
        cam.fov = ORBIT.fov;
        cam.updateProjectionMatrix();
      }
      this.orbitAngle += ORBIT.speed * dt;
      // Around the car in its own frame (+x forward), so angle 0 looks at its nose.
      const offset = this.#tmp.set(Math.cos(this.orbitAngle) * ORBIT.radius, 0, Math.sin(this.orbitAngle) * ORBIT.radius);
      offset.applyQuaternion(rotation).setY(0).setLength(ORBIT.radius);
      cam.position.copy(position).add(offset);
      cam.position.y += ORBIT.up;
      if (this.ground) cam.position.y = Math.max(cam.position.y, this.ground(cam.position.x, cam.position.z) + 0.8);
      cam.up.copy(Y);
      cam.lookAt(this.#target.copy(position).setY(position.y + ORBIT.lookUp));
      return;
    }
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
    if (this.ground) cam.position.y = Math.max(cam.position.y, this.ground(cam.position.x, cam.position.z) + 1.5);
    cam.lookAt(this.#target.copy(position).addScaledVector(dir, CHASE.lookAhead));
  }
}

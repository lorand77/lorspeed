import type { Collider, DynamicRayCastVehicleController, RigidBody, World } from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { stepDrivetrain, type Drivetrain } from './drivetrain.ts';
import type { CarInput } from './input.ts';
import { SURFACES, type Surface } from './surfaces.ts';
import { GRAVITY, TICK_SECONDS, type Rapier } from './physics.ts';
import type { CarTuning } from './tuning.ts';

export type WheelState = {
  /** Steering angle, rad (positive = left). */
  steering: number;
  /** How far the wheel has rolled, rad. */
  spin: number;
  /** Height of the wheel centre in the chassis frame (moves with the suspension). */
  centreY: number;
  onGround: boolean;
  /** What the wheel stands on (surfaces.ts): asphalt, concrete, or off the road, verge or field. */
  surface: Surface;
  /** The tyre's grip now: the surface's, less while the tyre is dirty from the grass (1 = clean on asphalt). */
  grip: number;
  /** Dirt on the tyre from the grass, 0..1 (wears off on the road). */
  dirt: number;
  /**
   * How fast the tyre slides over the ground where it touches it, m/s: sideways (cornering hard,
   * drifting) and lengthways (wheelspin, locked brakes) together. For effects and sound only.
   */
  slip: number;
  /** Where the tyre touches the ground (world), when on the ground. */
  contact: Vector3;
};

/** Everything the renderer and the sound need about the car after a tick. */
export type CarState = {
  position: Vector3;
  rotation: Quaternion;
  wheels: WheelState[];
  /** Forward speed, m/s (negative when reversing). */
  speed: number;
  rpm: number;
  /** -1 reverse, 1… forward gears. */
  gear: number;
  /** How hard the engine works, 0..1: the pedal, 0 during a gear change (for the sound). */
  load: number;
};

const FORWARD = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);

/**
 * The car: a Rapier rigid body held up by four "raycast wheels".
 *
 * A raycast wheel isn't a real rolling object. Each tick, Rapier shoots a ray straight down from
 * where the wheel is mounted; where it hits the ground, a spring pushes the body up (the
 * suspension), and tyre friction pushes it forwards (engine), backwards (brakes) and sideways
 * (cornering). Cheap, stable, and easy to tune: the standard way to make driving games.
 */
export class Car {
  readonly body: RigidBody;
  /** Manual gearbox: only `input.shift` changes the forward gears. Set before a run starts. */
  manual = false;
  readonly #controller: DynamicRayCastVehicleController;
  readonly #tuning: CarTuning;
  readonly #mountY: number[] = [];
  readonly #drivetrain: Drivetrain;
  /** Smoothed steering, -1..1. */
  #steer = 0;
  #speed = 0;
  #load = 0;
  readonly state: CarState;

  // Scratch objects, reused every tick instead of allocating.
  readonly #q = new Quaternion();
  readonly #v = new Vector3();
  readonly #local = new Vector3();
  readonly #wheelDir = new Vector3();
  readonly #up = new Vector3();
  readonly #point = { x: 0, y: 0, z: 0 };
  readonly #push = { x: 0, y: 0, z: 0 };
  /** Wheel turn at the previous tick, to tell its rolling speed. */
  readonly #lastSpin: number[] = [];

  constructor(rapier: Rapier, world: World, tuning: CarTuning, position: Vector3, rotation: Quaternion) {
    this.#tuning = tuning;
    this.#drivetrain = { gear: 1, rpm: tuning.engine.idleRpm, shifting: 0 };

    this.body = world.createRigidBody(
      rapier.RigidBodyDesc.dynamic()
        .setTranslation(position.x, position.y, position.z)
        .setRotation(rotation)
        .setAngularDamping(tuning.angularDamping)
        .setCcdEnabled(true)
        .setCanSleep(false),
    );
    tuning.colliders.forEach((c, i) => {
      const desc = rapier.ColliderDesc.roundCuboid(
        c.half.x - c.rounding,
        c.half.y - c.rounding,
        c.half.z - c.rounding,
        c.rounding,
      )
        .setTranslation(c.centre.x, c.centre.y, c.centre.z)
        .setFriction(0.3)
        .setRestitution(0.1);
      // The first collider carries all the mass, with the tuned centre of mass and inertia.
      if (i === 0) desc.setMassProperties(tuning.mass, tuning.centreOfMass, tuning.inertia, { x: 0, y: 0, z: 0, w: 1 });
      else desc.setDensity(0);
      world.createCollider(desc, this.body);
    });

    const s = tuning.suspension;
    // Mount each spring so that, once the car has settled, the wheel sits where the model has it.
    const sag = GRAVITY / (4 * s.stiffness);
    this.#controller = world.createVehicleController(this.body);
    for (const w of tuning.wheels) {
      const mountY = w.y + s.restLength - sag;
      this.#mountY.push(mountY);
      this.#controller.addWheel({ x: w.x, y: mountY, z: w.z }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, s.restLength, tuning.wheelRadius);
      const i = this.#controller.numWheels() - 1;
      this.#controller.setWheelSuspensionStiffness(i, s.stiffness);
      this.#controller.setWheelSuspensionCompression(i, s.compression);
      this.#controller.setWheelSuspensionRelaxation(i, s.relaxation);
      this.#controller.setWheelMaxSuspensionTravel(i, s.travel);
      this.#controller.setWheelMaxSuspensionForce(i, s.maxForce);
      this.#controller.setWheelSideFrictionStiffness(i, tuning.sideStiffness);
    }

    this.state = {
      position: position.clone(),
      rotation: rotation.clone(),
      wheels: tuning.wheels.map((w) => ({ steering: 0, spin: 0, centreY: w.y, onGround: false, surface: 'asphalt' as Surface, grip: 1, dirt: 0, slip: 0, contact: new Vector3() })),
      speed: 0,
      rpm: this.#drivetrain.rpm,
      gear: 1,
      load: 0,
    };
  }

  /**
   * Before the physics step: turn the input into wheel forces, steering and arcade helpers.
   * `surfaceOf` tells what a wheel stands on from the collider it touches and where.
   */
  update(input: CarInput, dt: number, surfaceOf: (collider: Collider | null, x: number, z: number) => Surface): void {
    const t = this.#tuning;
    const body = this.body;
    const vc = this.#controller;

    // Velocity in the car's own frame: x = forwards, z = sideways (right).
    const rot = body.rotation();
    this.#q.set(rot.x, rot.y, rot.z, rot.w);
    const lv = body.linvel();
    this.#v.set(lv.x, lv.y, lv.z);
    this.#local.copy(this.#v).applyQuaternion(this.#q.clone().invert());
    const forwardSpeed = this.#local.x;
    const sideSpeed = this.#local.z;
    this.#speed = forwardSpeed;

    // Reverse: holding the brake at a standstill engages it; the throttle takes it out again.
    const dtr = this.#drivetrain;
    if (dtr.gear > 0 && input.brake > 0.1 && input.throttle < 0.1 && forwardSpeed < 0.5) {
      dtr.gear = -1;
      dtr.shifting = 0;
    } else if (dtr.gear < 0 && input.throttle > 0.1 && forwardSpeed > -0.5) {
      dtr.gear = 1;
      dtr.shifting = 0;
    }
    const drive = dtr.gear > 0 ? input.throttle : input.brake;
    const brake = dtr.gear > 0 ? input.brake : input.throttle;

    const driveForce = stepDrivetrain(t, dtr, forwardSpeed, drive, dt, this.manual ? input.shift : null);
    this.#load = dtr.shifting > 0 ? 0 : drive;

    // Steering: limited speed of movement, less lock at speed, help in slides.
    const maxStep = t.steering.rate * dt;
    this.#steer += Math.min(maxStep, Math.max(-maxStep, input.steer - this.#steer));
    const speedAbs = forwardSpeed < 0 ? -forwardSpeed : forwardSpeed;
    let angle = (-this.#steer * t.steering.maxAngle) / (1 + speedAbs / t.steering.falloffSpeed);
    if (forwardSpeed > 2) {
      // Slip angle (approx.): how much the car's travel points away from where it faces.
      const slip = Math.max(-0.7, Math.min(0.7, sideSpeed / forwardSpeed));
      angle -= t.steering.countersteer * slip;
    }
    angle = Math.max(-t.steering.maxAngle, Math.min(t.steering.maxAngle, angle));

    // Rolling resistance and engine braking hold the car back when nothing else acts.
    const weight = t.mass * GRAVITY;
    const resist = t.rollingResistance * weight + (drive < 0.05 ? (t.engine.engineBraking * dtr.rpm) / 1000 : 0);

    t.wheels.forEach((w, i) => {
      const wheel = this.state.wheels[i];
      const surface = (wheel.surface = surfaceOf(vc.wheelGroundObject(i), wheel.contact.x, wheel.contact.z));
      const ground = SURFACES[surface];
      if (w.front) vc.setWheelSteering(i, angle);
      const brakeForce =
        brake * t.brakeForce * (w.front ? t.brakeFront : 1 - t.brakeFront) * 0.5 +
        (!w.front && input.handbrake ? t.handbrakeForce * 0.5 : 0);
      const traction = ground.traction * Math.min(1, ground.spinFrom / Math.max(1, speedAbs));
      const engineForce = driveForce * (w.front ? t.frontDrive : 1 - t.frontDrive) * 0.5 * traction;
      // Rapier ignores a wheel's brake while it has engine force, so a braking wheel gets none.
      if (brakeForce > 0) {
        vc.setWheelEngineForce(i, 0);
        vc.setWheelBrake(i, (brakeForce + resist * 0.25) * dt);
      } else {
        vc.setWheelEngineForce(i, engineForce);
        vc.setWheelBrake(i, engineForce === 0 ? resist * 0.25 * dt : 0);
      }
      // Dirty tyres: the grass's dirt sticks on (the verge's less), and wears off on the road.
      const down = vc.wheelIsInContact(i);
      if (down && !ground.road) wheel.dirt = Math.max(wheel.dirt, surface === 'field' ? 1 : 0.5);
      else if (down) wheel.dirt = Math.max(0, wheel.dirt - t.dirtWearsOff * Math.min(1, speedAbs / 10) * dt);
      const grip = ground.grip * (ground.road ? 1 - t.dirtyGrip * wheel.dirt : 1);
      wheel.grip = grip;
      const friction = w.front ? t.frictionFront : t.frictionRear * (input.handbrake ? t.handbrakeRearFriction : 1);
      vc.setWheelFrictionSlip(i, friction * grip);

      // Soft ground holds the wheel back where it touches it (surfaces.ts).
      if (down && ground.resist > 0) {
        const c = wheel.contact;
        const v = body.velocityAtPoint(c);
        const across = Math.sqrt(v.x * v.x + v.z * v.z);
        if (across > 0.01) {
          // The steady part fades in from standstill, so a car standing in the grass doesn't jiggle.
          const g = ground.resist * Math.min(1, across / 2) + ground.resistPerSpeed * across;
          // Never more than a fraction of the wheel's share of the motion: it slows, it doesn't push back.
          const impulse = Math.min((t.mass / 4) * g * GRAVITY * dt, (t.mass / 4) * across * 0.5);
          this.#push.x = (-v.x / across) * impulse;
          this.#push.z = (-v.z / across) * impulse;
          body.applyImpulseAtPoint(this.#push, c, true);
        }
      }
    });

    // Air: drag slows the car, downforce presses it onto the road (only with wheels down).
    const speed2 = this.#v.lengthSq();
    const dragImpulse = this.#v.clone().multiplyScalar(-t.drag * Math.sqrt(speed2) * dt);
    body.applyImpulse(dragImpulse, true);
    let wheelsDown = 0;
    for (let i = 0; i < t.wheels.length; i++) if (vc.wheelIsInContact(i)) wheelsDown++;
    if (wheelsDown > 0) {
      const down = UP.clone().applyQuaternion(this.#q).multiplyScalar(-t.downforce * forwardSpeed * forwardSpeed * dt);
      body.applyImpulse(down, true);
      // Not with the handbrake: that slide is on purpose.
      if (brake > 0 && !input.handbrake && forwardSpeed > 3) this.#steady(angle, forwardSpeed, brake, dt);
    }

    vc.updateVehicle(dt);
  }

  /**
   * Stability control (tuning.ts): when the car turns faster than the front wheels ask for, a
   * twist the other way holds it back. It never adds turning.
   */
  #steady(angle: number, forwardSpeed: number, brake: number, dt: number): void {
    const t = this.#tuning;
    const up = this.#up.copy(UP).applyQuaternion(this.#q);
    const spin = this.body.angvel();
    // How fast the car turns around its own upright axis, rad/s (positive = left).
    const yaw = spin.x * up.x + spin.y * up.y + spin.z * up.z;
    // What the steering asks for: speed × angle ÷ wheelbase, within what the tyres can hold.
    const wheelbase = t.wheels[0].x - t.wheels[2].x;
    const most = (t.stability.maxG * GRAVITY) / forwardSpeed;
    const asked = Math.max(-most, Math.min(most, (forwardSpeed * angle) / wheelbase));
    const excess = yaw - asked;
    if (excess * yaw <= 0) return;
    const twist = -Math.min(1, t.stability.strength * brake * dt) * excess * t.inertia.y;
    this.body.applyTorqueImpulse(up.multiplyScalar(twist), true);
  }

  /** After the physics step: copy the results into `state`. */
  readState(): void {
    const vc = this.#controller;
    const p = this.body.translation();
    const r = this.body.rotation();
    this.state.position.set(p.x, p.y, p.z);
    this.state.rotation.set(r.x, r.y, r.z, r.w);
    const radius = this.#tuning.wheelRadius;
    this.state.wheels.forEach((w, i) => {
      w.steering = vc.wheelSteering(i) ?? 0;
      w.spin = vc.wheelRotation(i) ?? 0;
      w.centreY = this.#mountY[i] - (vc.wheelSuspensionLength(i) ?? this.#tuning.suspension.restLength);
      w.onGround = vc.wheelIsInContact(i);
      const rolled = (w.spin - (this.#lastSpin[i] ?? w.spin)) * radius; // m this tick
      this.#lastSpin[i] = w.spin;
      w.slip = 0;
      const contact = w.onGround ? vc.wheelContactPoint(i, this.#point) : null;
      if (!contact) return;
      w.contact.set(contact.x, contact.y, contact.z);
      // The ground's speed under the tyre, split along the wheel and across it. The wheel's
      // direction: the car's forward turned by the steering (small angles: (1, 0, −angle)).
      const v = this.body.velocityAtPoint(contact);
      const d = this.#wheelDir.set(1, 0, -w.steering).normalize().applyQuaternion(this.#q.set(r.x, r.y, r.z, r.w));
      const along = v.x * d.x + v.y * d.y + v.z * d.z;
      const across2 = Math.max(0, v.x * v.x + v.y * v.y + v.z * v.z - along * along);
      const lengthways = Math.abs(rolled / TICK_SECONDS) - Math.abs(along);
      w.slip = Math.sqrt(across2 + lengthways * lengthways);
    });
    this.state.speed = this.#speed;
    this.state.rpm = this.#drivetrain.rpm;
    this.state.gear = this.#drivetrain.gear;
    this.state.load = this.#load;
  }

  /** Puts the car at a place, standing still, in first gear. */
  place(position: Vector3, rotation: Quaternion): void {
    this.body.setTranslation(position, true);
    this.body.setRotation(rotation, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.#drivetrain.gear = 1;
    this.#drivetrain.shifting = 0;
    this.#steer = 0;
    this.#lastSpin.length = 0;
    for (const w of this.state.wheels) w.dirt = 0;
    this.readState();
  }

  /** Puts the car back on its wheels where it is, facing the way it was heading. */
  resetUpright(groundHeight: number): void {
    const forward = FORWARD.clone().applyQuaternion(this.state.rotation).setY(0);
    if (forward.lengthSq() < 1e-6) forward.copy(FORWARD);
    forward.normalize();
    const rotation = new Quaternion().setFromUnitVectors(FORWARD, forward);
    const at = this.state.position.clone();
    at.y = groundHeight + this.#tuning.resetHeight;
    this.place(at, rotation);
  }
}

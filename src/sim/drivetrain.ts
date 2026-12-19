import type { CarTuning } from './tuning.ts';

const RPM_PER_RAD_S = 60 / (2 * 3.141592653589793);

/** Engine torque at an rpm, in N·m: straight lines between the points of the torque curve. */
export function engineTorque(tuning: CarTuning, rpm: number): number {
  const curve = tuning.engine.torque;
  if (rpm <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [r1, t1] = curve[i];
    if (rpm <= r1) {
      const [r0, t0] = curve[i - 1];
      return t0 + ((t1 - t0) * (rpm - r0)) / (r1 - r0);
    }
  }
  return curve[curve.length - 1][1];
}

/** Gear -1 is reverse, 1… the forward gears. */
export function gearRatio(tuning: CarTuning, gear: number): number {
  return gear < 0 ? tuning.gearbox.reverse : tuning.gearbox.ratios[gear - 1];
}

/** The rpm the wheels would turn the engine at, in a gear, at a road speed (m/s). */
export function wheelRpm(tuning: CarTuning, gear: number, speed: number): number {
  const wheelRadPerS = Math.abs(speed) / tuning.wheelRadius;
  return wheelRadPerS * gearRatio(tuning, gear) * tuning.gearbox.final * RPM_PER_RAD_S;
}

/** Force at the road from the engine, N, for an engine torque in a gear. */
export function driveForce(tuning: CarTuning, gear: number, torque: number): number {
  return (torque * gearRatio(tuning, gear) * tuning.gearbox.final * tuning.gearbox.efficiency) / tuning.wheelRadius;
}

export type Drivetrain = {
  gear: number;
  rpm: number;
  /** Seconds left of a gear change in progress (no drive while > 0). */
  shifting: number;
};

/**
 * One tick of the engine and automatic gearbox. Returns the total drive force at the road (N,
 * positive = forwards) and updates gear, rpm and shift timer.
 *
 * `drive` is the pedal that drives the car in its current direction: the throttle in a forward
 * gear, the brake pedal in reverse.
 */
export function stepDrivetrain(tuning: CarTuning, state: Drivetrain, speed: number, drive: number, dt: number): number {
  const { engine, gearbox } = tuning;

  // Automatic gearbox: shift on rpm, forward gears only.
  if (state.shifting > 0) state.shifting = Math.max(0, state.shifting - dt);
  if (state.gear > 0 && state.shifting === 0) {
    const rpmNow = wheelRpm(tuning, state.gear, speed);
    if (rpmNow > gearbox.upshiftRpm && state.gear < gearbox.ratios.length && drive > 0.05) {
      state.gear++;
      state.shifting = gearbox.shiftTime;
    } else if (rpmNow < gearbox.downshiftRpm && state.gear > 1) {
      state.gear--;
      state.shifting = gearbox.shiftTime;
    }
  }

  // Engine speed: from the wheels, but never below idle, and the clutch slips when pulling away.
  const fromWheels = wheelRpm(tuning, state.gear, speed);
  const clutchSlip = engine.idleRpm + (engine.launchRpm - engine.idleRpm) * drive;
  const target = Math.min(Math.max(fromWheels, clutchSlip, engine.idleRpm), engine.redlineRpm + 200);
  // The needle moves quickly but not instantly (matters for the sound).
  state.rpm += (target - state.rpm) * Math.min(1, 18 * dt);

  if (state.shifting > 0) return 0;
  if (state.gear < 0 && -speed > gearbox.maxReverseSpeed) return 0;
  // Rev limiter.
  if (fromWheels >= engine.redlineRpm) return 0;

  const force = driveForce(tuning, state.gear, engineTorque(tuning, state.rpm) * drive);
  return state.gear < 0 ? -force : force;
}

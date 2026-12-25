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

/** From this rpm it's time to shift up (the limiter is at 7000). */
const SHIFT_UP_RPM = 6200;
/** Shifting down pays when the lower gear would turn the engine slower than this. */
const SHIFT_DOWN_RPM = 5500;

/**
 * The hint for a driver with the manual gearbox: 1 = time to shift up, −1 = shifting down would
 * pull harder, 0 = the gear is fine. Down goes by the road speed, not the rpm: at full throttle in
 * too high a gear the slipping clutch keeps the engine at launchRpm, which looks healthy.
 */
export function shiftHint(tuning: CarTuning, gear: number, rpm: number, speed: number): -1 | 0 | 1 {
  if (gear > 1 && wheelRpm(tuning, gear - 1, speed) < SHIFT_DOWN_RPM) return -1;
  if (gear > 0 && gear < tuning.gearbox.ratios.length && rpm > SHIFT_UP_RPM) return 1;
  return 0;
}

export type Drivetrain = {
  gear: number;
  rpm: number;
  /** Seconds left of a gear change in progress (no drive while > 0). */
  shifting: number;
};

/**
 * One tick of the engine and the gearbox. Returns the total drive force at the road (N,
 * positive = forwards) and updates gear, rpm and shift timer.
 *
 * `drive` is the pedal that drives the car in its current direction: the throttle in a forward
 * gear, the brake pedal in reverse. `shift`: the driver's gear change in this tick, null = the
 * automatic gearbox. Manual is purely manual: too high a gear bogs, too low a gear holds the engine
 * at its limit; nothing is corrected.
 */
export function stepDrivetrain(tuning: CarTuning, state: Drivetrain, speed: number, drive: number, dt: number, shift: -1 | 0 | 1 | null): number {
  const { engine, gearbox } = tuning;

  if (state.shifting > 0) state.shifting = Math.max(0, state.shifting - dt);
  if (shift !== null) {
    // Manual, forward gears only; two quick presses are two gears.
    const gear = Math.min(gearbox.ratios.length, Math.max(1, state.gear + shift));
    if (state.gear > 0 && gear !== state.gear) {
      state.gear = gear;
      state.shifting = gearbox.shiftTime;
    }
  } else if (state.gear > 0 && state.shifting === 0) {
    // Automatic: shift on rpm, forward gears only.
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

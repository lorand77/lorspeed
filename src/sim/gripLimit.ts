import { GRAVITY } from './physics.ts';
import { CAR } from './tuning.ts';

/** What the car holds in a bend, g, before downforce (test/gripLimit.test.ts measures it). */
const HOLDS = 1.2;
const WHEELBASE = CAR.wheels[0].x - CAR.wheels[2].x;

/**
 * How much steering (0..1, as in the input format) the front tyres can use at this speed: with more,
 * they slide and the car runs wide instead of turning tighter. 1 = all of it (slow driving).
 * The sideways pull of a turn is speed² × steering angle ÷ wheelbase; it can't be more than the grip,
 * which downforce raises a little at speed. `grip`: the ground's under the tyres (1 = clean asphalt).
 */
export function gripLimit(speed: number, grip = 1): number {
  const v2 = Math.max(1, speed * speed);
  const holds = HOLDS * grip * (GRAVITY + (CAR.downforce * v2) / CAR.mass);
  const angle = (holds * WHEELBASE) / v2;
  // The steering lock is smaller at speed (tuning.ts, steering).
  return Math.min(1, (angle * (1 + Math.abs(speed) / CAR.steering.falloffSpeed)) / CAR.steering.maxAngle);
}

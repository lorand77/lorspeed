/** Steering from a phone: the sums only, no browser code (tested in test/touch.test.ts). */

const RAD = Math.PI / 180;

/** Tilt below this many degrees counts as straight: hands are never quite still. */
const TILT_DEAD_ZONE = 1.5;

/**
 * How far the screen is turned like a steering wheel, in degrees: 0 = level, + = to the right.
 * It is the angle between the screen's left-right line and the horizon, so it doesn't matter
 * whether the phone is held upright, leaning back or almost flat.
 *
 * `beta` and `gamma` are the browser's deviceorientation angles: how far the phone leans forward
 * and sideways, measured for a phone held upright (portrait). `screenAngle`: how far the picture
 * is turned from that, 90 when the phone lies on its left side, 270 (or −90) on its right.
 */
export function tiltAngle(beta: number, gamma: number, screenAngle: number): number {
  // Which way is up, seen from the phone (x to its right edge, y to its top edge).
  const upX = -Math.cos(beta * RAD) * Math.sin(gamma * RAD);
  const upY = Math.sin(beta * RAD);
  // How much of that points to the picture's right: its right edge goes down in a right turn.
  const right = upX * Math.cos(screenAngle * RAD) - upY * Math.sin(screenAngle * RAD);
  return Math.asin(Math.max(-1, Math.min(1, -right))) / RAD;
}

/** Degrees of tilt for full lock, by the steering sensitivity (1–10): 25° at 5. */
export const tiltForFullLock = (sensitivity: number) => 40 - 3 * sensitivity;

/** Tilt in degrees → steering, −1..1. */
export function tiltSteer(degrees: number, sensitivity: number): number {
  const beyond = Math.max(0, Math.abs(degrees) - TILT_DEAD_ZONE);
  return Math.sign(degrees) * Math.min(1, beyond / (tiltForFullLock(sensitivity) - TILT_DEAD_ZONE));
}

/**
 * The response curve of sticks and the touch slider: small movements give finer steering, full
 * movement still gives full lock. Sensitivity 5 is out = t × (0.45 + 0.55 t); higher is closer to
 * straight (more response near the centre), lower more curved.
 */
export function shapeSteering(x: number, sensitivity: number): number {
  const t = Math.min(1, Math.abs(x));
  const a = Math.min(1, 0.09 * sensitivity);
  return Math.sign(x) * t * (a + (1 - a) * t);
}

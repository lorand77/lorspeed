/**
 * What the wheels can stand on, and how each surface treats the car.
 *
 * - grip: multiplies the tyres' friction (asphalt is 1): less grip, earlier slides.
 * - traction: share of the engine's push the wheel gets onto the ground (soft ground: the
 *   wheels dig in and spin); above spinFrom (m/s) it fades further, as spinFrom ÷ speed: at speed
 *   on soft ground the wheels just spin, so holding the throttle doesn't keep the speed up.
 * - resist, resistPerSpeed: soft ground holding the car back, in g per wheel:
 *   resist + resistPerSpeed × speed (m/s). Each wheel is held back where it touches the ground,
 *   so with two wheels in the grass, that side drags and turns the car towards it.
 *
 * Off the road there are two zones (design.md §1): the verge, a strip of dry grass beside the
 * asphalt that costs a little speed when you run wide, and the fields beyond it, where the car
 * can't go faster than about 22 km/h, so cutting across them never pays (test/cuts.test.ts).
 * Gravel and snow (TODO.md #1) are added here, with their own numbers.
 */
export const SURFACES = {
  asphalt: { grip: 1.0, traction: 1, spinFrom: Infinity, resist: 0, resistPerSpeed: 0, road: true },
  concrete: { grip: 0.95, traction: 1, spinFrom: Infinity, resist: 0, resistPerSpeed: 0, road: true },
  /** Beside the road: two wheels on it for two seconds at 100 km/h cost about 20 km/h. */
  verge: { grip: 0.8, traction: 0.85, spinFrom: Infinity, resist: 0.05, resistPerSpeed: 0.02, road: false },
  /** The fields: top speed about 22 km/h; from 100 km/h below 30 in 2.5 s off the gas, 4.5 s on it. */
  field: { grip: 0.6, traction: 0.33, spinFrom: 8, resist: 0.15, resistPerSpeed: 0.03, road: false },
} as const;

export type Surface = keyof typeof SURFACES;

/** Width of the verge beyond the asphalt's edge, m; further out are the fields. */
export const VERGE_WIDTH = 3;

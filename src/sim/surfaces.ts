/**
 * Road surfaces and their grip. The grip multiplies the tyres' friction; asphalt is 1.
 * Gravel and snow (TODO.md #1) are added here, with their own handling numbers.
 */
export const SURFACES = {
  asphalt: { grip: 1.0 },
  concrete: { grip: 0.95 },
  /** Off the road: the car still steers, but slides much earlier. */
  grass: { grip: 0.6 },
} as const;

export type Surface = keyof typeof SURFACES;

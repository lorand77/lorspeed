/**
 * The spires of Bryce Canyon ("hoodoos"): columns of soft rock, standing in rows on the crests of the
 * ribs. The generator places them (tools/stage/bryce.ts); drawn by src/render/spires.ts as copies of a
 * few shapes; the physics has a standing cylinder for each.
 */

/** Per spire: [x, z, height above the ground, radius], m. */
export const SPIRE_STRIDE = 4;
export type Spire = { x: number; z: number; height: number; radius: number };

export function spiresOf(list: readonly number[] | undefined): Spire[] {
  const out: Spire[] = [];
  for (let i = 0; i < (list?.length ?? 0); i += SPIRE_STRIDE) out.push({ x: list![i], z: list![i + 1], height: list![i + 2], radius: list![i + 3] });
  return out;
}

/** This share of a spire's height is under the ground, so its foot shows no gap on a slope. */
export const SPIRE_FOOTING = 0.28;
/** How thick a spire is where a car would hit it, against its radius (it is wider at the foot). */
export const SPIRE_FOOT = 1.15;

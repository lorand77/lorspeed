/**
 * The lands a stage can lie in: what the generator (tools/stage/), the physics and the drawing
 * (src/render/looks.ts) all have to agree on. A region (what the menus show) can have several.
 */
export type LandId = 'tuscany' | 'monument-valley' | 'arches' | 'bryce';

/** Where the sun sits, as an offset from what it lights (+x east, +y up, +z south), m. It never moves. */
export const SUNS: Record<LandId, { x: number; y: number; z: number }> = {
  /** Midday: high, a little behind and to the left. */
  tuscany: { x: -60, y: 160, z: 90 },
  /** Golden: 20° up, behind the driver and to the left (Utah's roads run towards +x). */
  'monument-valley': { x: -166, y: 66, z: -72 },
  /** The same height, but from behind on the right. */
  arches: { x: -154, y: 66, z: 94 },
  /** The same height, almost straight behind: the walls on both sides leave most of the road in the sun. */
  bryce: { x: -176, y: 66, z: 39 },
};

/** The land of a stage file (Tuscany's were made before there were others, and don't say). */
export const landOf = (data: { land?: LandId }): LandId => data.land ?? 'tuscany';

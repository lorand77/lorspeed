import type { Surface } from './surfaces.ts';

export type Vec = { x: number; y: number; z: number };

/** What a shape looks like; the renderer picks a material for each. */
export type Look = 'ground' | 'wall' | 'ramp' | 'bump' | 'road';

/** The test ground is made of these. The physics and the renderer build from the same list. */
export type GroundShape =
  | { kind: 'box'; centre: Vec; half: Vec; surface: Surface; look: Look }
  /** A convex shape through these corner points (ramps). */
  | { kind: 'hull'; points: Vec[]; surface: Surface; look: Look }
  /** A rounded bar lying across the x direction, half sunk into the ground (speed bumps). */
  | { kind: 'bump'; centre: Vec; radius: number; halfLength: number; surface: Surface; look: Look }
  /** A grid of heights, nx along x by nz along z, `cell` m apart, row by row along x. */
  | { kind: 'heightfield'; x0: number; z0: number; cell: number; nx: number; nz: number; heights: Float32Array; surface: Surface; look: Look }
  /** Triangles (x, y, z per vertex; three vertex indices per triangle). */
  | { kind: 'mesh'; vertices: Float32Array; indices: Uint32Array; surface: Surface; look: Look };

export type Ground = {
  shapes: GroundShape[];
  /** Where the car starts, and which way it faces (default: +x). */
  start: Vec;
  startRotation?: { x: number; y: number; z: number; w: number };
  /** Half the width of the square test ground, m (0 for stages). */
  halfSize: number;
};

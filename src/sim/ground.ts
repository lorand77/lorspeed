import type { Pole } from './roadside.ts';
import type { Surface } from './surfaces.ts';

export type Vec = { x: number; y: number; z: number };

/** What a shape looks like; the renderer picks a material for each. */
export type Look = 'ground' | 'wall' | 'ramp' | 'bump' | 'road' | 'scenery';

export type Rotation = { x: number; y: number; z: number; w: number };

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
  | { kind: 'mesh'; vertices: Float32Array; indices: Uint32Array; surface: Surface; look: Look }
  /** A standing cylinder (tree trunks). */
  | { kind: 'post'; centre: Vec; radius: number; halfHeight: number; surface: Surface; look: Look }
  /** A turned box (buildings, walls, guard rails, vine rows). */
  | { kind: 'block'; centre: Vec; half: Vec; rotation: Rotation; surface: Surface; look: Look };

export type Ground = {
  shapes: GroundShape[];
  /** Stages: the posts and flags the car knocks over (roadside.ts). */
  poles?: Pole[];
  /** Where the car starts, and which way it faces (default: +x). */
  start: Vec;
  startRotation?: Rotation;
  /** Half the width of the square test ground, m (0 for stages). */
  halfSize: number;
  /**
   * Stages: how far a point is from the asphalt's edge, m. Field ground this close to the road is
   * the verge (surfaces.ts).
   */
  roadEdgeDistance?: (x: number, z: number) => number;
};

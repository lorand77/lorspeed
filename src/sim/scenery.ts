/**
 * The scenery of a stage: what the generator placed (tools/stage/scenery.ts), as stored in the
 * stage file. The physics builds simple colliders from it (here), the renderer draws it
 * (src/render/sceneryView.ts). Heights are not stored: everything stands on the terrain.
 *
 * Lists are flat arrays of numbers, a fixed count per item, to keep the files small.
 */

import { Matrix4, Quaternion, Vector3 } from 'three';
import { butteBase, butteMesh, buttesOf, footOf } from './buttes.ts';
import { balancedOf, balancedRock, finRock, finsOf, rockMesh, type Rock } from './fins.ts';
import type { GroundShape } from './ground.ts';
import { SPIRE_FOOT, spiresOf } from './spires.ts';

/** Field kinds: 0–6 crop colours (the region's palette), then these. */
export const FIELD = { crops: 7, vineyard: 7, olives: 8, meadow: 9 } as const;

export type SceneryData = {
  /**
   * The field patchwork: a grid of `size` m cells starting at (x0, z0), nx by nz, each with one
   * field whose centre is moved off the cell's centre: [dx, dz, kind] per cell, row by row along x.
   * Every point of the land belongs to the field with the nearest centre.
   */
  fields: { x0: number; z0: number; size: number; nx: number; nz: number; cells: number[] };
  /** [x, z, height] per cypress. */
  cypresses: number[];
  /** [x, z, angle, scale] per olive tree. */
  olives: number[];
  /** Vine rows: [x1, z1, x2, z2] per straight run. */
  vines: number[];
  /**
   * [x, z, dx, dz, width, depth, height, colour] per building: (dx, dz) is the unit direction of
   * its width (its local x axis); colour indexes the region's wall colours.
   */
  buildings: number[];
  /** Low stone walls: [x1, z1, x2, z2] per straight piece. */
  walls: number[];
  /** Guard rails: [x1, z1, x2, z2] per straight piece. */
  rails: number[];
  /** Monument Valley's buttes (buttes.ts). */
  buttes?: number[];
  /** Arches' rock walls, some with an opening, and its balanced rocks (fins.ts). */
  fins?: number[];
  balanced?: number[];
  /** [x, z, angle, height] per juniper. */
  junipers?: number[];
  /** Bryce Canyon's spires (spires.ts). */
  spires?: number[];
  /** [x, z, angle, height] per pine. */
  pines?: number[];
};

export const STRIDE = { cypresses: 3, olives: 4, vines: 4, buildings: 8, walls: 4, rails: 4, junipers: 4, pines: 4 } as const;

/** Sizes shared by the colliders and the renderer, m. */
export const SIZES = {
  cypressTrunk: 0.45,
  oliveTrunk: 0.3,
  oliveHeight: 5,
  juniperTrunk: 0.22,
  pineTrunk: 0.35,
  vine: { height: 1.2, width: 0.6 },
  wall: { height: 0.9, width: 0.55 },
  rail: { height: 0.75, width: 0.25 },
  /** Buildings reach this far below the lowest corner, so slopes don't show a gap. */
  buildingFooting: 3,
};

/** A piece list as {a, b} pairs. */
export function pieces(list: number[]): { x1: number; z1: number; x2: number; z2: number }[] {
  const out = [];
  for (let i = 0; i < list.length; i += 4) out.push({ x1: list[i], z1: list[i + 1], x2: list[i + 2], z2: list[i + 3] });
  return out;
}

/** The ground height under a point. */
export type HeightAt = (x: number, z: number) => number;

/** A box along a straight piece from (x1, z1) to (x2, z2), standing on the ground, following its slope. */
export function pieceBlock(heightAt: HeightAt, p: { x1: number; z1: number; x2: number; z2: number }, height: number, width: number) {
  const y1 = heightAt(p.x1, p.z1);
  const y2 = heightAt(p.x2, p.z2);
  const along = new Vector3(p.x2 - p.x1, y2 - y1, p.z2 - p.z1);
  const length = along.length();
  along.normalize();
  // The box's x axis runs along the piece, its y axis stays upright-ish.
  const side = new Vector3(-along.z, 0, along.x).normalize();
  const up = new Vector3().crossVectors(side, along).normalize();
  const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(along, up, new Vector3().crossVectors(along, up)));
  const centre = new Vector3((p.x1 + p.x2) / 2, (y1 + y2) / 2, (p.z1 + p.z2) / 2).addScaledVector(up, height / 2);
  return { centre, half: new Vector3(length / 2, height / 2, width / 2), rotation };
}

/**
 * Colliders for everything solid: trunks, buildings, walls, rails, vine rows, rocks. `outside`:
 * how far a point lies beyond the terrain, m.
 */
export function sceneryShapes(s: SceneryData, heightAt: HeightAt, outside: HeightAt): GroundShape[] {
  const shapes: GroundShape[] = [];
  const post = (x: number, z: number, radius: number, height: number) =>
    shapes.push({ kind: 'post', centre: { x, y: heightAt(x, z) + height / 2 - 0.5, z }, radius, halfHeight: height / 2, surface: 'concrete', look: 'scenery' });
  for (let i = 0; i < s.cypresses.length; i += STRIDE.cypresses) post(s.cypresses[i], s.cypresses[i + 1], SIZES.cypressTrunk, 4);
  for (let i = 0; i < s.olives.length; i += STRIDE.olives) post(s.olives[i], s.olives[i + 1], SIZES.oliveTrunk * s.olives[i + 3], 3);
  for (let i = 0; i < (s.junipers?.length ?? 0); i += STRIDE.junipers) post(s.junipers![i], s.junipers![i + 1], SIZES.juniperTrunk, 3);
  for (let i = 0; i < (s.pines?.length ?? 0); i += STRIDE.pines) post(s.pines![i], s.pines![i + 1], SIZES.pineTrunk, 4);
  for (const o of spiresOf(s.spires)) post(o.x, o.z, o.radius * SPIRE_FOOT, o.height);

  for (let i = 0; i < s.buildings.length; i += STRIDE.buildings) {
    const [x, z, dx, dz, w, d, h] = s.buildings.slice(i, i + 7);
    const y = buildingBase(heightAt, x, z, dx, dz, w, d);
    const rotation = yaw(dx, dz);
    const half = (h + SIZES.buildingFooting) / 2;
    shapes.push({ kind: 'block', centre: { x, y: y - SIZES.buildingFooting + half, z }, half: { x: w / 2, y: half, z: d / 2 }, rotation, surface: 'concrete', look: 'scenery' });
  }

  const blocks = (list: number[], height: number, width: number) => {
    for (const p of pieces(list)) {
      const b = pieceBlock(heightAt, p, height, width);
      shapes.push({ kind: 'block', centre: b.centre, half: b.half, rotation: b.rotation, surface: 'concrete', look: 'scenery' });
    }
  };
  blocks(s.walls, SIZES.wall.height, SIZES.wall.width);
  blocks(s.rails, SIZES.rail.height, SIZES.rail.width);
  blocks(s.vines, SIZES.vine.height, SIZES.vine.width);
  for (const b of buttesOf(s.buttes)) {
    if (outside(b.x, b.z) > footOf(b)) continue; // out of the car's reach
    const { vertices, indices } = butteMesh(b, butteBase(b, heightAt), 16, 64);
    shapes.push({ kind: 'mesh', vertices, indices, surface: 'field', look: 'scenery' });
  }
  // Coarser than they are drawn; a triangle's edge is still shorter than the rock is thick.
  const rock = (r: Rock, cell: number) => shapes.push({ kind: 'mesh', ...rockMesh(r, cell), surface: 'field', look: 'scenery' });
  for (const f of finsOf(s.fins)) if (Math.min(outside(f.x0, f.z0), outside(f.x1, f.z1), outside((f.x0 + f.x1) / 2, (f.z0 + f.z1) / 2)) === 0) rock(finRock(f, heightAt), f.wide > 0 ? 2.2 : Math.max(3, f.half / 2.4));
  for (const b of balancedOf(s.balanced)) rock(balancedRock(b, heightAt), 1.2 * b.size);
  return shapes;
}

/**
 * The turn about the vertical that points local x along (dx, dz), with square roots only (no
 * sin/cos, which differ between browsers in the last digit). Local z then points to (−dz, dx).
 */
export function yaw(dx: number, dz: number): Quaternion {
  // Turning by θ about y takes x to (cos θ, 0, −sin θ): cos θ = dx, sin θ = −dz. Half angles:
  const c = Math.sqrt(Math.max(0, (1 + dx) / 2));
  const s = Math.sqrt(Math.max(0, (1 - dx) / 2)) * (-dz < 0 ? -1 : 1);
  return new Quaternion(0, s, 0, c);
}

/** A building stands at the height of its lowest corner (its footing hides the rest of the slope). */
export function buildingBase(heightAt: HeightAt, x: number, z: number, dx: number, dz: number, w: number, d: number): number {
  let low = Infinity;
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    // Local x along (dx, dz), local z along (−dz, dx).
    const lx = (a * w) / 2;
    const lz = (b * d) / 2;
    low = Math.min(low, heightAt(x + lx * dx - lz * dz, z + lx * dz + lz * dx));
  }
  return low;
}

/**
 * The field a point belongs to (the nearest field centre) and how far inside it is: `edge` is
 * the difference between the distances to the nearest and the second-nearest centre (0 on a
 * boundary, growing inwards).
 */
export function fieldAt(f: SceneryData['fields'], x: number, z: number): { cell: number; kind: number; edge: number } {
  const cx = Math.floor((x - f.x0) / f.size);
  const cz = Math.floor((z - f.z0) / f.size);
  let d1 = Infinity;
  let d2 = Infinity;
  let cell = -1;
  for (let iz = Math.max(0, cz - 1); iz <= Math.min(f.nz - 1, cz + 1); iz++) {
    for (let ix = Math.max(0, cx - 1); ix <= Math.min(f.nx - 1, cx + 1); ix++) {
      const c = iz * f.nx + ix;
      const fx = f.x0 + (ix + 0.5) * f.size + f.cells[c * 3];
      const fz = f.z0 + (iz + 0.5) * f.size + f.cells[c * 3 + 1];
      const d = (fx - x) ** 2 + (fz - z) ** 2;
      if (d < d1) {
        d2 = d1;
        d1 = d;
        cell = c;
      } else if (d < d2) d2 = d;
    }
  }
  if (cell < 0) return { cell: -1, kind: FIELD.meadow, edge: 0 };
  return { cell, kind: f.cells[cell * 3 + 2], edge: Math.sqrt(d2) - Math.sqrt(d1) };
}

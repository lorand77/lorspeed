/**
 * The billboards for the other Lor games: old signs beside the road, few enough to be a surprise
 * (docs/design.md, "Billboards"). The stage tool finds their places (tools/stage/billboards.ts) and
 * stores them in the stage file. The physics and the renderer (src/render/billboardsView.ts) build
 * from the same parts, so what you hit is what you see.
 */

import { Quaternion, Vector3 } from 'three';
import type { GroundShape, Rotation, Vec } from './ground.ts';
import { type HeightAt, yaw } from './scenery.ts';

/** Every design, a picture each (assets/billboards/<design>.webp, drawn by tools/billboards.py). */
export type BillboardDesign = `${'chess' | 'conquest' | 'civ' | 'craft'}-${1 | 2 | 3 | 4}`;

/** What a billboard shows: a design and, if it changes, the LorCraft one that takes its place on LorCraft's opening day. */
export type BillboardSign = { design: BillboardDesign; then?: BillboardDesign };

/** A billboard in the stage file: its sign, where its middle stands, and the way it faces (unit, horizontal). */
export type Billboard = BillboardSign & { x: number; z: number; fx: number; fz: number };

/** LorCraft opens on 4 January 2027: no sign of it before that day (UTC, as the Daily Stage's days). */
export const LORCRAFT_FROM = Date.parse('2027-01-04T00:00:00Z');

/** Whether a design may be seen at this moment (ms since 1970). */
export const shown = (design: BillboardDesign, now: number): boolean => !design.startsWith('craft') || now >= LORCRAFT_FROM;

/** The billboards as they are at this moment: each with the one design it shows. */
export const billboardsAt = (list: readonly Billboard[], now: number): Billboard[] =>
  list.map(({ then, ...b }) => (then && shown(then, now) ? { ...b, design: then } : b)).filter((b) => shown(b.design, now));

/** Sizes, m. `bottom`: the board's lower edge above the ground. */
export const BILLBOARD = { width: 6, height: 3, bottom: 1.4, thickness: 0.1, legs: 2.1 };

/** A wooden beam or the board itself: a turned box. */
export type BillboardPart = { centre: Vec; half: Vec; rotation: Rotation };

/**
 * A billboard's parts: the board, and the wood that holds it (two posts, a brace behind each, three
 * beams across the back). In its own frame x runs along the board, y up and z towards the reader.
 */
export function billboardParts(b: Billboard, heightAt: HeightAt): { board: BillboardPart; wood: BillboardPart[] } {
  const turn = yaw(b.fz, -b.fx);
  const foot = new Vector3(b.x, heightAt(b.x, b.z), b.z);
  /** A box w × h × d with its middle at (x, y, z), leaning back by a slope of `lean` (run per rise). */
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, lean = 0): BillboardPart => {
    // Half the angle's sine and cosine with square roots only, as in yaw().
    const cos = 1 / Math.sqrt(1 + lean * lean);
    const rotation = turn.clone().multiply(new Quaternion(Math.sqrt((1 - cos) / 2), 0, 0, Math.sqrt((1 + cos) / 2)));
    const { x: cx, y: cy, z: cz } = new Vector3(x, y, z).applyQuaternion(turn).add(foot);
    return { centre: { x: cx, y: cy, z: cz }, half: { x: w / 2, y: h / 2, z: d / 2 }, rotation };
  };
  const { width, height, bottom, thickness, legs } = BILLBOARD;
  const top = bottom + height;
  const wood = [-legs, legs].flatMap((x) => [
    // Both reach well into the ground, so a slope shows no gap.
    box(0.2, top + 1.2, 0.2, x, (top - 1.2) / 2, -0.15),
    box(0.14, 4.4, 0.14, x, 1.3, -1.25, 0.6),
  ]);
  for (const y of [0.35, height / 2, height - 0.35]) wood.push(box(width - 0.3, 0.14, 0.08, 0, bottom + y, -0.04));
  return { board: box(width, height, thickness, 0, bottom + height / 2, thickness / 2), wood };
}

/** For the physics: all of it is solid. */
export const billboardShapes = (list: readonly Billboard[], heightAt: HeightAt): GroundShape[] =>
  list.flatMap((b) => {
    const { board, wood } = billboardParts(b, heightAt);
    return [board, ...wood].map((part): GroundShape => ({ kind: 'block', ...part, surface: 'concrete', look: 'scenery' }));
  });

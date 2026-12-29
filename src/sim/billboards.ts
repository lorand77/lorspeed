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
export type Billboard = BillboardSign & {
  x: number;
  z: number;
  fx: number;
  fz: number;
  /** The board's width, m; left out for the small ones (6 m). */
  width?: number;
};

/** LorCraft opens on 4 January 2027: no sign of it before that day (UTC, as the Daily Stage's days). */
export const LORCRAFT_FROM = Date.parse('2027-01-04T00:00:00Z');

/** Whether a design may be seen at this moment (ms since 1970). */
export const shown = (design: BillboardDesign, now: number): boolean => !design.startsWith('craft') || now >= LORCRAFT_FROM;

/** The billboards as they are at this moment: each with the one design it shows. */
export const billboardsAt = (list: readonly Billboard[], now: number): Billboard[] =>
  list.map(({ then, ...b }) => (then && shown(then, now) ? { ...b, design: then } : b)).filter((b) => shown(b.design, now));

/**
 * A billboard's sizes, m: twice as wide as high. `bottom`: the lower edge above the ground; `legs`: where the
 * posts stand along the board. A car fits under a big one, between its posts.
 */
export function billboardSize({ width = 6 }: { width?: number }) {
  const big = width > 8;
  return {
    width,
    height: width / 2,
    bottom: big ? 2.8 : 1.4,
    thickness: 0.1,
    beam: big ? 0.36 : 0.2,
    legs: (big ? [-0.4, -0.135, 0.135, 0.4] : [-0.35, 0.35]).map((k) => k * width),
  };
}

/** A wooden beam or the board itself: a turned box. */
export type BillboardPart = { centre: Vec; half: Vec; rotation: Rotation };

/**
 * A billboard's parts: the board, and the wood that holds it (posts, a brace behind each, three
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
  const { width, height, bottom, thickness, beam, legs } = billboardSize(b);
  const top = bottom + height;
  // The braces lean on the posts at 60 % of the board's height and reach the ground 0.6 m behind per metre.
  const lean = 0.6;
  const held = bottom + 0.6 * height;
  const wood = legs.flatMap((x) => [
    // Both reach well into the ground, so a slope shows no gap.
    box(beam, top + 1.2, beam, x, (top - 1.2) / 2, -0.05 - beam / 2),
    box(beam * 0.7, (held + 0.6) * Math.sqrt(1 + lean * lean), beam * 0.7, x, (held - 0.6) / 2, -beam * 0.6 - (lean * (held + 0.6)) / 2, lean),
  ]);
  for (const y of [0.12, 0.5, 0.88]) wood.push(box(width * 0.95, beam * 0.7, 0.08, 0, bottom + y * height, -0.04));
  return { board: box(width, height, thickness, 0, bottom + height / 2, thickness / 2), wood };
}

/** For the physics: all of it is solid. */
export const billboardShapes = (list: readonly Billboard[], heightAt: HeightAt): GroundShape[] =>
  list.flatMap((b) => {
    const { board, wood } = billboardParts(b, heightAt);
    return [board, ...wood].map((part): GroundShape => ({ kind: 'block', ...part, surface: 'concrete', look: 'scenery' }));
  });

/**
 * Finds the billboards' places (src/sim/billboards.ts) on a finished stage: at the end of a straight, on
 * the outside of the bend, where they come straight at the driver. Everything comes from the stage, so a
 * stage always gets the same places. Also which signs the stages get.
 */

import { Ray, Triangle, Vector3 } from 'three';
import { type Billboard, BILLBOARD, type BillboardDesign, type BillboardSign } from '../../src/sim/billboards.ts';
import { BRISK, paceSpeed } from '../../src/sim/autopilot.ts';
import type { GroundShape } from '../../src/sim/ground.ts';
import { SIZES, STRIDE } from '../../src/sim/scenery.ts';
import type { Stage } from '../../src/sim/stage.ts';
import { r1, r3 } from './scenery.ts';

/** Distances in metres, the angle in degrees. */
const PLACE = {
  /** From the asphalt's edge to the nearest part of the board: a car that slides wide has room. */
  clear: 6,
  /** The most the ground may rise or fall from the middle to an end. */
  slope: 2.3,
  /** Between two of them, along the road; on a stage with too few places, the next smaller one. */
  apart: [300, 230, 170],
  /** The line they stand on is the road's over this last part of the straight. */
  straight: 60,
  /** How far beyond the straight's end they may stand, and how far beside its line. */
  beyond: 220,
  beside: [0, -6, 6, -12, 12, -20, 20],
  /** "Coming towards you": no further than this from where the car points, and this near. */
  ahead: 7,
  far: 400,
  /** Places tried on one line: a rock or a tree may hide the first ones. */
  tries: 10,
  /** The driver's eyes above the road. */
  eyes: 1.6,
};

type Place = { s: number; b: Omit<Billboard, 'design'>; time: number };

/**
 * One billboard per sign, in the order of the road: each stands on the outside of a bend, on the line of
 * the straight before it and square to it. The driver has it straight ahead all the way down, growing and
 * hardly moving sideways. Of all such places the set is taken where that lasts longest (comingTime), for
 * the signs without a hand-picked place.
 */
export function placeBillboards(stage: Stage, signs: readonly BillboardSpec[]): Billboard[] {
  const kept = signs.flatMap(({ place, ...sign }) => (place ? [{ s: stage.project(place.x, place.z).s, b: { ...sign, ...place } }] : []));
  const open = signs.filter((sign) => !sign.place);
  let taken: Place[] = [];
  if (open.length > 0) {
    const places = findPlaces(stage);
    for (const apart of PLACE.apart) {
      const more = bestSet(places.filter((p) => kept.every((k) => Math.abs(k.s - p.s) >= apart)), open.length, apart);
      if (more.length > taken.length) taken = more;
      if (taken.length === open.length) break;
    }
  }
  return [...kept, ...taken.map(({ s, b }, i) => ({ s, b: { ...open[i], ...b } }))].sort((a, b) => a.s - b.s).map(({ b }) => b);
}

/** Every straight's best place, in the order of the road. */
function findPlaces(stage: Stage): Place[] {
  const view = new Obstacles(stage.ground().shapes, stage);
  const found: Place[] = [];
  for (let s = stage.data.start + PLACE.straight; s < stage.data.checkpoints.at(-1)! - 60; s += 10) {
    const end = stage.at(s).position;
    const d = end.clone().sub(stage.at(s - PLACE.straight).position).setY(0).normalize();
    // The places on (or just beside) this line, first without asking what hides them, which takes longer.
    const line: Place[] = [];
    for (let ahead = 20; ahead <= PLACE.beyond; ahead += 10) {
      for (const side of PLACE.beside) {
        const b = { x: r1(end.x + d.x * ahead - d.z * side), z: r1(end.z + d.z * ahead + d.x * side), fx: r3(-d.x), fz: r3(-d.z) };
        if (standsWell(stage, b)) line.push({ s, b, time: comingTime(stage, b, s) });
      }
    }
    line.sort((a, b) => b.time - a.time);
    let best: Place | null = null;
    let tries = 0;
    for (const { b, time: unhidden } of line) {
      if (tries === PLACE.tries || unhidden <= (best?.time ?? 0)) break;
      if (!view.free(b)) continue;
      tries++;
      const at = stage.project(b.x, b.z).s;
      if (at > stage.data.checkpoints.at(-1)!) continue; // past the finish nobody reads it
      const time = comingTime(stage, b, s, (from, to) => view.sees(from, to));
      if (time > (best?.time ?? 0)) best = { s: at, b, time };
    }
    if (best) found.push(best);
  }
  return found.sort((a, b) => a.s - b.s);
}

/**
 * The best `n` places that keep their distance, or as many as fit. Square roots of the times are added
 * up: a poor place that becomes good counts more than a good one that becomes better.
 */
function bestSet(places: readonly Place[], n: number, apart: number): Place[] {
  type Choice = { sum: number; last: number; before: Choice | null };
  // For every place, the best choice of k + 1 places that ends with it.
  let ending: (Choice | null)[] = places.map((p, i) => ({ sum: Math.sqrt(p.time), last: i, before: null }));
  let best: Choice | null = null;
  for (let k = 0; k < n; k++) {
    const top = ending.reduce<Choice | null>((a, c) => (c && (!a || c.sum > a.sum) ? c : a), null);
    if (!top) break;
    best = top;
    const next: (Choice | null)[] = [];
    let before: Choice | null = null; // the best that ends far enough before place i
    let j = 0;
    places.forEach((p, i) => {
      for (; places[j].s <= p.s - apart; j++) {
        const c = ending[j];
        if (c && (!before || c.sum > before.sum)) before = c;
      }
      next.push(before && { sum: before.sum + Math.sqrt(p.time), last: i, before });
    });
    ending = next;
  }
  const out: Place[] = [];
  for (let c = best; c; c = c.before) out.unshift(places[c.last]);
  return out;
}

/** What the stage list asks for: a sign, and its place if it was picked by hand. */
export type BillboardSpec = BillboardSign & { place?: { x: number; z: number; fx: number; fz: number } };

/** Fairly flat ground, clear of the road along the whole board. */
function standsWell(stage: Stage, b: Omit<Billboard, 'design'>): boolean {
  const { width } = BILLBOARD;
  const y = stage.terrainHeight(b.x, b.z);
  for (let k = -0.5; k <= 0.5; k += 0.125) {
    const x = b.x + b.fz * k * width;
    const z = b.z - b.fx * k * width;
    if (Math.abs(stage.terrainHeight(x, z) - y) > PLACE.slope || stage.roadDistance(x, z) < stage.width / 2 + PLACE.clear) return false;
  }
  return true;
}

/**
 * For how long a billboard comes towards a brisk driver on the way to `end`, the straight's end, s: the
 * longest unbroken time that it is within a few degrees of where the car points, its front towards the
 * driver, near enough to see, and hardly hidden. The last 180 m count double: there it can be read.
 */
export function comingTime(stage: Stage, b: Omit<Billboard, 'design'>, end: number, sees?: (from: Vector3, to: Vector3) => boolean): number {
  const { width, height, bottom } = BILLBOARD;
  // Its middle, near both ends, and just above the lower edge. Three of the four have to be in view.
  const y = stage.terrainHeight(b.x, b.z) + bottom;
  const points = [[0, 0.5], [-0.42, 0.5], [0.42, 0.5], [0, 0.12]].map(([k, up]) => new Vector3(b.x + b.fz * k * width, y + up * height, b.z - b.fx * k * width));
  const inView = (from: Vector3) => points.filter((p) => sees!(from, p)).length >= 3;
  const within = Math.cos((PLACE.ahead * Math.PI) / 180);
  const step = 5;
  let longest = 0;
  let hidden = 0;
  let time = 0;
  for (let s = Math.max(stage.data.start, end - PLACE.far); s < Math.min(end + PLACE.beyond, stage.length); s += step) {
    const { position: p, direction } = stage.at(s);
    const dx = b.x - p.x;
    const dz = b.z - p.z;
    const distance = Math.sqrt(dx * dx + dz * dz);
    const ahead = (dx * direction.x + dz * direction.z) / distance;
    const front = -(dx * b.fx + dz * b.fz) / distance;
    if (distance > PLACE.far || ahead < within || front < 0.8) {
      time = 0;
      continue;
    }
    if (sees && !inView(eyes(stage, s))) {
      // A tree that passes in front of it doesn't matter; more than that does.
      hidden += step;
      if (hidden > 20) time = 0;
      continue;
    }
    hidden = 0;
    // Off the start line the car is still slow (about 6 m/s² at first).
    const speed = Math.min(paceSpeed(stage, s, BRISK), Math.max(4, Math.sqrt(12 * (s - stage.data.start))));
    time += ((distance < 180 ? 2 : 1) * step) / speed;
    longest = Math.max(longest, time);
  }
  return longest;
}

const eyes = (stage: Stage, s: number): Vector3 => stage.at(s).position.add(new Vector3(0, PLACE.eyes, 0));

/** What can stand in the way: the ground, and everything solid on it. */
export class Obstacles {
  readonly #stage: Stage;
  /** Trees, spires, walls, houses: upright cylinders, sorted into squares of CELL m: each is in every square it touches. */
  readonly #round = new Map<number, { x: number; z: number; r: number; top: number }[]>();
  /** Rocks, also cut into pieces: most of them are far from a line of sight, which one look at the ball round each shows. */
  readonly #rocks: (Piece & { pieces: Piece[] })[] = [];

  constructor(shapes: readonly GroundShape[], stage: Stage) {
    this.#stage = stage;
    for (const s of shapes) {
      if (s.kind === 'post') {
        if (s.radius === SIZES.pineTrunk) continue; // below, with their crowns
        // A trunk carries a crown: wider and higher than its collider.
        this.#add(s.centre.x, s.centre.z, Math.max(s.radius, 1.3), s.centre.y + s.halfHeight + 8);
      } else if (s.kind === 'block') {
        // A row of cylinders along the box's long side.
        const long = new Vector3(1, 0, 0).applyQuaternion(s.rotation as never);
        const n = Math.ceil(s.half.x / 2);
        for (let i = -n; i <= n; i++) this.#add(s.centre.x + (long.x * s.half.x * i) / n, s.centre.z + (long.z * s.half.x * i) / n, Math.max(1, s.half.z), s.centre.y + s.half.y);
      } else if (s.kind === 'mesh' && s.look === 'scenery') {
        const pieces: Piece[] = [];
        for (let from = 0; from < s.indices.length; from += PIECE) pieces.push(piece(s.vertices, s.indices.subarray(from, from + PIECE)));
        this.#rocks.push({ ...piece(s.vertices, s.indices), pieces });
      }
    }
    const { pines = [] } = stage.data.scenery;
    for (let i = 0; i < pines.length; i += STRIDE.pines) {
      const [x, z, , height] = pines.slice(i, i + STRIDE.pines);
      this.#add(x, z, 0.14 * height, stage.terrainHeight(x, z) + height);
    }
  }

  #add(x: number, z: number, r: number, top: number): void {
    for (let i = Math.floor((x - r) / CELL); i <= (x + r) / CELL; i++) {
      for (let j = Math.floor((z - r) / CELL); j <= (z + r) / CELL; j++) {
        const list = this.#round.get(square(i, j));
        if (list) list.push({ x, z, r, top });
        else this.#round.set(square(i, j), [{ x, z, r, top }]);
      }
    }
  }

  /** The cylinders in the squares within `reach` of a point; some may come twice. */
  *#near(x: number, z: number, reach: number) {
    for (let i = Math.floor((x - reach) / CELL); i <= (x + reach) / CELL; i++) {
      for (let j = Math.floor((z - reach) / CELL); j <= (z + reach) / CELL; j++) yield* this.#round.get(square(i, j)) ?? [];
    }
  }

  /** Nothing solid stands where the billboard would. */
  free(b: { x: number; z: number }): boolean {
    const reach = BILLBOARD.width / 2 + 1;
    for (const o of this.#near(b.x, b.z, reach)) if ((o.x - b.x) ** 2 + (o.z - b.z) ** 2 < (reach + o.r) ** 2) return false;
    const at = new Vector3();
    for (const r of this.#rocks) {
      if ((r.centre.x - b.x) ** 2 + (r.centre.z - b.z) ** 2 > (r.radius + reach) ** 2) continue;
      for (const i of r.indices) if ((at.fromArray(r.vertices, i * 3).x - b.x) ** 2 + (at.z - b.z) ** 2 < (reach + 2) ** 2) return false;
    }
    return true;
  }

  /** Nothing stands between two points. */
  sees(a: Vector3, b: Vector3): boolean {
    const length = a.distanceTo(b);
    const ray = new Ray(a, b.clone().sub(a).divideScalar(length));
    const p = new Vector3();
    for (let t = 2; t < length - 2; t += 2) {
      ray.at(t, p);
      if (this.#stage.terrainHeight(p.x, p.z) > p.y - 0.5) return false;
      for (const o of this.#round.get(square(Math.floor(p.x / CELL), Math.floor(p.z / CELL))) ?? []) if (o.top > p.y - 0.5 && (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < o.r * o.r) return false;
    }
    const { a: ta, b: tb, c: tc } = new Triangle();
    // The line of sight comes through the ball round a rock.
    const near = ({ centre, radius }: Piece) => ray.distanceSqToPoint(centre) <= radius * radius && ray.direction.dot(p.subVectors(centre, a)) - radius < length;
    for (const rock of this.#rocks) {
      if (!near(rock)) continue;
      for (const r of rock.pieces) {
        if (!near(r)) continue;
        for (let i = 0; i < r.indices.length; i += 3) {
          ta.fromArray(r.vertices, r.indices[i] * 3);
          tb.fromArray(r.vertices, r.indices[i + 1] * 3);
          tc.fromArray(r.vertices, r.indices[i + 2] * 3);
          const hit = ray.intersectTriangle(ta, tb, tc, false, p);
          if (hit && hit.distanceTo(a) < length) return false;
        }
      }
    }
    return true;
  }
}

/** The squares' size, m, and a number for each square. */
const CELL = 10;
const square = (i: number, j: number): number => i * 100_000 + j;

/** Some of a rock's triangles (three indices each), and a ball round them. */
type Piece = { centre: Vector3; radius: number; vertices: Float32Array; indices: Uint32Array };
/** Indices in a piece: 32 triangles. */
const PIECE = 96;

function piece(vertices: Float32Array, indices: Uint32Array): Piece {
  const centre = new Vector3();
  const at = new Vector3();
  for (const i of indices) centre.add(at.fromArray(vertices, i * 3));
  centre.divideScalar(indices.length);
  let radius = 0;
  for (const i of indices) radius = Math.max(radius, at.fromArray(vertices, i * 3).distanceTo(centre));
  return { centre, radius, vertices, indices };
}

/** How many stand on every stage. */
export const PER_STAGE = 5;

/** LorCiv's designs, and the LorCraft one that takes each one's place on LorCraft's opening day. */
const CRAFT_AFTER = { 1: 'craft-4', 2: 'craft-1', 3: 'craft-2', 4: 'craft-3' } as const;

/** The sign with a design: every LorCiv one becomes a LorCraft one. */
export const sign = (design: BillboardDesign): BillboardSign => {
  const [game, k] = design.split('-');
  return game === 'civ' ? { design, then: CRAFT_AFTER[Number(k) as keyof typeof CRAFT_AFTER] } : { design };
};

/**
 * A Daily Stage's signs; `n`: days since 1970. The games take turns from board to board and on into the
 * next day, and so do each game's four designs: no design comes two days running, and in three days every
 * game has five boards. LorCraft's opening day begins with a LorCraft one.
 */
export function dailySigns(n: number): BillboardSign[] {
  return Array.from({ length: PER_STAGE }, (_, i) => {
    const k = n * PER_STAGE + i;
    const game = (['chess', 'civ', 'conquest'] as const)[k % 3];
    return sign(`${game}-${((Math.floor(k / 3) % 4) + 1) as 1 | 2 | 3 | 4}`);
  });
}

/**
 * Finds the billboards' places (src/sim/billboards.ts) on a finished stage: beside the road on fairly
 * flat, free ground, readable from the road, away from the checkpoints' flags, in the sun, and
 * by choice just after a bend, where they come as a surprise. Everything comes from the stage and its
 * seed, so a stage always gets the same places.
 */

import { Ray, Triangle, Vector3 } from 'three';
import { type Billboard, type BillboardDesign, billboardSize, type BillboardSign, shown } from '../../src/sim/billboards.ts';
import { BRISK, paceSpeed } from '../../src/sim/autopilot.ts';
import { DAY_MS } from '../../src/sim/daily.ts';
import type { GroundShape } from '../../src/sim/ground.ts';
import { landOf, SUNS } from '../../src/sim/lands.ts';
import { Random } from '../../src/sim/random.ts';
import type { Stage } from '../../src/sim/stage.ts';
import { r1, r3 } from './scenery.ts';

/** The small ones' sizes. */
const BILLBOARD = billboardSize({});

/** Distances, m. */
const PLACE = {
  /** From the asphalt's edge to the board's middle, and the least to its nearer end. */
  offset: [7.2, 9] as const,
  clear: 4,
  /** Between two billboards. */
  apart: 350,
  /** No checkpoint this close behind it, or this close in front (its flags would stand in the view). */
  flags: [30, 130] as const,
  /** It is read from here: these distances before it on the road, by eyes this high. */
  read: [100, 70, 45, 25],
  eyes: 1.6,
};

/**
 * One place per sign, in the order given: each has its own stretch of the road. A stretch without a good
 * place gets none.
 */
export function placeBillboards(stage: Stage, signs: readonly BillboardSign[], seed: number): Billboard[] {
  const random = new Random(seed * 31 + 7);
  const view = new Obstacles(stage.ground().shapes, stage);
  const sun = new Vector3().copy(SUNS[landOf(stage.data)]).normalize();
  const from = stage.data.start + 150;
  const stretch = (stage.data.checkpoints.at(-1)! - 60 - from) / signs.length;
  const out: Billboard[] = [];
  let last = -Infinity;
  signs.forEach((sign, k) => {
    const candidates: { s: number; b: Billboard; score: number }[] = [];
    for (let s = Math.max(from + k * stretch, last + PLACE.apart); s < from + (k + 1) * stretch; s += 10) {
      if (stage.data.checkpoints.some((c) => c > s - PLACE.flags[1] && c < s + PLACE.flags[0])) continue;
      for (const side of [-1, 1]) {
        const b = stand(stage, sign, s, side, random.range(...PLACE.offset));
        if (!b || !view.free(b)) continue;
        // The board's face towards the sun, and a bend that hides it until about 100 m before.
        const lit = b.fx * sun.x + b.fz * sun.z > 0.3;
        const bend = stage.at(s - 170).direction.dot(stage.at(s - 90).direction) < 0.9;
        candidates.push({ s, b, score: (lit ? 2 : 0) + (bend ? 1 : 0) + random.next() * 0.9 });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const middle = (b: Billboard) => new Vector3(b.x, stage.terrainHeight(b.x, b.z) + BILLBOARD.bottom + BILLBOARD.height / 2, b.z);
    const readable = candidates.filter(({ s, b }) => PLACE.read.every((back) => view.sees(eyes(stage, s - back), middle(b))));
    // In the sun if there is such a place: not behind a rock either.
    const place = readable.find(({ b }) => view.sees(middle(b), middle(b).addScaledVector(sun, 600))) ?? readable[0];
    if (!place) return;
    last = place.s;
    out.push(place.b);
  });
  return out;
}

/** The big ones' places (metres, degrees). */
const BIG = {
  /** From the asphalt's edge to the nearest part of the board: a car that slides wide has room. */
  clear: 6,
  /** Between two of them, along the road. */
  apart: 380,
  /** The line they stand on is the road's over this last part of the straight. */
  straight: 60,
  /** How far beyond the straight's end they may stand, and how far beside its line. */
  beyond: 220,
  beside: [0, -6, 6, -12, 12],
  /** "Coming towards you": no further than this from where the car points, and this near. */
  ahead: 7,
  far: 400,
};

/**
 * Big billboards, one per sign: each stands on the outside of a bend, on the line of the straight before
 * it and square to it. The driver has it straight ahead all the way down, growing and hardly moving
 * sideways. Of all such places those are taken where that lasts longest (comingTime), for the signs
 * without a hand-picked place.
 */
export function placeBigBillboards(stage: Stage, signs: readonly BillboardSpec[], width: number): Billboard[] {
  const view = new Obstacles(stage.ground().shapes, stage);
  type Place = { s: number; b: Omit<Billboard, 'design'>; time: number };
  const found: Place[] = [];
  for (let s = stage.data.start + BIG.straight; s < stage.data.checkpoints.at(-1)! - 60; s += 10) {
    const end = stage.at(s).position;
    const d = end.clone().sub(stage.at(s - BIG.straight).position).setY(0).normalize();
    // The best place on (or just beside) this line: first without asking what hides it, which takes longer.
    let best: Place | null = null;
    for (let ahead = 20; ahead <= BIG.beyond; ahead += 10) {
      for (const side of BIG.beside) {
        const b = { x: r1(end.x + d.x * ahead - d.z * side), z: r1(end.z + d.z * ahead + d.x * side), fx: r3(-d.x), fz: r3(-d.z), width };
        if (!standsWell(stage, b)) continue;
        const time = comingTime(stage, b, s + ahead);
        if (time > (best?.time ?? 0)) best = { s: s + ahead, b, time };
      }
    }
    if (best && view.free(best.b)) found.push({ ...best, time: comingTime(stage, best.b, best.s, (from, to) => view.sees(from, to)) });
  }
  found.sort((a, b) => b.time - a.time);
  // The hand-picked ones first, then the best of the rest.
  const at = (b: { x: number; z: number }) => stage.project(b.x, b.z).s;
  const kept = signs.flatMap(({ place, ...sign }) => (place ? [{ s: at(place), b: { ...sign, ...place, width } }] : []));
  const open = signs.filter((sign) => !sign.place);
  const taken: Place[] = [];
  for (const f of found) {
    if (taken.length < open.length && f.time > 0 && [...kept, ...taken].every((t) => Math.abs(t.s - f.s) >= BIG.apart)) taken.push(f);
  }
  taken.sort((a, b) => a.s - b.s);
  return [...kept, ...taken.map(({ s, b }, i) => ({ s, b: { ...open[i], ...b } }))].sort((a, b) => a.s - b.s).map(({ b }) => b);
}

/** What the stage list asks for: a sign, and for a big one its place, if it was picked by hand. */
export type BillboardSpec = BillboardSign & { place?: { x: number; z: number; fx: number; fz: number } };

/** Fairly flat ground, clear of the road along the whole board. */
function standsWell(stage: Stage, b: Omit<Billboard, 'design'>): boolean {
  const { width } = billboardSize(b);
  const y = stage.terrainHeight(b.x, b.z);
  for (let k = -0.5; k <= 0.5; k += 0.125) {
    const x = b.x + b.fz * k * width;
    const z = b.z - b.fx * k * width;
    if (Math.abs(stage.terrainHeight(x, z) - y) > 1.6 || stage.roadDistance(x, z) < stage.width / 2 + BIG.clear) return false;
  }
  return true;
}

/**
 * For how long a billboard comes towards a brisk driver, s: the longest unbroken time that it is within a
 * few degrees of where the car points, near enough to see, and hidden by nothing. The last 180 m count
 * double: there it can be read.
 */
export function comingTime(stage: Stage, b: Omit<Billboard, 'design'>, around: number, sees?: (from: Vector3, to: Vector3) => boolean): number {
  const { height, bottom } = billboardSize(b);
  const middle = new Vector3(b.x, stage.terrainHeight(b.x, b.z) + bottom + height / 2, b.z);
  const within = Math.cos((BIG.ahead * Math.PI) / 180);
  const step = 5;
  let longest = 0;
  let time = 0;
  for (let s = Math.max(stage.data.start, around - BIG.far - 20); s < Math.min(around + 100, stage.length); s += step) {
    const { position: p, direction } = stage.at(s);
    const dx = b.x - p.x;
    const dz = b.z - p.z;
    const distance = Math.sqrt(dx * dx + dz * dz);
    const ahead = (dx * direction.x + dz * direction.z) / distance;
    if (distance > BIG.far || ahead < within || (sees && !sees(eyes(stage, s), middle))) {
      time = 0;
      continue;
    }
    // Off the start line the car is still slow (about 6 m/s² at first).
    const speed = Math.min(paceSpeed(stage, s, BRISK), Math.max(4, Math.sqrt(12 * (s - stage.data.start))));
    time += ((distance < 180 ? 2 : 1) * step) / speed;
    longest = Math.max(longest, time);
  }
  return longest;
}

const eyes = (stage: Stage, s: number): Vector3 => stage.at(s).position.add(new Vector3(0, PLACE.eyes, 0));

/** A billboard at distance s, or null if the ground there won't do. */
function stand(stage: Stage, sign: BillboardSign, s: number, side: number, offset: number): Billboard | null {
  const { position: p, direction: d } = stage.at(s);
  const off = side * (stage.width / 2 + offset);
  const x = p.x - d.z * off;
  const z = p.z + d.x * off;
  // It faces a driver 35 m before it.
  const reader = stage.at(s - 35).position;
  const length = Math.sqrt((reader.x - x) ** 2 + (reader.z - z) ** 2);
  const fx = (reader.x - x) / length;
  const fz = (reader.z - z) / length;
  const y = stage.terrainHeight(x, z);
  if (y - p.y < -1.5 || y - p.y > 2.5) return null;
  for (const k of [-0.5, 0.5]) {
    const ex = x + fz * k * BILLBOARD.width;
    const ez = z - fx * k * BILLBOARD.width;
    if (Math.abs(stage.terrainHeight(ex, ez) - y) > 0.8 || stage.roadDistance(ex, ez) < stage.width / 2 + PLACE.clear) return null;
  }
  return { ...sign, x: r1(x), z: r1(z), fx: r3(fx), fz: r3(fz) };
}

/** What can stand in the way: the ground, and everything solid on it. */
export class Obstacles {
  readonly #stage: Stage;
  /** Trees, spires, walls, houses: upright cylinders, sorted into squares of CELL m. */
  readonly #round = new Map<string, { x: number; z: number; r: number; top: number }[]>();
  /** Rocks: their triangles, with a ball round each rock. */
  readonly #rocks: { centre: Vector3; radius: number; vertices: Float32Array; indices: Uint32Array }[] = [];

  constructor(shapes: readonly GroundShape[], stage: Stage) {
    this.#stage = stage;
    for (const s of shapes) {
      if (s.kind === 'post') {
        // A trunk carries a crown: wider and higher than its collider.
        this.#add(s.centre.x, s.centre.z, Math.max(s.radius, 1.3), s.centre.y + s.halfHeight + 8);
      } else if (s.kind === 'block') {
        // A row of cylinders along the box's long side.
        const long = new Vector3(1, 0, 0).applyQuaternion(s.rotation as never);
        const n = Math.ceil(s.half.x / 2);
        for (let i = -n; i <= n; i++) this.#add(s.centre.x + (long.x * s.half.x * i) / n, s.centre.z + (long.z * s.half.x * i) / n, Math.max(1, s.half.z), s.centre.y + s.half.y);
      } else if (s.kind === 'mesh' && s.look === 'scenery') {
        const centre = new Vector3();
        const at = new Vector3();
        const count = s.vertices.length / 3;
        for (let i = 0; i < count; i++) centre.add(at.fromArray(s.vertices, i * 3));
        centre.divideScalar(count);
        let radius = 0;
        for (let i = 0; i < count; i++) radius = Math.max(radius, at.fromArray(s.vertices, i * 3).distanceTo(centre));
        this.#rocks.push({ centre, radius, vertices: s.vertices, indices: s.indices });
      }
    }
  }

  #add(x: number, z: number, r: number, top: number): void {
    const key = square(x, z);
    const list = this.#round.get(key);
    if (list) list.push({ x, z, r, top });
    else this.#round.set(key, [{ x, z, r, top }]);
  }

  /** The cylinders in the squares around a point, `n` squares each way. */
  *#near(x: number, z: number, n = 1) {
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) yield* this.#round.get(square(x + i * CELL, z + j * CELL)) ?? [];
  }

  /** Nothing solid stands where the billboard would. */
  free(b: { x: number; z: number; width?: number }): boolean {
    const reach = billboardSize(b).width / 2 + 1;
    for (const o of this.#near(b.x, b.z, Math.ceil((reach + 6) / CELL))) if ((o.x - b.x) ** 2 + (o.z - b.z) ** 2 < (reach + o.r) ** 2) return false;
    const at = new Vector3();
    for (const r of this.#rocks) {
      if ((r.centre.x - b.x) ** 2 + (r.centre.z - b.z) ** 2 > (r.radius + reach) ** 2) continue;
      for (let i = 0; i < r.vertices.length; i += 3) if ((at.fromArray(r.vertices, i).x - b.x) ** 2 + (at.z - b.z) ** 2 < (reach + 2) ** 2) return false;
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
      for (const o of this.#near(p.x, p.z)) if (o.top > p.y - 0.5 && (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < o.r * o.r) return false;
    }
    const { a: ta, b: tb, c: tc } = new Triangle();
    for (const r of this.#rocks) {
      if (ray.distanceSqToPoint(r.centre) > r.radius * r.radius) continue;
      for (let i = 0; i < r.indices.length; i += 3) {
        ta.fromArray(r.vertices, r.indices[i] * 3);
        tb.fromArray(r.vertices, r.indices[i + 1] * 3);
        tc.fromArray(r.vertices, r.indices[i + 2] * 3);
        const hit = ray.intersectTriangle(ta, tb, tc, false, p);
        if (hit && hit.distanceTo(a) < length) return false;
      }
    }
    return true;
  }
}

/** The squares' size, m; no cylinder but Bryce's thickest spires is wider. */
const CELL = 10;
const square = (x: number, z: number): string => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

/**
 * The Daily Stage's designs, one a day in turn. Tuscany has the even days and Utah the odd ones
 * (stages.ts), so the places at even numbers are signs that suit Tuscany. LorCraft's come in pairs, so
 * that leaving them out keeps the others' places even or odd.
 */
export const DAILY_BILLBOARDS: readonly BillboardDesign[] = [
  'conquest-4', 'chess-1', 'chess-3', 'civ-3', 'craft-1', 'craft-4', 'conquest-3', 'chess-4',
  'civ-2', 'conquest-2', 'craft-3', 'craft-2', 'conquest-1', 'civ-1', 'chess-2', 'civ-4',
];

/** The day's design; `n`: days since 1970. */
export function dailyBillboard(n: number): BillboardDesign {
  const list = DAILY_BILLBOARDS.filter((d) => shown(d, n * DAY_MS));
  return list[n % list.length];
}

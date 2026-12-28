/**
 * Places the rocks of Arches: two or three arches the road goes through, walls of rock ("fins")
 * beside it, singly and in rows as in the real park, some with a window; balanced rocks; big
 * walls on the horizon; junipers.
 *
 * Only the arches over the road shade it; everything else stands where its long evening shadow misses it.
 * Bushes and grass are not stored: the drawing scatters them (src/render/desert.ts).
 */

import { balancedRock, finRock, rockShade, toFin, type Balanced, type Fin, type Rock } from '../../src/sim/fins.ts';
import { SUNS } from '../../src/sim/lands.ts';
import { Random } from '../../src/sim/random.ts';
import type { SceneryData } from '../../src/sim/scenery.ts';
import type { Stage } from '../../src/sim/stage.ts';
import { guardRails, r1, r3 } from './scenery.ts';

const ARCHES = {
  /** Where along the road the arches over it may be, as shares of its length: one in each stretch. */
  over: [[0.05, 0.14], [0.42, 0.6], [0.78, 0.92]],
  /** They stay this far from the start, checkpoints and finish, m. */
  clearLines: 45,
  /** Beside the road: a try about every so many metres. */
  every: 115,
  /** From a rock's surface to the middle of the road at least, m. */
  clear: 13,
  /** On the horizon: how many walls, how far from the road, m. */
  far: { count: 16, from: 420, to: 1500 },
  junipers: { count: 260, reach: 120 },
};

type Point = { x: number; z: number };

/** Points along a fin, every 6 m or so. */
function along(f: Fin): Point[] {
  const n = Math.ceil(Math.hypot(f.x1 - f.x0, f.z1 - f.z0) / 6);
  return Array.from({ length: n + 1 }, (_, i) => ({ x: f.x0 + ((f.x1 - f.x0) * i) / n, z: f.z0 + ((f.z1 - f.z0) * i) / n }));
}

export function placeArches(stage: Stage, seed: number): SceneryData {
  const random = new Random(seed * 2654435761 + 61);
  const sun = SUNS.arches;
  const heightAt = (x: number, z: number) => stage.terrainHeight(x, z);
  const fins: Fin[] = [];
  const balanced: Balanced[] = [];
  const pick = () => random.int(1, 999);
  const lines = [stage.data.start, ...stage.data.checkpoints];

  const fin = (middle: Point, angle: number, long: number, height: number, half: number, more: Partial<Fin> = {}): Fin => {
    const x = (Math.cos(angle) * long) / 2;
    const z = (Math.sin(angle) * long) / 2;
    return { x0: r1(middle.x - x), z0: r1(middle.z - z), x1: r1(middle.x + x), z1: r1(middle.z + z), height: r1(height), half: r1(half), seed: pick(), at: 0, wide: 0, high: 0, up: 0, ...more };
  };
  /** Clear of the other rocks (`beside`: how far, on top of their thickness). */
  const free = (points: Point[], thick: number, beside: number) =>
    points.every((p) => fins.every((o) => toFin(o, p.x, p.z) > thick + o.half * 1.5 + beside) && balanced.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > thick + 9 * o.size + beside));
  const shadesRoad = (rock: Rock, reach: number) => {
    for (let i = 0; i < stage.road.length; i += 3) {
      const p = stage.road[i];
      if (Math.hypot(p.x - rock.x, p.z - rock.z) < reach && rockShade(rock, sun, p.x, p.y, p.z) > 0) return true;
    }
    return false;
  };
  const fits = (f: Fin): boolean => {
    const points = along(f);
    const long = Math.hypot(f.x1 - f.x0, f.z1 - f.z0);
    return points.every((p) => stage.roadDistance(p.x, p.z) > f.half * 1.8 + ARCHES.clear) && free(points, f.half * 1.5, 7) && !shadesRoad(finRock(f, heightAt), long + f.height * 3.4);
  };

  // ---- Over the road ----
  for (const [from, to] of ARCHES.over) {
    for (let tries = 0; tries < 60; tries++) {
      const s = random.range(from, to) * stage.length;
      if (lines.some((l) => Math.abs(l - s) < ARCHES.clearLines)) continue;
      const { position: p, direction: d } = stage.at(s);
      const [before, after] = [stage.at(s - 25).direction, stage.at(s + 25).direction];
      if (before.x * after.x + before.z * after.z < 0.97) continue; // not in a bend
      const angle = Math.atan2(d.x, -d.z) + random.range(-0.22, 0.22); // across the road, from its left to its right
      const [left, right] = [random.range(40, 95), random.range(38, 80)];
      const f: Fin = {
        x0: r1(p.x - Math.cos(angle) * left), z0: r1(p.z - Math.sin(angle) * left), x1: r1(p.x + Math.cos(angle) * right), z1: r1(p.z + Math.sin(angle) * right),
        height: r1(random.range(29, 34)), half: r1(random.range(4.8, 6.2)), seed: pick(), at: r1(left), wide: r1(random.range(13, 14.5)), high: r1(random.range(16.5, 18.5)), up: -1,
      };
      // Both feet, and the wall beyond them, stand clear of the road.
      const wall = along(f).filter((q) => Math.hypot(q.x - p.x, q.z - p.z) > f.wide);
      if (!wall.every((q) => stage.roadDistance(q.x, q.z) > 11.5) || !free(wall, f.half * 1.5, 10)) continue;
      fins.push(f);
      break;
    }
  }

  // ---- Beside the road ----
  for (let s = 60; s < stage.length - 40; s += ARCHES.every * random.range(0.7, 1.3)) {
    const { position: p, direction: d } = stage.at(s);
    const side = random.next() < 0.5 ? -1 : 1;
    const height = random.range(24, 48);
    const half = random.range(5.5, 9.5);
    const long = random.range(60, 190);
    const angle = Math.atan2(d.z, d.x) + random.range(-0.5, 0.5);
    for (let out = random.range(26, 60); out < 230; out += 14) {
      const middle = { x: p.x - d.z * side * out, z: p.z + d.x * side * out };
      // Some are arches themselves: open almost down to the ground, with plenty of rock left above.
      const window = random.next() < 0.36 && height > 27 && long > 70 ? { at: r1(long * random.range(0.32, 0.68)), wide: r1(random.range(10, 16)), high: r1(height * random.range(0.34, 0.44)), up: r1(random.range(1, 4.5)) } : {};
      const f = fin(middle, angle, long, height, window.wide ? Math.min(half, 6) : half, window);
      if (!fits(f)) continue;
      fins.push(f);
      // More of them behind, side by side.
      for (let k = 1, more = random.int(0, 2); k <= more; k++) {
        const off = side * k * random.range(34, 48);
        const next = fin({ x: middle.x - Math.sin(angle) * off * Math.sign(Math.cos(angle) * d.x + Math.sin(angle) * d.z), z: middle.z + Math.cos(angle) * off * Math.sign(Math.cos(angle) * d.x + Math.sin(angle) * d.z) }, angle + random.range(-0.08, 0.08), long * random.range(0.6, 1.2), height * random.range(0.8, 1.25), half);
        if (fits(next)) fins.push(next);
      }
      break;
    }
  }

  // ---- Balanced rocks, near enough to look up at ----
  for (let s = 130; s < stage.length - 60; s += random.range(260, 520)) {
    for (let tries = 0; tries < 25; tries++) {
      const { position: p, direction: d } = stage.at(Math.min(stage.length - 30, s + random.range(-60, 60)));
      const out = (random.next() < 0.5 ? -1 : 1) * random.range(21, 55);
      const b: Balanced = { x: r1(p.x - d.z * out), z: r1(p.z + d.x * out), size: r3(random.range(0.65, 1.15)), seed: pick() };
      if (stage.roadDistance(b.x, b.z) < 9 * b.size + 9 || !free([b], 8 * b.size, 5) || shadesRoad(balancedRock(b, heightAt), 110)) continue;
      balanced.push(b);
      break;
    }
  }

  // ---- On the horizon ----
  for (let n = 0, tries = 0; n < ARCHES.far.count && tries < 400; tries++) {
    const { position: p, direction: d } = stage.at(random.next() * stage.length);
    const out = (random.next() < 0.5 ? -1 : 1) * random.range(ARCHES.far.from, ARCHES.far.to);
    const ahead = random.range(0, 900);
    const f = fin({ x: p.x - d.z * out + d.x * ahead, z: p.z + d.x * out + d.z * ahead }, random.range(0, Math.PI), random.range(260, 620), random.range(60, 115), random.range(20, 38));
    const points = along(f);
    if (points.some((q) => stage.road.some((r) => Math.hypot(r.x - q.x, r.z - q.z) < 260)) || !free(points, f.half * 1.5, 30) || shadesRoad(finRock(f, heightAt), 1100)) continue;
    fins.push(f);
    n++;
  }

  // ---- Junipers ----
  const junipers: number[] = [];
  for (let n = 0, tries = 0; n < ARCHES.junipers.count && tries < 6000; tries++) {
    const { position: p, direction: d } = stage.at(random.next() * stage.length);
    const out = (random.next() < 0.5 ? -1 : 1) * (12 + ARCHES.junipers.reach * random.next() ** 1.5);
    const [x, z] = [r1(p.x - d.z * out), r1(p.z + d.x * out)];
    if (stage.roadDistance(x, z) < 11 || !free([{ x, z }], 1, 2)) continue;
    if (lines.some((l) => { const q = stage.at(l).position; return Math.hypot(q.x - x, q.z - z) < 14; })) continue;
    let close = false;
    for (let i = 0; i < junipers.length; i += 4) close ||= Math.hypot(junipers[i] - x, junipers[i + 1] - z) < 5;
    if (close) continue;
    junipers.push(x, z, r3(random.range(0, 2 * Math.PI)), r1(random.range(2.4, 4.6)));
    n++;
  }

  return {
    fields: { x0: 0, z0: 0, size: 1, nx: 0, nz: 0, cells: [] },
    cypresses: [],
    olives: [],
    vines: [],
    buildings: [],
    walls: [],
    rails: guardRails(stage).rails,
    fins: fins.flatMap((f) => [f.x0, f.z0, f.x1, f.z1, f.height, f.half, f.seed, f.at, f.wide, f.high, f.up]),
    balanced: balanced.flatMap((b) => [b.x, b.z, b.size, b.seed]),
    junipers,
  };
}

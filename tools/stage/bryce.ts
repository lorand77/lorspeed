/**
 * Bryce Canyon: the shape of the land round the road, and what stands on it.
 *
 * The road starts on the rim, among pines, and goes down into the amphitheatre: ribs of rock run
 * down towards it from both sides, with rows of spires on their crests. The left side climbs from
 * the road straight away; the right one drops a little first and climbs further out, so that the
 * evening sun, from behind on the right, reaches the road.
 */

import { fbm, noise, smooth } from '../../src/sim/buttes.ts';
import { SUNS } from '../../src/sim/lands.ts';
import { Random } from '../../src/sim/random.ts';
import type { SceneryData } from '../../src/sim/scenery.ts';
import { type Spire, spiresOf } from '../../src/sim/spires.ts';
import type { Stage } from '../../src/sim/stage.ts';
import type { Noise } from './noise.ts';
import { guardRails, r1, r3 } from './scenery.ts';

const BRYCE = {
  /** Where the rim ends and the ribs are at their full height, m along x. */
  rim: [90, 330],
  /** How high the walls are above the road, m. */
  wall: 48,
  /** Spires tried per metre of road; how near to the road's middle they come, m, and how far out. */
  spires: { tries: 44, near: 12.5, out: 185 },
  pines: { rim: 150, below: 420 },
  /** At most this share of the road lies in the shade of the walls and spires. */
  shade: 0.3,
};

/** The road's height before it is smoothed: down off the rim, then gently on. */
export const bryceLevel = (noise: Noise) => (x: number, z: number): number =>
  45 - 62 * smooth(60, 1500, x) - 0.008 * Math.max(0, x - 900) + 9 * noise.fbm(x / 330, z / 330, 3);

/** How far down into the amphitheatre: 0 on the rim, 1 among the ribs. */
const depth = (x: number) => smooth(BRYCE.rim[0], BRYCE.rim[1], x);

/**
 * The land's height at a place. `road`: the nearest bit of road: its height, how far away it is,
 * and how far to its right (+) or left (−); null far from the road.
 */
export function bryceLand(seed: number, level: (x: number, z: number) => number) {
  const s = (seed % 1000) * 3.7;
  return (x: number, z: number, road: { y: number; distance: number; lateral: number } | null): number => {
    const far = level(x, z);
    const deep = depth(x);
    const bumps = 1.5 * fbm(x / 15, s, z / 15, 2) + (1 - deep) * 5 * fbm(x / 70, s + 4, z / 70, 2);
    if (!road) return far + BRYCE.wall * deep + bumps;
    const d = Math.max(0, road.distance - 10 - 2 * (1 + noise(x / 21, s + 1, z / 21)));
    const base = road.y + (far - road.y) * smooth(50, 200, d);
    const right = smooth(-20, 20, road.lateral);
    const left = 1 - right;
    // In places the ground falls away steeply on the right: guard rails there (scenery.ts).
    const drop = 4 + 9 * smooth(-0.05, 0.35, noise(x / 150, s + 6, 0.5));
    const floor = left * (30 * smooth(3, 75, d) + (BRYCE.wall - 30) * smooth(70, 170, d)) + right * (-drop * smooth(-1, 17, d) + (BRYCE.wall + drop) * smooth(80, 230, d));
    // Ribs: crests about 30 m apart that run towards the road, bent a little, their tops uneven.
    const w = x + 13 * noise(x / 60, s + 2, z / 45);
    const crest = 1 - Math.abs(noise(w / 27, s + 3, z / 120));
    const rib = crest * crest * Math.sqrt(crest) * (0.8 + 0.45 * noise(x / 12, s + 5, z / 12));
    const high = left * 21 * smooth(0, 15, d) * (1 - smooth(90, 160, d)) + right * 18 * smooth(2, 20, d) * (1 - smooth(130, 240, d));
    return base + (floor + high * rib) * deep + bumps * smooth(0, 10, d);
  };
}

/** The share of the road in the shade of the ground or of a spire. */
export function shadedShare(stage: Stage): number {
  const sun = SUNS.bryce;
  const flat = Math.hypot(sun.x, sun.z);
  const [dx, dz, up] = [sun.x / flat, sun.z / flat, sun.y / flat];
  const spires = spiresOf(stage.data.scenery.spires).filter((s) => stage.roadDistance(s.x, s.z) < 79);
  const inTheWay = (p: { x: number; y: number; z: number }) => (s: Spire) => {
    const u = (s.x - p.x) * dx + (s.z - p.z) * dz;
    return u > 0 && Math.abs((s.z - p.z) * dx - (s.x - p.x) * dz) < s.radius && stage.terrainHeight(s.x, s.z) + s.height > p.y + up * u;
  };
  let shaded = 0;
  let count = 0;
  for (let s = 0; s < stage.length; s += 10, count++) {
    const p = stage.at(s).position;
    let dark = false;
    for (let t = 4; t < 260 && !dark; t += 4) dark = stage.terrainHeight(p.x + dx * t, p.z + dz * t) > p.y + up * t;
    if (dark || spires.some(inTheWay(p))) shaded++;
  }
  return shaded / count;
}

/** What is wrong with a stage in Bryce, if anything. */
export function bryceProblem(stage: Stage): string | null {
  const shade = shadedShare(stage);
  return shade > BRYCE.shade ? `too much of the road in shade (${(shade * 100).toFixed(0)} %)` : null;
}

export function placeBryce(stage: Stage, seed: number): SceneryData {
  const random = new Random(seed * 2654435761 + 83);
  const heightAt = (x: number, z: number) => stage.terrainHeight(x, z);
  const around = (x: number, z: number, r: number) => [heightAt(x + r, z), heightAt(x - r, z), heightAt(x, z + r), heightAt(x, z - r)];
  const lines = [stage.data.start, ...stage.data.checkpoints].map((l) => stage.at(l).position);
  const beside = (s: number, out: number) => {
    const { position: p, direction: d } = stage.at(s);
    return { x: r1(p.x - d.z * out), z: r1(p.z + d.x * out) };
  };

  // ---- Spires, on the crests ----
  const spires: number[] = [];
  const taken = new Map<string, { x: number; z: number; radius: number }[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 6)},${Math.floor(z / 6)}`;
  const crowded = (x: number, z: number, radius: number) => {
    for (const a of [-6, 0, 6]) for (const b of [-6, 0, 6]) for (const o of taken.get(key(x + a, z + b)) ?? []) if (Math.hypot(o.x - x, o.z - z) < (radius + o.radius) * 0.85) return true;
    return false;
  };
  for (let n = 0; n < stage.length * BRYCE.spires.tries; n++) {
    const out = (random.next() < 0.5 ? -1 : 1) * (BRYCE.spires.near + BRYCE.spires.out * random.next() ** 1.4);
    const { x, z } = beside(random.next() * stage.length, out);
    const from = stage.roadDistance(x, z);
    if (from < BRYCE.spires.near || random.next() > depth(x)) continue;
    const y = heightAt(x, z);
    if (y < around(x, z, 5).reduce((a, b) => a + b, 0) / 4 + 0.75) continue; // on a crest
    // Lower by the road; in clumps, tall ones among small ones.
    const height = 2.5 + random.range(5, 17) * smooth(7, 27, from) * (0.8 + 0.5 * noise(x / 19, 3, z / 19));
    const radius = Math.min(0.17 * height, 1.45) * random.range(0.75, 1.2);
    if (from < BRYCE.spires.near + radius || crowded(x, z, radius)) continue;
    const cell = key(x, z);
    if (!taken.has(cell)) taken.set(cell, []);
    taken.get(cell)!.push({ x, z, radius });
    spires.push(x, z, r1(height), r1(radius));
  }

  // ---- Pines: thick on the rim, some below, where the ground is even enough ----
  const pines: number[] = [];
  const plant = (x: number, z: number, steepest: number) => {
    if (stage.roadDistance(x, z) < 11.5 || lines.some((l) => Math.hypot(l.x - x, l.z - z) < 15)) return false;
    const y = heightAt(x, z);
    if (around(x, z, 4).some((h) => Math.abs(h - y) > steepest) || crowded(x, z, 2)) return false;
    for (let i = 0; i < pines.length; i += 4) if (Math.hypot(pines[i] - x, pines[i + 1] - z) < 6) return false;
    pines.push(x, z, r3(random.range(0, 2 * Math.PI)), r1(random.range(9, 19)));
    return true;
  };
  for (let n = 0, tries = 0; n < BRYCE.pines.rim && tries < 5000; tries++) {
    const { x, z } = beside(random.range(0, BRYCE.rim[1]), (random.next() < 0.5 ? -1 : 1) * (12 + 120 * random.next() ** 1.3));
    if (random.next() < 1 - depth(x) && plant(x, z, 1.8)) n++;
  }
  for (let n = 0, tries = 0; n < BRYCE.pines.below && tries < 30000; tries++) {
    const { x, z } = beside(random.range(BRYCE.rim[0], stage.length), (random.next() < 0.5 ? -1 : 1) * (12 + 150 * random.next() ** 1.6));
    if (plant(x, z, 2.4)) n++;
  }

  return {
    fields: { x0: 0, z0: 0, size: 1, nx: 0, nz: 0, cells: [] },
    cypresses: [],
    olives: [],
    vines: [],
    buildings: [],
    walls: [],
    rails: guardRails(stage).rails,
    spires,
    pines,
  };
}

/**
 * The stage generator: a seed gives a road and the land around it.
 *
 * 1. The road's shape from above: straights and curves, each curve eased in and out (the
 *    curvature changes gradually, like real roads), never sharper than the land allows, never
 *    heading back the way it came, never passing near itself.
 * 2. The road's height: the hills under it, smoothed, then the slope limited to ROAD.maxGrade.
 * 3. The terrain: the hills, cut and filled near the road so the road sits flat in it.
 * 4. Checks; a seed that fails one is skipped and the next seed is tried. The last check, that
 *    cutting across the grass never pays, drives the real car (cuts.ts, generateCheckedStage).
 * 5. The scenery (scenery.ts): fields, towns, farms, trees, vineyards, walls, guard rails;
 *    Monument Valley's buttes (desert.ts); Arches' walls of rock (arches.ts); Bryce Canyon's spires (bryce.ts).
 *
 * How long, how twisty and how hilly depends on the land (LANDS).
 *
 * Runs in Node only (tools; the server's Daily Stage job, tools/makeDaily.ts); the browser only loads results.
 */

import { Random } from '../../src/sim/random.ts';
import { Stage, type StageData } from '../../src/sim/stage.ts';
import { smooth } from '../../src/sim/buttes.ts';
import { landOf, type LandId } from '../../src/sim/lands.ts';
import type { Billboard } from '../../src/sim/billboards.ts';
import type { SceneryData } from '../../src/sim/scenery.ts';
import { cutProblem } from './cuts.ts';
import { placeArches } from './arches.ts';
import { bryceLand, bryceLevel, bryceProblem, placeBryce } from './bryce.ts';
import { placeDesert } from './desert.ts';
import { Noise } from './noise.ts';
import { type BillboardSpec, placeBigBillboards, placeBillboards } from './billboards.ts';
import { placeScenery } from './scenery.ts';

export const ROAD = {
  width: 7.2,
  /** Distance between road points, m. */
  spacing: 2,
  /** Steepest slope (0.09 = 9 %). */
  maxGrade: 0.09,
  /** Gentlest allowed crest radius, m (sharper crests throw the car in the air). */
  minCrestRadius: 120,
  /** The road never comes closer to an earlier part of itself than this, m. */
  clearance: 70,
};

const TERRAIN = {
  /** Terrain around the road, m (the fog hides what is further). */
  margin: 500,
  /** Flat ground either side of the road, from the road's edge, m. */
  shoulder: 6,
  /** Cut-and-fill slopes: horizontal metres per metre of height, and the shortest blend. */
  slope: 3,
  minBlend: 14,
  /** The road's surface is this far above the terrain under it, m. */
  roadAbove: 0.05,
  /** Over this distance from the grid's edge, the hills level off to the edge height (the
   * renderer continues the land at that height to the horizon). */
  edgeFade: 200,
};

/** What differs from land to land. */
type Land = {
  /** Length range, m (2.5–3 minutes). */
  length: [number, number];
  /** The main direction, radians (0 = +x). */
  heading: [number, number];
  /** How often a straight comes instead of a bend, and how long it is, m. */
  straights: { chance: number; length: [number, number] };
  /** Bends: radius, m; how far they turn, radians; the longest, m; and the furthest the road turns from the main direction. */
  bends: { radius: [number, number]; angle: [number, number]; longest: number; away: number };
  /** Distance between the terrain's heights, m. */
  cell: number;
  /** Heights of the land, m, before the road is cut into it. */
  hills(noise: Noise): (x: number, z: number) => number;
  /** The land as it lies round its road (Bryce Canyon), instead of hills the road is cut into. */
  round?(seed: number, hills: (x: number, z: number) => number): Round;
  place(stage: Stage, seed: number): SceneryData;
  /** What is wrong with the finished stage, if anything. */
  problem?(stage: Stage): string | null;
};

type Round = (x: number, z: number, road: { y: number; distance: number; lateral: number } | null) => number;

const LANDS: Record<LandId, Land> = {
  tuscany: {
    length: [2800, 3400],
    heading: [0, 2 * Math.PI],
    straights: { chance: 0.22, length: [30, 160] },
    bends: { radius: [35, 320], angle: [0.35, 1.9], longest: 350, away: 1.4 },
    cell: 4,
    hills: (noise) => (x, z) => 62 * noise.fbm(x / 650, z / 650, 4) + 10 * noise.fbm(x / 130 + 40, z / 130 - 40, 3),
    place: placeScenery,
  },
  // Wide open and fast: long straights with dips, long sweeping bends. The road runs towards +x,
  // away from the evening sun, which then lights every butte ahead (src/sim/lands.ts); it starts on
  // a rise, with the whole valley in view.
  'monument-valley': {
    length: [4300, 4700],
    heading: [-0.1, 0.1],
    straights: { chance: 0.36, length: [120, 420] },
    bends: { radius: [75, 520], angle: [0.25, 1.15], longest: 420, away: 0.95 },
    cell: 5, // smooth sand, and all of it in view at once: fewer triangles
    hills: (noise) => (x, z) => {
      const ledge = noise.fbm(x / 210 + 9, z / 210 - 9, 3);
      return 30 * (1 - smooth(0, 520, x)) + 20 * noise.fbm(x / 420, z / 420, 3) + 7 * noise.fbm(x / 95 + 40, z / 95 - 40, 3) + 7 * smooth(0.16, 0.24, ledge);
    },
    place: placeDesert,
  },
  // Winding between walls of rock, with bends as tight as Tuscany's gentler ones; ledges of bare rock.
  arches: {
    length: [3100, 3500],
    heading: [-0.12, 0.12],
    straights: { chance: 0.25, length: [50, 190] },
    bends: { radius: [48, 340], angle: [0.35, 1.5], longest: 320, away: 1.05 },
    cell: 4,
    hills: (noise) => (x, z) => 26 * noise.fbm(x / 480, z / 480, 3) + 11 * smooth(0, 0.3, noise.fbm(x / 95 + 3, z / 95, 3)) + 2.2 * noise.fbm(x / 28, z / 28, 2),
    place: placeArches,
  },
  // Down off the rim and on between the spires, the twistiest of the three.
  bryce: {
    length: [3000, 3400],
    heading: [-0.1, 0.1],
    straights: { chance: 0.2, length: [40, 150] },
    bends: { radius: [42, 280], angle: [0.4, 1.6], longest: 300, away: 1.05 },
    cell: 4,
    hills: bryceLevel,
    round: bryceLand,
    place: placeBryce,
    problem: bryceProblem,
  },
};

export type StageSpec = {
  id: string;
  name: string;
  region: string;
  land?: LandId;
  seed: number;
  /** The billboards, in the order they are passed (billboards.ts). */
  billboards?: BillboardSpec[];
  /** Big ones this wide, m, each at the end of a straight (placeBigBillboards); left out: small ones beside the road. */
  billboardWidth?: number;
};

export type Generated = { data: StageData; tried: { seed: number; problem: string }[] };

/** Tries the spec's seed, then the next ones, until a stage passes the checks (all but the cut check). */
export function generateStage(spec: StageSpec, attempts = 50): Generated {
  const tried: { seed: number; problem: string }[] = [];
  for (let seed = spec.seed; seed < spec.seed + attempts; seed++) {
    const result = attempt(spec, seed);
    if (typeof result !== 'string') return { data: result, tried };
    tried.push({ seed, problem: result });
  }
  throw new Error(`${spec.id}: no good stage in ${attempts} seeds from ${spec.seed}`);
}

/**
 * generateStage, then the cut check with the real car (cuts.ts): a stage where cutting across the
 * grass pays is skipped too, and the next seed tried. What the stage tool and the Daily Stage
 * job use; slower (a few seconds a stage). Last, the billboards get their places.
 */
export async function generateCheckedStage(spec: StageSpec, attempts = 50): Promise<Generated> {
  const tried: { seed: number; problem: string }[] = [];
  const last = spec.seed + attempts;
  for (let seed = spec.seed; seed < last; ) {
    const generated = generateStage({ ...spec, seed }, last - seed);
    tried.push(...generated.tried);
    const stage = new Stage(generated.data);
    const problem = await cutProblem(stage);
    if (!problem) return { data: { ...generated.data, billboards: billboardsFor(spec, stage) }, tried };
    tried.push({ seed: generated.data.seed, problem });
    seed = generated.data.seed + 1;
  }
  throw new Error(`${spec.id}: no good stage in ${attempts} seeds from ${spec.seed}`);
}

/** The generator's last step: the billboards' places. */
export function billboardsFor({ billboards = [], billboardWidth }: StageSpec, stage: Stage): Billboard[] {
  return billboardWidth ? placeBigBillboards(stage, billboards, billboardWidth) : placeBillboards(stage, billboards, stage.data.seed);
}

function attempt(spec: StageSpec, seed: number): StageData | string {
  const random = new Random(seed);
  const noise = new Noise(seed * 7919 + 13);
  const land = LANDS[landOf(spec)];
  const hills = land.hills(noise);

  const plan = planRoad(random, land);
  const problem = checkClearance(plan);
  if (problem) return problem;

  const ys = roadHeights(plan, hills);
  const grade = maxGrade(ys);
  if (grade > ROAD.maxGrade + 0.005) return `too steep (${(grade * 100).toFixed(1)} %)`;
  const crest = minCrestRadius(ys);
  if (crest < ROAD.minCrestRadius) return `sharp crest (radius ${crest.toFixed(0)} m)`;

  const points: number[] = [];
  plan.forEach((p, i) => points.push(cm(p.x), cm(ys[i]), cm(p.z)));
  const length = (plan.length - 1) * ROAD.spacing;
  const start = 40;
  const finish = length - 50;
  const checkpoints = [1, 2, 3, 4].map((k) => Math.round(start + ((finish - start) * k) / 5)).concat(Math.round(finish));

  const data: StageData = {
    format: 2,
    id: spec.id,
    name: spec.name,
    region: spec.region,
    ...(spec.land && { land: spec.land }),
    seed,
    road: { width: ROAD.width, spacing: ROAD.spacing, points },
    start,
    checkpoints,
    terrain: buildTerrain(plan, ys, hills, land.cell, land.round?.(seed, hills)),
    scenery: { fields: { x0: 0, z0: 0, size: 1, nx: 0, nz: 0, cells: [] }, cypresses: [], olives: [], vines: [], buildings: [], walls: [], rails: [] },
  };

  // The road must lie on top of the terrain everywhere (or the car would hit the ground).
  const stage = new Stage(data);
  for (let i = 0; i < stage.road.length; i += 2) {
    const p = stage.road[i];
    const d = stage.directions[i];
    for (const side of [-1, 0, 1]) {
      const x = p.x - d.z * side * (ROAD.width / 2 + 0.5);
      const z = p.z + d.x * side * (ROAD.width / 2 + 0.5);
      if (stage.terrainHeight(x, z) > p.y - 0.02) return `terrain above the road at ${i * ROAD.spacing} m`;
    }
  }
  data.scenery = land.place(stage, seed);
  return land.problem?.(stage) ?? data;
}

type Point = { x: number; z: number };

/** The road from above, one point every ROAD.spacing metres. */
function planRoad(random: Random, land: Land): Point[] {
  const ds = ROAD.spacing;
  const length = random.range(...land.length);
  const mainHeading = random.range(...land.heading);
  const { straights, bends } = land;
  // Curvature (1 / radius, signed) for each step of the road.
  const curvature: number[] = [];
  const straight = (metres: number) => {
    for (let s = 0; s < metres; s += ds) curvature.push(0);
  };

  let heading = 0; // relative to mainHeading
  straight(70); // start area
  while (curvature.length * ds < length - 90) {
    if (random.next() < straights.chance) {
      straight(random.range(...straights.length));
      continue;
    }
    // Small radii as likely as big ones (log scale).
    const radius = Math.exp(random.range(Math.log(bends.radius[0]), Math.log(bends.radius[1])));
    const angle = Math.min(random.range(...bends.angle), bends.longest / radius);
    // Turn back towards the main direction more often the further the road has turned away,
    // and never further than `away` from it.
    let sign = random.next() < 0.5 + Math.max(-0.45, Math.min(0.45, heading / bends.away)) ? -1 : 1;
    if (Math.abs(heading + sign * angle) > bends.away) sign = -sign;
    // Ease in and out: the curvature grows over `ease` metres, holds, and shrinks again.
    let ease = Math.max(12, Math.min(45, radius * 0.5));
    let arc = angle * radius - ease;
    if (arc < 0) {
      ease = angle * radius;
      arc = 0;
    }
    const k = sign / radius;
    for (let s = 0; s < ease; s += ds) curvature.push((k * (s + ds / 2)) / ease);
    for (let s = 0; s < arc; s += ds) curvature.push(k);
    for (let s = 0; s < ease; s += ds) curvature.push(k * (1 - (s + ds / 2) / ease));
    heading += sign * angle;
  }
  straight(90); // finish area

  const points: Point[] = [{ x: 0, z: 0 }];
  let h = mainHeading;
  let x = 0;
  let z = 0;
  for (const k of curvature) {
    h += k * ds;
    x += Math.cos(h) * ds;
    z += Math.sin(h) * ds;
    points.push({ x, z });
  }
  return points;
}

/** The road must not come back near an earlier part of itself. */
function checkClearance(points: Point[]): string | null {
  const cellSize = ROAD.clearance;
  const cells = new Map<string, number[]>();
  points.forEach((p, i) => {
    const key = `${Math.floor(p.x / cellSize)},${Math.floor(p.z / cellSize)}`;
    const list = cells.get(key);
    if (list) list.push(i);
    else cells.set(key, [i]);
  });
  const apart = Math.ceil((ROAD.clearance * 3) / ROAD.spacing); // points this far apart along the road
  for (let i = 0; i < points.length; i += 2) {
    const p = points[i];
    const cx = Math.floor(p.x / cellSize);
    const cz = Math.floor(p.z / cellSize);
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        for (const j of cells.get(`${cx + a},${cz + b}`) ?? []) {
          if (j - i < apart) continue;
          if ((points[j].x - p.x) ** 2 + (points[j].z - p.z) ** 2 < ROAD.clearance ** 2) {
            return `road passes near itself (${i * ROAD.spacing} m and ${j * ROAD.spacing} m)`;
          }
        }
      }
    }
  }
  return null;
}

/** Heights along the road: the hills under it, smoothed, slope-limited, flat at both ends. */
function roadHeights(points: Point[], hills: (x: number, z: number) => number): number[] {
  const n = points.length;
  let ys = points.map((p) => hills(p.x, p.z));
  for (let pass = 0; pass < 3; pass++) ys = boxSmooth(ys, 25);

  // Flat start and finish areas.
  const flat = Math.round(70 / ROAD.spacing);
  for (let i = 0; i < flat; i++) {
    ys[i] = ys[flat];
    ys[n - 1 - i] = ys[n - 1 - flat];
  }

  // Limit the slope: no step may climb or drop more than maxGrade × spacing (both directions).
  const step = (ROAD.maxGrade - 0.01) * ROAD.spacing;
  for (let round = 0; round < 4; round++) {
    for (let i = 1; i < n; i++) ys[i] = Math.min(Math.max(ys[i], ys[i - 1] - step), ys[i - 1] + step);
    for (let i = n - 2; i >= 0; i--) ys[i] = Math.min(Math.max(ys[i], ys[i + 1] - step), ys[i + 1] + step);
    ys = boxSmooth(ys, 8);
  }
  return ys;
}

function boxSmooth(values: number[], radius: number): number[] {
  return values.map((_, i) => {
    let total = 0;
    let count = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = Math.min(values.length - 1, Math.max(0, i + k));
      total += values[j];
      count++;
    }
    return total / count;
  });
}

/** Steepest slope over 10 m. */
function maxGrade(ys: number[]): number {
  const k = Math.round(10 / ROAD.spacing);
  let worst = 0;
  for (let i = k; i < ys.length; i++) worst = Math.max(worst, Math.abs(ys[i] - ys[i - k]) / (k * ROAD.spacing));
  return worst;
}

/** Tightest crest (convex vertical curve), as a radius, measured over ±10 m. */
function minCrestRadius(ys: number[]): number {
  const k = Math.round(10 / ROAD.spacing);
  const d = k * ROAD.spacing;
  let worst = Infinity;
  for (let i = k; i < ys.length - k; i++) {
    const bend = (ys[i + k] - 2 * ys[i] + ys[i - k]) / (d * d); // negative on a crest
    if (bend < 0) worst = Math.min(worst, -1 / bend);
  }
  return worst;
}

/** The terrain grid: the hills, with the road cut and filled into them. */
function buildTerrain(points: Point[], ys: number[], hills: (x: number, z: number) => number, cell: number, round?: Round): StageData['terrain'] {
  const { margin } = TERRAIN;
  const xs = points.map((p) => p.x);
  const zs = points.map((p) => p.z);
  const x0 = Math.floor((Math.min(...xs) - margin) / cell) * cell;
  const z0 = Math.floor((Math.min(...zs) - margin) / cell) * cell;
  const nx = Math.ceil((Math.max(...xs) + margin - x0) / cell) + 1;
  const nz = Math.ceil((Math.max(...zs) + margin - z0) / cell) + 1;

  // For every grid point near the road: the nearest road point. Done from the road outwards
  // (each road point marks the grid points around it), which is much faster than searching.
  const reach = round ? 270 : 150;
  const nearest = new Int32Array(nx * nz).fill(-1);
  const nearestD2 = new Float32Array(nx * nz).fill(Infinity);
  const r = Math.ceil(reach / cell);
  points.forEach((p, i) => {
    const cx = Math.round((p.x - x0) / cell);
    const cz = Math.round((p.z - z0) / cell);
    for (let iz = Math.max(0, cz - r); iz <= Math.min(nz - 1, cz + r); iz++) {
      for (let ix = Math.max(0, cx - r); ix <= Math.min(nx - 1, cx + r); ix++) {
        const d2 = (x0 + ix * cell - p.x) ** 2 + (z0 + iz * cell - p.z) ** 2;
        const g = iz * nx + ix;
        if (d2 < nearestD2[g]) {
          nearestD2[g] = d2;
          nearest[g] = i;
        }
      }
    }
  });

  const heights = new Float32Array(nx * nz);
  const flat = ROAD.width / 2 + TERRAIN.shoulder;
  const edgeHeight = cm(ys.reduce((a, b) => a + b, 0) / ys.length);
  const fade = TERRAIN.edgeFade / cell;
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const x = x0 + ix * cell;
      const z = z0 + iz * cell;
      const g = iz * nx + ix;
      const edge = Math.min(ix, iz, nx - 1 - ix, nz - 1 - iz);
      const i = nearest[g];
      const near = round && i >= 0 ? nearestOnRoad(points, ys, i, x, z) : null;
      const land = round ? round(x, z, near) : hills(x, z);
      const h = edgeHeight + (land - edgeHeight) * smoothstep(edge / fade);
      if (i < 0) {
        heights[g] = h;
        continue;
      }
      // Distance to the road line and the road's height there (on the segment next to point i).
      const { distance, y } = near ?? nearestOnRoad(points, ys, i, x, z);
      const base = y - TERRAIN.roadAbove;
      const blend = round ? 5 : Math.max(TERRAIN.minBlend, TERRAIN.slope * Math.abs(h - base));
      if (distance <= flat) heights[g] = base;
      else if (distance < flat + blend) heights[g] = base + (h - base) * smoothstep((distance - flat) / blend);
      else heights[g] = h;
    }
  }

  let min = Infinity;
  let max = -Infinity;
  for (const h of heights) {
    min = Math.min(min, h);
    max = Math.max(max, h);
  }
  const base = Math.floor(min) - 1;
  const step = max - base < 650 ? 0.01 : 0.02;
  const values = new Uint16Array(heights.length);
  heights.forEach((h, i) => (values[i] = Math.min(65535, Math.round((h - base) / step))));
  return { x0, z0, cell, nx, nz, base, step, edgeHeight, heights: Buffer.from(values.buffer).toString('base64') };
}

function nearestOnRoad(points: Point[], ys: number[], i: number, x: number, z: number): { distance: number; y: number; lateral: number } {
  const [p, q] = i > 0 ? [points[i - 1], points[i]] : [points[0], points[1]];
  const lateral = ((q.x - p.x) * (z - q.z) - (q.z - p.z) * (x - q.x)) / Math.hypot(q.x - p.x, q.z - p.z);
  let best = { distance: Math.hypot(points[i].x - x, points[i].z - z), y: ys[i], lateral };
  for (const j of [i - 1, i]) {
    if (j < 0 || j >= points.length - 1) continue;
    const a = points[j];
    const b = points[j + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const u = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    const distance = Math.hypot(a.x + dx * u - x, a.z + dz * u - z);
    if (distance < best.distance) best = { distance, y: ys[j] + (ys[j + 1] - ys[j]) * u, lateral };
  }
  return best;
}

function smoothstep(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

function cm(v: number): number {
  return Math.round(v * 100) / 100 || 0; // never −0, which the stage file can't hold
}

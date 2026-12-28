/**
 * Places the scenery of a stage (docs/look.md, "Scenery"): the field patchwork, hill towns,
 * farms with cypress avenues, cypress groups, olive groves, vineyards, stone walls along the
 * road and guard rails where the land drops away. Everything keeps off the road and apart.
 *
 * Runs in Node only, after the road and terrain are made; the result goes into the stage file.
 */

import { Random } from '../../src/sim/random.ts';
import { FIELD, fieldAt, type SceneryData } from '../../src/sim/scenery.ts';
import { ROAD_DISTANCE_REACH, type Stage } from '../../src/sim/stage.ts';

export const SCENERY = {
  /** Fields: size, how far their centres move, and the share of each kind. Vineyards and olive
   * groves only near the road (`reach`, m), where they can be seen; further out, crops. */
  field: { size: 64, jitter: 0.35, vineyard: 0.12, olives: 0.12, meadow: 0.08, reach: { vineyard: 200, olives: 260 } },
  /** Closest any tree or building comes to the road's centre line, m. */
  clearTrees: 11,
  towns: { count: [1, 2], from: 220, to: 420, apart: 600, radius: 52, houses: 42 },
  farms: { chance: 0.09, max: 12, avenueUpTo: 260 },
  cypressGroups: 220,
  /** Lines of cypresses along the road: stretches per stage, length, distance from the centre line, spacing, m. */
  cypressLines: { count: [3, 5], length: [90, 240], offset: 9.8, spacing: 8.5 },
  /** Single olive trees in the fields beside the road. */
  loneOlives: { count: 160, from: 12, to: 60 },
  olives: { spacing: 8.5, jitter: 1.4, inside: 7 },
  vines: { spacing: 2.8, step: 2, inside: 5, piece: 12 },
  walls: { stretches: [4, 7], length: [50, 180], offset: 2.2 },
  rails: { drop: 2.2, probe: 13, offset: 1.3 },
  /** Keep walls this far from the start and finish lines, m. */
  clearLines: 40,
};

/** Things already placed, as circles, in a coarse grid (fast "is there room here?"). */
class Occupancy {
  readonly #cells = new Map<number, number[]>();
  static readonly CELL = 16;

  #key(ix: number, iz: number): number {
    return (ix + 4096) * 8192 + (iz + 4096);
  }

  free(x: number, z: number, r: number): boolean {
    const C = Occupancy.CELL;
    const ix = Math.floor(x / C);
    const iz = Math.floor(z / C);
    const span = Math.ceil((r + 30) / C);
    for (let a = ix - span; a <= ix + span; a++) {
      for (let b = iz - span; b <= iz + span; b++) {
        const list = this.#cells.get(this.#key(a, b));
        if (!list) continue;
        for (let i = 0; i < list.length; i += 3) if ((list[i] - x) ** 2 + (list[i + 1] - z) ** 2 < (list[i + 2] + r) ** 2) return false;
      }
    }
    return true;
  }

  mark(x: number, z: number, r: number): void {
    const key = this.#key(Math.floor(x / Occupancy.CELL), Math.floor(z / Occupancy.CELL));
    const list = this.#cells.get(key) ?? [];
    list.push(x, z, r);
    this.#cells.set(key, list);
  }
}

/** Rounded (and never -0, which JSON would save as 0). */
export const r1 = (v: number) => Math.round(v * 10) / 10 || 0;
export const r3 = (v: number) => Math.round(v * 1000) / 1000 || 0;

export function placeScenery(stage: Stage, seed: number): SceneryData {
  const random = new Random(seed * 2654435761 + 97);
  const t = stage.data.terrain;
  const width = stage.width;
  const xMax = t.x0 + (t.nx - 1) * t.cell;
  const zMax = t.z0 + (t.nz - 1) * t.cell;
  const height = (x: number, z: number) => stage.terrainHeight(x, z);
  const slope = (x: number, z: number) => Math.hypot(height(x + 2, z) - height(x - 2, z), height(x, z + 2) - height(x, z - 2)) / 4;
  /** Distance to the road, also beyond ROAD_DISTANCE_REACH (slower there). */
  const farDistance = (x: number, z: number) => {
    const near = stage.roadDistance(x, z);
    if (near < ROAD_DISTANCE_REACH - 1) return near;
    let best = Infinity;
    for (let i = 0; i < stage.road.length; i += 5) best = Math.min(best, (stage.road[i].x - x) ** 2 + (stage.road[i].z - z) ** 2);
    return Math.sqrt(best);
  };
  /** Inside the part of the terrain that has real hills (not the levelled edge). */
  const inLand = (x: number, z: number, margin: number) => x > t.x0 + margin && x < xMax - margin && z > t.z0 + margin && z < zMax - margin;
  const occupied = new Occupancy();

  // Fields.
  const F = SCENERY.field;
  const nx = Math.ceil((xMax - t.x0) / F.size);
  const nz = Math.ceil((zMax - t.z0) / F.size);
  const cells: number[] = [];
  for (let i = 0; i < nx * nz; i++) {
    const dx = r1(random.range(-F.jitter, F.jitter) * F.size);
    const dz = r1(random.range(-F.jitter, F.jitter) * F.size);
    const d = farDistance(t.x0 + ((i % nx) + 0.5) * F.size + dx, t.z0 + (Math.floor(i / nx) + 0.5) * F.size + dz);
    const r = random.next();
    let kind = random.int(0, FIELD.crops - 1);
    if (r < F.vineyard) {
      if (d < F.reach.vineyard) kind = FIELD.vineyard;
    } else if (r < F.vineyard + F.olives) {
      if (d < F.reach.olives) kind = FIELD.olives;
    } else if (r < F.vineyard + F.olives + F.meadow) kind = FIELD.meadow;
    cells.push(dx, dz, kind);
  }
  const fields = { x0: t.x0, z0: t.z0, size: F.size, nx, nz, cells };
  const cellCentre = (c: number) => ({
    x: t.x0 + ((c % nx) + 0.5) * F.size + cells[c * 3],
    z: t.z0 + (Math.floor(c / nx) + 0.5) * F.size + cells[c * 3 + 1],
  });

  const buildings: number[] = [];
  const cypresses: number[] = [];
  const olives: number[] = [];
  const vines: number[] = [];

  /** A building with its width along (dx, dz); returns false if there is no room. */
  const building = (x: number, z: number, dx: number, dz: number, w: number, d: number, h: number, colour: number, room = 0.75) => {
    const r = (Math.hypot(w, d) / 2) * room;
    if (!occupied.free(x, z, r) || farDistance(x, z) < SCENERY.clearTrees + r) return false;
    occupied.mark(x, z, r);
    buildings.push(r1(x), r1(z), r3(dx), r3(dz), r1(w), r1(d), r1(h), colour);
    return true;
  };
  const direction = (angle: number) => ({ dx: Math.cos(angle), dz: Math.sin(angle) });
  const cypress = (x: number, z: number) => {
    if (farDistance(x, z) < SCENERY.clearTrees || !occupied.free(x, z, 1.2)) return;
    occupied.mark(x, z, 1.2);
    cypresses.push(r1(x), r1(z), r1(random.range(9, 14)));
  };

  // Hill towns, on the highest land at a distance from the road: seen as silhouettes.
  const T = SCENERY.towns;
  const candidates: { x: number; z: number; y: number }[] = [];
  for (let x = t.x0 + 150; x < xMax - 150; x += 24) {
    for (let z = t.z0 + 150; z < zMax - 150; z += 24) {
      const y = height(x, z);
      if (slope(x, z) > 0.2) continue;
      const d = farDistance(x, z);
      if (d >= T.from && d <= T.to) candidates.push({ x, z, y });
    }
  }
  candidates.sort((a, b) => b.y - a.y);
  const towns: { x: number; z: number }[] = [];
  const townCount = random.int(T.count[0], T.count[1]);
  for (const c of candidates) {
    if (towns.length >= townCount) break;
    if (towns.every((o) => Math.hypot(o.x - c.x, o.z - c.z) > T.apart)) towns.push(c);
  }
  for (const town of towns) {
    const main = random.range(0, Math.PI);
    building(town.x, town.z, Math.cos(main), Math.sin(main), 6, 6, 30, 1, 0.5); // the tower
    for (let k = 0; k < T.houses * 3 && k < 400; k++) {
      const a = random.range(0, 2 * Math.PI);
      const r = T.radius * Math.sqrt(random.next());
      const x = town.x + Math.cos(a) * r;
      const z = town.z + Math.sin(a) * r;
      const turn = main + (random.next() < 0.5 ? 0 : Math.PI / 2) + random.range(-0.15, 0.15);
      const tall = 1 - r / T.radius; // taller towards the middle
      building(x, z, Math.cos(turn), Math.sin(turn), random.range(8, 15), random.range(7, 11), random.range(6, 9) + 5 * tall, random.int(0, 3), 0.7);
    }
    occupied.mark(town.x, town.z, T.radius + 10);
  }

  // Farms: a house, a barn and sometimes a dovecote tower; an avenue of cypresses from the road.
  let farms = 0;
  for (let c = 0; c < nx * nz && farms < SCENERY.farms.max; c++) {
    if (random.next() > SCENERY.farms.chance) continue;
    const { x, z } = cellCentre(c);
    if (!inLand(x, z, 120) || slope(x, z) > 0.18) continue;
    const roadDistance = farDistance(x, z);
    if (roadDistance < 35) continue;
    const { dx, dz } = direction(random.range(0, Math.PI * 2));
    if (!building(x, z, dx, dz, random.range(14, 18), random.range(9, 11), 8.5, random.int(0, 3))) continue;
    farms++;
    // The barn beside the house, the tower at its corner.
    const bx = x - dz * 11 + dx * 3;
    const bz = z + dx * 11 + dz * 3;
    building(bx, bz, dx, dz, random.range(8, 11), 7, 5, random.int(0, 3), 0.6);
    if (random.next() < 0.4) building(x + dx * 10 + dz * 4, z + dz * 10 - dx * 4, dx, dz, 4.5, 4.5, 13, random.int(0, 3), 0.5);
    // Cypress avenue from the nearest road point to the house.
    if (roadDistance > SCENERY.farms.avenueUpTo) continue;
    const p = stage.project(x, z);
    const ax = x - p.position.x;
    const az = z - p.position.z;
    const len = Math.hypot(ax, az);
    const ux = ax / len;
    const uz = az / len;
    for (let d = width / 2 + 9; d < len - 14; d += 9) {
      for (const side of [-1, 1]) cypress(p.position.x + ux * d - uz * side * 4, p.position.z + uz * d + ux * side * 4);
    }
    // Keep the lane itself clear.
    for (let d = 0; d < len; d += 6) occupied.mark(p.position.x + ux * d, p.position.z + uz * d, 2.5);
  }

  // Cypress groups, mostly along field boundaries (where hedgerows are).
  for (let g = 0; g < SCENERY.cypressGroups; g++) {
    // Somewhere beside a random point of the road, up to 350 m away.
    const i = random.int(0, stage.road.length - 1);
    // Mostly near the road (squared: more small numbers), where they can be seen.
    const off = (14 + 336 * random.next() ** 2) * (random.next() < 0.5 ? -1 : 1);
    const x = stage.road[i].x - stage.directions[i].z * off;
    const z = stage.road[i].z + stage.directions[i].x * off;
    if (!inLand(x, z, 40)) continue;
    if (fieldAt(fields, x, z).edge > 8 && random.next() < 0.7) continue;
    const { dx, dz } = direction(random.range(0, Math.PI * 2));
    const n = random.int(1, 4);
    for (let k = 0; k < n; k++) cypress(x + dx * k * 3.6, z + dz * k * 3.6);
  }

  // Lines of cypresses along stretches of the road.
  const L = SCENERY.cypressLines;
  const spacing0 = stage.data.road.spacing;
  const lines = random.int(L.count[0], L.count[1]);
  for (let n = 0; n < lines; n++) {
    const length = random.range(L.length[0], L.length[1]);
    const from = random.int(Math.round(SCENERY.clearLines / spacing0), Math.max(0, stage.road.length - 1 - Math.round((length + SCENERY.clearLines) / spacing0)));
    const side = random.next() < 0.5 ? -1 : 1;
    for (let a = from; a < from + length / spacing0; a += Math.round(L.spacing / spacing0)) {
      const p = stage.road[a];
      const d = stage.directions[a];
      const x = p.x - d.z * side * L.offset;
      const z = p.z + d.x * side * L.offset;
      if (stage.roadDistance(x, z) < L.offset - 0.3 || !occupied.free(x, z, 1.2)) continue;
      occupied.mark(x, z, 1.2);
      cypresses.push(r1(x), r1(z), r1(random.range(10, 14)));
    }
  }

  // Single olive trees beside the road.
  const LO = SCENERY.loneOlives;
  for (let n = 0; n < LO.count; n++) {
    const i = random.int(0, stage.road.length - 1);
    const off = random.range(LO.from, LO.to) * (random.next() < 0.5 ? -1 : 1);
    const x = stage.road[i].x - stage.directions[i].z * off;
    const z = stage.road[i].z + stage.directions[i].x * off;
    if (!inLand(x, z, 20) || stage.roadDistance(x, z) < SCENERY.clearTrees || !occupied.free(x, z, 3)) continue;
    if (fieldAt(fields, x, z).kind === FIELD.vineyard) continue;
    occupied.mark(x, z, 3);
    olives.push(r1(x), r1(z), r1(random.range(0, 2 * Math.PI)), Math.round(random.range(0.9, 1.3) * 100) / 100);
  }

  // Olive groves: loose rows over the olive fields.
  const O = SCENERY.olives;
  for (let c = 0; c < nx * nz; c++) {
    if (cells[c * 3 + 2] !== FIELD.olives) continue;
    const centre = cellCentre(c);
    const { dx, dz } = direction(random.range(0, Math.PI));
    for (let a = -F.size; a <= F.size; a += O.spacing) {
      for (let b = -F.size; b <= F.size; b += O.spacing) {
        const x = centre.x + dx * a - dz * b + random.range(-O.jitter, O.jitter);
        const z = centre.z + dz * a + dx * b + random.range(-O.jitter, O.jitter);
        const f = fieldAt(fields, x, z);
        if (f.cell !== c || f.edge < O.inside || !inLand(x, z, 20) || slope(x, z) > 0.45) continue;
        if (stage.roadDistance(x, z) < SCENERY.clearTrees || !occupied.free(x, z, 2.5)) continue;
        occupied.mark(x, z, 2.5);
        olives.push(r1(x), r1(z), r1(random.range(0, 2 * Math.PI)), Math.round(random.range(0.8, 1.2) * 100) / 100);
      }
    }
  }

  // Vineyards: straight rows over the vineyard fields, in pieces short enough to follow the ground.
  const V = SCENERY.vines;
  for (let c = 0; c < nx * nz; c++) {
    if (cells[c * 3 + 2] !== FIELD.vineyard) continue;
    const centre = cellCentre(c);
    const { dx, dz } = direction(random.range(0, Math.PI));
    for (let b = -F.size; b <= F.size; b += V.spacing) {
      let run: { x: number; z: number }[] = [];
      const flush = () => {
        for (let k = 0; k + 1 < run.length; k += V.piece / V.step) {
          const end = run[Math.min(run.length - 1, k + V.piece / V.step)];
          vines.push(r1(run[k].x), r1(run[k].z), r1(end.x), r1(end.z));
        }
        for (const p of run) occupied.mark(p.x, p.z, 1);
        run = [];
      };
      for (let a = -F.size; a <= F.size; a += V.step) {
        const x = centre.x + dx * a - dz * b;
        const z = centre.z + dz * a + dx * b;
        const f = fieldAt(fields, x, z);
        const ok = f.cell === c && f.edge > V.inside && inLand(x, z, 20) && slope(x, z) < 0.5 && stage.roadDistance(x, z) > 12 && occupied.free(x, z, 0.8);
        if (ok) run.push({ x, z });
        else flush();
      }
      flush();
    }
  }

  const { rails, hasRail } = guardRails(stage);

  // Stone walls along some stretches.
  const points = stage.road;
  const W = SCENERY.walls;
  const walls: number[] = [];
  const spacing = stage.data.road.spacing;
  const nearLine = (i: number) => [stage.data.start, stage.data.checkpoints.at(-1)!].some((s) => Math.abs(i * spacing - s) < SCENERY.clearLines);
  const stretches = random.int(W.stretches[0], W.stretches[1]);
  for (let n = 0; n < stretches; n++) {
    const length = random.range(W.length[0], W.length[1]);
    const from = random.int(0, Math.max(0, points.length - 1 - Math.round(length / spacing)));
    const side = random.next() < 0.5 ? -1 : 1;
    const marks = hasRail[side < 0 ? 0 : 1];
    for (let a = from; a < from + length / spacing && a + 2 < points.length; a += 2) {
      if (marks[a] || marks[a + 2] || nearLine(a) || nearLine(a + 2)) continue;
      const p = beside(stage, a, side, W.offset);
      const q = beside(stage, a + 2, side, W.offset);
      // Not where another part of the road comes close (tight bends).
      if (stage.roadDistance(p.x, p.z) < width / 2 + W.offset - 0.3 || stage.roadDistance(q.x, q.z) < width / 2 + W.offset - 0.3) continue;
      walls.push(r1(p.x), r1(p.z), r1(q.x), r1(q.z));
    }
  }

  return { fields, cypresses, olives, vines, buildings, walls, rails };
}

/** The place `offset` m out from the road's edge at road point i (side: 1 right, -1 left). */
function beside(stage: Stage, i: number, side: number, offset: number): { x: number; z: number } {
  const off = stage.width / 2 + offset;
  return { x: stage.road[i].x - stage.directions[i].z * side * off, z: stage.road[i].z + stage.directions[i].x * side * off };
}

/** Guard rails where the land drops away beside the road; `hasRail`: which road points have one, left and right. */
export function guardRails(stage: Stage): { rails: number[]; hasRail: Uint8Array[] } {
  const points = stage.road;
  const R = SCENERY.rails;
  const railAt = (i: number, side: number) => {
    const p = beside(stage, i, side, R.probe);
    return points[i].y - stage.terrainHeight(p.x, p.z) > R.drop;
  };
  const rails: number[] = [];
  const hasRail = [new Uint8Array(points.length), new Uint8Array(points.length)];
  for (const [k, side] of [-1, 1].entries()) {
    const marks = hasRail[k];
    for (let i = 0; i < points.length; i++) if (railAt(i, side)) for (let j = Math.max(0, i - 3); j <= Math.min(points.length - 1, i + 3); j++) marks[j] = 1;
    for (let i = 0; i < points.length; ) {
      if (!marks[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < points.length && marks[j + 1]) j++;
      if ((j - i) * stage.data.road.spacing >= 16) {
        for (let a = i; a < j; a += 2) {
          const p = beside(stage, a, side, R.offset);
          const q = beside(stage, Math.min(j, a + 2), side, R.offset);
          rails.push(r1(p.x), r1(p.z), r1(q.x), r1(q.z));
        }
      } else marks.fill(0, i, j + 1);
      i = j + 1;
    }
  }
  return { rails, hasRail };
}

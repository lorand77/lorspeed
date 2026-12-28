/**
 * The rocks of Arches: fins (tall thin walls of sandstone with rounded tops), some with an
 * opening worn through them (an arch, sometimes over the road), and balanced rocks.
 *
 * Each is a "distance function": for any point it says how far outside the rock that is, m
 * (negative inside). An opening is one shape taken away from another, which a turned outline like
 * a butte's (buttes.ts) can't do. `surface` then finds where the distance is 0 and covers it with
 * triangles ("surface nets"): coarsely for the physics, finely for the drawing.
 *
 * Only + − × ÷ and square roots: the same numbers in every browser.
 */

import { fbm, noise, smooth } from './buttes.ts';

/**
 * Per fin: [x0, z0, x1, z1, height, half, seed, at, wide, high, up]. It runs from (x0, z0) to
 * (x1, z1), about 2 × `half` thick; its opening (none if `wide` is 0) is an ellipse with its
 * middle `at` m along it and `up` m above the ground there, reaching `wide` m to each side and `high` m up.
 */
export const FIN_STRIDE = 11;
export type Fin = { x0: number; z0: number; x1: number; z1: number; height: number; half: number; seed: number; at: number; wide: number; high: number; up: number };
/** Per balanced rock: [x, z, size, seed]; size 1 is about 22 m tall. */
export const BALANCED_STRIDE = 4;
export type Balanced = { x: number; z: number; size: number; seed: number };

type HeightAt = (x: number, z: number) => number;
export type Mesh = { vertices: Float32Array; indices: Uint32Array };

export function finsOf(list: readonly number[] | undefined): Fin[] {
  const out: Fin[] = [];
  for (let i = 0; i < (list?.length ?? 0); i += FIN_STRIDE) {
    const [x0, z0, x1, z1, height, half, seed, at, wide, high, up] = list!.slice(i, i + FIN_STRIDE);
    out.push({ x0, z0, x1, z1, height, half, seed, at, wide, high, up });
  }
  return out;
}

export function balancedOf(list: readonly number[] | undefined): Balanced[] {
  const out: Balanced[] = [];
  for (let i = 0; i < (list?.length ?? 0); i += BALANCED_STRIDE) {
    const [x, z, size, seed] = list!.slice(i, i + BALANCED_STRIDE);
    out.push({ x, z, size, seed });
  }
  return out;
}

/**
 * A rock in its own axes: u along it, y up from its foot, v across. `distance` is its shape;
 * `rough` adds the weathering of its surface. The box holds all of it.
 */
export type Rock = {
  x: number;
  z: number;
  /** The direction of its u axis. */
  dx: number;
  dz: number;
  /** The height its foot stands at (its y = 0). */
  base: number;
  min: [number, number, number];
  max: [number, number, number];
  distance(u: number, y: number, v: number): number;
  rough(u: number, y: number, v: number): number;
};

/** From a point to a fin's middle line, m. */
export function toFin(f: Fin, x: number, z: number): number {
  const dx = f.x1 - f.x0;
  const dz = f.z1 - f.z0;
  const k = Math.min(1, Math.max(0, ((x - f.x0) * dx + (z - f.z0) * dz) / (dx * dx + dz * dz)));
  return Math.sqrt((f.x0 + dx * k - x) ** 2 + (f.z0 + dz * k - z) ** 2);
}

/** How far below the lowest ground under it a rock's foot is, m. */
const FOOTING = 3;

export function finRock(f: Fin, heightAt: HeightAt): Rock {
  const long = Math.sqrt((f.x1 - f.x0) ** 2 + (f.z1 - f.z0) ** 2);
  const dx = (f.x1 - f.x0) / long;
  const dz = (f.z1 - f.z0) / long;
  const { height: h, half: w, seed } = f;
  let base = Infinity;
  for (let k = 0; k <= 12; k++) for (const v of [-w, 0, w]) base = Math.min(base, heightAt(f.x0 + (dx * long * k) / 12 - dz * v, f.z0 + (dz * long * k) / 12 + dx * v));
  base -= FOOTING;
  const middle = f.wide > 0 ? heightAt(f.x0 + dx * f.at, f.z0 + dz * f.at) + f.up - base : 0;
  const least = Math.min(f.wide, f.high);

  // Worked out once along the fin: lower towards both ends, uneven along the top, uneven thickness, never quite straight.
  const tops = table(long, (u) => h * (1 + 0.22 * fbm(u * 0.045, 3, seed, 3)) - h * 0.35 * (1 - smooth(0, long * 0.16, u) * (1 - smooth(long * 0.84, long, u))));
  const thicks = table(long, (u) => w * (1 + 0.3 * noise(u * 0.07, 7, seed)));
  const bends = table(long, (u) => w * 0.7 * noise(u * 0.022, 5, seed));
  const distance = (u: number, y: number, v: number): number => {
    const top = tops(u);
    const thick = thicks(u) * (1 + 0.35 * (1 - smooth(0, h * 0.5, y))); // thicker at the foot
    const across = v - bends(u);
    const beyond = Math.max(Math.abs(u - long / 2) - (long / 2 - thick), 0);
    const above = Math.max(y - (top - thick * 0.8), 0);
    const wall = Math.sqrt(beyond * beyond + above * above + across * across) - thick;
    if (f.wide === 0) return wall;
    const a = (u - f.at) / f.wide;
    const b = (y - middle) / f.high;
    return without(wall, (Math.sqrt(a * a + b * b) - 1) * least, 3.2);
  };
  // Deep cracks from top to bottom in the plain walls; an arch is worn smoother.
  const rough = f.wide > 0
    ? (u: number, y: number, v: number) => 1.15 * weather(u, y + seed, v)
    : (u: number, y: number, v: number) => {
        const crack = ridge(u / 13, seed, v / 40);
        return 1.7 * weather(u * 0.6, y * 0.6 + seed, v * 0.6) + 2.4 * (crack * crack * crack * crack * crack * crack - 0.2);
      };
  const reach = w * 2.6 + 4;
  return { x: f.x0, z: f.z0, dx, dz, base, min: [-6, -1, -reach], max: [long + 6, h * 1.16 + 5, reach], distance, rough };
}

export function balancedRock(b: Balanced, heightAt: HeightAt): Rock {
  const k = b.size;
  let base = heightAt(b.x, b.z);
  for (const [x, z] of [[5, 0], [-5, 0], [0, 5], [0, -5]]) base = Math.min(base, heightAt(b.x + x * k, b.z + z * k));
  base -= FOOTING;
  const lean = 0.7 * noise(b.seed * 0.37, 1.5, 2.5);
  // Measured in a rock of size 1, whose ground is at 0.
  const distance = (u: number, y: number, v: number): number => {
    const x = u / k;
    const h = (y - FOOTING) / k;
    const z = v / k;
    const up = smooth(-1, 12.4, h);
    const out = Math.sqrt(x * x + z * z);
    const foot = Math.max(out - (5.4 - 3.7 * 0.5 * (up + Math.sqrt(up))), h - 12.6);
    const sx = (x - lean) / 4.3;
    const sy = (h - 16.8) / 4.9;
    const sz = z / 3.7;
    return Math.min(foot, (Math.sqrt(sx * sx + sy * sy + sz * sz) - 1) * 3.7) * k;
  };
  const rough = (u: number, y: number, v: number) => 0.72 * weather(u, y + b.seed * 3, v);
  return { x: b.x, z: b.z, dx: 1, dz: 0, base, min: [-10 * k, -1, -10 * k], max: [10 * k, 26 * k + FOOTING, 10 * k], distance, rough };
}

/** `f` between −10 and `long` + 10, from values worked out every metre. */
function table(long: number, f: (u: number) => number): (u: number) => number {
  const values = new Float64Array(Math.ceil(long) + 22);
  for (let i = 0; i < values.length; i++) values[i] = f(i - 10);
  return (u) => {
    const at = Math.min(values.length - 1.001, Math.max(0, u + 10));
    const i = Math.floor(at);
    return values[i] + (values[i + 1] - values[i]) * (at - i);
  };
}

/** `a` with `b` taken out of it, the edge between them rounded over about `soft` m. */
function without(a: number, b: number, soft: number): number {
  const d = Math.max(soft - Math.abs(a + b), 0) / soft;
  return Math.max(a, -b) + d * d * soft * 0.25;
}

const ridge = (x: number, y: number, z: number) => 1 - Math.abs(noise(x, y, z));

/** Sandstone's surface, m: rounded lumps, and layers that stand out a little. */
function weather(x: number, y: number, z: number): number {
  return 0.9 * fbm(x * 0.09, y * 0.12, z * 0.09, 3) + 0.34 * noise(x * 0.03, y * 0.85, z * 0.03) + 0.16 * noise(x * 0.05, y * 2.2 + 9, z * 0.05) + 0.25 * fbm(x * 0.5, y * 0.6, z * 0.5, 2);
}

/** Samples are taken in blocks of this many a side; a block well away from the surface needs only one. */
const BLOCK = 5;
/** How much the weathering can move the surface, m. */
const ROUGHEST = 3.5;

/** A rock as triangles in the world, about `cell` m each. */
export function rockMesh(rock: Rock, cell: number): Mesh {
  const { min, max, distance, rough } = rock;
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const field = new Float32Array(nx * ny * nz);
  const reach = (BLOCK * cell * 1.74) / 2;
  for (let k0 = 0; k0 < nz; k0 += BLOCK) for (let j0 = 0; j0 < ny; j0 += BLOCK) for (let i0 = 0; i0 < nx; i0 += BLOCK) {
    const half = ((BLOCK - 1) / 2) * cell;
    const middle = distance(min[0] + i0 * cell + half, min[1] + j0 * cell + half, min[2] + k0 * cell + half);
    const far = Math.abs(middle) > reach * 1.3 + ROUGHEST;
    for (let k = k0; k < Math.min(nz, k0 + BLOCK); k++) for (let j = j0; j < Math.min(ny, j0 + BLOCK); j++) for (let i = i0; i < Math.min(nx, i0 + BLOCK); i++) {
      const u = min[0] + i * cell;
      const y = min[1] + j * cell;
      const v = min[2] + k * cell;
      let away = far ? middle : distance(u, y, v);
      if (Math.abs(away) < ROUGHEST) away += rough(u, y, v);
      field[i + nx * (j + ny * k)] = away;
    }
  }

  // One vertex in every cell the surface passes through, at the average of where it crosses the cell's edges.
  const id = new Int32Array(field.length).fill(-1);
  const vertices: number[] = [];
  const corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const d = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const at = i + nx * (j + ny * k);
    let inside = 0;
    for (let c = 0; c < 8; c++) if ((d[c] = field[at + corner[c]]) <= 0) inside++;
    if (inside === 0 || inside === 8) continue;
    let [x, y, z, crossings] = [0, 0, 0, 0];
    for (const [a, b] of EDGES) {
      if (d[a] <= 0 === d[b] <= 0) continue;
      const t = d[a] / (d[a] - d[b]);
      x += (a & 1) + ((b & 1) - (a & 1)) * t;
      y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      z += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
      crossings++;
    }
    id[at] = vertices.length / 3;
    const u = min[0] + (i + x / crossings) * cell;
    const v = min[2] + (k + z / crossings) * cell;
    vertices.push(rock.x + u * rock.dx - v * rock.dz, rock.base + min[1] + (j + y / crossings) * cell, rock.z + u * rock.dz + v * rock.dx);
  }

  // Two triangles across every grid line that goes from outside to inside.
  const indices: number[] = [];
  const quad = (a: number, b: number, c: number, e: number, turned: boolean) => {
    if (a < 0 || b < 0 || c < 0 || e < 0) return;
    if (turned) indices.push(a, c, b, a, e, c);
    else indices.push(a, b, c, a, c, e);
  };
  const layer = nx * ny;
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const at = i + nx * (j + ny * k);
    const inside = field[at] <= 0;
    if (inside !== field[at + 1] <= 0) quad(id[at - nx - layer], id[at - layer], id[at], id[at - nx], !inside);
    if (inside !== field[at + nx] <= 0) quad(id[at - 1 - layer], id[at - 1], id[at], id[at - layer], !inside);
    if (inside !== field[at + layer] <= 0) quad(id[at - 1 - nx], id[at - nx], id[at], id[at - 1], !inside);
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const;

/**
 * How much of the sun a rock takes from a point on the ground, 0..1: a step along the ray towards
 * the sun as long as the distance to the rock can't miss it ("sphere tracing"). A ray that only
 * just passes is partly shaded: the soft edge.
 */
export function rockShade(rock: Rock, sun: { x: number; y: number; z: number }, x: number, y: number, z: number): number {
  const l = Math.sqrt(sun.x * sun.x + sun.y * sun.y + sun.z * sun.z);
  const [sx, sy, sz] = [sun.x / l, sun.y / l, sun.z / l];
  const su = sx * rock.dx + sz * rock.dz;
  const sv = -sx * rock.dz + sz * rock.dx;
  const u = (x - rock.x) * rock.dx + (z - rock.z) * rock.dz;
  const v = -(x - rock.x) * rock.dz + (z - rock.z) * rock.dx;
  const h = y - rock.base;
  // The part of the ray inside the rock's box.
  let from = 0;
  let to = Infinity;
  for (const [p, s, low, high] of [[u, su, rock.min[0], rock.max[0]], [h, sy, rock.min[1], rock.max[1]], [v, sv, rock.min[2], rock.max[2]]]) {
    if (Math.abs(s) < 1e-6) {
      if (p < low || p > high) return 0;
      continue;
    }
    const a = (low - p) / s;
    const b = (high - p) / s;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  }
  let light = 1;
  for (let t = from, steps = 0; t < to && steps < 60; steps++) {
    const d = rock.distance(u + su * t, h + sy * t, v + sv * t);
    const soft = 0.8 + t * 0.012;
    light = Math.min(light, 0.5 + d / (2 * soft));
    if (light <= 0) return 1;
    t += Math.max(0.6, d * 0.85);
  }
  return 1 - light;
}

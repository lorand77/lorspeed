/**
 * Buttes: the flat-topped red towers of Monument Valley, and the thin spires beside them. A butte
 * is a turned shape: a slope of fallen rock (the talus) at its foot, then a sheer cliff with
 * cracks and ledges, and a flat top. One function gives its surface; the physics samples it
 * coarsely and the drawing finely, so what you see is what you hit.
 *
 * Only + − × ÷ and square roots (no sin or cos): the same numbers in every browser.
 */

/** [x, z, dx, dz, rx, rz, height, kind, seed] per butte: (dx, dz) is the direction of its x axis, rx and rz half its size there. */
export const BUTTE_STRIDE = 9;
export type Butte = { x: number; z: number; dx: number; dz: number; rx: number; rz: number; height: number; kind: number; seed: number };

/** talus: the slope's share of the height; spread: its foot's size ÷ the cliff's; taper: how much narrower the top is. */
export const BUTTE_KINDS = [
  { name: 'butte', talus: 0.38, spread: 2.2, taper: 0.1, square: true },
  { name: 'spire', talus: 0.5, spread: 3.5, taper: 0.32, square: false },
  { name: 'mesa', talus: 0.38, spread: 1.65, taper: 0.08, square: true },
] as const;

/** The cliff steps back twice on its way up: [share of the cliff's height, share of the radius]. */
const STEPS = [[0.62, 0.05], [0.86, 0.06]] as const;
/** Where along the outline from foot to top centre (0..1) the talus and the cliff end. */
const TALUS_END = 0.4;
const CLIFF_END = 0.9;

export function buttesOf(list: readonly number[] | undefined): Butte[] {
  const out: Butte[] = [];
  for (let i = 0; i < (list?.length ?? 0); i += BUTTE_STRIDE) {
    const [x, z, dx, dz, rx, rz, height, kind, seed] = list!.slice(i, i + BUTTE_STRIDE);
    out.push({ x, z, dx, dz, rx, rz, height, kind, seed });
  }
  return out;
}

/** How far its foot reaches from its middle, about, m. */
export const footOf = (b: Butte): number => Math.max(b.rx, b.rz) * BUTTE_KINDS[b.kind].spread * 1.12;

/** The height it stands at: the lowest ground round its foot, so no gap shows on a slope. */
export function butteBase(b: Butte, heightAt: (x: number, z: number) => number): number {
  let low = heightAt(b.x, b.z);
  const r = footOf(b);
  for (const [c, s] of circle(16)) low = Math.min(low, heightAt(b.x + c * r, b.z + s * r), heightAt(b.x + c * r * 0.7, b.z + s * r * 0.7));
  return low - 1;
}

/** `count` points (a power of two, at least 4) round a circle of radius 1. */
export function circle(count: number): [number, number][] {
  let points: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  while (points.length < count) {
    const next: [number, number][] = [];
    points.forEach(([c, s], i) => {
      const [c2, s2] = points[(i + 1) % points.length];
      const l = Math.sqrt((c + c2) ** 2 + (s + s2) ** 2);
      next.push([c, s], [(c + c2) / l, (s + s2) / l]);
    });
    points = next;
  }
  return points;
}

/**
 * The surface at `t` (0 at the foot, 1 at the middle of the top) in the direction (c, s) of its own axes:
 * how far out along x and z, and how high above its base, m.
 */
export function buttePoint(b: Butte, t: number, c: number, s: number): [number, number, number] {
  const { talus, spread, taper, square } = BUTTE_KINDS[b.kind];
  const n = b.seed;
  const h = b.height;
  // A rounded rectangle for the big ones, uneven all round.
  let r = (square ? 1 / Math.sqrt(Math.sqrt(c * c * c * c + s * s * s * s)) : 1) * (1 + 0.24 * fbm(c * 1.7 + n, s * 1.7, n * 3.1, 4));
  let y: number;
  if (t < TALUS_END) {
    const k = t / TALUS_END;
    y = k * talus * h;
    // Steeper towards the cliff, with gullies running down.
    r += (1 - k) * Math.sqrt(1 - k) * (spread - 1);
    r += (ridge(c * 7 + n, k * 0.8, s * 7) * 0.13 + ridge(c * 17, k * 1.5, s * 17 + n) * 0.05) * 4 * k * (1 - k) * (spread - 1);
  } else if (t < CLIFF_END) {
    const k = (t - TALUS_END) / (CLIFF_END - TALUS_END);
    y = (talus + (1 - talus) * k) * h;
    r *= 1 - taper * k;
    for (const [at, cut] of STEPS) r -= cut * smooth(at - 0.012, at + 0.012, k);
    // Cracks and pillars from top to bottom, thin ledges across.
    const f = 0.6 * ridge(c * 9 + n, (y / h) * 0.6, s * 9) ** 2 + 0.4 * ridge(c * 24, (y / h) * 1.5, s * 24 + n) ** 2;
    r += 0.07 * (f - 0.5) + 0.012 * noise(y * 0.35, n + c * 2, s * 2) + 0.02 * fbm(c * 30, y * 0.08, s * 30, 3);
  } else {
    const k = (t - CLIFF_END) / (1 - CLIFF_END);
    r = (r * (1 - taper) - STEPS[0][1] - STEPS[1][1]) * (1 - k);
    y = h * (1 + 0.018 * k * (2 - k) + 0.012 * fbm(c * r * 6, n, s * r * 6, 3) * Math.min(1, k * 5));
  }
  return [r * b.rx, r * b.rz, y];
}

/** The butte as triangles in the world, standing at height `base`: `rows` rings of `around` points. Also each vertex's `t`. */
export function butteMesh(b: Butte, base: number, rows: number, around: number): { vertices: Float32Array; indices: Uint32Array; ts: Float32Array } {
  const ring = circle(around);
  const n = ring.length;
  const vertices = new Float32Array((rows * n + 1) * 3);
  const ts = new Float32Array(rows * n + 1);
  for (let j = 0; j < rows; j++) {
    const t = j / rows;
    ring.forEach(([c, s], i) => {
      const [ox, oz, y] = buttePoint(b, t, c, s);
      const lx = c * ox;
      const lz = s * oz;
      vertices.set([b.x + lx * b.dx - lz * b.dz, base + y, b.z + lx * b.dz + lz * b.dx], (j * n + i) * 3);
      ts[j * n + i] = t;
    });
  }
  vertices.set([b.x, base + buttePoint(b, 1, 1, 0)[2], b.z], rows * n * 3);
  ts[rows * n] = 1;
  const indices = new Uint32Array(((rows - 1) * 2 + 1) * n * 3);
  let k = 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * n + i;
      const next = j * n + ((i + 1) % n);
      if (j === rows - 1) indices.set([a, rows * n, next], k);
      else {
        indices.set([a, a + n, next, next, a + n, next + n], k);
        k += 3;
      }
      k += 3;
    }
  }
  return { vertices, indices, ts };
}

/** A whole-number grid point's own random value, −1..1. */
function hash(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 873357470);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}

const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Smooth random values in space, −1..1. */
export function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const u = ease(x - ix);
  const v = ease(y - iy);
  const w = ease(z - iz);
  const near = layer(ix, iy, iz, u, v);
  return near + (layer(ix, iy, iz + 1, u, v) - near) * w;
}

function layer(ix: number, iy: number, iz: number, u: number, v: number): number {
  const a = hash(ix, iy, iz);
  const c = hash(ix, iy + 1, iz);
  const low = a + (hash(ix + 1, iy, iz) - a) * u;
  const high = c + (hash(ix + 1, iy + 1, iz) - c) * u;
  return low + (high - low) * v;
}

/** Several sizes of noise on top of each other, each half as strong as the one before. */
export function fbm(x: number, y: number, z: number, octaves: number): number {
  let sum = 0;
  let strength = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += strength * noise(x, y, z);
    x = x * 2.03 + 11.3;
    y = y * 2.03 + 5.1;
    z = z * 2.03 + 7.7;
    strength /= 2;
  }
  return sum;
}

/** Sharp crests, 0..1 (1 on a crest). */
const ridge = (x: number, y: number, z: number) => 1 - Math.abs(noise(x, y, z));

/** 0 below a, 1 above b, eased in between. */
export function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Rock shapes made by code: noise, mesas and spires (a turned outline), and shapes from a
// "distance function" (fins, arches, balanced rocks), turned into triangles by surface nets.
import * as THREE from 'three';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (x, y, z) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
};
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
/** Smooth random values, about −1..1. */
export function noise(x, y = 0, z = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const u = fade(x - ix), v = fade(y - iy), w = fade(z - iz);
  const l = (a, b, t) => a + (b - a) * t;
  const p = (dz) => l(l(hash(ix, iy, iz + dz), hash(ix + 1, iy, iz + dz), u), l(hash(ix, iy + 1, iz + dz), hash(ix + 1, iy + 1, iz + dz), u), v);
  return l(p(0), p(1), w);
}
export function fbm(x, y = 0, z = 0, octaves = 4) {
  let s = 0, a = 0.5;
  for (let i = 0; i < octaves; i++) { s += a * noise(x, y, z); x = x * 2.03 + 11.3; y = y * 2.03 + 5.1; z = z * 2.03 + 7.7; a *= 0.5; }
  return s;
}
/** Sharp ridges, 0..1 (1 on a ridge). */
export const ridge = (x, y = 0, z = 0) => 1 - Math.abs(noise(x, y, z));
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;

/** Rows of rings, bottom to top, closed at the top. `at(row, angle)` gives [radius along x, along z, height]. */
function rings(rows, around, at) {
  const pos = [], index = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= around; i++) {
    const a = ((i % around) / around) * Math.PI * 2;
    const [rx, rz, y] = at(j / rows, a, j);
    pos.push(Math.cos(a) * rx, y, Math.sin(a) * rz);
  }
  const w = around + 1;
  for (let j = 0; j < rows; j++) for (let i = 0; i < around; i++) {
    const a = j * w + i;
    index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // The ring's first and last points are the same place: the same normal, or a seam shows.
  const n = g.attributes.normal;
  for (let j = 0; j <= rows; j++) {
    const a = j * w, b = a + around;
    const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
    n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z);
  }
  return g;
}

/**
 * A butte or mesa: a skirt of fallen rock (talus) up to `talus` of the height, then sheer cliffs
 * in a few steps, and a flat top. rx, rz: half its size at the cliffs' foot.
 */
export function mesa({ rx, rz, h, talus = 0.38, spread = 1.9, steps = [[0.62, 0.05], [0.86, 0.06]], taper = 0.1, seed = 1, flute = 0.07, wobble = 0.22, rows = 150, around = 420, square = 3 }) {
  const side = Math.min(rx, rz);
  return rings(rows, around, (t, a) => {
    const c = Math.cos(a), s = Math.sin(a);
    // Rounded rectangle rather than an ellipse, then uneven.
    const box = (Math.abs(c) ** square + Math.abs(s) ** square) ** (-1 / square);
    let r = box * (1 + wobble * fbm(c * 1.7 + seed, s * 1.7, seed * 3.1, 4));
    let y;
    if (t < 0.4) {
      const k = t / 0.4;
      y = k * talus * h;
      // Concave slope with gullies running down it.
      const out = (1 - k) ** 1.45 * (spread - 1);
      const gully = ridge(c * 7 + seed, k * 0.8, s * 7) * 0.13 + ridge(c * 17, k * 1.5, s * 17 + seed) * 0.05;
      r += out * (rx / side > 2 ? 0.7 : 1) + gully * Math.sin(Math.PI * Math.min(1, k * 1.05)) * (spread - 1);
    } else if (t < 0.9) {
      const k = (t - 0.4) / 0.5;
      y = (talus + (1 - talus) * k) * h;
      r *= 1 - taper * k;
      for (const [at, cut] of steps) r -= cut * smooth(at - 0.012, at + 0.012, k);
      // Vertical cracks and pillars, and thin ledges.
      const f = ridge(c * 9 + seed, y / h * 0.6, s * 9) ** 2 * 0.6 + ridge(c * 24, y / h * 1.5, s * 24 + seed) ** 2 * 0.4;
      r += flute * (f - 0.5) + 0.012 * noise(y * 0.35, seed, a * 2) + 0.02 * fbm(c * 30, y * 0.08, s * 30, 3);
    } else {
      const k = (t - 0.9) / 0.1;
      const cut = steps.reduce((v, [, d]) => v + d, 0);
      r = (r * (1 - taper) - cut) * (1 - k);
      y = h * (1 + 0.018 * Math.sin((k * Math.PI) / 2)) + h * 0.012 * fbm(c * r * 6, seed, s * r * 6, 3) * Math.min(1, k * 5);
    }
    return [r * rx, r * rz, y];
  });
}

/** A hoodoo: a spire of soft rock, bulging where a layer is harder, often with a cap. 1 m tall. */
export function hoodoo(seed, { cap = 0.6, rows = 54, around = 16, width = 0.12 } = {}) {
  const lean = [noise(seed, 3) * 0.05, noise(seed, 9) * 0.05];
  const g = rings(rows, around, (t, a) => {
    const c = Math.cos(a), s = Math.sin(a);
    if (t > 0.96) return [width * 0.35 * (1 - t) / 0.04, width * 0.35 * (1 - t) / 0.04, 0.99 + (t - 0.96) * 0.4];
    let r = mix(1.75, 0.55, t ** 0.55);
    r *= 1 + 0.2 * noise(t * 13 + seed * 7, seed) + 0.13 * noise(t * 37, seed * 3);
    r += cap * smooth(0.83, 0.87, t) * (1 - smooth(0.93, 0.965, t)) * 0.5;
    r *= 1 + 0.4 * noise(c * 1.5 + seed, t * 2.2, s * 1.5) + 0.26 * noise(c * 3.6, t * 3, s * 3.6 + seed);
    return [r * width, r * width, t];
  });
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + lean[0] * p.getY(i), p.getY(i), p.getZ(i) + lean[1] * p.getY(i));
  g.computeVertexNormals();
  return g;
}

/** Triangles for the surface where `f(x, y, z)` (metres outside the rock; negative inside) is 0. */
export function surface(f, min, max, cell) {
  const n = [0, 1, 2].map((k) => Math.ceil((max[k] - min[k]) / cell) + 1);
  const at = (i, j, k) => i + n[0] * (j + n[1] * k);
  const v = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) v[at(i, j, k)] = f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
  const id = new Int32Array(v.length).fill(-1), pos = [], index = [];
  const corner = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1, (c >> 1) & 1, c >> 2]);
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const d = corner.map(([a, b, c]) => v[at(i + a, j + b, k + c)]);
    if (d.every((q) => q > 0) || d.every((q) => q <= 0)) continue;
    let x = 0, y = 0, z = 0, m = 0;
    for (const [a, b] of edges) {
      if (d[a] > 0 === d[b] > 0) continue;
      const t = d[a] / (d[a] - d[b]);
      x += mix(corner[a][0], corner[b][0], t); y += mix(corner[a][1], corner[b][1], t); z += mix(corner[a][2], corner[b][2], t); m++;
    }
    id[at(i, j, k)] = pos.length / 3;
    pos.push(min[0] + (i + x / m) * cell, min[1] + (j + y / m) * cell, min[2] + (k + z / m) * cell);
  }
  const quad = (a, b, c, d, flip) => { if (Math.min(a, b, c, d) < 0) return; flip ? index.push(a, c, b, a, d, c) : index.push(a, b, c, a, c, d); };
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const s = v[at(i, j, k)] <= 0;
    if (s !== v[at(i + 1, j, k)] <= 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s);
    if (s !== v[at(i, j + 1, k)] <= 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s);
    if (s !== v[at(i, j, k + 1)] <= 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Joins two distances with a rounded seam `k` m wide. */
export const join = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const cut = (a, b, k) => -join(-a, b, k);
/** Sandstone's surface: rounded, with layers standing out a little and lumps. */
export const weather = (x, y, z, s = 1) => s * (0.9 * fbm(x * 0.09, y * 0.12, z * 0.09, 3) + 0.34 * noise(x * 0.03, y * 0.85, z * 0.03) + 0.16 * noise(x * 0.05, y * 2.2 + 9, z * 0.05) + 0.25 * fbm(x * 0.5, y * 0.6, z * 0.5, 2));
/** A fin: a tall thin wall of rock with a rounded top, from (x0, z0) to (x1, z1). */
export function fin(x, y, z, { x0, z0, x1, z1, h, w, base = 0 }) {
  const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
  const u = ((x - x0) * dx + (z - z0) * dz) / L, side = Math.abs((x - x0) * dz - (z - z0) * dx) / L;
  const top = base + h * (1 + 0.22 * fbm(u * 0.045, base, x0, 3)) - h * 0.35 * (1 - smooth(0, L * 0.16, u) * (1 - smooth(L * 0.84, L, u)));
  const half = w * (1 + 0.35 * (1 - smooth(0, h * 0.5, y - base))) * (1 + 0.3 * noise(u * 0.07, z0));
  const qx = Math.max(Math.abs(u - L / 2) - (L / 2 - half), 0), qy = Math.max(y - (top - half * 0.8), 0);
  return Math.hypot(qx, qy, side) - half;
}
export { THREE };

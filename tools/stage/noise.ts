import { Random } from '../../src/sim/random.ts';

/**
 * Smooth random hills: 2D gradient noise ("Perlin noise") from a seed. noise(x, z) changes
 * gently from point to point; fbm adds several sizes of it ("octaves"), big hills plus smaller
 * bumps on them.
 */
export class Noise {
  readonly #perm = new Uint8Array(512);

  constructor(seed: number) {
    const random = new Random(seed);
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = random.int(0, i);
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.#perm[i] = p[i & 255];
  }

  /** About -1..1. */
  noise(x: number, z: number): number {
    const perm = this.#perm;
    const X = Math.floor(x) & 255;
    const Z = Math.floor(z) & 255;
    x -= Math.floor(x);
    z -= Math.floor(z);
    const u = fade(x);
    const v = fade(z);
    const a = perm[X] + Z;
    const b = perm[X + 1] + Z;
    const top = lerp(grad(perm[a], x, z), grad(perm[b], x - 1, z), u);
    const bottom = lerp(grad(perm[a + 1], x, z - 1), grad(perm[b + 1], x - 1, z - 1), u);
    return lerp(top, bottom, v) * 0.7;
  }

  /** Octaves of noise, each twice as fine and half as strong. About -1..1. */
  fbm(x: number, z: number, octaves: number): number {
    let amplitude = 1;
    let frequency = 1;
    let total = 0;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      total += amplitude * this.noise(x * frequency + i * 17.3, z * frequency - i * 9.1);
      norm += amplitude;
      amplitude *= 0.5;
      frequency *= 2.03;
    }
    return total / norm;
  }
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function grad(hash: number, x: number, z: number): number {
  const h = hash & 7;
  const u = h < 4 ? x : z;
  const v = h < 4 ? z : x;
  return (h & 1 ? -u : u) + (h & 2 ? -v : v);
}

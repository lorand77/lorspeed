/**
 * The racing line: the path through the stage that bends as little as possible without leaving
 * the asphalt (wide before a bend, touching its inside, running out wide), and how fast each
 * point of it can be driven. A gentler bend can be taken faster.
 *
 * Worked out while a stage loads (about 0.15 s), so it works on every stage, the Daily Stage
 * too, without being in the stage file. A drawing aid only: nothing in the physics uses it.
 */
import { BRISK, type Pace } from './autopilot.ts';
import { GRAVITY } from './physics.ts';
import type { Stage } from './stage.ts';

/** The line's points are this close to the road's edge at most, m: half the car (0.95) and a little room. */
const EDGE = 1.2;
/** Path points this far apart while it is worked out, m; first roughly, then finer. */
const STEPS = [64, 32, 16, 8, 4];
const ROUNDS = 400;
/** Faster than this nothing needs braking, m/s (about 200 km/h). */
const TOP = 55;
/** Shown where the line asks for less than this share of TOP, and this far before and after, m. */
const BEND = { below: 0.85, before: 30, after: 16, fade: 12 };

export type RacingLine = {
  /** Distance along the road between points, m (the road's own points). */
  spacing: number;
  /** x, y, z of each point, on the road. */
  points: Float32Array;
  /** The fastest one can be there and still make every bend ahead, m/s. */
  speeds: Float32Array;
  /** 1 in and before bends, 0 on the straights between, blending in and out. */
  bends: Float32Array;
};

export function racingLine(stage: Stage, pace: Pace = BRISK): RacingLine {
  const { spacing } = stage.data.road;
  const n = stage.road.length;
  const offsets = leastBending(stage, stage.width / 2 - EDGE);
  const points = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const p = stage.road[i];
    const d = stage.directions[i];
    points.set([p.x - d.z * offsets[i], p.y, p.z + d.x * offsets[i]], i * 3);
  }
  const speeds = lineSpeeds(points, spacing, pace);
  return { spacing, points, speeds, bends: bendParts(speeds, spacing) };
}

/**
 * How far right of the road's centre the path is at each road point. Each point is moved, again and
 * again, to where the path bends least given its neighbours (like a springy strip of steel laid
 * between the road's edges): rough steps first, which set the long sweeps, then finer ones.
 */
function leastBending(stage: Stage, reach: number): Float64Array {
  const { spacing } = stage.data.road;
  const n = stage.road.length;
  const out = new Float64Array(n);
  for (const step of STEPS) {
    const k = Math.max(1, Math.round(step / spacing));
    const at: number[] = [];
    for (let i = 0; i < n; i += k) at.push(i);
    const x = at.map((i) => stage.road[i].x - stage.directions[i].z * out[i]);
    const z = at.map((i) => stage.road[i].z + stage.directions[i].x * out[i]);
    for (let round = 0; round < ROUNDS; round++) {
      for (let a = 2; a < at.length - 2; a++) {
        const i = at[a];
        const { x: dx, z: dz } = stage.directions[i];
        // How the summed squares of the bends (second differences) change as this point moves right.
        const gx = x[a - 2] - 4 * x[a - 1] + 6 * x[a] - 4 * x[a + 1] + x[a + 2];
        const gz = z[a - 2] - 4 * z[a - 1] + 6 * z[a] - 4 * z[a + 1] + z[a + 2];
        // 1.6: a bit further than the best place, which settles sooner.
        const u = Math.max(-reach, Math.min(reach, out[i] - (1.6 * (gz * dx - gx * dz)) / 6));
        out[i] = u;
        x[a] = stage.road[i].x - dz * u;
        z[a] = stage.road[i].z + dx * u;
      }
    }
    // Between the points: a smooth curve through them.
    for (let a = 0; a < at.length - 1; a++) {
      const [p, q, r, s] = [out[at[Math.max(0, a - 1)]], out[at[a]], out[at[a + 1]], out[at[Math.min(at.length - 1, a + 2)]]];
      for (let j = 1; j < k; j++) {
        const t = j / k;
        const u = q + 0.5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * (q - r) + s - p)));
        out[at[a] + j] = Math.max(-reach, Math.min(reach, u));
      }
    }
  }
  return out;
}

/** Each bend's speed at this pace, then backwards from the finish: what braking can take off on the way there. */
function lineSpeeds(points: Float32Array, spacing: number, pace: Pace): Float32Array {
  const n = points.length / 3;
  const speeds = new Float32Array(n);
  const w = Math.max(1, Math.round(8 / spacing));
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - w) * 3;
    const b = Math.min(n - 1, i + w) * 3;
    const ax = points[i * 3] - points[a];
    const az = points[i * 3 + 2] - points[a + 2];
    const bx = points[b] - points[i * 3];
    const bz = points[b + 2] - points[i * 3 + 2];
    const la = Math.sqrt(ax * ax + az * az);
    const lb = Math.sqrt(bx * bx + bz * bz);
    // Sine of the turn ≈ the turn; per metre: 1 ÷ the bend's radius.
    const bend = la > 0 && lb > 0 ? (2 * Math.abs(ax * bz - az * bx)) / (la * lb * (la + lb)) : 0;
    speeds[i] = Math.min(TOP, Math.sqrt((pace.cornerG * GRAVITY) / Math.max(bend, 1e-5)));
  }
  for (let i = n - 2; i >= 0; i--) speeds[i] = Math.min(speeds[i], Math.sqrt(speeds[i + 1] * speeds[i + 1] + 2 * pace.brakeG * GRAVITY * spacing));
  return speeds;
}

function bendParts(speeds: Float32Array, spacing: number): Float32Array {
  const n = speeds.length;
  const out = new Float32Array(n);
  /** Metres since the last slow point (after), and to the next one (before). */
  const walk = (from: number, step: number, reach: number) => {
    let away = Infinity;
    for (let i = from; i >= 0 && i < n; i += step) {
      away = speeds[i] < BEND.below * TOP ? 0 : away + spacing;
      out[i] = Math.max(out[i], Math.min(1, Math.max(0, 1 - (away - reach) / BEND.fade)));
    }
  };
  walk(0, 1, BEND.after);
  walk(n - 1, -1, BEND.before);
  return out;
}

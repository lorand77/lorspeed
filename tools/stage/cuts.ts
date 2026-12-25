/**
 * Cutting across the grass must never pay (design.md §1). Checked with the real car:
 *
 * 1. A good, clean driver (the autopilot at BRISK pace, src/sim/autopilot.ts) drives the stage:
 *    cutting only has to lose against players who can drive, not against a careful beginner.
 * 2. From its road times, a simple model of the car on soft ground picks the most tempting cuts:
 *    for any two points of the road, a straight line across the verge and the fields, against
 *    the road between them.
 * 3. The real car drives each of those cuts at full throttle and on down the road; AFTER metres
 *    later it must not be more than CUT_TOLERANCE ahead of the good driver (a cut ends slow, and
 *    getting back up to speed counts).
 *
 * Used by the stage tool (a seed whose stage has a cut that pays is skipped, like any other
 * failed check; later the Daily Stage job too) and by test/cuts.test.ts. Node and browser alike,
 * but slow: a few seconds a stage.
 */

import { Quaternion, Vector3 } from 'three';
import { Autopilot, BRISK } from '../../src/sim/autopilot.ts';
import { GRAVITY } from '../../src/sim/physics.ts';
import { StageRun } from '../../src/sim/run.ts';
import type { Stage } from '../../src/sim/stage.ts';
import { SimWorld } from '../../src/sim/world.ts';
import { SURFACES, VERGE_WIDTH } from '../../src/sim/surfaces.ts';

/** Road samples every this many metres. */
export const CUT_STEP = 5;
/** Cuts shorter than this along the road don't count (running wide in a corner is fine), m. */
const SHORTEST = 25;
/**
 * A cut must reach this far into the fields, beyond the verge, m. A straight line that stays
 * closer to the road is a line through a bend (a racing line on the full width of the road gets
 * most of it), not a cut across the fields.
 */
export const CUT_DEPTH = 8;
/**
 * Top speeds on full throttle, m/s, as test/cuts.test.ts measures them on flat ground. The model
 * pushes the car towards these; the test fails if the real car gets faster.
 */
export const OFF_ROAD_TOP = { verge: 120 / 3.6, field: 23 / 3.6 };

/** Road times: the stage clock at every CUT_STEP m of the road from `from`. */
export type RoadTimes = { from: number; times: number[] };

export type Cut = { gain: number; from: number; to: number; across: number };

/**
 * The cuts that save the most time, best first, none overlapping another (negative gains: even
 * the best cut loses that much).
 */
export function bestCuts(stage: Stage, road: RoadTimes, count = 1): Cut[] {
  const { from, times } = road;
  const points = times.map((_, i) => stage.at(from + i * CUT_STEP).position);
  const speed = (i: number) => (2 * CUT_STEP) / Math.max(1e-3, times[Math.min(i + 1, times.length - 1)] - times[Math.max(i - 1, 0)]);
  // The best cut from each road sample.
  const each: Cut[] = [];
  for (let i = 0; i < times.length; i++) {
    const offRoad = offRoadTimes(Math.min(speed(i), 60));
    let best: Cut = { gain: -Infinity, from: 0, to: 0, across: 0 };
    for (let j = i + Math.ceil(SHORTEST / CUT_STEP); j < times.length; j++) {
      const across = Math.max(0, Math.hypot(points[j].x - points[i].x, points[j].z - points[i].z) - stage.width);
      if (across >= offRoad.length - 1) continue; // further than any cut could pay
      const gain = times[j] - times[i] - offRoad[Math.floor(across)];
      if (gain > best.gain && reachesFields(stage, points[i], points[j])) best = { gain, from: from + i * CUT_STEP, to: from + j * CUT_STEP, across };
    }
    if (best.gain > -Infinity) each.push(best);
  }
  each.sort((a, b) => b.gain - a.gain);
  const out: Cut[] = [];
  for (const cut of each) {
    if (out.length >= count) break;
    if (out.every((c) => cut.to <= c.from || cut.from >= c.to)) out.push(cut);
  }
  return out;
}

/** Whether the straight line from a to b goes CUT_DEPTH m into the fields somewhere. */
function reachesFields(stage: Stage, a: { x: number; z: number }, b: { x: number; z: number }): boolean {
  const deep = stage.width / 2 + VERGE_WIDTH + CUT_DEPTH;
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 4);
  for (let k = 1; k < steps; k++) {
    if (stage.roadDistance(a.x + ((b.x - a.x) * k) / steps, a.z + ((b.z - a.z) * k) / steps) > deep) return true;
  }
  return false;
}

/** Longest cut looked at, m: beyond it the road would have to be impossibly slow for a cut to pay. */
const LONGEST = 600;

/**
 * Seconds to cross 0, 1, 2… m of grass starting at `speed` (m/s), full throttle: the verge first,
 * then the field (the verge on the way back counts as field: within the margin).
 */
function offRoadTimes(speed: number): number[] {
  const out = [0];
  let v = speed;
  let t = 0;
  const dx = 0.25;
  for (let x = dx; out.length <= LONGEST; x += dx) {
    const ground = x <= VERGE_WIDTH ? SURFACES.verge : SURFACES.field;
    const top = x <= VERGE_WIDTH ? OFF_ROAD_TOP.verge : OFF_ROAD_TOP.field;
    // The engine's push (it balances soft ground's hold at the top speed, and fades as the wheels
    // spin at speed), against soft ground's hold.
    const push = GRAVITY * (ground.resist + ground.resistPerSpeed * top) * Math.min(1, ground.spinFrom / Math.max(1, v));
    const accel = push - GRAVITY * (ground.resist + ground.resistPerSpeed * v);
    const vNext = Math.max(0.5, Math.sqrt(Math.max(0.25, v * v + 2 * accel * dx)));
    t += (2 * dx) / (v + vNext);
    v = vNext;
    if (x >= out.length) out.push(t);
  }
  return out;
}

/** Most tempting cuts driven for real on each stage. */
export const CUTS_DRIVEN = 10;
/**
 * The most a cut may save, s. Running along the verge through a fast, gentle bend comes out about
 * even against the good driver, who keeps to the centre line (a racing line on the asphalt is
 * worth as much); a real cut into the fields loses seconds.
 */
export const CUT_TOLERANCE = 0.25;
/** After a cut, both drivers are timed this far down the road, m. */
const AFTER = 200;

export type CutResult = Cut & { saved: number };

/** The most tempting cuts of a stage, each driven for real: `saved` > 0 means it is quicker than the road. */
export async function driveCuts(stage: Stage, count = CUTS_DRIVEN): Promise<CutResult[]> {
  const { road } = await drive(stage);
  const at = (s: number) => road.times[Math.min(road.times.length - 1, Math.round((s - road.from) / CUT_STEP))];
  const out: CutResult[] = [];
  for (const cut of bestCuts(stage, road, count)) out.push({ ...cut, saved: at(cut.to + AFTER) - (await drive(stage, cut)).after });
  return out;
}

/** A problem for the stage tool: the cut that saves most, if one saves more than CUT_TOLERANCE; else null. */
export async function cutProblem(stage: Stage): Promise<string | null> {
  const paying = (await driveCuts(stage)).filter((c) => c.saved > CUT_TOLERANCE).sort((a, b) => b.saved - a.saved);
  if (paying.length === 0) return null;
  const c = paying[0];
  return `cutting across the grass from ${c.from} to ${c.to} m saves ${c.saved.toFixed(2)} s`;
}

/**
 * Drives the stage at BRISK pace; with a cut, from its start straight across the grass at full
 * throttle towards its end, then on along the road. Returns the road times and, after a cut, the
 * stage time AFTER m past its end (Infinity if the car got stuck).
 */
async function drive(stage: Stage, cut?: { from: number; to: number }): Promise<{ road: RoadTimes; after: number }> {
  const sim = await SimWorld.create(stage.ground());
  const driver = new Autopilot(stage, BRISK);
  const run = new StageRun(stage);
  const from = stage.data.start;
  const times: number[] = [];
  const local = new Vector3();
  const inverse = new Quaternion();
  let cutting = false;
  let rejoined = false;
  let after = Infinity;
  while (run.phase !== 'finished' && sim.ticks < 60 * 400) {
    const state = sim.car.state;
    let input = driver.input(state);
    if (cut && run.phase === 'running') {
      if (!cutting && run.progress >= cut.from) cutting = true;
      if (rejoined && run.progress >= cut.to + AFTER) {
        after = run.time;
        break;
      }
      if (cutting && !rejoined && run.lastOnRoad >= cut.to) rejoined = true;
      if (cutting && !rejoined) {
        // Stuck behind a tree or a wall, or spun out: a cut that doesn't pay.
        if (run.time > times[times.length - 1] + 60) break;
        const aim = stage.at(cut.to + 5).position;
        local.copy(aim).sub(state.position).applyQuaternion(inverse.copy(state.rotation).invert());
        input = { steer: Math.max(-1, Math.min(1, 2.5 * Math.atan2(local.z, local.x))), throttle: 1, brake: 0, handbrake: false, shift: 0 };
      }
    }
    sim.tick(run.carInput(input, state));
    run.update(sim.car.state);
    if (run.phase === 'running') while (from + times.length * CUT_STEP <= run.progress) times.push(run.time);
  }
  sim.free();
  return { road: { from, times }, after };
}

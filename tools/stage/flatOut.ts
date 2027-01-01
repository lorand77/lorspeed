/**
 * Which bends the car takes flat out, although the racing line's sums say to brake for them.
 *
 * The line (src/sim/racingLine.ts) reckons with 1 g of grip in every bend. The real car has more,
 * more still at speed (downforce), and is through a short bend before it has drifted far, so in
 * fast, gentle bends the line turned red for nothing. Raising the number would be too fast where
 * braking really is needed. So here the real car tries it, place by place along the stage:
 *
 * 1. Drive along the line until it says to brake.
 * 2. From a run-up, a little faster than that, drive on without that red place, through the bend
 *    and what comes next, in several STYLES of steering. Most must stay on the road in the bend,
 *    and as many (at most one fewer) must make the bends after it as when braking: they arrive
 *    there faster.
 *
 * What passes both goes into the stage file (StageData.flatOut). Used by the stage tool and the
 * Daily Stage job as the last step; a few seconds a stage. Change the handling (tuning.ts) or the
 * line, and the files must be made again: test/racingLine.test.ts fails until then.
 */
import { Quaternion, Vector3 } from 'three';
import { BRISK } from '../../src/sim/autopilot.ts';
import type { CarState } from '../../src/sim/car.ts';
import { NO_INPUT, type CarInput } from '../../src/sim/input.ts';
import { lineSpeeds, racingLine, type RacingLine } from '../../src/sim/racingLine.ts';
import { Stage, type FlatOut } from '../../src/sim/stage.ts';
import { SimWorld } from '../../src/sim/world.ts';

/** Ways to follow the line: aim this far ahead, m (plus so many seconds), and how hard to steer towards it. The first is the steadiest. */
const STYLES = [
  { ahead: 4, seconds: 0.25, gain: 4 },
  { ahead: 5, seconds: 0.35, gain: 2.5 },
  { ahead: 4, seconds: 0.25, gain: 2.5 },
  { ahead: 3, seconds: 0.2, gain: 2.5 },
  { ahead: 6, seconds: 0.45, gain: 2.5 },
  { ahead: 5, seconds: 0.35, gain: 4 },
  { ahead: 7, seconds: 0.5, gain: 3 },
];
type Style = (typeof STYLES)[number];
/** So many styles must stay on the road at full throttle. */
const ENOUGH = 5;
/** The car's middle may be this far from the road's centre, m: the wheels on the asphalt's edge at most. */
const ON_ROAD = 3.2;
/** Run-up before the place, m, and how much faster than on the line, m/s. */
const RUN_UP = 160;
const FASTER = 2;
/** The place without red reaches this far beyond the bend's tightest point, m. */
const EXIT = 90;
/** After a bend that needs braking, the next try is this far beyond its tightest point, m. */
const PAST = 10;
/** How far beyond EXIT the next bends are looked at, m. */
const NEXT = 250;
/** The line stays green up to this much above the fastest speed tried, m/s. */
const ROOM = 1;

type Drive = {
  /** Speed at each road point passed, m/s. */
  speeds: Map<number, number>;
  /** Furthest from the road's centre from the place on: in the bend, and all the way, m. */
  inBend: number;
  side: number;
  /** The last road point reached. */
  end: number;
};

export async function flatOut(stage: Stage): Promise<FlatOut[]> {
  // Only the road and the land: a car that touches anything else has left the road, and it is much quicker.
  const ground = stage.ground();
  const sim = await SimWorld.create({ ...ground, shapes: ground.shapes.filter((s) => s.kind === 'mesh' || s.kind === 'heightfield'), poles: [] });
  const { spacing } = stage.data.road;
  const last = stage.road.length - 4;
  const points = (metres: number) => Math.round(metres / spacing);
  const found: FlatOut[] = [];
  let line = racingLine(new Stage({ ...stage.data, flatOut: [] }));
  const lineWith = (more: FlatOut): RacingLine => ({ ...line, speeds: lineSpeeds(line.points, spacing, BRISK, [...found, more]) });

  /** Along the line from a road point at a speed, until `goal` is reached or `stop` says so. */
  const drive = (path: RacingLine, style: Style, from: number, speed: number, goal: number, bend: [number, number], stop: (at: number, over: number, side: number) => boolean): Drive => {
    place(sim, path, from, speed);
    const out: Drive = { speeds: new Map([[from, speed]]), inBend: 0, side: 0, end: from };
    let hint = from;
    for (let tick = 0; tick < 60 * 400 && out.end < goal; tick++) {
      const { position, speed: v } = sim.car.state;
      const here = stage.project(position.x, position.z, hint);
      hint = here.index;
      const at = Math.min(last, Math.round(here.s / spacing));
      if (at >= bend[0]) out.side = Math.max(out.side, Math.abs(here.lateral));
      if (at <= bend[1]) out.inBend = out.side;
      if (tick > 0) out.speeds.set(at, v); // before the first tick the car's state still says 0
      out.end = at;
      const over = v - path.speeds[at];
      if (stop(at, over, out.side)) break;
      sim.tick(followLine(sim.car.state, path, here.s, over, style));
    }
    return out;
  };

  // From standstill at the start line; then each time from the run-up to the place before.
  let from = points(stage.data.start);
  let speed = 0;
  let after = from;
  for (;;) {
    const follow = (start: number, v: number) => drive(line, STYLES[0], start, v, last, [start, last], (at, over, side) => (at >= after && over > 0) || side > 8);
    let way = follow(from, speed);
    // Put down in the middle of a bend, the car can slide off at once: then all the way from the start line.
    if (way.side > 8) way = follow(points(stage.data.start), 0);
    const red = way.end;
    if (red >= last || way.side > 8) break;
    // The bend it says to brake for: where the speed it allows stops falling.
    let bend = red;
    while (bend < last && line.speeds[bend + 1] < line.speeds[bend]) bend++;
    const start = Math.max(from, red - points(RUN_UP));
    speed = nearest(way.speeds, start);
    const to = Math.min(last, bend + points(EXIT));
    const goal = Math.min(last, to + points(NEXT));

    const open = lineWith({ from: red * spacing, to: to * spacing, speed: Infinity });
    let fastest = 0;
    let through = 0;
    let beyond = 0;
    for (const [i, style] of STYLES.entries()) {
      if (through + STYLES.length - i < ENOUGH) break; // too few can still make it
      const d = drive(open, style, start, speed + FASTER, goal, [red, to], (_, __, side) => side > ON_ROAD);
      if (d.inBend > ON_ROAD || d.end < to) continue;
      through++;
      if (d.end >= goal && d.side <= ON_ROAD) beyond++;
      for (const [at, v] of d.speeds) if (at >= red && at <= to) fastest = Math.max(fastest, v);
    }
    const asBraking = () => STYLES.filter((style) => drive(line, style, start, speed, goal, [red, to], (_, __, side) => side > ON_ROAD).side <= ON_ROAD).length;
    const flat = through >= ENOUGH && (beyond >= STYLES.length - 1 || beyond >= asBraking() - 1);
    if (flat) {
      const stretch = { from: red * spacing, to: to * spacing, speed: Math.round((fastest + ROOM) * 10) / 10 };
      line = lineWith(stretch);
      found.push(stretch);
    }
    from = start;
    after = flat ? red + 1 : bend + points(PAST);
  }
  sim.free();
  return found;
}

/** The input that follows the line from s, m along the road: `over` = how much too fast the car is, m/s. */
export function followLine({ position, rotation, speed }: CarState, line: RacingLine, s: number, over: number, style: Style = STYLES[0]): CarInput {
  const n = line.speeds.length;
  const f = Math.min(n - 1.01, (s + style.ahead + Math.abs(speed) * style.seconds) / line.spacing);
  const i = Math.floor(f);
  const p = line.points;
  const x = p[i * 3] + (p[i * 3 + 3] - p[i * 3]) * (f - i) - position.x;
  const z = p[i * 3 + 2] + (p[i * 3 + 5] - p[i * 3 + 2]) * (f - i) - position.z;
  const to = new Vector3(x, 0, z).applyQuaternion(rotation.clone().invert());
  const steer = Math.max(-1, Math.min(1, style.gain * Math.atan2(to.z, to.x)));
  return { ...NO_INPUT, steer, throttle: over > 0 ? 0 : 1, brake: over > 0.5 ? Math.min(1, over / 3) : 0 };
}

/** Puts the car on the line at a road point, already going at a speed. */
function place(sim: SimWorld, line: RacingLine, at: number, speed: number): void {
  const p = line.points;
  const along = new Vector3(p[at * 3 + 3] - p[at * 3 - 3], 0, p[at * 3 + 5] - p[at * 3 - 1]).normalize();
  const position = new Vector3(p[at * 3], p[at * 3 + 1] + 0.45, p[at * 3 + 2]);
  sim.restart();
  sim.placeCar({ position, rotation: new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), along) });
  for (let i = 0; i < 20; i++) sim.tick({ ...NO_INPUT, handbrake: true }); // onto its wheels
  sim.car.body.setLinvel(along.multiplyScalar(speed), true);
}

/** The speed at the point nearest to `at` (a fast car skips some). */
function nearest(speeds: Map<number, number>, at: number): number {
  let best = 0;
  let away = Infinity;
  for (const [i, v] of speeds) {
    if (Math.abs(i - at) >= away) continue;
    away = Math.abs(i - at);
    best = v;
  }
  return best;
}

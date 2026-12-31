/** The racing line (src/sim/racingLine.ts) on every fixed stage. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BRISK } from '../src/sim/autopilot.ts';
import { GRAVITY } from '../src/sim/physics.ts';
import { racingLine, type RacingLine } from '../src/sim/racingLine.ts';
import { StageRun } from '../src/sim/run.ts';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { SimWorld } from '../src/sim/world.ts';
import { flatOut, followLine } from '../tools/stage/flatOut.ts';
import { STAGES } from '../tools/stage/stages.ts';

const load = (id: string) => new Stage(JSON.parse(readFileSync(new URL(`../assets/stages/${id}.json`, import.meta.url), 'utf8')) as StageData);

/** Seconds along a path at the speeds it allows. */
function seconds(points: ArrayLike<number>, speeds: Float32Array): number {
  let t = 0;
  for (let i = 1; i < speeds.length; i++) t += Math.hypot(points[i * 3] - points[i * 3 - 3], points[i * 3 + 2] - points[i * 3 - 1]) / ((speeds[i] + speeds[i - 1]) / 2);
  return t;
}

for (const { id } of STAGES) {
  test(`the racing line of ${id}: on the asphalt, brakeable, and quicker than a nearly straight-down-the-middle one`, () => {
    const stage = load(id);
    const line = racingLine(stage);
    const n = stage.road.length;
    assert.equal(line.speeds.length, n);
    let widest = 0;
    for (let i = 0; i < n; i++) {
      const p = stage.road[i];
      widest = Math.max(widest, Math.hypot(line.points[i * 3] - p.x, line.points[i * 3 + 2] - p.z));
      assert.equal(line.points[i * 3 + 1], Math.fround(p.y));
      if (i + 1 < n) assert.ok(line.speeds[i] ** 2 - line.speeds[i + 1] ** 2 <= 2 * BRISK.brakeG * GRAVITY * line.spacing + 0.01, `too much braking at ${i * line.spacing} m`);
    }
    // Uses the road's width, and leaves half a car to its edge.
    assert.ok(widest > 2 && widest <= stage.width / 2 - 1.19, `${widest.toFixed(2)} m from the centre`);
    // A narrower road leaves less of a line: slower.
    const narrow = racingLine({ ...pick(stage), width: 2.6 } as unknown as Stage);
    assert.ok(seconds(line.points, line.speeds) < seconds(narrow.points, narrow.speeds) - 0.5);
  });
}

/** Drives a stage along its line, slowing where the line says so; `look` sees the car's road point and speed at every tick. */
async function follow(stage: Stage, line: RacingLine, look: (at: number, speed: number) => void = () => {}): Promise<{ time: number; side: number }> {
  const sim = await SimWorld.create(stage.ground());
  const run = new StageRun(stage);
  let side = 0;
  let hint = -1;
  while (run.phase !== 'finished' && sim.ticks < 60 * 200) {
    const state = sim.car.state;
    const here = stage.project(state.position.x, state.position.z, hint);
    hint = here.index;
    const at = Math.round(here.s / line.spacing);
    if (run.phase === 'running') {
      side = Math.max(side, Math.abs(here.lateral));
      look(at, state.speed);
    }
    sim.tick(run.carInput(followLine(state, line, here.s, state.speed - line.speeds[at]), state));
    run.update(sim.car.state);
  }
  sim.free();
  return { time: run.finalTime, side };
}

for (const { id } of STAGES) {
  test(`the bends ${id} takes flat out: quicker along the line, and still on the road`, async () => {
    const stage = load(id);
    const { flatOut = [], ...without } = stage.data;
    assert.ok(flatOut.length > 0);
    const flat = await follow(stage, racingLine(stage));
    const careful = await follow(stage, racingLine(new Stage(without)));
    assert.ok(flat.side < 3.2, `${flat.side.toFixed(1)} m from the middle`); // the wheels at most on the asphalt's edge
    assert.ok(flat.time < careful.time - 0.3, `${flat.time.toFixed(1)} s, without them ${careful.time.toFixed(1)} s`);
  });
}

test('Monument Valley: red only at the four bends that need braking, and the file is up to date', async () => {
  const stage = load('utah-1');
  assert.deepEqual(stage.data.flatOut, await flatOut(stage), 'the handling or the line changed: run npm run stages');
  const line = racingLine(stage);
  // Where a car that follows the line gets its first red, each time after a while without.
  const red: number[] = [];
  let last = -1000;
  await follow(stage, line, (at, speed) => {
    if (speed <= line.speeds[at] + 0.5) return;
    const s = at * line.spacing;
    if (s - last > 100) red.push(s);
    last = s;
  });
  assert.equal(red.length, 4, `red at ${red.join(', ')} m`);
  for (const [i, s] of [1400, 1680, 1840, 3260].entries()) assert.ok(Math.abs(red[i] - s) < 80, `red at ${red.join(', ')} m`);
});

/** What racingLine reads of a stage (a copy: `width` is a getter). */
const pick = ({ data, road, directions }: Stage) => ({ data, road, directions });

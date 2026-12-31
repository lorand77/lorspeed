/** The racing line (src/sim/racingLine.ts) on every fixed stage. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BRISK } from '../src/sim/autopilot.ts';
import { GRAVITY } from '../src/sim/physics.ts';
import { racingLine } from '../src/sim/racingLine.ts';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { STAGES } from '../tools/stage/stages.ts';

/** Seconds along a path at the speeds it allows. */
function seconds(points: ArrayLike<number>, speeds: Float32Array): number {
  let t = 0;
  for (let i = 1; i < speeds.length; i++) t += Math.hypot(points[i * 3] - points[i * 3 - 3], points[i * 3 + 2] - points[i * 3 - 1]) / ((speeds[i] + speeds[i - 1]) / 2);
  return t;
}

for (const { id } of STAGES) {
  test(`the racing line of ${id}: on the asphalt, brakeable, and quicker than a nearly straight-down-the-middle one`, () => {
    const stage = new Stage(JSON.parse(readFileSync(new URL(`../assets/stages/${id}.json`, import.meta.url), 'utf8')) as StageData);
    const line = racingLine(stage);
    const n = stage.road.length;
    assert.equal(line.speeds.length, n);
    let widest = 0;
    for (let i = 0; i < n; i++) {
      const p = stage.road[i];
      widest = Math.max(widest, Math.hypot(line.points[i * 3] - p.x, line.points[i * 3 + 2] - p.z));
      assert.equal(line.points[i * 3 + 1], Math.fround(p.y));
      assert.ok(line.bends[i] >= 0 && line.bends[i] <= 1);
      if (i + 1 < n) assert.ok(line.speeds[i] ** 2 - line.speeds[i + 1] ** 2 <= 2 * BRISK.brakeG * GRAVITY * line.spacing + 0.01, `too much braking at ${i * line.spacing} m`);
    }
    // Uses the road's width, and leaves half a car to its edge.
    assert.ok(widest > 2 && widest <= stage.width / 2 - 1.19, `${widest.toFixed(2)} m from the centre`);
    // The slow parts all show.
    line.speeds.forEach((v, i) => v < 40 && assert.equal(line.bends[i], 1));
    // A narrower road leaves less of a line: slower.
    const narrow = racingLine({ ...pick(stage), width: 2.6 } as unknown as Stage);
    assert.ok(seconds(line.points, line.speeds) < seconds(narrow.points, narrow.speeds) - 0.5);
  });
}

/** What racingLine reads of a stage (a copy: `width` is a getter). */
const pick = ({ data, road, directions }: Stage) => ({ data, road, directions });

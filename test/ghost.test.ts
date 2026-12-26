/** Ghosts (src/sim/ghost.ts): a real drive recorded, turned to text and back, and played again. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { factsOf } from '../server/runs.ts';
import { Autopilot, BRISK } from '../src/sim/autopilot.ts';
import { decodeGhost, ghostFits, GhostRecorder } from '../src/sim/ghost.ts';
import { StageRun } from '../src/sim/run.ts';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { SimWorld } from '../src/sim/world.ts';

const pose = () => ({ position: new Vector3(), rotation: new Quaternion() });

test('a recorded drive, with a reset on the way, plays back where the car was', async () => {
  const data = JSON.parse(readFileSync(new URL('../assets/stages/tuscany-2.json', import.meta.url), 'utf8')) as StageData;
  const stage = new Stage(data);
  const sim = await SimWorld.create(stage.ground());
  const driver = new Autopilot(stage, BRISK);
  const run = new StageRun(stage);
  const recorder = new GhostRecorder();
  const drive: { time: number; position: Vector3; rotation: Quaternion }[] = [];
  let text: string | null = null;
  for (let i = 0; i < 60 * 200 && !text; i++) {
    const state = sim.car.state;
    sim.tick(run.carInput(driver.input(state), state));
    const event = run.update(state);
    if (run.phase === 'running') {
      recorder.tick(run.time, state);
      drive.push({ time: run.time, position: state.position.clone(), rotation: state.rotation.clone() });
    }
    if (event?.kind === 'finish') text = recorder.finish(state);
    if (i === 60 * 30) sim.placeCar(stage.pose(run.resetPoint()!, 0.6));
  }
  sim.free();
  assert.ok(text, 'finished');
  assert.ok(text.length < 24_000, `${text.length} characters`);
  const ghost = decodeGhost(text)!;
  assert.ok(ghost.end >= run.finalTime && ghost.end < run.finalTime + 0.2);

  const at = pose();
  const jump = drive.findIndex((d, i) => i > 0 && d.time - drive[i - 1].time > 1);
  assert.ok(jump > 0);
  let worst = 0;
  let turned = 0;
  for (const [i, d] of drive.entries()) {
    // Between the last sample before the reset and the first after it the car stops dead.
    if (i < jump && i > jump - 7) continue;
    ghost.at(d.time, at);
    if (at.position.distanceTo(d.position) > worst) worst = at.position.distanceTo(d.position);
    turned = Math.max(turned, at.rotation.angleTo(d.rotation));
  }
  assert.ok(worst < 0.15, `${worst.toFixed(3)} m off`);
  assert.ok(turned < 0.05, `${turned.toFixed(3)} rad off`);

  // After the reset the clock jumped 5 s: the ghost waits where the car was put back.
  const waiting = pose();
  ghost.at(drive[jump].time - 0.2, waiting);
  ghost.at(drive[jump].time - 4.5, at);
  assert.ok(waiting.position.distanceTo(at.position) < 0.01, 'waits');

  const { gates } = factsOf(data);
  assert.ok(ghostFits(ghost, run.finalTime, run.splits, gates));
  assert.ok(!ghostFits(ghost, run.finalTime - 3, run.splits, gates), 'another time');
  assert.ok(!ghostFits(ghost, run.finalTime, run.splits.map((t, i) => (i === 1 ? t - 4 : t)), gates), 'other splits');
});

test('a ghost too long for a request is dropped, the longest one fits; other text is no ghost', () => {
  const at = { position: new Vector3(1, 2, 3), rotation: new Quaternion() };
  const parked = (seconds: number) => {
    const recorder = new GhostRecorder();
    for (let i = 0; i <= seconds * 60; i++) recorder.tick(i / 60, at);
    return recorder.finish(at);
  };
  assert.ok(parked(299)!.length < 60_000);
  assert.equal(parked(301), null);
  const text = parked(2)!;
  assert.ok(decodeGhost(text));
  for (const bad of [undefined, null, 7, '', 'boo!', text.slice(4), text.slice(0, -4), `B${text.slice(1)}`]) assert.equal(decodeGhost(bad), null);
});

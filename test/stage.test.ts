import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { Autopilot } from '../src/sim/autopilot.ts';
import { NO_INPUT } from '../src/sim/input.ts';
import { StageRun, type RunEvent } from '../src/sim/run.ts';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { summarise } from '../src/sim/stageIndex.ts';
import { SimWorld } from '../src/sim/world.ts';
import { placeBillboards } from '../tools/stage/billboards.ts';
import { generateStage } from '../tools/stage/generate.ts';
import { STAGES } from '../tools/stage/stages.ts';

const load = (id: string) => JSON.parse(readFileSync(new URL(`../assets/stages/${id}.json`, import.meta.url), 'utf8')) as StageData;

test('the stage files are what the generator makes from their seeds', () => {
  // From the seed each file records: the cut check (test/cuts.test.ts) may have skipped some.
  for (const spec of STAGES) {
    const { data } = generateStage({ ...spec, seed: load(spec.id).seed });
    data.billboards = placeBillboards(new Stage(data), spec.billboards!); // after the cut check
    // The last step, which bends go flat out, drives the car: test/racingLine.test.ts looks at it.
    const { flatOut, ...file } = load(spec.id);
    assert.ok(flatOut, spec.id);
    assert.deepEqual(file, data, `${spec.id} is out of date: run npm run stages`);
  }
  const index = JSON.parse(readFileSync(new URL('../assets/stages/index.json', import.meta.url), 'utf8'));
  assert.deepEqual(index, STAGES.map((spec) => summarise(load(spec.id))), 'index.json is out of date: run npm run stages');
});

test('the physics terrain and road are where the stage data says', async () => {
  const stage = new Stage(load('tuscany-1'));
  const sim = await SimWorld.create(stage.ground());
  sim.world.step(); // ray queries see colliders after the first step
  const down = (x: number, z: number) => {
    const ray = new sim.rapier.Ray({ x, y: 1000, z }, { x: 0, y: -1, z: 0 });
    const hit = sim.world.castRay(ray, 2000, true, undefined, undefined, undefined, sim.car.body);
    assert.ok(hit, `nothing under ${x}, ${z}`);
    return 1000 - hit.timeOfImpact;
  };
  // Terrain away from the road (the grid's triangles vs the stage's bilinear estimate: close).
  const t = stage.data.terrain;
  for (const [fx, fz] of [[0.1, 0.1], [0.5, 0.3], [0.8, 0.9], [0.33, 0.66]]) {
    const x = t.x0 + fx * (t.nx - 1) * t.cell + 1.3;
    const z = t.z0 + fz * (t.nz - 1) * t.cell + 2.1;
    assert.ok(Math.abs(down(x, z) - stage.terrainHeight(x, z)) < 0.3, `terrain at ${fx}, ${fz}`);
  }
  // On the road: exactly the road.
  for (const s of [100, 1000, 2000]) {
    const p = stage.at(s).position;
    assert.ok(Math.abs(down(p.x, p.z) - p.y) < 0.01, `road at ${s} m`);
  }
  sim.free();
});

test('projecting a road point gives its distance back', () => {
  const stage = new Stage(load('tuscany-2'));
  for (const s of [0, 333, 1500, stage.length - 1]) {
    const p = stage.at(s);
    const side = new Vector3(-p.direction.z, 0, p.direction.x).multiplyScalar(2); // 2 m to the right
    const q = stage.project(p.position.x + side.x, p.position.z + side.z);
    assert.ok(Math.abs(q.s - s) < 0.05, `s ${s} → ${q.s}`);
    assert.ok(Math.abs(q.lateral - 2) < 0.05, `lateral ${q.lateral}`);
  }
});

test('the autopilot drives a stage on the road; the run counts down, splits and finishes', async () => {
  const stage = new Stage(load('tuscany-1'));
  const sim = await SimWorld.create(stage.ground());
  const driver = new Autopilot(stage);
  const run = new StageRun(stage);
  const events: RunEvent[] = [];
  let worstLateral = 0;
  for (let tick = 0; tick < 60 * 240 && run.phase !== 'finished'; tick++) {
    const state = sim.car.state;
    if (run.phase === 'countdown') assert.ok(Math.abs(state.speed) < 0.1, 'the car moved before the start');
    sim.tick(run.carInput(driver.input(state), state));
    const event = run.update(sim.car.state);
    if (event) events.push(event);
    if (run.phase === 'running') worstLateral = Math.max(worstLateral, Math.abs(stage.project(state.position.x, state.position.z).lateral));
  }
  assert.equal(run.phase, 'finished', `stopped at ${run.progress.toFixed(0)} m`);
  assert.ok(worstLateral < stage.width, `left the road by ${worstLateral.toFixed(1)} m`);
  assert.deepEqual(events.map((e) => e.kind), ['go', 'checkpoint', 'checkpoint', 'checkpoint', 'checkpoint', 'finish']);
  assert.equal(run.splits.length, 5);
  for (let i = 1; i < 5; i++) assert.ok(run.splits[i] > run.splits[i - 1]);
  assert.ok(run.time > 90 && run.time < 200, `time ${run.time}`);
  assert.equal(run.time, run.splits[4]);
  sim.free();
});

test('a reset to the road costs 5 seconds and puts the car on the road', async () => {
  const stage = new Stage(load('tuscany-2'));
  const sim = await SimWorld.create(stage.ground());
  const run = new StageRun(stage);
  assert.equal(run.resetPoint(), null, 'no reset during the countdown');
  for (let i = 0; i < 4 * 60; i++) {
    sim.tick(run.carInput({ steer: 0.6, throttle: 1, brake: 0, handbrake: false, shift: 0 }, sim.car.state));
    run.update(sim.car.state);
  }
  const before = run.time;
  const s = run.resetPoint();
  assert.ok(s !== null);
  sim.placeCar(stage.pose(s, 0.6));
  assert.ok(Math.abs(run.time - before - 5) < 1e-9);
  for (let i = 0; i < 60; i++) sim.tick(NO_INPUT);
  const p = sim.car.state.position;
  const on = stage.project(p.x, p.z);
  assert.ok(Math.abs(on.lateral) < 0.5 && Math.abs(p.y - on.position.y) < 0.3, 'standing on the road');
  sim.free();
});

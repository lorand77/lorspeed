/** Bryce Canyon: down off the rim and between the spires, which are solid, clear of the road and leave most of it in the sun. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { Autopilot } from '../src/sim/autopilot.ts';
import { landOf } from '../src/sim/lands.ts';
import { StageRun } from '../src/sim/run.ts';
import { spiresOf } from '../src/sim/spires.ts';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { SimWorld } from '../src/sim/world.ts';
import { shadedShare } from '../tools/stage/bryce.ts';

const stage = new Stage(JSON.parse(readFileSync(new URL('../assets/stages/utah-3.json', import.meta.url), 'utf8')) as StageData);
const spires = spiresOf(stage.data.scenery.spires);
const pines = stage.data.scenery.pines!;

test('utah-3 lies in Bryce Canyon, and goes down from the rim among the spires', () => {
  assert.equal(landOf(stage.data), 'bryce');
  assert.ok(stage.road[0].y - stage.road.at(-1)!.y > 60, 'the road goes down');
  assert.ok(spires.length > 5000, `${spires.length} spires`);
  const near = spires.filter((s) => stage.roadDistance(s.x, s.z) < 30);
  assert.ok(near.length > 400, `${near.length} spires within 30 m of the road`);
  // Below the rim, no long stretch without one.
  let last = 400;
  for (let s = 400; s < stage.length - 100; s += 10) {
    const p = stage.at(s).position;
    if (near.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 35)) last = s;
    assert.ok(s - last < 250, `no spire near the road from ${last} to ${s} m`);
  }
  assert.ok(stage.data.scenery.rails.length > 0, 'guard rails along the drops');
});

test('spires and pines stand clear of the road and its verge', () => {
  for (const s of spires) assert.ok(stage.roadDistance(s.x, s.z) - s.radius * 1.75 > stage.width / 2 + 3, `spire at ${s.x}, ${s.z}`);
  for (let i = 0; i < pines.length; i += 4) assert.ok(stage.roadDistance(pines[i], pines[i + 1]) > 11, `pine at ${pines[i]}, ${pines[i + 1]}`);
});

test('most of the road is in the sun', () => {
  const share = shadedShare(stage);
  assert.ok(share < 0.3, `${(share * 100).toFixed(0)} % in shade`);
});

test('the spires are solid where they are drawn', async () => {
  const sim = await SimWorld.create(stage.ground());
  const near = spires.filter((s) => stage.roadDistance(s.x, s.z) < 40);
  for (let i = 0; i < near.length; i += 41) {
    const s = near[i];
    // The physics holds only what is near the car: put it on the road there first.
    const at = stage.at(stage.project(s.x, s.z).s);
    sim.placeCar({ position: at.position.setY(at.position.y + 0.6), rotation: new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), at.direction) });
    for (let k = 0; k < 3; k++) sim.tick({ steer: 0, throttle: 0, brake: 1, handbrake: false, shift: 0 });
    // From straight above, down onto its top; the ground is `height` lower.
    const top = stage.terrainHeight(s.x, s.z) + s.height;
    const hit = sim.world.castRay(new sim.rapier.Ray({ x: s.x, y: top + 20, z: s.z }, { x: 0, y: -1, z: 0 }), 60, true);
    assert.ok(hit && Math.abs(hit.timeOfImpact - 20) < 0.6, `spire ${i}: its top is ${hit ? (hit.timeOfImpact - 20).toFixed(1) : '?'} m off`);
  }
  sim.free();
});

test('the autopilot drives Bryce Canyon to the finish', async (t) => {
  const sim = await SimWorld.create(stage.ground());
  const driver = new Autopilot(stage);
  const run = new StageRun(stage);
  let worst = 0;
  for (let tick = 0; tick < 60 * 360 && run.phase !== 'finished'; tick++) {
    const state = sim.car.state;
    sim.tick(run.carInput(driver.input(state), state));
    run.update(sim.car.state);
    worst = Math.max(worst, Math.abs(stage.project(state.position.x, state.position.z).lateral));
  }
  assert.equal(run.phase, 'finished', `stopped at ${run.progress.toFixed(0)} m`);
  assert.ok(worst < stage.width, `left the road by ${worst.toFixed(1)} m`);
  t.diagnostic(`${run.time.toFixed(1)} s`);
  sim.free();
});

/** Monument Valley: its buttes stand clear of the road and never shade it, and are solid where they are drawn. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { Autopilot } from '../src/sim/autopilot.ts';
import { butteBase, butteMesh, buttesOf, footOf } from '../src/sim/buttes.ts';
import { landOf, SUNS } from '../src/sim/lands.ts';
import { StageRun } from '../src/sim/run.ts';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { SimWorld } from '../src/sim/world.ts';

const stage = new Stage(JSON.parse(readFileSync(new URL('../assets/stages/utah-1.json', import.meta.url), 'utf8')) as StageData);
const buttes = buttesOf(stage.data.scenery.buttes);
const heightAt = (x: number, z: number) => stage.terrainHeight(x, z);

test('utah-1 lies in Monument Valley, with buttes beside the road and on the horizon', () => {
  assert.equal(landOf(stage.data), 'monument-valley');
  assert.equal(stage.data.region, 'Utah');
  assert.ok(buttes.length >= 15, `${buttes.length} buttes`);
});

test('no butte reaches the road, and none shades it from the evening sun', async () => {
  const sim = await SimWorld.create(stage.ground());
  sim.world.step();
  const { x, y, z } = SUNS['monument-valley'];
  const l = Math.hypot(x, y, z);
  for (let s = 0; s < stage.length; s += 10) {
    const p = stage.at(s).position;
    for (const b of buttes) assert.ok(Math.hypot(b.x - p.x, b.z - p.z) > footOf(b) + 20, `butte at ${b.x}, ${b.z} near ${s} m`);
    // From just above the car's roof towards the sun: nothing in the way (the land's own hills are low).
    const ray = new sim.rapier.Ray({ x: p.x, y: p.y + 2, z: p.z }, { x: x / l, y: y / l, z: z / l });
    const hit = sim.world.castRay(ray, 3000, true, undefined, undefined, undefined, sim.car.body);
    assert.equal(hit, null, `shade at ${s} m, from ${hit?.timeOfImpact.toFixed(0)} m away`);
  }
  sim.free();
});

test('the solid butte is where the drawn one is', async () => {
  const sim = await SimWorld.create(stage.ground());
  sim.world.step();
  // From 1.5 km away towards the middle, at car height and higher up: how far the solid surface is from the drawn one.
  for (const b of buttes.filter((o) => stage.outside(o.x, o.z) < footOf(o))) {
    const base = butteBase(b, heightAt);
    const { vertices, ts } = butteMesh(b, base, 80, 256);
    const off: number[] = [];
    for (let i = 0; i < ts.length; i += 97) {
      if (ts[i] < 0.08 || ts[i] > 0.85) continue; // the foot may be under the ground, the top is seen from above
      const at = new Vector3().fromArray(vertices, i * 3);
      if (at.y < heightAt(at.x, at.z) + 1) continue;
      const out = new Vector3(at.x - b.x, 0, at.z - b.z);
      const far = out.length() + 60;
      out.normalize();
      const ray = new sim.rapier.Ray({ x: b.x + out.x * far, y: at.y, z: b.z + out.z * far }, { x: -out.x, y: 0, z: -out.z });
      const hit = sim.world.castRay(ray, far, true, undefined, undefined, undefined, sim.car.body);
      assert.ok(hit, `nothing solid at ${at.x.toFixed(0)}, ${at.z.toFixed(0)}`);
      off.push(Math.abs(hit.timeOfImpact - 60));
    }
    off.sort((p, q) => p - q);
    // Cracks finer than the solid shape's facets are only drawn.
    assert.ok(off[off.length >> 1] < Math.max(b.rx, b.rz) * 0.04, `butte at ${b.x}, ${b.z}: ${off[off.length >> 1].toFixed(1)} m apart in the middle, ${off.at(-1)!.toFixed(1)} at most`);
  }
  sim.free();
});

test('a car driven at a butte is stopped by it', async () => {
  const b = buttes.find((o) => stage.outside(o.x, o.z) === 0)!;
  const sim = await SimWorld.create(stage.ground());
  const foot = footOf(b);
  const from = b.x - foot - 40;
  sim.placeCar({ position: new Vector3(from, heightAt(from, b.z) + 1, b.z), rotation: new Quaternion() }); // facing +x
  let closest = Infinity;
  for (let i = 0; i < 60 * 25; i++) {
    sim.tick({ steer: 0, throttle: 1, brake: 0, handbrake: false, shift: 0 });
    const p = sim.car.state.position;
    closest = Math.min(closest, Math.hypot(p.x - b.x, p.z - b.z));
    assert.ok(p.y > heightAt(p.x, p.z) - 3, `fell through the ground at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`);
  }
  assert.ok(closest < foot, 'reached the talus');
  assert.ok(closest > Math.min(b.rx, b.rz) * 0.6, `got inside: ${closest.toFixed(0)} m from its middle`);
  sim.free();
});

test('the autopilot drives Monument Valley to the finish', async (t) => {
  const sim = await SimWorld.create(stage.ground());
  const driver = new Autopilot(stage);
  const run = new StageRun(stage);
  let [worst, fastest] = [0, 0];
  for (let tick = 0; tick < 60 * 360 && run.phase !== 'finished'; tick++) {
    const state = sim.car.state;
    sim.tick(run.carInput(driver.input(state), state));
    run.update(sim.car.state);
    fastest = Math.max(fastest, state.speed);
    worst = Math.max(worst, Math.abs(stage.project(state.position.x, state.position.z).lateral));
  }
  assert.equal(run.phase, 'finished', `stopped at ${run.progress.toFixed(0)} m`);
  assert.ok(worst < stage.width, `left the road by ${worst.toFixed(1)} m`);
  t.diagnostic(`${run.time.toFixed(1)} s, up to ${(fastest * 3.6).toFixed(0)} km/h`);
  sim.free();
});

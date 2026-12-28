/** Arches: the road goes through arches, no other rock shades it, and the rocks are solid where they are drawn. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { Autopilot } from '../src/sim/autopilot.ts';
import { balancedOf, balancedRock, finRock, finsOf, rockMesh, rockShade } from '../src/sim/fins.ts';
import { landOf, SUNS } from '../src/sim/lands.ts';
import { StageRun } from '../src/sim/run.ts';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { SimWorld } from '../src/sim/world.ts';

const stage = new Stage(JSON.parse(readFileSync(new URL('../assets/stages/utah-2.json', import.meta.url), 'utf8')) as StageData);
const heightAt = (x: number, z: number) => stage.terrainHeight(x, z);
const fins = finsOf(stage.data.scenery.fins);
const balanced = balancedOf(stage.data.scenery.balanced);
/** The arches over the road: their opening's middle lies on it. */
const over = fins.filter((f) => {
  if (f.wide === 0) return false;
  const k = f.at / Math.hypot(f.x1 - f.x0, f.z1 - f.z0);
  return stage.roadDistance(f.x0 + (f.x1 - f.x0) * k, f.z0 + (f.z1 - f.z0) * k) < 4; // read from a 4 m grid
});

test('utah-2 lies in Arches, with two or three arches over the road, and more beside it', () => {
  assert.equal(landOf(stage.data), 'arches');
  assert.ok(over.length >= 2 && over.length <= 3, `${over.length} over the road`);
  assert.ok(fins.filter((f) => f.wide > 0).length > over.length + 3);
  assert.ok(balanced.length >= 5);
});

test('the car has room under the arches: 3 m to each side of the asphalt, 9 m up', async () => {
  const sim = await SimWorld.create(stage.ground());
  sim.world.step();
  for (let s = 0; s < stage.length; s += 2) {
    const { position: p, direction: d } = stage.at(s);
    for (const up of [1, 4, 9]) {
      for (const side of [-1, 1]) {
        const ray = new sim.rapier.Ray({ x: p.x, y: p.y + up, z: p.z }, { x: -d.z * side, y: 0, z: d.x * side });
        const hit = sim.world.castRayAndGetNormal(ray, stage.width / 2 + 3, true, undefined, undefined, undefined, sim.car.body);
        // Low down there may be posts, rails and the ground of a cutting.
        if (up > 3 && hit) assert.ok(up < 5 && Math.min(...[stage.data.start, stage.data.checkpoints.at(-1)!].map((l) => Math.abs(l - s))) < 3, `something ${hit.timeOfImpact.toFixed(1)} m beside the road at ${s} m, ${up} m up`);
      }
    }
  }
  sim.free();
});

test('only the arches over the road shade it', () => {
  const others = [...fins.filter((f) => !over.includes(f)).map((f) => finRock(f, heightAt)), ...balanced.map((b) => balancedRock(b, heightAt))];
  let shaded = 0;
  for (let s = 0; s < stage.length; s += 6) {
    const p = stage.at(s).position;
    for (const rock of others) assert.ok(rockShade(rock, SUNS.arches, p.x, p.y, p.z) < 0.5, `shade at ${s} m from the rock at ${rock.x}, ${rock.z}`);
    if (over.some((f) => rockShade(finRock(f, heightAt), SUNS.arches, p.x, p.y, p.z) > 0.5)) shaded++;
  }
  assert.ok(shaded > 0, 'an arch throws its shadow on the road');
});

test('a coarse rock (the physics) is where the fine one (the drawing) is', () => {
  const rocks = [finRock(over[0], heightAt), finRock(fins.find((f) => f.wide === 0)!, heightAt), balancedRock(balanced[0], heightAt)];
  rocks.forEach((rock, n) => {
    const fine = rockMesh(rock, n === 2 ? 0.5 : 1.2).vertices;
    const coarse = rockMesh(rock, n === 2 ? 1.2 : 3).vertices;
    const off: number[] = [];
    for (let i = 0; i < coarse.length; i += 3 * 23) {
      let near = Infinity;
      for (let k = 0; k < fine.length; k += 3) near = Math.min(near, (fine[k] - coarse[i]) ** 2 + (fine[k + 1] - coarse[i + 1]) ** 2 + (fine[k + 2] - coarse[i + 2]) ** 2);
      off.push(Math.sqrt(near));
    }
    off.sort((a, b) => a - b);
    assert.ok(off[Math.floor(off.length * 0.95)] < 1.6, `rock ${n}: ${off[Math.floor(off.length * 0.95)].toFixed(2)} m apart`);
  });
});

test('a rock is closed: every edge belongs to two triangles, but for its foot under the ground', () => {
  for (const rock of [finRock(over[0], heightAt), balancedRock(balanced[0], heightAt)]) {
    const { vertices, indices } = rockMesh(rock, 1.5);
    const edges = new Map<string, number>();
    for (let i = 0; i < indices.length; i += 3) {
      for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
        const [p, q] = [indices[i + a], indices[i + b]];
        const key = p < q ? `${p},${q}` : `${q},${p}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    for (const [key, count] of edges) {
      if (count > 1) continue;
      const y = vertices[Number(key.split(',')[0]) * 3 + 1] - rock.base;
      assert.ok(y < 2.5, `an open edge ${y.toFixed(1)} m up`);
    }
  }
});

test('a car driven at a wall of rock is stopped by it', async () => {
  const f = fins.find((o) => o.wide === 0 && stage.roadDistance((o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2) < 79)!;
  const l = Math.hypot(f.x1 - f.x0, f.z1 - f.z0);
  const across = new Vector3(-(f.z1 - f.z0) / l, 0, (f.x1 - f.x0) / l);
  const middle = new Vector3((f.x0 + f.x1) / 2, 0, (f.z0 + f.z1) / 2);
  const sim = await SimWorld.create(stage.ground());
  const from = middle.clone().addScaledVector(across, -f.half * 2 - 14);
  sim.placeCar({ position: from.setY(heightAt(from.x, from.z) + 1), rotation: new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), across) });
  let furthest = -Infinity;
  for (let i = 0; i < 60 * 15; i++) {
    sim.tick({ steer: 0, throttle: 1, brake: 0, handbrake: false, shift: 0 });
    furthest = Math.max(furthest, sim.car.state.position.clone().sub(middle).dot(across));
  }
  assert.ok(furthest < 0, `through the wall: ${furthest.toFixed(1)} m past its middle`);
  assert.ok(furthest > -f.half * 2 - 8, `never got there: ${furthest.toFixed(1)} m`);
  sim.free();
});

test('the autopilot drives Arches to the finish', async (t) => {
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

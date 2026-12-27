/** Posts and flags the car knocks over, and the solid start and finish banners (src/sim/roadside.ts). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import type { Ground } from '../src/sim/ground.ts';
import { NO_INPUT } from '../src/sim/input.ts';
import { BANNER_POLE, KNOCK, type Pole } from '../src/sim/roadside.ts';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { SimWorld } from '../src/sim/world.ts';
import { STAGES } from '../tools/stage/stages.ts';

const load = (id: string) => new Stage(JSON.parse(readFileSync(new URL(`../assets/stages/${id}.json`, import.meta.url), 'utf8')) as StageData);

/** Flat asphalt with these poles; the car starts at x = 0, facing +x. */
const flat = (poles: Pole[]): Ground => ({
  shapes: [{ kind: 'box', centre: { x: 0, y: -0.5, z: 0 }, half: { x: 300, y: 0.5, z: 300 }, surface: 'asphalt', look: 'ground' }],
  poles,
  start: { x: 0, y: 0.1, z: 0 },
  halfSize: 300,
});
const pole = (kind: Pole['kind'], x: number, z: number): Pole => ({ kind, x, y: 0, z, dx: 1, dz: 0 });

/** Rolls the car forwards from `speed` m/s for a second; returns its speed at the end. */
function roll(sim: SimWorld, speed: number): number {
  sim.restart();
  for (let i = 0; i < 30; i++) sim.tick(NO_INPUT);
  sim.car.body.setLinvel({ x: speed, y: 0, z: 0 }, true);
  for (let i = 0; i < 60; i++) sim.tick(NO_INPUT);
  return sim.car.state.speed;
}

test('a post or flag in the way goes down once and costs a little speed; a restart puts it up again', async () => {
  const free = await SimWorld.create(flat([]));
  const sim = await SimWorld.create(flat([pole('post', 10, 0.8), pole('flag', 12, -0.8), pole('post', 10, 1.2)]));
  const lost = roll(free, 25) - roll(sim, 25);
  assert.deepEqual(sim.poles.knocks.map((k) => [k.pole, k.side]), [[0, 1], [1, -1]], 'the post 1.2 m to the side is missed');
  assert.ok(Math.abs(lost - 2 * KNOCK.speedLoss) < 0.1, `lost ${lost.toFixed(2)} m/s`);
  sim.restart();
  assert.equal(sim.poles.knocks.length, 0);
  roll(sim, 25);
  assert.equal(sim.poles.knocks.length, 2);
  free.free();
  sim.free();
});

test('a car in the air passes over a post, not over a flag', async () => {
  const sim = await SimWorld.create(flat([pole('post', 0, 0), pole('flag', 1, 0)]));
  sim.restart();
  sim.placeCar({ position: new Vector3(0, 2, 0), rotation: new Quaternion() });
  sim.tick(NO_INPUT);
  assert.deepEqual(sim.poles.knocks.map((k) => k.pole), [1]);
  sim.free();
});

test('posts and flags stand beside the road, never on it', () => {
  for (const { id } of STAGES) {
    const stage = load(id);
    const poles = stage.ground().poles!;
    assert.equal(poles.filter((p) => p.kind === 'flag').length, 2 * (stage.data.checkpoints.length - 1));
    for (const p of poles) {
      const off = Math.min(...stage.road.map((r) => Math.hypot(r.x - p.x, r.z - p.z))) - stage.width / 2;
      assert.ok(off > 0.6, `${id}: a ${p.kind} ${off.toFixed(2)} m from the asphalt`);
    }
  }
});

test('the start and finish banners’ poles stop the car', async () => {
  const stage = load('tuscany-1');
  const sim = await SimWorld.create(stage.ground());
  for (const s of [stage.data.start, stage.data.checkpoints.at(-1)!]) {
    for (const side of [-1, 1]) {
      const p = stage.at(s - 8);
      const line = stage.at(s);
      const off = side * (stage.width / 2 + BANNER_POLE.offset);
      const at = new Vector3(line.position.x - line.direction.z * off, 0, line.position.z + line.direction.x * off).addScaledVector(line.direction, -8);
      sim.placeCar({ position: new Vector3(at.x, p.position.y + 0.5, at.z), rotation: new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), line.direction) });
      for (let i = 0; i < 30; i++) sim.tick({ ...NO_INPUT, handbrake: true }); // it lands first
      sim.car.body.setLinvel({ x: line.direction.x * 20, y: 0, z: line.direction.z * 20 }, true);
      for (let i = 0; i < 40; i++) sim.tick(NO_INPUT);
      assert.ok(Math.abs(sim.car.state.speed) < 5, `still doing ${sim.car.state.speed.toFixed(1)} m/s after the pole`);
    }
  }
  sim.free();
});

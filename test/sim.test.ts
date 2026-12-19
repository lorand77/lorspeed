import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadPhysics, TICK_SECONDS } from '../src/sim/physics.ts';
import { Random } from '../src/sim/random.ts';

test('the same seed gives the same random numbers', () => {
  const a = new Random(42);
  const b = new Random(42);
  const c = new Random(43);
  const seqA = Array.from({ length: 100 }, () => a.next());
  const seqB = Array.from({ length: 100 }, () => b.next());
  const seqC = Array.from({ length: 100 }, () => c.next());
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  assert.ok(seqA.every((x) => x >= 0 && x < 1));
  // Pinned values: if these change, saved stages and replays would change too.
  const one = new Random(1);
  assert.deepEqual(
    [one.next(), one.next(), one.next()],
    [0.6270739405881613, 0.002735721180215478, 0.5274470399599522],
  );
});

test('Rapier runs in Node: a body falls about 4.9 m in one second', async () => {
  const RAPIER = await loadPhysics();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = TICK_SECONDS;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 100, 0));
  world.createCollider(RAPIER.ColliderDesc.ball(0.5), body);
  for (let i = 0; i < 60; i++) world.step();
  const fallen = 100 - body.translation().y;
  assert.ok(Math.abs(fallen - 4.9) < 0.2, `fell ${fallen} m`);
  world.free();
});

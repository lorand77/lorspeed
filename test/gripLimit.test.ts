/** The steering dot's grip limit (src/sim/gripLimit.ts) against the real car on flat asphalt. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gripLimit } from '../src/sim/gripLimit.ts';
import { NO_INPUT } from '../src/sim/input.ts';
import { testGround } from '../src/sim/testGround.ts';
import { SimWorld } from '../src/sim/world.ts';

test('up to the limit the car turns as much as one steers, beyond it hardly any more', async () => {
  const ground = testGround();
  ground.shapes = [{ kind: 'box', centre: { x: 0, y: -1, z: 0 }, half: { x: 2000, y: 1, z: 2000 }, surface: 'asphalt', look: 'ground' }];
  const sim = await SimWorld.create(ground);
  /** The turning rate after half a second at this steering, rad/s. */
  const turning = (kmh: number, steer: number, brake: number) => {
    sim.restart();
    for (let i = 0; i < 30; i++) sim.tick(NO_INPUT);
    sim.car.body.setLinvel({ x: kmh / 3.6, y: 0, z: 0 }, true);
    let sum = 0;
    for (let i = 0; i < 36; i++) {
      sim.tick({ ...NO_INPUT, steer, brake, throttle: brake ? 0 : 0.5 });
      if (i >= 20) sum += Math.abs(sim.car.body.angvel().y) / 16;
    }
    return sum;
  };
  for (const kmh of [100, 130, 160]) {
    for (const brake of [0, 1]) {
      const limit = gripLimit(kmh / 3.6);
      const [half, most, over] = [0.4, 0.8, 1.6].map((share) => turning(kmh, share * limit, brake));
      const text = `${kmh} km/h, brake ${brake}: ${half.toFixed(3)}, ${most.toFixed(3)}, ${over.toFixed(3)} rad/s`;
      // Twice the steering, about twice the turning; not on the brakes, where a light touch already turns more than asked.
      assert.ok(brake || most > 1.6 * half, text);
      assert.ok(over < 1.5 * most, text); // twice again, but not twice the turning
    }
  }
  sim.free();
});

test('less grip or more speed: a lower limit; crawling: all the steering', () => {
  assert.equal(gripLimit(0), 1);
  assert.equal(gripLimit(5), 1);
  assert.ok(gripLimit(20) > gripLimit(30) && gripLimit(30) > gripLimit(45));
  assert.ok(gripLimit(30, 0.6) < 0.7 * gripLimit(30));
});

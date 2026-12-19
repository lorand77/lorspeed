import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_INPUT, type CarInput } from '../src/sim/input.ts';
import { FixedStep } from '../src/sim/loop.ts';
import { TICK_SECONDS } from '../src/sim/physics.ts';
import { testGround } from '../src/sim/testGround.ts';
import { SimWorld } from '../src/sim/world.ts';

/** The test ground without its ramps and bumps: open flat asphalt. */
async function flatWorld(): Promise<SimWorld> {
  const ground = testGround();
  ground.shapes = ground.shapes.filter((s) => s.look === 'ground' || s.look === 'wall');
  return SimWorld.create(ground);
}

function drive(sim: SimWorld, seconds: number, input: Partial<CarInput>): void {
  for (let i = 0; i < seconds / TICK_SECONDS; i++) sim.tick({ ...NO_INPUT, ...input });
}

const kmh = (sim: SimWorld) => sim.car.state.speed * 3.6;

test('the car settles on its four wheels', async () => {
  const sim = await flatWorld();
  drive(sim, 2, {});
  assert.ok(sim.car.state.wheels.every((w) => w.onGround));
  assert.ok(Math.abs(kmh(sim)) < 0.5);
  sim.free();
});

test('the car accelerates forwards and shifts up', async () => {
  const sim = await flatWorld();
  drive(sim, 1, {});
  const x0 = sim.car.state.position.x;
  drive(sim, 6, { throttle: 1 });
  assert.ok(kmh(sim) > 100, `${kmh(sim)} km/h after 6 s`);
  assert.ok(sim.car.state.gear >= 3, `gear ${sim.car.state.gear}`);
  assert.ok(sim.car.state.position.x > x0 + 80, 'moved forwards (+x)');
  sim.free();
});

test('the brakes stop the car, then holding them reverses', async () => {
  const sim = await flatWorld();
  drive(sim, 5, { throttle: 1 });
  const from = kmh(sim);
  // Brake until (almost) stopped; from about 90 km/h that should take under 3 s.
  let ticks = 0;
  while (kmh(sim) > 1 && ticks < 600) {
    sim.tick({ ...NO_INPUT, brake: 1 });
    ticks++;
  }
  assert.ok(ticks * TICK_SECONDS < 3, `${from.toFixed(0)} km/h to 0 took ${(ticks * TICK_SECONDS).toFixed(1)} s`);
  drive(sim, 3, { brake: 1 });
  assert.equal(sim.car.state.gear, -1);
  assert.ok(kmh(sim) < -5, `reversing at ${kmh(sim)} km/h`);
  drive(sim, 2, { throttle: 1 });
  assert.ok(sim.car.state.gear > 0, 'gas takes it out of reverse');
  sim.free();
});

test('with nothing pressed the car rolls to a stop', async () => {
  const sim = await flatWorld();
  drive(sim, 3, { throttle: 1 });
  drive(sim, 40, {});
  assert.ok(Math.abs(kmh(sim)) < 1, `${kmh(sim)} km/h`);
  sim.free();
});

test('steering right turns right, left turns left', async () => {
  for (const steer of [1, -1]) {
    const sim = await flatWorld();
    drive(sim, 3, { throttle: 0.6 });
    const z0 = sim.car.state.position.z;
    drive(sim, 2, { throttle: 0.6, steer });
    // +z is the car's right at the start.
    const dz = sim.car.state.position.z - z0;
    assert.ok(steer > 0 ? dz > 5 : dz < -5, `steer ${steer}: moved ${dz} m sideways`);
    assert.ok(sim.car.state.wheels.every((w) => w.onGround), 'stays on its wheels');
    sim.free();
  }
});

test('the same inputs give exactly the same result', async () => {
  const run = async () => {
    const sim = await flatWorld();
    for (let i = 0; i < 600; i++) {
      // A varied input pattern, the same every run.
      const t = i * TICK_SECONDS;
      sim.tick({ steer: t > 3 ? (Math.floor(t) % 2 ? 0.8 : -0.6) : 0, throttle: t < 7 ? 1 : 0, brake: t > 8 ? 0.7 : 0, handbrake: t > 5 && t < 5.5 });
    }
    const { position, rotation } = sim.car.state;
    sim.free();
    return [position.x, position.y, position.z, rotation.x, rotation.y, rotation.z, rotation.w];
  };
  assert.deepEqual(await run(), await run());
});

test('the fixed step runs whole ticks and carries the remainder', () => {
  const loop = new FixedStep();
  let ticks = 0;
  const alpha = loop.advance(TICK_SECONDS * 2.5, () => ticks++);
  assert.equal(ticks, 2);
  assert.ok(Math.abs(alpha - 0.5) < 1e-9);
  loop.advance(TICK_SECONDS * 0.6, () => ticks++);
  assert.equal(ticks, 3);
  // A long stall doesn't run hundreds of ticks.
  loop.advance(10, () => ticks++);
  assert.equal(ticks, 3 + loop.maxTicksPerFrame);
});

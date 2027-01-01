import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { shiftHint, wheelRpm } from '../src/sim/drivetrain.ts';
import { NO_INPUT, type CarInput } from '../src/sim/input.ts';
import { FixedStep } from '../src/sim/loop.ts';
import { TICK_SECONDS } from '../src/sim/physics.ts';
import { testGround } from '../src/sim/testGround.ts';
import { CAR, type CarTuning } from '../src/sim/tuning.ts';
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

/** The biggest angle between where the car faces and where it goes, degrees, while braking in a bend. */
async function slideWhileBraking(tuning: CarTuning): Promise<number[]> {
  const ground = testGround();
  ground.shapes = [{ kind: 'box', centre: { x: 0, y: -1, z: 0 }, half: { x: 2000, y: 1, z: 2000 }, surface: 'asphalt', look: 'ground' }];
  const sim = await SimWorld.create(ground, tuning);
  const forward = new Vector3();
  const slides: number[] = [];
  for (const speed of [60, 100, 140]) {
    for (const steer of [-0.5, 0.3, 0.5, 1]) {
      for (const brake of [0.5, 1]) {
        for (const then of [steer, 0, -steer]) {
          sim.restart();
          drive(sim, 1, {});
          sim.car.body.setLinvel({ x: speed / 3.6, y: 0, z: 0 }, true);
          drive(sim, 1, { steer, throttle: 0.4 });
          let most = 0;
          for (let i = 0; i < 360; i++) {
            sim.tick({ ...NO_INPUT, steer: then, brake });
            const v = sim.car.body.linvel();
            if (Math.hypot(v.x, v.z) < 4) break;
            forward.set(1, 0, 0).applyQuaternion(sim.car.state.rotation);
            const angle = Math.atan2(forward.x * v.z - forward.z * v.x, forward.x * v.x + forward.z * v.z);
            most = Math.max(most, Math.abs(angle) * (180 / Math.PI));
          }
          slides.push(most);
        }
      }
    }
  }
  sim.free();
  return slides;
}

test('braking in a bend never spins the car', async () => {
  const worst = Math.max(...(await slideWhileBraking(CAR)));
  assert.ok(worst < 30, `slid to ${worst.toFixed(0)}°`);
  // The same without stability control does spin: the test would notice if it stopped working.
  const without = Math.max(...(await slideWhileBraking({ ...CAR, stability: { ...CAR.stability, strength: 0 } } as unknown as CarTuning)));
  assert.ok(without > 60, `without stability control only ${without.toFixed(0)}°`);
});

/** Flat asphalt, the car going straight at a speed. */
async function asphaltWorld(): Promise<{ sim: SimWorld; at: (speed: number) => void }> {
  const ground = testGround();
  ground.shapes = [{ kind: 'box', centre: { x: 0, y: -1, z: 0 }, half: { x: 2000, y: 1, z: 2000 }, surface: 'asphalt', look: 'ground' }];
  const sim = await SimWorld.create(ground);
  const at = (speed: number) => {
    sim.restart();
    drive(sim, 1, {});
    sim.car.body.setLinvel({ x: speed / 3.6, y: 0, z: 0 }, true);
    sim.tick(NO_INPUT); // so that the car's state has the speed too
  };
  return { sim, at };
}

test('braking with a little steering turns the car at most about twice as far as the steering asks', async () => {
  const { sim, at } = await asphaltWorld();
  const { maxAngle, falloffSpeed } = CAR.steering;
  const wheelbase = CAR.wheels[0].x - CAR.wheels[2].x;
  for (const speed of [60, 100, 140, 160]) {
    for (const steer of [0, 0.05, 0.1]) {
      at(speed);
      let turned = 0;
      let asked = 0; // speed × steering angle ÷ wheelbase, summed up
      for (let i = 0; i < 600 && sim.car.state.speed > 2; i++) {
        sim.tick({ ...NO_INPUT, steer, brake: 1 });
        const v = sim.car.state.speed;
        turned -= sim.car.body.angvel().y * TICK_SECONDS;
        asked += ((v * steer * maxAngle) / (1 + v / falloffSpeed) / wheelbase) * TICK_SECONDS;
      }
      assert.ok(sim.car.state.speed <= 2 && (steer === 0 || asked > 0.05), 'braked to a stop');
      const degrees = 180 / Math.PI;
      const text = `${speed} km/h, ${steer * 100}% steering: turned ${(turned * degrees).toFixed(0)}°, asked ${(asked * degrees).toFixed(0)}°`;
      assert.ok(turned * degrees < 2 * asked * degrees + 3, text);
      assert.ok(turned * degrees > 0.7 * asked * degrees - 1, text);
    }
  }
  sim.free();
});

test('letting go of the gas in a bend moves the tail, and a touch of brake catches it', async () => {
  const { sim, at } = await asphaltWorld();
  const forward = new Vector3();
  /** The angle between where the car faces and where it goes, degrees. */
  const tail = () => {
    const v = sim.car.body.linvel();
    forward.set(1, 0, 0).applyQuaternion(sim.car.state.rotation);
    return Math.abs(Math.atan2(forward.x * v.z - forward.z * v.x, forward.x * v.x + forward.z * v.z)) * (180 / Math.PI);
  };
  let furthest = 0;
  for (const speed of [80, 120, 160]) {
    for (const steer of [0.1, 0.15, 0.2, 0.5]) {
      at(speed);
      drive(sim, 1.2, { steer, throttle: 0.6 });
      let most = 0;
      for (let i = 0; i < 150; i++) {
        sim.tick({ ...NO_INPUT, steer });
        most = Math.max(most, tail());
      }
      const text = `${speed} km/h, ${steer * 100}% steering: the tail went out`;
      assert.ok(most < 28, `${text} ${most.toFixed(0)}°`);
      furthest = Math.max(furthest, most);
      at(speed);
      drive(sim, 1.2, { steer, throttle: 0.6 });
      drive(sim, 1, { steer });
      drive(sim, 1, { steer, brake: 0.5 });
      assert.ok(tail() < 8, `${text}, and after braking it was still ${tail().toFixed(0)}° out`);
    }
  }
  assert.ok(furthest > 12, `the tail only went out ${furthest.toFixed(0)}°: too easy`);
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
      sim.tick({ steer: t > 3 ? (Math.floor(t) % 2 ? 0.8 : -0.6) : 0, throttle: t < 7 ? 1 : 0, brake: t > 8 ? 0.7 : 0, handbrake: t > 5 && t < 5.5, shift: 0 });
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

test('manual gearbox: only the driver shifts, one gear a press, and the engine holds at its limit', async () => {
  const sim = await SimWorld.create(testGround());
  sim.car.manual = true;
  drive(sim, 1, {});
  drive(sim, 6, { throttle: 1 });
  const inFirst = sim.car.state.speed;
  assert.equal(sim.car.state.gear, 1, 'it never shifts by itself');
  assert.ok(sim.car.state.rpm > 6800, `at the limiter: ${sim.car.state.rpm.toFixed(0)} rpm`);
  drive(sim, TICK_SECONDS, { throttle: 1, shift: 1 });
  assert.equal(sim.car.state.gear, 2);
  drive(sim, 3, { throttle: 1 });
  assert.equal(sim.car.state.gear, 2);
  assert.ok(sim.car.state.speed > inFirst * 1.2, 'second is faster than first');
  drive(sim, 2 * TICK_SECONDS, { shift: -1 });
  assert.equal(sim.car.state.gear, 1, 'first is the lowest; reverse is the brake at a standstill');
  drive(sim, 9 * TICK_SECONDS, { shift: 1 });
  assert.equal(sim.car.state.gear, 5, 'fifth is the highest');
  drive(sim, 8, { brake: 1 });
  assert.equal(sim.car.state.gear, -1);
  drive(sim, 1, { throttle: 1 });
  assert.equal(sim.car.state.gear, 1, 'gas takes it out of reverse, into first');
  sim.free();
});

test('manual gearbox: pulling away in fifth is much slower than in first', async () => {
  const speeds: number[] = [];
  for (const ups of [0, 4]) {
    const sim = await SimWorld.create(testGround());
    sim.car.manual = true;
    drive(sim, 1, {});
    if (ups) drive(sim, ups * TICK_SECONDS, { shift: 1 });
    drive(sim, 2, { throttle: 1 });
    speeds.push(sim.car.state.speed);
    sim.free();
  }
  assert.ok(speeds[1] < speeds[0] * 0.5, `${speeds.map((v) => v.toFixed(1))} m/s`);
});

test('the shift hint: down in too high a gear even at full throttle, up near the limiter, never both ways in turn', async () => {
  const sim = await flatWorld();
  sim.car.manual = true;
  const hint = () => shiftHint(CAR, sim.car.state.gear, sim.car.state.rpm, sim.car.state.speed);
  drive(sim, 1, {});
  assert.equal(hint(), 0, 'standing in first');
  for (let i = 0; i < 2; i++) sim.tick({ ...NO_INPUT, shift: 1 });
  drive(sim, 1, { throttle: 1 });
  assert.equal(sim.car.state.gear, 3);
  assert.ok(sim.car.state.rpm > 3800, 'the slipping clutch keeps the engine up');
  assert.equal(hint(), -1, 'slow in third');
  sim.free();

  const top = CAR.gearbox.ratios.length;
  for (let speed = 0; speed < 70; speed += 0.5) {
    for (let gear = 1; gear <= top; gear++) {
      const h = shiftHint(CAR, gear, wheelRpm(CAR, gear, speed), speed);
      assert.ok(gear + h >= 1 && gear + h <= top, `gear ${gear} at ${speed} m/s: no such gear`);
      // Following the hint must not lead straight to the opposite one.
      if (h !== 0) assert.notEqual(shiftHint(CAR, gear + h, wheelRpm(CAR, gear + h, speed), speed), -h, `gear ${gear} at ${speed} m/s`);
    }
    assert.equal(shiftHint(CAR, -1, 4000, -speed), 0, 'reverse');
  }
});

/**
 * Cutting across the grass never pays (design.md §1): the off-road top speeds the cut check
 * assumes, the verge and the fields where they should be, the reset that doesn't skip road, and
 * on each fixed stage the real car driven across its most tempting cuts (tools/stage/cuts.ts).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { Autopilot } from '../src/sim/autopilot.ts';
import type { Ground } from '../src/sim/ground.ts';
import type { CarInput } from '../src/sim/input.ts';
import { StageRun } from '../src/sim/run.ts';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { VERGE_WIDTH } from '../src/sim/surfaces.ts';
import { SimWorld } from '../src/sim/world.ts';
import { CUT_TOLERANCE, CUTS_DRIVEN, driveCuts, OFF_ROAD_TOP } from '../tools/stage/cuts.ts';
import { STAGES } from '../tools/stage/stages.ts';

const load = (id: string) => new Stage(JSON.parse(readFileSync(new URL(`../assets/stages/${id}.json`, import.meta.url), 'utf8')) as StageData);
const kmh = (v: number) => (v * 3.6).toFixed(1);
const FULL: CarInput = { steer: 0, throttle: 1, brake: 0, handbrake: false, shift: 0 };
const NONE: CarInput = { steer: 0, throttle: 0, brake: 0, handbrake: false, shift: 0 };

/** Flat ground of one surface; `edge` = the distance to a road's edge everywhere (verge tests). */
function flat(edge?: number): Ground {
  const n = 300;
  return {
    shapes: [{ kind: 'heightfield', x0: -600, z0: -600, cell: 4, nx: n, nz: n, heights: new Float32Array(n * n), surface: 'field', look: 'ground' }],
    start: { x: -550, y: 0.45, z: 0 },
    halfSize: 0,
    roadEdgeDistance: edge === undefined ? undefined : () => edge,
  };
}

/** Speed after holding full throttle, from standstill and from 100 km/h. */
async function topSpeeds(ground: Ground, seconds: number): Promise<number[]> {
  const sim = await SimWorld.create(ground);
  const out: number[] = [];
  for (const start of [0, 100 / 3.6]) {
    sim.restart();
    for (let i = 0; i < 30; i++) sim.tick(NONE);
    sim.car.body.setLinvel({ x: start, y: 0, z: 0 }, true);
    for (let i = 0; i < seconds * 60; i++) sim.tick(FULL);
    out.push(sim.car.state.speed);
  }
  sim.free();
  return out;
}

test('off the road the car is no faster than the cut check assumes', async () => {
  const field = await topSpeeds(flat(), 20);
  for (const v of field) assert.ok(v <= OFF_ROAD_TOP.field, `field: ${kmh(v)} km/h, the cut check assumes ${kmh(OFF_ROAD_TOP.field)}`);
  // Slow, but not a wall: the fields still let you drive back to the road.
  assert.ok(field[0] > 18 / 3.6, `field: only ${kmh(field[0])} km/h`);
  for (const v of await topSpeeds(flat(1), 20)) assert.ok(v <= OFF_ROAD_TOP.verge, `verge: ${kmh(v)} km/h, the cut check assumes ${kmh(OFF_ROAD_TOP.verge)}`);
});

test('the verge is beside the road, the fields beyond it', async () => {
  const stage = load('tuscany-1');
  const sim = await SimWorld.create(stage.ground());
  const at = (s: number, lateral: number) => {
    const p = stage.at(s);
    const x = p.position.x - p.direction.z * lateral;
    const z = p.position.z + p.direction.x * lateral;
    const rotation = new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), p.direction);
    sim.placeCar({ position: new Vector3(x, stage.terrainHeight(x, z) + 0.6, z), rotation });
    for (let i = 0; i < 40; i++) sim.tick(NONE);
    return new Set(sim.car.state.wheels.map((w) => w.surface));
  };
  const edge = stage.width / 2;
  assert.deepEqual(at(600, 0), new Set(['asphalt']));
  assert.deepEqual(at(600, edge + VERGE_WIDTH / 2 + 0.2), new Set(['verge']));
  assert.deepEqual(at(600, -(edge + VERGE_WIDTH / 2 + 0.2)), new Set(['verge']));
  assert.deepEqual(at(600, edge + VERGE_WIDTH + 4), new Set(['field']));
  sim.free();
});

test('a reset puts the car back where it left the road, not level with where it is', async () => {
  const stage = load('tuscany-2');
  const sim = await SimWorld.create(stage.ground());
  const run = new StageRun(stage);
  const driver = new Autopilot(stage);
  while (run.progress < 400) {
    sim.tick(run.carInput(driver.input(sim.car.state), sim.car.state));
    run.update(sim.car.state);
  }
  const left = run.lastOnRoad;
  // As if it had driven across a field: 30 m beside the road, 300 m further on.
  const p = stage.at(left + 300);
  const x = p.position.x - p.direction.z * 30;
  const z = p.position.z + p.direction.x * 30;
  sim.placeCar({ position: new Vector3(x, stage.terrainHeight(x, z) + 0.6, z), rotation: new Quaternion() });
  sim.tick(NONE);
  run.update(sim.car.state);
  assert.ok(run.progress > left + 250, 'level with the road 300 m on');
  const s = run.resetPoint();
  assert.ok(s !== null && Math.abs(s - left) < 1, `reset to ${s?.toFixed(0)} m, left the road at ${left.toFixed(0)} m`);
  sim.free();
});

for (const spec of STAGES) {
  test(`${spec.id}: no cut across the grass pays`, async () => {
    const cuts = await driveCuts(load(spec.id));
    assert.equal(cuts.length, CUTS_DRIVEN);
    for (const c of cuts) assert.ok(c.saved <= CUT_TOLERANCE, `cutting from ${c.from} to ${c.to} m (${c.across.toFixed(0)} m of grass) saves ${c.saved.toFixed(2)} s`);
  });
}

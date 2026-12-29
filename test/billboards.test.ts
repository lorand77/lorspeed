/** The billboards for the other Lor games: which stand where and when, and that they are solid (src/sim/billboards.ts). */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { BILLBOARD, type Billboard, LORCRAFT_FROM } from '../src/sim/billboards.ts';
import { DAY_MS } from '../src/sim/daily.ts';
import { NO_INPUT } from '../src/sim/input.ts';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { SimWorld } from '../src/sim/world.ts';
import { DAILY_BILLBOARDS, dailyBillboard } from '../tools/stage/billboards.ts';
import { STAGES } from '../tools/stage/stages.ts';

const load = (id: string) => JSON.parse(readFileSync(new URL(`../assets/stages/${id}.json`, import.meta.url), 'utf8')) as StageData;
const files = STAGES.map((s) => load(s.id));
const BEFORE = LORCRAFT_FROM - 1;

test('every design stands on one fixed stage, and has its picture', () => {
  const all = files.flatMap((f) => f.billboards!.flatMap((b) => (b.then ? [b.design, b.then] : [b.design])));
  assert.deepEqual([...all].sort(), [...DAILY_BILLBOARDS].sort());
  assert.equal(new Set(all).size, 16);
  for (const d of all) assert.ok(existsSync(new URL(`../assets/billboards/${d}.webp`, import.meta.url)), d);
  STAGES.forEach((s, i) => assert.deepEqual(files[i].billboards!.map(({ design, then }) => (then ? { design, then } : { design })), s.billboards, s.id));
});

test('LorCraft has no sign before 4 January 2027; then four take the place of others, so every stage keeps two', () => {
  assert.equal(new Date(LORCRAFT_FROM).toISOString(), '2027-01-04T00:00:00.000Z');
  const isCraft = (b: Billboard) => b.design.startsWith('craft');
  let craft = 0;
  for (const f of files) {
    const before = new Stage(f, BEFORE).billboards;
    const after = new Stage(f, LORCRAFT_FROM).billboards;
    assert.equal(before.length, 2, f.id);
    assert.equal(before.filter(isCraft).length, 0, f.id);
    const place = ({ x, z, fx, fz }: Billboard) => ({ x, z, fx, fz });
    assert.deepEqual(after.map(place), before.map(place), `${f.id}: the same places`);
    craft += after.filter(isCraft).length;
  }
  assert.equal(craft, 4);
});

test('the Daily Stage has another design every day; LorCraft’s from its first day', () => {
  const first = LORCRAFT_FROM / DAY_MS;
  for (let n = first - 30; n < first; n++) assert.ok(!dailyBillboard(n).startsWith('craft'), `${n - first}`);
  const days = Array.from({ length: 16 }, (_, i) => dailyBillboard(first + i));
  assert.equal(new Set(days).size, 16);
  for (let n = first - 30; n < first + 30; n++) assert.notEqual(dailyBillboard(n), dailyBillboard(n + 1));
});

test('they stand clear of the road and the checkpoints and face the driver', () => {
  for (const f of files) {
    const stage = new Stage(f, LORCRAFT_FROM);
    const at = stage.billboards.map((b) => stage.project(b.x, b.z));
    stage.billboards.forEach((b, i) => {
      for (const k of [-0.5, 0, 0.5]) {
        const gap = stage.roadDistance(b.x + b.fz * k * BILLBOARD.width, b.z - b.fx * k * BILLBOARD.width) - stage.width / 2;
        assert.ok(gap >= 3.9, `${f.id} ${b.design}: ${gap.toFixed(1)} m from the asphalt`);
      }
      const { direction, s } = at[i];
      assert.ok(b.fx * direction.x + b.fz * direction.z < -0.7, `${f.id} ${b.design} faces the driver`);
      assert.ok([f.start, ...f.checkpoints].every((c) => Math.abs(c - s) > 25), `${f.id} ${b.design} at ${s.toFixed(0)} m`);
      if (i > 0) assert.ok(s - at[i - 1].s > 300, `${f.id}: ${(s - at[i - 1].s).toFixed(0)} m apart`);
    });
  }
});

test('a billboard’s post stops the car', async () => {
  const stage = new Stage(files[0], BEFORE);
  const b = stage.billboards[0];
  const drive = async (s: Stage) => {
    const sim = await SimWorld.create(s.ground());
    // Towards the left post from 12 m in front, at 72 km/h.
    const x = b.x - b.fz * BILLBOARD.legs + b.fx * 12;
    const z = b.z + b.fx * BILLBOARD.legs + b.fz * 12;
    sim.placeCar({ position: new Vector3(x, s.terrainHeight(x, z) + 0.6, z), rotation: new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), new Vector3(-b.fx, 0, -b.fz)) });
    for (let i = 0; i < 20; i++) sim.tick(NO_INPUT);
    sim.car.body.setLinvel({ x: -b.fx * 20, y: 0, z: -b.fz * 20 }, true);
    for (let i = 0; i < 60; i++) sim.tick(NO_INPUT);
    const p = sim.car.state.position;
    const gone = (b.x - p.x) * b.fx + (b.z - p.z) * b.fz;
    sim.free();
    return gone; // m past the board
  };
  const free = await drive(new Stage({ ...files[0], billboards: [] }));
  const blocked = await drive(stage);
  assert.ok(free > 3, `without it the car gets ${free.toFixed(1)} m past`);
  assert.ok(blocked < 0, `with it the car gets ${blocked.toFixed(1)} m past`);
});

/** The billboards for the other Lor games: which stand where and when, and that they are solid (src/sim/billboards.ts). */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { type Billboard, BILLBOARD, LORCRAFT_FROM } from '../src/sim/billboards.ts';
import { DAY_MS } from '../src/sim/daily.ts';
import { NO_INPUT } from '../src/sim/input.ts';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { SimWorld } from '../src/sim/world.ts';
import { comingTime, dailySigns, Obstacles, PER_STAGE } from '../tools/stage/billboards.ts';
import { STAGES } from '../tools/stage/stages.ts';

const load = (id: string) => JSON.parse(readFileSync(new URL(`../assets/stages/${id}.json`, import.meta.url), 'utf8')) as StageData;
const files = STAGES.map((s) => load(s.id));
const BEFORE = LORCRAFT_FROM - 1;
const game = (design: string) => design.split('-')[0];
const count = (designs: string[]) => Object.fromEntries(['chess', 'conquest', 'civ', 'craft'].map((g) => [g, designs.filter((d) => game(d) === g).length]));

test('five on every fixed stage, as the list says; every design stands somewhere and has its picture', () => {
  STAGES.forEach((s, i) => {
    assert.equal(files[i].billboards!.length, PER_STAGE, s.id);
    assert.deepEqual(files[i].billboards!.map(({ design, then }) => (then ? { design, then } : { design })), s.billboards!.map(({ place: _, ...sign }) => sign), s.id);
  });
  const all = new Set(files.flatMap((f) => f.billboards!.flatMap((b) => (b.then ? [b.design, b.then] : [b.design]))));
  assert.equal(all.size, 16);
  for (const d of all) assert.ok(existsSync(new URL(`../assets/billboards/${d}.webp`, import.meta.url)), d);
});

test('the games have ten each; on 4 January 2027 LorCraft takes all of LorCiv’s places', () => {
  assert.equal(new Date(LORCRAFT_FROM).toISOString(), '2027-01-04T00:00:00.000Z');
  const at = (now: number) => files.map((f) => new Stage(f, now).billboards);
  const [before, after] = [at(BEFORE), at(LORCRAFT_FROM)];
  assert.deepEqual(count(before.flat().map((b) => b.design)), { chess: 10, conquest: 10, civ: 10, craft: 0 });
  assert.deepEqual(count(after.flat().map((b) => b.design)), { chess: 10, conquest: 10, civ: 0, craft: 10 });
  const place = ({ x, z, fx, fz }: Billboard) => ({ x, z, fx, fz });
  assert.deepEqual(after.flat().map(place), before.flat().map(place), 'the same places');
  for (const list of after) {
    assert.equal(game(list[0].design), 'craft', 'the first one on every stage');
    assert.equal(new Set(list.map((b) => b.design)).size, PER_STAGE, 'no design twice on a stage');
  }
});

test('a Daily Stage has five designs, none of them the day before; the games take turns', () => {
  const first = LORCRAFT_FROM / DAY_MS;
  for (let n = first - 30; n < first + 30; n++) {
    const today = dailySigns(n).map((s) => s.design);
    assert.equal(new Set([...today, ...dailySigns(n + 1).map((s) => s.design)]).size, 2 * PER_STAGE);
    const three = [0, 1, 2].flatMap((i) => dailySigns(n + i));
    assert.deepEqual(count(three.map((s) => s.design)), { chess: 5, conquest: 5, civ: 5, craft: 0 });
    for (const { design, then } of three) assert.equal(then !== undefined && game(then) === 'craft', game(design) === 'civ');
  }
  assert.equal(game(dailySigns(first)[0].then!), 'craft', 'LorCraft first on its opening day');
});

test('they stand clear of the road, at the end of a straight, and come straight towards the driver', () => {
  for (const f of files) {
    const stage = new Stage(f, BEFORE);
    const view = new Obstacles(stage.ground().shapes.filter((s) => s.kind !== 'block'), stage);
    let last = -Infinity;
    for (const b of stage.billboards) {
      const { s } = stage.project(b.x, b.z);
      const name = `${f.id} ${b.design} at ${s.toFixed(0)} m`;
      for (const k of [-0.5, -0.25, 0, 0.25, 0.5]) {
        const gap = stage.roadDistance(b.x + b.fz * k * BILLBOARD.width, b.z - b.fx * k * BILLBOARD.width) - stage.width / 2;
        assert.ok(gap >= 5.5, `${name}: ${gap.toFixed(1)} m from the asphalt`);
      }
      assert.ok(s - last >= 290, `${name}: ${(s - last).toFixed(0)} m after the one before`);
      last = s;
      const time = comingTime(stage, b, s, (from, to) => view.sees(from, to));
      assert.ok(time > 2, `${name}: ${time.toFixed(1)} s`);
    }
  }
});

test('a billboard’s post stops the car', async () => {
  const stage = new Stage(files[0], BEFORE);
  const b = stage.billboards[0];
  const drive = async (s: Stage) => {
    const sim = await SimWorld.create(s.ground());
    // Towards one of the middle posts from 12 m in front, at 72 km/h.
    const x = b.x - b.fz * BILLBOARD.legs[2] + b.fx * 12;
    const z = b.z + b.fx * BILLBOARD.legs[2] + b.fz * 12;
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

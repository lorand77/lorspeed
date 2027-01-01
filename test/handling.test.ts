/**
 * The version of the driving (src/sim/handling.ts) goes up with every change of the driving, or a page
 * left open since before the change could post times from the old car. Every build runs this first
 * (package.json), so a forgotten version can't be deployed.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { HANDLING } from '../src/sim/handling.ts';
import { RESET_PENALTY_SECONDS } from '../src/sim/run.ts';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { SURFACES, VERGE_WIDTH } from '../src/sim/surfaces.ts';
import { testGround } from '../src/sim/testGround.ts';
import { CAR } from '../src/sim/tuning.ts';
import { SimWorld } from '../src/sim/world.ts';

/** The driving as it is at this version: both change together. */
const KNOWN = { handling: 2, fingerprint: '87c21103d2e6' };

/** To the millimetre, so that another processor's last digit makes no difference. What a thing looks like doesn't count. */
const rounded = (key: string, value: unknown) => (key === 'look' ? undefined : typeof value === 'number' ? Math.round(value * 1000) : value);

/**
 * A short text that changes with the numbers, the physics code (where a fixed drive ends up), and the
 * fixed stages: their roads, and everything the car stands on or can hit (land, rocks, trees, walls, posts).
 */
async function fingerprint(): Promise<string> {
  const sim = await SimWorld.create(testGround());
  const drive: string[] = [];
  for (let i = 0; i < 60 * 20; i++) {
    const t = i / 60;
    sim.tick({ steer: t > 3 ? (Math.floor(t) % 2 ? 0.4 : -0.3) : 0, throttle: t % 5 < 3.5 ? 1 : 0, brake: t % 5 > 4 ? 0.8 : 0, handbrake: t > 11 && t < 11.5, shift: 0 });
    if (i % 60 === 59) drive.push(Object.values(sim.car.state.position).map((v) => (v as number).toFixed(2)).join());
  }
  sim.free();
  const hash = createHash('sha256').update(JSON.stringify([CAR, SURFACES, VERGE_WIDTH, RESET_PENALTY_SECONDS, drive]));
  const stages = JSON.parse(readFileSync(path.join(ROOT, 'assets/stages/index.json'), 'utf8')) as { id: string }[];
  for (const { id } of stages) {
    const data = JSON.parse(readFileSync(path.join(ROOT, `assets/stages/${id}.json`), 'utf8')) as StageData;
    hash.update(JSON.stringify([id, data.start, data.checkpoints, data.road]));
    const { shapes, poles } = new Stage(data).ground();
    for (const shape of shapes) {
      // The long lists of numbers on their own: as text they would take seconds.
      const { heights, vertices, indices, ...rest } = shape as { heights?: Float32Array; vertices?: Float32Array; indices?: Uint32Array };
      hash.update(JSON.stringify(rest, rounded));
      for (const list of [heights, vertices]) if (list) hash.update(Int32Array.from(list, (v) => Math.round(v * 1000)));
      if (indices) hash.update(indices);
    }
    hash.update(JSON.stringify(poles, rounded));
  }
  return hash.digest('hex').slice(0, 12);
}

test('the version of the driving is raised when the driving changes', async () => {
  const now = await fingerprint();
  assert.equal(
    `${HANDLING} ${now}`,
    `${KNOWN.handling} ${KNOWN.fingerprint}`,
    `The driving or a stage changed: raise HANDLING in src/sim/handling.ts by one, and in test/handling.test.ts set KNOWN to the new version and '${now}'. (Only a new stage was added: change just the fingerprint.)`,
  );
});

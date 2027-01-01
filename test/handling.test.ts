/**
 * The version of the driving (src/sim/handling.ts) goes up with every change of the driving, or a page
 * left open since before the change could post times from the old car.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { HANDLING } from '../src/sim/handling.ts';
import { RESET_PENALTY_SECONDS } from '../src/sim/run.ts';
import type { StageData } from '../src/sim/stage.ts';
import { SURFACES } from '../src/sim/surfaces.ts';
import { testGround } from '../src/sim/testGround.ts';
import { CAR } from '../src/sim/tuning.ts';
import { SimWorld } from '../src/sim/world.ts';

/** The driving as it is at this version: both change together. */
const KNOWN = { handling: 1, fingerprint: 'a3288a724b10' };

/** A short text that changes with the numbers, the physics code (where a fixed drive ends up), and the fixed stages' roads. */
async function fingerprint(): Promise<string> {
  const sim = await SimWorld.create(testGround());
  const drive: string[] = [];
  for (let i = 0; i < 60 * 20; i++) {
    const t = i / 60;
    sim.tick({ steer: t > 3 ? (Math.floor(t) % 2 ? 0.4 : -0.3) : 0, throttle: t % 5 < 3.5 ? 1 : 0, brake: t % 5 > 4 ? 0.8 : 0, handbrake: t > 11 && t < 11.5, shift: 0 });
    if (i % 60 === 59) drive.push(Object.values(sim.car.state.position).map((v) => (v as number).toFixed(2)).join());
  }
  sim.free();
  const stages = (JSON.parse(readFileSync(path.join(ROOT, 'assets/stages/index.json'), 'utf8')) as { id: string }[]).map(({ id }) => {
    const { start, checkpoints, road } = JSON.parse(readFileSync(path.join(ROOT, `assets/stages/${id}.json`), 'utf8')) as StageData;
    return { id, start, checkpoints, road };
  });
  return createHash('sha256').update(JSON.stringify([CAR, SURFACES, RESET_PENALTY_SECONDS, drive, stages])).digest('hex').slice(0, 12);
}

test('the version of the driving is raised when the driving changes', async () => {
  assert.equal(
    `${HANDLING} ${await fingerprint()}`,
    `${KNOWN.handling} ${KNOWN.fingerprint}`,
    'The driving changed: raise HANDLING in src/sim/handling.ts by one and put both new values in KNOWN here. Only a new stage was added: change just the fingerprint.',
  );
});

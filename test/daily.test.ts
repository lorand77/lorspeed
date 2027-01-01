/**
 * The Daily Stage: its dates and seeds, the server that has it made and hands it out
 * (server/daily.ts), its leaderboard's day, the real tool once, and the guest's free run.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { createDaily } from '../server/daily.ts';
import { silentLog } from '../server/log.ts';
import { dailyId, DAY_MS, dayOf, dayOfDaily } from '../src/sim/daily.ts';
import { HANDLING } from '../src/sim/handling.ts';
import type { StageData } from '../src/sim/stage.ts';
import { DAILY_REGIONS, dailySpec, STAGES } from '../tools/stage/stages.ts';
import { withServer } from './serverHelper.ts';

const model = JSON.parse(readFileSync(path.join(ROOT, 'assets', 'stages', 'tuscany-1.json'), 'utf8')) as StageData;
const NOON = Date.parse('2026-12-25T12:00:00Z');
const HOUR = 3_600_000;

/** A Daily Stage in a throwaway folder with a clock to move; "making" copies Val d'Orcia. */
async function withDaily(fn: (t: { daily: ReturnType<typeof createDaily>; dir: string; made: string[]; clock: { now: number; fail: boolean } }) => Promise<void>) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lorspeed-daily-'));
  const made: string[] = [];
  const clock = { now: NOON, fail: false };
  const make = async (day: string) => {
    if (clock.fail) throw new Error('no luck');
    made.push(day);
    writeFileSync(path.join(dir, `${dailyId(day)}.json`), JSON.stringify({ ...model, id: dailyId(day), name: dailySpec(day).name }));
  };
  try {
    await fn({ daily: createDaily({ dir, log: silentLog, now: () => clock.now, make }), dir, made, clock });
  } finally {
    rmSync(dir, { recursive: true });
  }
}

/** A believable run of a day's (copied) stage. */
function run(day: string, speed = 30) {
  const splits = model.checkpoints.map((s) => Math.round(((s - model.start) / speed) * 1000) / 1000);
  return { stage: dailyId(day), time: splits[splits.length - 1], splits, resets: 0, device: 'gamepad', gearbox: 'automatic', handling: HANDLING };
}

test('a day has its own id, place name and seeds; only real days have an id', () => {
  assert.equal(dayOfDaily('daily-2026-12-25'), '2026-12-25');
  for (const id of ['tuscany-1', 'daily-2026-02-30', 'daily-2026-13-01', 'daily-', 'daily-2026-12-25.json', '../daily-2026-12-25']) assert.equal(dayOfDaily(id), null, id);
  assert.equal(dayOf(Date.parse('2026-12-25T23:59:59.999Z')), '2026-12-25');
  const a = dailySpec('2026-12-25');
  const b = dailySpec('2026-12-26');
  assert.deepEqual(a, dailySpec('2026-12-25'));
  assert.ok(b.seed - a.seed >= 50, 'the seeds tried for one day must not reach the next day’s');
  assert.notEqual(a.name, b.name);
  const names = DAILY_REGIONS.flatMap((r) => r.lands.flatMap((l) => l.names));
  assert.equal(new Set(names).size, names.length);
  assert.ok(STAGES.every((s) => !names.includes(s.name)));
});

test('the regions take turns day by day, and Utah’s lands take turns within it', () => {
  const start = Date.parse('2026-12-31T00:00:00Z');
  const specs = Array.from({ length: 366 }, (_, i) => dailySpec(dayOf(start + i * DAY_MS)));
  assert.deepEqual(specs.slice(0, 7).map((s) => s.land ?? 'tuscany'), ['tuscany', 'bryce', 'tuscany', 'monument-valley', 'tuscany', 'arches', 'tuscany']);
  assert.deepEqual(specs.slice(0, 2).map((s) => s.region), ['Tuscany', 'Utah']);
  // Each day's name belongs to its land, and none comes back within two months.
  const last = new Map<string, number>();
  specs.forEach((s, i) => {
    const lands = DAILY_REGIONS.find((r) => r.region === s.region)!.lands;
    assert.ok(lands.find((l) => l.land === s.land)!.names.includes(s.name), `${s.name} in ${s.land}`);
    assert.ok(i - (last.get(s.name) ?? -Infinity) > 60, `${s.name} again after ${i - last.get(s.name)!} days`);
    last.set(s.name, i);
  });
});

test('today’s and tomorrow’s stages are made once; tomorrow’s is a secret; old files go', () =>
  withDaily(async ({ daily, dir, made, clock }) => {
    writeFileSync(path.join(dir, 'daily-2026-12-01.json'), '{}');
    writeFileSync(path.join(dir, 'notes.txt'), 'not a stage');
    assert.equal(daily.today(), null);
    await Promise.all([daily.ensure(), daily.ensure()]);
    await daily.ensure();
    assert.deepEqual(made, ['2026-12-25', '2026-12-26']);
    assert.deepEqual(readdirSync(dir).sort(), ['daily-2026-12-25.json', 'daily-2026-12-26.json', 'notes.txt']);
    assert.equal(daily.today()?.stage.id, 'daily-2026-12-25');
    assert.equal(daily.today()?.endsIn, 12 * 3600);
    assert.equal(daily.get('daily-2026-12-26'), undefined);

    // Midnight: the next one is there at once, and the one after is made at the next look.
    clock.now = NOON + 12 * HOUR;
    assert.equal(daily.today()?.stage.id, 'daily-2026-12-26');
    assert.equal(daily.today()?.endsIn, 24 * 3600);
    await daily.ensure();
    assert.deepEqual(made.slice(2), ['2026-12-27']);
  }));

test('making it failed: /health says so only once today has none, and it is tried again', () =>
  withDaily(async ({ daily, clock }) =>
    withServer(async (s) => {
      assert.equal((await s.get('/api/daily')).status, 503);
      assert.equal((await s.get('/health')).status, 200, 'not made yet is no fault');
      clock.fail = true;
      await daily.ensure();
      assert.equal((await s.get('/health')).status, 503);
      clock.fail = false;
      await daily.ensure();
      assert.equal((await s.get('/health')).status, 200);
      assert.equal((await s.get('/api/daily')).status, 200);
      // Tomorrow's fails: today is still fine.
      clock.now += DAY_MS;
      clock.fail = true;
      await daily.ensure();
      assert.equal((await s.get('/health')).status, 200);
    }, { daily }),
  ));

test('each day has a board of its own, and takes times until an hour after midnight', () =>
  withDaily(async ({ daily, clock }) => {
    await daily.ensure();
    await withServer(async (s) => {
      const today = await s.get('/api/daily');
      assert.equal(today.body.day, '2026-12-25');
      assert.equal((today.body.stage as { name: string }).name, dailySpec('2026-12-25').name);
      assert.equal((await s.get('/api/daily/daily-2026-12-25')).body.id, 'daily-2026-12-25');
      for (const id of ['daily-2026-12-26', 'daily-2026-12-24', 'tuscany-1', '..%2Fdaily-2026-12-25']) assert.equal((await s.get(`/api/daily/${id}`)).status, 404, id);
      assert.equal((await s.get('/api/boards/daily-2026-12-26')).status, 404);

      const player = async (name: string) => {
        s.forget();
        assert.equal((await s.post('/api/register', { username: name, password: 'secret1' })).status, 201);
      };
      await player('Early');
      assert.equal((await s.post('/api/runs', run('2026-12-26'))).status, 400, 'tomorrow can’t be driven');
      const first = await s.post('/api/runs', run('2026-12-25'));
      assert.deepEqual([first.status, first.body.rank, first.body.total], [200, 1, 1]);
      assert.deepEqual(Object.keys((await s.get('/api/bests')).body.bests as object), ['daily-2026-12-25']);

      // 00:59: a run from before midnight still counts, on yesterday's board.
      clock.now = NOON + 12 * HOUR + 59 * 60_000;
      await player('Late');
      const late = await s.post('/api/runs', run('2026-12-25', 28));
      assert.deepEqual([late.status, late.body.rank, late.body.total], [200, 2, 2]);
      assert.equal((await s.get('/api/boards/daily-2026-12-26')).body.total, 0);

      // 01:01: over. The board can still be read; it's no longer among the player's bests.
      clock.now += 2 * 60_000;
      await player('TooLate');
      const over = await s.post('/api/runs', run('2026-12-25'));
      assert.equal(over.status, 400);
      assert.match(String(over.body.error), /Daily Stage is over/);
      assert.equal((await s.post('/api/runs', run('2026-12-26'))).status, 200, 'the refused one doesn’t hold up the next');
      assert.equal((await s.get('/api/boards/daily-2026-12-25')).body.total, 2);
      await s.post('/api/login', { username: 'Early', password: 'secret1' });
      assert.deepEqual((await s.get('/api/bests')).body.bests, {});
    }, { daily });
  }));

test('the real tool, started by the server, makes a stage that can be handed out', async () => {
  const dir = path.join(mkdtempSync(path.join(os.tmpdir(), 'lorspeed-daily-')), 'made', 'by-the-tool');
  // Tomorrow's is there already, so only one is made (it takes several seconds).
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'daily-2026-12-27.json'), '{}');
  try {
    const daily = createDaily({ dir, log: silentLog, now: () => NOON + DAY_MS });
    await daily.ensure();
    assert.ok(existsSync(path.join(dir, 'daily-2026-12-26.json')));
    assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.part')), []);
    const { stage } = daily.today()!;
    // This day's lies in Bryce Canyon, the land that needs the most tries.
    assert.deepEqual([stage.id, stage.name, stage.region, stage.checkpoints], ['daily-2026-12-26', dailySpec('2026-12-26').name, 'Utah', 4]);
    assert.ok(stage.length > 2700 && stage.length < 3800, `${stage.length} m`);
  } finally {
    rmSync(path.join(dir, '..', '..'), { recursive: true });
  }
});

test('a guest: one free run of today’s stage, and a new one after midnight', async (t) => {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  });
  t.mock.timers.enable({ apis: ['Date'], now: NOON });
  let day: string | null = '2026-12-25';
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url === '/api/me') return Response.json(null);
    if (!day) return Response.json({ error: 'not ready' }, { status: 503 });
    return Response.json({ day, endsIn: 12 * 3600, stage: { id: dailyId(day), name: 'Pienza' } });
  });
  const { Account } = await import('../src/net/account.ts');
  const account = new Account();
  await account.start();
  assert.ok(account.guest);
  assert.ok(account.canDrive('daily-2026-12-25'));
  assert.ok(!account.canDrive('tuscany-1'));
  account.useFreeRun();
  assert.ok(!account.canDrive('daily-2026-12-25'));

  // Before the end nothing is asked; after it, the new stage arrives with a new free run.
  day = '2026-12-26';
  account.keepDailyFresh();
  assert.equal(account.daily?.day, '2026-12-25');
  t.mock.timers.tick(12 * HOUR + 2000);
  const changed = new Promise<void>((resolve) => (account.onChange = resolve));
  account.keepDailyFresh();
  await changed;
  assert.ok(account.canDrive('daily-2026-12-26'));
  assert.ok(!account.canDrive('daily-2026-12-25'));

  // A server without one yet: the free run is on Val d'Orcia meanwhile.
  day = null;
  const early = new Account();
  await early.start();
  assert.equal(early.daily, null);
  assert.equal(early.freeStage, 'tuscany-1');
});

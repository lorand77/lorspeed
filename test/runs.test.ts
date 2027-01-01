/**
 * Runs and leaderboards (server/runs.ts): posting a time, personal bests, ranks, the board around
 * the player, the guest's "That would be #N", and the plausibility check, on the real stages.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { ROOT } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { loadStages, MAX_AVERAGE_SPEED, OLD_VERSION, runProblem } from '../server/runs.ts';
import type { RunPost } from '../server/runs.ts';
import { GhostRecorder } from '../src/sim/ghost.ts';
import { HANDLING } from '../src/sim/handling.ts';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { withServer } from './serverHelper.ts';
import type { Started } from './serverHelper.ts';

const stages = loadStages(ROOT);
const facts = stages.get('tuscany-1')!;

/** A believable run of Val d'Orcia at `speed` m/s all the way. */
function run(speed: number, extra: Partial<RunPost> = {}): RunPost {
  const splits = facts.checkpoints.map((s) => Math.round(((s - facts.start) / speed) * 1000) / 1000);
  return { stage: 'tuscany-1', time: splits[splits.length - 1], splits, resets: 0, device: 'gamepad', handling: HANDLING, ...extra };
}

async function player(s: Started, name: string): Promise<void> {
  s.forget();
  assert.equal((await s.post('/api/register', { username: name, password: 'secret1' })).status, 201);
}

test('the fixed stages are known to the server, with their checkpoints', () => {
  assert.deepEqual([...stages.keys()], ['tuscany-1', 'tuscany-2', 'tuscany-3', 'utah-1', 'utah-2', 'utah-3']);
  assert.ok(facts.checkpoints.length >= 2 && facts.checkpoints.every((c) => c > facts.start));
});

test('a believable run passes; impossible ones are refused', () => {
  assert.equal(runProblem(stages, run(30)), null);
  assert.equal(runProblem(stages, run(MAX_AVERAGE_SPEED * 1.1)), 'too fast to checkpoint 1');
  assert.equal(runProblem(stages, run(30, { stage: 'nowhere' })), 'unknown stage');
  assert.equal(runProblem(stages, { ...run(30), splits: run(30).splits.slice(1) }), 'bad splits');
  const shuffled = run(30);
  [shuffled.splits[0], shuffled.splits[1]] = [shuffled.splits[1], shuffled.splits[0]];
  assert.equal(runProblem(stages, shuffled), 'splits out of order');
  assert.equal(runProblem(stages, { ...run(30), time: 10 }), 'finish split is not the time');
  assert.equal(runProblem(stages, run(30, { device: 'cheat-engine' })), 'bad device');
  for (const device of ['gamepad', 'keyboard', 'tilt', 'touch']) assert.equal(runProblem(stages, run(30, { device })), runProblem(stages, run(30)));
  assert.equal(runProblem(stages, run(30, { resets: -1 })), 'bad resets');
  assert.equal(runProblem(stages, run(30, { gearbox: 'cvt' })), 'bad gearbox');
  assert.equal(runProblem(stages, null), 'unknown stage');
});

test('posting needs an account; a faster run becomes the best, a slower one does not', () =>
  withServer(async (s) => {
    assert.equal((await s.post('/api/runs', run(30))).status, 401);
    await player(s, 'Vroom_7');
    const first = await s.post('/api/runs', run(30));
    assert.equal(first.status, 200);
    assert.equal(first.body.improved, true);
    assert.equal(first.body.previousBest, null);
    assert.equal(first.body.rank, 1);
    assert.equal(first.body.total, 1);

    const slower = await s.post('/api/runs', run(25));
    assert.equal(slower.status, 429, 'too soon after the last one');
  }));

test('ranks, the board around the player and the guest preview', () =>
  withServer(async (s) => {
    // Five players at 20, 22, 24, 26, 28 m/s: the fastest is first.
    const names = ['Slowest', 'Fourth', 'Third', 'Second', 'Fastest'];
    for (const [i, name] of names.entries()) {
      await player(s, name);
      const r = await s.post('/api/runs', run(20 + 2 * i, { device: i % 2 ? 'keyboard' : 'gamepad' }));
      assert.equal(r.status, 200);
    }
    const board = await s.get('/api/boards/tuscany-1');
    const top = board.body.top as { rank: number; username: string; time: number; me?: boolean; device: string }[];
    assert.equal(board.body.total, 5);
    assert.deepEqual(top.map((r) => r.username), ['Fastest', 'Second', 'Third', 'Fourth', 'Slowest']);
    assert.deepEqual(top.map((r) => r.rank), [1, 2, 3, 4, 5]);
    assert.ok(top[0].time < top[1].time);
    // Logged in as Fastest (the last to sign up): marked, and the rows around.
    assert.equal(top[0].me, true);
    assert.equal((board.body.me as { rank: number }).rank, 1);
    assert.deepEqual((board.body.near as { username: string }[]).map((r) => r.username), ['Fastest', 'Second', 'Third']);

    // A guest: no "me", and what a time would rank.
    await s.post('/api/logout');
    const guest = await s.get('/api/boards/tuscany-1');
    assert.equal(guest.body.me, null);
    assert.deepEqual(guest.body.near, []);
    const between = (top[1].time + top[2].time) / 2;
    const would = await s.get(`/api/boards/tuscany-1/rank?time=${between}`);
    assert.deepEqual(would.body, { rank: 3, total: 6 });
    assert.equal((await s.get('/api/boards/nowhere')).status, 404);

    // Bests of a player, with their rank.
    await s.post('/api/login', { username: 'Third', password: 'secret1' });
    const bests = (await s.get('/api/bests')).body.bests as Record<string, { rank: number; total: number; splits: number[] }>;
    assert.deepEqual(Object.keys(bests), ['tuscany-1']);
    assert.equal(bests['tuscany-1'].rank, 3);
    assert.equal(bests['tuscany-1'].splits.length, facts.checkpoints.length);
  }));

test('a better run moves the player up, and says from where', () =>
  withServer(async (s) => {
    await player(s, 'Quick');
    await s.post('/api/runs', run(30));
    await player(s, 'Climber');
    const first = await s.post('/api/runs', run(20));
    assert.equal(first.body.rank, 2);
    // One post per player every 10 s: move the clock on.
    const later = Date.now;
    Date.now = () => later() + 11_000;
    try {
      const better = await s.post('/api/runs', run(40));
      assert.equal(better.body.improved, true);
      assert.equal(better.body.previousRank, 2);
      assert.equal(better.body.rank, 1);
      assert.ok((better.body.previousBest as number) > (better.body.best as { time: number }).time);
    } finally {
      Date.now = later;
    }
  }));

test('a deactivated player leaves the board, and comes back with it', () =>
  withServer(async (s) => {
    await player(s, 'Hidden');
    await s.post('/api/runs', run(30));
    const user = s.db.userByName('Hidden')!;
    s.db.setDeactivated(user.id, new Date().toISOString());
    assert.equal((await s.get('/api/boards/tuscany-1')).body.total, 0);
    s.db.setDeactivated(user.id, null);
    assert.equal((await s.get('/api/boards/tuscany-1')).body.total, 1);
  }));

test('one leaderboard for both gearboxes, each time says which; a run without one was automatic', () =>
  withServer(async (s) => {
    for (const [name, speed, gearbox] of [['Stick', 28, 'manual'], ['Auto', 26, 'automatic'], ['OldPage', 24, undefined]] as const) {
      await player(s, name);
      assert.equal((await s.post('/api/runs', run(speed, { gearbox }))).status, 200);
    }
    const top = (await s.get('/api/boards/tuscany-1')).body.top as { username: string; gearbox: string }[];
    assert.deepEqual(top.map((r) => [r.username, r.gearbox]), [['Stick', 'manual'], ['Auto', 'automatic'], ['OldPage', 'automatic']]);
  }));

test('a time driven with another version of the car is refused, and leaves nothing behind', () =>
  withServer(async (s) => {
    assert.deepEqual((await s.get('/api/version')).body, { handling: HANDLING });
    await player(s, 'Sleeper');
    // undefined: a page from before the versions. Its run may not even fit the stage any more.
    for (const old of [run(40, { handling: undefined }), run(40, { handling: HANDLING - 1 }), run(40, { handling: HANDLING + 1 }), { ...run(40, { handling: undefined }), splits: [1] }]) {
      const r = await s.post('/api/runs', old);
      assert.deepEqual([r.status, r.body.error], [400, OLD_VERSION]);
    }
    // The game keeps a time it is told to try again with (src/game.ts): not this one.
    assert.doesNotMatch(OLD_VERSION, /reached|try again/i);
    assert.equal((await s.get('/api/boards/tuscany-1')).body.total, 0);
    assert.equal((await s.post('/api/runs', run(30))).status, 200, 'the page loaded again: posted at once');
  }));

/** The drive of `run(speed)`: along the middle of the road at that speed. */
function ghostOf(speed: number): string {
  const stage = new Stage(JSON.parse(readFileSync(path.join(ROOT, 'assets/stages/tuscany-1.json'), 'utf8')) as StageData);
  const recorder = new GhostRecorder();
  const finish = run(speed).time;
  let tick = 0;
  for (; tick / 60 < finish; tick++) recorder.tick(tick / 60, stage.pose(facts.start + (speed * tick) / 60, 0.4));
  return recorder.finish(stage.pose(facts.start + (speed * tick) / 60, 0.4))!;
}

test('ghosts: the player’s own and the fastest one there is; one that doesn’t fit is left out', () =>
  withServer(async (s) => {
    type Reply = { time: number; data: string; rank?: number; username?: string; me?: boolean } | null;
    const ghost = async (whose: string) => (await s.get(`/api/ghosts/tuscany-1/${whose}`)).body.ghost as Reply;
    assert.equal(await ghost('top'), null);
    assert.equal((await s.get('/api/ghosts/tuscany-1/me')).status, 401);
    assert.equal((await s.get('/api/ghosts/nowhere/top')).status, 404);

    const drive = ghostOf(30);
    await player(s, 'Haunted');
    assert.equal((await s.post('/api/runs', run(30, { ghost: drive }))).status, 200);
    assert.deepEqual(await ghost('me'), { time: run(30).time, data: drive });
    assert.deepEqual(await ghost('top'), { time: run(30).time, data: drive, rank: 1, username: 'Haunted', me: true });

    // Faster, but with someone else's (slower) drive, or none: the time counts, the ghost doesn't.
    await player(s, 'Borrower');
    assert.equal((await s.post('/api/runs', run(35, { ghost: drive }))).body.rank, 1);
    await player(s, 'Garbler');
    assert.equal((await s.post('/api/runs', run(33, { ghost: 'boo!' }))).body.rank, 2);
    assert.equal(await ghost('me'), null);
    const top = await ghost('top');
    assert.deepEqual([top!.rank, top!.username, top!.me], [3, 'Haunted', undefined]);

    // A better time replaces the old drive, even with none of its own.
    await s.post('/api/login', { username: 'Haunted', password: 'secret1' });
    const now = Date.now;
    Date.now = () => now() + 11_000;
    try {
      assert.equal((await s.post('/api/runs', run(31))).body.improved, true);
    } finally {
      Date.now = now;
    }
    assert.equal(await ghost('me'), null);
  }));

test('a database from before the manual gearbox opens: its times stay and count as automatic', () => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'lorspeed-'));
  const file = path.join(folder, 'old.sqlite');
  try {
    const old = openDb(file);
    const id = old.insertUser('Veteran', 'x');
    old.insertRun(id, 'tuscany-1', 90000, [90], 0, 'gamepad', 'automatic');
    old.setBest(id, 'tuscany-1', 90000, [90], 'gamepad', 'automatic');
    old.raw.exec('ALTER TABLE runs DROP COLUMN gearbox; ALTER TABLE bests DROP COLUMN gearbox; ALTER TABLE bests DROP COLUMN ghost');
    old.close();
    for (let opened = 0; opened < 2; opened++) {
      const db = openDb(file);
      const [row] = db.boardTop('tuscany-1', 10);
      assert.deepEqual([row.username, row.time_ms, row.gearbox], ['Veteran', 90000, 'automatic']);
      assert.equal(db.topGhost('tuscany-1'), undefined);
      assert.equal((db.raw.prepare('SELECT gearbox FROM runs').get() as { gearbox: string }).gearbox, 'automatic');
      db.close();
    }
  } finally {
    rmSync(folder, { recursive: true });
  }
});

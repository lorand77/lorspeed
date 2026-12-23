/**
 * Runs and leaderboards (server/runs.ts): posting a time, personal bests, ranks, the board around
 * the player, the guest's "That would be #N", and the plausibility check, on the real stages.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { loadStages, MAX_AVERAGE_SPEED, runProblem } from '../server/runs.ts';
import type { RunPost } from '../server/runs.ts';
import { withServer } from './serverHelper.ts';
import type { Started } from './serverHelper.ts';

const stages = loadStages(ROOT);
const facts = stages.get('tuscany-1')!;

/** A believable run of Val d'Orcia at `speed` m/s all the way. */
function run(speed: number, extra: Partial<RunPost> = {}): RunPost {
  const splits = facts.checkpoints.map((s) => Math.round(((s - facts.start) / speed) * 1000) / 1000);
  return { stage: 'tuscany-1', time: splits[splits.length - 1], splits, resets: 0, device: 'gamepad', ...extra };
}

async function player(s: Started, name: string): Promise<void> {
  s.forget();
  assert.equal((await s.post('/api/register', { username: name, password: 'secret1' })).status, 201);
}

test('the fixed stages are known to the server, with their checkpoints', () => {
  assert.deepEqual([...stages.keys()], ['tuscany-1', 'tuscany-2', 'tuscany-3']);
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
  assert.equal(runProblem(stages, run(30, { resets: -1 })), 'bad resets');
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

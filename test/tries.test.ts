/** Unfinished runs (server/tries.ts), how the boards and profiles show them, and the overall leaderboard (server/overall.ts). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { loadStages } from '../server/runs.ts';
import { pointsFor } from '../src/championship.ts';
import { HANDLING } from '../src/sim/handling.ts';
import { withServer } from './serverHelper.ts';
import type { Started } from './serverHelper.ts';

const facts = loadStages(ROOT).get('tuscany-1')!;
const LENGTH = Math.round(facts.checkpoints.at(-1)! - facts.start);
const common = { stage: 'tuscany-1', device: 'gamepad', gearbox: 'manual', handling: HANDLING };

async function player(s: Started, name: string): Promise<number> {
  s.forget();
  return ((await s.post('/api/register', { username: name, password: 'secret1' })).body as { id: number }).id;
}
/** A try that started `ago` seconds ago and has got `metres` far. */
async function drive(s: Started, user: number, metres: number, ago: number, seconds = ago) {
  assert.equal((await s.post('/api/tries/start', common)).status, 200);
  s.db.raw.prepare('UPDATE tries SET started_at = started_at - ? WHERE user_id = ?').run(ago * 1000, user);
  return s.post('/api/tries', { ...common, metres, seconds });
}
const unfinished = async (s: Started) => (await s.get('/api/boards/tuscany-1')).body.unfinished;
const totals = async (s: Started, name: string) => ((await s.get(`/api/players/${name}`)).body as { totals: { seconds: number; metres: number; runs: number } }).totals;

test('a try shows under the board as far as the furthest got, and every try adds its distance and time', () =>
  withServer(async (s) => {
    const ana = await player(s, 'Ana');
    await drive(s, ana, LENGTH / 2, 60);
    // Told again (a phone put away twice): the same try, not another.
    await s.post('/api/tries', { ...common, metres: LENGTH / 2, seconds: 60 });
    await drive(s, ana, LENGTH / 4, 30);
    const row = { username: 'Ana', percent: 50, device: 'gamepad', gearbox: 'manual' };
    assert.deepEqual(await unfinished(s), [{ ...row, me: true }]);
    const t = await totals(s, 'Ana');
    assert.ok(Math.abs(t.metres - LENGTH * 0.75) <= 1);
    assert.deepEqual([t.seconds, t.runs], [90, 0]);
    assert.deepEqual((await s.get('/api/players/Ana')).body.tried, { 'tuscany-1': 50 });

    // One who only started, and one who is nobody to the others any more.
    const ben = await player(s, 'Ben');
    await s.post('/api/tries/start', common);
    assert.deepEqual(await unfinished(s), [row, { ...row, username: 'Ben', percent: 0, me: true }]);
    s.db.setDeactivated(ben, '2027-01-02T00:00:00Z');
    s.forget();
    assert.deepEqual(await unfinished(s), [row]);
  }));

test('finishing moves the player up among the times, and the finished try counts once', () =>
  withServer(async (s) => {
    const ana = await player(s, 'Ana');
    await drive(s, ana, LENGTH / 2, 60);
    const splits = facts.checkpoints.map((c) => Math.round(((c - facts.start) / 25) * 1000) / 1000);
    await s.post('/api/tries/start', common);
    await s.post('/api/tries', { ...common, metres: 100, seconds: 4 }); // looked away halfway
    assert.equal((await s.post('/api/runs', { ...common, time: splits.at(-1), splits, resets: 0 })).status, 200);
    await s.post('/api/tries', { ...common, metres: 2000, seconds: 60 }); // nothing is under way any more
    const board = (await s.get('/api/boards/tuscany-1')).body as { total: number; unfinished: unknown[] };
    assert.deepEqual([board.total, board.unfinished], [1, []]);
    const t = await totals(s, 'Ana');
    assert.ok(Math.abs(t.metres - LENGTH * 1.5) <= 1, String(t.metres));
    assert.deepEqual([t.seconds, t.runs], [60 + Math.round(splits.at(-1)!), 1]);
    assert.deepEqual((await s.get('/api/players/Ana')).body.tried, {});
  }));

test('a try is not believed beyond the time since its start, nor without one; guests and old pages are refused', () =>
  withServer(async (s) => {
    const ana = await player(s, 'Ana');
    await s.post('/api/tries', { ...common, metres: 1000, seconds: 60 });
    assert.equal((await totals(s, 'Ana')).metres, 0);
    await drive(s, ana, 1e6, 10, 1e6);
    const t = await totals(s, 'Ana');
    assert.ok(t.seconds >= 15 && t.seconds <= 16 && t.metres <= 65 * 16, JSON.stringify(t));
    for (const bad of [{ metres: -1, seconds: 1 }, { metres: 'x', seconds: 1 }, { metres: 1 }, { metres: 1, seconds: 1, handling: HANDLING - 1 }, { metres: 1, seconds: 1, stage: 'nowhere' }, { metres: 1, seconds: 1, device: 'brain' }]) {
      assert.equal((await s.post('/api/tries', { ...common, ...bad })).status, 400, JSON.stringify(bad));
    }
    s.forget();
    assert.equal((await s.post('/api/tries/start', common)).status, 401);
  }));

test('unfinished kilometres count towards Long Way Round', () =>
  withServer(async (s) => {
    const ana = await player(s, 'Ana');
    s.db.raw.prepare("INSERT INTO tries (user_id, stage, length, device, gearbox, metres) VALUES (?, 'utah-1', 3000, 'gamepad', 'manual', 49000)").run(ana);
    const earned = (await drive(s, ana, 1500, 60)).body.earned as { key: string; tier: number }[];
    assert.deepEqual(earned.map((e) => [e.key, e.tier]), [['long_way', 1]]);
    assert.deepEqual((await drive(s, ana, 1500, 60)).body.earned, []);
    assert.equal(((await s.get('/api/achievements')).body.progress as Record<string, number>).long_way, 52);
  }));

test('the overall board: points for places on the fixed stages, and every player there is', () =>
  withServer(async (s) => {
    assert.deepEqual([1, 2, 10, 11, 400].map(pointsFor), [25, 18, 1, 1, 1]);
    const [ana, ben, cat] = ['Ana', 'Ben', 'Cat'].map((n) => s.db.insertUser(n, 'x'));
    s.db.insertUser('New', 'x');
    const gone = s.db.insertUser('Gone', 'x');
    const best = (user: number, stage: string, ms: number) => s.db.setBest(user, stage, ms, [ms / 1000], 'gamepad', 'automatic');
    best(gone, 'tuscany-1', 80_000);
    s.db.setDeactivated(gone, '2027-01-02T00:00:00Z');
    best(ana, 'tuscany-1', 90_000);
    best(ben, 'tuscany-1', 95_000);
    best(ana, 'utah-1', 99_000);
    best(ben, 'utah-1', 98_000);
    best(cat, 'daily-2026-12-25', 90_000); // Daily Stages give no points
    const body = (await s.get('/api/overall')).body as { rows: { rank: number | null; username: string; points: number; places: Record<string, number> }[] };
    assert.deepEqual(body.rows.map((r) => [r.rank, r.username, r.points, r.places]), [[1, 'Ben', 43, { 'tuscany-1': 2, 'utah-1': 1 }], [1, 'Ana', 43, { 'tuscany-1': 1, 'utah-1': 2 }], [null, 'New', 0, {}], [null, 'Cat', 0, {}]]);
    assert.doesNotMatch(JSON.stringify(body), /T\d\d:|"id"|password/);
  }));

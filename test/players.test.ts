/** A player's profile (server/players.ts): the sums, the places, and what it keeps to itself. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withServer } from './serverHelper.ts';

type Profile = {
  username: string;
  joined: string;
  totals: Record<'seconds' | 'metres' | 'runs' | 'days' | 'firsts' | 'podiums', number>;
  bests: Record<string, { time: number; rank: number; total: number; device: string; gearbox: string }>;
  earned: { key: string; tier: number }[];
  secrets: number;
  progress: Record<string, number>;
};

test('a profile: totals over all runs, bests with their places, for guests too', () =>
  withServer(async (s) => {
    const fast = s.db.insertUser('Fast', 'x');
    const slow = s.db.insertUser('Slow', 'x');
    const drive = (user: number, stage: string, ms: number, resets = 0) => {
      s.db.insertRun(user, stage, ms, [ms / 1000], resets, 'gamepad', 'manual', 3000);
      if (ms < (s.db.bestOf(user, stage)?.time_ms ?? Infinity)) s.db.setBest(user, stage, ms, [ms / 1000], 'gamepad', 'manual');
    };
    drive(fast, 'tuscany-1', 90_000);
    drive(fast, 'utah-1', 150_000);
    drive(slow, 'tuscany-1', 120_000, 2);
    drive(slow, 'tuscany-1', 100_000);
    drive(slow, 'daily-2026-12-25', 130_000);
    drive(slow, 'daily-2026-12-25', 140_000);

    const res = await s.get('/api/players/sLOW');
    const p = res.body as Profile;
    assert.equal(res.status, 200);
    assert.equal(p.username, 'Slow');
    // 490 s on the clock, 10 of them added for resets. First on the Daily Stage, second on the other.
    assert.deepEqual(p.totals, { seconds: 480, metres: 12_000, runs: 4, days: 1, firsts: 1, podiums: 2 });
    // The old Daily Stage's board is closed: counted, but not listed.
    assert.deepEqual(p.bests, { 'tuscany-1': { time: 100, rank: 2, total: 2, device: 'gamepad', gearbox: 'manual' } });
    assert.equal(p.progress.rally_driver, 4);

    const nobody = (await s.get('/api/players/Nobody')).status;
    s.db.setDeactivated(slow, '2027-01-02T00:00:00Z');
    assert.deepEqual([nobody, (await s.get('/api/players/Slow')).status], [404, 404]);
    s.db.insertUser('Parked', 'x');
    assert.deepEqual(((await s.get('/api/players/Parked')).body as Profile).totals, { seconds: 0, metres: 0, runs: 0, days: 0, firsts: 0, podiums: 0 });
  }));

test('a profile tells no dates but the month of joining, and secret achievements only to those who have them', () =>
  withServer(async (s) => {
    const other = s.db.insertUser('Other', 'x');
    s.db.addAchievement(other, 'podium', 1, '2027-01-01T10:00:00Z');
    s.db.addAchievement(other, 'wrong_way', 1, '2027-01-01T11:00:00Z');
    s.db.addAchievement(other, 'ten_tenths', 1, '2027-01-01T12:00:00Z');
    const see = async () => (await s.get('/api/players/Other')).body as Profile;

    const guest = await see();
    assert.match(guest.joined, /^\d{4}-\d{2}$/);
    assert.deepEqual([guest.earned, guest.secrets], [[{ key: 'podium', tier: 1 }], 2]);
    assert.doesNotMatch(JSON.stringify(guest), /wrong_way|ten_tenths|T1\d:00|password|"id"/);

    const { id } = (await s.post('/api/register', { username: 'Viewer', password: 'secret1' })).body as { id: number };
    s.db.addAchievement(id, 'wrong_way', 1, '2027-01-01T13:00:00Z');
    const viewer = await see();
    assert.deepEqual([viewer.earned.map((e) => e.key), viewer.secrets], [['podium', 'wrong_way'], 1]);
  }));

/**
 * The achievements: the list (src/achievements.ts), what earns them (server/achievements.ts), and what
 * a recorded drive shows (src/sim/driveFeats.ts).
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { Career } from '../server/achievements.ts';
import { ROOT } from '../server/config.ts';
import { openDb, type RunRow } from '../server/db.ts';
import { loadStages, type RunPost } from '../server/runs.ts';
import { ACHIEVEMENTS, describe, tierOf } from '../src/achievements.ts';
import { type DriveFeats, driveFeats, type RoadFacts } from '../src/sim/driveFeats.ts';
import { decodeGhost, GhostRecorder } from '../src/sim/ghost.ts';
import { HANDLING } from '../src/sim/handling.ts';
import { withServer } from './serverHelper.ts';

const stages = loadStages(ROOT);
const IDS = [...stages.keys()];
const row = (extra: Partial<RunRow> = {}): RunRow => ({ user_id: 1, stage: 'tuscany-1', time_ms: 100_000, resets: 0, gearbox: 'automatic', created_at: '2027-01-01 12:00:00', metres: 3000, ghost: null, ...extra });
const PLAIN: DriveFeats = { topSpeedKmh: 120, longestSlide: 0, onAsphalt: false, backwards: false };

/** Everything these runs earn, as "key" or "key:tier". */
function earnedBy(runs: Partial<RunRow>[], feats: DriveFeats | null = null): string[] {
  const career = new Career(IDS);
  return runs.flatMap((r) => career.add(row(r), null, feats).map((e) => (e.tier > 1 ? `${e.key}:${e.tier}` : e.key)));
}

test('the list: every name, icon and key once, and every number filled in', () => {
  for (const field of ['key', 'name', 'icon'] as const) assert.equal(new Set(ACHIEVEMENTS.map((a) => a[field])).size, ACHIEVEMENTS.length, field);
  for (const a of ACHIEVEMENTS) {
    assert.equal(a.desc.includes('{n}'), a.tiers !== undefined || a.n !== undefined, a.key);
    assert.doesNotMatch(describe(a), /[{}]/);
    if (a.tiers) assert.ok(a.tiers[0] < a.tiers[1] && a.tiers[1] < a.tiers[2], a.key);
  }
  const long = ACHIEVEMENTS.find((a) => a.key === 'long_way')!;
  assert.deepEqual([0, 49, 50, 999, 1000].map((n) => tierOf(long, n)), [0, 0, 1, 2, 3]);
  assert.equal(describe(long, 3), 'Drive 1,000 km in finished runs.');
});

test('days in a row: a missed day starts again, two runs on a day count once', () => {
  const days = (...d: number[]) => earnedBy(d.map((n) => ({ stage: `daily-2027-01-${String(n).padStart(2, '0')}` })));
  assert.ok(days(1).includes('early_bird'));
  assert.ok(!days(1, 1, 2).includes('regular'));
  assert.ok(!days(1, 2, 4, 5).includes('regular'));
  assert.ok(days(1, 2, 4, 5, 6).includes('regular'));
  assert.ok(days(1, 2, 3, 4, 5, 6, 7).includes('regular:2'));
  assert.ok(earnedBy([{ stage: 'daily-2026-12-31' }, { stage: 'daily-2027-01-01' }, { stage: 'daily-2027-01-02' }]).includes('regular'), 'over New Year');
});

test('clean runs, milestones and places', () => {
  const ten = Array.from({ length: 10 }, () => ({}));
  assert.ok(!earnedBy([{ resets: 1 }]).includes('spotless'));
  assert.ok(earnedBy(ten).includes('steady_hands') && earnedBy(ten).includes('rally_driver'));
  assert.ok(!earnedBy([...ten.slice(5), { resets: 1 }, ...ten.slice(5)]).includes('steady_hands'));
  assert.ok(earnedBy(ten.concat(ten.slice(3))).includes('long_way'), '17 × 3 km');
  // The first time on a stage beats nothing; a slower one neither.
  const faster = (count: number) => Array.from({ length: count }, (_, i) => ({ time_ms: 100_000 - i * 1000 }));
  assert.ok(!earnedBy(faster(10)).includes('never_satisfied'));
  assert.ok(earnedBy(faster(11)).includes('never_satisfied'));

  const all = (resets: number) => IDS.map((stage) => ({ stage, resets }));
  assert.deepEqual(['tuscan_sun', 'wild_west', 'globetrotter'].map((k) => earnedBy(all(0)).includes(k)), [true, true, true]);
  assert.deepEqual(['tuscan_sun', 'wild_west', 'globetrotter'].map((k) => earnedBy(all(1)).includes(k)), [true, true, false]);
  assert.ok(!earnedBy(all(0).slice(1)).includes('tuscan_sun'));
});

test('photo finish, manual against automatic, and the secret ones', () => {
  const second = (a: Partial<RunRow>, b: Partial<RunRow>) => earnedBy([a, b]);
  assert.ok(second({ time_ms: 90_000 }, { time_ms: 89_951 }).includes('photo_finish'));
  assert.ok(!second({ time_ms: 90_000 }, { time_ms: 89_950 }).includes('photo_finish'));
  assert.ok(!second({ time_ms: 90_000 }, { time_ms: 90_000 }).includes('photo_finish'));
  const manual = { gearbox: 'manual' };
  assert.ok(second({}, { ...manual, time_ms: 99_000 }).includes('man_machine'));
  assert.ok(!second({}, { ...manual, time_ms: 101_000 }).includes('man_machine'));
  assert.ok(!second(manual, { ...manual, time_ms: 90_000 }).includes('man_machine'), 'no automatic time to beat');
  assert.ok(!second({}, { ...manual, time_ms: 90_000, stage: 'utah-1' }).includes('man_machine'), 'another stage');
  assert.ok(earnedBy([{ time_ms: 600_001 }]).includes('sunday_driver') && !earnedBy([{ time_ms: 600_000 }]).includes('sunday_driver'));
  assert.ok(earnedBy([{ resets: 10 }]).includes('ten_tenths') && !earnedBy([{ resets: 9 }]).includes('ten_tenths'));
});

test('the style ones come from the drive', () => {
  const style = (feats: Partial<DriveFeats>, run: Partial<RunRow> = {}) => earnedBy([run], { ...PLAIN, ...feats });
  assert.deepEqual(['sideways', 'flat_out', 'glued', 'wrong_way'].filter((k) => style({}).includes(k)), []);
  assert.ok(style({ longestSlide: 1.5 }).includes('sideways') && !style({ longestSlide: 1.4 }).includes('sideways'));
  assert.ok(style({ topSpeedKmh: 200 }).includes('flat_out') && !style({ topSpeedKmh: 199.9 }).includes('flat_out'));
  assert.ok(style({ onAsphalt: true }).includes('glued') && !style({ onAsphalt: true }, { resets: 1 }).includes('glued'));
  assert.ok(style({ backwards: true }).includes('wrong_way'));
});

/** A straight road along +x, and a 10 s drive on it at 30 m/s: `turned` and `aside` at each moment, degrees and m. */
const ROAD: RoadFacts = { points: Array.from({ length: 200 }, (_, i) => [i * 2, 0, 0]).flat(), spacing: 2, width: 7.2 };
function drive({ speed = 30, turned = () => 0, aside = () => 0 }: { speed?: number; turned?: (t: number) => number; aside?: (t: number) => number }): DriveFeats {
  const recorder = new GhostRecorder();
  const pose = (t: number) => ({ position: new Vector3(20 + speed * t, 0.4, aside(t)), rotation: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (turned(t) * Math.PI) / 180) });
  for (let i = 0; i < 600; i++) recorder.tick(i / 60, pose(i / 60));
  return driveFeats(decodeGhost(recorder.finish(pose(10)))!, 10, ROAD);
}

test('a recorded drive shows the top speed, slides, wheels on the grass and the way the car faced', () => {
  const plain = drive({});
  assert.ok(Math.abs(plain.topSpeedKmh - 108) < 0.5, `${plain.topSpeedKmh} km/h`);
  assert.deepEqual([plain.longestSlide, plain.onAsphalt, plain.backwards], [0, true, false]);

  const between = (from: number, to: number, angle: number) => (t: number) => (t > from && t < to ? angle : 0);
  const slide = drive({ turned: between(3, 5, 40) }).longestSlide;
  assert.ok(slide > 1.7 && slide < 2.2, `a 2 s slide: ${slide} s`);
  assert.ok(drive({ turned: between(3, 5, -40) }).longestSlide > 1.7, 'to either side');
  assert.equal(drive({ turned: between(3, 5, 25) }).longestSlide, 0, 'not far enough');
  assert.equal(drive({ turned: between(3, 5, 170) }).longestSlide, 0, 'a spin is no slide');
  assert.equal(drive({ speed: 10, turned: between(3, 5, 40) }).longestSlide, 0, 'too slow');

  // The asphalt's edge is 3.6 m from the middle, the wheels about 0.73 m from the car's.
  assert.equal(drive({ aside: between(4, 5, 2.8) }).onAsphalt, true);
  assert.equal(drive({ aside: between(4, 5, 3.1) }).onAsphalt, false);
  assert.equal(drive({ turned: (t) => (t > 9 ? 180 : 0) }).backwards, true);
  assert.equal(drive({ turned: (t) => (t > 9 ? 90 : 0) }).backwards, false);
});

const facts = stages.get('tuscany-1')!;
function run(speed: number, extra: Partial<RunPost> = {}): RunPost {
  const splits = facts.checkpoints.map((s) => Math.round(((s - facts.start) / speed) * 1000) / 1000);
  return { stage: 'tuscany-1', time: splits[splits.length - 1], splits, resets: 0, device: 'gamepad', handling: HANDLING, ...extra };
}

test('a posted run answers what it earned, once; first place counts however few drivers there are', () =>
  withServer(async (s) => {
    const post = async (r: RunPost) => ((await s.post('/api/runs', r)).body.earned as { key: string }[]).map((e) => e.key).sort();
    assert.equal((await s.get('/api/achievements')).status, 401);
    await s.post('/api/register', { username: 'First', password: 'secret1' });
    assert.deepEqual(await post(run(30)), ['king', 'podium', 'spotless', 'top_ten']);
    s.forget();
    await s.post('/api/register', { username: 'Second', password: 'secret1' });
    assert.deepEqual(await post(run(25)), ['podium', 'spotless', 'top_ten']);
    const now = Date.now;
    Date.now = () => now() + 11_000;
    try {
      assert.deepEqual(await post(run(31)), ['giant_slayer', 'king']);
    } finally {
      Date.now = now;
    }
    const { body } = await s.get('/api/achievements');
    assert.deepEqual((body.earned as { key: string }[]).map((e) => e.key).sort(), ['giant_slayer', 'king', 'podium', 'spotless', 'top_ten']);
    const progress = body.progress as Record<string, number>;
    assert.deepEqual([progress.rally_driver, progress.never_satisfied, progress.long_way], [2, 1, Math.floor((2 * Math.round(facts.checkpoints.at(-1)! - facts.start)) / 1000)]);
    assert.ok(!('ten_tenths' in progress), 'a secret one gives nothing away');
  }));

test('runs from before there were achievements count, with their own dates, once', async () => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'lorspeed-'));
  const dbPath = path.join(folder, 'old.sqlite');
  try {
    const old = openDb(dbPath);
    const [anna, ben, gone] = ['Anna', 'Ben', 'Gone'].map((name) => old.insertUser(name, 'x'));
    const add = (user: number, stage: string, ms: number, at: string) => {
      old.insertRun(user, stage, ms, [ms / 1000], 0, 'gamepad', 'automatic');
      old.raw.prepare('UPDATE runs SET created_at = ? WHERE id = (SELECT MAX(id) FROM runs)').run(at);
      old.setBest(user, stage, ms, [ms / 1000], 'gamepad', 'automatic');
    };
    add(gone, 'tuscany-1', 50_000, '2026-12-25 09:00:00');
    add(anna, 'tuscany-1', 100_000, '2026-12-25 10:00:00');
    add(ben, 'tuscany-1', 95_000, '2026-12-26 10:00:00');
    add(anna, 'daily-2026-12-26', 90_000, '2026-12-26 11:00:00'); // its file is long gone
    old.setDeactivated(gone, '2026-12-27T00:00:00Z');
    old.raw.exec('ALTER TABLE runs DROP COLUMN metres; DROP TABLE achievements'); // as it was then
    old.close();
    for (let start = 0; start < 2; start++) {
      await withServer(async ({ db }) => {
        const of = (id: number) => Object.fromEntries(db.achievementsOf(id).map((e) => [e.key, e.at]));
        assert.deepEqual(of(anna), { king: '2026-12-25T10:00:00Z', podium: '2026-12-25T10:00:00Z', spotless: '2026-12-25T10:00:00Z', top_ten: '2026-12-25T10:00:00Z', early_bird: '2026-12-26T11:00:00Z' });
        assert.equal(of(ben).giant_slayer, '2026-12-26T10:00:00Z');
        assert.deepEqual(of(gone), {});
        assert.deepEqual(db.runsOf(anna).map((r) => r.metres), [Math.round(facts.checkpoints.at(-1)! - facts.start), 3200]);
      }, { dbPath });
    }
  } finally {
    rmSync(folder, { recursive: true });
  }
});

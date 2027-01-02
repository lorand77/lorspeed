/**
 * Runs and leaderboards, under /api (design.md §3):
 *
 *   GET  /api/version              -> { handling }              (src/sim/handling.ts)
 *   POST /api/runs  { stage, time, splits, resets, device, gearbox, handling, ghost }   (logged in)
 *     -> { improved, best: { time, splits }, previousBest, rank, previousRank, total, near, earned }
 *     (earned: new achievements, [{ key, tier, at }]; achievements.ts)
 *   GET  /api/bests                                           (logged in)
 *     -> { bests: { [stage]: { time, splits, rank, total } } }
 *   GET  /api/boards/:stage        -> { total, top, me, near, unfinished }   (me and near only when logged in)
 *     unfinished: [{ username, percent, device, gearbox, me? }], who tried it but never finished (tries.ts), the furthest first
 *   GET  /api/boards/:stage/rank?time=…  -> { rank, total }      ("That would be #N of M", for guests)
 *   GET  /api/ghosts/:stage/me     -> { ghost: { time, data } | null }                  (logged in)
 *   GET  /api/ghosts/:stage/top    -> { ghost: { time, data, rank, username, me? } | null }
 *     the drive (src/sim/ghost.ts) of the player's best, and of the fastest best that has one:
 *     those from before ghosts (2026-12-26) don't.
 *
 * A stage is a fixed one or a Daily Stage (daily-2026-12-25): each day's has a board of its own, and
 * takes times on its day and for an hour after (daily.ts).
 *
 * Times go over the wire in seconds and are kept in milliseconds. A board row is
 * { rank, username, device, gearbox, time, me? }. Equal times share a rank.
 *
 * A time driven with another version of the car (a page left open since before an update) is refused:
 * it wouldn't be fair. Pages from before 2027-01-01 send no version, so theirs are refused too.
 *
 * Plausibility (no replays yet): the stage exists, every checkpoint is there in order, and no
 * stretch between two checkpoints was driven faster on average than the car can go. A ghost that
 * doesn't belong to the time is left out; the time counts all the same.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response, Router } from 'express';
import type { RoadFacts } from '../src/sim/driveFeats.ts';
import { decodeGhost, ghostFits } from '../src/sim/ghost.ts';
import { HANDLING } from '../src/sim/handling.ts';
import type { StageData } from '../src/sim/stage.ts';
import type { StageSummary } from '../src/sim/stageIndex.ts';
import { dayOfDaily } from '../src/sim/daily.ts';
import { type Achievements, metresOf } from './achievements.ts';
import type { Daily } from './daily.ts';
import type { BoardRow, Db } from './db.ts';
import { requireAuth, userOf } from './auth/session.ts';
import type { Logger } from './log.ts';

/**
 * What the server needs to know of a stage to check a run: how far along the road the start and the
 * checkpoints are, m, and where on the map each checkpoint is (gates); and the road,
 * to see how it was driven.
 */
export type StageFacts = { id: string; name: string; start: number; checkpoints: number[]; gates: [x: number, z: number][]; road: RoadFacts };

export function factsOf({ id, name, start, checkpoints, road }: StageData): StageFacts {
  const gates = checkpoints.map((s): [number, number] => {
    const i = Math.min(road.points.length / 3 - 1, Math.round(s / road.spacing));
    return [road.points[i * 3], road.points[i * 3 + 2]];
  });
  return { id, name, start, checkpoints, gates, road: { points: road.points, spacing: road.spacing, width: road.width } };
}

/** The car's top speed is about 58 m/s (210 km/h): no stretch is believable on average above this. */
export const MAX_AVERAGE_SPEED = 65;
/** No real run of a 3 km stage takes this long, s (a car left standing). */
export const MAX_TIME = 3600;
/** One posted run per player every this many ms (a stage takes a minute or more). */
const POST_EVERY_MS = 10_000;
/** tilt, touch: a phone or tablet, steered by tilting it or with the slider on the screen. */
export const DEVICES = new Set(['gamepad', 'keyboard', 'tilt', 'touch']);
/** A run without one is automatic. */
export const GEARBOXES = new Set<unknown>(['automatic', 'manual', undefined]);
/** Rows shown above and below the player's own. */
const AROUND = 2;
const TOP = 10;
/** Players shown who never finished the stage. */
const UNFINISHED = 50;

/** The fixed stages, from the files the game uses (assets/stages/). */
export function loadStages(root: string): Map<string, StageFacts> {
  const dir = path.join(root, 'assets', 'stages');
  const index = JSON.parse(readFileSync(path.join(dir, 'index.json'), 'utf8')) as StageSummary[];
  const stages = new Map<string, StageFacts>();
  for (const { id } of index) {
    const data = JSON.parse(readFileSync(path.join(dir, `${id}.json`), 'utf8')) as StageData;
    stages.set(id, factsOf(data));
  }
  return stages;
}

/** Where a stage is looked up by its id. */
export type StageLookup = { get(id: string): StageFacts | undefined };

export type RunPost = { stage: string; time: number; splits: number[]; resets: number; device: string; gearbox?: string; handling?: number; ghost?: string };

/** Why a posted run can't be accepted, or null. `body` is whatever the page sent. */
export function runProblem(stages: StageLookup, body: unknown): string | null {
  const r = (body ?? {}) as Partial<Record<keyof RunPost, unknown>>;
  const stage = typeof r.stage === 'string' ? stages.get(r.stage) : undefined;
  if (!stage) return 'unknown stage';
  if (typeof r.time !== 'number' || !Number.isFinite(r.time) || r.time <= 0 || r.time > MAX_TIME) return 'bad time';
  if (!Number.isInteger(r.resets) || (r.resets as number) < 0 || (r.resets as number) > 1000) return 'bad resets';
  if (typeof r.device !== 'string' || !DEVICES.has(r.device)) return 'bad device';
  if (!GEARBOXES.has(r.gearbox)) return 'bad gearbox';
  const splits = r.splits;
  if (!Array.isArray(splits) || splits.length !== stage.checkpoints.length || !splits.every((t) => typeof t === 'number' && Number.isFinite(t))) {
    return 'bad splits';
  }
  if (Math.abs(splits[splits.length - 1] - r.time) > 0.002) return 'finish split is not the time';
  let at = stage.start;
  let when = 0;
  for (let i = 0; i < splits.length; i++) {
    const seconds = splits[i] - when;
    if (seconds <= 0) return 'splits out of order';
    if ((stage.checkpoints[i] - at) / seconds > MAX_AVERAGE_SPEED) return `too fast to checkpoint ${i + 1}`;
    at = stage.checkpoints[i];
    when = splits[i];
  }
  return null;
}

/** Not "try again": the game would keep the time and post it later (src/game.ts). */
export const OLD_VERSION = 'The game has been updated. Reload the page to post times.';

/** How far a try got, as a whole number of percent: 100 is only for the finish. */
export const percentOf = ({ furthest, length }: { furthest: number; length: number }) => Math.min(99, Math.floor((furthest / length) * 100));

const ms = (seconds: number) => Math.round(seconds * 1000);
const seconds = (milliseconds: number) => milliseconds / 1000;

export function runRoutes({ db, stages, daily, achievements }: { db: Db; stages: Map<string, StageFacts>; daily?: Daily; achievements: Achievements }): Router {
  const router = express.Router();
  const all: StageLookup = { get: (id) => stages.get(id) ?? daily?.get(id) };
  const lastPost = new Map<number, number>();
  const toRow = (r: BoardRow, me: number | undefined) => ({
    rank: r.rank,
    username: r.username,
    device: r.device,
    gearbox: r.gearbox,
    time: seconds(r.time_ms),
    ...(r.user_id === me ? { me: true } : {}),
  });
  const stageOf = (req: Request, res: Response) => {
    const stage = all.get(String(req.params.stage));
    if (!stage) res.status(404).json({ error: 'No such stage.' });
    return stage;
  };

  router.get('/version', (_req: Request, res: Response) => void res.set('Cache-Control', 'no-store').json({ handling: HANDLING }));

  router.post('/runs', requireAuth, (req: Request, res: Response) => {
    const log = res.locals.log as Logger;
    const user = userOf(res)!;
    // First of all: an old page's run may not even fit the stage any more. Old pages show this text.
    const handling = (req.body as Partial<RunPost> | undefined)?.handling;
    if (handling !== HANDLING) {
      log.info('run.oldVersion', { user: user.id, handling: typeof handling === 'number' ? handling : null });
      res.status(400).json({ error: OLD_VERSION });
      return;
    }
    const now = Date.now();
    if (now - (lastPost.get(user.id) ?? 0) < POST_EVERY_MS) {
      res.status(429).json({ error: 'Too many times posted. Try again in a moment.' });
      return;
    }
    const problem = runProblem(all, req.body);
    if (problem) {
      log.warn('run.refused', { user: user.id, problem });
      res.status(400).json({ error: "This time can't be posted." });
      return;
    }
    const run = req.body as RunPost;
    if (dayOfDaily(run.stage) && !daily?.open(run.stage)) {
      res.status(400).json({ error: 'That Daily Stage is over: a new one has started.' });
      return;
    }
    lastPost.set(user.id, now);
    const timeMs = ms(run.time);
    const gearbox = run.gearbox ?? 'automatic';
    const splits = run.splits.map((t) => ms(t) / 1000);
    const ghost = decodeGhost(run.ghost);
    const fits = ghost !== null && ghostFits(ghost, run.time, splits, all.get(run.stage)!.gates);
    if (run.ghost != null && !fits) log.warn('run.ghostRefused', { user: user.id, stage: run.stage });
    const drive = fits ? Buffer.from(run.ghost!, 'base64') : null;
    const result = db.tx(() => {
      const before = db.bestOf(user.id, run.stage);
      const previousRank = before ? db.rankOf(run.stage, before.time_ms) : null;
      const leader = db.leader(run.stage);
      db.insertRun(user.id, run.stage, timeMs, splits, run.resets, run.device, gearbox, metresOf(all.get(run.stage)!));
      db.closeTry(user.id, run.stage);
      const improved = !before || timeMs < before.time_ms;
      if (improved) db.setBest(user.id, run.stage, timeMs, splits, run.device, gearbox, drive);
      const best = improved ? { time: seconds(timeMs), splits } : { time: seconds(before.time_ms), splits: JSON.parse(before.splits) as number[] };
      const earned = achievements.award(user.id, { rank: db.rankOf(run.stage, ms(best.time)), leader }, drive);
      return { improved, best, previousBest: before ? seconds(before.time_ms) : null, previousRank, earned };
    });
    const bestMs = ms(result.best.time);
    log.info('run.posted', { user: user.id, stage: run.stage, time_ms: timeMs, improved: result.improved, ...(result.earned.length ? { earned: result.earned.map((e) => `${e.key}:${e.tier}`).join() } : {}) });
    res.json({
      ...result,
      rank: db.rankOf(run.stage, bestMs),
      total: db.boardSize(run.stage),
      near: db.boardAround(run.stage, user.id, AROUND).map((r) => toRow(r, user.id)),
    });
  });

  router.get('/bests', requireAuth, (_req: Request, res: Response) => {
    const user = userOf(res)!;
    const bests: Record<string, { time: number; splits: number[]; rank: number; total: number }> = {};
    for (const b of db.bestsOf(user.id)) {
      if (!stages.has(b.stage) && !daily?.open(b.stage)) continue;
      bests[b.stage] = { time: seconds(b.time_ms), splits: JSON.parse(b.splits) as number[], rank: db.rankOf(b.stage, b.time_ms), total: db.boardSize(b.stage) };
    }
    res.json({ bests });
  });

  router.get('/boards/:stage', (req: Request, res: Response) => {
    const stage = stageOf(req, res);
    if (!stage) return;
    const me = userOf(res)?.id;
    const near = me === undefined ? [] : db.boardAround(stage.id, me, AROUND).map((r) => toRow(r, me));
    res.json({
      total: db.boardSize(stage.id),
      top: db.boardTop(stage.id, TOP).map((r) => toRow(r, me)),
      me: near.find((r) => r.me) ?? null,
      near,
      unfinished: db.unfinished(stage.id, UNFINISHED).map((u) => ({ username: u.username, percent: percentOf(u), device: u.device, gearbox: u.gearbox, ...(u.user_id === me ? { me: true } : {}) })),
    });
  });

  router.get('/boards/:stage/rank', (req: Request, res: Response) => {
    const stage = stageOf(req, res);
    if (!stage) return;
    const time = Number(req.query.time);
    if (!Number.isFinite(time) || time <= 0) {
      res.status(400).json({ error: 'A time is needed.' });
      return;
    }
    // Counting the guest's own run among the drivers.
    res.json({ rank: db.rankOf(stage.id, ms(time)), total: db.boardSize(stage.id) + 1 });
  });

  router.get('/ghosts/:stage/me', requireAuth, (req: Request, res: Response) => {
    const stage = stageOf(req, res);
    if (!stage) return;
    const g = db.ghostOf(userOf(res)!.id, stage.id);
    res.json({ ghost: g ? { time: seconds(g.time_ms), data: Buffer.from(g.ghost).toString('base64') } : null });
  });

  router.get('/ghosts/:stage/top', (req: Request, res: Response) => {
    const stage = stageOf(req, res);
    if (!stage) return;
    const g = db.topGhost(stage.id);
    const me = g !== undefined && g.user_id === userOf(res)?.id;
    res.json({ ghost: g ? { time: seconds(g.time_ms), data: Buffer.from(g.ghost).toString('base64'), rank: g.rank, username: g.username, ...(me ? { me } : {}) } : null });
  });

  return router;
}

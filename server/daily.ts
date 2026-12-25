/**
 * The Daily Stage (design.md §3): one generated stage per UTC day.
 *
 * The server sees to it itself, with no cron job: at the start and every few minutes it checks that
 * today's and tomorrow's files are there, and has a missing one made by tools/makeDaily.ts, in a
 * process of its own. So each stage is ready a day early, and a server that was down catches up.
 *
 *   GET /api/daily      -> { day, endsIn, stage }   (endsIn: seconds; stage: its summary, for the menus)
 *   GET /api/daily/:id  -> the stage file; never one from a day that hasn't come
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response, Router } from 'express';
import { dailyId, DAY_MS, dayOf, dayOfDaily } from '../src/sim/daily.ts';
import type { StageData } from '../src/sim/stage.ts';
import { summarise } from '../src/sim/stageIndex.ts';
import type { StageSummary } from '../src/sim/stageIndex.ts';
import { ROOT } from './config.ts';
import type { Logger } from './log.ts';
import type { StageFacts } from './runs.ts';

/** How often to look whether a stage must be made, ms. */
const CHECK_EVERY_MS = 5 * 60_000;
/** Yesterday's stage still takes times this long after midnight: runs under way, a guest signing up. */
export const GRACE_MS = 60 * 60_000;
/** Files are kept this many days (times stay in the database for good). */
const KEEP_DAYS = 7;

type Loaded = { facts: StageFacts; summary: StageSummary };

export type DailyOptions = {
  /** Where the stage files are (data/daily/). */
  dir: string;
  log: Logger;
  now?: () => number;
  /** Makes a day's file; the tests put in their own. */
  make?: (day: string, signal: AbortSignal) => Promise<void>;
};

export function createDaily({ dir, log, now = Date.now, make = runTool(dir) }: DailyOptions) {
  const loaded = new Map<string, Loaded>();
  const stopping = new AbortController();
  let making: Promise<void> | null = null;
  let failed = false;
  let timer: NodeJS.Timeout | undefined;

  const fileOf = (day: string) => path.join(dir, `${dailyId(day)}.json`);
  const today = () => dayOf(now());

  /** A day's stage that has come and is still kept; undefined for anything else. */
  const load = (id: string): Loaded | undefined => {
    const day = dayOfDaily(id);
    if (!day || day > today()) return undefined;
    const known = loaded.get(id);
    if (known) return known;
    if (!existsSync(fileOf(day))) return undefined;
    const data = JSON.parse(readFileSync(fileOf(day), 'utf8')) as StageData;
    const entry = { facts: { id, name: data.name, start: data.start, checkpoints: data.checkpoints }, summary: summarise(data) };
    loaded.set(id, entry);
    return entry;
  };

  const prune = () => {
    if (!existsSync(dir)) return;
    const oldest = dayOf(now() - KEEP_DAYS * DAY_MS);
    for (const name of readdirSync(dir)) {
      const day = dayOfDaily(name.replace(/\.json$/, ''));
      if (!day || day >= oldest) continue;
      rmSync(path.join(dir, name));
      loaded.delete(dailyId(day));
    }
  };

  /** Makes today's and tomorrow's stages if they are missing, one after the other. */
  const ensure = (): Promise<void> => {
    const check = async () => {
      try {
        for (const ahead of [0, 1]) {
          const day = dayOf(now() + ahead * DAY_MS);
          if (existsSync(fileOf(day))) continue;
          const started = performance.now();
          await make(day, stopping.signal);
          if (!existsSync(fileOf(day))) throw new Error('no file was made');
          log.info('daily.made', { day, ms: Math.round(performance.now() - started) });
        }
        failed = false;
        prune();
      } catch (err) {
        if (stopping.signal.aborted) return;
        failed = true;
        log.error('daily.failed', { err });
      }
    };
    // Cleared by then(), which always runs later: with nothing to make, check() is over at once,
    // before `making` is set, and clearing it in there would leave it set for good.
    making ??= check().then(() => {
      making = null;
    });
    return making;
  };

  return {
    ensure,
    /** Checks now and from then on. */
    start: () => {
      mkdirSync(dir, { recursive: true });
      void ensure();
      timer = setInterval(() => void ensure(), CHECK_EVERY_MS);
      timer.unref();
    },
    stop: () => {
      clearInterval(timer);
      stopping.abort();
    },
    get: (id: string): StageFacts | undefined => load(id)?.facts,
    /** Whether times are taken: today's stage, and yesterday's for a little while. */
    open: (id: string): boolean => {
      const day = dayOfDaily(id);
      return day === today() || day === dayOf(now() - GRACE_MS);
    },
    today: () => {
      const day = today();
      const stage = load(dailyId(day))?.summary;
      return stage ? { day, endsIn: Math.ceil((DAY_MS - (now() % DAY_MS)) / 1000), stage } : null;
    },
    /** Today's stage is missing and couldn't be made: /health says so. */
    broken: () => failed && !existsSync(fileOf(today())),
    file: (id: string): string | null => (load(id) ? `${id}.json` : null),
    dir,
  };
}

export type Daily = ReturnType<typeof createDaily>;

/**
 * tools/makeDaily.ts in a process of its own. It needs about 50 MB of JavaScript memory; without
 * the limits Node would let it grow to over 200 before tidying up.
 */
function runTool(dir: string) {
  return (day: string, signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const tool = path.join(ROOT, 'tools', 'makeDaily.ts');
      const child = spawn(process.execPath, ['--max-old-space-size=128', '--max-semi-space-size=2', tool, day, dir], { stdio: ['ignore', 'ignore', 'pipe'], signal });
      let errors = '';
      child.stderr.on('data', (d: Buffer) => (errors = (errors + d.toString()).slice(-2000)));
      child.on('error', reject);
      child.on('close', (code, killedBy) => (code === 0 ? resolve() : reject(new Error(`makeDaily ${day}: ${killedBy ?? `exit ${code}`} ${errors.trim()}`))));
    });
}

export function dailyRoutes(daily: Daily): Router {
  const router = express.Router();
  router.get('/daily', (_req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    const now = daily.today();
    if (now) res.json(now);
    else res.status(503).json({ error: 'Today’s stage isn’t ready yet. Try again in a moment.' });
  });
  router.get('/daily/:id', (req: Request, res: Response) => {
    const file = daily.file(String(req.params.id));
    if (!file) return void res.status(404).json({ error: 'No such stage.' });
    // A day's stage never changes: the browser may keep it for the day.
    res.sendFile(file, { root: path.resolve(daily.dir), maxAge: '1d', immutable: true });
  });
  return router;
}

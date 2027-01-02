/**
 * Tries: runs that were started, and how far the unfinished ones got (design.md §3).
 *
 *   POST /api/tries/start  { stage, device, gearbox, handling }                     (logged in)
 *     at the start line ("go")
 *   POST /api/tries  { stage, metres, seconds, device, gearbox, handling }          (logged in)
 *     -> { earned }   (new achievements, as for a run)
 *     when the player restarts, quits or puts the page away: how far this try has got so far. It can come
 *     more than once (a phone put away and taken out again): it says where the try is, not what to add.
 *
 * One row per player and stage: their furthest try, and the distance and time of all unfinished ones
 * together. A finished run is counted as a run instead (runs.ts closes the try).
 * A try is never believed to be longer than the time since its start, or further than the car could
 * have driven in that time.
 */
import express from 'express';
import type { Request, Response, Router } from 'express';
import { HANDLING } from '../src/sim/handling.ts';
import { dayOfDaily } from '../src/sim/daily.ts';
import { type Achievements, metresOf } from './achievements.ts';
import { requireAuth, userOf } from './auth/session.ts';
import type { Daily } from './daily.ts';
import type { Db } from './db.ts';
import { DEVICES, GEARBOXES, MAX_AVERAGE_SPEED, MAX_TIME, OLD_VERSION, type StageFacts } from './runs.ts';

/** The start can reach the server this much later than the try's clock began, ms. */
const SLACK_MS = 5000;

export function tryRoutes({ db, stages, daily, achievements, now = Date.now }: { db: Db; stages: Map<string, StageFacts>; daily?: Daily; achievements: Achievements; now?: () => number }): Router {
  const router = express.Router();

  /** What both requests carry, or null (and the answer is sent). */
  const read = (req: Request, res: Response) => {
    const { stage: id, device, gearbox = 'automatic', handling } = (req.body ?? {}) as Record<string, unknown>;
    const stage = typeof id === 'string' ? (stages.get(id) ?? daily?.get(id)) : undefined;
    const error = handling !== HANDLING ? OLD_VERSION : !stage || typeof device !== 'string' || !DEVICES.has(device) || !GEARBOXES.has(gearbox) ? "This try can't be counted." : null;
    if (error || !stage) {
      res.status(400).json({ error });
      return null;
    }
    return { user: userOf(res)!.id, stage, device: device as string, gearbox: gearbox as string };
  };

  router.post('/tries/start', requireAuth, (req: Request, res: Response) => {
    const t = read(req, res);
    if (!t) return;
    if (dayOfDaily(t.stage.id) && !daily?.open(t.stage.id)) {
      res.status(400).json({ error: 'That Daily Stage is over: a new one has started.' });
      return;
    }
    db.startTry(t.user, t.stage.id, metresOf(t.stage), t.device, t.gearbox, now());
    res.json({});
  });

  router.post('/tries', requireAuth, (req: Request, res: Response) => {
    const t = read(req, res);
    if (!t) return;
    const { metres, seconds } = req.body as { metres?: unknown; seconds?: unknown };
    if (typeof metres !== 'number' || typeof seconds !== 'number' || !(metres >= 0) || !(seconds >= 0)) {
      res.status(400).json({ error: "This try can't be counted." });
      return;
    }
    const started = db.openTry(t.user, t.stage.id);
    // Never started as far as the server knows (no connection then), or finished since.
    if (started === null) return void res.json({ earned: [] });
    const ms = Math.round(Math.min(seconds * 1000, now() - started + SLACK_MS, MAX_TIME * 1000));
    const far = Math.round(Math.min(metres, (ms / 1000) * MAX_AVERAGE_SPEED, metresOf(t.stage)));
    res.json({
      earned: db.tx(() => {
        db.reportTry(t.user, t.stage.id, far, ms, t.device, t.gearbox);
        return achievements.awardDistance(t.user);
      }),
    });
  });
  return router;
}

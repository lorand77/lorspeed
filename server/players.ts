/**
 * A player's profile, for anyone who can see the leaderboards (design.md §3):
 *
 *   GET /api/players/:name  -> { username, joined, totals: { seconds, metres, runs, days, firsts, podiums },
 *                               bests: { [stage]: { time, rank, total, device, gearbox } },
 *                               tried: { [stage]: percent },
 *                               earned: [{ key, tier }], secrets, progress: { [key]: number } }
 *
 * The time and distance are of unfinished runs too (tries.ts); `tried`: stages never finished, and how far they got.
 * `joined` is only the month ("2026-12") and `earned` only the order, oldest first: when somebody plays is their
 * own business. `days`: Daily Stages driven; `firsts` and `podiums`: on every board, old Daily Stages too.
 * `secrets`: how many secret achievements they have that whoever is asking hasn't earned (not which).
 */
import express from 'express';
import type { Request, Response, Router } from 'express';
import { ACHIEVEMENT } from '../src/achievements.ts';
import { RESET_PENALTY_SECONDS } from '../src/sim/run.ts';
import type { Achievements } from './achievements.ts';
import { userOf } from './auth/session.ts';
import type { Daily } from './daily.ts';
import type { Db } from './db.ts';
import { percentOf, type StageFacts } from './runs.ts';

export function playerRoutes({ db, stages, daily, achievements }: { db: Db; stages: Map<string, StageFacts>; daily?: Daily; achievements: Achievements }): Router {
  const router = express.Router();
  router.get('/players/:name', (req: Request, res: Response) => {
    const player = db.userByNameNoCase(String(req.params.name));
    if (!player || player.deactivated_at) {
      res.status(404).json({ error: 'There is no such player.' });
      return;
    }
    const shows = (stage: string) => stages.has(stage) || daily?.open(stage);
    const ranked = db.bestsOf(player.id).map((b) => ({ ...b, rank: db.rankOf(b.stage, b.time_ms) }));
    const shown = ranked.filter((b) => shows(b.stage));
    const unfinished = db.unfinishedTotals(player.id);
    const { runs, ms, resets, metres, days } = db.totalsOf(player.id);

    const me = userOf(res)?.id;
    const mine = new Set<string>(me === undefined ? [] : achievements.of(me).earned.map((e) => e.key));
    const { earned, progress } = achievements.of(player.id);
    const known = earned.filter(({ key }) => !ACHIEVEMENT[key].secret || mine.has(key));
    res.json({
      username: player.username,
      joined: player.created_at.slice(0, 7),
      totals: {
        // The clock without the time added for resets: nobody drove that.
        seconds: Math.round((ms + unfinished.ms) / 1000 - resets * RESET_PENALTY_SECONDS),
        metres: metres + unfinished.metres,
        runs,
        days,
        firsts: ranked.filter((b) => b.rank === 1).length,
        podiums: ranked.filter((b) => b.rank <= 3).length,
      },
      bests: Object.fromEntries(shown.map((b) => [b.stage, { time: b.time_ms / 1000, rank: b.rank, total: db.boardSize(b.stage), device: b.device, gearbox: b.gearbox }])),
      tried: Object.fromEntries(db.triesOf(player.id).filter((t) => shows(t.stage)).map((t) => [t.stage, percentOf(t)])),
      earned: known.map(({ key, tier }) => ({ key, tier })),
      secrets: earned.length - known.length,
      progress,
    });
  });
  return router;
}

/**
 * The overall leaderboard (design.md §3): every player there is, by their points from all the fixed stages.
 *
 *   GET /api/overall  -> { rows: [{ rank, username, points, places: { [stage]: rank }, metres, joined, me? }] }
 *
 * Equal points share a rank. Players without points come last, the newest first, with rank null.
 * `joined` is only the month ("2026-12"), as on the profiles.
 */
import express from 'express';
import type { Request, Response, Router } from 'express';
import { pointsFor } from '../src/championship.ts';
import { userOf } from './auth/session.ts';
import type { Db } from './db.ts';
import type { StageFacts } from './runs.ts';

export function overallRoutes({ db, stages }: { db: Db; stages: Map<string, StageFacts> }): Router {
  const router = express.Router();
  router.get('/overall', (_req: Request, res: Response) => {
    const me = userOf(res)?.id;
    const driven = new Map<number, Record<string, number>>();
    for (const { user_id, stage, rank } of db.places()) if (stages.has(stage)) driven.set(user_id, { ...driven.get(user_id), [stage]: rank });

    const players = db.players().map((p) => {
      const places = driven.get(p.id) ?? {};
      return { ...p, places, points: Object.values(places).reduce((sum, rank) => sum + pointsFor(rank), 0) };
    });
    players.sort((a, b) => b.points - a.points || b.id - a.id);
    res.json({
      rows: players.map((p) => ({
        rank: p.points ? 1 + players.findIndex((q) => q.points === p.points) : null,
        username: p.username,
        points: p.points,
        places: p.places,
        metres: p.metres,
        joined: p.created_at.slice(0, 7),
        ...(p.id === me ? { me: true } : {}),
      })),
    });
  });
  return router;
}

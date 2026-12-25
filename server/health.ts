/**
 * GET /health, for the outside uptime check (docs/setup.md, "Monitoring"). pm2 restarts a crashed
 * process; this catches what it can't see: the database unreadable, the disk filling up, no Daily
 * Stage today because making it failed. 200
 * { ok: true } or 503 { ok: false }, nothing else (the address is public); why it failed goes to
 * the log (health.failed). From LorConquest.
 */
import { statfsSync } from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import type { Daily } from './daily.ts';
import type { Db } from './db.ts';
import type { Logger } from './log.ts';

/** Below this share of the database's disk free: unhealthy, time to clean up before SQLite can't write. */
const MIN_FREE = 0.1;

export function health({ db, log, dbPath, daily }: { db: Db; log: Logger; dbPath: string; daily?: Daily }) {
  return (_req: Request, res: Response) => {
    try {
      db.ping();
      if (dbPath !== ':memory:') {
        const { bavail, blocks } = statfsSync(path.dirname(dbPath));
        if (bavail / blocks < MIN_FREE) {
          log.error('health.failed', { reason: 'disk_low', free_pct: Math.floor((bavail / blocks) * 100) });
          res.status(503).json({ ok: false });
          return;
        }
      }
      if (daily?.broken()) {
        log.error('health.failed', { reason: 'no_daily_stage' });
        res.status(503).json({ ok: false });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      log.error('health.failed', { reason: 'error', err });
      res.status(503).json({ ok: false });
    }
  };
}

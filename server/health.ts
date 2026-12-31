/**
 * GET /health, for the outside uptime check (docs/setup.md, "Monitoring"). pm2 restarts a crashed
 * process; this catches what it can't see: the database unreadable, the disk filling up, no Daily
 * Stage today because making it failed, no game to load after a failed build. 200
 * { ok: true } or 503 { ok: false }, nothing else (the address is public); why it failed goes to
 * the log (health.failed). From LorConquest.
 */
import { existsSync, readFileSync, statfsSync } from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import type { Daily } from './daily.ts';
import type { Db } from './db.ts';
import type { Logger } from './log.ts';

/** Below this share of the database's disk free: unhealthy, time to clean up before SQLite can't write. */
const MIN_FREE = 0.1;

/** A deploy empties dist/ for a few seconds; gone for longer than this, the build failed. */
const BUILD_MS = 60_000;

/** The page is there, and every script and style it names. */
function built(distDir: string): boolean {
  try {
    const page = readFileSync(path.join(distDir, 'index.html'), 'utf8');
    return [...page.matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g)].every((m) => existsSync(path.join(distDir, m[1])));
  } catch {
    return false;
  }
}

export function health({ db, log, dbPath, distDir, daily }: { db: Db; log: Logger; dbPath: string; distDir: string; daily?: Daily }) {
  /** Since when checks have found no whole build; null while there is one. */
  let missing: number | null = null;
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
      if (built(distDir)) missing = null;
      else if (performance.now() - (missing ??= performance.now()) > BUILD_MS) {
        log.error('health.failed', { reason: 'no_build' });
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

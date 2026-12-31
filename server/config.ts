/**
 * Every setting the environment can change, in one place; nothing else reads process.env. Tests
 * pass their own values to createApp instead (app.ts). Production sets them in `.env`
 * (docs/setup.md, "Putting it online").
 */
import path from 'node:path';

export const ROOT = path.join(import.meta.dirname, '..');

/** A whole-number setting; unset or unreadable falls back to the default, an explicit 0 is kept. */
function intEnv(name: string, fallback: number): number {
  const n = parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

const PRODUCTION = process.env.NODE_ENV === 'production';

export const config = {
  PRODUCTION,
  /** The HTTP port; production uses 3003 (LorChess 3000, LorCiv 3001, LorConquest 3002). */
  PORT: intEnv('PORT', 3000),
  /** In production only Caddy, on the same machine, may reach the port; in development anyone who can reach the machine. */
  HOST: PRODUCTION ? '127.0.0.1' : undefined,
  /** The game's build. */
  DIST_DIR: process.env.DIST_DIR || path.join(ROOT, 'dist'),
  /** The single SQLite file, made on the first start. */
  DB_PATH: process.env.DB_PATH || path.join(ROOT, 'data', 'lorspeed.sqlite'),
  /** The Daily Stages' files, made by the server itself (daily.ts). */
  DAILY_DIR: process.env.DAILY_DIR || path.join(ROOT, 'data', 'daily'),
  /** How long a log-in lasts: players stay logged in (design.md §3), the Xbox above all. */
  SESSION_DAYS: intEnv('SESSION_DAYS', 365),
  /**
   * The throttles on log-in and sign-up (auth/throttle.ts): failures or sign-ups per client
   * address in a window, and how many password hashes may run at once (one per processor).
   */
  AUTH_WINDOW_MS: intEnv('AUTH_WINDOW_MS', 15 * 60 * 1000),
  LOGIN_MAX_FAILURES: intEnv('LOGIN_MAX_FAILURES', 10),
  REGISTER_MAX: intEnv('REGISTER_MAX', 5),
  HASH_MAX_CONCURRENT: intEnv('HASH_MAX_CONCURRENT', 2),
  /**
   * How many proxies in front (Caddy) to trust for the client's address, which the throttles and
   * the logs use. 1 in production, and the port must then stay closed to the world.
   */
  TRUST_PROXY: intEnv('TRUST_PROXY', PRODUCTION ? 1 : 0),
  /** silent, error, warn, info or debug (log.ts). */
  LOG_LEVEL: process.env.LOG_LEVEL || 'info',
};

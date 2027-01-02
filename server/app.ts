import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import { config, ROOT } from './config.ts';
import { createAchievements } from './achievements.ts';
import { dailyRoutes } from './daily.ts';
import type { Daily } from './daily.ts';
import { openDb } from './db.ts';
import type { Db } from './db.ts';
import { createLogger } from './log.ts';
import type { Logger } from './log.ts';
import { health } from './health.ts';
import { requireSameOrigin } from './auth/origin.ts';
import { authRoutes } from './auth/routes.ts';
import { createSessions } from './auth/session.ts';
import { createThrottles } from './auth/throttle.ts';
import type { Limits } from './auth/throttle.ts';
import { overallRoutes } from './overall.ts';
import { playerRoutes } from './players.ts';
import { loadStages, runRoutes } from './runs.ts';
import type { StageFacts } from './runs.ts';
import { tryRoutes } from './tries.ts';

export type AppOptions = {
  /** The Vite build to serve (normally dist/). */
  distDir?: string;
  /** The SQLite file; ":memory:" for the tests. */
  dbPath?: string;
  production?: boolean;
  log?: Logger;
  /** The log-in and sign-up throttles (tests make them tight). */
  limits?: Partial<Limits>;
  trustProxy?: number;
  /** The stages runs can be posted for (normally assets/stages/). */
  stages?: Map<string, StageFacts>;
  /** The Daily Stage; without it (most tests) there is none. */
  daily?: Daily;
};

/** An /api request taking at least this long is logged as a warning. */
const SLOW_MS = 1000;

/**
 * Every response (from LorConquest, opened for what the game needs): scripts only from files on
 * this site, plus compiling WebAssembly (the physics, Rapier); pictures, sounds and data also from
 * blob: and data: addresses (the car's textures are unpacked from its file that way); no framing,
 * no sniffing. A script slipped into a page (a username, say) can't run.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.set({
    'Content-Security-Policy': CSP,
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
  });
  next();
}

/**
 * The Express app and its database, separate from listening (index.ts) so tests can start it on a
 * free port with a throwaway database.
 */
export function createApp({
  distDir = config.DIST_DIR,
  dbPath = config.DB_PATH,
  production = config.PRODUCTION,
  log = createLogger({ level: config.LOG_LEVEL }),
  limits = {},
  trustProxy = config.TRUST_PROXY,
  stages = loadStages(ROOT),
  daily,
}: AppOptions = {}): { app: Express; db: Db; close: () => void } {
  const db = openDb(dbPath);
  // In production a `__Host-` cookie: browsers accept it only over HTTPS and only from this exact
  // host, so a page on another *.lorand77.dev host can't plant one.
  const cookie = production ? '__Host-ls_session' : 'ls_session';
  const sessions = createSessions({ db, name: cookie, days: config.SESSION_DAYS, production });
  const throttles = createThrottles({
    windowMs: config.AUTH_WINDOW_MS,
    loginMax: config.LOGIN_MAX_FAILURES,
    registerMax: config.REGISTER_MAX,
    hashMax: config.HASH_MAX_CONCURRENT,
    ...limits,
  });
  sessions.sweep();
  const sweeper = setInterval(() => sessions.sweep(), 60 * 60 * 1000);
  sweeper.unref();

  // Runs from before the achievements (or before new ones) count too.
  const achievements = createAchievements({ db, stages, lookup: { get: (id) => stages.get(id) ?? daily?.get(id) }, log });
  achievements.catchUp();

  const app = express();
  app.disable('x-powered-by');
  // Behind Caddy, the client's address is the one it forwards.
  if (trustProxy) app.set('trust proxy', trustProxy);
  app.use(securityHeaders);

  // Ahead of the log and the session: an uptime check every few minutes needs neither.
  app.get('/health', health({ db, log, dbPath, distDir, daily }));

  // One line per /api request, with the route's pattern, never the address.
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const started = performance.now();
    const reqLog = log.child({ req: crypto.randomBytes(4).toString('hex') });
    res.locals.log = reqLog;
    res.on('close', () => {
      const ms = Math.round(performance.now() - started);
      const status = res.statusCode;
      const route = (req.route as { path?: string } | undefined)?.path;
      reqLog[status >= 500 ? 'error' : ms >= SLOW_MS ? 'warn' : 'info']('http.request', {
        method: req.method,
        route: route ? `/api${route}` : 'unmatched',
        status,
        ms,
      });
    });
    next();
  });
  app.use('/api', express.json({ limit: '64kb' }));
  // A page on another site must not act with the player's cookie; who is asking is known from here on.
  app.use('/api', requireSameOrigin(log), (req: Request, res: Response, next: NextFunction) => sessions.middleware(req, res, next));
  app.use('/api', authRoutes({ db, sessions, throttles }));
  if (daily) app.use('/api', dailyRoutes(daily));
  app.use('/api', runRoutes({ db, stages, daily, achievements }));
  app.use('/api', tryRoutes({ db, stages, daily, achievements }));
  app.use('/api', overallRoutes({ db, stages }));
  app.use('/api', achievements.routes());
  app.use('/api', playerRoutes({ db, stages, daily, achievements }));
  app.use('/api', (_req: Request, res: Response) => void res.status(404).json({ error: 'No such request.' }));

  // The build's files in assets/ have their content's hash in the name, so a browser may keep
  // them for good: a new build gives them new names. The pages (index.html) are checked each time.
  app.use('/assets', express.static(path.join(distDir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  app.use(express.static(distDir));

  // Errors no handler dealt with: logged with their stack, answered with neither.
  app.use((err: { status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) ((res.locals.log as Logger | undefined) ?? log).error('http.unhandled', { err });
    res.status(status).json({ error: status === 500 ? 'Something went wrong on the server.' : 'Bad request.' });
  });

  const close = () => {
    clearInterval(sweeper);
    throttles.stop();
    db.close();
  };
  return { app, db, close };
}

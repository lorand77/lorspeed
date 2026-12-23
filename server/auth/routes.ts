/**
 * Accounts, under /api (from LorConquest):
 *
 *   POST /api/register { username, password } -> 201 { id, username, joined }, and logs in
 *   POST /api/login    { username, password } -> { id, username, joined }
 *   POST /api/logout                          -> { ok: true }
 *   GET  /api/me                              -> { id, username, joined }, or null (a guest)
 *
 * Errors are { error: "a sentence for the player" } with a fitting status.
 */
import express from 'express';
import type { Request, Response, Router } from 'express';
import type { Db } from '../db.ts';
import { hashPassword, verifyPassword } from './password.ts';
import { userOf } from './session.ts';
import type { Sessions } from './session.ts';
import type { Throttles } from './throttle.ts';
import { usernameProblem } from './usernamePolicy.ts';
import type { Logger } from '../log.ts';

export const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
export const MIN_PASSWORD = 6;
/** No real password is longer; the cap keeps the hash from being fed megabytes. */
export const MAX_PASSWORD = 128;
const TOO_MANY = { error: 'Too many attempts. Try again later.' };
const BUSY = { error: 'The server is busy. Try again in a moment.' };

/** The request's own logger (app.ts gives every /api request one). */
const logOf = (res: Response) => res.locals.log as Logger;

export function authRoutes({ db, sessions, throttles }: { db: Db; sessions: Sessions; throttles: Throttles }): Router {
  const router = express.Router();

  router.post('/register', async (req: Request, res: Response) => {
    const log = logOf(res);
    if (throttles.registrations.blocked(req.ip ?? '')) {
      log.warn('auth.throttled', { kind: 'register', ip: req.ip });
      res.status(429).json(TOO_MANY);
      return;
    }
    const { username, password } = (req.body ?? {}) as { username?: unknown; password?: unknown };
    if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
      res.status(400).json({ error: 'A username is 3–20 characters: letters, digits or underscore.' });
      return;
    }
    if (typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
      res.status(400).json({ error: `A password is ${MIN_PASSWORD}–${MAX_PASSWORD} characters.` });
      return;
    }
    // One message for every rule, so the lists can't be probed rule by rule.
    if (usernameProblem(username)) {
      res.status(400).json({ error: "That username isn't allowed." });
      return;
    }
    // Names that differ only in case would look the same on every leaderboard.
    if (db.userByNameNoCase(username)) {
      res.status(409).json({ error: 'That username is taken.' });
      return;
    }
    const release = throttles.acquireHashSlot();
    if (!release) {
      res.status(503).json(BUSY);
      return;
    }
    throttles.registrations.hit(req.ip ?? '');
    let hash: string;
    try {
      hash = await hashPassword(password);
    } finally {
      release();
    }
    let id: number;
    try {
      id = db.insertUser(username, hash);
    } catch (err) {
      // Two sign-ups for one name can both pass the check while the first hashes.
      if (err instanceof Error && /UNIQUE/.test(err.message)) {
        res.status(409).json({ error: 'That username is taken.' });
        return;
      }
      throw err;
    }
    sessions.start(res, id);
    log.info('auth.register', { user: id, name: username });
    res.status(201).json({ id, username, joined: db.userByName(username)?.created_at });
  });

  router.post('/login', async (req: Request, res: Response) => {
    const log = logOf(res);
    if (throttles.loginFailures.blocked(req.ip ?? '')) {
      log.warn('auth.throttled', { kind: 'login', ip: req.ip });
      res.status(429).json(TOO_MANY);
      return;
    }
    const { username, password } = (req.body ?? {}) as { username?: unknown; password?: unknown };
    const user = typeof username === 'string' ? db.userByName(username) : undefined;
    const candidate = String(password ?? '');
    // One answer for no such user, a wrong password and a password too long to be anyone's.
    let ok = false;
    if (user && candidate.length <= MAX_PASSWORD) {
      const release = throttles.acquireHashSlot();
      if (!release) {
        res.status(503).json(BUSY);
        return;
      }
      try {
        ok = await verifyPassword(candidate, user.password_hash);
      } finally {
        release();
      }
    }
    if (!user || !ok) {
      throttles.loginFailures.hit(req.ip ?? '');
      // What was typed as the username is never logged: people sometimes type their password there.
      log.info('auth.login_failed', { user: user?.id, reason: user ? 'wrong_password' : 'unknown_user' });
      res.status(401).json({ error: 'Wrong username or password.' });
      return;
    }
    if (user.deactivated_at) {
      log.warn('auth.login_refused', { user: user.id, reason: 'deactivated' });
      res.status(403).json({ error: 'This account has been deactivated.' });
      return;
    }
    // A new session each time: the one the request came with, if any, is ended.
    const before = userOf(res);
    if (before) db.deleteSession(before.hash);
    sessions.start(res, user.id);
    log.info('auth.login', { user: user.id });
    res.json({ id: user.id, username: user.username, joined: user.created_at });
  });

  router.post('/logout', (_req: Request, res: Response) => {
    sessions.end(res, userOf(res)?.hash);
    res.json({ ok: true });
  });

  // Who is playing: null for a guest (a 200, so a guest's browser logs no error on every visit).
  router.get('/me', (_req: Request, res: Response) => {
    const user = userOf(res);
    res.json(user ? { id: user.id, username: user.username, joined: user.joined } : null);
  });

  return router;
}

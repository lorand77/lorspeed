/**
 * Sessions, from LorConquest: a random token in a cookie, kept in the database only as its SHA-256
 * hash (a copy of the database holds no live session), with an expiry. No cookie or session
 * package: the one cookie is read from the header by hand.
 */
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Db, SessionUser } from '../db.ts';

const sha256 = (text: string) => crypto.createHash('sha256').update(text).digest('hex');

/** A signed-in user, as the routes see them: who, and which session (to end it). */
export type User = SessionUser & { hash: string };

/** The value of cookie `name` in a Cookie header. */
export function readCookie(header: string | undefined, name: string): string | null {
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/** The signed-in user of a request (sessions.middleware sets it), or null. */
export function userOf(res: Response): User | null {
  return (res.locals.user as User | null | undefined) ?? null;
}

export type Sessions = ReturnType<typeof createSessions>;

export function createSessions({ db, name, days, production }: { db: Db; name: string; days: number; production: boolean }) {
  const maxAge = days * 24 * 60 * 60;
  // HttpOnly: no script can read it; SameSite=Lax: other sites' pages don't send it; Secure in
  // production, where the __Host- name requires it.
  const attributes = `Path=/; HttpOnly; SameSite=Lax${production ? '; Secure' : ''}`;

  return {
    /** A new session for the user: sets the cookie on `res`. */
    start(res: Response, userId: number): void {
      const token = crypto.randomBytes(32).toString('base64url');
      db.insertSession(sha256(token), userId, new Date(Date.now() + maxAge * 1000).toISOString());
      res.append('Set-Cookie', `${name}=${token}; Max-Age=${maxAge}; ${attributes}`);
    },

    /** Who a request comes from, or null. */
    userOf(cookieHeader: string | undefined): User | null {
      const token = readCookie(cookieHeader, name);
      if (!token) return null;
      const hash = sha256(token);
      const user = db.sessionUser(hash, new Date().toISOString());
      return user ? { id: user.id, username: user.username, joined: user.joined, hash } : null;
    },

    end(res: Response, hash: string | undefined): void {
      if (hash) db.deleteSession(hash);
      res.append('Set-Cookie', `${name}=; Max-Age=0; ${attributes}`);
    },

    sweep: () => db.deleteExpiredSessions(new Date().toISOString()),

    /** Express middleware: the signed-in user, for userOf(res). */
    middleware(req: Request, res: Response, next: NextFunction): void {
      res.locals.user = this.userOf(req.headers.cookie);
      next();
    },
  };
}

/** A route that needs someone signed in. */
export function requireAuth(_req: Request, res: Response, next: NextFunction): void {
  if (!userOf(res)) {
    res.status(401).json({ error: 'Log in first.' });
    return;
  }
  next();
}

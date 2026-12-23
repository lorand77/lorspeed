/**
 * Refuses requests that a page on another site made with the player's cookie, from LorConquest.
 * The cookie is SameSite=Lax, which stops other *sites* but not other hosts of the same site
 * (another *.lorand77.dev app), so the server checks itself.
 *
 * When a browser says where a request comes from (the Origin header, which it always sends on a
 * POST, and which a page can't set), that origin's host must be the host the request was sent to.
 * A request with no Origin is not from another page (curl, the tests) and passes; "null" (sandboxed
 * frames and the like) does not.
 */
import type { NextFunction, Request, Response } from 'express';
import type { Logger } from '../log.ts';

export function sameOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/** For every request that can change something (anything but GET, HEAD and OPTIONS). */
export const requireSameOrigin = (log: Logger) => (req: Request, res: Response, next: NextFunction) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || sameOrigin(req)) return next();
  log.warn('auth.origin_refused', { origin: req.headers.origin, method: req.method });
  res.status(403).json({ error: 'Requests from other sites are not accepted.' });
};

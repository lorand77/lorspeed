import path from 'node:path';
import express from 'express';
import type { Express } from 'express';

export type AppOptions = {
  /** The Vite build to serve (normally dist/). */
  distDir: string;
};

/** The Express app, separate from listening so tests can start it on a free port. */
export function createApp({ distDir }: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  // The build's files in assets/ have their content's hash in the name, so a browser may keep
  // them for good: a new build gives them new names. The pages (index.html) are checked each time.
  app.use('/assets', express.static(path.join(distDir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  app.use(express.static(distDir));

  return app;
}

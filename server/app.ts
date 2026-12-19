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

  app.use(express.static(distDir));

  return app;
}

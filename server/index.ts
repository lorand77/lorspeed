import { existsSync } from 'node:fs';
import { config } from './config.ts';
import { createApp } from './app.ts';
import { createLogger } from './log.ts';

const log = createLogger({ level: config.LOG_LEVEL });

if (!existsSync(config.DIST_DIR)) {
  log.warn('server.no_build', { dist: config.DIST_DIR, hint: 'run "npm run build" first; serving /health and /api only' });
}

const { app, close } = createApp({ log });
const server = app.listen(config.PORT, () => {
  log.info('server.listening', { url: `http://localhost:${config.PORT}`, db: config.DB_PATH, production: config.PRODUCTION });
});

// pm2 stops with SIGINT, a terminal with Ctrl+C: finish the requests under way, close the database.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    log.info('server.stopping', { signal });
    server.close(() => {
      close();
      process.exit(0);
    });
    server.closeAllConnections();
  });
}

import { existsSync } from 'node:fs';
import path from 'node:path';
import { createApp } from './app.ts';

const port = Number(process.env.PORT ?? 3000);
const distDir = path.join(import.meta.dirname, '..', 'dist');

if (!existsSync(distDir)) {
  console.warn(`No build in ${distDir}: run "npm run build" first. Serving /health only.`);
}

createApp({ distDir }).listen(port, () => {
  console.log(`LorSpeed server on http://localhost:${port}`);
});

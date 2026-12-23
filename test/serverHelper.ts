/** A test server with a throwaway database; `post`/`get` keep the session cookie like a browser. */
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { createApp } from '../server/app.ts';
import type { AppOptions } from '../server/app.ts';
import { silentLog } from '../server/log.ts';

export type Started = Awaited<ReturnType<typeof start>>;

/** A server on a free port; `post`/`get` keep the session cookie like a browser. */
export async function start(options: AppOptions = {}) {
  const made = createApp({ distDir: tmpdir(), dbPath: ':memory:', log: silentLog, ...options });
  const server = made.app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  let cookie = '';
  const call = async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = /Max-Age=0/.test(set) ? '' : set.split(';')[0];
    return { status: res.status, body: (await res.json()) as Record<string, unknown>, setCookie: set };
  };
  return {
    db: made.db,
    post: (url: string, body?: unknown, headers?: Record<string, string>) => call('POST', url, body, headers),
    get: (url: string) => call('GET', url),
    forget: () => void (cookie = ''),
    stop: () => {
      server.close();
      made.close();
    },
  };
}

export async function withServer(fn: (s: Started) => Promise<void>, options?: AppOptions) {
  const s = await start(options);
  try {
    await fn(s);
  } finally {
    s.stop();
  }
}


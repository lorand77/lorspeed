import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import type { Server } from 'node:http';
import { createApp } from '../server/app.ts';
import { silentLog } from '../server/log.ts';

let server: Server;
let base: string;
let distDir: string;
let close: () => void;

before(async () => {
  distDir = mkdtempSync(path.join(tmpdir(), 'lorspeed-dist-'));
  writeFileSync(path.join(distDir, 'index.html'), '<title>LorSpeed</title>');
  mkdirSync(path.join(distDir, 'assets'));
  writeFileSync(path.join(distDir, 'assets', 'main-abc123.js'), 'console.log(1);');
  const made = createApp({ distDir, dbPath: ':memory:', log: silentLog });
  close = made.close;
  server = made.app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
  close();
  rmSync(distDir, { recursive: true });
});

test('/health answers ok', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('/health: a build that is gone for seconds is a deploy, for over a minute a failed one', async (t) => {
  let ahead = 0;
  const now = performance.now.bind(performance);
  t.mock.method(performance, 'now', () => now() + ahead);
  const page = path.join(distDir, 'index.html');
  const status = async () => (await fetch(`${base}/health`)).status;
  try {
    // The page is there but its script isn't: a build that stopped half way.
    writeFileSync(page, '<title>LorSpeed</title><script type="module" crossorigin src="/assets/main-new456.js"></script>');
    assert.equal(await status(), 200);
    ahead += 30_000;
    assert.equal(await status(), 200);
    writeFileSync(page, '<title>LorSpeed</title><script type="module" crossorigin src="/assets/main-abc123.js"></script>');
    assert.equal(await status(), 200);
    rmSync(page);
    ahead += 40_000;
    assert.equal(await status(), 200, 'it was whole in between');
    ahead += 61_000;
    assert.equal(await status(), 503);
  } finally {
    writeFileSync(page, '<title>LorSpeed</title>');
  }
  assert.equal(await status(), 200);
});

test('the build is served, with the security headers', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /LorSpeed/);
  const csp = res.headers.get('content-security-policy') ?? '';
  assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('hashed build files are cached for good, the page is checked each time', async () => {
  const asset = await fetch(`${base}/assets/main-abc123.js`);
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('cache-control') ?? '', /max-age=31536000.*immutable/);
  const page = await fetch(`${base}/`);
  assert.match(page.headers.get('cache-control') ?? '', /max-age=0/);
  assert.equal((await fetch(`${base}/assets/missing.js`)).status, 404);
});

test('an unknown /api request is a 404 in JSON, not the page', async () => {
  const res = await fetch(`${base}/api/nothing`);
  assert.equal(res.status, 404);
  assert.ok((await res.json()).error);
});

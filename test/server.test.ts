import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import type { Server } from 'node:http';
import { createApp } from '../server/app.ts';

let server: Server;
let base: string;
let distDir: string;

before(async () => {
  distDir = mkdtempSync(path.join(tmpdir(), 'lorspeed-dist-'));
  writeFileSync(path.join(distDir, 'index.html'), '<title>LorSpeed</title>');
  server = createApp({ distDir }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
  rmSync(distDir, { recursive: true });
});

test('/health answers ok', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('the build is served', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /LorSpeed/);
});

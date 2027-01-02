/**
 * The Privacy Policy and the Terms (public/): readable without an account, and what the policy
 * says about logs, addresses, backups, log-ins and deleted accounts is what the code does.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/app.ts';
import { deleteAccount } from '../server/accounts.ts';
import { config, ROOT } from '../server/config.ts';
import { createLogger, silentLog } from '../server/log.ts';
import { withServer } from './serverHelper.ts';

const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), 'utf8');
const privacy = read('public', 'privacy.html');

test('both pages are served without an account, and link to each other', async () => {
  const made = createApp({ distDir: path.join(ROOT, 'public'), dbPath: ':memory:', log: silentLog });
  const server = made.app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const { port } = server.address() as { port: number };
    for (const [page, other] of [['privacy', 'terms'], ['terms', 'privacy']]) {
      const res = await fetch(`http://localhost:${port}/${page}.html`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.match(html, new RegExp(`href="/${other}\\.html"`));
      assert.match(html, /mailto:lorspeed@lorand77\.dev/);
      // The game shows <main> (src/ui/legal.ts).
      assert.equal(html.match(/<main>/g)?.length, 1);
    }
  } finally {
    server.close();
    made.close();
  }
});

test('the logs hold no password, and an address only when an attempt is refused for being one too many', async () => {
  const lines: string[] = [];
  await withServer(async (s) => {
    await s.post('/api/register', { username: 'Gravel', password: 'hunter2-secret' });
    await s.post('/api/login', { username: 'Gravel', password: 'hunter2-secret' });
    await s.post('/api/login', { username: 'hunter2-secret', password: 'wrong-secret' }); // typed into the wrong box
    await s.post('/api/login', { username: 'Gravel', password: 'wrong-secret' });
    assert.equal((await s.post('/api/login', { username: 'Gravel', password: 'wrong-secret' })).status, 429);
  }, { log: createLogger({ write: (text) => void lines.push(text) }), limits: { loginMax: 2 } });
  assert.ok(lines.some((l) => l.includes('auth.register')));
  assert.ok(!lines.join('').includes('secret'));
  const withAddress = lines.filter((l) => /127\.0\.0\.1|::1/.test(l));
  assert.ok(withAddress.length > 0 && withAddress.every((l) => l.includes('auth.throttled')), withAddress.join(''));
});

test('the times the policy gives are the ones in the code and the setup', () => {
  assert.equal(config.AUTH_WINDOW_MS, 15 * 60 * 1000);
  assert.match(privacy, /in memory for about 15 minutes/);
  assert.equal(config.SESSION_DAYS, 365);
  assert.match(privacy, /logged in for up to a year/);
  const backups = Number(/--min-age (\d+)d/.exec(read('scripts', 'backup.sh'))?.[1]);
  assert.match(privacy, new RegExp(`each backup is kept for about ${backups} days`));
  assert.match(privacy, new RegExp(`Copies in backups disappear within about ${backups} days`));
  const logs = Number(/Logs are kept for (\d+) days/.exec(read('docs', 'setup.md'))?.[1]);
  assert.match(privacy, new RegExp(`Logs are deleted after ${logs} days`));
  assert.match(privacy, new RegExp(`log entries within ${logs} days`));
});

test('the database keeps nothing about a player that the policy leaves out, and deleting an account deletes it all', () =>
  withServer(async (s) => {
    const { raw } = s.db;
    const columns = (table: string) => (raw.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
    // Something new here? Say so in public/privacy.html, then add it.
    assert.deepEqual(columns('users'), ['id', 'username', 'password_hash', 'created_at', 'deactivated_at']);
    assert.deepEqual(columns('sessions'), ['token_hash', 'user_id', 'created_at', 'expires_at']);
    assert.deepEqual(columns('runs'), ['id', 'user_id', 'stage', 'time_ms', 'splits', 'resets', 'device', 'gearbox', 'created_at', 'metres']);
    assert.deepEqual(columns('bests'), ['user_id', 'stage', 'time_ms', 'splits', 'device', 'gearbox', 'set_at', 'ghost']);
    assert.deepEqual(columns('achievements'), ['user_id', 'key', 'tier', 'earned_at']);
    assert.deepEqual(columns('tries'), ['user_id', 'stage', 'length', 'furthest', 'device', 'gearbox', 'metres', 'ms', 'started_at', 'last_metres', 'last_ms']);
    const tables = (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
    assert.deepEqual(tables, ['achievements', 'bests', 'runs', 'sessions', 'tries', 'users']);

    const { id } = (await s.post('/api/register', { username: 'Gravel', password: 'secret1' })).body as { id: number };
    s.db.insertRun(id, 'tuscany-1', 90_000, [90], 0, 'tilt', 'automatic');
    s.db.setBest(id, 'tuscany-1', 90_000, [90], 'tilt', 'automatic', new Uint8Array(8));
    s.db.startTry(id, 'tuscany-1', 3000, 'tilt', 'automatic', 1);
    s.db.addAchievement(id, 'spotless', 1, '2027-01-01T12:00:00Z');
    deleteAccount(s.db, 'Gravel');
    for (const table of tables) assert.equal((raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n, 0, table);
  }));

test('only these files keep something in the browser, as the policy lists', () => {
  const src = path.join(ROOT, 'src');
  const storing = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && /localStorage\.|sessionStorage\.|indexedDB|document\.cookie/.test(readFileSync(path.join(src, f), 'utf8')))
    .map((f) => f.replaceAll('\\', '/'));
  // Best times and ghosts, settings, the free run and a waiting run, graphics problems, closed
  // hints; diag.ts is the temporary Xbox page, which no player is sent to (TODO 15).
  assert.deepEqual(storing.sort(), ['diag.ts', 'game.ts', 'net/account.ts', 'records.ts', 'settings.ts', 'ui/menus.ts']);
});

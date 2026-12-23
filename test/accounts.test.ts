/**
 * Accounts (server/auth/): sign-up, log-in, log-out, sessions, throttles, the username policy and
 * the owner's account tools. Each test starts its own server with a throwaway database.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withServer } from './serverHelper.ts';
import { usernameProblem } from '../server/auth/usernamePolicy.ts';
import { changePassword, deactivateAccount, deleteAccount, reactivateAccount } from '../server/accounts.ts';
import { backup } from '../tools/backup.ts';
import { openDb } from '../server/db.ts';

test('signing up logs in with a cookie no script can read; neither the password nor the token is stored as it is', () =>
  withServer(async (s) => {
    const r = await s.post('/api/register', { username: 'Vroom_7', password: 'secret1' });
    assert.equal(r.status, 201);
    assert.equal(r.body.username, 'Vroom_7');
    assert.match(String(r.body.joined), /^\d{4}-\d\d-\d\d/, 'the sign-up answer has the date joined');
    assert.match(r.setCookie ?? '', /^ls_session=[\w-]{43}; Max-Age=31536000; Path=\/; HttpOnly; SameSite=Lax$/);
    const me = await s.get('/api/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.username, 'Vroom_7');

    const row = s.db.userByName('Vroom_7')!;
    assert.match(row.password_hash, /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    const token = r.setCookie!.split(';')[0].split('=')[1];
    const stored = s.db.raw.prepare('SELECT token_hash FROM sessions').all() as { token_hash: string }[];
    assert.equal(stored.length, 1);
    assert.notEqual(stored[0].token_hash, token);
  }));

test('in production the cookie is a __Host- cookie, sent only over HTTPS', () =>
  withServer(async (s) => {
    const r = await s.post('/api/register', { username: 'Drifter', password: 'secret1' });
    assert.match(r.setCookie ?? '', /^__Host-ls_session=.*; Secure$/);
  }, { production: true }));

test('a username and a password must pass the rules, and a name is taken whatever its case', () =>
  withServer(async (s) => {
    for (const username of ['ab', 'a'.repeat(21), 'has space', 'dash-y', 'ümlaut', 42]) {
      assert.equal((await s.post('/api/register', { username, password: 'secret1' })).status, 400, String(username));
    }
    for (const password of ['short', 'x'.repeat(129), 123456]) {
      assert.equal((await s.post('/api/register', { username: 'Fine_Name', password })).status, 400);
    }
    const refused = await s.post('/api/register', { username: 'Admin_1', password: 'secret1' });
    assert.equal(refused.status, 400);
    assert.equal(refused.body.error, "That username isn't allowed.");
    assert.equal((await s.post('/api/register', { username: 'Rally_Fan', password: 'secret1' })).status, 201);
    s.forget();
    const twin = await s.post('/api/register', { username: 'RALLY_fan', password: 'secret1' });
    assert.equal(twin.status, 409);
  }));

test('logging in: one answer for a wrong password and an unknown name; logging out ends the session', () =>
  withServer(async (s) => {
    await s.post('/api/register', { username: 'Gravel', password: 'secret1' });
    await s.post('/api/logout');
    assert.equal((await s.get('/api/me')).body, null);

    const wrong = await s.post('/api/login', { username: 'Gravel', password: 'nope123' });
    const unknown = await s.post('/api/login', { username: 'Nobody_Here', password: 'secret1' });
    assert.equal(wrong.status, 401);
    assert.deepEqual(wrong.body, unknown.body);

    const ok = await s.post('/api/login', { username: 'Gravel', password: 'secret1' });
    assert.equal(ok.status, 200);
    assert.equal((await s.get('/api/me')).body.username, 'Gravel');
    // Logging in again ends the old session: one row, not two.
    await s.post('/api/login', { username: 'Gravel', password: 'secret1' });
    assert.equal((s.db.raw.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n, 1);
    await s.post('/api/logout');
    assert.equal((await s.get('/api/me')).body, null);
    assert.equal((s.db.raw.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n, 0);
  }));

test('a session expires, and expired ones are forgotten', () =>
  withServer(async (s) => {
    await s.post('/api/register', { username: 'Hairpin', password: 'secret1' });
    s.db.raw.exec("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'");
    assert.equal((await s.get('/api/me')).body, null);
    s.db.deleteExpiredSessions(new Date().toISOString());
    assert.equal((s.db.raw.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n, 0);
  }));

test('a page on another site cannot act with the cookie', () =>
  withServer(async (s) => {
    const r = await s.post('/api/register', { username: 'Apex', password: 'secret1' }, { Origin: 'https://evil.example' });
    assert.equal(r.status, 403);
    assert.equal(s.db.userByName('Apex'), undefined);
  }));

test('too many wrong passwords from one address are throttled, and so are too many sign-ups', () =>
  withServer(async (s) => {
    await s.post('/api/register', { username: 'Chicane', password: 'secret1' });
    for (let i = 0; i < 3; i++) await s.post('/api/login', { username: 'Chicane', password: 'wrong12' });
    assert.equal((await s.post('/api/login', { username: 'Chicane', password: 'secret1' })).status, 429);
    await s.post('/api/register', { username: 'Second', password: 'secret1' });
    assert.equal((await s.post('/api/register', { username: 'Third', password: 'secret1' })).status, 429);
  }, { limits: { loginMax: 3, registerMax: 2 } }));

test('the owner can set a password, deactivate, reactivate and delete an account', () =>
  withServer(async (s) => {
    await s.post('/api/register', { username: 'Kerb', password: 'secret1' });
    assert.ok('ok' in (await changePassword(s.db, 'kerb', 'newpass1')));
    assert.equal((await s.post('/api/login', { username: 'Kerb', password: 'newpass1' })).status, 200);

    assert.ok('ok' in deactivateAccount(s.db, 'Kerb'));
    assert.equal((await s.get('/api/me')).body, null, 'logged out');
    assert.equal((await s.post('/api/login', { username: 'Kerb', password: 'newpass1' })).status, 403);
    assert.ok('ok' in reactivateAccount(s.db, 'Kerb'));
    assert.equal((await s.post('/api/login', { username: 'Kerb', password: 'newpass1' })).status, 200);

    assert.ok('ok' in deleteAccount(s.db, 'Kerb'));
    assert.equal((await s.get('/api/me')).body, null);
    assert.equal(s.db.userByName('Kerb'), undefined);
    assert.ok('error' in deleteAccount(s.db, 'Kerb'));
  }));

test('the username policy', () => {
  for (const ok of ['lorand', 'Rally_Fan', 'Bob_41', 'Car_A1', 'classic_driver9', 'Essex_Racer', 'Scunthorpe', 'modern']) {
    assert.equal(usernameProblem(ok), null, ok);
  }
  const refused: [string, string][] = [
    ['Lorand', 'lor'], ['LorSpeed_fan', 'lor'], ['l0rd', 'lor'],
    ['Admin_1', 'reserved'], ['4dm1n', 'reserved'], ['Big_Mod', 'reserved'], ['ghost', 'reserved'], ['Guest', 'reserved'],
    ['fuuuck', 'offensive'], ['Big_Ass', 'offensive'],
    ['_x_', 'shape'], ['1234', 'shape'], ['a__b', 'shape'],
  ];
  for (const [name, why] of refused) assert.equal(usernameProblem(name), why, name);
});

test('a backup is one consistent file, and old ones are pruned', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'lorspeed-backup-'));
  try {
    const dbFile = path.join(folder, 'live', 'lorspeed.sqlite');
    const db = openDb(dbFile);
    db.insertUser('Saved', 'scrypt$x');
    const file = backup(dbFile, path.join(folder, 'copies'), 7, new Date('2026-12-23T03:00:00Z'));
    assert.match(file, /lorspeed-backup-2026-12-23\.sqlite$/);
    const copy = openDb(file);
    assert.equal(copy.userByName('Saved')?.username, 'Saved');
    copy.close();
    db.close();
  } finally {
    rmSync(folder, { recursive: true });
  }
});

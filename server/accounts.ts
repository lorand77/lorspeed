/**
 * What the owner does to accounts by hand (tools/user.ts; docs/operations.md): set a password (there
 * is no email, so a player who forgot theirs asks), take an account out of the site and bring it
 * back, or delete it for good. Results are { ok, user } or { error } for the tool to print.
 */
import type { Db, UserRow } from './db.ts';
import { hashPassword } from './auth/password.ts';
import { MAX_PASSWORD, MIN_PASSWORD } from './auth/routes.ts';

type Result = { ok: true; user: UserRow } | { error: string };

export async function changePassword(db: Db, username: string, password: string): Promise<Result> {
  const user = db.userByNameNoCase(username);
  if (!user) return { error: `no such user: ${username}` };
  if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) return { error: `a password is ${MIN_PASSWORD}–${MAX_PASSWORD} characters` };
  db.setPassword(user.id, await hashPassword(password));
  return { ok: true, user };
}

/** No log-in, its sessions ended, shown nowhere; nothing deleted. */
export function deactivateAccount(db: Db, username: string): Result {
  const user = db.userByNameNoCase(username);
  if (!user) return { error: `no such user: ${username}` };
  if (user.deactivated_at) return { error: `${user.username} is deactivated already` };
  db.tx(() => {
    db.setDeactivated(user.id, new Date().toISOString());
    db.deleteSessionsOf(user.id);
  });
  return { ok: true, user };
}

export function reactivateAccount(db: Db, username: string): Result {
  const user = db.userByNameNoCase(username);
  if (!user) return { error: `no such user: ${username}` };
  if (!user.deactivated_at) return { error: `${user.username} is not deactivated` };
  db.setDeactivated(user.id, null);
  return { ok: true, user };
}

/** The account, its sessions and its runs, gone for good; the name can be taken again. */
export function deleteAccount(db: Db, username: string): Result {
  const user = db.userByNameNoCase(username);
  if (!user) return { error: `no such user: ${username}` };
  db.raw.exec('PRAGMA secure_delete = ON'); // what is deleted is overwritten, not left in free pages
  db.deleteUser(user.id);
  db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)'); // and folded into the file now, not left in the log
  return { ok: true, user };
}

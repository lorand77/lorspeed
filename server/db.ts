/**
 * The SQLite database, through Node's built-in node:sqlite (design.md §4): the schema, a
 * transaction helper (node:sqlite has none), and the statements the server runs, prepared once.
 * Raw SQL, no ORM. From LorConquest.
 *
 * Accounts (users) and their sessions: the cookie's token is kept only as its hash, so a copy of
 * the database holds no live session. Runs: every finished run posted; bests: each player's best
 * per stage, which the leaderboards rank.
 *
 * openDb is given the file to open (":memory:" for the tests).
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,                -- scrypt (auth/password.ts)
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  deactivated_at TEXT                         -- set by tools/user.ts: no log-in, shown nowhere
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,                -- sha-256 of the cookie's token
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
-- Every finished run posted (runs.ts), kept for later checks; the leaderboards read bests.
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  stage TEXT NOT NULL,                        -- the stage's id: tuscany-1, …
  time_ms INTEGER NOT NULL,                   -- the stage time, penalties included
  splits TEXT NOT NULL,                       -- JSON: the time at each checkpoint, s; the last is the finish
  resets INTEGER NOT NULL,
  device TEXT NOT NULL,                       -- gamepad | keyboard | tilt | touch
  gearbox TEXT NOT NULL DEFAULT 'automatic',  -- automatic | manual
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_runs_user ON runs (user_id, stage);
-- Each player's best run per stage: one row per player and stage, the leaderboard.
CREATE TABLE IF NOT EXISTS bests (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  time_ms INTEGER NOT NULL,
  splits TEXT NOT NULL,
  device TEXT NOT NULL,
  gearbox TEXT NOT NULL DEFAULT 'automatic',
  set_at TEXT NOT NULL,                       -- when it was driven: of two equal times, the earlier ranks first
  ghost BLOB,                                 -- the drive (src/sim/ghost.ts); none from before 2026-12-26
  PRIMARY KEY (user_id, stage)
);
CREATE INDEX IF NOT EXISTS idx_bests_board ON bests (stage, time_ms, set_at);
`;

/** A leaderboard row. Equal times share a rank. */
export type BoardRow = { user_id: number; username: string; device: string; gearbox: string; time_ms: number; rank: number };
export type BestRow = { stage: string; time_ms: number; splits: string; device: string; gearbox: string; set_at: string };

/** A stage's bests from active accounts, ranked; `pos` is the place in the list (ties broken by date). */
const RANKED = `WITH ranked AS (
  SELECT b.user_id, u.username, b.device, b.gearbox, b.time_ms,
    RANK() OVER (ORDER BY b.time_ms) AS rank,
    ROW_NUMBER() OVER (ORDER BY b.time_ms, b.set_at) AS pos
  FROM bests b JOIN users u ON u.id = b.user_id
  WHERE b.stage = ? AND u.deactivated_at IS NULL)`;

export type UserRow = { id: number; username: string; password_hash: string; created_at: string; deactivated_at: string | null };
export type SessionUser = { id: number; username: string; joined: string };

export function openDb(file: string) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  // A second writer (tools/user.ts, a backup) makes a write wait, not fail.
  const db = new DatabaseSync(file, { timeout: 5000 });
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  // Databases from before the manual gearbox (2026-12-25): every run in them was automatic.
  for (const table of ['runs', 'bests']) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!columns.some((c) => c.name === 'gearbox')) db.exec(`ALTER TABLE ${table} ADD COLUMN gearbox TEXT NOT NULL DEFAULT 'automatic'`);
  }

  // From before ghosts (2026-12-26): those bests have none.
  const bestColumns = db.prepare('PRAGMA table_info(bests)').all() as { name: string }[];
  if (!bestColumns.some((c) => c.name === 'ghost')) db.exec('ALTER TABLE bests ADD COLUMN ghost BLOB');

  /** Runs `fn` in one transaction: all of it is written, or none. */
  const tx = <T>(fn: () => T): T => {
    db.exec('BEGIN');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };

  const s = {
    insertUser: db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)'),
    userByName: db.prepare('SELECT * FROM users WHERE username = ?'),
    userByNameNoCase: db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE'),
    setPassword: db.prepare('UPDATE users SET password_hash = ? WHERE id = ?'),
    setDeactivated: db.prepare('UPDATE users SET deactivated_at = ? WHERE id = ?'),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
    insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)'),
    sessionUser: db.prepare(`SELECT u.id, u.username, u.created_at AS joined FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND u.deactivated_at IS NULL`),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    deleteSessionsOf: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
    deleteExpiredSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    ping: db.prepare('SELECT 1 FROM users LIMIT 1'),
    insertRun: db.prepare('INSERT INTO runs (user_id, stage, time_ms, splits, resets, device, gearbox) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    bestOf: db.prepare('SELECT stage, time_ms, splits, device, gearbox, set_at FROM bests WHERE user_id = ? AND stage = ?'),
    bestsOf: db.prepare('SELECT stage, time_ms, splits, device, gearbox, set_at FROM bests WHERE user_id = ?'),
    setBest: db.prepare(`INSERT INTO bests (user_id, stage, time_ms, splits, device, gearbox, set_at, ghost) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id, stage) DO UPDATE SET time_ms = excluded.time_ms, splits = excluded.splits, device = excluded.device, gearbox = excluded.gearbox, set_at = excluded.set_at, ghost = excluded.ghost`),
    ghostOf: db.prepare('SELECT time_ms, ghost FROM bests WHERE user_id = ? AND stage = ? AND ghost IS NOT NULL'),
    topGhost: db.prepare(`${RANKED} SELECT r.user_id, r.username, r.time_ms, r.rank, b.ghost FROM ranked r JOIN bests b ON b.user_id = r.user_id AND b.stage = ?
      WHERE b.ghost IS NOT NULL ORDER BY r.pos LIMIT 1`),
    boardTop: db.prepare(`${RANKED} SELECT user_id, username, device, gearbox, time_ms, rank FROM ranked ORDER BY pos LIMIT ?`),
    boardAround: db.prepare(`${RANKED}, me AS (SELECT pos FROM ranked WHERE user_id = ?)
      SELECT user_id, username, device, gearbox, time_ms, rank FROM ranked, me WHERE ranked.pos BETWEEN me.pos - ? AND me.pos + ? ORDER BY ranked.pos`),
    boardSize: db.prepare('SELECT COUNT(*) AS n FROM bests b JOIN users u ON u.id = b.user_id WHERE b.stage = ? AND u.deactivated_at IS NULL'),
    /** How many active players are faster than `time_ms` on a stage. */
    fasterThan: db.prepare('SELECT COUNT(*) AS n FROM bests b JOIN users u ON u.id = b.user_id WHERE b.stage = ? AND b.time_ms < ? AND u.deactivated_at IS NULL'),
  };

  return {
    tx,
    /** The new user's id. */
    insertUser: (username: string, passwordHash: string) => Number(s.insertUser.run(username, passwordHash).lastInsertRowid),
    userByName: (username: string) => s.userByName.get(username) as UserRow | undefined,
    /** Names that differ only in case count as the same name. */
    userByNameNoCase: (username: string) => s.userByNameNoCase.get(username) as UserRow | undefined,
    setPassword: (id: number, passwordHash: string) => void s.setPassword.run(passwordHash, id),
    setDeactivated: (id: number, when: string | null) => void s.setDeactivated.run(when, id),
    /** The user, their sessions and (later) runs: gone for good. */
    deleteUser: (id: number) => void s.deleteUser.run(id),
    insertSession: (tokenHash: string, userId: number, expiresAt: string) => void s.insertSession.run(tokenHash, userId, expiresAt),
    sessionUser: (tokenHash: string, now: string) => s.sessionUser.get(tokenHash, now) as SessionUser | undefined,
    deleteSession: (tokenHash: string) => void s.deleteSession.run(tokenHash),
    deleteSessionsOf: (userId: number) => void s.deleteSessionsOf.run(userId),
    deleteExpiredSessions: (now: string) => void s.deleteExpiredSessions.run(now),
    /** Reads a real table, so the query reaches the file (/health). */
    ping: () => void s.ping.get(),
    insertRun: (userId: number, stage: string, timeMs: number, splits: number[], resets: number, device: string, gearbox: string) =>
      void s.insertRun.run(userId, stage, timeMs, JSON.stringify(splits), resets, device, gearbox),
    bestOf: (userId: number, stage: string) => s.bestOf.get(userId, stage) as BestRow | undefined,
    bestsOf: (userId: number) => s.bestsOf.all(userId) as BestRow[],
    setBest: (userId: number, stage: string, timeMs: number, splits: number[], device: string, gearbox: string, ghost: Uint8Array | null = null) =>
      void s.setBest.run(userId, stage, timeMs, JSON.stringify(splits), device, gearbox, new Date().toISOString(), ghost),
    /** The drive of a player's best, if it has one. */
    ghostOf: (userId: number, stage: string) => s.ghostOf.get(userId, stage) as { time_ms: number; ghost: Uint8Array } | undefined,
    /** The fastest best on a stage that has its drive. */
    topGhost: (stage: string) => s.topGhost.get(stage, stage) as { user_id: number; username: string; time_ms: number; rank: number; ghost: Uint8Array } | undefined,
    boardTop: (stage: string, count: number) => s.boardTop.all(stage, count) as BoardRow[],
    /** The rows from `around` places above the player to `around` below; empty if they have no time. */
    boardAround: (stage: string, userId: number, around: number) => s.boardAround.all(stage, userId, around, around) as BoardRow[],
    boardSize: (stage: string) => (s.boardSize.get(stage) as { n: number }).n,
    /** The rank a time has or would have: 1 + the players strictly faster. */
    rankOf: (stage: string, timeMs: number) => 1 + (s.fasterThan.get(stage, timeMs) as { n: number }).n,
    /** For tools and tests that need SQL of their own. */
    raw: db,
    close: () => db.close(),
  };
}

export type Db = ReturnType<typeof openDb>;

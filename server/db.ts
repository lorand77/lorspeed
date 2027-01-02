/**
 * The SQLite database, through Node's built-in node:sqlite (design.md §4): the schema, a
 * transaction helper (node:sqlite has none), and the statements the server runs, prepared once.
 * Raw SQL, no ORM. From LorConquest.
 *
 * Accounts (users) and their sessions: the cookie's token is kept only as its hash, so a copy of
 * the database holds no live session. Runs: every finished run posted; bests: each player's best
 * per stage, which the leaderboards rank; tries: how far each player's unfinished runs got (tries.ts);
 * achievements: what each player earned (achievements.ts).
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
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  metres INTEGER NOT NULL DEFAULT 0           -- from the start to the finish (a Daily Stage's file goes after a week)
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
-- Unfinished runs (tries.ts): one row per player and stage ever started.
CREATE TABLE IF NOT EXISTS tries (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  length INTEGER NOT NULL,                    -- the stage's, m (a Daily Stage's file goes after a week)
  furthest INTEGER NOT NULL DEFAULT 0,        -- m from the start, with what device and gearbox
  device TEXT NOT NULL,
  gearbox TEXT NOT NULL,
  metres INTEGER NOT NULL DEFAULT 0,          -- of all the tries before the last, together
  ms INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER,                         -- the last try: when it started (ms), null once it was finished
  last_metres INTEGER NOT NULL DEFAULT 0,     -- and how far it has got
  last_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, stage)
);
CREATE INDEX IF NOT EXISTS idx_tries_board ON tries (stage, furthest);
CREATE TABLE IF NOT EXISTS achievements (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  key TEXT NOT NULL,                          -- src/achievements.ts
  tier INTEGER NOT NULL,                      -- 1 to 3: a row for each step reached
  earned_at TEXT NOT NULL,
  PRIMARY KEY (user_id, key, tier)
);
`;

/** A leaderboard row. Equal times share a rank. */
export type BoardRow = { user_id: number; username: string; device: string; gearbox: string; time_ms: number; rank: number };
export type BestRow = { stage: string; time_ms: number; splits: string; device: string; gearbox: string; set_at: string };

/** A player who hasn't finished a stage: how far their best try got, m. */
export type UnfinishedRow = { user_id: number; username: string; furthest: number; length: number; device: string; gearbox: string };

/** A run as the achievements count it; `ghost`: its drive, if it is still the player's best (only allRuns). */
export type RunRow = { user_id: number; stage: string; time_ms: number; resets: number; gearbox: string; created_at: string; metres: number; ghost: Uint8Array | null };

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

  // From before achievements (2027-01-01): filled in by achievements.ts.
  const runColumns = db.prepare('PRAGMA table_info(runs)').all() as { name: string }[];
  if (!runColumns.some((c) => c.name === 'metres')) db.exec('ALTER TABLE runs ADD COLUMN metres INTEGER NOT NULL DEFAULT 0');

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
    insertRun: db.prepare('INSERT INTO runs (user_id, stage, time_ms, splits, resets, device, gearbox, metres) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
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
    leader: db.prepare(`${RANKED} SELECT user_id, time_ms FROM ranked ORDER BY pos LIMIT 1`),
    runsOf: db.prepare('SELECT user_id, stage, time_ms, resets, gearbox, created_at, metres, NULL AS ghost FROM runs WHERE user_id = ? ORDER BY id'),
    totalsOf: db.prepare(`SELECT COUNT(*) AS runs, COALESCE(SUM(time_ms), 0) AS ms, COALESCE(SUM(resets), 0) AS resets, COALESCE(SUM(metres), 0) AS metres,
      COUNT(DISTINCT CASE WHEN stage LIKE 'daily-%' THEN stage END) AS days FROM runs WHERE user_id = ?`),
    startTry: db.prepare(`INSERT INTO tries (user_id, stage, length, device, gearbox, started_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id, stage) DO UPDATE SET length = excluded.length, started_at = excluded.started_at,
        metres = metres + last_metres, ms = ms + last_ms, last_metres = 0, last_ms = 0`),
    openTry: db.prepare('SELECT started_at FROM tries WHERE user_id = ? AND stage = ?'),
    reportTry: db.prepare(`UPDATE tries SET last_metres = MAX(last_metres, :far), last_ms = MAX(last_ms, :ms), furthest = MAX(furthest, :far),
      device = CASE WHEN :far >= furthest THEN :device ELSE device END, gearbox = CASE WHEN :far >= furthest THEN :gearbox ELSE gearbox END
      WHERE user_id = :user AND stage = :stage`),
    closeTry: db.prepare('UPDATE tries SET started_at = NULL, last_metres = 0, last_ms = 0 WHERE user_id = ? AND stage = ?'),
    unfinishedTotals: db.prepare('SELECT COALESCE(SUM(metres + last_metres), 0) AS metres, COALESCE(SUM(ms + last_ms), 0) AS ms FROM tries WHERE user_id = ?'),
    unfinished: db.prepare(`SELECT t.user_id, u.username, t.furthest, t.length, t.device, t.gearbox FROM tries t JOIN users u ON u.id = t.user_id
      WHERE t.stage = ? AND u.deactivated_at IS NULL AND NOT EXISTS (SELECT 1 FROM bests b WHERE b.user_id = t.user_id AND b.stage = t.stage)
      ORDER BY CAST(t.furthest AS REAL) / t.length DESC, u.username LIMIT ?`),
    triesOf: db.prepare(`SELECT stage, furthest, length FROM tries t WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM bests b WHERE b.user_id = t.user_id AND b.stage = t.stage)`),
    places: db.prepare(`SELECT b.user_id, b.stage, RANK() OVER (PARTITION BY b.stage ORDER BY b.time_ms) AS rank
      FROM bests b JOIN users u ON u.id = b.user_id WHERE u.deactivated_at IS NULL`),
    players: db.prepare(`SELECT u.id, u.username, u.created_at,
        (SELECT COALESCE(SUM(metres), 0) FROM runs WHERE user_id = u.id) + (SELECT COALESCE(SUM(metres + last_metres), 0) FROM tries WHERE user_id = u.id) AS metres
      FROM users u WHERE u.deactivated_at IS NULL`),
    allRuns: db.prepare(`SELECT r.user_id, r.stage, r.time_ms, r.resets, r.gearbox, r.created_at, r.metres, b.ghost FROM runs r JOIN users u ON u.id = r.user_id
      LEFT JOIN bests b ON b.user_id = r.user_id AND b.stage = r.stage AND b.time_ms = r.time_ms WHERE u.deactivated_at IS NULL ORDER BY r.id`),
    stagesWithoutMetres: db.prepare('SELECT DISTINCT stage FROM runs WHERE metres = 0'),
    setMetres: db.prepare('UPDATE runs SET metres = ? WHERE stage = ? AND metres = 0'),
    addAchievement: db.prepare('INSERT OR IGNORE INTO achievements (user_id, key, tier, earned_at) VALUES (?, ?, ?, ?)'),
    achievementsOf: db.prepare('SELECT key, tier, earned_at AS at FROM achievements WHERE user_id = ? ORDER BY earned_at, key, tier'),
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
    insertRun: (userId: number, stage: string, timeMs: number, splits: number[], resets: number, device: string, gearbox: string, metres = 0) =>
      void s.insertRun.run(userId, stage, timeMs, JSON.stringify(splits), resets, device, gearbox, metres),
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
    /** Who is first on a stage; of two equal times, the earlier. */
    leader: (stage: string) => (s.leader.get(stage) as { user_id: number; time_ms: number } | undefined) ?? null,
    /** A player's runs, oldest first. */
    runsOf: (userId: number) => s.runsOf.all(userId) as RunRow[],
    /** All a player's runs together; `days`: how many different Daily Stages. */
    totalsOf: (userId: number) => s.totalsOf.get(userId) as { runs: number; ms: number; resets: number; metres: number; days: number },
    /** A try began (at `at`, ms): the one before it is added to the sums. */
    startTry: (userId: number, stage: string, length: number, device: string, gearbox: string, at: number) => void s.startTry.run(userId, stage, length, device, gearbox, at),
    /** When the player's try that is under way on a stage started (ms); null: there is none. */
    openTry: (userId: number, stage: string) => (s.openTry.get(userId, stage) as { started_at: number | null } | undefined)?.started_at ?? null,
    /** How far the try under way has got. */
    reportTry: (user: number, stage: string, far: number, ms: number, device: string, gearbox: string) => void s.reportTry.run({ user, stage, far, ms, device, gearbox }),
    /** The try under way was finished: it counts as a run. */
    closeTry: (userId: number, stage: string) => void s.closeTry.run(userId, stage),
    /** All a player's unfinished tries together. */
    unfinishedTotals: (userId: number) => s.unfinishedTotals.get(userId) as { metres: number; ms: number },
    /** Who tried a stage but never finished it, the furthest first. */
    unfinished: (stage: string, limit: number) => s.unfinished.all(stage, limit) as UnfinishedRow[],
    /** The stages a player tried but never finished. */
    triesOf: (userId: number) => s.triesOf.all(userId) as { stage: string; furthest: number; length: number }[],
    /** Every active player's rank on every stage they finished. */
    places: () => s.places.all() as { user_id: number; stage: string; rank: number }[],
    /** Every active player, with all the distance they drove. */
    players: () => s.players.all() as { id: number; username: string; created_at: string; metres: number }[],
    /** Every active player's runs, oldest first. */
    allRuns: () => s.allRuns.iterate() as Iterable<RunRow>,
    stagesWithoutMetres: () => s.stagesWithoutMetres.all() as { stage: string }[],
    setMetres: (stage: string, metres: number) => void s.setMetres.run(metres, stage),
    /** False if the player had it already. */
    addAchievement: (userId: number, key: string, tier: number, at: string) => s.addAchievement.run(userId, key, tier, at).changes > 0,
    achievementsOf: (userId: number) => s.achievementsOf.all(userId) as { key: string; tier: number; at: string }[],
    /** A number SQLite keeps in the file for the program: how far the achievements have caught up. */
    version: () => (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
    setVersion: (n: number) => db.exec(`PRAGMA user_version = ${Math.trunc(n)}`),
    /** For tools and tests that need SQL of their own. */
    raw: db,
    close: () => db.close(),
  };
}

export type Db = ReturnType<typeof openDb>;

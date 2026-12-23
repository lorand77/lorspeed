/**
 * A backup of the database, as one file, taken while the server runs (from LorConquest): VACUUM
 * INTO writes a consistent copy of everything, the write-ahead log included. Prints the file's
 * path, for scripts/backup.sh to send away, and removes copies in the folder older than --keep-days.
 *
 *   node tools/backup.ts [folder] [--keep-days N]    folder: ~/backups by default; the file is
 *                                                    lorspeed-backup-YYYY-MM-DD.sqlite (today's is replaced)
 *
 * Restoring is in docs/operations.md.
 */
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../server/config.ts';

export function backup(dbPath: string, folder: string, keepDays = 7, today = new Date()): string {
  mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `lorspeed-backup-${today.toISOString().slice(0, 10)}.sqlite`);
  rmSync(file, { force: true });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
  } finally {
    db.close();
  }
  for (const name of readdirSync(folder)) {
    const old = path.join(folder, name);
    if (/^lorspeed-backup-.*\.sqlite$/.test(name) && Date.now() - statSync(old).mtimeMs > keepDays * 86400000) rmSync(old);
  }
  return file;
}

if (import.meta.filename === process.argv[1]) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--keep-days');
  const keep = i >= 0 ? Number(args.splice(i, 2)[1]) : 7;
  console.log(backup(config.DB_PATH, args[0] ?? path.join(os.homedir(), 'backups'), keep));
}

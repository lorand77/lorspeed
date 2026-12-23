/**
 * The server's logger: one line per event, logfmt, to stdout (pm2 keeps it), from LorConquest.
 *
 *   2026-12-23T21:14:03.120Z INFO  auth.login user=12
 *
 * Every level goes to stdout, errors included, so one stream holds the whole story in order.
 * Fields whose name says secret (password, token, cookie…) are written as [redacted].
 */

const LEVELS = { silent: 0, error: 1, warn: 2, info: 3, debug: 4 };
type Level = keyof typeof LEVELS;
export type Fields = Record<string, unknown>;

export type Logger = {
  error(event: string, fields?: Fields): void;
  warn(event: string, fields?: Fields): void;
  info(event: string, fields?: Fields): void;
  debug(event: string, fields?: Fields): void;
  /** A logger that adds `fields` to every line it writes. */
  child(fields: Fields): Logger;
};

/** A field whose name contains one of these words is redacted, whatever the caller passed. */
const SECRET_WORDS = new Set(['password', 'hash', 'secret', 'token', 'session', 'sid', 'cookie', 'authorization']);

/** "password_hash", "sessionID" and "authToken" all name a secret; "side" does not. */
function isSecret(key: string): boolean {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((word) => SECRET_WORDS.has(word));
}

/** Bare when unambiguous, JSON-quoted otherwise, so no value can break the line or fake a field. */
function formatValue(value: unknown): string {
  if (value === null) return 'null';
  let s: string;
  if (value instanceof Date) s = value.toISOString();
  else if (value instanceof Error) s = `${value.name}: ${value.message}`;
  else if (typeof value === 'object') s = JSON.stringify(value);
  else s = String(value);
  return s === '' || /[^\x21-\x7e]|["=\\]/.test(s) ? JSON.stringify(s) : s;
}

function format(time: Date, level: Level, event: string, fields: Fields): string {
  let line = `${time.toISOString()} ${level.toUpperCase().padEnd(5)} ${event}`;
  const stacks: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (isSecret(key)) {
      line += ` ${key}=[redacted]`;
      continue;
    }
    if (value instanceof Error) {
      stacks.push(...String(value.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).map((l) => '    ' + l.trim()));
    }
    line += ` ${key}=${formatValue(value)}`;
  }
  return [line, ...stacks].join('\n') + '\n';
}

/** `write` receives each finished line; `now` the time to stamp. Both are for the tests. */
export function createLogger({
  level = 'info',
  write = (text: string) => void process.stdout.write(text),
  now = () => new Date(),
}: { level?: string; write?: (text: string) => void; now?: () => Date } = {}): Logger {
  // An unknown level (a typo in LOG_LEVEL) must not silence the server: info, and say so.
  const known = Object.hasOwn(LEVELS, level);
  const state = { level: (known ? level : 'info') as Level };
  const make = (base: Fields): Logger => {
    const at = (l: Level) => (event: string, fields: Fields = {}) => {
      if (LEVELS[l] <= LEVELS[state.level]) write(format(now(), l, event, { ...base, ...fields }));
    };
    return { error: at('error'), warn: at('warn'), info: at('info'), debug: at('debug'), child: (fields) => make({ ...base, ...fields }) };
  };
  const root = make({});
  if (!known) root.warn('log.bad_level', { level, using: 'info' });
  return root;
}

/** Writes nothing: for the tests. */
export const silentLog = createLogger({ level: 'silent' });

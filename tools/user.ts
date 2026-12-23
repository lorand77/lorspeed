/**
 * Accounts, by hand, on the server (docs/operations.md, "Accounts"), from LorConquest. Safe to run
 * while the server is up (the database is in WAL mode). The password is never an argument, so it
 * is not in the shell's history or `ps`: it is typed twice, hidden, or with no terminal, it is the
 * first line of stdin.
 *
 *   node tools/user.ts password <name>
 *   node tools/user.ts deactivate <name>    no log-in, shown nowhere, nothing deleted
 *   node tools/user.ts reactivate <name>    back as it was
 *   node tools/user.ts delete <name>        asks for the name to be typed back; no undo
 */
import readline from 'node:readline';
import { config } from '../server/config.ts';
import { openDb } from '../server/db.ts';
import { changePassword, deactivateAccount, deleteAccount, reactivateAccount } from '../server/accounts.ts';

function usage(message?: string): never {
  if (message) console.error('error:', message);
  console.error('usage: node tools/user.ts password|deactivate|reactivate|delete <name>');
  process.exit(2);
}

function ask(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let muted = false;
    // Echo off while a password is typed: readline's own writer, wrapped.
    if (hidden) {
      const r = rl as unknown as { _writeToOutput: (s: string) => void };
      r._writeToOutput = (s: string) => void (muted ? null : process.stdout.write(s));
    }
    rl.question(question, (answer) => {
      muted = false;
      if (hidden) process.stdout.write('\n');
      rl.close();
      resolve(hidden ? answer : answer.trim());
    });
    muted = hidden;
    rl.on('close', () => resolve('')); // stdin ended with no answer
  });
}

async function readPassword(): Promise<string> {
  if (!process.stdin.isTTY) {
    let data = '';
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) data += chunk;
    return data.split(/\r?\n/)[0];
  }
  const first = await ask('New password: ', true);
  const second = await ask('Repeat password: ', true);
  if (first !== second) usage('the passwords do not match');
  return first;
}

const [command, name] = process.argv.slice(2);
if (!['password', 'deactivate', 'reactivate', 'delete'].includes(command) || !name) usage();
const db = openDb(config.DB_PATH);
const fail = (error: string): never => {
  console.error('error:', error);
  process.exit(1);
};

if (command === 'password') {
  const r = await changePassword(db, name, await readPassword());
  if ('error' in r) fail(r.error);
  else console.log(`password set for ${r.user.username} (id ${r.user.id}); their sessions stay logged in`);
} else if (command === 'deactivate' || command === 'reactivate') {
  const r = command === 'deactivate' ? deactivateAccount(db, name) : reactivateAccount(db, name);
  if ('error' in r) fail(r.error);
  else console.log(command === 'deactivate' ? `deactivated ${r.user.username}: no log-in, logged out, shown nowhere; nothing deleted` : `reactivated ${r.user.username}`);
} else {
  const user = db.userByNameNoCase(name) ?? fail(`no such user: ${name}`);
  console.log(`${user.username} (id ${user.id}), joined ${user.created_at.slice(0, 10)}: the account, its sessions and its times are deleted for good, and the name freed.`);
  if ((await ask(`Type ${user.username} to delete it: `)) !== user.username) fail('not confirmed; nothing deleted');
  const r = deleteAccount(db, user.username);
  if ('error' in r) fail(r.error);
  else console.log(`deleted ${user.username}`);
}
db.close();

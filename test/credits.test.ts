/** The credits are complete: every asset is in assets/CREDITS.md, and every one by somebody else on the Credits screen. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CREDITS } from '../src/ui/credits.ts';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

/** The table's rows: file patterns, author, licence, source page. */
const rows = read('assets/CREDITS.md').split('\n').filter((l) => l.startsWith('| `')).map((l) => {
  const [files, , author, licence, source] = l.split('|').slice(1, -1).map((c) => c.trim());
  return { files: [...files.matchAll(/`([^`]+)`/g)].map((m) => m[1]), author, licence: licence.replaceAll('*', ''), source: source.match(/https:\S+/)?.[0] };
});

test('every asset file is listed with its author and licence', () => {
  const patterns = rows.flatMap((r) => r.files).map((f) => new RegExp(`^${f.replace(/[.]/g, '\\.').replaceAll('*', '[^/]*')}`));
  const files = readdirSync(new URL('assets/', root), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => `${f.parentPath.replaceAll('\\', '/')}/${f.name}`.split('/assets/').pop()!)
    // The stages are generated; the licences and the list itself need none.
    .filter((f) => !f.startsWith('stages/') && !/\.(md|txt)$/.test(f));
  assert.ok(files.length > 30);
  for (const f of files) assert.ok(patterns.some((p) => p.test(f)), `assets/${f} is not in assets/CREDITS.md`);
});

test('the Credits screen names every work by somebody else, with its page, author and licence', () => {
  const others = rows.filter((r) => !r.licence.startsWith('own work'));
  assert.ok(others.length > 15);
  for (const { files, author, licence, source } of others) {
    const credit = CREDITS.find((c) => c.works.some((w) => w.url === source));
    assert.ok(credit, `${files[0]} is not on the Credits screen (${source})`);
    assert.ok(licence.replace('CC-BY', 'CC BY').startsWith(credit.licence.replace('SIL Open Font License', 'SIL OFL')), `${files[0]}: ${licence}, the screen says ${credit.licence}`);
    if (licence.startsWith('CC')) assert.ok(credit.who.includes(author.split(' (')[0]), `${files[0]}: by ${author}, the screen says ${credit.who}`);
  }
});

test('the licences that ask for it come with the game', () => {
  const texts = read('public/licences.txt').replaceAll('\r', '');
  for (const f of ['node_modules/three/LICENSE', 'node_modules/@dimforge/rapier3d-compat/LICENSE', 'assets/fonts/OFL-barlow.txt', 'assets/fonts/OFL-inter.txt']) {
    assert.ok(texts.includes(read(f).replaceAll('\r', '').trim()), `public/licences.txt lacks ${f}`);
  }
});

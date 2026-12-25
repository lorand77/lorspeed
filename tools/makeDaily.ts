/**
 * Makes one day's Daily Stage: node tools/makeDaily.ts [day] [folder]
 *
 * day: 2026-12-25 (today in UTC by default); folder: data/daily. The server runs this by itself
 * for today and tomorrow (server/daily.ts), as a process of its own: it takes 5 to 20 seconds of
 * full work and about 450 MB. By hand it replaces the day's file, so only before anyone drove it.
 */
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../server/config.ts';
import { dailyId, dayOf, dayOfDaily } from '../src/sim/daily.ts';
import { generateCheckedStage } from './stage/generate.ts';
import { dailySpec } from './stage/stages.ts';

const day = process.argv[2] ?? dayOf(Date.now());
const folder = process.argv[3] ?? config.DAILY_DIR;
if (!dayOfDaily(dailyId(day))) {
  console.error(`Not a day: ${day} (write it as 2026-12-25)`);
  process.exit(1);
}
// The game and the other sites on the machine go first.
os.setPriority(os.constants.priority.PRIORITY_LOW);

const started = performance.now();
const { data, tried } = await generateCheckedStage(dailySpec(day));
for (const t of tried) console.log(`  seed ${t.seed}: ${t.problem}`);
mkdirSync(folder, { recursive: true });
const file = path.join(folder, `${data.id}.json`);
// Written beside it, then renamed: the server never sees half a file.
writeFileSync(`${file}.part`, JSON.stringify(data));
renameSync(`${file}.part`, file);
console.log(`${file} "${data.name}": seed ${data.seed}, ${((performance.now() - started) / 1000).toFixed(1)} s`);

/**
 * Generates the fixed stages into assets/stages/<id>.json: node tools/makeStages.ts [id ...]
 * (or npm run stages). Prints what each attempt was rejected for (cutting across the grass
 * included: a few seconds a stage), and the result's numbers.
 * Also writes assets/stages/index.json: every stage's summary for stage select.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Stage, type StageData } from '../src/sim/stage.ts';
import { summarise } from '../src/sim/stageIndex.ts';
import { generateCheckedStage } from './stage/generate.ts';
import { STAGES } from './stage/stages.ts';

const out = fileURLToPath(new URL('../assets/stages/', import.meta.url));
const wanted = process.argv.slice(2);

for (const spec of STAGES.filter((s) => wanted.length === 0 || wanted.includes(s.id))) {
  const started = performance.now();
  const { data, tried } = await generateCheckedStage(spec);
  for (const t of tried) console.log(`  ${spec.id} seed ${t.seed}: ${t.problem}`);
  const json = JSON.stringify(data);
  writeFileSync(`${out}${spec.id}.json`, json);
  const stage = new Stage(data);
  const ys = stage.road.map((p) => p.y);
  const t = data.terrain;
  console.log(
    `${spec.id} "${spec.name}": seed ${data.seed}, road ${(stage.length / 1000).toFixed(2)} km, ` +
      `climbs ${(Math.max(...ys) - Math.min(...ys)).toFixed(0)} m, terrain ${t.nx}×${t.nz} (${((t.nx - 1) * t.cell / 1000).toFixed(1)}×${((t.nz - 1) * t.cell / 1000).toFixed(1)} km), ` +
      `${(json.length / 1e6).toFixed(2)} MB, ${((performance.now() - started) / 1000).toFixed(1)} s`,
  );
}

// The index: a summary of every fixed stage, in the order of the list.
const index = STAGES.map((spec) => summarise(JSON.parse(readFileSync(`${out}${spec.id}.json`, 'utf8')) as StageData));
writeFileSync(`${out}index.json`, JSON.stringify(index));
console.log(`index.json: ${index.length} stages`);

import { dailyId, DAY_MS } from '../../src/sim/daily.ts';
import type { StageSpec } from './generate.ts';

/**
 * The fixed stages. Changing a seed changes the stage (and makes old times meaningless), so a
 * released stage keeps its seed for good.
 */
export const STAGES: StageSpec[] = [
  { id: 'tuscany-1', name: "Val d'Orcia", region: 'Tuscany', seed: 1001 },
  { id: 'tuscany-2', name: 'Crete Senesi', region: 'Tuscany', seed: 2001 },
  { id: 'tuscany-3', name: 'Chianti', region: 'Tuscany', seed: 3001 },
  { id: 'utah-1', name: 'Monument Valley', region: 'Utah', land: 'monument-valley', seed: 4001 },
  { id: 'utah-2', name: 'Arches', region: 'Utah', land: 'arches', seed: 5001 },
  { id: 'utah-3', name: 'Bryce Canyon', region: 'Utah', land: 'bryce', seed: 6024 },
];

/** Real places in Tuscany for the Daily Stages, one after the other (none is a fixed stage's). */
export const DAILY_NAMES = [
  'Pienza', 'Volterra', 'Radda', 'Cortona', 'Asciano', 'Montepulciano', 'Certaldo', 'Pitigliano',
  'Greve', 'Radicofani', 'Anghiari', 'San Gimignano', 'Bolgheri', 'Murlo', 'Castellina', 'Sarteano',
  'Vinci', 'Monteriggioni', 'Scansano', 'Lucignano', 'Panzano', 'Bagno Vignoni', 'Suvereto', 'Poppi',
  'Buonconvento', 'Gaiole', 'Sovana', 'Cetona', "Casole d'Elsa", 'Trequanda', 'Barga', 'Monticchiello',
  'Massa Marittima', 'Sinalunga', 'Montefioralle', 'Chiusi', 'Saturnia', 'San Quirico', 'Petroio',
  "Colle Val d'Elsa", "Castiglione d'Orcia",
];

/**
 * A day's Daily Stage: name and first seed from the date. The days' seeds are 1000 apart, so the
 * seeds tried after a failed check never reach the next day's.
 */
export function dailySpec(day: string): StageSpec {
  const n = Date.parse(`${day}T00:00:00Z`) / DAY_MS;
  return { id: dailyId(day), name: DAILY_NAMES[n % DAILY_NAMES.length], region: 'Tuscany', seed: n * 1000 };
}

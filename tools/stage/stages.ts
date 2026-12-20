import type { StageSpec } from './generate.ts';

/**
 * The fixed stages. Changing a seed changes the stage (and makes old times meaningless), so a
 * released stage keeps its seed for good. The Daily Stage (later) is seeded from the date.
 */
export const STAGES: StageSpec[] = [
  { id: 'tuscany-1', name: "Val d'Orcia", region: 'Tuscany', seed: 1001 },
  { id: 'tuscany-2', name: 'Crete Senesi', region: 'Tuscany', seed: 2001 },
  { id: 'tuscany-3', name: 'Chianti', region: 'Tuscany', seed: 3001 },
];

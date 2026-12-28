import type { StageData } from './stage.ts';

/** What stage select shows about a stage, without loading the whole stage file. */
export type StageSummary = {
  id: string;
  name: string;
  region: string;
  /** m */
  length: number;
  /** Height difference between the road's lowest and highest points, m. */
  climb: number;
  checkpoints: number;
  /** The road from above, a point every ~20 m: [x, z, x, z, …], rounded to metres. */
  map: number[];
  /** Indexes into the map's points of the start and of each checkpoint (the last is the finish). */
  marks: number[];
};

const MAP_STEP = 20;

export function summarise(data: StageData): StageSummary {
  const p = data.road.points;
  const spacing = data.road.spacing;
  const every = Math.round(MAP_STEP / spacing);
  const count = p.length / 3;
  const map: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < count; i++) {
    ys.push(p[i * 3 + 1]);
    if (i % every === 0 || i === count - 1) map.push(Math.round(p[i * 3]) || 0, Math.round(p[i * 3 + 2]) || 0);
  }
  const mark = (s: number) => Math.min(map.length / 2 - 1, Math.round(s / spacing / every));
  return {
    id: data.id,
    name: data.name,
    region: data.region,
    length: Math.round((count - 1) * spacing),
    climb: Math.round(Math.max(...ys) - Math.min(...ys)),
    checkpoints: data.checkpoints.length - 1,
    map,
    marks: [data.start, ...data.checkpoints].map(mark),
  };
}

/**
 * Personal bests, kept in the browser for now (milestone 4a moves them to the account).
 * Per stage: the best time and its checkpoint splits, for the gaps shown while driving.
 */

export type Best = { time: number; splits: number[]; date: string };

/** The 2: bests under the old name are from before the slow fields (2026-12-24), so unbeatable. */
const KEY = 'lorspeed.best2.';

export function loadBest(stageId: string): Best | null {
  try {
    const raw = localStorage.getItem(KEY + stageId);
    if (!raw) return null;
    const best = JSON.parse(raw) as Best;
    return typeof best.time === 'number' && Array.isArray(best.splits) ? best : null;
  } catch {
    return null;
  }
}

/** Saves the run if it is the first or a faster one; returns the previous best. */
export function recordRun(stageId: string, time: number, splits: number[]): Best | null {
  const previous = loadBest(stageId);
  if (!previous || time < previous.time) {
    localStorage.setItem(KEY + stageId, JSON.stringify({ time, splits, date: new Date().toISOString() } satisfies Best));
  }
  return previous;
}

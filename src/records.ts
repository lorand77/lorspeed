/**
 * Personal bests, kept in the browser for now (milestone 4a moves them to the account).
 * Per stage: the best time, its checkpoint splits, for the gaps shown while driving, and its ghost.
 */

export type Best = { time: number; splits: number[]; date: string; /** The drive as text (src/sim/ghost.ts). */ ghost?: string };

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
export function recordRun(stageId: string, time: number, splits: number[], ghost?: string): Best | null {
  const previous = loadBest(stageId);
  if (!previous || time < previous.time) {
    const best: Best = { time, splits, date: new Date().toISOString() };
    try {
      localStorage.setItem(KEY + stageId, JSON.stringify({ ...best, ghost }));
    } catch {
      // The browser's storage is full (it holds about 5 MB): the time matters more than the ghost.
      localStorage.setItem(KEY + stageId, JSON.stringify(best));
    }
  }
  return previous;
}

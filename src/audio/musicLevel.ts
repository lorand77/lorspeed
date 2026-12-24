/**
 * How loud the music is at each moment (design.md §1): it swells at the start and the finish, and
 * stays quiet on the road, where the player needs to hear the engine and the tyres. Apart from
 * music.ts so the tests can load it (Node can't import the song files).
 */
import type { RunPhase } from '../sim/run.ts';

/** 1 = the swell. */
export const MUSIC_LEVEL = { swell: 1, menu: 0.5, road: 0.3 };
/** Still loud this long after GO, s of stage time. */
export const HOLD_AFTER_GO = 4;
/** Rises over the last metres before the finish. */
export const FINISH_SPRINT = 200;
/** Loud this long after the finish, then as in the menus, s. */
export const HOLD_AFTER_FINISH = 10;

export type MusicMoment = {
  driving: boolean;
  /** Null: the test ground, which has no run. */
  run: { phase: RunPhase; sinceGo: number; toFinish: number; sinceFinish: number } | null;
};

export function musicLevel({ driving, run }: MusicMoment): number {
  const { swell, menu, road } = MUSIC_LEVEL;
  if (!driving) return menu;
  if (!run) return road;
  if (run.phase === 'countdown') return swell;
  if (run.phase === 'finished') return run.sinceFinish < HOLD_AFTER_FINISH ? swell : menu;
  if (run.sinceGo < HOLD_AFTER_GO) return swell;
  const sprint = Math.min(1, Math.max(0, 1 - run.toFinish / FINISH_SPRINT));
  return road + (swell - road) * sprint;
}

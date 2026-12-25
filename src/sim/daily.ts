/**
 * The Daily Stage's names for things: a day is a UTC date ("2026-12-25"), its stage's id is
 * "daily-2026-12-25". Shared by the game, the server and the tool that makes the stage.
 */
export const DAY_MS = 86_400_000;

/** The UTC day a moment (ms since 1970) falls in. */
export const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export const dailyId = (day: string): string => `daily-${day}`;

/** The day of a Daily Stage's id; null for any other text (a fixed stage, or nonsense). */
export function dayOfDaily(id: string): string | null {
  const day = /^daily-(\d{4}-\d{2}-\d{2})$/.exec(id)?.[1];
  if (!day) return null;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(ms) && dayOf(ms) === day ? day : null;
}

/**
 * The overall leaderboard: points for the place on each fixed stage (design.md §3), as in a rally
 * championship. The server adds them up (server/overall.ts); the game explains them.
 */

/** For places 1 to 10; finishing further down is worth FINISH_POINTS. */
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1] as const;
export const FINISH_POINTS = 1;

/** What a place on a stage is worth. Equal times share a place, and so its points. */
export const pointsFor = (rank: number): number => POINTS[rank - 1] ?? FINISH_POINTS;

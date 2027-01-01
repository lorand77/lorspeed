/**
 * The version of the driving: raised by one whenever the same driving would give another time (the
 * car's numbers or physics, the surfaces, the penalty, a fixed stage's road, land or anything the car
 * can hit), and only then.
 *
 * A page left open (an Xbox in standby) keeps the car it was loaded with. So every posted time says
 * which version it was driven with, and the server takes only its own (server/runs.ts); the game asks
 * for the server's before a run and loads itself again if they differ (src/game.ts).
 * test/handling.test.ts fails when the driving changed and this number didn't; every build runs it first.
 */
export const HANDLING: number = 1;

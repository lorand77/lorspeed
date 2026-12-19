import { TICK_SECONDS } from './physics.ts';

/**
 * The fixed-timestep clock.
 *
 * The screen refreshes at whatever rate it likes (60, 120, 144 Hz, or unevenly when the machine is
 * busy), but the simulation always advances in exact 1/60 s ticks, so it behaves the same on every
 * device. Each frame we add the real time that passed to an "accumulator" and run as many whole
 * ticks as fit; the leftover fraction (alpha, 0..1) tells the renderer how far it is between the
 * last two ticks, so it can draw the car in between and motion stays smooth.
 */
export class FixedStep {
  /** Never run more than this many ticks in one frame (after a stall the game slows down instead of freezing). */
  maxTicksPerFrame = 8;
  #accumulator = 0;

  /** Runs `tick` as many times as the elapsed time requires and returns alpha (0..1). */
  advance(elapsedSeconds: number, tick: () => void): number {
    this.#accumulator += elapsedSeconds;
    let ticks = 0;
    while (this.#accumulator >= TICK_SECONDS && ticks < this.maxTicksPerFrame) {
      tick();
      this.#accumulator -= TICK_SECONDS;
      ticks++;
    }
    if (ticks === this.maxTicksPerFrame) this.#accumulator = Math.min(this.#accumulator, TICK_SECONDS);
    return this.#accumulator / TICK_SECONDS;
  }

  reset(): void {
    this.#accumulator = 0;
  }
}

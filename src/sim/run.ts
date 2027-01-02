import type { CarState } from './car.ts';
import { NO_INPUT, type CarInput } from './input.ts';
import { TICK_SECONDS } from './physics.ts';
import type { Stage } from './stage.ts';

/** 3, 2, 1, go. */
export const COUNTDOWN_SECONDS = 3;
/** Added to the stage time for each reset to the road. */
export const RESET_PENALTY_SECONDS = 5;
/** Further from the road centre than this, a checkpoint doesn't count (no cutting across fields). */
const CHECKPOINT_REACH = 25;
/** The car's centre this far past the asphalt's edge still counts as on the road, m. */
const ON_ROAD_MARGIN = 0.5;

export type RunPhase = 'countdown' | 'running' | 'finished';

export type RunEvent =
  | { kind: 'go' }
  | { kind: 'checkpoint'; index: number; time: number }
  | { kind: 'finish'; time: number };

/**
 * One attempt at a stage: the countdown, the clock, the checkpoints, resets and the finish.
 * Times are in seconds, counted in simulation ticks (so they are exact and the same everywhere),
 * with the moment of crossing a line worked out within its tick.
 */
export class StageRun {
  readonly stage: Stage;
  phase: RunPhase = 'countdown';
  /** Ticks since the countdown began. */
  ticks = 0;
  resets = 0;
  /** Stage time at each checkpoint passed; the last checkpoint is the finish. */
  readonly splits: number[] = [];
  /** Distance along the road, m. */
  progress: number;
  /** Stage time at the finish. */
  finalTime = 0;
  /**
   * Where the car was last on the road (distance along it, m): a reset puts it back there, never
   * further on, so driving into a field and resetting can't skip a piece of road.
   */
  lastOnRoad: number;
  /** The furthest along the road the car has been, m: on the road, and never past a checkpoint it hasn't driven through. */
  furthest: number;
  #hint = -1;

  constructor(stage: Stage) {
    this.stage = stage;
    this.progress = stage.data.start;
    this.lastOnRoad = this.furthest = stage.data.start;
  }

  get penalty(): number {
    return this.resets * RESET_PENALTY_SECONDS;
  }

  /** Seconds left of the countdown (0 once running). */
  get countdown(): number {
    return Math.max(0, COUNTDOWN_SECONDS - this.ticks * TICK_SECONDS);
  }

  /** The stage clock, penalties included. */
  get time(): number {
    if (this.phase === 'finished') return this.finalTime;
    return Math.max(0, this.ticks * TICK_SECONDS - COUNTDOWN_SECONDS) + this.penalty;
  }

  /** What the car actually gets: held still before the start, braking to a stop after the finish. */
  carInput(input: CarInput, state: CarState): CarInput {
    if (this.phase === 'countdown') return { ...NO_INPUT, handbrake: true };
    if (this.phase === 'finished') return { ...NO_INPUT, brake: state.speed > 2 ? 1 : 0, handbrake: true };
    return input;
  }

  /** After each simulation tick. Returns what happened, if anything. */
  update(state: CarState): RunEvent | null {
    const before = this.time;
    this.ticks++;
    if (this.phase === 'countdown') {
      if (this.ticks * TICK_SECONDS >= COUNTDOWN_SECONDS) {
        this.phase = 'running';
        return { kind: 'go' };
      }
      return null;
    }
    if (this.phase !== 'running') return null;

    const here = this.stage.project(state.position.x, state.position.z, this.#hint);
    this.#hint = here.index;
    const was = this.progress;
    this.progress = here.s;
    if (Math.abs(here.lateral) < this.stage.width / 2 + ON_ROAD_MARGIN) this.lastOnRoad = here.s;
    const next = this.stage.data.checkpoints[this.splits.length];
    this.furthest = Math.max(this.furthest, Math.min(this.lastOnRoad, next));
    if (was < next && here.s >= next && Math.abs(here.lateral) < CHECKPOINT_REACH) {
      // When, within this tick, the line was crossed.
      const fraction = here.s > was ? (next - was) / (here.s - was) : 1;
      const time = before + fraction * TICK_SECONDS;
      this.splits.push(time);
      if (this.splits.length === this.stage.data.checkpoints.length) {
        this.phase = 'finished';
        this.finalTime = time;
        return { kind: 'finish', time };
      }
      return { kind: 'checkpoint', index: this.splits.length - 1, time };
    }
    return null;
  }

  /**
   * Reset to the road: where on the road the car goes (back on the centre line where it was last
   * on the road, facing along it) and the penalty is counted. Only while running.
   */
  resetPoint(): number | null {
    if (this.phase !== 'running') return null;
    this.resets++;
    return Math.max(this.stage.data.start, this.lastOnRoad);
  }
}

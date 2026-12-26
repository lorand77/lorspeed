/**
 * Ghosts: a run's drive, recorded as where the car was and how it was turned, 10 times a second,
 * and played back with smooth blending in between. Positions, not inputs, so a ghost looks the same
 * in every browser and stays right when the car's handling changes (design.md §3).
 *
 * Everything goes by the stage clock, penalties included: after a reset the clock jumps 5 s, so the
 * ghost waits 5 s where it was put back, and a player who resets sees the ghost gain 5 s.
 *
 * As text (posted, stored): base64 of
 *   uint8 version · uint8 samples per second · uint16 samples · int32 x, y, z of the first, cm
 *   then for each sample 7 × int16: x, y, z since the one before, cm · rotation x, y, z, w × 32767
 * all little-endian: about 12 KB for a 90 s run.
 */
import { Quaternion, Vector3 } from 'three';
import { TICK_SECONDS } from './physics.ts';
import { base64ToBytes } from './stage.ts';

const VERSION = 1;
const PER_SECOND = 10;
const TICKS_PER_SAMPLE = Math.round(1 / TICK_SECONDS / PER_SECOND);
/** Longest ghost, 5 minutes: more wouldn't fit a request (server/app.ts takes 64 KB). */
const MAX_SAMPLES = 5 * 60 * PER_SECOND + 1;
const HEADER = 16;
const SAMPLE = 14;
/** Further apart than this, two samples are a jump (a reset), not driving, m: 290 km/h. */
const JUMP = 8;

type Pose = { position: Vector3; rotation: Quaternion };

export class Ghost {
  readonly count: number;
  readonly #positions: Float32Array;
  readonly #rotations: Float32Array;
  readonly #a = new Vector3();
  readonly #b = new Vector3();
  readonly #q = new Quaternion();

  constructor(positions: Float32Array, rotations: Float32Array) {
    this.#positions = positions;
    this.#rotations = rotations;
    this.count = positions.length / 3;
  }

  /** Until when it was recorded, s on the stage clock: at or just after the finish. */
  get end(): number {
    return (this.count - 1) / PER_SECOND;
  }

  /** Where the car was at `time` on the stage clock. After the end it rolls on, straight ahead. */
  at(time: number, into: Pose): void {
    const f = Math.max(0, time * PER_SECOND);
    const i = Math.min(this.count - 2, Math.floor(f));
    const u = f - i;
    this.#a.fromArray(this.#positions, i * 3);
    this.#b.fromArray(this.#positions, i * 3 + 3);
    into.rotation.fromArray(this.#rotations, i * 4);
    this.#q.fromArray(this.#rotations, i * 4 + 4);
    if (this.#a.distanceTo(this.#b) > JUMP) {
      if (u < 1) into.position.copy(this.#a);
      else {
        into.position.copy(this.#b);
        into.rotation.copy(this.#q);
      }
      return;
    }
    into.position.lerpVectors(this.#a, this.#b, u);
    into.rotation.slerp(this.#q, Math.min(1, u));
  }
}

/** Records a run, tick by tick, from the start signal to the finish. */
export class GhostRecorder {
  readonly #positions: Vector3[] = [];
  readonly #rotations: Quaternion[] = [];
  /** The stage clock at the last tick, in ticks. */
  #clock = 0;

  /** After each tick while the run is on; `time`: the stage clock. */
  tick(time: number, car: Pose): void {
    this.#clock = Math.round(time / TICK_SECONDS);
    // More than one after a reset: the clock jumped, the car waits. One too many is enough to know
    // the run is too long; no need to keep hours of a parked car.
    while (this.#positions.length <= MAX_SAMPLES && this.#positions.length * TICKS_PER_SAMPLE <= this.#clock) this.#add(car.position, car.rotation);
  }

  /** In the tick that crossed the finish line: the whole run as text; null if it can't be kept (too long). */
  finish(car: Pose): string | null {
    const count = this.#positions.length;
    if (count === 0 || count > MAX_SAMPLES) return null;
    // The last sample falls after the finish: where the car will be then, going on as it does now.
    const last = this.#positions[count - 1];
    const since = this.#clock + 1 - (count - 1) * TICKS_PER_SAMPLE;
    this.#add(last.clone().lerp(car.position, TICKS_PER_SAMPLE / since), car.rotation);
    return encode(this.#positions, this.#rotations);
  }

  #add(position: Vector3, rotation: Quaternion): void {
    this.#positions.push(position.clone());
    this.#rotations.push(rotation.clone());
  }
}

function encode(positions: Vector3[], rotations: Quaternion[]): string | null {
  if (positions.length > MAX_SAMPLES) return null;
  const bytes = new Uint8Array(HEADER + positions.length * SAMPLE);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, VERSION);
  view.setUint8(1, PER_SECOND);
  view.setUint16(2, positions.length, true);
  // Differences between rounded places, so the rounding never adds up.
  const cm = (p: Vector3) => [Math.round(p.x * 100), Math.round(p.y * 100), Math.round(p.z * 100)];
  let before = cm(positions[0]);
  before.forEach((v, k) => view.setInt32(4 + k * 4, v, true));
  for (const [i, p] of positions.entries()) {
    const at = HEADER + i * SAMPLE;
    const now = cm(p);
    for (let k = 0; k < 3; k++) {
      const step = now[k] - before[k];
      if (Math.abs(step) > 32767) return null; // put back over 300 m away: not worth a bigger format
      view.setInt16(at + k * 2, step, true);
    }
    before = now;
    rotations[i].toArray().forEach((v, k) => view.setInt16(at + 6 + k * 2, Math.round(v * 32767), true));
  }
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}

/** A ghost from its text; null if it isn't one (the server gets whatever a page sends). */
export function decodeGhost(text: unknown): Ghost | null {
  if (typeof text !== 'string') return null;
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(text);
  } catch {
    return null;
  }
  if (bytes.length < HEADER) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(2, true);
  if (view.getUint8(0) !== VERSION || view.getUint8(1) !== PER_SECOND) return null;
  if (count < 2 || count > MAX_SAMPLES || bytes.length !== HEADER + count * SAMPLE) return null;
  const positions = new Float32Array(count * 3);
  const rotations = new Float32Array(count * 4);
  const place = [0, 1, 2].map((k) => view.getInt32(4 + k * 4, true));
  const q = new Quaternion();
  for (let i = 0; i < count; i++) {
    const at = HEADER + i * SAMPLE;
    for (let k = 0; k < 3; k++) positions[i * 3 + k] = (place[k] += view.getInt16(at + k * 2, true)) / 100;
    q.fromArray([0, 1, 2, 3].map((k) => view.getInt16(at + 6 + k * 2, true) / 32767));
    if (q.length() < 0.9) return null;
    q.normalize().toArray(rotations, i * 4);
  }
  return new Ghost(positions, rotations);
}

/** A checkpoint may be passed this far from the road's centre (run.ts: 25 m), plus a little. */
const GATE_REACH = 30;

/**
 * Whether a ghost belongs to a run: as long as its time, and at each checkpoint (`gates`: x, z)
 * when the splits say.
 */
export function ghostFits(ghost: Ghost, time: number, splits: number[], gates: [x: number, z: number][]): boolean {
  if (ghost.end < time - 0.01 || ghost.end > time + 0.25) return false;
  const pose = { position: new Vector3(), rotation: new Quaternion() };
  return gates.every(([x, z], i) => {
    ghost.at(splits[i], pose);
    return Math.hypot(pose.position.x - x, pose.position.z - z) < GATE_REACH;
  });
}

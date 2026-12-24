/**
 * Sounds besides the engine: tyre squeal, wind, grass under the wheels, and birds.
 *
 * - Tyre squeal: a recorded loop, louder (and a little higher) the harder the tyres slide on
 *   asphalt.
 * - Wind and grass: made here from noise (random samples) through filters. A filter keeps some
 *   pitches and drops others: wind is noise with the highs cut, opening up with speed; grass is
 *   a narrow band of low-middle noise.
 * - Birds: a recorded countryside loop, quietly, in the menus too; only while the music is off.
 *
 * Recordings: tyre squeal loop by audible-edge (Tom Haigh, CC-BY 3.0), birds by isaiah658 (CC0),
 * both from OpenGameArt.
 */

import birdsUrl from '../../assets/sounds/birds.mp3?url';
import squealUrl from '../../assets/sounds/tyre-squeal.mp3?url';
import type { CarState } from '../sim/car.ts';
import { SURFACES } from '../sim/surfaces.ts';
import { makeSeamless, rms } from './engineSound.ts';

/**
 * Loudness, as RMS (the engine loops play at 0.25 each). Squeal: from and full at these slips
 * (m/s). Wind and grass: full at these speeds (m/s).
 */
const SQUEAL = { from: 2, full: 9, level: 0.18 };
const WIND = { level: 0.22, fullSpeed: 45 };
const GRASS = { level: 0.3, fullSpeed: 12 };
const BIRDS = { level: 0.03 };
const SMOOTH = 0.06;

export class WorldSound {
  readonly #context: AudioContext;
  /** Car sounds (squeal, wind, grass): silent in the menus, like the engine. */
  readonly #car: GainNode;
  readonly #squeal: { gain: GainNode; source: AudioBufferSourceNode; level: number };
  readonly #wind: { gain: GainNode; filter: BiquadFilterNode };
  readonly #grass: { gain: GainNode };
  readonly #birds: { gain: GainNode; level: number };
  #birdsOn = true;
  #muted = false;

  private constructor(context: AudioContext, output: AudioNode, squeal: AudioBuffer, birds: AudioBuffer) {
    this.#context = context;
    this.#car = context.createGain();
    this.#car.connect(output);

    this.#squeal = { gain: context.createGain(), source: loop(context, squeal), level: SQUEAL.level / rms(squeal) };
    this.#squeal.gain.gain.value = 0;
    this.#squeal.source.connect(this.#squeal.gain).connect(this.#car);

    const noise = noiseBuffer(context);
    const windFilter = context.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 300;
    this.#wind = { gain: context.createGain(), filter: windFilter };
    this.#wind.gain.gain.value = 0;
    loop(context, noise).connect(windFilter).connect(this.#wind.gain).connect(this.#car);

    const grassFilter = context.createBiquadFilter();
    grassFilter.type = 'bandpass';
    grassFilter.frequency.value = 450;
    grassFilter.Q.value = 0.8;
    this.#grass = { gain: context.createGain() };
    this.#grass.gain.gain.value = 0;
    loop(context, noise, 0.5).connect(grassFilter).connect(this.#grass.gain).connect(this.#car);

    this.#birds = { gain: context.createGain(), level: BIRDS.level / rms(birds) };
    this.#birds.gain.gain.value = this.#birds.level;
    loop(context, birds).connect(this.#birds.gain).connect(output);
  }

  static async load(context: AudioContext, output: AudioNode): Promise<WorldSound> {
    const decode = async (url: string, fade: number) => makeSeamless(context, await context.decodeAudioData(await (await fetch(url)).arrayBuffer()), fade);
    const [squeal, birds] = await Promise.all([decode(squealUrl, 0.05), decode(birdsUrl, 1.5)]);
    return new WorldSound(context, output, squeal, birds);
  }

  /** Every frame. */
  update(state: CarState): void {
    const now = this.#context.currentTime;
    let slip = 0;
    let onGrass = 0;
    for (const w of state.wheels) {
      if (!w.onGround) continue;
      if (SURFACES[w.surface].road) slip = Math.max(slip, w.slip);
      else onGrass++;
    }
    const speed = Math.abs(state.speed);
    const squeal = Math.min(1, Math.max(0, (slip - SQUEAL.from) / (SQUEAL.full - SQUEAL.from)));
    this.#squeal.gain.gain.setTargetAtTime(this.#squeal.level * squeal, now, SMOOTH);
    this.#squeal.source.playbackRate.setTargetAtTime(0.92 + 0.16 * squeal, now, SMOOTH);

    const wind = Math.min(1, speed / WIND.fullSpeed);
    this.#wind.gain.gain.setTargetAtTime(WIND.level * wind * wind, now, 0.2);
    this.#wind.filter.frequency.setTargetAtTime(250 + 1400 * wind, now, 0.2);

    const grass = (onGrass / state.wheels.length) * Math.min(1, speed / GRASS.fullSpeed);
    this.#grass.gain.gain.setTargetAtTime(GRASS.level * grass, now, SMOOTH);
  }

  /** The birds sing only without music. */
  setBirds(on: boolean): void {
    if (on === this.#birdsOn) return;
    this.#birdsOn = on;
    this.#birds.gain.gain.setTargetAtTime(on ? this.#birds.level : 0, this.#context.currentTime, 0.5);
  }

  /** Car sounds off (menus, pause); the birds go on. */
  setMuted(muted: boolean): void {
    if (muted === this.#muted) return;
    this.#muted = muted;
    this.#car.gain.setTargetAtTime(muted ? 0 : 1, this.#context.currentTime, 0.05);
  }
}

/** A looping source, started at a random point (so layers don't line up). */
function loop(context: AudioContext, buffer: AudioBuffer, rate = 1): AudioBufferSourceNode {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.playbackRate.value = rate;
  source.start(0, Math.random() * buffer.duration);
  return source;
}

/** Two seconds of white noise (every sample random): the raw material of wind and rustling. */
function noiseBuffer(context: AudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

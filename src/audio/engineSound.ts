/**
 * Engine sound: pitch follows the rpm, the mix follows the load (how hard the engine works).
 *
 * Six real recordings, on and off the throttle at three rpms. The two nearest to the current rpm
 * play together, sped up or slowed down to match it, and cross-fade; on/off throttle cross-fade
 * with the load. (Chosen by ear in milestone 1 over a synthesised engine and a single recording.)
 *
 * Recordings: Mercedes 190E 16V on a dynamometer, microphone 9 m in front of the car (Chippy569,
 * Freesound, CC0).
 * Web Audio basics: an AudioContext is a graph of nodes (sources → gains/filters → speakers);
 * an AudioBufferSourceNode loops a decoded sound, and its playbackRate changes speed and pitch.
 */

import offHigh from '../../assets/sounds/engine/off-6500-distant.mp3?url';
import offLow from '../../assets/sounds/engine/off-500-distant.mp3?url';
import offMid from '../../assets/sounds/engine/off-2500-distant.mp3?url';
import onHigh from '../../assets/sounds/engine/on-6500-distant.mp3?url';
import onLow from '../../assets/sounds/engine/on-500-distant.mp3?url';
import onMid from '../../assets/sounds/engine/on-2500-distant.mp3?url';
import { OFF } from '../render/switches.ts';

/**
 * The loops, with the rpm each was really recorded at. The file names carry the recordist's
 * rough labels (500, 2500, 6500); the rpm here is measured from the pitch (4 cylinders, so the
 * sound repeats every two turns of the engine).
 */
const LAYERS: { url: string; rpm: number; on: boolean }[] = [
  { url: onLow, rpm: 1280, on: true },
  { url: onMid, rpm: 2560, on: true },
  { url: onHigh, rpm: 6220, on: true },
  { url: offLow, rpm: 1010, on: false },
  { url: offMid, rpm: 2420, on: false },
  { url: offHigh, rpm: 6300, on: false },
];

/** Loudness of the off-throttle sound compared with on-throttle. */
const OFF_LEVEL = 0.4;
/** How quickly the sound follows rpm and load changes, s. */
const SMOOTH = 0.025;
/** Master level at 100 % volume. */
const VOLUME = 0.7;
const IDLE = 900;
const REDLINE = 7000;

type Layer = { rpm: number; on: boolean; level: number; source: AudioBufferSourceNode; gain: GainNode };

export class EngineSound {
  readonly context = new AudioContext();
  /** Every sound goes through this (the volume setting); then a compressor, then the speakers. */
  readonly master = this.context.createGain();
  /** The engine alone (muted in the menus). */
  readonly #engine = this.context.createGain();
  #layers: Layer[] = [];
  #volume = 1;
  #muted = false;

  private constructor() {
    const compressor = this.context.createDynamicsCompressor();
    this.master.gain.value = VOLUME;
    this.master.connect(compressor).connect(this.context.destination);
    this.#engine.connect(this.master);
    // ?off=sound: no sound at all, the sound engine stopped (src/render/switches.ts).
    if (OFF.has('sound')) {
      void this.context.suspend();
      return;
    }
    // Browsers only start sound after a click or key press on the page.
    const resume = () => void this.context.resume();
    window.addEventListener('pointerdown', resume);
    window.addEventListener('pointerup', resume); // on a touch screen only lifting the finger counts
    window.addEventListener('keydown', resume);
  }

  /** Loads and decodes the recordings; the engine then idles until update() says otherwise. */
  static async load(): Promise<EngineSound> {
    const sound = new EngineSound();
    const ctx = sound.context;
    sound.#layers = await Promise.all(
      LAYERS.map(async ({ url, rpm, on }) => {
        const decoded = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
        const buffer = makeSeamless(ctx, decoded, 0.015);
        const gain = ctx.createGain();
        gain.gain.value = 0;
        gain.connect(sound.#engine);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.connect(gain);
        source.start(0, Math.random() * buffer.duration); // random start: the layers don't line up
        return { rpm, on, level: 0.25 / rms(buffer), source, gain }; // all loops equally loud
      }),
    );
    return sound;
  }

  /** False until the player has clicked or pressed a key (browser rule). */
  get running(): boolean {
    return this.context.state === 'running';
  }

  /** Every frame. load: 0..1. */
  update(rpm: number, load: number): void {
    const now = this.context.currentTime;
    const loudness = 0.65 + (0.35 * (rpm - IDLE)) / (REDLINE - IDLE);
    // Equal-power cross-fades (cos/sin) keep the total loudness steady between two layers.
    const onShare = Math.sin((load * Math.PI) / 2);
    const offShare = Math.cos((load * Math.PI) / 2) * OFF_LEVEL;
    for (const on of [true, false]) {
      const group = this.#layers.filter((l) => l.on === on).sort((a, b) => a.rpm - b.rpm);
      // The two layers around this rpm, and how far between them (on a log scale, like pitch).
      let i = 0;
      while (i < group.length - 2 && rpm > group[i + 1].rpm) i++;
      const lo = group[i].rpm;
      const hi = group[i + 1].rpm;
      const t = Math.min(1, Math.max(0, Math.log(rpm / lo) / Math.log(hi / lo)));
      group.forEach((l, k) => {
        const share = k === i ? Math.cos((t * Math.PI) / 2) : k === i + 1 ? Math.sin((t * Math.PI) / 2) : 0;
        l.gain.gain.setTargetAtTime(l.level * share * (on ? onShare : offShare) * loudness, now, SMOOTH);
        l.source.playbackRate.setTargetAtTime(rpm / l.rpm, now, SMOOTH);
      });
    }
  }

  /** The engine only (the menus keep the music). */
  setMuted(muted: boolean): void {
    if (muted === this.#muted) return;
    this.#muted = muted;
    this.#engine.gain.setTargetAtTime(muted ? 0 : 1, this.context.currentTime, 0.05);
  }

  /** Volume setting, 0..1. */
  setVolume(volume: number): void {
    this.#volume = volume;
    this.#applyLevel();
  }

  #applyLevel(): void {
    this.master.gain.setTargetAtTime(VOLUME * this.#volume, this.context.currentTime, 0.05);
  }
}

/** Cross-fades the end of a loop into its start, so the jump back is inaudible. */
export function makeSeamless(ctx: BaseAudioContext, buffer: AudioBuffer, fadeSeconds: number): AudioBuffer {
  const fade = Math.round(fadeSeconds * buffer.sampleRate);
  const length = buffer.length - fade;
  const out = ctx.createBuffer(1, length, buffer.sampleRate);
  const x = buffer.getChannelData(0);
  const y = out.getChannelData(0);
  y.set(x.subarray(0, length));
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    y[i] = x[i] * Math.sin((t * Math.PI) / 2) + x[length + i] * Math.cos((t * Math.PI) / 2);
  }
  return out;
}

export function rms(buffer: AudioBuffer): number {
  const x = buffer.getChannelData(0);
  let sum = 0;
  for (const v of x) sum += v * v;
  return Math.sqrt(sum / x.length) || 1;
}

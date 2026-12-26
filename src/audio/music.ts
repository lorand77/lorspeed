/**
 * The music: five metal songs in turn, picked by the user (design.md §1). musicLevel.ts says how
 * loud; this plays them.
 *
 * Streamed: an <audio> element plays a song while it downloads. Unpacked like the other sounds, a
 * song would take about 60 MB, which the Xbox's Edge doesn't have. One element for all of them:
 * Safari lets a page play an element after a tap on the page, and remembers it per element.
 */
import bossBattle from '../../assets/music/boss-battle-9.mp3?url';
import fightThem from '../../assets/music/fight-them-until-we-cant.mp3?url';
import riffs from '../../assets/music/3hr-mt3.mp3?url';
import reconMission from '../../assets/music/the-recon-mission.mp3?url';
import theWreck from '../../assets/music/the-wreck.mp3?url';

/** All levelled to the same loudness (−16 LUFS). */
const SONGS = [reconMission, bossBattle, theWreck, riffs, fightThem];
/**
 * The swell's gain at 100 % music volume, before the master volume. At the default 70 % the swell
 * is about as loud as the engine on full throttle (−12 LUFS), and the road's music 10 dB under it.
 */
const LEVEL = 2;
/** How quickly it gets louder and quieter (time constants, s): a quick swell, a slow fade. */
const RISE = 0.35;
const FALL = 1.6;
/** Changing songs: the old one fades out first, ms. */
const CHANGE_MS = 250;

export class Music {
  readonly #context: AudioContext;
  readonly #element = new Audio();
  readonly #gain: GainNode;
  /** A different first song each visit. */
  #song = Math.floor(Math.random() * SONGS.length);
  /** The music volume setting, 0..1; 0 = off (nothing is downloaded either). */
  #volume = 0;
  #target = 0;
  /** The game wants music now; false until the browser plays sound at all. */
  #wanted = false;
  #starting = false;
  /** The browser refused to start it: wait for the next click or key press. */
  #refused = false;
  #changing = 0;
  /** Songs in a row that couldn't be loaded. */
  #failed = 0;

  constructor(context: AudioContext, output: AudioNode) {
    this.#context = context;
    this.#gain = context.createGain();
    this.#gain.gain.value = 0;
    this.#element.preload = 'none';
    this.#load(this.#song);
    context.createMediaElementSource(this.#element).connect(this.#gain).connect(output);
    this.#element.addEventListener('playing', () => (this.#failed = 0));
    this.#element.addEventListener('ended', () => this.#load(this.#song + 1));
    this.#element.addEventListener('error', () => {
      if (++this.#failed < SONGS.length) this.#load(this.#song + 1);
    });
    const pressed = () => {
      this.#refused = false;
      if (this.#wanted) this.#play();
    };
    window.addEventListener('pointerdown', pressed);
    window.addEventListener('pointerup', pressed); // on a touch screen only lifting the finger counts
    window.addEventListener('keydown', pressed);
    // Another tab, or the phone locked: the frame loop stops, so the music must stop here.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.#element.pause();
    });
  }

  /** The music volume setting, 0..1. */
  setVolume(volume: number): void {
    this.#volume = volume;
  }

  /** Every frame while the browser plays sound. `level`: musicLevel.ts. */
  update(level: number): void {
    this.#wanted = this.#volume > 0;
    if (!this.#wanted) {
      if (!this.#element.paused) this.#element.pause();
      this.#setGain(0);
      return;
    }
    if (this.#changing) return;
    this.#play();
    this.#setGain(LEVEL * this.#volume * level);
  }

  /** The next song from its beginning (a new drive); the one playing fades out. */
  next(): void {
    if (this.#changing) return;
    if (this.#element.paused) return this.#load(this.#song + 1);
    this.#setGain(0, CHANGE_MS / 4000);
    this.#changing = window.setTimeout(() => {
      this.#changing = 0;
      this.#load(this.#song + 1);
    }, CHANGE_MS);
  }

  /** Takes a song; the next update starts it (which is also when it's downloaded: preload none). */
  #load(song: number): void {
    this.#song = song % SONGS.length;
    this.#element.src = SONGS[this.#song];
  }

  #play(): void {
    if (this.#starting || this.#refused || !this.#element.paused || document.hidden || this.#failed >= SONGS.length) return;
    this.#starting = true;
    this.#element
      .play()
      .catch((e: unknown) => {
        // Other errors: a song changed while starting, or a file that won't load (the error event).
        if (e instanceof DOMException && e.name === 'NotAllowedError') this.#refused = true;
      })
      .finally(() => (this.#starting = false));
  }

  /** Only on a change: every call waits in the audio's queue (see game.ts). */
  #setGain(gain: number, time?: number): void {
    if (Math.abs(gain - this.#target) < 0.005 && (gain !== 0 || this.#target === 0)) return;
    const slow = gain < this.#target;
    this.#target = gain;
    this.#gain.gain.setTargetAtTime(gain, this.#context.currentTime, time ?? (slow ? FALL : RISE));
  }
}

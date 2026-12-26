import { touchFirst } from '../phone.ts';
import { shapeSteering, tiltAngle, tiltSteer } from './touchSteering.ts';

export type TouchSteering = 'tilt' | 'slider';

/** Buttons on the screen while driving. */
const PEDALS = ['gas', 'brake', 'handbrake'] as const;
type Pedal = (typeof PEDALS)[number];
type TouchAction = 'pause' | 'reset';

/** A finger this close to a pedal still presses it, px: thumbs drift while driving. */
const REACH = 22;
/**
 * No tilt reading in this many frames of driving (over a second, before the start): this browser
 * has none, so the slider steers. Frames, not time: while a stage loads, readings wait too.
 */
const TILT_WAIT = 75;

/** Asking for tilt on an iPhone or iPad: the browser then asks the player. */
type AsksPermission = { requestPermission?: () => Promise<'granted' | 'denied' | 'prompt'> };

const ICON = (path: string, size: number) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;

/**
 * Driving on a phone or tablet: tilt or a slider to steer, pedals on the screen (design.md §3).
 * The buttons are drawn over the game while a touch device drives; game.ts shows and hides them.
 */
export class Touch {
  readonly element: HTMLElement;
  /** Settings (game.ts keeps them up to date). */
  steering: TouchSteering = 'tilt';
  autoGas = false;
  sensitivity = 5;
  /** performance.now() of the last touch anywhere (for "last used device"). */
  lastUsed = -Infinity;
  /** Tilt was chosen but doesn't work here; called when the driving starts. */
  onNoTilt: (() => void) | null = null;

  /** off: not asked for yet; waiting: no reading yet; none: not allowed, or no readings. */
  #tilt: 'off' | 'waiting' | 'working' | 'none' = 'off';
  #degrees = 0;
  #waited = 0;
  #refused = false;
  /** There is no tilt, and the player hasn't been told. */
  #untold = false;
  /** Fingers on the pedals: which pedal each is on now. */
  readonly #fingers = new Map<number, Pedal | null>();
  /** The finger on the slider, and where it has it: −1 left … 1 right. */
  #sliderFinger: number | null = null;
  #slider = 0;
  readonly #actions = new Set<TouchAction>();
  readonly #pedals: Record<Pedal, HTMLElement>;
  readonly #sliderBox: HTMLElement;
  readonly #knob: HTMLElement;

  constructor(container: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'touch';
    this.element.hidden = true;
    this.element.innerHTML = `
      <div class="touch-slider" data-slider><i></i><u></u></div>
      <div class="touch-btn touch-brake" data-pedal="brake">Brake</div>
      <div class="touch-btn touch-handbrake" data-pedal="handbrake">Hand<br>brake</div>
      <div class="touch-btn touch-gas" data-pedal="gas">Gas</div>
      <div class="touch-btn touch-icon touch-reset" data-press="reset" role="button" aria-label="Back to the road, +5 s">${ICON('<path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4h4"/>', 20)}</div>
      <div class="touch-btn touch-icon touch-pause" data-press="pause" role="button" aria-label="Pause">${ICON('<path d="M9 6v12M15 6v12"/>', 20)}</div>
      <div class="touch-hint"><svg width="64" height="38" viewBox="0 0 64 38" fill="none" stroke-width="2.5" stroke-linecap="round"><g transform="rotate(-14 32 19)"><rect x="12" y="8" width="40" height="22" rx="4" stroke="currentColor"/></g><path d="M5 24a28 28 0 0 1 2-12M59 14a28 28 0 0 1-2 12" stroke="#ffb020"/></svg>tilt to steer</div>`;
    container.append(this.element);
    const pedal = (name: Pedal) => this.element.querySelector<HTMLElement>(`[data-pedal="${name}"]`)!;
    this.#pedals = { gas: pedal('gas'), brake: pedal('brake'), handbrake: pedal('handbrake') };
    this.#sliderBox = this.element.querySelector('[data-slider]')!;
    this.#knob = this.#sliderBox.querySelector('u')!;

    // A phone starts with its own controls; a controller or keyboard takes over when it is used.
    if (touchFirst()) this.lastUsed = 0;
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.lastUsed = performance.now();
    });
    // Our own touches: no scrolling, zooming, text selection or long-press menu.
    this.element.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    this.element.addEventListener('contextmenu', (e) => e.preventDefault());
    this.element.addEventListener('pointerdown', (e) => this.#press(e));
    // On the window: a finger that slides off a button is still followed.
    window.addEventListener('pointermove', (e) => this.#move(e));
    for (const end of ['pointerup', 'pointercancel'] as const) window.addEventListener(end, (e) => this.#lift(e.pointerId));
    window.addEventListener('blur', () => this.release());
  }

  /** This device can be driven by touch (decides which settings are shown). */
  get available(): boolean {
    return touchFirst() || this.lastUsed > 0;
  }

  /** What steers now: the slider also when tilt was chosen but doesn't work. */
  get device(): 'tilt' | 'touch' {
    return this.steering === 'tilt' && (this.#tilt === 'waiting' || this.#tilt === 'working') ? 'tilt' : 'touch';
  }

  /** Tilt was tried and doesn't work here (Settings then says how to allow it). */
  get tiltBlocked(): boolean {
    return this.#tilt === 'none';
  }

  /**
   * Starts listening to the phone's tilt, if it's wanted and not running yet. Call it straight
   * from a tap: an iPhone then asks the player for permission (elsewhere nothing is asked, or only by newer browsers).
   * Settles when the player has answered.
   */
  async startTilt(): Promise<void> {
    if (this.steering !== 'tilt' || (this.#tilt !== 'off' && !this.#refused) || !this.available) return;
    const Orientation = globalThis.DeviceOrientationEvent as (typeof DeviceOrientationEvent & AsksPermission) | undefined;
    if (!Orientation) return this.#noTilt();
    if (Orientation.requestPermission) {
      const answer = await Orientation.requestPermission().catch(() => 'not after a tap' as const);
      if (this.#tilt !== 'off' && !this.#refused) return;
      // Asked again at the next Drive: the player may have allowed it meanwhile.
      this.#refused = answer !== 'granted';
      if (this.#refused) return this.#noTilt();
    }
    this.#tilt = 'waiting';
    this.#waited = 0;
    window.addEventListener('deviceorientation', (e) => {
      if (e.beta === null || e.gamma === null) return;
      this.#tilt = 'working';
      // window.orientation is old, but every phone has it and agrees on what 90 means.
      const turned = (window as { orientation?: number }).orientation ?? screen.orientation?.angle ?? 0;
      this.#degrees = tiltAngle(e.beta, e.gamma, turned);
    });
  }

  #noTilt(): void {
    this.#tilt = 'none';
    this.#untold = true;
  }

  /** The steering and pedals now. */
  input(): { steer: number; throttle: number; brake: number; handbrake: boolean } {
    const down = new Set(this.#fingers.values());
    const brake = down.has('brake');
    return {
      steer: this.device === 'tilt' ? tiltSteer(this.#degrees, this.sensitivity) : shapeSteering(this.#slider, this.sensitivity),
      throttle: this.autoGas ? (brake ? 0 : 1) : down.has('gas') ? 1 : 0,
      brake: brake ? 1 : 0,
      handbrake: down.has('handbrake'),
    };
  }

  /** Pause or reset tapped since the last frame. */
  wasPressed(action: TouchAction): boolean {
    return this.#actions.has(action);
  }

  endFrame(): void {
    this.#actions.clear();
  }

  /** Every frame: whether the buttons show, and the tilt hint (before the start). */
  show(shown: boolean, hint: boolean): void {
    if (this.element.hidden === shown) {
      this.element.hidden = !shown;
      if (!shown) this.release();
    }
    if (!shown) return;
    if (this.#tilt === 'waiting' && ++this.#waited > TILT_WAIT) this.#noTilt();
    // Told now, not when it was found out: a message would be gone before the stage has loaded.
    if (this.#untold && this.steering === 'tilt') {
      this.onNoTilt?.();
      this.#untold = false;
    }
    const c = this.element.classList;
    c.toggle('tilting', this.device === 'tilt');
    c.toggle('auto-gas', this.autoGas);
    c.toggle('with-hint', hint && this.device === 'tilt');
  }

  /** Lets go of everything (paused, finished, the page hidden). */
  release(): void {
    for (const id of [...this.#fingers.keys()]) this.#lift(id);
    if (this.#sliderFinger !== null) this.#lift(this.#sliderFinger);
  }

  #press(e: PointerEvent): void {
    const target = e.target as HTMLElement;
    const action = target.closest<HTMLElement>('[data-press]')?.dataset.press as TouchAction | undefined;
    if (action) {
      this.#actions.add(action);
      return;
    }
    if (this.device === 'touch' && this.#sliderFinger === null && this.#onSlider(e)) {
      this.#sliderFinger = e.pointerId;
      this.#slide(e.clientX);
      return;
    }
    this.#fingers.set(e.pointerId, this.#pedalAt(e.clientX, e.clientY));
    this.#showPedals();
  }

  #move(e: PointerEvent): void {
    if (e.pointerId === this.#sliderFinger) this.#slide(e.clientX);
    else if (this.#fingers.has(e.pointerId)) {
      // A thumb slides from gas to brake without lifting.
      this.#fingers.set(e.pointerId, this.#pedalAt(e.clientX, e.clientY));
      this.#showPedals();
    }
  }

  #lift(pointerId: number): void {
    if (pointerId === this.#sliderFinger) {
      this.#sliderFinger = null;
      this.#slider = 0;
      this.#knob.style.transform = '';
    } else if (this.#fingers.delete(pointerId)) this.#showPedals();
  }

  /** On the slider or just around it (the bottom left is the thumb's). */
  #onSlider(e: PointerEvent): boolean {
    const r = this.#sliderBox.getBoundingClientRect();
    return e.clientX < r.right + REACH && e.clientY > r.top - 2 * REACH;
  }

  #slide(x: number): void {
    const r = this.#sliderBox.getBoundingClientRect();
    const travel = (r.width - this.#knob.offsetWidth) / 2 - 6;
    this.#slider = Math.max(-1, Math.min(1, (x - (r.left + r.width / 2)) / travel));
    this.#knob.style.transform = `translateX(${(this.#slider * travel).toFixed(1)}px)`;
  }

  /** The nearest pedal within reach. */
  #pedalAt(x: number, y: number): Pedal | null {
    let nearest: Pedal | null = null;
    let least = REACH;
    for (const name of PEDALS) {
      const r = this.#pedals[name].getBoundingClientRect();
      if (r.width === 0) continue; // not shown (automatic gas)
      const away = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (away < least) {
        least = away;
        nearest = name;
      }
    }
    return nearest;
  }

  #showPedals(): void {
    const down = new Set(this.#fingers.values());
    for (const name of PEDALS) this.#pedals[name].classList.toggle('down', down.has(name));
  }
}

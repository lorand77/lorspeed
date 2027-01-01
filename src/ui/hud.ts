import { ACHIEVEMENT, describe, type Earned, TIER_NAMES } from '../achievements.ts';
import type { Device } from '../input/controls.ts';
import type { BoardRow } from '../net/account.ts';
import { OFF } from '../render/switches.ts';
import { esc, nearTable } from './board.ts';
import { Minimap } from './minimap.ts';
import { prompt } from './prompts.ts';

/** 1:24.37 */
export function formatTime(seconds: number): string {
  const hundredths = Math.floor(seconds * 100 + 1e-6);
  const m = Math.floor(hundredths / 6000);
  const s = Math.floor((hundredths % 6000) / 100);
  const c = hundredths % 100;
  return `${m}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

/** −0.84 (faster) or +1.20 (slower), with a real minus sign. */
export function formatGap(seconds: number): string {
  const text = Math.abs(seconds).toFixed(2);
  return seconds < 0 ? `−${text}` : `+${text}`;
}

const SPLIT_SHOW_MS = 3000;

export type FinishButton = 'retry' | 'next' | 'board' | 'menu' | 'signup' | 'login';

export type FinishInfo = {
  stageLabel: string;
  time: number;
  previousBest: number | null;
  resets: number;
  device: Device;
  /**
   * player: logged in, the time is being posted (finishPlace fills in the place); guest: the
   * free run, "That would be #N" and sign up; offline: no server, as before accounts.
   */
  who: 'player' | 'guest' | 'offline';
};

/** The leaderboard part of the finish screen, once the server answered. */
export type FinishPlace =
  | { kind: 'posted'; rank: number; total: number; previousRank: number | null; near: BoardRow[]; earned: Earned[] }
  | { kind: 'would'; rank: number; total: number; today: boolean }
  | { kind: 'error'; text: string };

/** The driving HUD (look.md layout C2) and the finish screen: plain HTML over the canvas. */
export class Hud {
  readonly #root: HTMLElement;
  readonly #time: HTMLElement;
  readonly #speed: HTMLElement;
  readonly #gear: HTMLElement;
  readonly #revs: HTMLElement;
  readonly #revsFill: HTMLElement;
  readonly #steer: HTMLElement;
  readonly #steerDot: HTMLElement;
  readonly #steerHolds: HTMLElement;
  readonly #split: HTMLElement;
  readonly #countdown: HTMLElement;
  readonly #penalty: HTMLElement;
  readonly #finish: HTMLElement;
  /** Shown and drawn by the game while a stage is driven. */
  readonly map = new Minimap();
  #shownTime = '';
  #shownSpeed = '';
  #shownGear = '';
  #splitTimer = 0;
  #penaltyTimer = 0;

  constructor(container: HTMLElement) {
    this.#root = el('div', 'hud');
    this.#root.innerHTML = `
      <div class="panel hud-time"><div class="lbl">Stage time</div><div class="num value">0:00.00</div><div class="hud-penalty num" hidden></div></div>
      <div class="panel hud-speed"><span class="hud-gear num" hidden></span><span class="num value">0</span><span class="unit">km/h</span><div class="hud-revs" hidden><div></div></div></div>
      <div class="panel hud-steer" hidden><div class="track"><div class="holds"></div><div class="dot"></div></div></div>
      <div class="panel hud-split" hidden></div>
      <div class="hud-countdown num" hidden></div>
      <div class="finish" hidden></div>`;
    this.#root.prepend(this.map.element);
    container.append(this.#root);
    this.#time = this.#root.querySelector('.hud-time .value')!;
    this.#speed = this.#root.querySelector('.hud-speed .value')!;
    this.#gear = this.#root.querySelector('.hud-gear')!;
    this.#revs = this.#root.querySelector('.hud-revs')!;
    this.#revsFill = this.#revs.querySelector('div')!;
    this.#steer = this.#root.querySelector('.hud-steer')!;
    this.#steerDot = this.#steer.querySelector('.dot')!;
    this.#steerHolds = this.#steer.querySelector('.holds')!;
    this.#split = this.#root.querySelector('.hud-split')!;
    this.#countdown = this.#root.querySelector('.hud-countdown')!;
    this.#penalty = this.#root.querySelector('.hud-penalty')!;
    this.#finish = this.#root.querySelector('.finish')!;
    this.#finish.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (button) this.onFinishButton?.(button.dataset.action as FinishButton);
    });
  }

  /** A finish screen button was clicked (the controller and keys are read by the game). */
  onFinishButton: ((button: FinishButton) => void) | null = null;

  /** Every frame. */
  update(time: number, speedKmh: number): void {
    const t = formatTime(time);
    if (t !== this.#shownTime) this.#time.textContent = this.#shownTime = t;
    const s = String(Math.round(Math.abs(speedKmh)));
    if (s !== this.#shownSpeed) this.#speed.textContent = this.#shownSpeed = s;
  }

  /**
   * Every frame. The gear (−1 = reverse) beside the speed and the rev bar under them (revs: 0 = idle,
   * 1 = the limiter), both orange when it's time to shift up (hint 1), blue when shifting down would
   * pull harder (−1); null = automatic: neither.
   */
  gear(gear: number | null, revs: number, hint: -1 | 0 | 1): void {
    const g = gear === null ? '' : gear < 0 ? 'R' : String(gear);
    if (g !== this.#shownGear) {
      this.#gear.textContent = this.#shownGear = g;
      this.#gear.hidden = this.#revs.hidden = g === '';
    }
    if (gear === null) return;
    for (const e of [this.#gear, this.#revs]) {
      e.classList.toggle('shift-up', hint > 0);
      e.classList.toggle('shift-down', hint < 0);
    }
    this.#revsFill.style.transform = `scaleX(${Math.min(1, Math.max(0, revs)).toFixed(3)})`;
  }

  /**
   * Every frame. The steering dot: `steer` (−1..1, + = right) from one end of the bar to the other.
   * `limit` (0..1) is the most the tyres can use now (gripLimit.ts): the green reaches that far out, so
   * it shrinks with speed. Beyond it more steering turns the car no tighter: harmless on the gas (grey),
   * but while `braking` it takes grip from the brakes (red). null hides it.
   */
  steering(steer: number | null, limit: number, braking: boolean): void {
    this.#steer.hidden = steer === null;
    if (steer === null) return;
    this.#steerDot.style.left = `${(50 + 50 * steer).toFixed(1)}%`;
    this.#steerHolds.style.width = `${(100 * limit).toFixed(1)}%`;
    this.#steer.classList.toggle('over', braking && Math.abs(steer) > limit * 1.02);
  }

  /** 3, 2, 1 (seconds left, rounded up), then GO for a moment; null hides it. */
  countdown(text: string | null): void {
    this.#countdown.hidden = text === null;
    if (text !== null && this.#countdown.textContent !== text) {
      this.#countdown.textContent = text;
      // Restart the pop animation for each new number.
      this.#countdown.classList.remove('pop');
      void this.#countdown.offsetWidth;
      this.#countdown.classList.add('pop');
    }
  }

  /** The checkpoint panel, top centre, for 3 seconds. */
  checkpoint(index: number, count: number, time: number, best: number | null): void {
    if (OFF.has('split')) return;
    const gap = best === null ? '' : `<div class="num gap ${time - best < 0 ? 'good' : 'bad'}">${formatGap(time - best)}</div><div class="note">vs your best</div>`;
    const plain = best === null ? `<div class="num gap">${formatTime(time)}</div><div class="note">first run: no best yet</div>` : '';
    this.#split.innerHTML = `<div class="lbl">Checkpoint ${index + 1} of ${count}</div>${gap}${plain}`;
    this.#split.hidden = false;
    clearTimeout(this.#splitTimer);
    this.#splitTimer = window.setTimeout(() => (this.#split.hidden = true), SPLIT_SHOW_MS);
  }

  /** "+5 s" under the stage time. */
  penalty(seconds: number): void {
    this.#penalty.textContent = `+${seconds} s`;
    this.#penalty.hidden = false;
    clearTimeout(this.#penaltyTimer);
    this.#penaltyTimer = window.setTimeout(() => (this.#penalty.hidden = true), 2000);
  }

  showFinish(info: FinishInfo): void {
    if (info.who === 'guest') return this.#showGuestFinish(info);
    const { time, previousBest } = info;
    let headline: string;
    if (previousBest === null) headline = '<div class="note">first finish: your personal best</div>';
    else if (time < previousBest) headline = `<div class="num gap good">${formatGap(time - previousBest)}</div><div class="note">new personal best</div>`;
    else headline = `<div class="num gap bad">${formatGap(time - previousBest)}</div><div class="note">vs your best</div>`;
    const rows = [
      previousBest !== null ? `<div class="row"><span>Your previous best</span><span class="num">${formatTime(previousBest)}</span></div>` : '',
      `<div class="row"><span>Resets</span><span>${info.resets === 0 ? 'none' : `${info.resets} <span class="dim">· +${info.resets * 5} s</span>`}</span></div>`,
    ].join('');
    const player = info.who === 'player';
    this.#finish.innerHTML = `
      <div class="card panel">
        <div class="lbl">${info.stageLabel}</div>
        <div class="title">Stage complete</div>
        <div class="result"><div class="num big">${formatTime(time)}</div>${headline}</div>
        <div class="rows">${rows}</div>
        ${player ? '<div class="place"><div class="row"><span>Your place</span><span class="dim">posting your time…</span></div></div>' : ''}
        <div class="buttons">
          <span class="btn primary" data-action="retry">${prompt('confirm', info.device)}Retry</span>
          <span class="btn" data-action="next">${prompt('next', info.device)}Next stage</span>
          ${player ? `<span class="btn" data-action="board">${prompt('board', info.device)}Leaderboard</span>` : ''}
          <span class="btn" data-action="menu">${prompt('back', info.device)}Menu</span>
        </div>
      </div>`;
    this.#finish.hidden = false;
    this.#split.hidden = true;
  }

  /** The guest's free run (look.md, finish screen for guests): where it would rank, and sign up. */
  #showGuestFinish(info: FinishInfo): void {
    this.#finish.innerHTML = `
      <div class="card panel guest">
        <div class="lbl">${info.stageLabel} · free run</div>
        <div class="title">Nice drive!</div>
        <div class="num big">${formatTime(info.time)}</div>
        <div class="place"><div class="would dim">Checking the leaderboard…</div></div>
        <p class="pitch">Create a free account to post this time, keep racing and unlock every stage.</p>
        <div class="buttons">
          <span class="btn primary" data-action="signup">${prompt('confirm', info.device)}Sign up &amp; post my time</span>
          <span class="btn" data-action="login">${prompt('login', info.device)}Log in</span>
          <span class="btn" data-action="menu">${prompt('back', info.device)}Menu</span>
        </div>
      </div>`;
    this.#finish.hidden = false;
    this.#split.hidden = true;
  }

  /** Fills in the finish screen's place once the server answered. */
  finishPlace(place: FinishPlace): void {
    const box = this.#finish.querySelector<HTMLElement>('.place');
    if (!box) return;
    if (place.kind === 'error') box.innerHTML = `<div class="row"><span>Your place</span><span class="bad-text">${esc(place.text)}</span></div>`;
    else if (place.kind === 'would') box.innerHTML = `<div class="would">That would be <b>#${place.rank} of ${place.total}</b>${place.today ? ' today' : ''}</div>`;
    else {
      const moved = place.previousRank !== null && place.previousRank > place.rank ? ` · up from #${place.previousRank}` : '';
      box.innerHTML = `<div class="row"><span>Your place</span><span><b>#${place.rank}</b> <span class="dim">of ${place.total}${moved}</span></span></div>${nearTable(place.near)}`;
      if (place.earned.length) this.#showEarned(box, place.earned);
    }
  }

  /** New achievements: cards beside the result; where there is no room for them (style.css), small ones in it. */
  #showEarned(box: HTMLElement, earned: Earned[]): void {
    const label = `<div class="lbl">${earned.length > 1 ? `${earned.length} achievements` : 'Achievement'}</div>`;
    const cards = earned.map(({ key, tier }) => {
      const a = ACHIEVEMENT[key];
      const step = a.tiers ? ` <i class="${TIER_NAMES[tier - 1].toLowerCase()}">${TIER_NAMES[tier - 1]}</i>` : '';
      return `<div class="one"><span class="icon">${a.icon}</span><div><b>${a.name}</b>${step}<div class="note">${describe(a, tier)}</div></div></div>`;
    });
    const html = label + cards.join('');
    box.insertAdjacentHTML('beforeend', `<div class="earned inside">${html}</div>`);
    // Many at once (a first drive): without what each took, so they all fit.
    this.#finish.insertAdjacentHTML('beforeend', `<div class="earned beside${earned.length > 5 ? ' many' : ''}">${html}</div>`);
  }

  /** The benchmark's results (?bench=1) in the finish screen's card, with its buttons. */
  showBenchmark(stageLabel: string, lines: string[], device: Device): void {
    this.#finish.innerHTML = `
      <div class="card panel">
        <div class="lbl"></div>
        <div class="title">Benchmark</div>
        <div class="bench"></div>
        <div class="buttons">
          <span class="btn primary" data-action="retry">${prompt('confirm', device)}Run again</span>
          <span class="btn" data-action="next">${prompt('next', device)}Next stage</span>
          <span class="btn" data-action="menu">${prompt('back', device)}Menu</span>
        </div>
      </div>`;
    // As text, not HTML: the lines include the browser's and graphics card's names.
    this.#finish.querySelector('.lbl')!.textContent = stageLabel;
    const list = this.#finish.querySelector('.bench')!;
    for (const line of lines) list.appendChild(el('div', 'row')).textContent = line;
    this.#finish.hidden = false;
    this.#split.hidden = true;
  }

  hideFinish(): void {
    this.#finish.hidden = true;
  }

  /** A new run: clear everything left over. */
  reset(): void {
    this.hideFinish();
    this.#split.hidden = true;
    this.#penalty.hidden = true;
    this.map.reset();
    this.update(0, 0);
  }
}

function el(tag: string, className: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  return e;
}

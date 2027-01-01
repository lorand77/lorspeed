import type { Device } from '../input/controls.ts';
import { prompt } from './prompts.ts';

/** Presses this soon after it opens don't count: they were meant for the screen before, ms. */
const PRESSES_AFTER = 700;

/**
 * "The game has been updated", over the whole screen in huge letters, so nobody misses that this
 * page is an old one (src/sim/handling.ts). After a run that couldn't be posted it asks: reload now,
 * or close; before a run it only says so, and the game reloads by itself (src/game.ts).
 */
export class UpdatePopup {
  readonly #root = document.createElement('div');
  #openedAt = 0;
  #reload: (() => void) | null = null;

  constructor(container: HTMLElement) {
    this.#root.className = 'update-popup';
    this.#root.hidden = true;
    this.#root.setAttribute('role', 'alertdialog');
    this.#root.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (button) this.press(button.dataset.action === 'reload');
    });
    container.append(this.#root);
  }

  /** It waits for an answer. */
  get asking(): boolean {
    return this.#reload !== null;
  }

  /** After a run that wasn't posted. */
  ask(device: Device, reload: () => void): void {
    this.#show('Reload the page to post times. This one was driven with the old version, so it doesn’t count.', `
      <div class="buttons">
        <span class="btn primary" data-action="reload">${prompt('confirm', device)}Reload now</span>
        <span class="btn" data-action="close">${prompt('back', device)}Close</span>
      </div>`);
    this.#reload = reload;
  }

  /** Before a run: no question, the page is about to reload. */
  announce(): void {
    this.#reload = null;
    this.#show('Loading the new version…', '');
  }

  /** The player's answer: reload (true) or close. */
  press(reload: boolean): void {
    if (!this.#reload || performance.now() < this.#openedAt + PRESSES_AFTER) return;
    const act = this.#reload;
    this.#reload = null;
    if (reload) act();
    else this.#root.hidden = true;
  }

  #show(text: string, buttons: string): void {
    this.#root.innerHTML = `<div class="box"><div class="title">The game has been updated</div><p>${text}</p>${buttons}</div>`;
    this.#root.hidden = false;
    this.#openedAt = performance.now();
  }
}

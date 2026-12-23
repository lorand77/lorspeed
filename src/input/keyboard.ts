/**
 * The keyboard, read by physical key position (`KeyboardEvent.code`), so WASD is the same four
 * keys on QWERTY, QWERTZ and AZERTY.
 */
export class Keyboard {
  readonly #down = new Set<string>();
  readonly #pressed = new Set<string>();
  /** performance.now() of the last key press (for "last used device"). */
  lastUsed = -Infinity;

  constructor(target: Window) {
    target.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      // Typing into a text field (log-in, sign-up): only the keys that leave or submit it count;
      // the others (W, S, Backspace, Space…) are the field's.
      const field = e.target instanceof HTMLInputElement;
      if (field && !FIELD_KEYS.has(e.code)) return;
      this.#down.add(e.code);
      this.#pressed.add(e.code);
      this.lastUsed = performance.now();
      // Keep the browser from scrolling or going back on game keys.
      if (GAME_KEYS.has(e.code) && !field) e.preventDefault();
    });
    target.addEventListener('keyup', (e) => {
      this.#down.delete(e.code);
    });
    // Releasing keys while the window is in the background would otherwise leave them stuck.
    target.addEventListener('blur', () => this.#down.clear());
  }

  isDown(...codes: string[]): boolean {
    return codes.some((c) => this.#down.has(c));
  }

  /** Pressed since the last `endFrame()`. */
  wasPressed(...codes: string[]): boolean {
    return codes.some((c) => this.#pressed.has(c));
  }

  endFrame(): void {
    this.#pressed.clear();
  }
}

/** Keys the game still reads while a text field has focus: move between fields, submit, leave. */
const FIELD_KEYS = new Set(['Enter', 'NumpadEnter', 'Escape', 'ArrowUp', 'ArrowDown', 'Tab']);

const GAME_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Backspace',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
]);

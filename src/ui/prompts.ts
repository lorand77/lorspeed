import { byTouch, type Device } from '../input/controls.ts';

/** Screen buttons and what they are on each device. */
const PROMPTS = {
  confirm: { pad: 'A', key: 'Enter' },
  next: { pad: 'X', key: 'N' },
  board: { pad: 'Y', key: 'L' },
  login: { pad: 'X', key: 'L' },
  back: { pad: 'B', key: 'Esc' },
} as const;

export type PromptName = keyof typeof PROMPTS;

/**
 * A button prompt in the style of the HUD mockups: a coloured round button after controller use
 * (A green, B red, X blue, Y yellow), a key cap after keyboard use, nothing on a touch screen.
 * (Kenney's Input Prompts icons may replace these with the menus.)
 */
export function prompt(name: PromptName, device: Device): string {
  if (byTouch(device)) return '';
  const p = PROMPTS[name];
  return device === 'gamepad' ? `<span class="pad pad-${p.pad.toLowerCase()}">${p.pad}</span>` : `<span class="key">${p.key}</span>`;
}

/**
 * The Controls screen's content (menus.ts shows it): for each device what every button does, and a
 * drawing of the controller, the keyboard or the phone with the chosen action's buttons lit.
 * The buttons themselves are read in src/input/; a change there is a change here.
 */
import { RESET_PENALTY_SECONDS } from '../sim/run.ts';
import type { TouchSteering } from '../input/touch.ts';

export type HelpDevice = 'gamepad' | 'keyboard' | 'touch';
export const HELP_NAMES: Record<HelpDevice, string> = { gamepad: 'Controller', keyboard: 'Keyboard', touch: 'Touch' };

/** One action: its buttons (as the drawing calls them; `or` other keys for the same), and what it does. */
export type HelpRow = { id: string; label: string; parts: string[]; or?: string[]; note: string };

/** How the phone is set up (settings): decides which buttons are on its screen. */
export type PhoneSetup = { steering: TouchSteering; autoGas: boolean };

const RESET_NOTE = `Puts the car back in the middle of the road, where it last was on it. Costs ${RESET_PENALTY_SECONDS} seconds.`;
const REVERSE_NOTE = 'Hold it at a standstill to reverse.';
const HANDBRAKE_NOTE = 'Makes the back of the car slide, to turn it round tight bends.';
const RESTART_NOTE = 'Back to the start line, with a new countdown. The clock starts again.';
const CAMERA_NOTE = 'Behind the car, or on the bonnet.';
const LOOK_NOTE = 'Shows what is behind the car, as long as you hold it.';
const SHIFT_NOTE = 'Only with the manual gearbox (Settings › Gearbox). Automatic changes gear for you.';
const PAUSE_NOTE = 'Stops the clock. From there: resume, restart, settings or quit.';

const GAMEPAD: HelpRow[] = [
  { id: 'steer', label: 'Steer', parts: ['LS'], note: 'The left stick. A small movement steers a little; Settings › Steering sensitivity changes how much.' },
  { id: 'gas', label: 'Gas', parts: ['RT'], note: 'The right trigger. The further you pull it, the more gas.' },
  { id: 'brake', label: 'Brake / reverse', parts: ['LT'], note: `The left trigger. The further you pull it, the harder it brakes. ${REVERSE_NOTE}` },
  { id: 'handbrake', label: 'Handbrake', parts: ['A'], note: HANDBRAKE_NOTE },
  { id: 'reset', label: 'Back to the road', parts: ['X'], note: RESET_NOTE },
  { id: 'restart', label: 'Restart', parts: ['View'], note: `The small button with two squares. ${RESTART_NOTE}` },
  { id: 'camera', label: 'Change camera', parts: ['Y'], note: CAMERA_NOTE },
  { id: 'look', label: 'Look back', parts: ['B'], note: LOOK_NOTE },
  { id: 'shift', label: 'Shift down / up', parts: ['LB', 'RB'], note: SHIFT_NOTE },
  { id: 'pause', label: 'Pause', parts: ['Menu'], note: `The small button with three lines. ${PAUSE_NOTE}` },
];

const KEYBOARD: HelpRow[] = [
  { id: 'steer', label: 'Steer', parts: ['A', 'D'], or: ['←', '→'], note: 'The longer you hold the key, the more it steers. Let go and the wheels straighten.' },
  { id: 'gas', label: 'Gas', parts: ['W'], or: ['↑'], note: 'All or nothing: let go before a bend.' },
  { id: 'brake', label: 'Brake / reverse', parts: ['S'], or: ['↓'], note: REVERSE_NOTE },
  { id: 'handbrake', label: 'Handbrake', parts: ['Space'], note: HANDBRAKE_NOTE },
  { id: 'reset', label: 'Back to the road', parts: ['Backspace'], note: RESET_NOTE },
  { id: 'restart', label: 'Restart', parts: ['R'], note: RESTART_NOTE },
  { id: 'camera', label: 'Change camera', parts: ['C'], note: CAMERA_NOTE },
  { id: 'look', label: 'Look back', parts: ['B'], note: LOOK_NOTE },
  { id: 'shift', label: 'Shift down / up', parts: ['Q', 'E'], note: SHIFT_NOTE },
  { id: 'pause', label: 'Pause', parts: ['Esc'], note: PAUSE_NOTE },
];

function touchRows({ steering, autoGas }: PhoneSetup): HelpRow[] {
  const steer = steering === 'tilt'
    ? { parts: ['Tilt'], note: 'Turn the phone like a steering wheel. Settings › Steer by has a slider instead.' }
    : { parts: ['Slider'], note: 'Slide your left thumb, a little or a lot. Settings › Steer by has tilting the phone instead.' };
  const gas = autoGas
    ? { parts: [], note: 'Automatic: the car drives by itself, except while you brake (Settings › Automatic gas).' }
    : { parts: ['Gas'], note: 'Hold it to drive. Settings › Automatic gas does it for you.' };
  return [
    { id: 'steer', label: 'Steer', ...steer },
    { id: 'gas', label: 'Gas', ...gas },
    { id: 'brake', label: 'Brake / reverse', parts: ['Brake'], note: REVERSE_NOTE },
    { id: 'handbrake', label: 'Handbrake', parts: ['Handbrake'], note: HANDBRAKE_NOTE },
    { id: 'reset', label: 'Back to the road', parts: ['Reset'], note: RESET_NOTE },
    { id: 'restart', label: 'Restart', parts: ['Pause'], note: `In the pause menu. ${RESTART_NOTE}` },
    { id: 'camera', label: 'Change camera', parts: ['Pause'], note: `In the pause menu. ${CAMERA_NOTE}` },
    { id: 'pause', label: 'Pause', parts: ['Pause'], note: 'Stops the clock. From there: resume, restart, camera, settings or quit.' },
  ];
}

export function helpRows(device: HelpDevice, phone: PhoneSetup): HelpRow[] {
  return device === 'gamepad' ? GAMEPAD : device === 'keyboard' ? KEYBOARD : touchRows(phone);
}

const RESET_ICON = 'M4 12a8 8 0 1 0 2.6-5.9M4 4v4h4';
const PAUSE_ICON = 'M9 6v12M15 6v12';
const icon = (path: string) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;

/** A row's buttons, as small prompts at its right-hand end. */
export function helpCaps(device: HelpDevice, row: HelpRow): string {
  const cap = (part: string) => {
    if (device === 'keyboard') return `<span class="key">${part}</span>`;
    if (device === 'touch') return `<span class="touch-cap">${part === 'Reset' ? icon(RESET_ICON) : part === 'Pause' ? icon(PAUSE_ICON) : part}</span>`;
    if (part === 'LS') return '<span class="pad pad-stick">L</span>';
    return `<span class="pad ${part.length === 1 ? `pad-${part.toLowerCase()}` : 'pad-wide'}">${part}</span>`;
  };
  const other = row.or ? `<span class="or">or</span>${row.or.map(cap).join('')}` : '';
  return `<span class="caps">${row.parts.map(cap).join('')}${other}</span>`;
}

/** The device with the row's buttons lit (in the accent colour, class "lit"). */
export function helpPicture(device: HelpDevice, row: HelpRow, phone: PhoneSetup): string {
  const lit = new Set([...row.parts, ...(row.or ?? [])]);
  if (device === 'gamepad') return gamepadPicture(lit);
  return device === 'keyboard' ? keyboardPicture(lit) : phonePicture(lit, phone);
}

const svg = (width: number, height: number, inside: string) => `<svg class="help-picture" viewBox="0 0 ${width} ${height}">${inside}</svg>`;
const part = (lit: boolean, inside: string) => `<g class="part${lit ? ' lit' : ''}">${inside}</g>`;

function gamepadPicture(lit: Set<string>): string {
  const box = (name: string, x: number, y: number, w: number, h: number, r: number) =>
    part(lit.has(name), `<rect class="cap" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/><text x="${x + w / 2}" y="${y + h / 2 + 4.5}" font-size="13">${name}</text>`);
  const face = (name: string, x: number, y: number) =>
    part(lit.has(name), `<circle class="face face-${name.toLowerCase()}" cx="${x}" cy="${y}" r="16"/><text class="face-${name.toLowerCase()}" x="${x}" y="${y + 5.5}" font-size="15">${name}</text>`);
  const small = (name: string, x: number, lines: string) => part(lit.has(name), `<circle cx="${x}" cy="151" r="11" class="cap"/><path class="sign" d="${lines}"/>`);
  return svg(560, 380, `<g transform="translate(-40 0)">
    ${box('LT', 165, 2, 62, 40, 12)}${box('RT', 413, 2, 62, 40, 12)}${box('LB', 150, 48, 100, 22, 9)}${box('RB', 390, 48, 100, 22, 9)}
    <path class="body" d="M190 76C140 76 110 106 95 156C75 226 50 306 62 346C72 378 110 378 135 346C160 314 180 286 215 282L425 282C460 286 480 314 505 346C530 378 568 378 578 346C590 306 565 226 545 156C530 106 500 76 450 76Z"/>
    ${part(lit.has('LS'), '<circle class="well" cx="195" cy="151" r="36"/><circle class="cap" cx="195" cy="151" r="22"/><path class="sign" d="M183 151h24M187 146l-5 5 5 5M203 146l5 5-5 5"/>')}
    <path class="unused" d="M245 198h20v18h18v20h-18v18h-20v-18h-18v-20h18z"/><circle class="unused" cx="375" cy="226" r="28"/>
    ${small('View', 298, 'M293 147h7v6h-7zM296 150h7v6h-7z')}${small('Menu', 342, 'M337 147h10M337 151h10M337 155h10')}
    ${face('Y', 445, 119)}${face('X', 413, 151)}${face('B', 477, 151)}${face('A', 445, 183)}</g>`);
}

/** The keyboard's rows, widths in keys. Only the game's keys carry a name. */
const KEY_ROWS: [name: string, width: number][][] = (() => {
  const plain = (n: number, width = 1) => Array.from({ length: n }, (): [string, number] => ['', width]);
  const named = (names: string) => [...names].map((k): [string, number] => [k === '.' ? '' : k, 1]);
  return [
    [['Esc', 1]],
    [...plain(13), ['Backspace', 2]],
    [['', 1.5], ...named('QWER........'), ['', 1.5]],
    [['', 1.75], ...named('ASD........'), ['', 2.25]],
    [['', 2.25], ...named('..C.B.....'), ['', 2.75]],
    [...plain(3, 1.25), ['Space', 6.25], ...plain(4, 1.25)],
  ];
})();

function keyboardPicture(lit: Set<string>): string {
  const U = 44;
  const key = (name: string, x: number, y: number, width: number) => {
    const rect = (cls: string) => `<rect class="${cls}" x="${x + 2}" y="${y + 2}" width="${width - 4}" height="${U - 4}" rx="6"/>`;
    if (!name) return rect('unused');
    return part(lit.has(name), `${rect('cap')}<text x="${x + width / 2}" y="${y + U / 2 + 5}" font-size="${name.length > 1 ? 13 : 17}">${name}</text>`);
  };
  let keys = '';
  KEY_ROWS.forEach((row, i) => {
    let x = 0;
    for (const [name, width] of row) {
      keys += key(name, x, i * U + (i ? 10 : 0), width * U);
      x += width * U;
    }
  });
  const left = 15.5 * U;
  const top = 4 * U + 10;
  keys += key('↑', left + U, top, U) + ['←', '↓', '→'].map((k, i) => key(k, left + i * U, top + U, U)).join('');
  return svg(814, 276, keys);
}

/** The phone held sideways, the buttons where they are while driving (style.css, .touch-…). */
function phonePicture(lit: Set<string>, { steering, autoGas }: PhoneSetup): string {
  const tilt = steering === 'tilt';
  const button = (name: string, x: number, y: number, w: number, h: number, inside: string) =>
    part(lit.has(name), `<rect class="cap" x="${x}" y="${y}" width="${w}" height="${h}" rx="15"/>${inside}`);
  const word = (name: string, x: number, y: number, w: number, h: number) => button(name, x, y, w, h, `<text x="${x + w / 2}" y="${y + h / 2 + 5}" font-size="14">${name}</text>`);
  const sign = (name: string, x: number, path: string) => button(name, x, 32, 46, 46, `<path class="sign" transform="translate(${x + 11} 43)" d="${path}"/>`);
  const right = 612; // the buttons' right-hand edge
  let buttons = sign('Reset', right - 162, RESET_ICON) + sign('Pause', right - 106, PAUSE_ICON);
  if (tilt && autoGas) buttons += word('Brake', 48, 184, 110, 92) + word('Handbrake', right - 110, 184, 110, 92);
  else if (tilt) buttons += word('Brake', 48, 192, 84, 84) + word('Handbrake', 142, 220, 92, 56);
  else {
    const edge = autoGas ? right : right - 94;
    buttons += word('Brake', edge - 92, 192, 92, 84) + word('Handbrake', edge - 92, 134, 92, 48);
    buttons += part(lit.has('Slider'), '<rect class="well" x="48" y="200" width="200" height="76" rx="38"/><path class="sign light" d="M76 238h144"/><circle class="cap" cx="148" cy="238" r="29"/>');
  }
  if (!autoGas) buttons += word('Gas', right - 84, 164, 84, 112);
  const body = '<rect class="body" x="20" y="10" width="620" height="290" rx="34"/>';
  const arrows = tilt ? part(lit.has('Tilt'), '<path class="turn" d="M258 172a72 72 0 0 1 144 0M246 158l12 15 14-13M388 160l14 13 12-15"/>') : '';
  return svg(660, 310, body + arrows + buttons);
}

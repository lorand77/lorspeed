/**
 * A leaderboard table as HTML (stage select, the Leaderboards screen, the finish screen; mockups
 * in prototype/accounts/): rank, player, the device and gearbox they drove with, time, gap to the first.
 */
import type { Board, BoardRow, UnfinishedRow } from '../net/account.ts';
import { formatTime } from './hud.ts';

/** Text for HTML: usernames are letters, digits and _, but nothing from the server goes in raw. */
export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const PAD_ICON = `<svg class="dev" viewBox="0 0 24 24" aria-label="controller"><path fill="currentColor" d="M7 7h10a5 5 0 0 1 4.8 6.4l-1.2 4.2a2.4 2.4 0 0 1-4 1l-2.2-2.1h-4.8l-2.2 2.1a2.4 2.4 0 0 1-4-1l-1.2-4.2A5 5 0 0 1 7 7zm0 3v1.5H5.5v1.5H7v1.5h1.5V13H10v-1.5H8.5V10zm9.5.2a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm2 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/></svg>`;
const KEYS_ICON = `<svg class="dev" viewBox="0 0 24 24" aria-label="keyboard" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h1M9.5 10h1M13 10h1M16.5 10h1M6 13.5h1M17 13.5h1M9 14h6" stroke-linecap="round"/></svg>`;
/** A phone turned like a wheel; a finger on the screen. */
const TILT_ICON = `<svg class="dev" viewBox="0 0 24 24" aria-label="phone, tilt" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4.5" y="7.5" width="15" height="9" rx="2" transform="rotate(-20 12 12)"/><path d="M3.5 7.5A10 10 0 0 1 7 3.6M20.5 16.5a10 10 0 0 1-3.5 3.9"/></svg>`;
const TOUCH_ICON = `<svg class="dev" viewBox="0 0 24 24" aria-label="phone, touch" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 13V6.5a1.7 1.7 0 0 1 3.4 0V11l4.3.9a2 2 0 0 1 1.6 2.2l-.6 4a3 3 0 0 1-3 2.6h-2.6a3.5 3.5 0 0 1-2.9-1.5L6.3 14.7a1.5 1.5 0 0 1 2.3-1.9z"/><path d="M6.8 8.5a4.7 4.7 0 1 1 8.8 0"/></svg>`;
export const DEVICE_ICONS: Record<string, string> = { gamepad: PAD_ICON, keyboard: KEYS_ICON, tilt: TILT_ICON, touch: TOUCH_ICON };

/**
 * One row; `gap` is shown in the last column (to the first place, or to the player). `chosen`: the
 * player whose row is highlighted, where the names open profiles (undefined: they don't here).
 */
function row(r: BoardRow, gap: string, chosen?: string | null): string {
  const opens = chosen === undefined ? '' : ` data-player="${esc(r.username)}"`;
  return `<div class="brow${r.me ? ' me' : ''}${r.username === chosen ? ' focus' : ''}"${opens}><span class="r">${r.rank}</span><span class="who">${esc(r.username)}</span>${DEVICE_ICONS[r.device] ?? '<span></span>'}<span class="box">${r.gearbox === 'manual' ? 'Manual' : 'Automatic'}</span><span class="tm num">${formatTime(r.time)}</span><span class="gap">${gap}</span></div>`;
}

/** Somebody who never finished the stage: how far they got instead of a time. */
function unfinishedRow(r: UnfinishedRow, chosen?: string | null): string {
  const opens = chosen === undefined ? '' : ` data-player="${esc(r.username)}"`;
  return `<div class="brow dnf${r.me ? ' me' : ''}${r.username === chosen ? ' focus' : ''}"${opens}><span class="r">–</span><span class="who">${esc(r.username)}</span>${DEVICE_ICONS[r.device] ?? '<span></span>'}<span class="box">${r.gearbox === 'manual' ? 'Manual' : 'Automatic'}</span><span class="far">${r.percent ? `${r.percent} % of the stage` : 'started'}</span></div>`;
}

const behind = (r: BoardRow, first: number | null) => (first === null || r.rank === 1 ? '' : `+${(r.time - first).toFixed(2)}`);

const HEAD = `<div class="brow head"><span>#</span><span>Player</span><span></span><span class="box">Gears</span><span class="tm">Time</span><span class="gap">Gap</span></div>`;

/**
 * The top `top` rows, then a gap and the player's own rows if they're further down, then who never finished. `tail` (HTML)
 * replaces the player's rows when they have none (a guest: "Sign up to post your times"). `chosen`: see row().
 */
export function boardTable(board: Board, top: number, { head = true, tail = '', chosen }: { head?: boolean; tail?: string; chosen?: string | null } = {}): string {
  const first = board.top[0]?.time ?? null;
  const shown = board.top.slice(0, top);
  const meShown = shown.some((r) => r.me);
  const mine = !meShown && board.me ? `<div class="bgap">· · ·</div>${row(board.me, behind(board.me, first), chosen)}` : '';
  const unfinished = board.unfinished.length ? `<div class="bsub">Did not finish</div>${board.unfinished.map((r) => unfinishedRow(r, chosen)).join('')}` : '';
  const empty = shown.length === 0 ? '<div class="bnote">No times yet: be the first.</div>' : '';
  return `<div class="board">${head ? HEAD : ''}${shown.map((r) => row(r, behind(r, first), chosen)).join('')}${empty}${mine || tail}${unfinished}</div>`;
}

/** Only the rows around the player (finish screen): the gaps are to the player's own time. */
export function nearTable(near: BoardRow[]): string {
  const mine = near.find((r) => r.me)?.time ?? null;
  const gap = (r: BoardRow) => {
    if (mine === null || r.me) return '';
    const d = r.time - mine;
    return d < 0 ? `−${(-d).toFixed(2)}` : `+${d.toFixed(2)}`;
  };
  return `<div class="board">${near.map((r) => row(r, gap(r))).join('')}</div>`;
}

/**
 * What the browser reports about every controller, wheel or pedal set, in plain numbers, for the
 * information line (?debug=1). A device in no known layout is only a list of axes and buttons: the
 * history keeps what moved and in which order, so one photo tells which pedal is which.
 */

/** The parts of the browser's Gamepad this needs. */
export type PadState = {
  readonly index: number;
  readonly id: string;
  readonly mapping: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
};

type Move = { axis: number; from: number; to: number };
type Press = { button: number };
type Seen = { id: string; axes: number[]; down: boolean[]; history: (Move | Press)[] };

/** An axis has to move this far to be noted (−1..1): a stick or pedal at rest trembles a little. */
const MOVED = 0.3;
/** The newest ones kept, and how many go on a line. */
const HISTORY = 32;
const PER_LINE = 6;

export class PadReport {
  readonly #seen = new Map<number, Seen>();

  /** Once per frame, with navigator.getGamepads(): short presses count too. */
  read(pads: Iterable<PadState | null>): void {
    for (const pad of pads) {
      if (!pad) continue;
      let seen = this.#seen.get(pad.index);
      if (!seen || seen.id !== pad.id) {
        seen = { id: pad.id, axes: [...pad.axes], down: [], history: [] };
        this.#seen.set(pad.index, seen);
      }
      for (const [i, v] of pad.axes.entries()) this.#move(seen, i, v);
      for (const [i, b] of pad.buttons.entries()) {
        if (b.pressed && !seen.down[i]) seen.history.push({ button: i });
        seen.down[i] = b.pressed;
      }
      if (seen.history.length > HISTORY) seen.history.splice(0, seen.history.length - HISTORY);
    }
  }

  #move(seen: Seen, axis: number, v: number): void {
    const noted = seen.axes[axis] ?? 0;
    const last = seen.history.at(-1);
    // Still going the same way: one movement, not many.
    if (last && 'axis' in last && last.axis === axis && (last.to > last.from ? v > last.to : v < last.to)) last.to = v;
    else if (Math.abs(v - noted) >= MOVED) seen.history.push({ axis, from: noted, to: v });
    else return;
    seen.axes[axis] = v;
  }

  /** The lines to show for the devices connected now; none: ''. */
  text(pads: Iterable<PadState | null>): string {
    const lines: string[] = [];
    for (const pad of pads) {
      if (!pad) continue;
      const held = pad.buttons.flatMap((b, i) => (b.pressed ? [i] : []));
      const history = (this.#seen.get(pad.index)?.history ?? []).map((h) =>
        'axis' in h ? `axis ${h.axis}: ${h.from.toFixed(1)} → ${h.to.toFixed(1)}` : `button ${h.button}`,
      );
      lines.push(
        `device ${pad.index}: ${pad.id.slice(0, 90)}`,
        `  layout: ${pad.mapping || 'unknown'} · ${pad.axes.length} axes · ${pad.buttons.length} buttons`,
        ...rows(pad.axes.map((v, i) => `axis ${i}: ${v.toFixed(2)}`)),
        `  buttons held: ${held.join(', ') || 'none'}`,
        `  what happened, in order: ${history.length ? '' : 'nothing yet'}`.trimEnd(),
        ...rows(history),
      );
    }
    return lines.join('\n');
  }
}

function rows(parts: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < parts.length; i += PER_LINE) out.push(`    ${parts.slice(i, i + PER_LINE).join(' · ')}`);
  return out;
}

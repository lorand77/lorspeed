/**
 * The overall leaderboard as HTML (Leaderboards › Overall, mockup C): the points each player got on
 * each stage, and every player who has none yet under them.
 */
import { pointsFor } from '../championship.ts';
import type { Overall, OverallRow } from '../net/account.ts';
import { esc } from './board.ts';
import { distance, monthName } from './profile.ts';

/** `chosen`: the player whose row is highlighted. */
export function overallTable({ rows }: Overall, stages: { id: string; label: string }[], chosen: string | null): string {
  const open = (r: OverallRow, cls: string) => `class="brow ${cls}${r.me ? ' me' : ''}${r.username === chosen ? ' focus' : ''}" data-player="${esc(r.username)}"`;
  const scored = rows.filter((r) => r.rank !== null).map((r) => {
    const places = stages.map(({ id }) => r.places[id]);
    const cells = places.map((rank) => (rank ? `<span class="pts num p${rank}">${pointsFor(rank)}</span>` : '<span class="pts none">–</span>'));
    return `<div ${open(r, 'sum')}><span class="r">${r.rank}</span><span class="who">${esc(r.username)}</span>${cells.join('')}<span class="done">${places.filter(Boolean).length} of ${stages.length}</span><span class="tm num">${r.points}</span></div>`;
  });
  const others = rows.filter((r) => r.rank === null).map((r) =>
    `<div ${open(r, 'pointless')}><span class="r">–</span><span class="who">${esc(r.username)}</span><span class="extra joined">joined ${monthName(r.joined)}</span><span class="extra">${r.metres ? distance(r.metres) : 'not driven'}</span></div>`);
  const head = `<div class="brow sum head"><span>#</span><span>Player</span>${stages.map((s) => `<span class="of">${s.label}</span>`).join('')}<span class="done">Stages</span><span class="tm">Points</span></div>`;
  return `<div class="board overall" style="--stages:${stages.length}">${head}${scored.join('') || '<div class="bnote">No points yet: finish a stage to get the first.</div>'}
    ${others.length ? `<div class="bsub">No points yet</div>${others.join('')}` : ''}</div>`;
}

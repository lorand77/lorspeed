/**
 * A player's profile as HTML (the rally licence, mockup C): the licence card with the totals and the
 * latest achievements as stamps, and beside it the best times, against the viewer's own.
 */
import { ACHIEVEMENT, ACHIEVEMENTS, TIER_NAMES } from '../achievements.ts';
import type { Profile, Result, ServerBest } from '../net/account.ts';
import { DEVICE_ICONS, esc } from './board.ts';
import { formatTime } from './hud.ts';

/** What can be chosen: all achievements (the stamps), signing up (a guest's own), a stage by its id. */
export type ProfileRow = 'achievements' | 'signup' | { stage: string };

export type ProfileView = {
  name: string;
  /** Undefined while it's on its way. */
  profile: Result<Profile> | undefined;
  /** It is the viewer's own. */
  own: boolean;
  guest: boolean;
  /** The viewer's best times. */
  bests: Record<string, ServerBest>;
  /** The stages to list, as the menus call them; `fixed`: how many of them there always are. */
  stages: { id: string; label: string }[];
  fixed: number;
  rows: ProfileRow[];
  focus: number;
};

/** Stamps on the licence, and how each is turned, degrees. */
const TURNED = [-8, 5, -3, 7, -6, 4];

/** How many achievements a player has, whatever their step, with the secret ones only counted. */
export const earnedCount = (p: { earned: readonly { key: string }[]; secrets?: number }) => new Set(p.earned.map((e) => e.key)).size + (p.secrets ?? 0);

/** "6 h 42 min". */
function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** "612 km", "4.3 km". */
export const distance = (metres: number) => `${(metres / 1000).toLocaleString('en', { maximumFractionDigits: metres < 10_000 ? 1 : 0 })} km`;

/** "December 2026" for "2026-12". */
export const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

const fact = (k: string, value: string) => `<div><div class="k">${k}</div><div class="v num">${value}</div></div>`;

const TOP = '<div class="top"><b>LOR<i>SPEED</i></b><span>Rally licence</span></div>';

/** The latest achievements, newest first, each at its highest step. */
function stamps(p: Pick<Profile, 'earned'>): string {
  const latest = new Map<string, string>();
  for (const { key, tier } of [...p.earned].reverse()) {
    if (latest.has(key) || latest.size === TURNED.length) continue;
    const a = ACHIEVEMENT[key];
    const step = a.tiers ? TIER_NAMES[tier - 1] : '';
    latest.set(key, `<span${step ? ` class="${step.toLowerCase()}"` : ''} title="${a.name}${step ? ` (${step})` : ''}">${a.icon}</span>`);
  }
  return TURNED.map((_, i) => [...latest.values()][i] ?? '<span class="empty"></span>').join('');
}

/** Nobody is logged in: a blank licence, and beside it `benefits` (HTML) and the way to sign up, or why there is none (offline). */
export function blankProfileHtml({ rows, focus, benefits }: { rows: ProfileRow[]; focus: number; benefits: string }): string {
  const pick = (cls: string, row: ProfileRow) => `class="${cls}${rows[focus] === row ? ' focus' : ''}" data-i="${rows.indexOf(row)}"`;
  const facts = ['Time driven', 'Distance', 'Runs finished', 'Stages driven', 'Daily Stages', '1st · top 3'].map((k) => fact(k, '–')).join('');
  const side = rows.includes('signup')
    ? `<div class="lbl">With an account</div>${benefits}<div ${pick('btn primary', 'signup')}>Sign up</div>`
    : '<div class="lbl">Offline</div><p>Profiles need the game’s server. Your best times stay on this device.</p>';
  return `<div class="profile scrolls"><div class="licence blank">${TOP}
    <div class="who"><div class="plate">?</div><div><div class="k">Driver</div><div class="name long">Your name here</div></div></div>
      <div class="facts-grid">${facts}</div>
      <div ${pick('stamps', 'achievements')}>${stamps({ earned: [] })}<div class="more"><b class="num">${ACHIEVEMENTS.length}</b>to earn ›</div></div></div>
    <div class="panel times">${side}</div></div>`;
}

export function profileHtml(v: ProfileView): string {
  const p = v.profile?.ok ? v.profile.value : null;
  const at = (row: ProfileRow) => v.rows.findIndex((r) => r === row || (typeof r === 'object' && typeof row === 'object' && r.stage === row.stage));
  /** The attributes of something that can be chosen. */
  const pick = (cls: string, row: ProfileRow) => `class="${cls}${at(row) === v.focus ? ' focus' : ''}" data-i="${at(row)}"`;

  const name = p?.username ?? v.name;
  const size = name.length > 12 ? ' longest' : name.length > 8 ? ' long' : '';
  const driven = p ? v.stages.slice(-v.fixed).filter((s) => p.bests[s.id]).length : 0;
  const body = p
    ? `<div class="facts-grid">${fact('Time driven', duration(p.totals.seconds))}${fact('Distance', distance(p.totals.metres))}${fact('Runs finished', p.totals.runs.toLocaleString('en'))}
        ${fact('Stages driven', `${driven} of ${v.fixed}`)}${fact('Daily Stages', String(p.totals.days))}${fact('1st · top 3', `${p.totals.firsts} · ${p.totals.podiums}`)}</div>
      <div ${pick('stamps', 'achievements')}>${stamps(p)}<div class="more"><b class="num">${earnedCount(p)} of ${ACHIEVEMENTS.length}</b>achievements ›</div></div>`
    : `<div class="wait">${v.profile && !v.profile.ok ? esc(v.profile.error) : 'Loading…'}</div>`;
  const licence = `<div class="licence">${TOP}
    <div class="who"><div class="plate">${esc(name[0].toUpperCase())}</div><div><div class="k">Driver</div><div class="name${size}">${esc(name)}</div>
      ${p ? `<div class="k">Since</div><div class="v">${monthName(p.joined)}</div>` : ''}</div></div>${body}</div>`;
  if (!p) return `<div class="profile scrolls">${licence}</div>`;

  // Against the viewer, if there is one to compare with.
  const against = !v.own && !v.guest;
  const both = v.stages.filter((s) => p.bests[s.id] && v.bests[s.id]);
  const faster = both.filter((s) => v.bests[s.id].time < p.bests[s.id].time).length;
  let side = '';
  if (v.guest) side = '<span class="dim">Sign up to compare your times</span>';
  else if (against && both.length) side = `<span>You are faster on <b class="good num">${faster}</b> of ${both.length}</span>`;

  const none = '<span class="dim">–</span>';
  const rows = v.stages.map((s) => {
    const b = p.bests[s.id];
    const mine = v.bests[s.id];
    const place = b ? `<i class="medal m${b.rank}">${b.rank}</i> <small>of ${b.total}</small>` : none;
    const got = p.tried[s.id];
    const time = b ? formatTime(b.time) : `<span class="dim">${got === undefined ? 'not driven' : got ? `${got} % driven` : 'started'}</span>`;
    let rest = `<span class="dev-cell">${b ? (DEVICE_ICONS[b.device] ?? '') : ''}</span><span class="box">${b ? (b.gearbox === 'manual' ? 'Manual' : 'Automatic') : ''}</span><span class="t num">${time}</span>`;
    if (against) {
      const gap = b && mine ? Math.round((mine.time - b.time) * 100) / 100 : null;
      const gapText = gap === null ? none : gap < 0 ? `<span class="good">−${(-gap).toFixed(2)}</span>` : gap > 0 ? `<span class="bad">+${gap.toFixed(2)}</span>` : '0.00';
      rest = `<span class="t num">${time}</span><span class="t num you">${mine ? formatTime(mine.time) : '<span class="dim">not driven</span>'}</span><span class="t num">${gapText}</span>`;
    }
    return `<div ${pick('tr', { stage: s.id })}><span class="stage">${s.label}</span><span>${place}</span>${rest}</div>`;
  });
  const head = against ? `<span class="t">${esc(name)}</span><span class="t">You</span><span class="t">You are</span>` : '<span></span><span class="box">Gears</span><span class="t">Time</span>';
  return `<div class="profile scrolls">${licence}<div class="panel times${against ? ' against' : ''}"><div class="times-head"><span class="lbl">Best times</span>${side}</div>
    <div class="tr head"><span>Stage</span><span>Place</span>${head}</div>${rows.join('')}</div></div>`;
}

/**
 * The achievements: what exists, what each is called and what it takes (design.md §3). The server
 * decides who earned what (server/achievements.ts, against the numbers here); the game shows them.
 */

/** Steps of an achievement that has them. */
export const TIER_NAMES = ['Bronze', 'Silver', 'Gold'] as const;

export const ACHIEVEMENT_GROUPS = {
  daily: 'Daily Stage',
  clean: 'Clean driving',
  milestones: 'Milestones',
  places: 'Places',
  boards: 'Leaderboards',
  style: 'Style',
  secret: 'Secret',
} as const;

export type Achievement = {
  key: string;
  name: string;
  icon: string;
  group: keyof typeof ACHIEVEMENT_GROUPS;
  /** What it takes; {n} is the number needed (a tier's, or `n`). */
  desc: string;
  n?: number;
  tiers?: readonly [number, number, number];
  /** Shown as "???" until earned. */
  secret?: true;
};

const list = [
  { key: 'early_bird', name: 'Early Bird', icon: '🐦', group: 'daily', desc: 'Finish a Daily Stage.' },
  { key: 'regular', name: 'Regular', icon: '📅', group: 'daily', desc: 'Finish the Daily Stage {n} days in a row.', tiers: [3, 7, 30] },

  { key: 'spotless', name: 'Spotless', icon: '✨', group: 'clean', desc: 'Finish a stage without a reset.' },
  { key: 'steady_hands', name: 'Steady Hands', icon: '🙌', group: 'clean', desc: 'Finish {n} runs in a row without a reset.', n: 10 },
  { key: 'glued', name: 'Glued to the Road', icon: '🧲', group: 'clean', desc: 'Finish a stage with all four wheels on the asphalt the whole way.' },

  { key: 'rally_driver', name: 'Rally Driver', icon: '🏁', group: 'milestones', desc: 'Finish {n} runs.', tiers: [10, 100, 500] },
  { key: 'long_way', name: 'Long Way Round', icon: '🛣️', group: 'milestones', desc: 'Drive {n} km in finished runs.', tiers: [50, 250, 1000] },
  { key: 'never_satisfied', name: 'Never Satisfied', icon: '📈', group: 'milestones', desc: 'Beat your own best time {n} times.', tiers: [10, 50, 200] },

  { key: 'tuscan_sun', name: 'Under the Tuscan Sun', icon: '🌻', group: 'places', desc: 'Finish every Tuscany stage.' },
  { key: 'wild_west', name: 'Wild West', icon: '🌵', group: 'places', desc: 'Finish every Utah stage.' },
  { key: 'globetrotter', name: 'Globetrotter', icon: '🌍', group: 'places', desc: 'Finish every stage without a reset.' },

  { key: 'top_ten', name: 'Top Ten', icon: '🔟', group: 'boards', desc: 'Be in the top 10 of a stage.' },
  { key: 'podium', name: 'Podium', icon: '🥉', group: 'boards', desc: 'Be in the top 3 of a stage.' },
  { key: 'king', name: 'King of the Hill', icon: '👑', group: 'boards', desc: 'Be first on a stage.' },
  { key: 'giant_slayer', name: 'Giant Slayer', icon: '⚔️', group: 'boards', desc: 'Take first place from somebody else.' },

  { key: 'sideways', name: 'Sideways', icon: '💨', group: 'style', desc: 'Hold a slide of 30° or more for {n} seconds.', n: 1.5 },
  { key: 'flat_out', name: 'Flat Out', icon: '🚀', group: 'style', desc: 'Reach {n} km/h.', n: 200 },
  { key: 'photo_finish', name: 'Photo Finish', icon: '📸', group: 'style', desc: 'Beat your own best by less than {n} s.', n: 0.05 },
  { key: 'man_machine', name: 'Man Over Machine', icon: '🕹️', group: 'style', desc: 'With the manual gearbox, beat your own best with the automatic on the same stage.' },

  { key: 'wrong_way', name: 'Wrong Way Round', icon: '🙃', group: 'secret', desc: 'Cross the finish line backwards.', secret: true },
  { key: 'sunday_driver', name: 'Sunday Driver', icon: '🧺', group: 'secret', desc: 'Take more than {n} minutes for a stage.', n: 10, secret: true },
  { key: 'ten_tenths', name: 'Ten Tenths', icon: '🔧', group: 'secret', desc: 'Finish a run with {n} resets or more.', n: 10, secret: true },
] as const satisfies readonly Achievement[];

export type AchievementKey = (typeof list)[number]['key'];
export const ACHIEVEMENTS: readonly (Achievement & { key: AchievementKey })[] = list;
export const ACHIEVEMENT = Object.fromEntries(list.map((a) => [a.key, a])) as unknown as Record<AchievementKey, Achievement>;

/** An achievement a player has: `tier` 1 to 3 (1 for one without steps), and when, as an ISO time. */
export type Earned = { key: AchievementKey; tier: number; at: string };

/** " New achievements: Early Bird, Regular (Silver)." for the end of a notice; nothing for none. */
export const earnedText = (earned: readonly Earned[]): string =>
  earned.length ? ` New achievement${earned.length > 1 ? 's' : ''}: ${earned.map(({ key, tier }) => ACHIEVEMENT[key].name + (ACHIEVEMENT[key].tiers ? ` (${TIER_NAMES[tier - 1]})` : '')).join(', ')}.` : '';

/** The highest step a number reaches, 0 for none. */
export const tierOf = (a: Achievement, value: number): number => (a.tiers ?? [a.n ?? 1]).filter((n) => value >= n).length;

/** What a step takes, in words. */
export const describe = (a: Achievement, tier = 1): string => a.desc.replace('{n}', (a.tiers ? a.tiers[tier - 1] : (a.n ?? 1)).toLocaleString('en'));

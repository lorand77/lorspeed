/**
 * Who earned which achievements (src/achievements.ts says what each takes). Everything is worked out
 * from the runs the server keeps, never from what a page claims; the style ones from the recorded drive.
 *
 *   GET /api/achievements   -> { earned: [{ key, tier, at }], progress: { [key]: number } }   (logged in)
 *
 * After each posted run (runs.ts) the player's runs are gone through again, oldest first: a Career
 * counts. Distance counts in runs that weren't finished too (tries.ts). At the first start after the
 * list gained something (AWARDS_VERSION) all players' runs are gone through, so runs from before count too, with the date of the run that did it.
 * Nothing earned is ever taken away.
 */
import express from 'express';
import type { Request, Response, Router } from 'express';
import { ACHIEVEMENT, type AchievementKey, type Earned, tierOf } from '../src/achievements.ts';
import { DAY_MS, dayOf, dayOfDaily } from '../src/sim/daily.ts';
import { type DriveFeats, driveFeats } from '../src/sim/driveFeats.ts';
import { decodeGhost } from '../src/sim/ghost.ts';
import { requireAuth, userOf } from './auth/session.ts';
import type { Db, RunRow } from './db.ts';
import type { Logger } from './log.ts';
import type { StageFacts, StageLookup } from './runs.ts';

/** Raise it when the list gains something that runs already driven could have earned. Kept in the database file (user_version). */
const AWARDS_VERSION = 1;
/** Runs from before lengths were kept, on a Daily Stage that is gone: about what each is long, m. */
const DAILY_METRES = 3200;

/** How a run changed its stage's leaderboard. */
export type Standing = {
  /** The player's rank after it. */
  rank: number;
  /** Who was first before it. */
  leader: { user_id: number; time_ms: number } | null;
};

/** One player's runs so far, counted run by run. */
export class Career {
  readonly #stages: readonly string[];
  readonly #have = new Map<AchievementKey, number>();
  /** Numbers that lead to an achievement. */
  readonly progress: Partial<Record<AchievementKey, number>> = {};
  readonly #finished = new Set<string>();
  readonly #spotless = new Set<string>();
  readonly #bests = new Map<string, number>();
  readonly #automatic = new Map<string, number>();
  readonly #days = new Set<string>();
  #runs = 0;
  #metres = 0;
  #improved = 0;
  #clean = 0;
  #longestDays = 0;

  /** `stages`: the ids of the fixed stages. */
  constructor(stages: readonly string[]) {
    this.#stages = stages;
  }

  /** After all the runs: the distance of the unfinished ones; returns the steps it earned. */
  addUnfinished(metres: number): { key: AchievementKey; tier: number }[] {
    const km = Math.floor((this.#metres + metres) / 1000);
    const have = tierOf(ACHIEVEMENT.long_way, Math.floor(this.#metres / 1000));
    if (km > 0) this.progress.long_way = km;
    return Array.from({ length: tierOf(ACHIEVEMENT.long_way, km) - have }, (_, i) => ({ key: 'long_way', tier: have + i + 1 }));
  }

  /** Counts the next run; returns what it earned. */
  add(run: RunRow, standing: Standing | null, feats: DriveFeats | null): { key: AchievementKey; tier: number }[] {
    const earned: { key: AchievementKey; tier: number }[] = [];
    const reach = (key: AchievementKey, value: number | boolean) => {
      const number = Number(value);
      const a = ACHIEVEMENT[key];
      // Progress only towards a number, and never for a secret one.
      if ((a.tiers || (a.n ?? 0) > 1) && a.group !== 'style' && !a.secret) this.progress[key] = Math.max(this.progress[key] ?? 0, number);
      const tier = typeof value === 'boolean' ? number : tierOf(a, number);
      for (let t = (this.#have.get(key) ?? 0) + 1; t <= tier; t++) {
        this.#have.set(key, t);
        earned.push({ key, tier: t });
      }
    };

    const day = dayOfDaily(run.stage);
    if (day) {
      this.#days.add(day);
      let length = 1;
      for (const step of [-1, 1]) for (let ms = Date.parse(day) + step * DAY_MS; this.#days.has(dayOf(ms)); ms += step * DAY_MS) length++;
      this.#longestDays = Math.max(this.#longestDays, length);
    }
    reach('early_bird', day !== null);
    reach('regular', this.#longestDays);

    const clean = run.resets === 0;
    this.#clean = clean ? this.#clean + 1 : 0;
    reach('spotless', clean);
    reach('steady_hands', this.#clean);

    reach('rally_driver', ++this.#runs);
    this.#metres += run.metres;
    reach('long_way', Math.floor(this.#metres / 1000));

    const best = this.#bests.get(run.stage);
    if (best !== undefined && run.time_ms < best) {
      reach('never_satisfied', ++this.#improved);
      reach('photo_finish', best - run.time_ms < ACHIEVEMENT.photo_finish.n! * 1000);
    }
    const automatic = this.#automatic.get(run.stage);
    if (run.gearbox === 'manual') reach('man_machine', automatic !== undefined && run.time_ms < automatic);
    else this.#automatic.set(run.stage, Math.min(automatic ?? Infinity, run.time_ms));
    this.#bests.set(run.stage, Math.min(best ?? Infinity, run.time_ms));

    this.#finished.add(run.stage);
    if (clean) this.#spotless.add(run.stage);
    const all = (driven: Set<string>, place: string) => {
      const ids = this.#stages.filter((id) => id.startsWith(place));
      return ids.length > 0 && ids.every((id) => driven.has(id));
    };
    reach('tuscan_sun', all(this.#finished, 'tuscany-'));
    reach('wild_west', all(this.#finished, 'utah-'));
    reach('globetrotter', all(this.#spotless, ''));

    if (standing) {
      const { rank, leader } = standing;
      reach('top_ten', rank <= 10);
      reach('podium', rank <= 3);
      reach('king', rank === 1);
      reach('giant_slayer', leader !== null && leader.user_id !== run.user_id && run.time_ms < leader.time_ms);
    }
    if (feats) {
      reach('sideways', feats.longestSlide + 0.001); // (a sum of tenths)
      reach('flat_out', feats.topSpeedKmh);
      reach('glued', clean && feats.onAsphalt);
      reach('wrong_way', feats.backwards);
    }
    reach('sunday_driver', run.time_ms > ACHIEVEMENT.sunday_driver.n! * 60_000);
    reach('ten_tenths', run.resets);
    return earned;
  }
}

export function createAchievements({ db, stages, lookup, log }: { db: Db; stages: Map<string, StageFacts>; lookup: StageLookup; log: Logger }) {
  const fixed = [...stages.keys()];

  const featsOf = (stage: string, timeMs: number, ghost: Uint8Array | null): DriveFeats | null => {
    const road = lookup.get(stage)?.road;
    const drive = road && ghost ? decodeGhost(Buffer.from(ghost).toString('base64')) : null;
    return road && drive ? driveFeats(drive, timeMs / 1000, road) : null;
  };

  /** Every player's runs, oldest first, as if each had just been posted. Styles only from the bests: other drives aren't kept. */
  const catchUp = (): void => {
    if (db.version() >= AWARDS_VERSION) return;
    try {
      goThroughAll();
    } catch (err) {
      // The game matters more: it starts without them, and the next start tries again.
      log.error('achievements.failed', { err });
    }
  };
  const goThroughAll = (): void => {
    const started = performance.now();
    let given = 0;
    db.tx(() => {
      for (const { stage } of db.stagesWithoutMetres()) {
        const facts = lookup.get(stage);
        db.setMetres(stage, facts ? metresOf(facts) : DAILY_METRES);
      }
      const careers = new Map<number, Career>();
      const boards = new Map<string, Map<number, number>>();
      for (const run of db.allRuns()) {
        const career = careers.get(run.user_id) ?? new Career(fixed);
        careers.set(run.user_id, career);
        const board = boards.get(run.stage) ?? new Map<number, number>();
        boards.set(run.stage, board);
        let leader: Standing['leader'] = null;
        for (const [user_id, time_ms] of board) if (!leader || time_ms < leader.time_ms) leader = { user_id, time_ms };
        const best = Math.min(board.get(run.user_id) ?? Infinity, run.time_ms);
        board.set(run.user_id, best);
        const rank = 1 + [...board.values()].filter((t) => t < best).length;
        for (const { key, tier } of career.add(run, { rank, leader }, featsOf(run.stage, run.time_ms, run.ghost))) {
          if (db.addAchievement(run.user_id, key, tier, isoOf(run.created_at))) given++;
        }
      }
      db.setVersion(AWARDS_VERSION);
    });
    log.info('achievements.caughtUp', { given, ms: Math.round(performance.now() - started) });
  };

  const careerOf = (userId: number, last?: { standing: Standing; ghost: Uint8Array | null }) => {
    const runs = db.runsOf(userId);
    const career = new Career(fixed);
    const earned = runs.flatMap((run, i) => {
      const now = last && i === runs.length - 1;
      return career.add(run, now ? last.standing : null, now ? featsOf(run.stage, run.time_ms, last.ghost) : null).map((e) => ({ ...e, at: isoOf(run.created_at) }));
    });
    const at = new Date().toISOString();
    earned.push(...career.addUnfinished(db.unfinishedTotals(userId).metres).map((e) => ({ ...e, at })));
    return { career, earned };
  };
  const keep = (userId: number, earned: Earned[]) => earned.filter(({ key, tier, at }) => db.addAchievement(userId, key, tier, at));

  /** What a player has, oldest first, and how far they are with the rest. */
  const of = (userId: number) => ({
    earned: db.achievementsOf(userId).filter((e): e is Earned => e.key in ACHIEVEMENT),
    progress: careerOf(userId).career.progress,
  });

  return {
    catchUp,
    of,
    /** After a player's run was stored, in the same transaction: what is new. */
    award(userId: number, standing: Standing, ghost: Uint8Array | null): Earned[] {
      return keep(userId, careerOf(userId, { standing, ghost }).earned);
    },
    /** After a try got further, in the same transaction: what its distance earned. */
    awardDistance: (userId: number): Earned[] => keep(userId, careerOf(userId).earned.filter((e) => e.key === 'long_way')),
    routes(): Router {
      const router = express.Router();
      router.get('/achievements', requireAuth, (_req: Request, res: Response) => {
        res.json(of(userOf(res)!.id));
      });
      return router;
    },
  };
}

export type Achievements = ReturnType<typeof createAchievements>;

/** From the start line to the finish, m. */
export const metresOf = (s: StageFacts): number => Math.round(s.checkpoints[s.checkpoints.length - 1] - s.start);

/** SQLite's "2027-01-01 18:30:04" (UTC) as an ISO time. */
const isoOf = (at: string): string => `${at.replace(' ', 'T')}Z`;

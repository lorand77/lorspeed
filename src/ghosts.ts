/**
 * Which ghost to race (Settings › Ghost): the player's best on the stage, or the fastest on its
 * leaderboard. The best comes from the account, or without one from this browser (records.ts).
 */
import type { Account, ServerGhost } from './net/account.ts';
import { loadBest } from './records.ts';
import type { GhostChoice } from './settings.ts';
import { decodeGhost, type Ghost } from './sim/ghost.ts';

export type Rival = { ghost: Ghost; time: number; name: string };

/** The #1 may be beaten by someone else: asked for again after this long, ms. */
const TOP_FRESH_MS = 60_000;

export class Ghosts {
  readonly #account: Account;
  /** Asked for already, by player and stage. */
  readonly #mine = new Map<string, Promise<Rival | null>>();
  readonly #top = new Map<string, { at: number; rival: Promise<Rival | null> }>();

  constructor(account: Account) {
    this.#account = account;
  }

  /** The ghost to race on a stage; while there is none of the kind asked for, the other kind. */
  async pick(stageId: string, choice: GhostChoice): Promise<Rival | null> {
    if (choice === 'off') return null;
    if (choice === 'best') return (await this.#best(stageId)) ?? this.#first(stageId);
    return (await this.#first(stageId)) ?? this.#best(stageId);
  }

  /** The player just drove a new best: race it from the next start, without asking the server. */
  keep(stageId: string, time: number, data: string | null): void {
    this.#mine.set(this.#key(stageId), Promise.resolve(rival(data && { time, data, me: true })));
  }

  /** The leaderboard changed. */
  forgetTop(stageId: string): void {
    this.#top.delete(this.#key(stageId));
  }

  #key(stageId: string): string {
    return `${this.#account.user?.id ?? 'browser'} ${stageId}`;
  }

  #best(stageId: string): Promise<Rival | null> {
    const key = this.#key(stageId);
    let mine = this.#mine.get(key);
    if (!mine) {
      if (this.#account.user) mine = this.#account.ghost(stageId, 'me').then((g) => rival(g && { ...g, me: true }));
      else {
        const best = loadBest(stageId);
        mine = Promise.resolve(rival(best?.ghost && { time: best.time, data: best.ghost, me: true }));
      }
      this.#mine.set(key, mine);
      // Nothing came (none yet, or no connection): ask again next time.
      void mine.then((r) => !r && this.#mine.get(key) === mine && this.#mine.delete(key));
    }
    return mine;
  }

  #first(stageId: string): Promise<Rival | null> {
    const key = this.#key(stageId); // by player too: one's own #1 is called "Your best"
    let top = this.#top.get(key);
    if (!top || performance.now() - top.at > TOP_FRESH_MS) {
      top = { at: performance.now(), rival: this.#account.ghost(stageId, 'top').then(rival) };
      this.#top.set(key, top);
    }
    return top.rival;
  }
}

function rival(g: ServerGhost | null | undefined | ''): Rival | null {
  const ghost = g ? decodeGhost(g.data) : null;
  if (!g || !ghost) return null;
  return { ghost, time: g.time, name: g.me ? 'YOUR BEST' : `#${g.rank} ${g.username}` };
}

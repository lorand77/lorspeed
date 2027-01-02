/**
 * The player's account and the leaderboards, as the game sees them: talks to the server's /api
 * (server/auth/routes.ts, server/runs.ts). Three states:
 *  - logged in: times are posted, personal bests come from the server;
 *  - a guest: one free run a day, of the Daily Stage (design.md §3); the other stages
 *    ask for an account; the free run's time waits in the browser until they sign up;
 *  - offline (the server can't be reached, or there is none, as on a static copy of the game):
 *    everything is open and bests stay in the browser, as before accounts.
 *    There is no Daily Stage then: the server makes it.
 */
import type { AchievementKey, Earned } from '../achievements.ts';
import type { Device } from '../input/controls.ts';
import type { Gearbox } from '../settings.ts';
import { dayOf } from '../sim/daily.ts';
import { HANDLING } from '../sim/handling.ts';
import type { StageSummary } from '../sim/stageIndex.ts';

/** The guest's free run if the server has no Daily Stage (yet: it is made in the first seconds). */
const STAND_IN = 'tuscany-1';

/** Today's stage: its UTC day, when it ends (ms, by this device's clock), and what the menus show. */
export type DailyStage = { day: string; endsAt: number; stage: StageSummary };

export type User = { id: number; username: string; joined: string };
export type BoardRow = { rank: number; username: string; device: string; gearbox: Gearbox; time: number; me?: true };
/** Who never finished the stage, and how far along it they got. */
export type UnfinishedRow = { username: string; percent: number; device: string; gearbox: Gearbox; me?: true };
/** `unfinished`: the furthest first. */
export type Board = { total: number; top: BoardRow[]; me: BoardRow | null; near: BoardRow[]; unfinished: UnfinishedRow[] };
export type ServerBest = { time: number; splits: number[]; rank: number; total: number };
/** A finished run, as posted. `handling`: the version it was driven with (src/sim/handling.ts). */
export type RunPost = { stage: string; time: number; splits: number[]; resets: number; device: Device; gearbox: Gearbox; handling: number; ghost?: string };
/** A run under way (server/tries.ts): `metres` along the road and `seconds` driven (no penalties) so far. */
export type TryPost = Pick<RunPost, 'stage' | 'device' | 'gearbox' | 'handling'> & { metres: number; seconds: number };
/** The overall leaderboard (server/overall.ts): every player; `rank` is null without points. `joined`: the month. */
export type OverallRow = { rank: number | null; username: string; points: number; places: Record<string, number>; metres: number; joined: string; me?: true };
export type Overall = { rows: OverallRow[] };
/** A recorded drive on the server: its time, and the drive as text (src/sim/ghost.ts). */
export type ServerGhost = { time: number; data: string; rank?: number; username?: string; me?: true };
export type Posted = {
  improved: boolean;
  best: { time: number; splits: number[] };
  previousBest: number | null;
  rank: number;
  previousRank: number | null;
  total: number;
  near: BoardRow[];
  /** Achievements this run earned. */
  earned: Earned[];
};
/** What the player has, and how far they are with the ones that count something. */
export type MyAchievements = { earned: Earned[]; progress: Partial<Record<AchievementKey, number>> };
/** Another player's profile, or one's own (server/players.ts). `earned`: oldest first; `secrets`: how many more they have that the viewer hasn't. */
export type Profile = {
  username: string;
  /** The month, "2026-12". */
  joined: string;
  totals: { seconds: number; metres: number; runs: number; days: number; firsts: number; podiums: number };
  bests: Record<string, { time: number; rank: number; total: number; device: string; gearbox: Gearbox }>;
  /** Stages never finished: how far they got, percent. */
  tried: Record<string, number>;
  earned: Omit<Earned, 'at'>[];
  secrets: number;
  progress: MyAchievements['progress'];
};
/** An answer, or what went wrong in words for the player. */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** The guest's free run: the UTC day it was used (the Daily Stage changes at midnight UTC). */
const FREE_RUN = 'lorspeed.freeRun';
/**
 * A finished run not posted yet (a guest's, or one the server didn't take in time). The 2: runs
 * kept under the old name are from before the slow fields (2026-12-24) and must never be posted.
 */
const PENDING = 'lorspeed.pendingRun2';
/** Boards are fetched again after this long, ms. */
const BOARD_FRESH_MS = 20_000;

/** No Daily Stage from the server: asked again after this long, ms. */
const DAILY_RETRY_MS = 20_000;

async function call<T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<Result<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (res.ok) return { ok: true, value: data };
    return { ok: false, error: data.error ?? `The server answered ${res.status}.` };
  } catch {
    return { ok: false, error: "The server can't be reached. Check the connection and try again." };
  }
}

export class Account {
  user: User | null = null;
  /** The server answered: accounts and leaderboards work. */
  online = false;
  /** The player's bests on the server, by stage (logged in). */
  bests: Record<string, ServerBest> = {};
  /** Today's Daily Stage; null while the server has none, and offline. */
  daily: DailyStage | null = null;
  /** When to ask for the Daily Stage again (ms, Date.now()): once today's is over. */
  #askDailyAt = 0;
  /** Something changed (logged in or out, bests, a board arrived): the menus draw again. */
  onChange: () => void = () => {};
  /** Boards fetched or being fetched: `value` once it arrived (null: it couldn't be had). */
  readonly #boards = new Map<string, { at: number; board: Promise<Board | null>; value?: Board | null }>();

  /** The player's achievements, as the boards. */
  #achievements: { at: number; value?: MyAchievements | null } | null = null;

  /** The overall leaderboard, as the boards. */
  #overall: { at: number; value?: Overall | null } | null = null;
  /** Profiles looked at, by name. */
  readonly #profiles = new Map<string, { at: number; value?: Result<Profile> }>();

  /** Who is playing: asks the server once at the start. */
  async start(): Promise<void> {
    try {
      const res = await fetch('/api/me', { credentials: 'same-origin', signal: AbortSignal.timeout(6000) });
      // A static copy of the game (no server) answers the page itself, or 404.
      const json = res.headers.get('content-type')?.includes('application/json');
      this.online = json === true && res.ok;
      this.user = this.online ? ((await res.json()) as User | null) : null;
    } catch {
      this.online = false;
    }
    if (this.online) await Promise.all([this.#loadDaily(), this.user ? this.#loadBests() : null]);
    this.onChange();
  }

  /**
   * The server's version of the driving if this page has another (the game was updated since it was
   * loaded); null if they are the same, or the server can't be asked.
   */
  async newerVersion(): Promise<number | null> {
    if (!this.online) return null;
    try {
      const res = await fetch('/api/version', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      const { handling } = (await res.json()) as { handling?: unknown };
      return res.ok && typeof handling === 'number' && handling !== HANDLING ? handling : null;
    } catch {
      return null;
    }
  }

  /** Every frame in the menus: gets the new Daily Stage once the day is over (or there was none yet). */
  keepDailyFresh(): void {
    if (this.online && Date.now() >= this.#askDailyAt) void this.#loadDaily().then(() => this.onChange());
  }

  async #loadDaily(): Promise<void> {
    this.#askDailyAt = Date.now() + DAILY_RETRY_MS;
    const r = await call<{ day: string; endsIn: number; stage: StageSummary }>('GET', '/api/daily');
    if (!r.ok) return;
    // In seconds from now, so a device whose clock is wrong still changes stage at the right moment.
    const endsAt = Date.now() + r.value.endsIn * 1000;
    this.daily = { day: r.value.day, endsAt, stage: r.value.stage };
    this.#askDailyAt = endsAt + 1000;
  }

  /** The stage a guest may drive once a day. */
  get freeStage(): string {
    return this.daily?.stage.id ?? STAND_IN;
  }

  get #today(): string {
    return this.daily?.day ?? dayOf(Date.now());
  }

  get guest(): boolean {
    return this.online && !this.user;
  }

  /** Whether the player may start this stage now (a guest: only the free run, once a day). */
  canDrive(stageId: string): boolean {
    if (!this.guest) return true;
    return stageId === this.freeStage && !this.freeRunUsed;
  }

  get freeRunUsed(): boolean {
    return localStorage.getItem(FREE_RUN) === this.#today;
  }

  useFreeRun(): void {
    localStorage.setItem(FREE_RUN, this.#today);
  }

  async register(username: string, password: string): Promise<Result<User>> {
    return this.#logIn(await call<User>('POST', '/api/register', { username, password }));
  }

  async login(username: string, password: string): Promise<Result<User>> {
    return this.#logIn(await call<User>('POST', '/api/login', { username, password }));
  }

  async logout(): Promise<void> {
    await call('POST', '/api/logout');
    this.user = null;
    this.bests = {};
    this.#boards.clear();
    this.#profiles.clear();
    this.#overall = null;
    this.#achievements = null;
    this.onChange();
  }

  /** Posts a finished run (logged in); on success the bests and boards follow. */
  async post(run: RunPost): Promise<Result<Posted>> {
    const result = await call<Posted>('POST', '/api/runs', run);
    if (result.ok) {
      this.#boards.delete(run.stage);
      this.#profiles.clear();
      this.#overall = null;
      this.#achievements = null;
      await this.#loadBests();
      this.onChange();
    }
    return result;
  }

  /** What was sent about tries, one after the other: a restart ends one and starts the next. */
  #tries: Promise<unknown> = Promise.resolve();

  /** A run began (logged in). */
  startTry({ stage, device, gearbox, handling }: Omit<TryPost, 'metres' | 'seconds'>): void {
    this.#tries = this.#tries.then(() => call('POST', '/api/tries/start', { stage, device, gearbox, handling }));
  }

  /** How far the run under way has got, when it is given up. Returns the achievements its distance earned. */
  async reportTry(t: TryPost): Promise<Earned[]> {
    const sent = this.#tries.then(() => call<{ earned: Earned[] }>('POST', '/api/tries', t));
    this.#tries = sent;
    const r = await sent;
    this.#boards.delete(t.stage);
    this.#profiles.clear();
    this.#overall = null;
    if (r.ok && r.value.earned.length) this.#achievements = null;
    this.onChange();
    return r.ok ? r.value.earned : [];
  }

  /** The same when the page is put away or closed: sent even if the page is gone the next moment. */
  reportTryNow(t: TryPost): void {
    navigator.sendBeacon('/api/tries', new Blob([JSON.stringify(t)], { type: 'application/json' }));
  }

  /** A guest's finished run, kept until they sign up or log in. */
  keepForLater(run: RunPost): void {
    localStorage.setItem(PENDING, JSON.stringify(run));
  }

  get pending(): RunPost | null {
    try {
      const run = JSON.parse(localStorage.getItem(PENDING) ?? 'null') as RunPost | null;
      return run && typeof run.stage === 'string' && typeof run.time === 'number' ? run : null;
    } catch {
      return null;
    }
  }

  /** Posts the kept run, if any (after logging in). Null: nothing was waiting. */
  async postPending(): Promise<{ run: RunPost; result: Result<Posted> } | null> {
    const run = this.pending;
    if (!run || !this.user) return null;
    // Driven before an update, and the page loaded again since: reloading won't help this one.
    const result: Result<Posted> = run.handling === HANDLING ? await this.post(run) : { ok: false, error: 'The game has been updated since you drove it.' };
    // Posted, or refused for good (a 4xx other than "too soon"): either way it's done.
    if (result.ok || !/try again/i.test(result.error)) localStorage.removeItem(PENDING);
    return { run, result };
  }

  /** A stage's leaderboard (cached for a little while). Null when it can't be had. */
  board(stageId: string): Promise<Board | null> {
    const cached = this.#boards.get(stageId);
    if (cached && performance.now() - cached.at < BOARD_FRESH_MS) return cached.board;
    const entry: { at: number; board: Promise<Board | null>; value?: Board | null } = { at: performance.now(), board: Promise.resolve(null) };
    entry.board = (this.online ? call<Board>('GET', `/api/boards/${encodeURIComponent(stageId)}`) : Promise.resolve(null)).then((r) => {
      entry.value = r?.ok ? r.value : null;
      if (this.#boards.get(stageId) === entry) this.onChange();
      return entry.value;
    });
    this.#boards.set(stageId, entry);
    return entry.board;
  }

  /**
   * The board as far as it has arrived, for drawing: undefined while it's on its way (asked for
   * now if needed), null if it can't be had.
   */
  boardNow(stageId: string): Board | null | undefined {
    const cached = this.#boards.get(stageId);
    if (!cached || performance.now() - cached.at >= BOARD_FRESH_MS) {
      void this.board(stageId);
      return this.#boards.get(stageId)?.value ?? cached?.value;
    }
    return cached.value;
  }

  /** The player's achievements (logged in), for drawing: undefined while they're on their way, null if they can't be had. */
  achievementsNow(): MyAchievements | null | undefined {
    const cached = this.#achievements;
    if (cached && performance.now() - cached.at < BOARD_FRESH_MS) return cached.value;
    const entry = (this.#achievements = { at: performance.now(), value: cached?.value });
    void call<MyAchievements>('GET', '/api/achievements').then((r) => {
      entry.value = r.ok ? r.value : null;
      if (this.#achievements === entry) this.onChange();
    });
    return entry.value;
  }

  /** The overall leaderboard, for drawing: undefined while it's on its way, null if it can't be had. */
  overallNow(): Overall | null | undefined {
    const cached = this.#overall;
    if (cached && performance.now() - cached.at < BOARD_FRESH_MS) return cached.value;
    const entry = (this.#overall = { at: performance.now(), value: cached?.value });
    void call<Overall>('GET', '/api/overall').then((r) => {
      entry.value = r.ok ? r.value : null;
      if (this.#overall === entry) this.onChange();
    });
    return entry.value;
  }

  /** A player's profile, for drawing: undefined while it's on its way, or why it can't be had. */
  profileNow(name: string): Result<Profile> | undefined {
    const cached = this.#profiles.get(name);
    if (cached && performance.now() - cached.at < BOARD_FRESH_MS) return cached.value;
    const entry = { at: performance.now(), value: cached?.value };
    this.#profiles.set(name, entry);
    void call<Profile>('GET', `/api/players/${encodeURIComponent(name)}`).then((r) => {
      entry.value = r;
      if (this.#profiles.get(name) === entry) this.onChange();
    });
    return entry.value;
  }

  /** The drive of the player's best on a stage (logged in), or of the fastest on its leaderboard. */
  async ghost(stageId: string, whose: 'me' | 'top'): Promise<ServerGhost | null> {
    if (!this.online || (whose === 'me' && !this.user)) return null;
    const r = await call<{ ghost: ServerGhost | null }>('GET', `/api/ghosts/${encodeURIComponent(stageId)}/${whose}`);
    return r.ok ? r.value.ghost : null;
  }

  /** Where a guest's time would rank: "That would be #N of M". */
  async wouldBe(stageId: string, time: number): Promise<{ rank: number; total: number } | null> {
    const r = await call<{ rank: number; total: number }>('GET', `/api/boards/${encodeURIComponent(stageId)}/rank?time=${time}`);
    return r.ok ? r.value : null;
  }

  async #logIn(result: Result<User>): Promise<Result<User>> {
    if (!result.ok) return result;
    this.user = result.value;
    this.#boards.clear();
    this.#profiles.clear();
    this.#overall = null;
    this.#achievements = null;
    await this.#loadBests();
    this.onChange();
    return result;
  }

  async #loadBests(): Promise<void> {
    const r = await call<{ bests: Record<string, ServerBest> }>('GET', '/api/bests');
    this.bests = r.ok ? r.value.bests : {};
  }
}

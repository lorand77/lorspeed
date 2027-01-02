import { ACHIEVEMENT_GROUPS, type Achievement, ACHIEVEMENTS, describe, earnedText, TIER_NAMES } from '../achievements.ts';
import { POINTS } from '../championship.ts';
import { byTouch, type Controls, type Device, type Nav } from '../input/controls.ts';
import type { Gamepad } from '../input/gamepad.ts';
import type { Account } from '../net/account.ts';
import { PAINTS, paintOf, STRIPES, stripePaintOf } from '../render/paints.ts';
import { isBrave, needsHomeScreen } from '../phone.ts';
import { loadBest } from '../records.ts';
import { GHOSTS, GRAPHICS, SETTING_RANGES, type Settings } from '../settings.ts';
import { dayOfDaily } from '../sim/daily.ts';
import type { StageSummary } from '../sim/stageIndex.ts';
import { boardTable, esc } from './board.ts';
import { HELP_NAMES, type HelpDevice, helpCaps, helpPicture, type HelpRow, helpRows, type PhoneSetup } from './controlsHelp.ts';
import { CREDITS, LICENCES } from './credits.ts';
import { showNotice } from './errors.ts';
import { formatTime } from './hud.ts';
import { LEGAL, LEGAL_PAGES, type LegalPage, legalPageOf, legalText, loadLegal } from './legal.ts';
import { overallTable } from './overall.ts';
import { blankProfileHtml, distance, earnedCount, profileHtml, type ProfileRow } from './profile.ts';

export type MenuScreen = 'main' | 'stages' | 'boards' | 'achievements' | 'profile' | 'car' | 'account' | 'controls' | 'settings' | 'credits' | 'legal' | 'pause';
/** The Your car screen's tabs. */
const CAR_TABS = { colour: 'Colour', stripes: 'Stripes' } as const;
type CarTab = keyof typeof CAR_TABS;
/** The account screen's tabs (when logged out). */
export type AccountTab = 'login' | 'signup';

export type MenuActions = {
  /** Stage select: drive this stage. */
  drive(stageId: string): void;
  /** Pause menu. */
  resume(): void;
  restart(): void;
  /** The other camera, and on with the run (phones: there's no button for it while driving). */
  camera(): void;
  quit(): void;
  /** Settings changed (already saved). */
  settingsChanged(): void;
};

/** A footer prompt: the controller button (a, b, x, y, dir, updown, left, right or dpad for the d-pad) or key, and what it does. */
type Prompt = { pad: string; key: string; label: string; back?: true; /** On a touch screen: a button. */ tap?: true };
const SELECT: Prompt = { pad: 'a', key: 'Enter', label: 'Select' };
const BACK: Prompt = { pad: 'b', key: 'Esc', label: 'Back', back: true, tap: true };
const CHANGE: Prompt = { pad: 'dir', key: '← →', label: 'Change' };
const CHOOSE: Prompt = { pad: 'updown', key: '↑ ↓', label: 'Choose' };
/** From the stages into the leaderboard beside them, and back. */
const PLAYERS: Prompt = { pad: 'right', key: '→', label: 'Players' };
const STAGES: Prompt = { pad: 'left', key: '←', label: 'Stages' };

const CONTROLS_ITEM = { id: 'controls', label: 'Controls', note: 'What every button does' } as const;
const MAIN_ITEMS = [
  { id: 'daily', label: 'Daily Stage', note: 'One new stage a day for everyone' },
  { id: 'stages', label: 'Stages', note: 'Drive any stage against your best time' },
  { id: 'boards', label: 'Leaderboards', note: 'The fastest times on every stage' },
  { id: 'profile', label: 'Profile', note: 'Your licence, best times and achievements' },
  { id: 'car', label: 'Your car', note: 'Choose its colour and stripes' },
  CONTROLS_ITEM,
  { id: 'settings', label: 'Settings', note: 'Steering, graphics and sound' },
  { id: 'credits', label: 'Credits', note: 'The people behind the car, music and fonts' },
] as const;
/** The main menu's small links under its items: their first row (the account chip is row 0). */
const FIRST_LINK = MAIN_ITEMS.length + 1;
const LINKS = [{ id: 'terms', label: 'Terms' }, { id: 'privacy', label: 'Privacy' }] as const;

const CAMERA_ITEM = { id: 'camera', label: 'Change camera', note: 'Behind the car or on the bonnet' } as const;
const PAUSE_ITEMS = [
  { id: 'resume', label: 'Resume', note: 'Back to the stage' },
  { id: 'restart', label: 'Restart', note: 'From the start line; the clock starts again' },
  CONTROLS_ITEM,
  { id: 'settings', label: 'Settings', note: 'Steering, graphics and sound' },
  { id: 'quit', label: 'Quit to menu', note: 'Leave this run' },
] as const;

/** The account screen's rows when logged out: tabs, the two fields, the button; signing up, the terms. */
const FORM_ROWS = ['tabs', 'username', 'password', 'submit', 'legal'] as const;

/** What an account gives (beside the account screen's form, mockup C, and a guest's blank licence). */
const BENEFITS = [
  ['Every stage', 'Drive all the stages, not just the free run'],
  ['Leaderboards', 'Your best time on each stage, ranked against everyone'],
  ['Every device', 'Your bests follow you: PC, Xbox, phone'],
  ['Free', 'A username and a password. No email, nothing to pay'],
];

const benefitsHtml = () => BENEFITS.map(([t, d]) => `<div class="benefit"><i></i><div><b>${t}</b><div class="note">${d}</div></div></div>`).join('');

/** The settings that are only on or off. */
const SWITCHES = ['vibration', 'minimap', 'racingLine', 'steeringDot', 'autoGas'] as const;
const isSwitch = (id: keyof Settings): id is (typeof SWITCHES)[number] => (SWITCHES as readonly string[]).includes(id);
/** The settings that are one of a few, with no more or less about them. */
const isChoice = (id: keyof Settings) => id === 'gearbox' || id === 'touchSteering' || id === 'ghost';
const GHOST_NAMES: Record<Settings['ghost'], string> = { best: 'Your best', top: 'The #1', off: 'Off' };
type SettingRow = { id: Exclude<keyof Settings, 'paint' | 'stripes' | 'stripeColour'>; label: string; note: string };
const SETTING_ROWS: SettingRow[] = [
  { id: 'touchSteering', label: 'Steer by', note: 'Tilt: turn the phone like a steering wheel. Slider: slide your left thumb, a little or a lot; it works lying down too.' },
  { id: 'autoGas', label: 'Automatic gas', note: 'The car drives by itself: you only steer and brake. It stops pushing while you brake.' },
  { id: 'steering', label: 'Steering sensitivity', note: 'How much the car steers for small movements (the stick, or a phone’s tilt or slider). Higher feels quicker around the centre; full lock is the same.' },
  { id: 'deadZone', label: 'Stick dead zone', note: 'How far the stick can move from the centre before it steers. Raise it if the car drifts to one side with the stick released.' },
  { id: 'gearbox', label: 'Gearbox', note: 'Automatic changes gear for you. Manual: RB or E shifts up, LB or Q shifts down, and the game never shifts for you; the gear turns orange when it is time to shift up, blue to shift down. Counts from the next start; the leaderboards show which one you used.' },
  { id: 'graphics', label: 'Graphics', note: 'Low for the Xbox, old tablets and weak laptops, Medium for phones and most computers, High for strong PCs, Ultra for gaming PCs (shadows and full trees far out). Changes how far detail reaches, the grass, shadows and sharpness.' },
  { id: 'minimap', label: 'Minimap', note: 'The round map while driving: the road ahead, with the next checkpoint.' },
  { id: 'racingLine', label: 'Racing line', note: 'Arrows on the road along the fastest way through the stage. Green: your speed is fine. Red: too fast for the bend, so brake.' },
  { id: 'steeringDot', label: 'Steering dot', note: 'The dot shows how much you steer. Past the green, steering more doesn’t turn the car any tighter; the faster you go, the sooner that is. It turns red when you steer too much while braking: the car then slows down much less, so steer less.' },
  { id: 'ghost', label: 'Ghost', note: 'A see-through car that drives a recorded run beside you: your best on the stage (the #1’s until you have one), or always the leaderboard’s #1. You can’t bump into it.' },
  { id: 'vibration', label: 'Vibration', note: 'The controller rumbles off the road, on landings and at checkpoints. Works in Chrome and Edge (and on Xbox).' },
  { id: 'volume', label: 'Volume', note: 'All game sound, the music too.' },
  { id: 'music', label: 'Music', note: 'Loud at the start and the finish, quiet on the road, so you hear the engine and the tyres. 0 turns it off.' },
];

/**
 * The menus (look: main menu "sidebar", stage select "list + preview", chosen in milestone 2):
 * plain HTML over the live 3D scene. Every screen works with the controller alone (stick or
 * d-pad, A, B), the keyboard (arrows, Enter, Esc), the mouse and touch. On a touch screen a tap on
 * a stage only shows it; Drive and Back are buttons.
 */
export class Menus {
  readonly #root: HTMLElement;
  /** The stages of the build; #stages puts today's Daily Stage before them. */
  readonly #fixed: StageSummary[];
  #stages: StageSummary[];
  readonly #settings: Settings;
  readonly #actions: MenuActions;
  readonly #gamepad: Gamepad;
  readonly #controls: Controls;
  /** The last press here was a finger, not the mouse. */
  #finger = false;
  readonly #account: Account;
  #screen: MenuScreen | null = null;
  /** Screens to go back to. */
  #stack: MenuScreen[] = [];
  #focus: Record<MenuScreen, number> = { main: 1, stages: 0, boards: 0, achievements: 0, profile: 0, car: 0, account: 1, controls: 0, settings: 0, credits: 0, legal: 0, pause: 0 };
  /** Stage select and Leaderboards: the player highlighted in the table; null: the stages are. */
  #player: string | null = null;
  /** Whose profile is open (null: the player's own), and whose achievements. */
  #who: string | null = null;
  #whose: string | null = null;
  #device: Device = 'keyboard';
  #pauseLabel = '';
  /** The Controls screen's tab. */
  #help: HelpDevice = 'keyboard';
  /** The Your car screen's tab. */
  #carTab: CarTab = 'colour';
  /** The Terms & Privacy screen's tab, and whether its text couldn't be loaded. */
  #legal: LegalPage = 'terms';
  #legalFailed = false;
  /** The log-in / sign-up form: what was typed, the answer, and whether it's being sent. */
  readonly #form = { tab: 'signup' as AccountTab, username: '', password: '', error: '', busy: false };

  constructor(container: HTMLElement, stages: StageSummary[], settings: Settings, controls: Controls, account: Account, actions: MenuActions) {
    this.#root = document.createElement('div');
    this.#root.className = 'menus';
    this.#root.hidden = true;
    container.append(this.#root);
    this.#fixed = this.#stages = stages;
    this.#settings = settings;
    this.#controls = controls;
    this.#gamepad = controls.gamepad;
    this.#account = account;
    this.#actions = actions;
    // Mouse: hovering a row focuses it, clicking activates it. A tap sends mouse movements too;
    // drawing again on those would make an iPhone drop the tap.
    this.#root.addEventListener('pointerdown', (e) => (this.#finger = e.pointerType === 'touch'));
    this.#root.addEventListener('mousemove', (e) => {
      if (this.#finger) return;
      const player = (e.target as HTMLElement).closest<HTMLElement>('[data-player]')?.dataset.player;
      if (player && player !== this.#player) return this.#choosePlayer(player);
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
      // (Not on Your car: only a click chooses.)
      if (row && this.#screen && this.#screen !== 'car' && (Number(row.dataset.i) !== this.#focus[this.#screen] || (this.#hasBoard && this.#player !== null))) {
        this.#focus[this.#screen] = Number(row.dataset.i);
        if (this.#hasBoard) this.#player = null;
        // (Achievements fill the screen: they don't move under the mouse.)
        this.#render(this.#screen !== 'achievements');
      }
    });
    this.#root.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const player = target.closest<HTMLElement>('[data-player]')?.dataset.player;
      if (player) return this.#openProfile(player);
      // A finger didn't hover first: the row it taps is the focused one from now on.
      const row = target.closest<HTMLElement>('[data-i]');
      const moved = this.#screen !== null && row !== null && Number(row.dataset.i) !== this.#focus[this.#screen];
      if (this.#finger && moved && !(target instanceof HTMLInputElement)) this.#setFocus(Number(row.dataset.i));
      const step = target.closest<HTMLElement>('[data-step]');
      if (step) return this.#change(Number(step.dataset.step));
      if (target.closest('[data-back]')) return this.#back();
      if (target.closest('[data-hide-hint]')) return this.#hideHint();
      const tab = target.closest<HTMLElement>('[data-tab]');
      if (tab) return this.#setTab(tab.dataset.tab as AccountTab);
      const help = target.closest<HTMLElement>('[data-help]');
      if (help) return this.#setHelp(help.dataset.help as HelpDevice);
      const car = target.closest<HTMLElement>('[data-car]');
      if (car) return this.#setCarTab(car.dataset.car as CarTab);
      if (target.closest('a[target]')) return; // the credits' links open in a new tab
      const legal = target.closest<HTMLElement>('[data-legal]')?.dataset.legal as LegalPage | undefined;
      if (legal) return this.#screen === 'legal' ? this.#setLegal(legal) : this.#openLegal(legal);
      // A link from one of the two texts to the other stays in the game.
      const linked = legalPageOf(target.closest('a')?.getAttribute('href') ?? null);
      if (linked) {
        e.preventDefault();
        return this.#setLegal(linked);
      }
      // A click into a text field is the field's (the browser focuses it).
      if (target instanceof HTMLInputElement) return;
      if (target.closest('[data-confirm]')) return this.#activate();
      // Tapping a stage shows it; a setting's arrows change it.
      if (this.#finger && (this.#screen === 'stages' || this.#screen === 'boards' || this.#screen === 'achievements' || this.#screen === 'settings')) return;
      if (this.#finger && this.#screen === 'profile' && typeof this.#profileRow() === 'object') return;
      if (row && this.#screen === 'car') return this.#chooseCard(Number(row.dataset.i));
      if (row) this.#activate();
    });
    // Typing: kept as it is typed, without drawing again (that would lose the cursor).
    this.#root.addEventListener('input', (e) => {
      const field = e.target as HTMLInputElement;
      if (field.name === 'username') this.#form.username = field.value;
      else if (field.name === 'password') this.#form.password = field.value;
    });
    this.#root.addEventListener('focusin', (e) => {
      const field = e.target;
      if (!(field instanceof HTMLInputElement) || this.#screen !== 'account') return;
      const row = FORM_ROWS.indexOf(field.name as (typeof FORM_ROWS)[number]);
      if (row >= 0 && row !== this.#focus.account) this.#setFocus(row);
    });
    // Enter in a field is read by the game (next field, or submit), not the browser's own submit.
    this.#root.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
    });
    this.#root.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.#submit();
    });
  }

  /** Draws the open screen again (the account or a leaderboard changed). */
  refresh(): void {
    this.#render();
  }

  /** The stage whose leaderboard is open; null: the overall one, which comes before the stages. */
  #boardStage(): StageSummary | null {
    return this.#stages[this.#focus.boards - 1] ?? null;
  }

  /** Puts today's Daily Stage first in the lists; the highlighted stage stays highlighted. */
  #listStages(): void {
    const daily = this.#account.daily?.stage;
    if (this.#stages[0].id === (daily ?? this.#fixed[0]).id) return;
    const stage = this.#stages[this.#focus.stages];
    const board = this.#boardStage();
    this.#stages = daily ? [daily, ...this.#fixed] : this.#fixed;
    // Yesterday's stage was highlighted: now today's is.
    const now = (before: StageSummary) => Math.max(0, this.#stages.findIndex((s) => s.id === before.id));
    this.#focus.stages = now(stage);
    if (board) this.#focus.boards = now(board) + 1;
  }

  /** The open screen has a leaderboard beside its stages. */
  get #hasBoard(): boolean {
    return this.#screen === 'stages' || this.#screen === 'boards';
  }

  get screen(): MenuScreen | null {
    return this.#screen;
  }

  /** Opens a screen, forgetting where it came from (for top-level openings). */
  open(screen: MenuScreen, focusStage?: string, tab?: AccountTab): void {
    this.#stack = screen === 'account' || screen === 'boards' ? ['main'] : [];
    this.#player = this.#who = this.#whose = null;
    this.#show(screen);
    this.#listStages();
    // Without a server there is no Daily Stage: start on Stages.
    if (screen === 'main' && !this.#account.daily && this.#focus.main === 1) this.#focus.main = 2;
    if (focusStage) {
      this.#focus.stages = Math.max(0, this.#stages.findIndex((s) => s.id === focusStage));
      this.#focus.boards = this.#focus.stages + 1;
    }
    if (tab) this.#openForm(tab);
    this.#render();
  }

  /** The pause menu's heading (stage name). */
  setPauseLabel(label: string): void {
    this.#pauseLabel = label;
  }

  close(): void {
    this.#screen = null;
    this.#root.hidden = true;
  }

  /** Every frame while a menu is open. */
  update(nav: Nav, device: Device): void {
    if (!this.#screen) return;
    this.#account.keepDailyFresh();
    if (device !== this.#device) {
      this.#device = device;
      this.#render();
    }
    if (this.#screen === 'account' && this.#typing(nav)) return;
    if (this.#screen === 'account' && (nav.prevTab || nav.nextTab)) return this.#setTab(nav.prevTab ? 'login' : 'signup');
    if ((this.#screen === 'controls' || this.#screen === 'legal') && (nav.prevTab || nav.nextTab)) return this.#change(nav.prevTab ? -1 : 1);
    if ((this.#screen === 'legal' || this.#screen === 'credits') && (nav.up || nav.down)) {
      this.#root.querySelector('.legal, .credits')?.scrollBy({ top: nav.up ? -LEGAL_STEP : LEGAL_STEP, behavior: 'smooth' });
      return;
    }
    if (this.#screen === 'car' && (nav.prevTab || nav.nextTab)) return this.#setCarTab(nav.prevTab ? 'colour' : 'stripes');
    if (this.#screen === 'car' && (nav.up || nav.down || nav.left || nav.right)) return this.#moveCard(nav);
    if (this.#screen === 'achievements' && (nav.up || nav.down || nav.left || nav.right)) return this.#moveAchievement(nav);
    if (this.#hasBoard && this.#player !== null && (nav.up || nav.down)) return this.#movePlayer(nav.up ? -1 : 1);
    const count = this.#count();
    const f = this.#focus[this.#screen];
    if (nav.up && count > 0) this.#setFocus((f - 1 + count) % count);
    else if (nav.down && count > 0) this.#setFocus((f + 1) % count);
    else if (nav.left) this.#change(-1);
    else if (nav.right) this.#change(1);
    else if (nav.confirm) this.#activate();
    else if (nav.back) this.#back();
    // The settings screen shows the stick live (dead zone).
    if (this.#screen === 'settings') this.#updateStick();
  }

  #show(screen: MenuScreen): void {
    // Controls opens on the device in use.
    if (screen === 'controls') {
      const { device } = this.#controls;
      this.#help = byTouch(device) ? 'touch' : (device as 'gamepad' | 'keyboard');
      this.#focus.controls = 0;
    }
    this.#screen = screen;
    this.#root.hidden = false;
    if (screen === 'legal') this.#loadLegal();
    if (screen === 'car') {
      this.#carTab = 'colour';
      this.#focus.car = this.#chosenCards()[0];
    }
  }

  #go(screen: MenuScreen): void {
    if (this.#screen) this.#stack.push(this.#screen);
    if (screen === 'stages' || screen === 'boards') this.#player = null;
    this.#show(screen);
    this.#render();
  }

  #back(): void {
    const screen = this.#screen;
    if (screen === 'pause') return this.#actions.resume();
    if (this.#form.busy) return;
    const previous = this.#stack.pop();
    if (previous) {
      this.#show(previous);
      this.#render();
    } else if (screen !== 'main') this.open('main');
  }

  #count(): number {
    switch (this.#screen) {
      case 'main':
        return FIRST_LINK + LINKS.length; // the account chip, the items, the small links
      case 'pause':
        return this.#pauseItems().length;
      case 'stages':
        return this.#stages.length;
      case 'boards':
        return this.#stages.length + 1; // the overall one first
      case 'profile':
        return this.#profileRows().length;
      case 'account':
        return this.#account.user ? 1 : this.#account.online ? FORM_ROWS.length - (this.#form.tab === 'signup' ? 0 : 1) : 0;
      case 'controls':
        return this.#helpRows().length;
      case 'settings':
        return this.#settingRows().length;
      default:
        return 0;
    }
  }

  #pauseItems() {
    return byTouch(this.#device) ? [PAUSE_ITEMS[0], PAUSE_ITEMS[1], CAMERA_ITEM, ...PAUSE_ITEMS.slice(2)] : PAUSE_ITEMS;
  }

  /** The settings that mean something on this device. */
  #settingRows(): SettingRow[] {
    const { touch } = this.#controls;
    const pad = !touch.available || this.#gamepad.connected;
    return SETTING_ROWS.filter(({ id }) => {
      if (id === 'touchSteering' || id === 'autoGas') return touch.available;
      return pad || !(id === 'deadZone' || id === 'vibration' || id === 'gearbox');
    });
  }

  /** The setting in focus (a controller coming or going changes the list). */
  #settingRow(): SettingRow {
    const rows = this.#settingRows();
    this.#focus.settings = Math.min(this.#focus.settings, rows.length - 1);
    return rows[this.#focus.settings];
  }

  #setFocus(i: number): void {
    if (!this.#screen) return;
    this.#focus[this.#screen] = i;
    // (Going back from a profile, the player it was opened from is highlighted again.)
    if (this.#hasBoard) this.#player = null;
    this.#render();
  }

  #activate(): void {
    const i = this.#screen ? this.#focus[this.#screen] : 0;
    switch (this.#screen) {
      case 'main': {
        if (i === 0) {
          if (!this.#account.online) return;
          if (this.#account.user) this.#focus.account = 0;
          else this.#openForm(this.#form.tab);
          return this.#go('account');
        }
        if (i >= FIRST_LINK) return this.#openLegal(LINKS[i - FIRST_LINK].id);
        const item = MAIN_ITEMS[i - 1];
        if (item.id === 'daily') {
          if (!this.#account.daily) return;
          this.#focus.stages = 0;
          this.#go('stages');
        } else if (item.id === 'stages') this.#go('stages');
        else if (item.id === 'boards') {
          this.#focus.boards = 0;
          this.#go('boards');
        } else if (item.id === 'profile') this.#openProfile(null);
        else this.#go(item.id);
        return;
      }
      case 'pause': {
        const { id } = this.#pauseItems()[i];
        if (id === 'resume') this.#actions.resume();
        else if (id === 'restart') this.#actions.restart();
        else if (id === 'camera') this.#actions.camera();
        else if (id === 'quit') this.#actions.quit();
        else this.#go(id);
        return;
      }
      case 'stages':
      case 'boards':
        if (this.#player !== null) return this.#openProfile(this.#player);
        if (this.#screen === 'stages') return this.#drive(this.#stages[i].id);
        // (Overall: there is nothing to drive, so into the table.)
        return this.#boardStage() ? this.#drive(this.#boardStage()!.id) : this.#movePlayer(1);
      case 'profile': {
        const row = this.#profileRow();
        if (typeof row === 'object') return this.#drive(row.stage);
        if (row === 'signup') {
          this.#openForm('signup');
          return this.#go('account');
        }
        this.#whose = this.#who;
        return this.#go('achievements');
      }
      case 'achievements':
        if (!this.#account.guest || this.#whose) return;
        this.#openForm('signup');
        return this.#go('account');
      case 'car':
        return this.#back(); // it is painted already
      case 'account':
        if (this.#account.user) void this.#logout();
        else if (FORM_ROWS[i] === 'tabs') this.#setTab(this.#form.tab === 'login' ? 'signup' : 'login');
        else if (FORM_ROWS[i] === 'submit') void this.#submit();
        else if (FORM_ROWS[i] === 'legal') this.#openLegal('terms');
        else this.#field(FORM_ROWS[i])?.focus();
        return;
      case 'settings': {
        const { id } = this.#settingRow();
        if (isSwitch(id) || isChoice(id)) this.#change(1);
        else if (id === 'graphics') {
          // A turns the presets round (left/right step through them).
          this.#settings.graphics = GRAPHICS[(GRAPHICS.indexOf(this.#settings.graphics) + 1) % GRAPHICS.length];
          this.#actions.settingsChanged();
          this.#render();
        }
        return;
      }
      default:
    }
  }

  /** Drives a stage, or asks a guest to sign up if it needs an account (or the free run is used). */
  #drive(id: string): void {
    if (this.#account.canDrive(id)) return this.#actions.drive(id);
    this.#openForm('signup');
    this.#go('account');
  }

  /** Opens a player's profile (null: the player's own). */
  #openProfile(name: string | null): void {
    this.#who = name === this.#account.user?.username ? null : name;
    // A guest's own: on Sign up.
    this.#focus.profile = this.#who || !this.#account.guest ? 0 : 1;
    this.#go('profile');
  }

  /** Highlights a player in the leaderboard (null: back to the stages). */
  #choosePlayer(name: string | null): void {
    this.#player = name;
    this.#render();
  }

  /** Up and down through the players in the leaderboard; from the stages, onto the first. */
  #movePlayer(step: number): void {
    const names = [...this.#root.querySelectorAll<HTMLElement>('[data-player]')].map((row) => row.dataset.player!);
    const at = this.#player === null ? -1 : names.indexOf(this.#player);
    if (names.length) this.#choosePlayer(names[Math.min(names.length - 1, Math.max(0, at + step))]);
  }

  /** What can be chosen on the open profile. */
  #profileRows(): ProfileRow[] {
    const name = this.#who ?? this.#account.user?.username;
    if (!name) return this.#account.online ? ['achievements', 'signup'] : ['achievements'];
    if (!this.#account.profileNow(name)?.ok) return [];
    return ['achievements', ...this.#stages.map((s) => ({ stage: s.id }))];
  }

  #profileRow(): ProfileRow {
    return this.#profileRows()[this.#focus.profile] ?? 'achievements';
  }

  /** Left/right on a setting (and on the main menu's links, and the tabs of the account, Controls and Terms & Privacy screens). */
  #change(direction: number): void {
    // The leaderboard is beside the stages, a profile's times beside the licence.
    if (this.#hasBoard) {
      if (direction < 0) this.#choosePlayer(null);
      else if (this.#player === null) this.#movePlayer(1);
      return;
    }
    if (this.#screen === 'profile') {
      if (direction < 0) this.#setFocus(0);
      else if (this.#focus.profile === 0 && this.#count() > 1) this.#setFocus(1);
      return;
    }
    // The main menu's links are side by side.
    if (this.#screen === 'main' && this.#focus.main >= FIRST_LINK) return this.#setFocus(Math.min(this.#count() - 1, Math.max(FIRST_LINK, this.#focus.main + direction)));
    if (this.#screen === 'account' && FORM_ROWS[this.#focus.account] === 'tabs') return this.#setTab(direction < 0 ? 'login' : 'signup');
    if (this.#screen === 'controls') {
      const tabs = this.#helpTabs();
      return this.#setHelp(tabs[Math.min(tabs.length - 1, Math.max(0, tabs.indexOf(this.#help) + direction))]);
    }
    if (this.#screen === 'legal') return this.#setLegal(LEGAL_PAGES[Math.min(LEGAL_PAGES.length - 1, Math.max(0, LEGAL_PAGES.indexOf(this.#legal) + direction))]);
    if (this.#screen !== 'settings') return;
    const row = this.#settingRow();
    const s = this.#settings;
    if (isSwitch(row.id)) s[row.id] = !s[row.id];
    else if (row.id === 'touchSteering') s.touchSteering = s.touchSteering === 'tilt' ? 'slider' : 'tilt';
    else if (row.id === 'gearbox') s.gearbox = s.gearbox === 'manual' ? 'automatic' : 'manual';
    else if (row.id === 'ghost') s.ghost = GHOSTS[(GHOSTS.indexOf(s.ghost) + direction + GHOSTS.length) % GHOSTS.length];
    else if (row.id === 'graphics') s.graphics = GRAPHICS[Math.min(GRAPHICS.length - 1, Math.max(0, GRAPHICS.indexOf(s.graphics) + direction))];
    else {
      const r = SETTING_RANGES[row.id];
      s[row.id] = Math.min(r.max, Math.max(r.min, s[row.id] + direction * r.step));
    }
    this.#actions.settingsChanged();
    this.#render();
    if (row.id === 'vibration' && s.vibration) this.#gamepad.rumble(0.5, 0.5, 200);
  }

  #prompts(list: Prompt[]): string {
    if (byTouch(this.#device)) {
      const buttons = list.filter((p) => p.tap).map((p) => `<span class="btn${p.back ? '" data-back' : ' primary" data-confirm'}>${p.label}</span>`);
      return `<div class="prompts">${buttons.reverse().join('')}</div>`;
    }
    const items = list.map((p) => {
      const text = p.pad === 'dir' ? '◂▸' : p.pad === 'dpad' ? '✥' : p.pad === 'updown' ? '▴▾' : p.pad === 'left' ? '◂' : p.pad === 'right' ? '▸' : p.pad.toUpperCase();
      const badge = this.#device === 'gamepad' ? `<span class="pad pad-${p.pad}">${text}</span>` : `<span class="key">${p.key}</span>`;
      return `<span class="prompt"${p.back ? ' data-back' : ''}>${badge}${p.label}</span>`;
    });
    return `<div class="prompts">${items.join('')}</div>`;
  }

  /** `follow`: a list scrolls to its focused row. */
  #render(follow = !this.#finger): void {
    const screen = this.#screen;
    if (!screen) return;
    this.#listStages();
    // A text field being typed in keeps its cursor through the redraw.
    const active = document.activeElement;
    const typing = active instanceof HTMLInputElement && this.#root.contains(active) ? { name: active.name, from: active.selectionStart, to: active.selectionEnd } : null;
    // Lists that scroll (small screens) stay where they are.
    const scrolled = this.#root.classList.contains(`menus-${screen}`) ? [...this.#root.querySelectorAll('.scrolls')].map((e) => e.scrollTop) : [];
    this.#root.className = `menus menus-${screen}`;
    if (screen === 'main' || screen === 'pause') this.#root.innerHTML = this.#sidebar(screen);
    else if (screen === 'stages') this.#root.innerHTML = this.#stageSelect();
    else if (screen === 'boards') this.#root.innerHTML = this.#boards();
    else if (screen === 'achievements') this.#root.innerHTML = this.#achievementsScreen();
    else if (screen === 'profile') this.#root.innerHTML = this.#profileScreen();
    else if (screen === 'car') this.#root.innerHTML = this.#carScreen();
    else if (screen === 'account') this.#root.innerHTML = this.#accountScreen();
    else if (screen === 'controls') this.#root.innerHTML = this.#controlsScreen();
    else if (screen === 'settings') this.#root.innerHTML = this.#settingsScreen();
    else if (screen === 'legal') this.#root.innerHTML = this.#legalScreen();
    else this.#root.innerHTML = this.#credits();
    this.#root.querySelectorAll('.scrolls').forEach((e, i) => (e.scrollTop = scrolled[i] ?? 0));
    if (follow) this.#root.querySelector('.scrolls .focus')?.scrollIntoView({ block: 'nearest' });
    // The password goes back into its field as a value, never into the HTML.
    const password = this.#field('password');
    if (password) password.value = this.#form.password;
    if (typing) {
      const field = this.#field(typing.name);
      field?.focus();
      if (field && typing.from !== null) field.setSelectionRange(typing.from, typing.to);
    } else if (screen === 'account' && this.#device === 'keyboard' && !this.#form.busy) {
      // On a keyboard the highlighted field takes the typing straight away; on a controller A
      // does it, on a phone a tap (that opens the on-screen keyboard only when the player asks).
      this.#field(FORM_ROWS[this.#focus.account])?.focus();
    }
  }

  #sidebar(screen: 'main' | 'pause'): string {
    const items = screen === 'main' ? MAIN_ITEMS : this.#pauseItems();
    const focus = this.#focus[screen];
    const main = screen === 'main';
    const head = main
      ? `<div class="logo">LOR<b>SPEED</b></div><div class="lbl">Arcade rally</div>`
      : `<div class="title">Paused</div><div class="lbl">${this.#pauseLabel}</div>`;
    // The main menu's rows start after the account chip (row 0).
    const first = main ? 1 : 0;
    const rows = items
      .map((item, n) => {
        const i = n + first;
        const daily = item.id === 'daily';
        const off = daily && !this.#account.daily;
        return `<div class="item${i === focus ? ' focus' : ''}${off ? ' off' : ''}" data-i="${i}">
          <div class="label">${item.label}</div><div class="note">${daily ? this.#dailyNote(item.note) : item.id === 'profile' ? this.#profileNote(item.note) : item.note}</div></div>`;
      })
      .join('');
    const chip = main ? this.#chip(focus === 0) : '';
    const links = main ? `<div class="links">${LINKS.map((l, n) => `<span class="link${focus === FIRST_LINK + n ? ' focus' : ''}" data-i="${FIRST_LINK + n}">${l.label}</span>`).join('')}</div>` : '';
    const prompts = screen === 'main' ? [SELECT] : [SELECT, { ...BACK, label: 'Resume' }];
    // Every row is a button already on a touch screen.
    const foot = byTouch(this.#device) ? '' : `<div class="foot">${this.#prompts(prompts)}</div>`;
    return `<div class="sidebar scrolls${main ? ' with-chip' : ''}"><div class="head">${head}</div>${chip}${rows}${links}${foot}</div>${main ? this.#homeScreenHint() : ''}`;
  }

  /** On an iPhone, once: how to play without the browser's bars. */
  #homeScreenHint(): string {
    if (!needsHomeScreen() || localStorage.getItem(HINT_HIDDEN)) return '';
    return `<div class="panel home-hint"><b>Full screen on iPhone</b><div class="note">In Safari’s Share menu choose “Add to Home Screen”, then start LorSpeed from there.</div><span class="btn" data-hide-hint>OK</span></div>`;
  }

  #hideHint(): void {
    localStorage.setItem(HINT_HIDDEN, '1');
    this.#render();
  }

  /** The account chip under the logo (mockup A): log in / sign up, or who is logged in. */
  #chip(focused: boolean): string {
    const a = this.#account;
    let face: string;
    let name: string;
    let note: string;
    if (!a.online) {
      face = PERSON;
      name = 'Offline';
      note = 'Times stay on this device';
    } else if (!a.user) {
      face = PERSON;
      name = 'Log in / Sign up';
      note = 'Post your times on the leaderboards';
    } else {
      const ranks = Object.values(a.bests).map((b) => b.rank);
      const driven = ranks.length;
      face = esc(a.user.username[0].toUpperCase());
      name = esc(a.user.username);
      note = driven ? `${driven} stage${driven > 1 ? 's' : ''} driven · best rank #${Math.min(...ranks)}` : 'No times posted yet';
    }
    return `<div class="chip${focused ? ' focus' : ''}${a.user ? ' in' : ''}${a.online ? '' : ' off'}" data-i="0">
      <div class="avatar">${face}</div><div><div class="name">${name}</div><div class="note">${note}</div></div></div>`;
  }

  /** Under "Daily Stage" in the main menu: where it is today, and how long it stays. */
  #dailyNote(note: string): string {
    const { daily, online } = this.#account;
    // Phones have no room for the words in .long (style.css).
    if (daily) return `<span class="long">Today: </span>${esc(daily.stage.name)}, ${esc(daily.stage.region)} · new <span class="long">stage </span>in ${timeLeft(daily.endsAt)}`;
    return online ? `${note}. Today’s is on its way…` : 'Needs the game’s server';
  }

  /** Under "Profile" in the main menu: how many achievements the player has, and how far they drove. */
  #profileNote(note: string): string {
    const { user } = this.#account;
    const mine = user && this.#account.profileNow(user.username);
    return mine?.ok ? `${earnedCount(mine.value)} of ${ACHIEVEMENTS.length} achievements · ${distance(mine.value.totals.metres)}<span class="long"> driven</span>` : note;
  }

  /** What the lists call a stage: today's is "Daily Stage" (its place name is in the panel). */
  #listName(s: StageSummary): string {
    return dayOfDaily(s.id) ? 'Daily Stage' : esc(s.name);
  }

  /** The small line over a stage's name in the panel. */
  #kicker(s: StageSummary): string {
    const daily = this.#account.daily;
    if (daily?.stage.id !== s.id) return `Stage ${this.#fixed.indexOf(s) + 1}`;
    return `Daily Stage · ${dayName(daily.day)} · new in ${timeLeft(daily.endsAt)}`;
  }

  /** What a stage's card says under its name. */
  #stageNote(s: StageSummary): string {
    const a = this.#account;
    const km = `${(s.length / 1000).toFixed(1)} km`;
    if (a.guest) {
      if (s.id !== a.freeStage) return `${km} · ${LOCK}Sign up to drive`;
      return `${km} · ${a.freeRunUsed ? 'free run used today' : '<span class="free">free run today</span>'}`;
    }
    if (a.user) {
      const best = a.bests[s.id];
      return `${km} · ${best ? `you #${best.rank} of ${best.total}` : 'not finished yet'}`;
    }
    const best = loadBest(s.id);
    return `${km} · ${best ? `best ${formatTime(best.time)}` : 'not driven yet'}`;
  }

  /** A stage's leaderboard for a panel, or why there is none. */
  #boardOf(s: StageSummary, top: number): string {
    const a = this.#account;
    if (!a.online) return '<div class="bnote">Leaderboards need the game’s server; your times stay on this device.</div>';
    const board = a.boardNow(s.id);
    if (board === undefined) return '<div class="bnote">Loading the leaderboard…</div>';
    if (board === null) return '<div class="bnote">The leaderboard can’t be loaded right now.</div>';
    return boardTable(board, top, { chosen: this.#player, tail: a.guest ? '<div class="bnote">Sign up to post your times here.</div>' : '' });
  }

  /** The stage's card whose leaderboard is shown: in focus, or a player beside it is. */
  get #cardFocus(): string {
    return this.#player === null ? ' focus' : ' open';
  }

  /** "Drive", or why not (a guest). */
  #drivePrompt(s: StageSummary, label = 'Drive'): Prompt {
    return { ...SELECT, tap: true, label: this.#account.canDrive(s.id) ? label : 'Sign up to drive' };
  }

  /** The prompts of a list of stages with a leaderboard beside it. */
  #boardPrompts(drive: Prompt | null): string {
    if (this.#player !== null) return this.#prompts([CHOOSE, { ...SELECT, label: 'Profile' }, STAGES, BACK]);
    return this.#prompts([...(drive ? [drive] : []), ...(this.#account.online ? [PLAYERS] : []), BACK]);
  }

  /** Stage select (mockup A): the list, and the focused stage's map, facts and leaderboard. */
  #stageSelect(): string {
    const focus = this.#focus.stages;
    const list = this.#stages
      .map((s, i) => `<div class="card${i === focus ? this.#cardFocus : ''}${this.#account.canDrive(s.id) ? '' : ' locked'}" data-i="${i}">
          <div class="mini">${roadMap(s, 70, 54, 6)}</div>
          <div><div class="name">${this.#listName(s)}</div><div class="note">${this.#stageNote(s)}</div></div></div>`)
      .join('');
    const s = this.#stages[focus];
    const a = this.#account;
    const best = a.user ? a.bests[s.id] ?? null : a.online ? null : loadBest(s.id);
    const facts = `${(s.length / 1000).toFixed(1)} km · climbs ${s.climb} m · ${s.checkpoints} checkpoints${best ? ` · your best <b class="num">${formatTime(best.time)}</b>` : ''}`;
    return `${this.#header(s.region, 'Stages')}
      <div class="list scrolls">${list}</div>
      <div class="detail panel stage-detail"><div class="map">${roadMap(s, 300, 410, 22)}</div>
        <div class="facts scrolls"><div class="lbl">${this.#kicker(s)}</div><div class="title">${esc(s.name)}</div><div class="factline">${facts}</div>${this.#boardOf(s, 8)}</div></div>
      <div class="foot">${this.#boardPrompts(this.#drivePrompt(s))}</div>`;
  }

  /** The overall leaderboard for the panel, or why there is none. */
  #overallBoard(): string {
    const a = this.#account;
    const overall = a.online ? a.overallNow() : null;
    if (overall) return overallTable(overall, this.#fixed.map((s) => ({ id: s.id, label: esc(s.name) })), this.#player);
    return `<div class="bnote">${!a.online ? 'Leaderboards need the game’s server; your times stay on this device.' : overall === null ? 'The leaderboard can’t be loaded right now.' : 'Loading the leaderboard…'}</div>`;
  }

  /** The Leaderboards screen (mockup B): overall and the stages on the left, the focused one's board on the right. */
  #boards(): string {
    const focus = this.#focus.boards;
    const a = this.#account;
    const players = a.online ? a.overallNow()?.rows : undefined;
    const rank = players?.find((r) => r.me)?.rank;
    const overallNote = players ? `${players.length} player${players.length === 1 ? '' : 's'}${rank ? ` · you #${rank}` : ''}` : a.online ? 'points from all the stages' : 'needs the server';
    const overall = `<div class="card${focus === 0 ? this.#cardFocus : ''}" data-i="0"><div><div class="name">Overall</div><div class="note">${overallNote}</div></div></div>`;
    const list = overall + this.#stages
      .map((s, n) => {
        const i = n + 1;
        const board = a.boardNow(s.id);
        const mine = a.bests[s.id];
        let note = a.online ? 'loading…' : 'needs the server';
        if (board) note = board.total === 0 ? (board.unfinished.length ? 'nobody finished yet' : 'no times yet') : `${board.total} driver${board.total > 1 ? 's' : ''}${mine ? ` · you #${mine.rank}` : ''}`;
        else if (!a.online) {
          const best = loadBest(s.id);
          note = best ? `your best ${formatTime(best.time)} (this device)` : 'needs the server';
        } else if (board === null) note = 'can’t be loaded now';
        return `<div class="card${i === focus ? this.#cardFocus : ''}" data-i="${i}"><div><div class="name">${this.#listName(s)}</div><div class="note">${note}</div></div></div>`;
      })
      .join('');
    const s = this.#boardStage();
    const title = s ? esc(s.name) : 'Overall';
    const about = s ? `${dayOfDaily(s.id) ? 'Today’s top 10' : 'Top 10'}${a.user ? ' · and you' : ''}` : `Points for your place on each stage<span class="scale">: ${POINTS.join(', ')}</span>`;
    return `${this.#header(s?.region ?? 'All stages', 'Leaderboards')}
      <div class="list boards-list scrolls">${list}</div>
      <div class="detail panel board-detail scrolls"><div class="board-head"><div class="title">${title}</div><div class="note">${about}</div></div>${s ? this.#boardOf(s, 10) : this.#overallBoard()}</div>
      <div class="foot">${this.#boardPrompts(s && this.#drivePrompt(s, 'Drive this stage'))}</div>`;
  }

  /** A player's profile (profile.ts): the rally licence and their best times. */
  #profileScreen(): string {
    const a = this.#account;
    const name = this.#who ?? a.user?.username;
    const rows = this.#profileRows();
    const row = this.#profileRow();
    const html = !name ? blankProfileHtml({ rows, focus: this.#focus.profile, benefits: benefitsHtml() }) : profileHtml({
      name,
      profile: a.profileNow(name),
      own: !this.#who,
      guest: !a.user,
      bests: a.bests,
      stages: this.#stages.map((s) => ({ id: s.id, label: this.#listName(s) })),
      fixed: this.#fixed.length,
      rows,
      focus: this.#focus.profile,
    });
    let select: Prompt = row === 'signup' ? { ...SELECT, tap: true, label: 'Sign up' } : { ...SELECT, label: 'All achievements' };
    if (typeof row === 'object') select = this.#drivePrompt(this.#stages.find((s) => s.id === row.stage)!, 'Drive this stage');
    return `${this.#header('', 'Profile')}${html}
      <div class="foot">${this.#prompts(rows.length ? [{ pad: 'dpad', key: '← ↑ ↓ →', label: 'Choose' }, select, BACK] : [BACK])}</div>`;
  }

  /** Achievements (mockup A): cards in groups, each with its next step and how far the player is; or another player's. */
  #achievementsScreen(): string {
    const a = this.#account;
    const other = this.#whose;
    const theirs = other ? a.profileNow(other) : undefined;
    const mine = other ? (theirs?.ok ? theirs.value : theirs && null) : a.user ? a.achievementsNow() : null;
    const card = (one: (typeof ACHIEVEMENTS)[number], i: number) => {
      const have = Math.max(0, ...(mine?.earned ?? []).filter((e) => e.key === one.key).map((e) => e.tier));
      const hidden = one.secret && !have;
      const steps = one.tiers?.length ?? 1;
      const next = Math.min(have + 1, steps);
      const needed = one.tiers ? one.tiers[next - 1] : one.n;
      const number = mine?.progress[one.key];
      const dots = one.tiers ? `<span class="steps">${TIER_NAMES.map((name, t) => `<i${t < have ? ` class="${name.toLowerCase()}"` : ''}></i>`).join('')}</span>` : '';
      const counting = have < steps && number !== undefined && needed !== undefined;
      const bar = counting ? `<div class="bar"><div style="width:${Math.min(100, (number / needed) * 100).toFixed(0)}%"></div></div>` : '';
      return `<div class="feat${have ? '' : ' not'}${i === this.#focus.achievements ? ' focus' : ''}" data-i="${i}"><span class="icon">${hidden ? '❔' : one.icon}</span>
        <div><div class="name">${hidden ? '???' : one.name}${dots}${counting ? `<span class="num">${number} / ${needed.toLocaleString('en')}</span>` : ''}</div>
          <div class="note">${hidden ? 'A secret. Earn it to see what it is.' : describe(one, next)}</div>${bar}</div></div>`;
    };
    const groups = (Object.keys(ACHIEVEMENT_GROUPS) as Achievement['group'][]).map((group) => {
      const cards = ACHIEVEMENTS.map((one, i) => (one.group === group ? card(one, i) : '')).join('');
      return `<div class="lbl">${ACHIEVEMENT_GROUPS[group]}</div><div class="cards">${cards}</div>`;
    });
    let count = `<b class="num">${ACHIEVEMENTS.length}</b> to earn`;
    if (!a.online) count = 'Need the game’s server';
    else if (a.user || other) count = mine ? `<b class="num">${earnedCount(mine)}</b> of ${ACHIEVEMENTS.length}` : mine === null ? 'Can’t be loaded right now' : 'Loading…';
    const prompts: Prompt[] = [{ pad: 'dpad', key: '← ↑ ↓ →', label: 'Choose' }, ...(a.guest && !other ? [{ ...SELECT, tap: true as const, label: 'Sign up to earn them' }] : []), BACK];
    return `${this.#header(esc(other ?? a.user?.username ?? ''), 'Achievements')}<div class="count">${count}</div>
      <div class="feats scrolls">${groups.join('')}</div>
      <div class="foot">${this.#prompts(prompts)}</div>`;
  }

  /** The d-pad on the achievements: left and right through all of them, up and down by rows, also into the next group. */
  #moveAchievement(nav: Nav): void {
    const at = this.#focus.achievements;
    if (nav.left || nav.right) return this.#setFocus(Math.min(ACHIEVEMENTS.length - 1, Math.max(0, at + (nav.left ? -1 : 1))));
    const rows = this.#cardGrids().flatMap(({ cards, columns }) => cards.flatMap((_, n) => (n % columns ? [] : [cards.slice(n, n + columns)])));
    const row = rows.findIndex((r) => r.includes(at));
    const to = rows[row + (nav.up ? -1 : 1)];
    if (to) this.#setFocus(to[Math.min(rows[row].indexOf(at), to.length - 1)]);
  }

  /** The account screen (mockup C): log in or sign up with what an account gives; or who is logged in. */
  #accountScreen(): string {
    const a = this.#account;
    if (a.user) {
      const focus = this.#focus.account;
      const bests = this.#stages
        .map((s) => {
          const b = a.bests[s.id];
          return `<div class="row"><span>${this.#listName(s)}</span>${b ? `<span><b class="num">${formatTime(b.time)}</b> <span class="dim">#${b.rank} of ${b.total}</span></span>` : '<span class="dim">not driven yet</span>'}</div>`;
        })
        .join('');
      return `${this.#header('Account', esc(a.user.username))}
        <div class="panel account-form"><div class="lbl">Logged in</div><p class="since">As <b>${esc(a.user.username)}</b> since ${a.user.joined.slice(0, 10)}. You stay logged in on this device.</p>
          <div class="btn wide${focus === 0 ? ' focus' : ''}" data-i="0">Log out</div></div>
        <div class="panel account-side"><div class="lbl">Your bests</div>${bests}</div>
        <div class="foot">${this.#prompts([{ ...SELECT, label: 'Log out' }, BACK])}</div>`;
    }
    const f = this.#form;
    const focus = this.#focus.account;
    const signup = f.tab === 'signup';
    const row = (name: (typeof FORM_ROWS)[number]) => (FORM_ROWS[focus] === name ? ' focus' : '');
    // Inputs carry what was typed (escaped); the password field's value is never drawn into HTML.
    return `${this.#header('Account', signup ? 'Sign up' : 'Log in')}
      <form class="panel account-form scrolls" autocomplete="on">
        <div class="tabs${row('tabs')}" data-i="0"><div data-tab="login"${signup ? '' : ' class="on"'}>Log in</div><div data-tab="signup"${signup ? ' class="on"' : ''}>Sign up</div></div>
        <label class="field${row('username')}" data-i="1"><div class="k">Username</div>
          <input name="username" placeholder="Username" value="${esc(f.username)}" maxlength="20" autocomplete="username" autocapitalize="off" spellcheck="false">
          <div class="hint">${signup ? '3–20 letters, digits or _ · shown on the leaderboards' : '&nbsp;'}</div></label>
        <label class="field${row('password')}" data-i="2"><div class="k">Password</div>
          <input name="password" type="password" placeholder="Password" maxlength="128" autocomplete="${signup ? 'new-password' : 'current-password'}">
          <div class="hint">${signup ? 'At least 6 characters · there’s no email, so keep it safe' : '&nbsp;'}</div></label>
        <div class="err">${esc(f.error)}</div>
        <button type="submit" class="btn primary wide${row('submit')}" data-i="3"${f.busy ? ' disabled' : ''}>${f.busy ? (signup ? 'Signing up…' : 'Logging in…') : signup ? 'Sign up' : 'Log in'}</button>
        ${signup ? `<div class="agree${row('legal')}" data-i="4">By signing up you agree to the <u data-legal="terms">Terms of Service</u> and the <u data-legal="privacy">Privacy Policy</u>.</div>` : ''}
      </form>
      <div class="panel account-side"><div class="lbl">With an account</div>${benefitsHtml()}</div>
      <div class="foot">${this.#prompts([...(this.#device === 'gamepad' ? [{ pad: 'lb', key: '', label: 'Log in' }, { pad: 'rb', key: '', label: 'Sign up' }] : []), SELECT, BACK])}</div>`;
  }

  /** The account form's text field `name`, if it is on screen. */
  #field(name: string): HTMLInputElement | null {
    return this.#root.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  }

  /** Opens the form on a tab, the cursor on the username (or the button, if it's filled in). */
  #openForm(tab: AccountTab): void {
    this.#form.tab = tab;
    this.#form.error = '';
    this.#focus.account = this.#form.username ? 2 : 1;
  }

  #setTab(tab: AccountTab): void {
    if (this.#screen !== 'account' || this.#account.user || this.#form.busy || tab === this.#form.tab) return;
    this.#form.tab = tab;
    this.#form.error = '';
    // Only signing up has the row about the terms.
    this.#focus.account = Math.min(this.#focus.account, this.#count() - 1);
    this.#render();
  }

  /**
   * While a text field has the cursor: up/down leave it, Enter (or A) moves on or submits, Esc
   * (or B) leaves it. Returns true if the field had the cursor.
   */
  #typing(nav: Nav): boolean {
    const field = document.activeElement;
    if (!(field instanceof HTMLInputElement) || !this.#root.contains(field)) return false;
    if (nav.up || nav.down) {
      field.blur();
      const row = FORM_ROWS.indexOf(field.name as (typeof FORM_ROWS)[number]);
      this.#setFocus(Math.max(0, Math.min(FORM_ROWS.length - 1, row + (nav.up ? -1 : 1))));
    } else if (nav.back) {
      field.blur();
      // A keyboard player's field always has the cursor: Esc leaves the screen.
      if (this.#device === 'keyboard') this.#back();
    }
    else if (nav.confirm) {
      if (field.name === 'username') this.#field('password')?.focus();
      else {
        field.blur();
        void this.#submit();
      }
    }
    return true;
  }

  /** Logs in or signs up with the form; then posts a run that was waiting (a guest's free run). */
  async #submit(): Promise<void> {
    const f = this.#form;
    if (f.busy) return;
    // A password manager fills the fields without typing.
    f.username = (this.#field('username')?.value ?? f.username).trim();
    f.password = this.#field('password')?.value ?? f.password;
    if (!f.username || !f.password) {
      f.error = 'Enter a username and a password.';
      this.#focus.account = f.username ? 2 : 1;
      return this.#render();
    }
    f.busy = true;
    f.error = '';
    this.#render();
    const result = f.tab === 'signup' ? await this.#account.register(f.username, f.password) : await this.#account.login(f.username, f.password);
    f.busy = false;
    if (!result.ok) {
      f.error = result.error;
      return this.#render();
    }
    f.password = '';
    this.#focus.account = this.#focus.profile = 0;
    const posted = await this.#account.postPending();
    const welcome = `Welcome${f.tab === 'signup' ? '' : ' back'}, ${result.value.username}.`;
    if (!posted) showNotice(welcome, 3000);
    else if (posted.result.ok) {
      const id = posted.run.stage;
      const name = dayOfDaily(id) ? 'the Daily Stage' : (this.#fixed.find((s) => s.id === id)?.name ?? id);
      showNotice(`${welcome} Your ${formatTime(posted.run.time)} on ${name} is posted: #${posted.result.value.rank} of ${posted.result.value.total}.${earnedText(posted.result.value.earned)}`, 8000);
    } else showNotice(`${welcome} Your free run couldn’t be posted: ${posted.result.error}`, 8000);
    if (this.#screen === 'account') this.#back();
  }

  async #logout(): Promise<void> {
    await this.#account.logout();
    this.#form.username = '';
    this.#openForm('login');
    if (this.#screen === 'account') this.#back();
  }

  /** The Controls screen's tabs: touch only where there is a touch screen. */
  #helpTabs(): HelpDevice[] {
    return this.#controls.touch.available ? ['gamepad', 'keyboard', 'touch'] : ['gamepad', 'keyboard'];
  }

  /** How the phone is driven: as set, but with the slider where tilt doesn't work. */
  #phoneSetup(): PhoneSetup {
    const { touchSteering, autoGas } = this.#settings;
    return { steering: this.#controls.touch.tiltBlocked ? 'slider' : touchSteering, autoGas };
  }

  #helpRows(): HelpRow[] {
    return helpRows(this.#help, this.#phoneSetup());
  }

  /** Another tab of the Controls screen; the same action stays chosen. */
  #setHelp(device: HelpDevice): void {
    if (device === this.#help) return;
    const { id } = this.#helpRows()[this.#focus.controls];
    this.#help = device;
    this.#setFocus(Math.max(0, this.#helpRows().findIndex((r) => r.id === id)));
  }

  /** Controls (mockup 3 in prototype/help/): the actions, and the chosen one's button on a picture. */
  #controlsScreen(): string {
    const focus = this.#focus.controls;
    const rows = this.#helpRows();
    const row = rows[focus];
    const list = rows.map((r, i) => `<div class="setting${i === focus ? ' focus' : ''}" data-i="${i}"><div class="label">${r.label}</div>${helpCaps(this.#help, r)}</div>`).join('');
    const names = this.#helpTabs();
    const tabs = names.map((d) => `<div class="help-tab${d === this.#help ? ' on' : ''}" data-help="${d}">${HELP_NAMES[d]}</div>`).join('');
    const pad = this.#device === 'gamepad';
    const prompts = pad ? [CHOOSE, BACK] : [CHOOSE, { ...CHANGE, label: names.map((d) => HELP_NAMES[d]).join(' / ') }, BACK];
    return `${this.#header('', 'Controls')}
      <div class="help-tabs">${pad ? '<span class="pad pad-lb">LB</span>' : ''}${tabs}${pad ? '<span class="pad pad-rb">RB</span>' : ''}</div>
      <div class="list settings-list help-list scrolls">${list}</div>
      <div class="detail panel explain help-detail"><div class="title">${row.label}</div><p>${row.note}</p>${helpPicture(this.#help, row, this.#phoneSetup())}</div>
      <div class="foot">${this.#prompts(prompts)}</div>`;
  }

  #settingsScreen(): string {
    const row = this.#settingRow();
    const focus = this.#focus.settings;
    const s = this.#settings;
    const canVibrate = this.#gamepad.canVibrate;
    const rows = this.#settingRows().map((row, i) => {
      let value: string;
      let fill = 0;
      if (isSwitch(row.id)) value = s[row.id] ? 'On' : 'Off';
      else if (row.id === 'touchSteering') value = s.touchSteering === 'tilt' ? 'Tilt' : 'Slider';
      else if (row.id === 'gearbox') value = s.gearbox === 'manual' ? 'Manual' : 'Automatic';
      else if (row.id === 'ghost') value = GHOST_NAMES[s.ghost];
      else if (row.id === 'graphics') {
        value = s.graphics[0].toUpperCase() + s.graphics.slice(1);
        fill = GRAPHICS.indexOf(s.graphics) / (GRAPHICS.length - 1);
      }
      else {
        const r = SETTING_RANGES[row.id];
        value = row.id === 'steering' ? String(s.steering) : row.id === 'music' && s.music === 0 ? 'Off' : `${s[row.id]} %`;
        fill = (s[row.id] - r.min) / (r.max - r.min);
      }
      const bar = isSwitch(row.id) || isChoice(row.id) ? '' : `<div class="bar"><div style="width:${(fill * 100).toFixed(0)}%"></div></div>`;
      return `<div class="setting${i === focus ? ' focus' : ''}" data-i="${i}">
        <div class="label">${row.label}</div>
        <div class="value"><span class="arrow" data-step="-1">‹</span><span class="v">${value}</span><span class="arrow" data-step="1">›</span></div>${bar}</div>`;
    }).join('');
    let extra = '';
    if (row.id === 'vibration' && !canVibrate) extra = `<div class="warn">${this.#gamepad.connected ? 'This browser can’t make the controller vibrate.' : 'No controller connected.'}</div>`;
    if (row.id === 'touchSteering' && this.#controls.touch.tiltBlocked) {
      extra = `<div class="warn">${isBrave() ? 'Brave blocks tilt. To allow it: Brave’s menu (⋮) → Settings → Site settings → Motion sensors → on. Then reload the game.' : 'Tilt doesn’t work in this browser yet. Allow motion sensors for this site in the browser’s site settings, then reload the game.'}</div>`;
    }
    if (row.id === 'deadZone' || (row.id === 'steering' && !byTouch(this.#device))) {
      extra = `<div class="stick"><div class="zone" style="width:${s.deadZone * 2}%;height:${s.deadZone * 2}%"></div><div class="dot"></div></div>
        <div class="note">Move the left stick: the dot is the stick, the inner circle the dead zone.</div>`;
    }
    return `${this.#header('', 'Settings')}
      <div class="list settings-list scrolls">${rows}</div>
      <div class="detail panel explain"><div class="title">${row.label}</div><p>${row.note}</p>${extra}</div>
      <div class="foot">${this.#prompts([CHANGE, BACK])}</div>`;
  }

  #updateStick(): void {
    const dot = this.#root.querySelector<HTMLElement>('.stick .dot');
    if (!dot) return;
    const g = this.#gamepad;
    dot.style.left = `${50 + g.rawX * 50}%`;
    dot.style.top = `${50 + g.rawY * 50}%`;
    dot.classList.toggle('active', g.stickX !== 0 || g.stickY !== 0);
  }

  #credits(): string {
    const link = (text: string, url?: string) => (url ? `<a href="${url}" target="_blank" rel="noopener">${text}</a>` : text);
    const rows = CREDITS.map((c) => {
      const works = c.works.map((w) => link(w.name, w.url)).join(', ');
      const who = `${link(c.who, c.whoUrl)}${c.changes ? ` · ${c.changes}` : ''}`;
      return `<div class="row"><div><div class="what">${c.kind}: ${works}</div><div class="note">${who}</div></div><span>${link(c.licence, LICENCES[c.licence])}</span></div>`;
    }).join('');
    return `${this.#header('', 'Credits')}
      <div class="credits panel scrolls"><div class="columns">${rows}</div></div>
      <div class="foot">${this.#prompts([BACK])}</div>`;
  }

  /**
   * Your car: cards around the car itself, which wears each one as one moves over it. Colour: the
   * paints. Stripes: the designs (cards 0–3), then their colours.
   */
  #carScreen(): string {
    const { paint, stripes } = this.#settings;
    const onStripes = this.#carTab === 'stripes';
    const pad = this.#device === 'gamepad';
    const cap = (button: string, key: string) => (pad ? `<span class="pad pad-${button.toLowerCase()}">${button}</span>` : byTouch(this.#device) ? '' : `<span class="key">${key}</span>`);
    const tabs = (Object.keys(CAR_TABS) as CarTab[]).map((t) => `<div class="help-tab${t === this.#carTab ? ' on' : ''}" data-car="${t}">${CAR_TABS[t]}</div>`).join('');
    const chosen = this.#chosenCards();
    const state = (i: number) => (i === this.#focus.car ? ' focus' : chosen.includes(i) ? ' chosen' : '');

    const first = onStripes ? STRIPES.length : 0;
    const best = onStripes ? paintOf(paint).stripes : null;
    const paints = PAINTS.map((p, n) => {
      const star = p.id === best ? '<b class="star">★</b>' : '';
      return `<div class="paint${state(first + n)}" data-i="${first + n}"><i style="background:${p.colour}">${star}</i><span>${p.name}</span></div>`;
    }).join('');
    const designs = STRIPES.map((s, i) => `<div class="paint${state(i)}" data-i="${i}">${this.#carFromAbove(s)}<span>${s.name}</span></div>`).join('');
    const label = `<div class="lbl">Stripe colour <span>★ recommended for ${paintOf(paint).name.toLowerCase()}</span></div>`;
    const off = onStripes && stripes === 'none' ? ' off' : '';
    return `<div class="header"><div class="title">Your car</div></div>
      <div class="help-tabs">${cap('LB', 'Q')}${tabs}${cap('RB', 'E')}</div>
      ${onStripes ? `<div class="designs cards">${designs}</div>` : ''}
      <div class="paint-row${off}">${onStripes ? label : ''}<div class="paints cards">${paints}</div></div>
      <div class="foot">${this.#prompts([onStripes ? { pad: 'dpad', key: '← ↑ ↓ →', label: 'Choose' } : { ...CHANGE, label: 'Colour' }, { ...SELECT, label: 'Done' }, BACK])}</div>`;
  }

  /** A stripe design's picture: the car from above, its nose to the right, in the player's colours. */
  #carFromAbove(design: (typeof STRIPES)[number]): string {
    const { paint, stripeColour } = this.#settings;
    const fill = stripePaintOf(paint, stripeColour).colour;
    const bands = design.bands.flatMap(([from, to]) => (design.mirrored ? [[from, to], [-to, -from]] : [[from, to]]));
    const stripes = bands.map(([from, to]) => `<rect x="-1.95" width="3.9" y="${from}" height="${(to - from).toFixed(3)}" fill="${fill}"/>`).join('');
    return `<svg viewBox="-2.1 -1 4.2 2" aria-hidden="true">
      <clipPath id="body-${design.id}"><rect x="-1.95" y="-.84" width="3.9" height="1.68" rx=".3"/></clipPath>
      <g clip-path="url(#body-${design.id})"><rect x="-2" y="-1" width="4" height="2" fill="${paintOf(paint).colour}"/>${stripes}</g>
      <path d="M.82-.7Q1-.35 1 0T.82.7L.36.56V-.56ZM-1.62-.6L-1.3-.54V.54L-1.62.6ZM.3-.74L.02-.62H-1.1L-1.36-.74ZM.3.74L.02.62H-1.1L-1.36.74Z" fill="#2b3542"/></svg>`;
  }

  /** The cards of what the car wears now: the paint, or the stripes' design and colour. */
  #chosenCards(): number[] {
    const { paint, stripes, stripeColour } = this.#settings;
    const paintCard = (id: string) => PAINTS.findIndex((p) => p.id === id);
    if (this.#carTab === 'colour') return [paintCard(paint)];
    const design = STRIPES.findIndex((s) => s.id === stripes);
    return stripes === 'none' ? [design] : [design, STRIPES.length + paintCard(stripePaintOf(paint, stripeColour).id)];
  }

  #setCarTab(tab: CarTab): void {
    if (tab === this.#carTab) return;
    this.#carTab = tab;
    this.#setFocus(this.#chosenCards()[0]);
  }

  /** Puts a card's colour or stripes on the car, and keeps them. */
  #chooseCard(i: number): void {
    const s = this.#settings;
    if (this.#carTab === 'colour') {
      s.paint = PAINTS[i].id;
      // Stripes in the car's own colour couldn't be seen.
      if (s.stripeColour === s.paint) s.stripeColour = 'match';
    } else if (i < STRIPES.length) s.stripes = STRIPES[i].id;
    else {
      // The recommended colour stays the recommended one when the paint changes.
      const { id } = PAINTS[i - STRIPES.length];
      s.stripeColour = id === paintOf(s.paint).stripes ? 'match' : id;
    }
    this.#actions.settingsChanged();
    this.#setFocus(i);
  }

  /** The screen's grids of cards, and how many each has beside each other. */
  #cardGrids(): { cards: number[]; columns: number }[] {
    return [...this.#root.querySelectorAll<HTMLElement>('.cards')].map((grid) => ({
      cards: [...grid.children].map((card) => Number((card as HTMLElement).dataset.i)),
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
    }));
  }

  /** The d-pad on the cards, however many the screen has beside each other; up and down also go between the designs and their colours. */
  #moveCard(nav: Nav): void {
    const grids = this.#cardGrids();
    const at = grids.findIndex((g) => g.cards.includes(this.#focus.car));
    if (at < 0) return;
    const { cards, columns } = grids[at];
    const step = nav.left ? -1 : nav.right ? 1 : nav.up ? -columns : columns;
    const next = cards[cards.indexOf(this.#focus.car) + step];
    if (next !== undefined) return this.#chooseCard(next);
    if (nav.left || nav.right) return;
    // Into the other cards, onto the one that is chosen there (none: no stripes to colour).
    const card = this.#chosenCards().find((c) => grids[at + (nav.up ? -1 : 1)]?.cards.includes(c));
    if (card !== undefined) this.#setFocus(card);
  }

  #openLegal(page: LegalPage): void {
    this.#legal = page;
    this.#go('legal');
  }

  /** The other tab of the Terms & Privacy screen, from its top. */
  #setLegal(page: LegalPage): void {
    if (page === this.#legal) return;
    this.#legal = page;
    this.#render();
    this.#root.querySelector('.legal')?.scrollTo(0, 0);
    this.#loadLegal();
  }

  #loadLegal(): void {
    const page = this.#legal;
    this.#legalFailed = false;
    if (legalText(page) !== undefined) return;
    void loadLegal(page).then((ok) => {
      if (this.#screen !== 'legal' || this.#legal !== page) return;
      this.#legalFailed = !ok;
      this.#render();
    });
  }

  /** Terms & Privacy: the same texts as /terms.html and /privacy.html (legal.ts). Up and down scroll. */
  #legalScreen(): string {
    const text = legalText(this.#legal) ?? `<p>${this.#legalFailed ? 'This text can’t be loaded right now. Check your connection and open it again.' : 'Loading…'}</p>`;
    const pad = this.#device === 'gamepad';
    const tabs = LEGAL_PAGES.map((p) => `<div class="help-tab${p === this.#legal ? ' on' : ''}" data-legal="${p}">${LEGAL[p]}</div>`).join('');
    const scroll = { ...CHOOSE, label: 'Scroll' };
    const prompts = pad ? [scroll, BACK] : [scroll, { ...CHANGE, label: LEGAL_PAGES.map((p) => LEGAL[p]).join(' / ') }, BACK];
    return `${this.#header('', 'Terms & Privacy')}
      <div class="help-tabs">${pad ? '<span class="pad pad-lb">LB</span>' : ''}${tabs}${pad ? '<span class="pad pad-rb">RB</span>' : ''}</div>
      <div class="legal panel scrolls">${text}</div>
      <div class="foot">${this.#prompts(prompts)}</div>`;
  }

  #header(small: string, big: string): string {
    return `<div class="shade"></div><div class="header"><div class="lbl">${small}</div><div class="title">${big}</div></div>`;
  }
}

/** How far one press of up or down scrolls the Terms & Privacy texts, px. */
const LEGAL_STEP = 140;

/** Set once the player has read how to put the game on an iPhone's Home Screen. */
const HINT_HIDDEN = 'lorspeed.homeScreenHint';

/** "5 h" or "12 min" until a moment (ms). */
function timeLeft(until: number): string {
  const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60_000));
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h` : `${minutes} min`;
}

/** "25 December" for a UTC day. */
const dayName = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** A person (the account chip, logged out). */
const PERSON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5z"/></svg>';
/** A padlock (stages a guest can't drive). */
const LOCK = '<svg class="lock" width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10V7a5 5 0 0 1 10 0v3h1a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1zm2 0h6V7a3 3 0 0 0-6 0z"/></svg>';

/** The road from above as an SVG: white line, green start, accent finish, dots for checkpoints. */
function roadMap(s: StageSummary, w: number, h: number, pad: number): string {
  const xs: number[] = [];
  const zs: number[] = [];
  for (let i = 0; i < s.map.length; i += 2) {
    xs.push(s.map[i]);
    zs.push(s.map[i + 1]);
  }
  const minX = Math.min(...xs);
  const minZ = Math.min(...zs);
  const k = Math.min((w - 2 * pad) / (Math.max(...xs) - minX), (h - 2 * pad) / (Math.max(...zs) - minZ));
  const ox = (w - (Math.max(...xs) - minX) * k) / 2;
  const oz = (h - (Math.max(...zs) - minZ) * k) / 2;
  const pt = (i: number) => [ox + (xs[i] - minX) * k, oz + (zs[i] - minZ) * k];
  const d = xs.map((_, i) => `${i ? 'L' : 'M'}${pt(i)[0].toFixed(1)},${pt(i)[1].toFixed(1)}`).join('');
  const big = w > 100;
  const [sx, sy] = pt(s.marks[0]);
  const [fx, fy] = pt(s.marks[s.marks.length - 1]);
  const dots = big ? s.marks.slice(1, -1).map((m) => `<circle cx="${pt(m)[0]}" cy="${pt(m)[1]}" r="3.5" fill="#fff" opacity=".85"/>`).join('') : '';
  const r = big ? 6 : 4;
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <path d="${d}" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="${big ? 7 : 5}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="#fff" stroke-width="${big ? 3.2 : 2.2}" stroke-linecap="round" stroke-linejoin="round"/>${dots}
    <circle cx="${sx}" cy="${sy}" r="${r}" fill="#39d98a" stroke="#0c1016" stroke-width="2"/>
    <rect x="${fx - r}" y="${fy - r}" width="${2 * r}" height="${2 * r}" fill="#ffb020" stroke="#0c1016" stroke-width="2"/></svg>`;
}

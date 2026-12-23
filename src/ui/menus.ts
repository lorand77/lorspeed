import type { Device, Nav } from '../input/controls.ts';
import type { Gamepad } from '../input/gamepad.ts';
import { loadBest } from '../records.ts';
import { GRAPHICS, SETTING_RANGES, type Settings } from '../settings.ts';
import type { StageSummary } from '../sim/stageIndex.ts';
import { CREDITS } from './credits.ts';
import { formatTime } from './hud.ts';

export type MenuScreen = 'main' | 'stages' | 'settings' | 'credits' | 'pause';

export type MenuActions = {
  /** Stage select: drive this stage. */
  drive(stageId: string): void;
  /** Pause menu. */
  resume(): void;
  restart(): void;
  quit(): void;
  /** Settings changed (already saved). */
  settingsChanged(): void;
};

/** A footer prompt: the controller button (a, b, x, y or dir for the d-pad) or key, and what it does. */
type Prompt = { pad: string; key: string; label: string; back?: true };
const SELECT: Prompt = { pad: 'a', key: 'Enter', label: 'Select' };
const BACK: Prompt = { pad: 'b', key: 'Esc', label: 'Back', back: true };
const CHANGE: Prompt = { pad: 'dir', key: '← →', label: 'Change' };

const MAIN_ITEMS = [
  { id: 'stages', label: 'Stages', note: 'Drive a stage of your choice against your best time' },
  { id: 'daily', label: 'Daily Stage', note: 'One new stage a day for everyone', later: true },
  { id: 'settings', label: 'Settings', note: 'Controls, vibration and sound' },
  { id: 'credits', label: 'Credits', note: 'The people whose car, sounds and fonts are in the game' },
] as const;

const PAUSE_ITEMS = [
  { id: 'resume', label: 'Resume', note: 'Back to the stage' },
  { id: 'restart', label: 'Restart', note: 'From the start line; the clock starts again' },
  { id: 'settings', label: 'Settings', note: 'Controls, vibration and sound' },
  { id: 'quit', label: 'Quit to menu', note: 'Leave this run' },
] as const;

type SettingRow = { id: keyof Settings; label: string; note: string };
const SETTING_ROWS: SettingRow[] = [
  { id: 'steering', label: 'Steering sensitivity', note: 'How much the car steers for small stick movements. Higher feels quicker around the centre; full lock is the same.' },
  { id: 'deadZone', label: 'Stick dead zone', note: 'How far the stick can move from the centre before it steers. Raise it if the car drifts to one side with the stick released.' },
  { id: 'graphics', label: 'Graphics', note: 'Low for the Xbox, old tablets and weak laptops, Medium for phones and most computers, High for strong PCs, Ultra for gaming PCs (shadows and full trees far out). Changes how far detail reaches, the grass, shadows and sharpness.' },
  { id: 'vibration', label: 'Vibration', note: 'The controller rumbles off the road, on landings and at checkpoints. Works in Chrome and Edge (and on Xbox).' },
  { id: 'volume', label: 'Volume', note: 'All game sound.' },
];

/**
 * The menus (look: main menu "sidebar", stage select "list + preview", chosen in milestone 2):
 * plain HTML over the live 3D scene. Every screen works with the controller alone (stick or
 * d-pad, A, B), the keyboard (arrows, Enter, Esc) and the mouse.
 */
export class Menus {
  readonly #root: HTMLElement;
  readonly #stages: StageSummary[];
  readonly #settings: Settings;
  readonly #actions: MenuActions;
  readonly #gamepad: Gamepad;
  #screen: MenuScreen | null = null;
  /** Screens to go back to. */
  #stack: MenuScreen[] = [];
  #focus: Record<MenuScreen, number> = { main: 0, stages: 0, settings: 0, credits: 0, pause: 0 };
  #device: Device = 'keyboard';
  #pauseLabel = '';

  constructor(container: HTMLElement, stages: StageSummary[], settings: Settings, gamepad: Gamepad, actions: MenuActions) {
    this.#root = document.createElement('div');
    this.#root.className = 'menus';
    this.#root.hidden = true;
    container.append(this.#root);
    this.#stages = stages;
    this.#settings = settings;
    this.#gamepad = gamepad;
    this.#actions = actions;
    // Mouse: hovering a row focuses it, clicking activates it.
    this.#root.addEventListener('mousemove', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
      if (row && this.#screen && Number(row.dataset.i) !== this.#focus[this.#screen]) {
        this.#focus[this.#screen] = Number(row.dataset.i);
        this.#render();
      }
    });
    this.#root.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const step = target.closest<HTMLElement>('[data-step]');
      if (step) return this.#change(Number(step.dataset.step));
      if (target.closest('[data-back]')) return this.#back();
      if (target.closest('[data-i]')) this.#activate();
    });
  }

  get screen(): MenuScreen | null {
    return this.#screen;
  }

  /** Opens a screen, forgetting where it came from (for top-level openings). */
  open(screen: MenuScreen, focusStage?: string): void {
    this.#stack = [];
    this.#show(screen);
    if (focusStage) this.#focus.stages = Math.max(0, this.#stages.findIndex((s) => s.id === focusStage));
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
    if (device !== this.#device) {
      this.#device = device;
      this.#render();
    }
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
    this.#screen = screen;
    this.#root.hidden = false;
  }

  #go(screen: MenuScreen): void {
    if (this.#screen) this.#stack.push(this.#screen);
    this.#show(screen);
    this.#render();
  }

  #back(): void {
    const screen = this.#screen;
    if (screen === 'pause') return this.#actions.resume();
    const previous = this.#stack.pop();
    if (previous) {
      this.#show(previous);
      this.#render();
    } else if (screen !== 'main') this.open('main');
  }

  #count(): number {
    switch (this.#screen) {
      case 'main':
        return MAIN_ITEMS.length;
      case 'pause':
        return PAUSE_ITEMS.length;
      case 'stages':
        return this.#stages.length;
      case 'settings':
        return SETTING_ROWS.length;
      default:
        return 0;
    }
  }

  #setFocus(i: number): void {
    if (!this.#screen) return;
    this.#focus[this.#screen] = i;
    this.#render();
  }

  #activate(): void {
    const i = this.#screen ? this.#focus[this.#screen] : 0;
    switch (this.#screen) {
      case 'main': {
        const item = MAIN_ITEMS[i];
        if ('later' in item) return;
        if (item.id === 'stages') this.#go('stages');
        else if (item.id === 'settings') this.#go('settings');
        else if (item.id === 'credits') this.#go('credits');
        return;
      }
      case 'pause': {
        const id = PAUSE_ITEMS[i].id;
        if (id === 'resume') this.#actions.resume();
        else if (id === 'restart') this.#actions.restart();
        else if (id === 'settings') this.#go('settings');
        else this.#actions.quit();
        return;
      }
      case 'stages':
        this.#actions.drive(this.#stages[i].id);
        return;
      case 'settings':
        if (SETTING_ROWS[i].id === 'vibration') this.#change(1);
        else if (SETTING_ROWS[i].id === 'graphics') {
          // A turns the presets round (left/right step through them).
          this.#settings.graphics = GRAPHICS[(GRAPHICS.indexOf(this.#settings.graphics) + 1) % GRAPHICS.length];
          this.#actions.settingsChanged();
          this.#render();
        }
        return;
      default:
    }
  }

  /** Left/right on a setting. */
  #change(direction: number): void {
    if (this.#screen !== 'settings') return;
    const row = SETTING_ROWS[this.#focus.settings];
    const s = this.#settings;
    if (row.id === 'vibration') s.vibration = !s.vibration;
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
    const items = list.map((p) => {
      const text = p.pad === 'dir' ? '◂▸' : p.pad.toUpperCase();
      const badge = this.#device === 'gamepad' ? `<span class="pad pad-${p.pad}">${text}</span>` : `<span class="key">${p.key}</span>`;
      return `<span class="prompt"${p.back ? ' data-back' : ''}>${badge}${p.label}</span>`;
    });
    return `<div class="prompts">${items.join('')}</div>`;
  }

  #render(): void {
    const screen = this.#screen;
    if (!screen) return;
    this.#root.className = `menus menus-${screen}`;
    if (screen === 'main' || screen === 'pause') this.#root.innerHTML = this.#sidebar(screen);
    else if (screen === 'stages') this.#root.innerHTML = this.#stageSelect();
    else if (screen === 'settings') this.#root.innerHTML = this.#settingsScreen();
    else this.#root.innerHTML = this.#credits();
  }

  #sidebar(screen: 'main' | 'pause'): string {
    const items = screen === 'main' ? MAIN_ITEMS : PAUSE_ITEMS;
    const focus = this.#focus[screen];
    const head =
      screen === 'main'
        ? `<div class="logo">LOR<b>SPEED</b></div><div class="lbl">Arcade rally</div>`
        : `<div class="title">Paused</div><div class="lbl">${this.#pauseLabel}</div>`;
    const rows = items
      .map((item, i) => {
        const later = 'later' in item;
        return `<div class="item${i === focus ? ' focus' : ''}${later ? ' later' : ''}" data-i="${i}">
          <div class="label">${item.label}${later ? '<span class="soon">LATER</span>' : ''}</div><div class="note">${item.note}</div></div>`;
      })
      .join('');
    const prompts = screen === 'main' ? [SELECT] : [SELECT, { ...BACK, label: 'Resume' }];
    return `<div class="sidebar"><div class="head">${head}</div>${rows}<div class="foot">${this.#prompts(prompts)}</div></div>`;
  }

  #stageSelect(): string {
    const focus = this.#focus.stages;
    const list = this.#stages
      .map((s, i) => {
        const best = loadBest(s.id);
        return `<div class="card${i === focus ? ' focus' : ''}" data-i="${i}">
          <div class="mini">${roadMap(s, 70, 54, 6)}</div>
          <div><div class="name">${s.name}</div><div class="note">${(s.length / 1000).toFixed(1)} km · ${best ? `best ${formatTime(best.time)}` : 'not driven yet'}</div></div></div>`;
      })
      .join('');
    const s = this.#stages[focus];
    const best = loadBest(s.id);
    const facts = [
      ['Length', `${(s.length / 1000).toFixed(1)} km`],
      ['Climbs', `${s.climb} m`],
      ['Checkpoints', `${s.checkpoints} + finish`],
      ['Your best', best ? `<span class="num">${formatTime(best.time)}</span>` : '—'],
    ]
      .map(([a, b]) => `<div class="row"><span>${a}</span><b>${b}</b></div>`)
      .join('');
    return `${this.#header(s.region, 'Stages')}
      <div class="list">${list}</div>
      <div class="detail panel"><div class="map">${roadMap(s, 420, 400, 24)}</div>
        <div class="facts"><div class="lbl">Stage ${focus + 1}</div><div class="title">${s.name}</div>${facts}</div></div>
      <div class="foot">${this.#prompts([{ ...SELECT, label: 'Drive' }, BACK])}</div>`;
  }

  #settingsScreen(): string {
    const focus = this.#focus.settings;
    const s = this.#settings;
    const canVibrate = this.#gamepad.canVibrate;
    const rows = SETTING_ROWS.map((row, i) => {
      let value: string;
      let fill = 0;
      if (row.id === 'vibration') value = s.vibration ? 'On' : 'Off';
      else if (row.id === 'graphics') {
        value = s.graphics[0].toUpperCase() + s.graphics.slice(1);
        fill = GRAPHICS.indexOf(s.graphics) / (GRAPHICS.length - 1);
      }
      else {
        const r = SETTING_RANGES[row.id];
        value = row.id === 'steering' ? String(s.steering) : `${s[row.id]} %`;
        fill = (s[row.id] - r.min) / (r.max - r.min);
      }
      const bar = row.id === 'vibration' ? '' : `<div class="bar"><div style="width:${(fill * 100).toFixed(0)}%"></div></div>`;
      return `<div class="setting${i === focus ? ' focus' : ''}" data-i="${i}">
        <div class="label">${row.label}</div>
        <div class="value"><span class="arrow" data-step="-1">‹</span><span class="v">${value}</span><span class="arrow" data-step="1">›</span></div>${bar}</div>`;
    }).join('');
    const row = SETTING_ROWS[focus];
    let extra = '';
    if (row.id === 'vibration' && !canVibrate) extra = `<div class="warn">${this.#gamepad.connected ? 'This browser can’t make the controller vibrate.' : 'No controller connected.'}</div>`;
    if (row.id === 'deadZone' || row.id === 'steering') {
      extra = `<div class="stick"><div class="zone" style="width:${s.deadZone * 2}%;height:${s.deadZone * 2}%"></div><div class="dot"></div></div>
        <div class="note">Move the left stick: the dot is the stick, the inner circle the dead zone.</div>`;
    }
    return `${this.#header('', 'Settings')}
      <div class="list settings-list">${rows}</div>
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
    const rows = CREDITS.map((c) => `<div class="row"><div><div class="what">${c.what}</div><div class="note">${c.who}</div></div><span>${c.licence}</span></div>`).join('');
    return `${this.#header('', 'Credits')}
      <div class="credits panel">${rows}</div>
      <div class="foot">${this.#prompts([BACK])}</div>`;
  }

  #header(small: string, big: string): string {
    return `<div class="shade"></div><div class="header"><div class="lbl">${small}</div><div class="title">${big}</div></div>`;
  }
}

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

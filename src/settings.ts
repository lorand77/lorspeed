/**
 * Player settings, kept in the browser (localStorage). Read once at start; the settings screen
 * changes them and saves.
 */

import type { TouchSteering } from './input/touch.ts';
import { type PaintId, PAINTS, STRIPES, type StripeColour, type StripesId } from './render/paints.ts';
import type { QualityName } from './render/quality.ts';

export const GRAPHICS: QualityName[] = ['low', 'medium', 'high', 'ultra'];

export type Gearbox = 'automatic' | 'manual';
/** Whose ghost to race: one's own best (the #1 while there is none), the #1, or nobody's. */
export const GHOSTS = ['best', 'top', 'off'] as const;
export type GhostChoice = (typeof GHOSTS)[number];
/** The racing line on the road: none, only where to brake, or all of it (in and before bends). */
export const LINES = ['off', 'braking', 'full'] as const;
export type LineChoice = (typeof LINES)[number];

export type Settings = {
  /** The car's colour (src/render/paints.ts). */
  paint: PaintId;
  /** Its racing stripes, and their colour. */
  stripes: StripesId;
  stripeColour: StripeColour;
  /** Graphics preset (src/render/quality.ts). */
  graphics: QualityName;
  /** Controller vibration (Chrome and Edge only). */
  vibration: boolean;
  /** The minimap while driving (src/ui/minimap.ts). */
  minimap: boolean;
  ghost: GhostChoice;
  racingLine: LineChoice;
  /** Who changes gear; counts from the next start. The leaderboards show it. */
  gearbox: Gearbox;
  /** Steering on a phone or tablet: by tilting it, or with a slider under the left thumb. */
  touchSteering: TouchSteering;
  /** On a phone or tablet the car drives by itself; braking lets go of the gas. */
  autoGas: boolean;
  /** Steering sensitivity, 1–10: higher turns more for small movements. 5 is the default. */
  steering: number;
  /** Stick dead zone, % of the stick's travel that counts as centre. */
  deadZone: number;
  /** Sound volume, everything together, %. */
  volume: number;
  /** Music volume within that, %; 0 = no music. */
  music: number;
};

export const DEFAULT_SETTINGS: Settings = { paint: 'blue', stripes: 'none', stripeColour: 'match', graphics: 'medium', vibration: true, minimap: true, ghost: 'best', racingLine: 'off', gearbox: 'automatic', touchSteering: 'tilt', autoGas: false, steering: 5, deadZone: 12, volume: 80, music: 70 };

/** Allowed ranges, used by the settings screen and when reading saved values. */
export const SETTING_RANGES = {
  steering: { min: 1, max: 10, step: 1 },
  deadZone: { min: 2, max: 30, step: 2 },
  volume: { min: 0, max: 100, step: 10 },
  music: { min: 0, max: 100, step: 10 },
} as const;

const KEY = 'lorspeed.settings';

/** `graphics`: the preset when none is saved yet (src/render/quality.ts, startingPreset). */
export function loadSettings(graphics: QualityName = DEFAULT_SETTINGS.graphics): Settings {
  const settings = { ...DEFAULT_SETTINGS, graphics };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    for (const key of ['vibration', 'minimap', 'autoGas'] as const) {
      const v = saved[key];
      if (typeof v === 'boolean') settings[key] = v;
    }
    if (saved.gearbox === 'manual') settings.gearbox = 'manual';
    if (saved.touchSteering === 'slider') settings.touchSteering = 'slider';
    const ghost = GHOSTS.find((g) => g === saved.ghost);
    if (ghost) settings.ghost = ghost;
    const line = LINES.find((l) => l === saved.racingLine);
    if (line) settings.racingLine = line;
    const paint = PAINTS.find((p) => p.id === saved.paint);
    if (paint) settings.paint = paint.id;
    const stripes = STRIPES.find((s) => s.id === saved.stripes);
    if (stripes) settings.stripes = stripes.id;
    const stripeColour = PAINTS.find((p) => p.id === saved.stripeColour);
    if (stripeColour) settings.stripeColour = stripeColour.id;
    const graphics = GRAPHICS.find((g) => g === saved.graphics);
    if (graphics) settings.graphics = graphics;
    for (const key of ['steering', 'deadZone', 'volume', 'music'] as const) {
      const v = saved[key];
      const r = SETTING_RANGES[key];
      if (typeof v === 'number' && v >= r.min && v <= r.max) settings[key] = v;
    }
  } catch {
    // Unreadable: defaults.
  }
  return settings;
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(settings));
}

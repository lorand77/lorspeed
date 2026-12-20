/**
 * Player settings, kept in the browser (localStorage). Read once at start; the settings screen
 * changes them and saves.
 */

export type Settings = {
  /** Controller vibration (Chrome and Edge only). */
  vibration: boolean;
  /** Steering sensitivity, 1–10: higher turns more for small stick movements. 5 is the default. */
  steering: number;
  /** Stick dead zone, % of the stick's travel that counts as centre. */
  deadZone: number;
  /** Sound volume, %. */
  volume: number;
};

export const DEFAULT_SETTINGS: Settings = { vibration: true, steering: 5, deadZone: 12, volume: 80 };

/** Allowed ranges, used by the settings screen and when reading saved values. */
export const SETTING_RANGES = {
  steering: { min: 1, max: 10, step: 1 },
  deadZone: { min: 2, max: 30, step: 2 },
  volume: { min: 0, max: 100, step: 10 },
} as const;

const KEY = 'lorspeed.settings';

export function loadSettings(): Settings {
  const settings = { ...DEFAULT_SETTINGS };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    if (typeof saved.vibration === 'boolean') settings.vibration = saved.vibration;
    for (const key of ['steering', 'deadZone', 'volume'] as const) {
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

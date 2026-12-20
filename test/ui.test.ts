import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatGap, formatTime } from '../src/ui/hud.ts';

test('times and gaps are shown as m:ss.cc and ±s.cc', () => {
  assert.equal(formatTime(0), '0:00.00');
  assert.equal(formatTime(84.37), '1:24.37');
  assert.equal(formatTime(134.999), '2:14.99'); // cut, never rounded up
  assert.equal(formatTime(600), '10:00.00');
  assert.equal(formatGap(-0.84), '−0.84');
  assert.equal(formatGap(1.2), '+1.20');
});

test('settings: saved values are kept, broken or out-of-range ones fall back to the defaults', async () => {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
  });
  const { loadSettings, saveSettings, DEFAULT_SETTINGS } = await import('../src/settings.ts');
  assert.deepEqual(loadSettings(), DEFAULT_SETTINGS);
  saveSettings({ graphics: 'high', vibration: false, steering: 8, deadZone: 20, volume: 50 });
  assert.deepEqual(loadSettings(), { graphics: 'high', vibration: false, steering: 8, deadZone: 20, volume: 50 });
  store.set('lorspeed.settings', JSON.stringify({ graphics: 'ultra', vibration: 'yes', steering: 99, deadZone: 4, volume: -1 }));
  assert.deepEqual(loadSettings(), { ...DEFAULT_SETTINGS, deadZone: 4 });
  store.set('lorspeed.settings', 'not json');
  assert.deepEqual(loadSettings(), DEFAULT_SETTINGS);
});

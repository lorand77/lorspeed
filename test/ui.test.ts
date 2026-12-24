import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatGap, formatTime } from '../src/ui/hud.ts';
import { toMap } from '../src/ui/minimap.ts';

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
  saveSettings({ graphics: 'high', vibration: false, minimap: false, steering: 8, deadZone: 20, volume: 50 });
  assert.deepEqual(loadSettings(), { graphics: 'high', vibration: false, minimap: false, steering: 8, deadZone: 20, volume: 50 });
  store.set('lorspeed.settings', JSON.stringify({ graphics: 'extreme', vibration: 'yes', minimap: 1, steering: 99, deadZone: 4, volume: -1 }));
  assert.deepEqual(loadSettings(), { ...DEFAULT_SETTINGS, deadZone: 4 });
  store.set('lorspeed.settings', 'not json');
  assert.deepEqual(loadSettings(), DEFAULT_SETTINGS);
});

test('the Xbox starts on Low graphics, other devices on Medium; a saved choice wins', async () => {
  const { startingPreset } = await import('../src/render/quality.ts');
  assert.equal(startingPreset('ANGLE (Microsoft, SraKmd_arden (0x0000D000) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'low'); // Series S, measured
  assert.equal(startingPreset('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'medium');
  assert.equal(startingPreset('Apple GPU'), 'medium');
  assert.equal(startingPreset(''), 'medium');
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
  });
  const { loadSettings, saveSettings, DEFAULT_SETTINGS } = await import('../src/settings.ts');
  assert.equal(loadSettings('low').graphics, 'low');
  saveSettings({ ...DEFAULT_SETTINGS, graphics: 'medium' });
  assert.equal(loadSettings('low').graphics, 'medium');
});

test('the minimap: ahead is up and the right-hand side is on the right, whichever way the road goes', () => {
  // The four compass directions; right of (dx, dz) is (-dz, dx), as Stage.project has it.
  for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const [aheadRight, aheadDown] = toMap(100 * dx, 100 * dz, dx, dz);
    assert.ok(Math.abs(aheadRight) < 1e-9 && aheadDown < -50, `ahead of ${dx},${dz}`);
    const [right, down] = toMap(100 * -dz, 100 * dx, dx, dz);
    assert.ok(right > 50 && Math.abs(down) < 1e-9, `right of ${dx},${dz}`);
  }
});

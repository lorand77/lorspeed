import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOLD_AFTER_FINISH, HOLD_AFTER_GO, MUSIC_LEVEL, musicLevel } from '../src/audio/musicLevel.ts';
import { formatGap, formatTime } from '../src/ui/hud.ts';
import { toMap } from '../src/ui/minimap.ts';
import { PAINTS, STRIPES, stripePaintOf } from '../src/render/paints.ts';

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
  saveSettings({ paint: 'sand', stripes: 'offset', stripeColour: 'red', graphics: 'high', vibration: false, minimap: false, ghost: 'top', racingLine: true, steeringDot: true, gearbox: 'manual', touchSteering: 'slider', autoGas: true, steering: 8, deadZone: 20, volume: 50, music: 0 });
  assert.deepEqual(loadSettings(), { paint: 'sand', stripes: 'offset', stripeColour: 'red', graphics: 'high', vibration: false, minimap: false, ghost: 'top', racingLine: true, steeringDot: true, gearbox: 'manual', touchSteering: 'slider', autoGas: true, steering: 8, deadZone: 20, volume: 50, music: 0 });
  store.set('lorspeed.settings', JSON.stringify({ paint: 'rainbow', stripes: 'zebra', stripeColour: 'pink', graphics: 'extreme', vibration: 'yes', minimap: 1, ghost: 'casper', racingLine: 'on', steeringDot: 1, gearbox: 'cvt', touchSteering: 'joystick', autoGas: 1, steering: 99, deadZone: 4, volume: -1, music: 101 }));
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

test('the music swells at the start and the finish and is quiet on the road', () => {
  const { swell, menu, road } = MUSIC_LEVEL;
  const at = (phase: 'countdown' | 'running' | 'finished', sinceGo: number, toFinish: number, sinceFinish = 0) =>
    musicLevel({ driving: true, run: { phase, sinceGo, toFinish, sinceFinish } });
  assert.ok(road < menu && menu < swell);
  assert.equal(at('countdown', 0, 3000), swell);
  assert.equal(at('running', HOLD_AFTER_GO - 1, 2900), swell);
  assert.equal(at('running', 30, 2000), road);
  assert.ok(at('running', 90, 100) > road && at('running', 90, 100) < swell); // the last metres
  assert.equal(at('finished', 95, -5), swell);
  assert.equal(at('finished', 95, -5, HOLD_AFTER_FINISH + 1), menu);
  assert.equal(musicLevel({ driving: false, run: null }), menu);
  assert.equal(musicLevel({ driving: true, run: null }), road); // the test ground
});

test('the Controls screen: every button of every action is lit on the picture, and no other', async () => {
  const { helpPicture, helpRows } = await import('../src/ui/controlsHelp.ts');
  const phones = (['tilt', 'slider'] as const).flatMap((steering) => [false, true].map((autoGas) => ({ steering, autoGas })));
  for (const phone of phones) {
    for (const device of ['gamepad', 'keyboard', 'touch'] as const) {
      for (const row of helpRows(device, phone)) {
        const lit = helpPicture(device, row, phone).split('class="part lit"').length - 1;
        assert.equal(lit, row.parts.length + (row.or?.length ?? 0), `${device}, ${row.label}, ${JSON.stringify(phone)}`);
      }
    }
  }
});

test('stripes: the recommended colour is one of the paints, never the car\'s own, and follows the paint', () => {
  for (const p of PAINTS) {
    assert.notEqual(p.stripes, p.id);
    assert.equal(stripePaintOf(p.id, 'match').id, p.stripes);
    assert.equal(stripePaintOf(p.id, 'red').id, 'red');
  }
  // The shader has room for two bands.
  for (const s of STRIPES) assert.ok(s.bands.length <= 2 && s.bands.every(([from, to]) => from < to));
});

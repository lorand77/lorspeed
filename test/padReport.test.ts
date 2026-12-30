import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PadReport, type PadState } from '../src/input/padReport.ts';

const wheel = (axes: number[], pressed: number[] = []): PadState => ({
  index: 0,
  id: 'Test wheel (Vendor: 046d Product: c262)',
  mapping: '',
  axes,
  buttons: Array.from({ length: 11 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
});

test('pad report: movements and presses are listed in the order they happened', () => {
  const report = new PadReport();
  const rest = [0, 1, 1];
  report.read([wheel(rest)]);
  for (const x of [-0.2, -0.4, -0.6, -0.3, 0]) report.read([wheel([x, 1, 1])]);
  for (const y of [0.5, 0, -1, -0.5, 1]) report.read([null, wheel([0.01, y, 1])]);
  report.read([wheel(rest, [4])]); // held for two frames: one press
  report.read([wheel(rest, [4])]);
  report.read([wheel(rest)]);
  const text = report.text([wheel(rest)]);
  assert.match(text, /Vendor: 046d Product: c262/);
  assert.match(text, /layout: unknown · 3 axes · 11 buttons/);
  assert.match(text, /buttons held: none/);
  assert.equal(
    text.split('\n').at(-1)!.trim(),
    'axis 0: 0.0 → -0.6 · axis 0: -0.6 → 0.0 · axis 1: 1.0 → -1.0 · axis 1: -1.0 → 1.0 · button 4',
  );
});

test('pad report: a pedal that trembles at rest is not noted, and the list stays short', () => {
  const report = new PadReport();
  for (let i = 0; i < 100; i++) report.read([wheel([i % 2 ? 0.02 : -0.02])]);
  assert.match(report.text([wheel([0])]), /nothing yet$/);
  for (let i = 0; i < 100; i++) report.read([wheel([0], i % 2 ? [3] : [])]);
  assert.equal(report.text([wheel([0])]).match(/button 3/g)!.length, 32);
  assert.equal(report.text([null]), '');
});

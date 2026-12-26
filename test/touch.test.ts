import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shapeSteering, tiltAngle, tiltForFullLock, tiltSteer } from '../src/input/touchSteering.ts';

const near = (a: number, b: number, within = 0.01) => assert.ok(Math.abs(a - b) <= within, `${a} is not ${b}`);

test('tilt: level is 0 however far the phone leans back, on either side', () => {
  // On its left side (90): upright gamma is −90, leaning back towards flat it goes to 0.
  for (const gamma of [-89, -60, -30, 0]) near(tiltAngle(0, gamma, 90), 0);
  for (const gamma of [89, 60, 30, 0]) near(tiltAngle(0, gamma, 270), 0);
  for (const beta of [0, 45, 90]) near(tiltAngle(beta, 0, 0), 0); // a tablet, or a phone held upright
});

test('tilt: turning the phone like a wheel to the right is positive, the same both ways round', () => {
  // Flat on a table, picture on its left side: its right edge is the phone's bottom edge.
  near(tiltAngle(20, 0, 90), 20);
  near(tiltAngle(-20, 0, 90), -20);
  near(tiltAngle(-20, 0, 270), 20);
  near(tiltAngle(-20, 0, -90), 20); // window.orientation says −90 for 270
  near(tiltAngle(0, 20, 0), 20);
});

test('tilt: the angle is right for a phone held up in the hands too', () => {
  // A phone standing on its long edge, leaning back 45°, then turned right by `turn`: build the
  // "up" direction it feels, find beta and gamma for it, and get `turn` back.
  const rad = Math.PI / 180;
  for (const turn of [-40, -10, 10, 25, 40]) {
    const right = -Math.sin(turn * rad);
    const up = Math.cos(turn * rad) * Math.cos(45 * rad);
    const out = Math.cos(turn * rad) * Math.sin(45 * rad);
    const [x, y, z] = [up, -right, out]; // the picture's up is the phone's right edge
    const beta = Math.asin(y) / rad;
    const gamma = Math.atan2(-x, z) / rad;
    near(tiltAngle(beta, gamma, 90), turn);
  }
});

test('tilt steering: a still hand is straight, full lock by sensitivity, never beyond', () => {
  near(tiltSteer(1, 5), 0, 0);
  near(tiltSteer(-1, 5), 0, 0);
  assert.equal(tiltForFullLock(5), 25);
  near(tiltSteer(25, 5), 1);
  near(tiltSteer(-60, 5), -1);
  assert.ok(tiltSteer(12, 5) > 0.4 && tiltSteer(12, 5) < 0.5);
  assert.ok(tiltSteer(12, 8) > tiltSteer(12, 3));
  for (let s = 1; s <= 10; s++) assert.ok(tiltForFullLock(s) >= 10);
});

test('the slider and the stick share a curve: fine near the centre, full at the end', () => {
  assert.equal(shapeSteering(0, 5), 0);
  near(shapeSteering(1, 5), 1);
  near(shapeSteering(-1, 1), -1);
  near(shapeSteering(0.5, 5), 0.5 * (0.45 + 0.55 * 0.5));
  assert.ok(shapeSteering(0.3, 9) > shapeSteering(0.3, 3));
});

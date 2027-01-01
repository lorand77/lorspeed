/**
 * What a recorded drive (ghost.ts) shows of how somebody drove, for the achievements: the top speed,
 * the longest slide, whether all wheels stayed on the asphalt, and which way the car faced at the finish.
 */
import { Quaternion, Vector3 } from 'three';
import type { Ghost } from './ghost.ts';
import { CAR } from './tuning.ts';

/** A stage's road: centre points (x, y, z …) `spacing` apart, and how wide the asphalt is, m. */
export type RoadFacts = { points: readonly number[]; spacing: number; width: number };
export type DriveFeats = { topSpeedKmh: number; longestSlide: number; onAsphalt: boolean; backwards: boolean };

const STEP = 0.1;
/** Speeds are averages over this many steps: the places are rounded to the centimetre. */
const OVER = 5;
/** Two places a step apart can't be further than this, m (290 km/h): a reset in between. */
const JUMP = 8;
/** A slide: the car points at least this far (cosine) away from where it goes, but still forwards, and is faster than this, m/s. */
const SLIDE = Math.cos(Math.PI / 6);
const SPIN = Math.cos((2 * Math.PI) / 3);
const SLIDE_SPEED = 40 / 3.6;
/** A wheel this far over the edge still counts as on the asphalt, m (rounding, and the painted edge). */
const EDGE = 0.1;
/** How many road points to look at on either side of the last one. */
const REACH = 40;

export function driveFeats(ghost: Ghost, time: number, road: RoadFacts): DriveFeats {
  const count = Math.floor(time / STEP) + 1;
  const places: Vector3[] = [];
  const turns: Quaternion[] = [];
  for (let i = 0; i < count; i++) {
    const pose = { position: new Vector3(), rotation: new Quaternion() };
    ghost.at(i * STEP + 1e-6, pose);
    places.push(pose.position);
    turns.push(pose.rotation);
  }
  const jumped = places.map((p, i) => i > 0 && p.distanceTo(places[i - 1]) > JUMP);
  const forward = new Vector3();
  const facing = (i: number) => forward.set(1, 0, 0).applyQuaternion(turns[i]);

  let topSpeed = 0;
  for (let i = OVER; i < count; i++) {
    if (!jumped.slice(i - OVER + 1, i + 1).includes(true)) topSpeed = Math.max(topSpeed, places[i].distanceTo(places[i - OVER]) / (OVER * STEP));
  }

  let slide = 0;
  let longest = 0;
  const way = new Vector3();
  for (let i = 1; i < count - 1; i++) {
    way.subVectors(places[i + 1], places[i - 1]).setY(0);
    const speed = way.length() / (2 * STEP);
    const along = facing(i).setY(0).normalize().dot(way.normalize());
    slide = !jumped[i] && !jumped[i + 1] && speed > SLIDE_SPEED && along < SLIDE && along > SPIN ? slide + STEP : 0;
    longest = Math.max(longest, slide);
  }

  const { points, width } = road;
  const last = points.length / 3 - 2;
  /** The road segment nearest to a point (looking around `near`, or everywhere), and how far its centre line is. */
  const nearest = (x: number, z: number, near: number): { index: number; distance: number } => {
    let index = 0;
    let distance = Infinity;
    for (let j = near < 0 ? 0 : Math.max(0, near - REACH); j <= (near < 0 ? last : Math.min(last, near + REACH)); j++) {
      const ax = points[j * 3];
      const az = points[j * 3 + 2];
      const dx = points[j * 3 + 3] - ax;
      const dz = points[j * 3 + 5] - az;
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const d = Math.hypot(x - ax - dx * u, z - az - dz * u);
      if (d < distance) [index, distance] = [j, d];
    }
    return { index, distance };
  };
  let onAsphalt = !jumped.includes(true);
  let here = -1;
  const wheel = new Vector3();
  for (let i = 0; i < count && onAsphalt; i++) {
    here = nearest(places[i].x, places[i].z, here).index;
    for (const w of CAR.wheels) {
      wheel.set(w.x, 0, w.z).applyQuaternion(turns[i]).add(places[i]);
      if (nearest(wheel.x, wheel.z, here).distance > width / 2 + EDGE) onAsphalt = false;
    }
  }

  const end = nearest(places[count - 1].x, places[count - 1].z, -1).index;
  const f = facing(count - 1);
  const dx = points[end * 3 + 3] - points[end * 3];
  const dz = points[end * 3 + 5] - points[end * 3 + 2];
  // More than 120° away from the road's direction.
  const backwards = f.x * dx + f.z * dz < SPIN * Math.hypot(dx, dz);

  return { topSpeedKmh: topSpeed * 3.6, longestSlide: longest, onAsphalt, backwards };
}

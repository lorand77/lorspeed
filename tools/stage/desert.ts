/**
 * Places Monument Valley's buttes: a big one with its thumb ahead on the left and another on the
 * right as the car starts, more passing by along the road, a last group past the finish, and
 * mesas on the horizon. None stands near the road, none touches another, and no butte's long
 * evening shadow falls on the road (the car would be lit by the sun inside it).
 *
 * The bushes are not stored: they aren't solid, and the drawing scatters them (src/render/desert.ts).
 */

import { Random } from '../../src/sim/random.ts';
import { BUTTE_KINDS, footOf, type Butte } from '../../src/sim/buttes.ts';
import { SUNS } from '../../src/sim/lands.ts';
import type { SceneryData } from '../../src/sim/scenery.ts';
import type { Stage } from '../../src/sim/stage.ts';
import { guardRails, r1, r3 } from './scenery.ts';

const BUTTES = {
  /** From a butte's foot to the road at least, m. */
  clear: 45,
  /** Beside the road: one about every so many metres, its foot up to `beyond` m further out than it must be. */
  every: 520,
  beyond: 420,
  /** Mesas and buttes far out: how many, and how far from the middle of the stage, m. */
  far: { count: 9, from: 2300, to: 4300 },
};
const SPIRE = BUTTE_KINDS.findIndex((k) => k.name === 'spire');
const MESA = BUTTE_KINDS.findIndex((k) => k.name === 'mesa');

export function placeDesert(stage: Stage, seed: number): SceneryData {
  const random = new Random(seed * 2654435761 + 97);
  const buttes: Butte[] = [];
  const sun = SUNS['monument-valley'];
  const flat = Math.hypot(sun.x, sun.z);
  const shade = { x: -sun.x / flat, z: -sun.z / flat, length: flat / sun.y }; // a shadow's way, and its length per metre of height

  const fits = (b: Butte, near: Butte | null) => {
    const foot = footOf(b);
    for (const o of buttes) if (o !== near && Math.hypot(o.x - b.x, o.z - b.z) < (footOf(o) + foot) * 0.95) return false;
    const wide = Math.max(b.rx, b.rz) * 1.15 + 15;
    const long = b.height * shade.length;
    for (let i = 0; i < stage.road.length; i += 4) {
      const dx = stage.road[i].x - b.x;
      const dz = stage.road[i].z - b.z;
      if (Math.hypot(dx, dz) < foot + BUTTES.clear) return false;
      const along = Math.min(long, Math.max(0, dx * shade.x + dz * shade.z));
      if (Math.hypot(dx - shade.x * along, dz - shade.z * along) < wide) return false;
    }
    return true;
  };
  const make = (x: number, z: number, kind: number, rx: number, rz: number, height: number): Butte => {
    const turn = random.range(0, 2 * Math.PI);
    return { x: r1(x), z: r1(z), dx: r3(Math.cos(turn)), dz: r3(Math.sin(turn)), rx: r1(rx), rz: r1(rz), height: r1(height), kind, seed: random.int(1, 999) };
  };
  const butte = (x: number, z: number) => make(x, z, 0, random.range(85, 125), random.range(65, 90), random.range(215, 285));
  const mesa = (x: number, z: number) => make(x, z, MESA, random.range(230, 420), random.range(130, 190), random.range(200, 270));
  /** A thumb: a spire standing at a butte's shoulder. */
  const thumb = (b: Butte) => {
    for (let tries = 0; tries < 12; tries++) {
      const a = random.range(0, 2 * Math.PI);
      const r = Math.max(b.rx, b.rz) * random.range(1.35, 1.6);
      const t = make(b.x + Math.cos(a) * r, b.z + Math.sin(a) * r, SPIRE, random.range(20, 27), random.range(17, 23), b.height * random.range(0.72, 0.84));
      if (fits(t, b)) return void buttes.push(t);
    }
  };
  /**
   * Puts one at `ahead` m from the road's point `s`, in the road's direction there, and `side` m
   * to its right (left: negative); further out, step by step, until it fits.
   */
  const put = (kind: typeof butte, s: number, ahead: number, side: number, withThumb = false): boolean => {
    const { position, direction } = stage.at(s);
    for (let out = Math.abs(side); out < Math.abs(side) + 700; out += 35) {
      const k = Math.sign(side) * out;
      const b = kind(position.x + direction.x * ahead - direction.z * k, position.z + direction.z * ahead + direction.x * k);
      if (!fits(b, null)) continue;
      buttes.push(b);
      if (withThumb) thumb(b);
      return true;
    }
    return false;
  };

  // The view from the start, and the one ahead at the finish.
  const length = stage.length;
  put(butte, 40, 1050, -330, true);
  put(butte, 40, 1700, 300, true);
  put(mesa, 40, 1500, 1000);
  put(butte, length - 50, 1000, -300, true);
  put(butte, length - 50, 1350, 330, true);
  put(mesa, length - 50, 2300, 200);
  // Three spires in a row, somewhere along the way.
  const trio = random.range(0.4, 0.75) * length;
  const at = stage.at(trio);
  const out = random.range(420, 700) * (random.next() < 0.5 ? -1 : 1);
  for (let k = 0; k < 3; k++) {
    const x = at.position.x + at.direction.x * (900 + k * 85) - at.direction.z * out;
    const z = at.position.z + at.direction.z * (900 + k * 85) + at.direction.x * out;
    const b = make(x, z, SPIRE, 29 - k * 4, 25 - k * 2, 225 - k * 38);
    if (fits(b, buttes.at(-1)!)) buttes.push(b);
  }
  // Along the road.
  for (let s = 900; s < length - 300; s += BUTTES.every) {
    const side = random.next() < 0.5 ? -1 : 1;
    put(random.next() < 0.25 ? mesa : butte, s, random.range(0, 200), side * random.range(300, 300 + BUTTES.beyond), random.next() < 0.4);
  }
  // On the horizon.
  const middle = stage.at(length / 2).position;
  for (let n = 0, tries = 0; n < BUTTES.far.count && tries < 200; tries++) {
    const a = random.range(0, 2 * Math.PI);
    const r = random.range(BUTTES.far.from, BUTTES.far.to);
    const x = middle.x + Math.cos(a) * r;
    const z = middle.z + Math.sin(a) * r;
    const b = random.next() < 0.6 ? make(x, z, MESA, random.range(400, 750), random.range(200, 300), random.range(240, 340)) : butte(x, z);
    if (!fits(b, null)) continue;
    buttes.push(b);
    n++;
  }

  return {
    fields: { x0: 0, z0: 0, size: 1, nx: 0, nz: 0, cells: [] },
    cypresses: [],
    olives: [],
    vines: [],
    buildings: [],
    walls: [],
    rails: guardRails(stage).rails,
    buttes: buttes.flatMap((b) => [b.x, b.z, b.dx, b.dz, b.rx, b.rz, b.height, b.kind, b.seed]),
  };
}

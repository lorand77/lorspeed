import type { Stage } from '../sim/stage.ts';

/**
 * The minimap (look.md, option B): a round map at the bottom left with the car near its lower
 * edge and the road ahead pointing up. Drawn on a small 2D canvas over the game, every frame.
 *
 * "Up" is the road's direction where the car is, not the car's own: when the car spins, the arrow
 * turns and the map stays calm.
 */

/** The map's width and height in its own units; on the page, px (style.css shrinks it on small screens). */
const SIZE = 176;
/** Map units per metre: about 200 m of road ahead (7 s at 100 km/h) and 85 m behind. */
const SCALE = 0.62;
/** Where the car is on the map. */
const CAR_X = SIZE / 2;
const CAR_Y = SIZE * 0.7;
/** How much road is drawn behind and ahead of the car, m along the road (more than fits: it bends). */
const BEHIND = 160;
const AHEAD = 420;
/** Every how many road points one is drawn (the points are 2 m apart). */
const EVERY = 2;
/** How fast the map turns after the road, 1/s: quick enough for a hairpin, but not jumpy. */
const TURN_RATE = 10;

const INK = 'rgba(12, 16, 22, 0.85)';
const ACCENT = '#ffb020';
const GHOST = '#9fd8ff';

/**
 * From metres in the world (x, z away from the car) to map units (right, down) away from it, when
 * the unit direction (dirX, dirZ) points up. Right of it is (−dirZ, dirX), as in Stage.project.
 */
export function toMap(x: number, z: number, dirX: number, dirZ: number): [right: number, down: number] {
  return [(x * -dirZ + z * dirX) * SCALE, -(x * dirX + z * dirZ) * SCALE];
}

export class Minimap {
  readonly element: HTMLCanvasElement;
  readonly #ctx: CanvasRenderingContext2D;
  /** The direction that points up now; follows the road's. Zero: take the road's at once. */
  #upX = 0;
  #upZ = 0;

  constructor() {
    this.element = document.createElement('canvas');
    this.element.className = 'panel hud-map';
    this.element.hidden = true;
    this.#ctx = this.element.getContext('2d')!;
  }

  /** A new run: the map doesn't turn from where the last one ended. */
  reset(): void {
    this.#upX = this.#upZ = 0;
  }

  /** The car at (x, z), facing (faceX, faceZ), `progress` m along the road; `dt` s since the last frame; the ghost, if any. */
  draw(stage: Stage, progress: number, x: number, z: number, faceX: number, faceZ: number, dt: number, ghost: { x: number; z: number } | null = null): void {
    const ctx = this.#ctx;
    // Sharp on dense screens; checked here, as moving the window to another screen changes it.
    const pixels = Math.round(SIZE * Math.min(2, window.devicePixelRatio));
    if (this.element.width !== pixels) this.element.width = this.element.height = pixels;
    ctx.setTransform(pixels / SIZE, 0, 0, pixels / SIZE, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.lineJoin = 'round';

    const road = stage.at(progress).direction;
    const k = this.#upX === 0 && this.#upZ === 0 ? 1 : 1 - Math.exp(-TURN_RATE * dt);
    this.#upX += (road.x - this.#upX) * k;
    this.#upZ += (road.z - this.#upZ) * k;
    const length = Math.hypot(this.#upX, this.#upZ) || 1;
    const upX = this.#upX / length;
    const upZ = this.#upZ / length;

    const point = (i: number): [number, number] => {
      const [right, down] = toMap(stage.road[i].x - x, stage.road[i].z - z, upX, upZ);
      return [CAR_X + right, CAR_Y + down];
    };
    const { spacing } = stage.data.road;
    const last = stage.road.length - 1;
    const from = Math.max(0, Math.floor((progress - BEHIND) / spacing));
    const to = Math.min(last, Math.ceil((progress + AHEAD) / spacing));
    ctx.beginPath();
    // On multiples of EVERY, so the line's corners stay put on the road and don't shimmer.
    for (let i = from - (from % EVERY); i <= to; i += EVERY) ctx.lineTo(...point(i));
    ctx.lineCap = 'butt';
    ctx.lineWidth = 11;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#fff';
    ctx.stroke();

    // The checkpoints across the road; the finish is chequered.
    const { checkpoints } = stage.data;
    checkpoints.forEach((s, n) => {
      if (s < progress - BEHIND || s > progress + AHEAD) return;
      const i = Math.min(last, Math.round(s / spacing));
      const [px, py] = point(i);
      const along = stage.directions[i];
      const [ax, ay] = toMap(along.z, -along.x, upX, upZ);
      const finish = n === checkpoints.length - 1;
      const reach = (finish ? 12 : 9) / Math.hypot(ax, ay);
      const line = (width: number, colour: string) => {
        ctx.beginPath();
        ctx.moveTo(px - ax * reach, py - ay * reach);
        ctx.lineTo(px + ax * reach, py + ay * reach);
        ctx.lineWidth = width;
        ctx.strokeStyle = colour;
        ctx.stroke();
      };
      if (!finish) line(4, ACCENT);
      else {
        line(11, '#0c1016');
        line(8, '#fff');
        ctx.setLineDash([4, 4]);
        line(8, '#0c1016');
        ctx.setLineDash([]);
      }
    });

    // The ghost: a dot, under the car's arrow.
    if (ghost) {
      const [right, down] = toMap(ghost.x - x, ghost.z - z, upX, upZ);
      ctx.beginPath();
      ctx.arc(CAR_X + right, CAR_Y + down, 5.5, 0, 2 * Math.PI);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.fillStyle = GHOST;
      ctx.fill();
    }

    // The car: an arrow pointing where it faces.
    const [fx, fy] = toMap(faceX, faceZ, upX, upZ);
    ctx.translate(CAR_X, CAR_Y);
    ctx.rotate(Math.atan2(fx, -fy));
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fillStyle = ACCENT;
    ctx.fill();
  }
}

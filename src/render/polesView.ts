import * as THREE from 'three';
import { type Look, lookOf } from './looks.ts';
import { TICK_SECONDS } from '../sim/physics.ts';
import { POLES, type Knock, type Pole } from '../sim/roadside.ts';
import type { Stage } from '../sim/stage.ts';

/**
 * Draws the roadside posts and the checkpoints' flags, standing or knocked over. The simulation
 * only says which pole was hit, when and how fast (src/sim/roadside.ts); where the pole is on its
 * way through the air is worked out here from the time since then, with no physics engine. So a
 * pole costs nothing once it lies still, and looks the same at any frame rate.
 */

const GRAVITY = 9.81;
/** A pole's flight. Speeds in m/s, turns in half turns on top of the quarter turn that lays it flat. */
const FLIGHT = {
  post: { along: 1.05, aside: 3.5, upPerSpeed: 0.13, upMost: 4, turnsPerSpeed: 1 / 9, turnsMost: 4, twist: 1.2 },
  // A flag is long and light: it just falls over the way the car goes.
  flag: { along: 0.5, aside: 3, upPerSpeed: 0, upMost: 0, turnsPerSpeed: 0, turnsMost: 0, twist: 0 },
};
/** How quickly the flight along the ground dies down: a pole goes speed ÷ this far, m. */
const SLOWS = 1.8;
/** After this long a pole lies still, s. */
const SETTLED = 4;
/** m */
const FLAG_WIDTH = 1.05;

const UP = new THREE.Vector3(0, 1, 0);

export class PolesView {
  readonly root = new THREE.Group();
  readonly #stage: Stage;
  readonly #poles: readonly Pole[];
  /** Puts each pole (same order as the list) somewhere. */
  readonly #place: ((matrix: THREE.Matrix4) => void)[] = [];
  /** The list of knocks last drawn: a new one means a restart. */
  #knocks: readonly Knock[] = [];
  /** The poles that lie still. */
  readonly #still = new Set<number>();

  // Scratch objects, reused every frame.
  readonly #matrix = new THREE.Matrix4();
  readonly #travel = new THREE.Vector3();
  readonly #fall = new THREE.Vector3();
  readonly #across = new THREE.Vector3();
  readonly #axis = new THREE.Vector3();
  readonly #third = new THREE.Vector3();
  readonly #foot = new THREE.Vector3();

  constructor(stage: Stage, poles: readonly Pole[]) {
    this.#stage = stage;
    this.#poles = poles;
    this.#addPosts(poles.filter((p) => p.kind === 'post').length);
    this.#addFlags(poles.filter((p) => p.kind === 'flag').length);
    poles.forEach((_, i) => this.#stand(i));
  }

  /** Every frame: `ticks` is the simulation's tick count at the moment drawn (with a fraction). */
  update(knocks: readonly Knock[], ticks: number): void {
    if (knocks !== this.#knocks) {
      for (const k of this.#knocks) this.#stand(k.pole);
      this.#knocks = knocks;
      this.#still.clear();
    }
    if (this.#still.size === knocks.length) return;
    for (const k of knocks) {
      if (this.#still.has(k.pole)) continue;
      const t = Math.max(0, (ticks - k.tick) * TICK_SECONDS);
      this.#fly(k, Math.min(t, SETTLED));
      if (t >= SETTLED) this.#still.add(k.pole);
    }
  }

  #stand(i: number): void {
    const p = this.#poles[i];
    // Local x along the road, z to its right.
    this.#matrix.makeBasis(this.#third.set(p.dx, 0, p.dz), UP, this.#across.set(-p.dz, 0, p.dx)).setPosition(p.x, p.y, p.z);
    this.#place[i](this.#matrix);
  }

  /** Where a knocked pole is `t` seconds after the hit. */
  #fly(k: Knock, t: number): void {
    const p = this.#poles[k.pole];
    const flight = FLIGHT[p.kind];
    const { height, radius } = POLES[p.kind];
    const half = height / 2;
    const speed = Math.hypot(k.vx, k.vz);
    // The way the car went (a car standing still: the way the road goes).
    const travel = this.#travel.set(speed > 0.1 ? k.vx / speed : p.dx, 0, speed > 0.1 ? k.vz / speed : p.dz);

    // Over the ground: on with the car and out of its way, slowing down.
    const gone = (1 - Math.exp(-SLOWS * t)) / SLOWS;
    const along = flight.along * speed * gone;
    const aside = k.side * flight.aside * Math.min(1, speed / 8) * gone;
    const x = p.x + travel.x * along - travel.z * aside;
    const z = p.z + travel.z * along + travel.x * aside;

    // Up, and down again; it turns in the air so that it lands lying flat.
    const up = Math.min(flight.upMost, flight.upPerSpeed * speed);
    const airTime = (up + Math.sqrt(up * up + 2 * GRAVITY * half)) / GRAVITY;
    const turns = Math.min(flight.turnsMost, Math.floor(speed * flight.turnsPerSpeed));
    const angle = (0.5 + turns) * Math.PI * Math.min(1, t / airTime);
    const upright = Math.cos(angle);
    const lying = Math.sin(angle);

    // Which way it falls. A flag falls along the road, so its cloth ends up flat on the ground;
    // posts land each at their own angle.
    const fall = this.#fall;
    const across = this.#across;
    if (p.kind === 'flag') {
      const way = travel.x * p.dx + travel.z * p.dz < 0 ? -1 : 1;
      fall.set(p.dx * way, 0, p.dz * way);
      across.set(-p.dz, 0, p.dx);
    } else {
      fall.copy(travel).applyAxisAngle(UP, flight.twist * (((k.pole * 37) % 100) / 100 - 0.5));
      across.set(-fall.z, 0, fall.x);
    }
    // Lying, it follows the ground's slope.
    const slopeAlong = (this.#ground(x + fall.x * half, z + fall.z * half) - this.#ground(x - fall.x * half, z - fall.z * half)) / height;
    const slopeAcross = (this.#ground(x + across.x, z + across.z) - this.#ground(x - across.x, z - across.z)) / 2;
    fall.y = slopeAlong;
    fall.normalize();
    across.y = slopeAcross * Math.abs(lying);

    const axis = this.#axis.set(0, upright, 0).addScaledVector(fall, lying).normalize();
    const third = this.#third.crossVectors(axis, across).normalize();
    across.crossVectors(third, axis);

    // Its middle: a throw, but never lower than lets it touch the ground.
    const lowest = this.#ground(x, z) + radius + half * Math.abs(upright);
    const y = Math.max(lowest, p.y + half + up * t - (GRAVITY / 2) * t * t);
    const foot = this.#foot.set(x, y, z).addScaledVector(axis, -half);
    this.#place[k.pole](this.#matrix.makeBasis(third, axis, across).setPosition(foot));
  }

  /** What a pole lies on: the asphalt is 5 cm above the terrain, the verge about 2. */
  #ground(x: number, z: number): number {
    return this.#stage.terrainHeight(x, z) + (this.#stage.roadDistance(x, z) < this.#stage.width / 2 ? 0.05 : 0.02);
  }

  /** White posts with a black band (they also help judge speed): two meshes for all of them. */
  #addPosts(count: number): void {
    const parts = [
      { geometry: new THREE.BoxGeometry(0.12, 1.0, 0.12).translate(0, 0.45, 0), colour: '#f4f4f0' },
      { geometry: new THREE.BoxGeometry(0.13, 0.2, 0.13).translate(0, 0.75, 0), colour: '#151515' },
    ];
    const meshes = parts.map((part) => {
      const mesh = new THREE.InstancedMesh(part.geometry, new THREE.MeshStandardMaterial({ color: part.colour, roughness: 0.6 }), count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); // they move: stageView.ts keeps the JavaScript copy
      mesh.castShadow = true;
      this.root.add(mesh);
      return mesh;
    });
    for (let n = 0; n < count; n++) {
      this.#place.push((matrix) => {
        for (const mesh of meshes) {
          mesh.setMatrixAt(n, matrix);
          mesh.instanceMatrix.needsUpdate = true;
        }
      });
    }
  }

  /** A tall feather flag on each side of the road at every checkpoint (look.md; the finish has its banner). */
  #addFlags(count: number): void {
    const { height } = POLES.flag;
    const pole = new THREE.CylinderGeometry(0.04, 0.06, height, 8).translate(0, height / 2, 0);
    const poleMaterial = new THREE.MeshStandardMaterial({ color: '#e8e8e4', roughness: 0.6 });
    // Both blow to the right, as in one wind.
    const cloth = new THREE.PlaneGeometry(FLAG_WIDTH, 4).rotateY(-Math.PI / 2).translate(0, 2.65, FLAG_WIDTH / 2);
    let clothMaterial: THREE.Material | null = null;
    const { signs } = lookOf(this.#stage);
    for (let n = 0; n < count; n++) {
      if (n % 2 === 0) {
        const texture = flagTexture(n / 2 + 1, signs);
        // Slightly self-lit, like the banners: its colour shows from far away in any light.
        clothMaterial = new THREE.MeshStandardMaterial({ map: texture, color: new THREE.Color().setScalar(signs.lit), roughness: 0.7, emissive: '#ffffff', emissiveMap: texture, emissiveIntensity: signs.glow, side: THREE.DoubleSide, alphaTest: 0.5 });
      }
      const flag = new THREE.Group();
      for (const mesh of [new THREE.Mesh(pole, poleMaterial), new THREE.Mesh(cloth, clothMaterial!)]) {
        mesh.castShadow = true;
        flag.add(mesh);
      }
      this.root.add(flag);
      this.#place.push((matrix) => matrix.decompose(flag.position, flag.quaternion, flag.scale));
    }
  }
}

/** The flag's shape (cut out by its see-through parts), the checkpoint's number and the word. */
function flagTexture(number: number, signs: Look['signs']): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1024;
  const g = canvas.getContext('2d')!;
  g.fillStyle = signs.colour;
  g.beginPath();
  g.moveTo(0, 1024);
  g.lineTo(0, 0);
  g.bezierCurveTo(170, 10, 256, 130, 256, 300);
  g.lineTo(256, 930);
  g.closePath();
  g.fill();
  g.fillStyle = signs.letters;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 230px "Barlow Semi Condensed", sans-serif';
  g.fillText(String(number), 128, 330);
  g.translate(128, 690);
  g.rotate(-Math.PI / 2);
  g.font = '700 100px "Barlow Semi Condensed", sans-serif';
  g.fillText('CHECKPOINT', 0, 6);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

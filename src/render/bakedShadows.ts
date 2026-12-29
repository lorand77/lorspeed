import * as THREE from 'three';
import { billboardParts, billboardSize } from '../sim/billboards.ts';
import { BUTTE_KINDS, buttesOf, circle } from '../sim/buttes.ts';
import { landOf } from '../sim/lands.ts';
import { buildingBase, pieces, SIZES, STRIDE } from '../sim/scenery.ts';
import type { Stage } from '../sim/stage.ts';
import { desertPlants } from './desert.ts';
import { SHADOW_FADE } from './environment.ts';
import type { Look } from './looks.ts';
import type { Quality } from './quality.ts';
import { inShade } from './sunMap.ts';
import { CYPRESS_HEIGHT, CYPRESS_OUTLINE, VINE_CANOPY, VINE_TOP } from './sceneryView.ts';

/**
 * Baked scenery shadows (docs/design.md, "Graphics presets"): the sun never moves, so the shadow
 * of every tree, vine row, house and wall is worked out once while the stage loads, as a flat
 * dark shape lying on the ground, cast away from the sun. All of them are one mesh: one draw
 * call, nothing to compute while driving, so every preset has shadows to the horizon.
 *
 * The real shadows (a shadow map: the scene drawn from the sun into a hidden picture every
 * frame) only cover a small square round the car, or about 400 m on Ultra. There the baked
 * shapes fade out (`SHADOW_FADE` in environment.ts), so the two don't darken twice.
 * A shape darkens what lies under it, lit or not; the strength (looks.ts) is matched
 * to the real shadows: in Tuscany they leave about 80 % of the brightness on flat ground.
 */

/** Shapes lie this far above the ground (and the road, 5 cm up), m. */
const LIFT = 0.1;
/** Longest edge of a piece of a shape, m: shorter pieces follow the ground's curves. */
const STEP = 4;

type Point = [number, number];

/** Builds the shapes into one geometry. */
class Shapes {
  readonly positions: number[] = [];
  readonly shades: number[] = [];
  readonly index: number[] = [];

  readonly #heightAt: (x: number, z: number) => number;

  /** The ground offset of a shadow per metre of height: away from the sun. */
  readonly #sx: number;
  readonly #sz: number;

  constructor(heightAt: (x: number, z: number) => number, sun: { x: number; y: number; z: number }) {
    this.#heightAt = heightAt;
    this.#sx = -sun.x / sun.y;
    this.#sz = -sun.z / sun.y;
  }

  /** The ground spot a point `height` m up casts its shadow on. */
  cast(x: number, z: number, height: number): Point {
    return [x + this.#sx * height, z + this.#sz * height];
  }

  /** Points round a circle of `radius` at `height` above (x, z), cast onto the ground. */
  castCircle(out: Point[], x: number, z: number, height: number, radius: number, count = 10): void {
    const [cx, cz] = this.cast(x, z, height);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      out.push([cx + Math.cos(a) * radius, cz + Math.sin(a) * radius]);
    }
  }

  /** The shadow of a small bush: a streak from its foot, fading towards its tip and sides. */
  streak(x: number, z: number, height: number, width: number, strength: number): void {
    const [tx, tz] = this.cast(x, z, height);
    const length = Math.hypot(tx - x, tz - z) || 1;
    const wx = (-(tz - z) / length) * width * 0.5;
    const wz = ((tx - x) / length) * width * 0.5;
    const rows = [0, 0.55, 1].map((k) => [-1, 0, 1].map((side) => this.#vertex(x + (tx - x) * k + wx * side, z + (tz - z) * k + wz * side, side === 0 && k < 1 ? strength : 0)));
    for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) this.index.push(rows[r][c], rows[r + 1][c], rows[r + 1][c + 1], rows[r][c], rows[r + 1][c + 1], rows[r][c + 1]);
  }

  /**
   * Turns every triangle's front up. Only fronts are drawn: the far side of a hill's crest, which
   * shows a little above it (LIFT), would darken the crest a second time, as a thin dark line.
   */
  faceUp(): void {
    const { positions: p, index } = this;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
      if ((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]) < 0) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
    }
  }

  #vertex(x: number, z: number, shade: number): number {
    this.positions.push(x, this.#heightAt(x, z) + LIFT, z);
    this.shades.push(shade);
    return this.shades.length - 1;
  }

  /**
   * The shadow of a solid: the outline round `points` (the ground spots its parts' shadows fall
   * on), dark inside, fading to nothing over a rim `soft` m wide.
   */
  outline(points: Point[], soft: number, strength: number, step = STEP): void {
    const hull = densify(convexHull(points), step);
    const n = hull.length;
    if (n < 3) return;
    let cx = 0;
    let cz = 0;
    for (const [x, z] of hull) {
      cx += x / n;
      cz += z / n;
    }
    // Outward normal of each edge (the hull runs counter-clockwise), then per corner.
    const normals = hull.map((p, i) => {
      const q = hull[(i + 1) % n];
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return [(q[1] - p[1]) / length, -(q[0] - p[0]) / length];
    });
    const inner: Point[] = [];
    const outer: Point[] = [];
    hull.forEach((p, i) => {
      const a = normals[(i + n - 1) % n];
      const b = normals[i];
      let nx = a[0] + b[0];
      let nz = a[1] + b[1];
      const length = Math.hypot(nx, nz) || 1;
      nx /= length;
      nz /= length;
      const reach = Math.min(2, 1 / Math.max(0.5, nx * a[0] + nz * a[1])) * (soft / 2);
      inner.push([p[0] - nx * reach, p[1] - nz * reach]);
      outer.push([p[0] + nx * reach, p[1] + nz * reach]);
    });
    // Rings from the centre out, so no piece is much longer than `step`.
    let radius = 0;
    for (const [x, z] of inner) radius = Math.max(radius, Math.hypot(x - cx, z - cz));
    const rings = Math.max(1, Math.ceil(radius / step));
    const centre = this.#vertex(cx, cz, strength);
    let previous: number[] = [];
    for (let r = 1; r <= rings; r++) {
      const k = r / rings;
      const ring = inner.map(([x, z]) => this.#vertex(cx + (x - cx) * k, cz + (z - cz) * k, strength));
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (r === 1) this.index.push(centre, ring[i], ring[j]);
        else this.index.push(previous[i], ring[i], ring[j], previous[i], ring[j], previous[j]);
      }
      previous = ring;
    }
    const rim = outer.map(([x, z]) => this.#vertex(x, z, 0));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.index.push(previous[i], rim[i], rim[j], previous[i], rim[j], previous[j]);
    }
  }

  /**
   * The shadow of a long thin thing standing along a straight piece (a vine row, a wall): its
   * solid part from height `low` to `high`, `width` thick. A strip beside the piece, soft along
   * its long edges.
   */
  strip(x1: number, z1: number, x2: number, z2: number, low: number, high: number, width: number, strength: number): void {
    const length = Math.hypot(x2 - x1, z2 - z1);
    if (length < 0.01) return;
    const ux = (x2 - x1) / length;
    const uz = (z2 - z1) / length;
    // Across the piece (w) and along it (u): how far the shadow moves per metre of height.
    const wx = -uz;
    const wz = ux;
    const across = this.#sx * wx + this.#sz * wz;
    const along = this.#sx * ux + this.#sz * uz;
    const near = Math.min(across * low, across * high) - width / 2;
    const far = Math.max(across * low, across * high) + width / 2;
    const soft = Math.min(0.3, (far - near) / 2);
    const columns: [number, number][] = [
      [near - soft / 2, 0],
      [near + soft / 2, strength],
      [far - soft / 2, strength],
      [far + soft / 2, 0],
    ];
    const shift = (along * (low + high)) / 2;
    const steps = Math.max(1, Math.ceil(length / STEP));
    let previous: number[] = [];
    for (let s = 0; s <= steps; s++) {
      const t = (length * s) / steps + shift;
      const row = columns.map(([q, shade]) => this.#vertex(x1 + ux * t + wx * q, z1 + uz * t + wz * q, shade));
      if (s > 0) for (let c = 0; c < 3; c++) this.index.push(previous[c], row[c], row[c + 1], previous[c], row[c + 1], previous[c + 1]);
      previous = row;
    }
  }
}

/** The smallest convex outline round the points, counter-clockwise (Andrew's monotone chain). */
function convexHull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const turn = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Point[] = [];
  for (const q of p) {
    while (lower.length >= 2 && turn(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Point[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && turn(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Extra corners along long edges, so the shape follows the ground between them. */
function densify(hull: Point[], step: number): Point[] {
  const out: Point[] = [];
  hull.forEach((p, i) => {
    const q = hull[(i + 1) % hull.length];
    const pieces = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step));
    for (let k = 0; k < pieces; k++) out.push([p[0] + ((q[0] - p[0]) * k) / pieces, p[1] + ((q[1] - p[1]) * k) / pieces]);
  });
  return out;
}

/** The stage's baked shadows, one mesh. */
export function bakedShadows(stage: Stage, look: Look, quality: Quality): THREE.Mesh {
  const s = stage.data.scenery;
  const heightAt = (x: number, z: number) => stage.terrainHeight(x, z);
  const shapes = new Shapes(heightAt, look.sun);

  // Cypresses: dense, dark, with a crisp edge.
  for (let i = 0; i < s.cypresses.length; i += STRIDE.cypresses) {
    const [x, z, h] = s.cypresses.slice(i, i + 3);
    const k = h / CYPRESS_HEIGHT;
    const points: Point[] = [];
    for (const [r, y] of CYPRESS_OUTLINE) shapes.castCircle(points, x, z, y * k, Math.max(0.05, r * k), 8);
    shapes.outline(points, 0.5, 1);
  }
  // Olive trees: a round crown from about 1.6 to 4.8 m (times the tree's size), see-through in places.
  for (let i = 0; i < s.olives.length; i += STRIDE.olives) {
    const [x, z, , scale] = s.olives.slice(i, i + 4);
    const points: Point[] = [];
    for (const [r, y] of [[1.4, 1.8], [2.3, 2.7], [2.3, 3.7], [1.3, 4.6]]) shapes.castCircle(points, x, z, y * scale, r * scale);
    shapes.outline(points, 1.0, 0.9);
  }
  // Vine rows: the leafy part, with gaps between the leaves.
  for (const p of pieces(s.vines)) shapes.strip(p.x1, p.z1, p.x2, p.z2, VINE_CANOPY, VINE_TOP, SIZES.vine.width, 0.8);
  // Stone walls.
  for (const p of pieces(s.walls)) shapes.strip(p.x1, p.z1, p.x2, p.z2, 0, SIZES.wall.height, SIZES.wall.width, 1);
  // Buildings: the box up to the eaves and the roof's ridge (as built in sceneryView.ts).
  for (let i = 0; i < s.buildings.length; i += STRIDE.buildings) {
    const [x, z, dx, dz, w, d, h] = s.buildings.slice(i, i + 7);
    const base = buildingBase(heightAt, x, z, dx, dz, w, d);
    const ground = heightAt(x, z);
    const eaves = Math.max(1, Math.round(h / 3)) * 3 + 0.3 + base - ground;
    const ridge = eaves + Math.min(w, d) * 0.27;
    const at = (lx: number, lz: number): Point => [x + lx * dx - lz * dz, z + lx * dz + lz * dx];
    const points: Point[] = [];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const [px, pz] = at((a * w) / 2, (b * d) / 2);
      points.push([px, pz], shapes.cast(px, pz, eaves));
    }
    const long = w >= d ? (w - d) / 2 : 0;
    const deep = w >= d ? 0 : (d - w) / 2;
    for (const k of [-1, 1]) {
      const [px, pz] = at(k * long, k * deep);
      points.push(shapes.cast(px, pz, ridge));
    }
    shapes.outline(points, 0.4, 1);
  }
  // Buttes: the cliff and the top (the foot lies in its own slope's shade).
  for (const b of buttesOf(s.buttes)) {
    const { talus, taper } = BUTTE_KINDS[b.kind];
    const points: Point[] = [];
    for (const [c, d] of circle(16)) {
      for (const [k, y] of [[1, talus * b.height], [1 - taper - 0.11, b.height]]) {
        const lx = c * b.rx * k;
        const lz = d * b.rz * k;
        points.push(shapes.cast(b.x + lx * b.dx - lz * b.dz, b.z + lx * b.dz + lz * b.dx, y));
      }
      points.push([b.x + c * b.rx * b.dx - d * b.rz * b.dz, b.z + c * b.rx * b.dz + d * b.rz * b.dx]);
    }
    shapes.outline(points, 14, 1, 16);
  }
  // Junipers (the shadows of Arches' rocks, and Bryce's rocks and pines, are in the sun map, sunMap.ts).
  for (let i = 0; i < (s.junipers?.length ?? 0); i += STRIDE.junipers) {
    const [x, z, , height] = s.junipers!.slice(i, i + STRIDE.junipers);
    const points: Point[] = [];
    for (const [r, y] of [[0.3, 0.25], [0.45, 0.55], [0.25, 0.9]]) shapes.castCircle(points, x, z, y * height, r * height);
    shapes.outline(points, 0.8, 0.9);
  }
  // Billboards: the board, and its posts below it.
  for (const b of stage.billboards) {
    if (inShade(b.x, b.z)) continue;
    const ground = heightAt(b.x, b.z);
    const across = (half: number, low: number, high: number, middle = 0): Point[] =>
      [-half, half].flatMap((k) => [low, high].map((y) => shapes.cast(b.x + b.fz * (middle + k), b.z - b.fx * (middle + k), y)));
    const { centre, half } = billboardParts(b, heightAt).board;
    shapes.outline(across(half.x, centre.y - half.y - ground, centre.y + half.y - ground), 0.25, 1, 1.5);
    const { legs, bottom, beam } = billboardSize(b);
    for (const leg of legs) shapes.outline(across(beam / 2, 0, bottom, leg), 0.1, 1, 1.5);
  }
  // Bushes near the road.
  if (landOf(stage.data) !== 'tuscany') {
    for (const p of desertPlants(stage, quality).bushes) if (stage.roadDistance(p.x, p.z) < 60 && !inShade(p.x, p.z)) shapes.streak(p.x, p.z, p.scale * p.tall * 0.8, p.scale * 1.05, 0.85);
  }

  shapes.faceUp();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(shapes.positions, 3));
  geometry.setAttribute('shade', new THREE.Float32BufferAttribute(shapes.shades, 1));
  geometry.setIndex(shapes.index);
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, shadowMaterial(look.shadow));
  mesh.name = 'baked shadows';
  // Drawn first among the see-through things (after the ground, trees and road): skid marks and
  // smoke go on top of them.
  mesh.renderOrder = -1;
  return mesh;
}

/** Black, as see-through as the shape's shade says, fading out in fog and where real shadows are. */
function shadowMaterial(strength: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsLib.fog,
      strength: { value: strength },
      shadowBox: SHADOW_FADE.box,
      useBox: SHADOW_FADE.useBox,
      beyond: SHADOW_FADE.beyond,
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      attribute float shade;
      varying float vShade;
      varying vec3 vWorld;
      void main() {
        vShade = shade;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float strength;
      uniform mat4 shadowBox;
      uniform float useBox;
      uniform float beyond;
      varying float vShade;
      varying vec3 vWorld;
      void main() {
        float a = vShade * strength;
        if (useBox > 0.5) {
          // 0..1 across the sun's shadow box: gone inside it, back over its last few metres.
          vec4 c = shadowBox * vec4(vWorld, 1.0);
          float inside = min(min(c.x, 1.0 - c.x), min(c.y, 1.0 - c.y));
          a *= 1.0 - smoothstep(0.02, 0.12, inside);
        }
        #ifdef USE_FOG
          if (beyond > 0.0) a *= smoothstep(beyond * 0.85, beyond, vFogDepth);
          a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
        #endif
        if (a < 0.004) discard;
        gl_FragColor = vec4(0.0, 0.0, 0.0, a);
      }`,
    fog: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
}

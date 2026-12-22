import * as THREE from 'three';
import { buildingBase, pieces, SIZES, STRIDE } from '../sim/scenery.ts';
import type { Stage } from '../sim/stage.ts';
import { SHADOW_FADE, SUN_OFFSET } from './environment.ts';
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
 * A shape darkens what lies under it, lit or not; the strength is matched to the real shadows.
 */

/**
 * How dark a full shadow makes the ground (0 nothing, 1 black). Matched to the real shadows: on
 * flat ground in the sun they leave about 80 % of the brightness (measured on a screenshot).
 */
const STRENGTH = 0.22;
/** Shapes lie this far above the ground (and the road, 5 cm up), m. */
const LIFT = 0.1;
/** Longest edge of a piece of a shape, m: shorter pieces follow the ground's curves. */
const STEP = 4;

type Point = [number, number];

/** The ground offset of a shadow per metre of height: away from the sun. */
const SHADOW_X = -SUN_OFFSET.x / SUN_OFFSET.y;
const SHADOW_Z = -SUN_OFFSET.z / SUN_OFFSET.y;

/** Builds the shapes into one geometry. */
class Shapes {
  readonly positions: number[] = [];
  readonly shades: number[] = [];
  readonly index: number[] = [];

  readonly #heightAt: (x: number, z: number) => number;

  constructor(heightAt: (x: number, z: number) => number) {
    this.#heightAt = heightAt;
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
  outline(points: Point[], soft: number, strength: number): void {
    const hull = densify(convexHull(points));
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
    // Rings from the centre out, so no piece is much longer than STEP.
    let radius = 0;
    for (const [x, z] of inner) radius = Math.max(radius, Math.hypot(x - cx, z - cz));
    const rings = Math.max(1, Math.ceil(radius / STEP));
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
    const across = SHADOW_X * wx + SHADOW_Z * wz;
    const along = SHADOW_X * ux + SHADOW_Z * uz;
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

/** The ground spot a point `height` m up casts its shadow on. */
function cast(x: number, z: number, height: number): Point {
  return [x + SHADOW_X * height, z + SHADOW_Z * height];
}

/** Points round a circle of `radius` at `height` above (x, z), cast onto the ground. */
function castCircle(out: Point[], x: number, z: number, height: number, radius: number, count = 10): void {
  const [cx, cz] = cast(x, z, height);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    out.push([cx + Math.cos(a) * radius, cz + Math.sin(a) * radius]);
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
function densify(hull: Point[]): Point[] {
  const out: Point[] = [];
  hull.forEach((p, i) => {
    const q = hull[(i + 1) % hull.length];
    const pieces = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / STEP));
    for (let k = 0; k < pieces; k++) out.push([p[0] + ((q[0] - p[0]) * k) / pieces, p[1] + ((q[1] - p[1]) * k) / pieces]);
  });
  return out;
}

/** The stage's baked shadows, one mesh. */
export function bakedShadows(stage: Stage): THREE.Mesh {
  const s = stage.data.scenery;
  const heightAt = (x: number, z: number) => stage.terrainHeight(x, z);
  const shapes = new Shapes(heightAt);

  // Cypresses: dense, dark, with a crisp edge.
  for (let i = 0; i < s.cypresses.length; i += STRIDE.cypresses) {
    const [x, z, h] = s.cypresses.slice(i, i + 3);
    const k = h / CYPRESS_HEIGHT;
    const points: Point[] = [];
    for (const [r, y] of CYPRESS_OUTLINE) castCircle(points, x, z, y * k, Math.max(0.05, r * k), 8);
    shapes.outline(points, 0.5, 1);
  }
  // Olive trees: a round crown from about 1.6 to 4.8 m (times the tree's size), see-through in places.
  for (let i = 0; i < s.olives.length; i += STRIDE.olives) {
    const [x, z, , scale] = s.olives.slice(i, i + 4);
    const points: Point[] = [];
    for (const [r, y] of [[1.4, 1.8], [2.3, 2.7], [2.3, 3.7], [1.3, 4.6]]) castCircle(points, x, z, y * scale, r * scale);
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
      points.push([px, pz], cast(px, pz, eaves));
    }
    const long = w >= d ? (w - d) / 2 : 0;
    const deep = w >= d ? 0 : (d - w) / 2;
    for (const k of [-1, 1]) {
      const [px, pz] = at(k * long, k * deep);
      points.push(cast(px, pz, ridge));
    }
    shapes.outline(points, 0.4, 1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(shapes.positions, 3));
  geometry.setAttribute('shade', new THREE.Float32BufferAttribute(shapes.shades, 1));
  geometry.setIndex(shapes.index);
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, shadowMaterial());
  mesh.name = 'baked shadows';
  // Drawn first among the see-through things (after the ground, trees and road): skid marks and
  // smoke go on top of them.
  mesh.renderOrder = -1;
  return mesh;
}

/** Black, as see-through as the shape's shade says, fading out in fog and where real shadows are. */
function shadowMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsLib.fog,
      strength: { value: STRENGTH },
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
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
}

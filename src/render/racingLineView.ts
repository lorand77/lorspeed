import * as THREE from 'three';
import type { RacingLine } from '../sim/racingLine.ts';

/**
 * The arrows (look 2, size C, picked 2026-12-31), m. Seen at a flat angle, an arrow gets thin
 * much faster than narrow, so beyond `growFrom` it is drawn thicker, in step with the distance.
 */
const ARROW = { width: 0.7, thick: 0.4, every: 3, growFrom: 14, thickest: 1.6, slant: 0.9, alpha: 0.85, lift: 0.03 };
/** The arrows fade out between these distances from the camera, m. */
const FADE = [110, 160];
/** The strip they are drawn on: half its width, m (a little more than an arrow, for its soft edge). */
const HALF = 0.5;

const float = (x: number) => x.toFixed(3);

/**
 * The racing line on the road (src/sim/racingLine.ts): arrows before and through bends. Their
 * colour goes by the car's speed now: green where it is fine, red where it is too fast to still
 * make the bends from there. So red begins where to brake, and turns green as the car slows.
 *
 * One flat strip along the whole line, one draw call; the arrows are worked out for each pixel.
 */
export class RacingLineView {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly #speed = { value: 0 };
  readonly #brakingOnly = { value: false };

  constructor({ points, speeds, bends, spacing }: RacingLine) {
    const n = speeds.length;
    const position = new Float32Array(n * 6);
    const place = new Float32Array(n * 4);
    const ask = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1) * 3;
      const b = Math.min(n - 1, i + 1) * 3;
      const dx = points[b] - points[a];
      const dz = points[b + 2] - points[a + 2];
      const k = HALF / Math.hypot(dx, dz);
      const [x, y, z] = [points[i * 3], points[i * 3 + 1] + ARROW.lift, points[i * 3 + 2]];
      // Left edge, then right edge, as the road's (Stage.roadMesh).
      position.set([x + dz * k, y, z - dx * k, x - dz * k, y, z + dx * k], i * 6);
      place.set([-HALF, i * spacing, HALF, i * spacing], i * 4);
      ask.set([speeds[i], bends[i], speeds[i], bends[i]], i * 4);
    }
    const index = new Uint32Array((n - 1) * 6);
    for (let i = 0; i < n - 1; i++) index.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2], i * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('place', new THREE.BufferAttribute(place, 2));
    g.setAttribute('ask', new THREE.BufferAttribute(ask, 2));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
      uniforms: { speed: this.#speed, brakingOnly: this.#brakingOnly },
      vertexShader: `
        attribute vec2 place; // across and along the line, m
        attribute vec2 ask;   // the speed it allows, m/s; how much it shows, 0..1
        varying vec2 vPlace;
        varying vec2 vAsk;
        varying float vAway;
        void main() {
          vPlace = place;
          vAsk = ask;
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          vAway = -p.z;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        uniform float speed;
        uniform bool brakingOnly;
        varying vec2 vPlace;
        varying vec2 vAsk;
        varying float vAway;
        void main() {
          // One pixel, in m on the road: the edges are blended over it.
          float across = fwidth(vPlace.x) + 0.01;
          float along = fwidth(vPlace.y) + 0.02;
          float thick = clamp(${float(ARROW.thick / ARROW.growFrom)} * vAway, ${float(ARROW.thick)}, ${float(ARROW.thickest)});
          // How far along from the middle of the nearest arrow, whose sides trail behind its tip.
          float off = abs(mod(vPlace.y + abs(vPlace.x) * ${float(ARROW.slant)}, ${float(ARROW.every)}) - ${float(ARROW.every / 2)});
          float a = ${float(ARROW.alpha)} * (1.0 - smoothstep(${float(ARROW.width / 2)} - across, ${float(ARROW.width / 2)} + across, abs(vPlace.x)));
          a *= 1.0 - smoothstep(0.5 * (thick - along), 0.5 * (thick + along), off);
          a *= vAsk.y * (1.0 - smoothstep(${float(FADE[0])}, ${float(FADE[1])}, vAway));
          float over = speed - vAsk.x;
          if (brakingOnly) a *= smoothstep(1.0, 3.0, over); // not for a km/h or two
          if (a < 0.01) discard;
          vec3 colour = mix(vec3(0.01, 0.70, 0.12), vec3(1.0, 0.35, 0.0), smoothstep(-1.0, 1.5, over));
          colour = mix(colour, vec3(1.0, 0.01, 0.006), smoothstep(1.5, 5.0, over));
          gl_FragColor = vec4(colour, a);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.renderOrder = 1;
  }

  /** Only the arrows where the car is too fast. */
  set brakingOnly(only: boolean) {
    this.#brakingOnly.value = only;
  }

  /** Every frame: how fast the car is, m/s, and whether the line shows (not in the menus). */
  update(speed: number, shown: boolean): void {
    this.#speed.value = speed;
    this.mesh.visible = shown;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

import * as THREE from 'three';
import type { CarState } from '../sim/car.ts';
import { SURFACES } from '../sim/surfaces.ts';
import { type Look, LOOKS } from './looks.ts';

/** Slip (m/s) where tyres start leaving marks, and where they start smoking. */
const MARK_SLIP = 2;
const SMOKE_SLIP = 4;

const MARK = { width: 0.22, step: 0.3, lift: 0.025, quads: 6000 };
const SMOKE = { count: 600, life: [1.4, 2.6], size: [0.9, 3.6] };
/**
 * Wheels in the grass: clods of earth and grass thrown up behind (per wheel per second at full
 * speed; they fall back within a second), and a little dust. Full from this speed, m/s.
 */
const KICK = { clods: 36, dust: 8, fullSpeed: 10, clodSize: [0.14, 0.3], clodLife: [0.5, 0.9] };
/** Largest puff on screen, pixels across (smoke is drawn over and over the same pixels: costly). */
const PUFF_PIXELS = 512;
const LIGHT_PUFF_PIXELS = 160;

/**
 * Skid marks and tyre smoke, from each wheel's slip (src/sim/car.ts).
 *
 * Skid marks: one long strip per wheel made of small quads, kept in a ring buffer (the oldest
 * marks are overwritten once it's full), darker the harder the tyre slides.
 * Smoke: soft round puffs drawn as points (one draw call for all), rising and spreading.
 */
export class TyreEffects {
  readonly root = new THREE.Group();
  readonly #marks: SkidMarks;
  readonly #smoke: Smoke;
  /** Behind the car's direction of travel (scratch). */
  readonly #back = new THREE.Vector3();

  constructor() {
    this.#marks = new SkidMarks();
    this.#smoke = new Smoke();
    this.root.add(this.#marks.mesh, this.#smoke.points);
  }

  /** After each simulation tick (so marks follow the physics, not the frame rate). */
  tick(state: CarState, dt: number): void {
    const speed = Math.abs(state.speed);
    if (speed > 1) this.#back.set(state.speed > 0 ? -1 : 1, 0, 0).applyQuaternion(state.rotation);
    state.wheels.forEach((w, i) => {
      if (w.onGround && speed > 1 && !SURFACES[w.surface].road) this.#smoke.kick(i, w.contact, this.#back, speed, w.surface === 'field', dt);
      const sliding = w.onGround && w.slip > MARK_SLIP;
      // Off the road: dust instead of smoke, ruts instead of black marks.
      const onRoad = SURFACES[w.surface].road;
      this.#marks.wheel(i, sliding ? w.contact : null, onRoad, Math.min(1, (w.slip - MARK_SLIP) / 6));
      if (w.onGround && w.slip > SMOKE_SLIP) this.#smoke.emit(w.contact, (w.slip - SMOKE_SLIP) / 8, onRoad, dt);
    });
  }

  /** Every frame. */
  update(dt: number): void {
    this.#smoke.update(dt);
  }

  /** Low graphics: half the smoke, smaller puffs close up. */
  setLight(light: boolean): void {
    this.#smoke.light = light;
  }

  /** The land driven on: what colour its dust and clods are. */
  setLook(look: Look): void {
    this.#smoke.ground = look.clods;
  }

  /** A new run: no old marks or smoke. */
  clear(): void {
    this.#marks.clear();
    this.#smoke.clear();
  }
}

class SkidMarks {
  readonly mesh: THREE.Mesh;
  readonly #positions: Float32Array;
  readonly #colours: Float32Array;
  readonly #last: (THREE.Vector3 | null)[] = [null, null, null, null];
  readonly #lastSide: THREE.Vector3[] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  #next = 0;
  /** Quads written so far (up to MARK.quads): only these are drawn. */
  #used = 0;

  constructor() {
    const n = MARK.quads;
    this.#positions = new Float32Array(n * 4 * 3);
    this.#colours = new Float32Array(n * 4 * 4);
    const index = new Uint32Array(n * 6);
    for (let q = 0; q < n; q++) index.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4 + 1, q * 4 + 3, q * 4 + 2], q * 6); // facing up
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.#positions, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.#colours, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); // always drawn
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false; // until the first mark
  }

  /** A wheel's contact point this tick (null: not sliding, the mark ends). */
  wheel(i: number, at: THREE.Vector3 | null, onRoad: boolean, strength: number): void {
    if (!at) {
      this.#last[i] = null;
      return;
    }
    const last = this.#last[i];
    if (!last) {
      this.#last[i] = at.clone();
      this.#lastSide[i].set(0, 0, 0);
      return;
    }
    const dx = at.x - last.x;
    const dz = at.z - last.z;
    const length = Math.hypot(dx, dz);
    if (length < MARK.step) return;
    if (length > 3) {
      // A jump (reset, restart): start a new mark.
      last.copy(at);
      return;
    }
    const side = new THREE.Vector3(-dz / length, 0, dx / length).multiplyScalar(MARK.width / 2);
    const previousSide = this.#lastSide[i].lengthSq() > 0 ? this.#lastSide[i] : side;
    const q = this.#next;
    this.#next = (this.#next + 1) % MARK.quads;
    const p = this.#positions;
    const y0 = last.y + MARK.lift;
    const y1 = at.y + MARK.lift;
    p.set([last.x - previousSide.x, y0, last.z - previousSide.z, last.x + previousSide.x, y0, last.z + previousSide.z, at.x - side.x, y1, at.z - side.z, at.x + side.x, y1, at.z + side.z], q * 12);
    // Black rubber on the road, brown ruts on grass.
    const [r, g, b] = onRoad ? [0.03, 0.03, 0.03] : [0.18, 0.13, 0.07];
    const alpha = (onRoad ? 0.25 : 0.35) + 0.45 * strength;
    for (let k = 0; k < 4; k++) this.#colours.set([r, g, b, alpha], q * 16 + k * 4);
    // Send only the new quad to the graphics card, not the whole buffer; draw only the quads in use.
    const { position, color } = this.mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    position.addUpdateRange(q * 12, 12);
    position.needsUpdate = true;
    color.addUpdateRange(q * 16, 16);
    color.needsUpdate = true;
    this.#used = Math.max(this.#used, q + 1);
    this.mesh.geometry.setDrawRange(0, this.#used * 6);
    this.mesh.visible = true;
    last.copy(at);
    this.#lastSide[i].copy(side);
  }

  clear(): void {
    // Nothing to wipe: only quads in use are drawn, and new marks overwrite from the start.
    this.#used = this.#next = 0;
    this.mesh.visible = false;
    this.#last.fill(null);
  }
}

class Smoke {
  readonly points: THREE.Points;
  readonly #position: Float32Array;
  readonly #velocity: Float32Array;
  readonly #age: Float32Array;
  readonly #life: Float32Array;
  readonly #size: Float32Array;
  readonly #alpha: Float32Array;
  readonly #colour: Float32Array;
  /** 1 for a clod (small, falls), 0 for a puff (grows, rises). */
  readonly #clod: Uint8Array;
  #next = 0;
  #carry = 0;
  /** Per wheel: clods and dust owed from earlier ticks (fractions). */
  readonly #clodCarry = [0, 0, 0, 0];
  readonly #dustCarry = [0, 0, 0, 0];
  /** Half the puffs, and at most LIGHT_PUFF_PIXELS across (Low graphics). */
  light = false;
  /** The colours of what the wheels throw up off the road (looks.ts). */
  ground: Look['clods'] = LOOKS.tuscany.clods;

  constructor() {
    const n = SMOKE.count;
    this.#position = new Float32Array(n * 3);
    this.#velocity = new Float32Array(n * 3);
    this.#age = new Float32Array(n).fill(1e9);
    this.#life = new Float32Array(n).fill(1);
    this.#size = new Float32Array(n);
    this.#alpha = new Float32Array(n);
    this.#colour = new Float32Array(n * 3);
    this.#clod = new Uint8Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.#position, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.#size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.#alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('colour', new THREE.BufferAttribute(this.#colour, 3).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    // Points whose size (in metres) shrinks with distance like everything else, with a soft round
    // texture and fog. A tiny shader of our own, since the built-in point material has one size.
    const material = new THREE.ShaderMaterial({
      uniforms: { map: { value: puffTexture() }, scale: { value: 1 }, largest: { value: PUFF_PIXELS }, ...THREE.UniformsLib.fog },
      vertexShader: `
        attribute float size;
        attribute float alpha;
        attribute vec3 colour;
        uniform float scale;
        uniform float largest;
        varying float vAlpha;
        varying vec3 vColour;
        #include <fog_pars_vertex>
        void main() {
          vAlpha = alpha;
          vColour = colour;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          // Finished puffs, and puffs at or behind the camera, are not drawn: moved off screen.
          if (alpha <= 0.0 || mvPosition.z > -0.5) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            gl_PointSize = 0.0;
            return;
          }
          // Limited (pixels across): a puff right at the camera would cover the screen.
          gl_PointSize = min(size * scale / -mvPosition.z, largest);
          // Drawn half its size nearer the camera, so the ground doesn't cut the puff in half.
          mvPosition.z = min(mvPosition.z + size * 0.5, -0.4);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D map;
        varying float vAlpha;
        varying vec3 vColour;
        #include <fog_pars_fragment>
        void main() {
          float a = texture2D(map, gl_PointCoord).a * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColour, a);
          #include <fog_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    this.points = new THREE.Points(g, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.points.visible = false; // drawn only while a puff is alive
    // Point sizes are in pixels: scale by the drawing height so a puff keeps its size in metres.
    this.points.onBeforeRender = (renderer, _scene, camera) => {
      const height = renderer.getDrawingBufferSize(new THREE.Vector2()).y;
      const fov = (camera as THREE.PerspectiveCamera).fov ?? 60;
      material.uniforms.scale.value = height / (2 * Math.tan((fov * Math.PI) / 360));
      material.uniforms.largest.value = this.light ? LIGHT_PUFF_PIXELS : PUFF_PIXELS;
    };
  }

  /** Puffs from a sliding tyre: `amount` 0.. (more slip, more smoke). */
  emit(at: THREE.Vector3, amount: number, onRoad: boolean, dt: number): void {
    this.#carry += Math.min(1.5, 0.4 + amount) * (this.light ? 20 : 40) * dt;
    while (this.#carry >= 1) {
      this.#carry -= 1;
      const i = this.#next;
      this.#next = (this.#next + 1) % SMOKE.count;
      this.#position.set([at.x + (Math.random() - 0.5) * 0.3, at.y + 0.15, at.z + (Math.random() - 0.5) * 0.3], i * 3);
      this.#velocity.set([(Math.random() - 0.5) * 0.8, 0.5 + Math.random() * 0.6, (Math.random() - 0.5) * 0.8], i * 3);
      this.#age[i] = 0;
      this.#life[i] = SMOKE.life[0] + Math.random() * (SMOKE.life[1] - SMOKE.life[0]);
      // White-grey tyre smoke on the road, light brown dust off it.
      const c = onRoad ? [0.85, 0.85, 0.85] : this.ground.dust;
      this.#colour.set(c, i * 3);
      this.#clod[i] = 0;
    }
  }

  /**
   * A wheel rolling through the grass: clods thrown up and back (`back`: behind the car's travel),
   * dust; dark earth in the fields, dry grass on the verge.
   */
  kick(wheel: number, at: THREE.Vector3, back: THREE.Vector3, speed: number, field: boolean, dt: number): void {
    const amount = Math.min(1, speed / KICK.fullSpeed) * (this.light ? 0.5 : 1);
    this.#clodCarry[wheel] += KICK.clods * amount * (field ? 1 : 0.4) * dt;
    while (this.#clodCarry[wheel] >= 1) {
      this.#clodCarry[wheel] -= 1;
      const i = this.#take();
      this.#position.set([at.x + (Math.random() - 0.5) * 0.25, at.y + 0.08, at.z + (Math.random() - 0.5) * 0.25], i * 3);
      const fling = (0.25 + Math.random() * 0.35) * Math.min(speed, 12);
      this.#velocity.set([back.x * fling + (Math.random() - 0.5) * 1.6, 1.8 + Math.random() * 2.6, back.z * fling + (Math.random() - 0.5) * 1.6], i * 3);
      this.#life[i] = KICK.clodLife[0] + Math.random() * (KICK.clodLife[1] - KICK.clodLife[0]);
      this.#size[i] = KICK.clodSize[0] + Math.random() * (KICK.clodSize[1] - KICK.clodSize[0]);
      const shade = 0.85 + Math.random() * 0.3;
      const c = (field ? this.ground.field : this.ground.verge).map((v) => v * shade);
      this.#colour.set(c, i * 3);
      this.#clod[i] = 1;
    }
    this.#dustCarry[wheel] += KICK.dust * amount * dt;
    while (this.#dustCarry[wheel] >= 1) {
      this.#dustCarry[wheel] -= 1;
      const i = this.#take();
      this.#position.set([at.x + (Math.random() - 0.5) * 0.4, at.y + 0.2, at.z + (Math.random() - 0.5) * 0.4], i * 3);
      this.#velocity.set([back.x * 1.5 + (Math.random() - 0.5) * 0.6, 0.3 + Math.random() * 0.4, back.z * 1.5 + (Math.random() - 0.5) * 0.6], i * 3);
      this.#life[i] = 0.8 + Math.random() * 0.8;
      this.#colour.set(this.ground.dust, i * 3);
      this.#clod[i] = 0;
    }
  }

  /** The next particle (the oldest is reused), its age set to new. */
  #take(): number {
    const i = this.#next;
    this.#next = (this.#next + 1) % SMOKE.count;
    this.#age[i] = 0;
    return i;
  }

  update(dt: number): void {
    let alive = 0;
    for (let i = 0; i < SMOKE.count; i++) {
      const age = (this.#age[i] += dt);
      const t = age / this.#life[i];
      if (t >= 1) {
        this.#alpha[i] = 0;
        continue;
      }
      alive++;
      for (let k = 0; k < 3; k++) this.#position[i * 3 + k] += this.#velocity[i * 3 + k] * dt;
      if (this.#clod[i]) {
        // A clod: keeps its size, falls, fades out at the end.
        this.#velocity[i * 3 + 1] -= 9.8 * dt;
        this.#alpha[i] = 0.95 * Math.min(1, (1 - t) * 4);
        continue;
      }
      this.#velocity[i * 3 + 1] *= 1 - 0.6 * dt; // the rise slows
      this.#size[i] = SMOKE.size[0] + (SMOKE.size[1] - SMOKE.size[0]) * Math.sqrt(t);
      this.#alpha[i] = 0.45 * (1 - t) * Math.min(1, age * 8);
    }
    this.points.visible = alive > 0;
    if (alive === 0) return;
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.size.needsUpdate = a.alpha.needsUpdate = a.colour.needsUpdate = true;
  }

  clear(): void {
    this.#age.fill(1e9);
    this.#alpha.fill(0);
    this.points.geometry.attributes.alpha.needsUpdate = true;
    this.points.visible = false;
  }
}

/** A soft round puff: white, alpha falling off from the middle. */
function puffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.5, 'rgba(255,255,255,0.5)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

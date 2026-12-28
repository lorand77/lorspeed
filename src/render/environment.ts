import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { type Look, LOOKS } from './looks.ts';
import type { Quality } from './quality.ts';
import { OFF, SHADOW_TYPE } from './switches.ts';

/**
 * The graphics card's name, from a tiny canvas of its own (the game's canvas needs the preset
 * first, and the preset can depend on the card). '' if there is no WebGL.
 */
export function graphicsCardName(): string {
  const gl = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('webgl2');
  if (!gl) return '';
  // Some browsers name the card only through the extension, others in RENDERER.
  const named = gl.getExtension('WEBGL_debug_renderer_info');
  return String((named && gl.getParameter(named.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER));
}

/** The renderer: draws the scene into a full-window canvas. */
export function createRenderer(container: HTMLElement, antialias: boolean): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ antialias: antialias && !OFF.has('aa') });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = SHADOW_TYPE === 'basic' ? THREE.BasicShadowMap : SHADOW_TYPE === 'vsm' ? THREE.VSMShadowMap : THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);
  return renderer;
}

/**
 * Half-size of the area round the car where shadows are drawn, m: 24 when the scenery casts
 * them, 8 when only the car does (Low; the same map, three times sharper).
 */
const SHADOW_HALF = 24;
const CAR_SHADOW_HALF = 8;
/**
 * Ultra's cascaded shadows: how far they reach from the camera, m, and where each of the four
 * cascades ends, as shares of that (20, 60, 160, 400 m): the nearest is as sharp as High's.
 */
const CASCADES_REACH = 400;
const CASCADE_ENDS = [0.05, 0.15, 0.4, 1];

/**
 * Where the real shadows are, so the baked ones (bakedShadows.ts) fade out there. Shared with
 * every stage's baked-shadow material; filled in here.
 */
export const SHADOW_FADE = {
  /** The sun's shadow box: world → 0..1 inside it (three.js's `shadow.matrix`). */
  box: { value: new THREE.Matrix4() },
  /** 1 when scenery casts real shadows in that box (Medium and High), else 0. */
  useBox: { value: 0 },
  /** Ultra's cascaded shadows reach this far from the camera, m (0: none). */
  beyond: { value: 0 },
};

/** Materials that the sun lights (and that the cascades have to be wired into). */
function isLit(m: THREE.Material): boolean {
  const k = m as THREE.Material & { isMeshStandardMaterial?: boolean; isMeshLambertMaterial?: boolean; isMeshPhongMaterial?: boolean };
  return !!(k.isMeshStandardMaterial || k.isMeshLambertMaterial || k.isMeshPhongMaterial);
}

/**
 * Sky, haze and sun, as the stage's land has them (looks.ts, docs/look.md). The sun's shadow only
 * covers a small box, so it moves with the car.
 */
export class Environment {
  readonly sun: THREE.DirectionalLight;
  readonly #scene: THREE.Scene;
  #camera: THREE.PerspectiveCamera | null = null;
  /**
   * Ultra only: cascaded shadows. Several shadow maps, each drawn from the sun like the usual one
   * but over a bigger area the further it reaches from the camera: sharp near, coarser far.
   * They light the scene in place of the sun (each lights the part of the view it covers).
   */
  #cascades: CSM | null = null;
  #look: Look;
  #sky!: THREE.DataTexture;
  /** The sun's place relative to the car. */
  readonly #sunOffset = new THREE.Vector3();

  private constructor(scene: THREE.Scene, look: Look, sky: THREE.DataTexture) {
    this.#scene = scene;
    this.#look = look;
    this.sun = new THREE.DirectionalLight();
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, {
      left: -SHADOW_HALF,
      right: SHADOW_HALF,
      top: SHADOW_HALF,
      bottom: -SHADOW_HALF,
      near: 50,
      far: 400,
    });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    scene.add(this.sun, this.sun.target);
    // The same matrix object, kept up to date by three.js every frame.
    SHADOW_FADE.box.value = this.sun.shadow.matrix;
    this.#wear(look, sky);
  }

  static async load(scene: THREE.Scene, look: Look = LOOKS.tuscany): Promise<Environment> {
    return new Environment(scene, look, await loadSky(look));
  }

  /** Another land's sky, haze and sun: before its stage is built. */
  async setLook(look: Look): Promise<void> {
    if (look === this.#look) return;
    // The old sky goes first: both at once is more than the Xbox's Edge should hold.
    this.#sky.dispose();
    this.#scene.background = this.#scene.environment = null;
    const sky = await loadSky(look);
    this.#look = look;
    this.#wear(look, sky);
  }

  #wear(look: Look, sky: THREE.DataTexture): void {
    const scene = this.#scene;
    this.#sky = sky;
    scene.background = scene.environment = sky;
    scene.backgroundRotation.y = scene.environmentRotation.y = look.sky.turn;
    scene.backgroundIntensity = look.sky.brightness;
    scene.environmentIntensity = look.sky.light;
    if (scene.fog instanceof THREE.Fog) {
      // The same object: shaders already made keep reading it.
      scene.fog.color.set(look.haze.colour);
      Object.assign(scene.fog, { near: look.haze.near, far: look.haze.far });
    } else scene.fog = new THREE.Fog(look.haze.colour, look.haze.near, look.haze.far);
    this.sun.color.set(look.sun.colour);
    this.sun.intensity = look.sun.intensity;
    this.#sunOffset.set(look.sun.x, look.sun.y, look.sun.z);
    this.#aimCascades();
    this.#seeTo();
  }

  /** The camera draws as far as the haze lets one see. */
  #seeTo(): void {
    if (!this.#camera) return;
    this.#camera.far = Math.max(3000, this.#look.haze.far * 1.2);
    this.#camera.updateProjectionMatrix();
  }

  /** The camera the cascaded shadows follow (Ultra). */
  useCamera(camera: THREE.PerspectiveCamera): void {
    this.#camera = camera;
    this.#seeTo();
  }

  /**
   * Shadows on or off, and how sharp; Ultra's cascades. Materials made before the cascades were
   * switched on need `prepareMaterials` afterwards. `shadows` false: no real shadows at all
   * (diag.html's steps).
   */
  setQuality(quality: Quality, shadows = true): void {
    shadows &&= !OFF.has('shadows');
    const cascades = shadows && quality.cascades && this.#camera !== null;
    if (cascades && !this.#cascades) this.#startCascades(quality.shadowMapSize);
    if (!cascades && this.#cascades) {
      const wired = [...this.#cascades.shaders.keys()] as THREE.Material[];
      this.#cascades.remove();
      this.#cascades.dispose(); // also unwires the materials
      for (const m of wired) if (m.userData.ownShader) m.onBeforeCompile = m.userData.ownShader;
      for (const light of this.#cascades.lights) light.shadow.dispose();
      this.#cascades = null;
    }
    this.sun.visible = !cascades;
    this.sun.castShadow = shadows && !cascades;
    if (this.sun.shadow.mapSize.x !== quality.shadowMapSize) {
      this.sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    const half = quality.sceneryShadows ? SHADOW_HALF : CAR_SHADOW_HALF;
    const box = this.sun.shadow.camera;
    if (box.right !== half) {
      Object.assign(box, { left: -half, right: half, top: half, bottom: -half });
      box.updateProjectionMatrix();
    }
    SHADOW_FADE.useBox.value = this.sun.castShadow && quality.sceneryShadows && !OFF.has('casters') ? 1 : 0;
    SHADOW_FADE.beyond.value = cascades && !OFF.has('casters') ? CASCADES_REACH : 0;
  }

  #startCascades(mapSize: number): void {
    const camera = this.#camera!;
    const cascades = new CSM({
      camera,
      parent: this.#scene,
      cascades: CASCADE_ENDS.length,
      maxFar: CASCADES_REACH,
      mode: 'custom',
      customSplitsCallback: (_amount: number, _near: number, _far: number, target: number[]) => target.push(...CASCADE_ENDS),
      shadowMapSize: mapSize,
      lightNear: 1,
      lightFar: 1200,
      lightMargin: 300,
    });
    cascades.fade = true; // blend from one cascade into the next instead of a visible seam
    for (const light of cascades.lights) {
      light.shadow.bias = -0.0001;
    }
    this.#cascades = cascades;
    this.#aimCascades();
  }

  /**
   * The cascades shine as the land's sun does. For another land they are changed, not made again:
   * three.js would reuse the old ones' shaders, whose values are gone by then, and crash.
   */
  #aimCascades(): void {
    if (!this.#cascades) return;
    this.#cascades.lightDirection.copy(this.#sunOffset).negate().normalize();
    for (const light of this.#cascades.lights) {
      light.color.set(this.#look.sun.colour);
      light.intensity = this.#look.sun.intensity;
    }
  }

  /**
   * Ultra: wires the lit materials under `root` into the cascades (each lights only its own part
   * of the view; unwired, all of them would light everything, several times too bright).
   */
  prepareMaterials(root: THREE.Object3D): void {
    const cascades = this.#cascades;
    if (!cascades) return;
    root.traverse((o) => {
      const material = (o as THREE.Mesh).material;
      if (!material) return;
      for (const m of [material].flat()) {
        if (!isLit(m) || cascades.shaders.has(m)) continue;
        cascades.setupMaterial(m);
        // A material that changes its own shader (the car's stripes) keeps that change too.
        const own: THREE.Material['onBeforeCompile'] | undefined = m.userData.ownShader;
        if (own) {
          const wire = m.onBeforeCompile;
          m.onBeforeCompile = (shader, renderer) => {
            wire(shader, renderer);
            own(shader, renderer);
          };
        }
        m.needsUpdate = true;
      }
    });
  }

  /** Keeps the sun (and its shadow box) over the car; Ultra's cascades follow the camera. */
  follow(target: THREE.Vector3): void {
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).add(this.#sunOffset);
    const cascades = this.#cascades;
    if (cascades) {
      cascades.camera.updateMatrixWorld();
      cascades.updateFrustums(); // the camera's field of view changes between views
      cascades.update();
      // Each cascade's texels are bigger the further it reaches: push the shadow test off the
      // surface by about one texel (no speckled "acne" from a surface shadowing itself).
      for (const light of cascades.lights) {
        const c = light.shadow.camera;
        light.shadow.normalBias = ((c.right - c.left) / light.shadow.mapSize.x) * 1.5;
      }
    }
  }
}

async function loadSky(look: Look): Promise<THREE.DataTexture> {
  const sky = await new HDRLoader().loadAsync(look.sky.url);
  sky.mapping = THREE.EquirectangularReflectionMapping;
  // Once on the graphics card, the 17 MB JavaScript copy isn't needed (memory: the Xbox).
  sky.onUpdate = () => ((sky.image as { data: unknown }).data = null);
  return sky;
}

import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import skyUrl from '../../assets/sky/kloofendal_48d_partly_cloudy_puresky.hdr?url';
import type { Quality } from './quality.ts';

/** The renderer: draws the scene into a full-window canvas. */
export function createRenderer(container: HTMLElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);
  return renderer;
}

/** Where the sun sits relative to the car (high, a little behind and to the left). */
const SUN_OFFSET = new THREE.Vector3(-60, 160, 90);
/** Half-size of the area round the car where shadows are drawn, m. */
const SHADOW_HALF = 24;

/**
 * Sky, haze and sun, with the settings chosen in docs/look.md. The sun's shadow only covers a
 * small box, so it moves with the car.
 */
export class Environment {
  readonly sun: THREE.DirectionalLight;

  private constructor(scene: THREE.Scene, sky: THREE.DataTexture) {
    sky.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = sky;
    scene.environment = sky;
    scene.environmentIntensity = 0.7;
    scene.fog = new THREE.Fog('#d6dcd6', 120, 1000);

    this.sun = new THREE.DirectionalLight('#fff0d6', 2.4);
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
  }

  static async load(scene: THREE.Scene): Promise<Environment> {
    return new Environment(scene, await new HDRLoader().loadAsync(skyUrl));
  }

  /** Shadows on or off, and how sharp. */
  setQuality(quality: Quality): void {
    this.sun.castShadow = quality.shadows;
    if (this.sun.shadow.mapSize.x !== quality.shadowMapSize) {
      this.sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  /** Keeps the sun (and its shadow box) over the car. */
  follow(target: THREE.Vector3): void {
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).add(SUN_OFFSET);
  }
}

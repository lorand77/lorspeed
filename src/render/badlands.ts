import * as THREE from 'three';
import cliffUrl from '../../assets/textures/cliff_side_diff.jpg?url';
import { noise, smooth } from '../sim/buttes.ts';
import { SPIRE_FOOTING } from '../sim/spires.ts';
import type { Stage } from '../sim/stage.ts';
import { LAND_BRIGHTNESS } from './looks.ts';

/**
 * Bryce Canyon's rock (docs/look.md): the layers' colours, laid on everything steep, the ground's
 * ribs as well as the spires, by one piece of shader; and the spires' shapes.
 */

/** The rock's layers, from the road's height there up, m: colours chosen in the look test. */
const LAYERS: [number, string][] = [
  [-60, '#a8451f'], [-34, '#c0542a'], [-22, '#cc6231'], [-16, '#d98350'], [-12, '#c25a2c'], [-5, '#d06a38'], [1, '#e09a6c'], [4, '#c85f30'], [12, '#d87440'],
  [17, '#ecc29f'], [20, '#d57242'], [27, '#dc8453'], [31, '#f1dcc6'], [35, '#e3a47c'], [40, '#f3e2d0'], [47, '#e2a27a'], [70, '#d9946a'],
];
const LOW = LAYERS[0][0];
const HIGH = LAYERS.at(-1)![0];

/** What the shader needs for a stage: the layers' picture, the cliff photo (cracks), and how high the layers lie along the stage. */
export type Badlands = { layers: THREE.Texture; cliff: THREE.Texture; floor: THREE.Texture; from: number; long: number };

export async function badlands(stage: Stage): Promise<Badlands> {
  const cliff = await new THREE.TextureLoader().loadAsync(cliffUrl);
  cliff.wrapS = cliff.wrapT = THREE.RepeatWrapping;
  cliff.colorSpace = THREE.SRGBColorSpace;
  cliff.anisotropy = 4;
  // The layers go down with the road (smoothed), so that the pale ones stay at the spires' tips.
  const count = 64;
  const xs = stage.road.map((p) => p.x);
  const from = Math.min(...xs);
  const long = Math.max(...xs) - from;
  const floor = new Uint16Array(count);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    let weight = 0;
    for (const p of stage.road) {
      const w = Math.max(0, 1 - Math.abs(p.x - from - ((i + 0.5) / count) * long) / 200);
      sum += p.y * w;
      weight += w;
    }
    floor[i] = THREE.DataUtils.toHalfFloat(sum / weight);
  }
  const heights = new THREE.DataTexture(floor, count, 1, THREE.RedFormat, THREE.HalfFloatType);
  heights.minFilter = heights.magFilter = THREE.LinearFilter;
  heights.needsUpdate = true;
  return { layers: layerTexture(), cliff, floor: heights, from, long };
}

function layerTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = Object.assign(document.createElement('canvas'), { width: 4, height: size });
  const g = canvas.getContext('2d')!;
  const fill = g.createLinearGradient(0, size, 0, 0);
  for (const [y, colour] of LAYERS) fill.addColorStop((y - LOW) / (HIGH - LOW), colour);
  g.fillStyle = fill;
  g.fillRect(0, 0, 4, size);
  // Thin bands, lighter and darker, every metre or so.
  for (let i = 0; i < size; i++) {
    const y = LOW + (i / size) * (HIGH - LOW);
    g.fillStyle = `rgba(60, 25, 10, ${(0.17 + 0.17 * noise(y * 1.15, 3.5, 0.5)).toFixed(3)})`;
    g.fillRect(0, size - 1 - i, 4, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Lays the rock on a material where its surface is steep. `sand`: the normal's height where the
 * material's own colour begins and where it has taken over, and how much of it there is then.
 */
export function layRock(material: THREE.MeshStandardMaterial, { layers, cliff, floor, from, long }: Badlands, sand: [number, number, number]): void {
  const hook = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, { layers: { value: layers }, cliff: { value: cliff }, layersFloor: { value: floor } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D layersFloor;\nvarying vec3 vAt;\nvarying vec3 vFaces;\nvarying float vLayer;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        #ifdef USE_INSTANCING
          vAt = (instanceMatrix * vec4(position, 1.0)).xyz;
          vFaces = normalize(mat3(instanceMatrix) * normal);
        #else
          vAt = position;
          vFaces = normal;
        #endif
        vLayer = vAt.y - texture2D(layersFloor, vec2((vAt.x - ${from.toFixed(1)}) / ${long.toFixed(1)}, 0.5)).r;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D layers;
        uniform sampler2D cliff;
        varying vec3 vAt;
        varying vec3 vFaces;
        varying float vLayer;
        float cracks(vec3 p, float alongX) {
          return dot(mix(texture2D(cliff, p.xy).rgb, texture2D(cliff, p.zy).rgb, alongX), vec3(0.4, 0.5, 0.1)) / 0.115;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          // The layers wave a little.
          float wave = 1.5 * sin(vAt.x * 0.031 + vAt.z * 0.017) + 0.9 * sin(vAt.z * 0.047 - vAt.x * 0.013 + 1.7) + 0.25 * sin(vAt.x * 0.31 + vAt.z * 0.27);
          vec3 stone = texture2D(layers, vec2(0.5, (vLayer + wave - ${LOW.toFixed(1)}) / ${(HIGH - LOW).toFixed(1)})).rgb;
          vec2 faces = vFaces.xz * vFaces.xz;
          float alongX = smoothstep(0.3, 0.7, faces.x / (faces.x + faces.y + 1e-4));
          float light = 0.42 + 0.3 * cracks(vAt / 6.0, alongX) + 0.3 * cracks(vAt / 47.0, alongX);
          stone *= clamp(light, 0.3, 1.5) * vec3(0.96, 0.84, 0.75);
          float up = normalize(vFaces).y + 0.05 * sin(vAt.x * 0.23 + sin(vAt.z * 0.19) * 2.0);
          diffuseColor.rgb = mix(stone, diffuseColor.rgb, ${sand[2].toFixed(2)} * smoothstep(${sand[0].toFixed(2)}, ${sand[1].toFixed(2)}, up));
        }`);
  };
  // Ultra's cascaded shadows put their own hook in this place: environment.ts then runs both.
  material.onBeforeCompile = material.userData.ownShader = hook;
  const key = `badlands ${sand} ${from.toFixed(1)} ${long.toFixed(1)}`;
  material.customProgramCacheKey = () => key;
}

/** The pictures go with the ground's material. */
export function disposeWith(material: THREE.Material, { layers, cliff, floor }: Badlands): void {
  material.addEventListener('dispose', () => [layers, cliff, floor].forEach((t) => t.dispose()));
}

export function spireMaterial(rock: Badlands): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: new THREE.Color('#c07a4c').multiplyScalar(LAND_BRIGHTNESS), roughness: 0.95 });
  layRock(material, rock, [0.72, 0.9, 0.25]);
  return material;
}

/** How many shapes the spires have. */
export const SPIRE_SHAPES = 3;

/**
 * One shape of spire, 1 m tall and about 1 m in radius (scaled to size, one copy per spire): thick at the
 * foot, bulging where a layer is harder, some with a cap. Rings of points from foot to tip.
 */
export function spireGeometry(shape: number, rows: number, around: number): THREE.BufferGeometry {
  const seed = shape * 13 + 5;
  const cap = shape % 2 ? 0.8 : 0.3;
  const positions: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    for (let i = 0; i < around; i++) {
      const a = (i / around) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      let r = 1.75 - 1.2 * t ** 0.55;
      r *= 1 + 0.2 * noise(t * 13 + seed * 7, seed, 0.5) + 0.13 * noise(t * 37, seed * 3, 0.5);
      r += cap * 0.5 * smooth(0.83, 0.87, t) * (1 - smooth(0.93, 0.965, t));
      r *= 1 + 0.4 * noise(c * 1.5 + seed, t * 2.2, s * 1.5) + 0.26 * noise(c * 3.6, t * 3, s * 3.6 + seed);
      if (t > 0.94) r *= Math.sqrt(Math.max(0, 1 - ((t - 0.94) / 0.06) ** 2)); // rounded off
      positions.push(c * r + 0.4 * t * noise(seed, 3, 0.5), t - SPIRE_FOOTING / (1 + SPIRE_FOOTING), s * r + 0.4 * t * noise(seed, 9, 0.5));
    }
  }
  const index: number[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < around; i++) {
      const [a, b] = [j * around + i, j * around + ((i + 1) % around)];
      index.push(a, a + around, b, b, a + around, b + around);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import cliffUrl from '../../assets/textures/cliff_side_diff.jpg?url';
import { type Butte, butteBase, butteMesh, buttesOf, fbm, footOf, noise, smooth } from '../sim/buttes.ts';
import { Random } from '../sim/random.ts';
import type { Stage } from '../sim/stage.ts';
import { VERGE_WIDTH } from '../sim/surfaces.ts';
import { LAND_BRIGHTNESS, SAND } from './looks.ts';
import type { Quality } from './quality.ts';

/**
 * What stands in Monument Valley (docs/look.md, Utah): the buttes, and the
 * bushes and dry grass, which are only decoration: scattered here from the stage's seed, not
 * stored and not solid.
 */

/** The rock's layers, from the valley's floor up, m: colours chosen in the look test. */
const LAYERS: [number, string][] = [
  [-20, '#a8492a'], [40, '#b4532f'], [75, '#8f3a22'], [90, '#b95a34'], [100, '#96402a'], [115, '#c0603a'], [190, '#b9552f'], [240, '#c8683f'], [270, '#a34a2c'], [350, '#c57048'],
];

/** What counts as a plain grey in the cliff photo (linear; its average is 0.13). */
const CLIFF_GREY = 0.115;

/** The buttes, a mesh each, so those out of view are skipped. Finer near the road and on the higher presets. */
export async function buttes(stage: Stage, quality: Quality): Promise<THREE.Group> {
  const list = buttesOf(stage.data.scenery.buttes);
  const heightAt = (x: number, z: number) => stage.terrainHeight(x, z);
  const floor = stage.data.terrain.edgeHeight;
  const parts = list.map((b) => {
    const base = butteBase(b, heightAt);
    const { rows, around } = detail(b, stage, quality);
    const { vertices, indices, ts } = butteMesh(b, base, rows, around);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeVertexNormals();
    geometry.setAttribute('rock', new THREE.BufferAttribute(rockOf(vertices, geometry.attributes.normal.array as Float32Array, ts, floor), 3));
    return geometry;
  });
  const cliff = await new THREE.TextureLoader().loadAsync(cliffUrl);
  cliff.wrapS = cliff.wrapT = THREE.RepeatWrapping;
  cliff.colorSpace = THREE.SRGBColorSpace;
  cliff.anisotropy = 4;
  const material = rockMaterial(cliff);
  const group = new THREE.Group();
  for (const geometry of parts) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'buttes';
    // Too far from the road for the shadow square round the car; Ultra's cascades reach some.
    mesh.castShadow = quality.cascades;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function detail(b: Butte, stage: Stage, quality: Quality): { rows: number; around: number } {
  let nearest = Infinity;
  for (let i = 0; i < stage.road.length; i += 20) nearest = Math.min(nearest, Math.hypot(stage.road[i].x - b.x, stage.road[i].z - b.z));
  const share = nearest > 900 ? 0.5 : 1;
  const thin = Math.max(b.rx, b.rz) < 50 ? 0.25 : 1; // spires need fewer points round them
  return { rows: Math.round(quality.rockRows * share), around: quality.rockAround * share * thin };
}

/** Per vertex: which layer of the rock (0..1 up the picture of the layers), how light, and how much sand lies on it. */
function rockOf(p: Float32Array, n: Float32Array, ts: Float32Array, floor: number): Float32Array {
  const out = new Float32Array(p.length);
  const low = LAYERS[0][0];
  const high = LAYERS.at(-1)![0];
  for (let i = 0; i < ts.length; i++) {
    const x = p[i * 3];
    const y = p[i * 3 + 1];
    const z = p[i * 3 + 2];
    const up = n[i * 3 + 1];
    // The layers wave a little.
    const layer = (y - floor + 4.5 * noise(x * 0.012, y * 0.012, z * 0.012) + 0.8 * noise(x * 0.09, y * 0.3, z * 0.09) - low) / (high - low);
    // Dark streaks down the cliffs ("desert varnish").
    const streaks = 0.5 * smooth(0.1, 0.6, noise(x * 0.1, y * 0.008, z * 0.1)) + 0.25 * smooth(0.2, 0.6, noise(x * 0.35, y * 0.02, z * 0.35));
    const steep = 1 - smooth(0.35, 0.75, Math.abs(up));
    const patches = 0.5 + 0.5 * fbm(x * 0.03, 3, z * 0.03, 2);
    out.set([layer, 1 - streaks * steep * 0.7, 0.85 * smooth(0.7, 0.9, up + (patches - 0.5) * 0.16)], i * 3);
  }
  return out;
}

/**
 * Rock: the layers' colours by height, and the cliff photo for its cracks, laid on from two sides
 * (along x and along z, each where the cliff faces it), so it isn't stretched: "triplanar" mapping
 * without the third side, from above, where only sand lies.
 */
function rockMaterial(cliff: THREE.Texture): THREE.MeshStandardMaterial {
  const layers = layerTexture();
  const material = new THREE.MeshStandardMaterial({ map: cliff, roughness: 0.95 });
  const sand = SAND.light.clone().multiplyScalar(LAND_BRIGHTNESS);
  const hook = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, { layers: { value: layers }, sand: { value: sand } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 rock;\nvarying vec3 vRock;\nvarying vec3 vAt;\nvarying vec3 vFaces;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRock = rock;\nvAt = position;\nvFaces = normal;')
      .replace('#include <uv_vertex>', '');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D layers;
        uniform vec3 sand;
        varying vec3 vRock;
        varying vec3 vAt;
        varying vec3 vFaces;`)
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>
        float cracks(vec3 p, float alongX) {
          return dot(mix(texture2D(map, p.xy).rgb, texture2D(map, p.zy).rgb, alongX), vec3(0.4, 0.5, 0.1)) / ${CLIFF_GREY};
        }`)
      .replace('#include <map_fragment>', `
        vec2 faces = vFaces.xz * vFaces.xz;
        float alongX = smoothstep(0.3, 0.7, faces.x / (faces.x + faces.y + 1e-4));
        float light = 0.4 + 0.25 * cracks(vAt / 14.0, alongX) + 0.35 * cracks(vAt / 53.0, alongX);
        vec3 stone = texture2D(layers, vec2(0.5, vRock.x)).rgb * clamp(light, 0.3, 1.5) * vRock.y;
        diffuseColor.rgb = mix(stone, sand, vRock.z);`);
  };
  // Ultra's cascaded shadows put their own hook in this place: environment.ts then runs both.
  material.onBeforeCompile = material.userData.ownShader = hook;
  material.customProgramCacheKey = () => 'rock';
  material.addEventListener('dispose', () => layers.dispose());
  return material;
}

function layerTexture(): THREE.CanvasTexture {
  const canvas = Object.assign(document.createElement('canvas'), { width: 4, height: 512 });
  const g = canvas.getContext('2d')!;
  const low = LAYERS[0][0];
  const high = LAYERS.at(-1)![0];
  const fill = g.createLinearGradient(0, 512, 0, 0);
  for (const [y, colour] of LAYERS) fill.addColorStop((y - low) / (high - low), colour);
  g.fillStyle = fill;
  g.fillRect(0, 0, 4, 512);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// ---- Plants ----

export type Plant = { x: number; z: number; turn: number; scale: number; tall: number; light: number };

/** Bushes lie in patches; dry grass grows by the road. The same every time for a stage and a preset. */
export function desertPlants(stage: Stage, quality: Quality): { bushes: Plant[]; grass: Plant[] } {
  const random = new Random(stage.data.seed * 7 + 5);
  const list = buttesOf(stage.data.scenery.buttes).filter((b) => stage.outside(b.x, b.z) < 200);
  const free = stage.width / 2 + VERGE_WIDTH;
  const spot = (i: number, off: number): Plant | null => {
    const p = stage.road[i];
    const d = stage.directions[i];
    const x = p.x - d.z * off + random.range(-1, 1) * d.x;
    const z = p.z + d.x * off + random.range(-1, 1) * d.z;
    const plant = { x, z, turn: random.range(0, 6.28), scale: random.next(), tall: random.range(0.75, 1.1), light: random.range(0.75, 1.15) };
    if (stage.roadDistance(x, z) < free + 0.3) return null;
    return list.some((b) => Math.hypot(b.x - x, b.z - z) < footOf(b) * 0.95) ? null : plant;
  };
  const bushes: Plant[] = [];
  const grass: Plant[] = [];
  for (let i = 0; i < stage.road.length - 1; i++) {
    for (const side of [-1, 1]) {
      for (let k = 0; k < quality.bushesPerSide; k++) {
        const b = spot(i, side * (free + 1 + 150 * random.next() ** 1.7));
        if (b && noise(b.x / 17, 7, b.z / 17) + 0.5 * noise(b.x / 60, 1, b.z / 60) > 0.05) bushes.push({ ...b, scale: 0.6 + b.scale * 1.15 });
      }
      for (let k = 0; k < quality.tuftsPerSide / 2; k++) {
        const g = spot(i, side * (free + 0.3 + 26 * random.next() ** 2));
        if (g && noise(g.x / 9, 4, g.z / 9) > -0.15) grass.push({ ...g, scale: 0.35 + g.scale * 0.5 });
      }
    }
  }
  return { bushes, grass };
}

/** `count` upright pictures crossing in the middle, 1 m wide and high; lit as if they faced up, like the ground they stand on. */
export function crossedCards(count: number, lean: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.48, 0).rotateX((i % 2 ? 1 : -1) * lean).rotateY((i / count) * Math.PI + 0.2);
    const n = g.attributes.normal;
    for (let k = 0; k < n.count; k++) n.setXYZ(k, 0, 1, 0);
    parts.push(g);
  }
  return mergeGeometries(parts);
}

export function plantMaterial(picture: THREE.Texture): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ map: picture, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 });
  // Three.js turns the light round on a surface's back; a leaf is lit the same from both sides.
  const hook = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  material.onBeforeCompile = material.userData.ownShader = hook;
  material.customProgramCacheKey = () => 'plants';
  return material;
}

function picture(draw: (g: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture {
  const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
  draw(canvas.getContext('2d')!, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Sagebrush: twigs fanning out from the ground to a loose dome of small grey-green leaves. */
export function bushPicture(random: Random): THREE.CanvasTexture {
  const leaves = ['#767c5e', '#8f9678', '#63694c', '#a5aa8b', '#545a40'];
  return picture((g, size) => {
    g.lineCap = 'round';
    for (let i = 0; i < 95; i++) {
      // A twig's end: anywhere in a half circle, higher in the middle, with an uneven edge.
      const a = random.range(-1.35, 1.35);
      const reach = Math.sqrt(random.next()) * (0.8 + 0.2 * noise(a * 4, 2.5, 0.5));
      const x = size / 2 + Math.sin(a) * reach * size * 0.44;
      const y = size - Math.cos(a) * reach * size * 0.86 - 6;
      g.strokeStyle = i % 2 ? '#6a5a48' : '#7d6c57';
      g.lineWidth = random.range(1, 2.4);
      g.beginPath();
      g.moveTo(size / 2 + Math.sin(a) * 12, size);
      g.quadraticCurveTo(size / 2 + (x - size / 2) * 0.35, y + (size - y) * 0.35, x, y);
      g.stroke();
      for (let k = 0; k < 17; k++) {
        g.fillStyle = leaves[random.int(0, leaves.length - 1)];
        g.beginPath();
        g.ellipse(x + random.range(-15, 15), y + random.range(-13, 13), random.range(1.6, 3.2), random.range(3, 6.5), random.range(-0.9, 0.9), 0, 7);
        g.fill();
      }
    }
  });
}

/** Dry grass: a tuft of pale yellow blades. */
export function grassPicture(random: Random): THREE.CanvasTexture {
  const blades = ['#cdb36a', '#b8994e', '#e0cb87', '#a88a48'];
  return picture((g, size) => {
    g.lineCap = 'round';
    for (let i = 0; i < 150; i++) {
      const a = random.range(-0.75, 0.75);
      const l = size * random.range(0.52, 0.93) * (1 - 0.35 * (a / 0.75) ** 2);
      const x = size / 2 + random.range(-20, 20);
      g.strokeStyle = blades[random.int(0, 3)];
      g.lineWidth = random.range(1.2, 3.2);
      g.beginPath();
      g.moveTo(x, size);
      g.quadraticCurveTo(x + Math.sin(a) * l * 0.45, size - l * 0.6, x + Math.sin(a) * l, size - Math.cos(a) * l);
      g.stroke();
    }
  });
}

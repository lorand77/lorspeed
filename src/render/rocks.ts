import * as THREE from 'three';
import cliffUrl from '../../assets/textures/cliff_side_diff.jpg?url';
import { type Butte, butteBase, butteMesh, buttesOf, fbm, footOf, noise, smooth } from '../sim/buttes.ts';
import { balancedOf, balancedRock, finRock, finsOf, type Mesh, rockMesh } from '../sim/fins.ts';
import type { Stage } from '../sim/stage.ts';
import { LAND_BRIGHTNESS, SAND } from './looks.ts';
import type { Quality } from './quality.ts';

/**
 * Utah's rocks (docs/look.md): Monument Valley's buttes (src/sim/buttes.ts), and Arches' walls,
 * arches and balanced rocks (src/sim/fins.ts). One material for both: the layers' colours by
 * height, and a cliff photo for the cracks.
 */

type Kind = {
  /** The rock's layers, from the land's usual height up, m: colours chosen in the look test. */
  layers: [number, string][];
  /** How much the layers wave, against Monument Valley's. */
  wave: number;
  /** Sand lies on it where it is this flat (the normal's height: none, full), and how much. */
  sand: { from: number; to: number; most: number; colour: THREE.Color };
  /** Metres one copy of the cliff photo covers: small cracks, big ones. */
  tiles: [number, number];
};

const BUTTE: Kind = {
  layers: [
  [-20, '#a8492a'], [40, '#b4532f'], [75, '#8f3a22'], [90, '#b95a34'], [100, '#96402a'], [115, '#c0603a'], [190, '#b9552f'], [240, '#c8683f'], [270, '#a34a2c'], [350, '#c57048'],
  ],
  wave: 1,
  sand: { from: 0.7, to: 0.9, most: 0.85, colour: SAND.light },
  tiles: [14, 53],
};

const ROUNDED: Kind = {
  layers: [
    [-25, '#c0633a'], [-8, '#c86c42'], [3, '#d2784a'], [7, '#ca6f44'], [12, '#d88656'], [17, '#cf7347'], [22, '#da8453'], [30, '#d27549'], [40, '#dd9262'], [60, '#d07a4e'], [95, '#d98a5a'],
  ],
  wave: 0.7,
  sand: { from: 0.9, to: 1.02, most: 0.85, colour: new THREE.Color('#d07c48') },
  tiles: [6, 47],
};

/** What counts as a plain grey in the cliff photo (linear; its average is 0.13). */
const CLIFF_GREY = 0.115;

/** The buttes, a mesh each, so those out of view are skipped. Finer near the road and on the higher presets. */
export async function buttes(stage: Stage, quality: Quality): Promise<THREE.Group> {
  const list = buttesOf(stage.data.scenery.buttes);
  const heightAt = (x: number, z: number) => stage.terrainHeight(x, z);
  const floor = stage.data.terrain.edgeHeight;
  const parts = list.map((b): Mesh => {
    const base = butteBase(b, heightAt);
    const { rows, around } = detail(b, stage, quality);
    return butteMesh(b, base, rows, around);
  });
  // Too far from the road for the shadow square round the car; Ultra's cascades reach some.
  return group('buttes', parts, BUTTE, floor, quality.cascades);
}

/** Arches' walls and balanced rocks. */
export async function sandstone(stage: Stage, quality: Quality): Promise<THREE.Group> {
  const { fins, balanced } = stage.data.scenery;
  const heightAt = (x: number, z: number) => stage.terrainHeight(x, z);
  const parts = finsOf(fins).map((f) => {
    // An arch is looked at from close by; a far wall is big and only seen from afar.
    const far = stage.road.every((p, i) => i % 10 > 0 || Math.hypot(p.x - (f.x0 + f.x1) / 2, p.z - (f.z0 + f.z1) / 2) > 300);
    return rockMesh(finRock(f, heightAt), far ? Math.max(f.half / 4, quality.rockCell * 1.6) : quality.rockCell * (f.wide > 0 ? 0.65 : 1));
  });
  for (const b of balancedOf(balanced)) parts.push(rockMesh(balancedRock(b, heightAt), quality.rockCell * 0.35 * b.size));
  return group(SANDSTONE, parts, ROUNDED, stage.data.terrain.edgeHeight, true);
}

/** Their name: they don't read the sun map, which is for things on the ground (sunMap.ts). */
export const SANDSTONE = 'sandstone';

/** A mesh each, so those out of view are skipped. */
async function group(name: string, parts: Mesh[], kind: Kind, floor: number, castShadow: boolean): Promise<THREE.Group> {
  const cliff = await new THREE.TextureLoader().loadAsync(cliffUrl);
  cliff.wrapS = cliff.wrapT = THREE.RepeatWrapping;
  cliff.colorSpace = THREE.SRGBColorSpace;
  cliff.anisotropy = 4;
  const material = rockMaterial(cliff, kind);
  const all = new THREE.Group();
  for (const { vertices, indices } of parts) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeVertexNormals();
    geometry.setAttribute('rock', new THREE.BufferAttribute(rockOf(vertices, geometry.attributes.normal.array as Float32Array, kind, floor), 3));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    all.add(mesh);
  }
  return all;
}

function detail(b: Butte, stage: Stage, quality: Quality): { rows: number; around: number } {
  let nearest = Infinity;
  for (let i = 0; i < stage.road.length; i += 20) nearest = Math.min(nearest, Math.hypot(stage.road[i].x - b.x, stage.road[i].z - b.z));
  const share = nearest > 900 ? 0.5 : 1;
  const thin = Math.max(b.rx, b.rz) < 50 ? 0.25 : 1; // spires need fewer points round them
  return { rows: Math.round(quality.rockRows * share), around: quality.rockAround * share * thin };
}

/** Per vertex: which layer of the rock (0..1 up the picture of the layers), how light, and how much sand lies on it. */
function rockOf(p: Float32Array, n: Float32Array, kind: Kind, floor: number): Float32Array {
  const out = new Float32Array(p.length);
  const low = kind.layers[0][0];
  const high = kind.layers.at(-1)![0];
  for (let i = 0; i < p.length / 3; i++) {
    const x = p[i * 3];
    const y = p[i * 3 + 1];
    const z = p[i * 3 + 2];
    const up = n[i * 3 + 1];
    // The layers wave a little.
    const layer = (y - floor + kind.wave * (4.5 * noise(x * 0.012, y * 0.012, z * 0.012) + 0.8 * noise(x * 0.09, y * 0.3, z * 0.09)) - low) / (high - low);
    // Dark streaks down the cliffs ("desert varnish").
    const streaks = 0.5 * smooth(0.1, 0.6, noise(x * 0.1, y * 0.008, z * 0.1)) + 0.25 * smooth(0.2, 0.6, noise(x * 0.35, y * 0.02, z * 0.35));
    const steep = 1 - smooth(0.35, 0.75, Math.abs(up));
    const patches = 0.5 + 0.5 * fbm(x * 0.03, 3, z * 0.03, 2);
    out.set([layer, 1 - streaks * steep * 0.7, kind.sand.most * smooth(kind.sand.from, kind.sand.to, up + (patches - 0.5) * 0.16)], i * 3);
  }
  return out;
}

/**
 * Rock: the layers' colours by height, and the cliff photo for its cracks, laid on from two sides
 * (along x and along z, each where the cliff faces it), so it isn't stretched: "triplanar" mapping
 * without the third side, from above, where only sand lies.
 */
function rockMaterial(cliff: THREE.Texture, kind: Kind): THREE.MeshStandardMaterial {
  const layers = layerTexture(kind);
  const material = new THREE.MeshStandardMaterial({ map: cliff, roughness: 0.95 });
  const sand = kind.sand.colour.clone().multiplyScalar(LAND_BRIGHTNESS);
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
        float light = 0.4 + 0.25 * cracks(vAt / ${kind.tiles[0].toFixed(1)}, alongX) + 0.35 * cracks(vAt / ${kind.tiles[1].toFixed(1)}, alongX);
        vec3 stone = texture2D(layers, vec2(0.5, vRock.x)).rgb * clamp(light, 0.3, 1.5) * vRock.y;
        diffuseColor.rgb = mix(stone, sand, vRock.z);`);
  };
  // Ultra's cascaded shadows put their own hook in this place: environment.ts then runs both.
  material.onBeforeCompile = material.userData.ownShader = hook;
  material.customProgramCacheKey = () => `rock ${kind.tiles}`;
  material.addEventListener('dispose', () => layers.dispose());
  return material;
}

function layerTexture({ layers }: Kind): THREE.CanvasTexture {
  const canvas = Object.assign(document.createElement('canvas'), { width: 4, height: 512 });
  const g = canvas.getContext('2d')!;
  const low = layers[0][0];
  const high = layers.at(-1)![0];
  const fill = g.createLinearGradient(0, 512, 0, 0);
  for (const [y, colour] of layers) fill.addColorStop((y - low) / (high - low), colour);
  g.fillStyle = fill;
  g.fillRect(0, 0, 4, 512);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}


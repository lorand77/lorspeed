import * as THREE from 'three';
import { balancedOf, balancedRock, finRock, finsOf, rockShade } from '../sim/fins.ts';
import type { Stage } from '../sim/stage.ts';
import { spiresOf } from '../sim/spires.ts';
import { STRIDE } from '../sim/scenery.ts';
import { SHADOW_FADE } from './environment.ts';
import type { Look } from './looks.ts';

/**
 * The sun map: a picture of the stage from above that says how much sun reaches each spot past
 * Arches' rocks (white: all of it), worked out once while the stage loads. The materials of the
 * ground, the road, the plants and the car read it and lose that share of their sunlight.
 *
 * So these shadows are exactly as dark as the real ones near the car, and the car itself gets dark
 * in them on every preset; the baked shapes of bakedShadows.ts, laid over the ground, can't do
 * either. Where the real shadows are drawn (sharper), the map gives way to them.
 *
 * Bryce Canyon's walls and spires have no holes under them, so there the map says more: how high
 * up the shade reaches at each spot, m. A spire can then stand with its foot in the shade and its
 * tip in the sun. The pines' shade is kept apart from the rock's (two numbers per pixel): the
 * plants don't read it, or every pine would darken itself.
 */

/** Metres per pixel of the map. */
const CELL = 2.5;
/** The same for Bryce's: along the sun's direction, and across it (where a spire's shadow is narrow). */
const ALONG = 3;
const ACROSS = 1.8;
/** Anything this far above the shade is in full sun, m. */
const EDGE = 0.8;

const noShade = () => texture(new Uint8Array([255]), 1, 1);

const SUN_MAP = {
  sunMap: { value: noShade() },
  /** Where the map begins (x, z), and 1 ÷ its size. */
  sunMapArea: { value: new THREE.Vector4(0, 0, 1, 1) },
  /** Which way the map's rows run (x, z). */
  sunMapAlong: { value: new THREE.Vector2(1, 0) },
  /** 1: the map holds heights (Bryce Canyon). */
  sunMapHeights: { value: 0 },
  sunMapBox: SHADOW_FADE.box,
  sunMapUseBox: SHADOW_FADE.useBox,
  sunMapBeyond: SHADOW_FADE.beyond,
};

function texture(data: Uint8Array<ArrayBuffer>, width: number, height: number): THREE.DataTexture {
  const map = new THREE.DataTexture(data, width, height, THREE.RedFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.unpackAlignment = 1;
  map.needsUpdate = true;
  return map;
}

/** Makes the map for a stage (nothing in the way where there are no such rocks). */
export function setSunMap(stage: Stage, look: Look): void {
  SUN_MAP.sunMap.value.dispose();
  SUN_MAP.sunMapAlong.value.set(1, 0);
  SUN_MAP.sunMapHeights.value = 0;
  shadeOver = null;
  if (stage.data.scenery.spires) return setShadeHeights(stage, look);
  const { fins, balanced } = stage.data.scenery;
  const heightAt = (x: number, z: number) => stage.terrainHeight(x, z);
  const rocks = [...finsOf(fins).map((f) => finRock(f, heightAt)), ...balancedOf(balanced).map((b) => balancedRock(b, heightAt))];
  if (rocks.length === 0) {
    SUN_MAP.sunMap.value = noShade();
    return;
  }
  const t = stage.data.terrain;
  const nx = Math.ceil(((t.nx - 1) * t.cell) / CELL);
  const nz = Math.ceil(((t.nz - 1) * t.cell) / CELL);
  const light = new Uint8Array(nx * nz).fill(255);
  const { sun } = look;
  for (const rock of rocks) {
    // The ground its shadow can reach: its box's corners, at the foot and cast from the top.
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const u of [rock.min[0], rock.max[0]]) for (const v of [rock.min[2], rock.max[2]]) for (const h of [0, rock.max[1] + 15]) {
      const x = rock.x + u * rock.dx - v * rock.dz - (sun.x / sun.y) * h;
      const z = rock.z + u * rock.dz + v * rock.dx - (sun.z / sun.y) * h;
      [x0, z0, x1, z1] = [Math.min(x0, x), Math.min(z0, z), Math.max(x1, x), Math.max(z1, z)];
    }
    for (let j = Math.max(0, Math.floor((z0 - t.z0) / CELL)); j < Math.min(nz, (z1 - t.z0) / CELL); j++) {
      for (let i = Math.max(0, Math.floor((x0 - t.x0) / CELL)); i < Math.min(nx, (x1 - t.x0) / CELL); i++) {
        const k = j * nx + i;
        if (light[k] === 0) continue;
        const [x, z] = [t.x0 + (i + 0.5) * CELL, t.z0 + (j + 0.5) * CELL];
        light[k] = Math.min(light[k], 255 * (1 - rockShade(rock, sun, x, heightAt(x, z), z)));
      }
    }
  }
  SUN_MAP.sunMap.value = texture(light, nx, nz);
  SUN_MAP.sunMapArea.value.set(t.x0, t.z0, 1 / (nx * CELL), 1 / (nz * CELL));
}

/** Bryce: whether the ground at a place is in shade (only until the next stage). */
let shadeOver: ((x: number, z: number) => boolean) | null = null;
export const inShade = (x: number, z: number): boolean => shadeOver?.(x, z) ?? false;

/**
 * How high the shade reaches at each spot. The map's rows run along the sun's direction, so one
 * walk down each row is enough: the shade sinks at the sun's slope, until something taller comes.
 */
function setShadeHeights(stage: Stage, look: Look): void {
  const t = stage.data.terrain;
  const { sun } = look;
  const flat = Math.hypot(sun.x, sun.z);
  const [ax, az] = [-sun.x / flat, -sun.z / flat]; // the way the shadows fall
  const sink = (sun.y / flat) * ALONG;
  // The terrain's rectangle, seen along that direction.
  let [u0, v0, u1, v1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const x of [t.x0, t.x0 + (t.nx - 1) * t.cell]) for (const z of [t.z0, t.z0 + (t.nz - 1) * t.cell]) {
    const [u, v] = [x * ax + z * az, z * ax - x * az];
    [u0, v0, u1, v1] = [Math.min(u0, u), Math.min(v0, v), Math.max(u1, u), Math.max(v1, v)];
  }
  const nu = Math.ceil((u1 - u0) / ALONG);
  const nv = Math.ceil((v1 - v0) / ACROSS);
  const ground = new Float32Array(nu * nv);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const [u, v] = [u0 + (i + 0.5) * ALONG, v0 + (j + 0.5) * ACROSS];
    ground[j * nu + i] = stage.terrainHeight(u * ax - v * az, u * az + v * ax);
  }
  const tops = ground.slice();
  for (const s of spiresOf(stage.data.scenery.spires)) {
    const top = stage.terrainHeight(s.x, s.z) + s.height;
    const i = Math.floor((s.x * ax + s.z * az - u0) / ALONG);
    const v = (s.z * ax - s.x * az - v0) / ACROSS;
    const wide = s.radius / ACROSS;
    for (let j = Math.max(0, Math.round(v - wide)); j < Math.min(nv, Math.max(Math.round(v + wide), Math.round(v - wide) + 1)); j++) {
      if (i >= 0 && i < nu) tops[j * nu + i] = Math.max(tops[j * nu + i], top);
    }
  }
  const shade = new Uint16Array(nu * nv * 2);
  const dark = new Uint8Array(nu * nv);
  for (let j = 0; j < nv; j++) {
    let reach = -Infinity;
    for (let i = 0; i < nu; i++) {
      const k = j * nu + i;
      reach -= sink;
      // Never far below the ground: halfway to the next pixel would then be wrong.
      shade[k * 2] = shade[k * 2 + 1] = THREE.DataUtils.toHalfFloat(Math.max(reach, ground[k] - 1.5));
      dark[k] = reach > ground[k] ? 1 : 0;
      reach = Math.max(reach, tops[k]);
    }
  }
  // Pines: a crown shaped like a cone, open under it.
  const { pines = [] } = stage.data.scenery;
  for (let n = 0; n < pines.length; n += STRIDE.pines) {
    const [x, z, , height] = pines.slice(n, n + STRIDE.pines);
    const y = stage.terrainHeight(x, z);
    const i0 = Math.floor((x * ax + z * az - u0) / ALONG);
    const v = (z * ax - x * az - v0) / ACROSS - 0.5;
    const wide = 0.17 * height;
    for (let j = Math.max(0, Math.ceil(v - wide / ACROSS)); j <= Math.min(nv - 1, v + wide / ACROSS); j++) {
      const out = (Math.abs(j - v) * ACROSS) / wide;
      let top = y + height * (0.97 - 0.5 * out);
      let under = y + height * (0.3 + 0.1 * out);
      for (let i = i0; i < nu; i++, top -= sink, under -= sink) {
        const k = j * nu + i;
        if (i < 0 || under > ground[k] + 1) continue;
        if (top < ground[k]) break;
        shade[k * 2 + 1] = THREE.DataUtils.toHalfFloat(Math.max(top, THREE.DataUtils.fromHalfFloat(shade[k * 2 + 1])));
      }
    }
  }
  const map = new THREE.DataTexture(shade, nu, nv, THREE.RGFormat, THREE.HalfFloatType);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.unpackAlignment = 1;
  map.needsUpdate = true;
  SUN_MAP.sunMap.value = map;
  SUN_MAP.sunMapArea.value.set(u0, v0, 1 / (nu * ALONG), 1 / (nv * ACROSS));
  SUN_MAP.sunMapAlong.value.set(ax, az);
  SUN_MAP.sunMapHeights.value = 1;
  shadeOver = (x, z) => {
    const i = Math.floor((x * ax + z * az - u0) / ALONG);
    const j = Math.floor((z * ax - x * az - v0) / ACROSS);
    return i >= 0 && j >= 0 && i < nu && j < nv && dark[j * nu + i] === 1;
  };
}

/** Makes a material read the sun map. Call it once, after the material's own shader changes, if any. `plant`: pines don't shade it. */
export function readSunMap(material: THREE.Material, plant = false): void {
  if (!(material as THREE.MeshStandardMaterial).isMeshStandardMaterial || material.userData.readsSunMap) return;
  material.userData.readsSunMap = true;
  const own: THREE.Material['onBeforeCompile'] | undefined = material.userData.ownShader;
  const key = own ? material.customProgramCacheKey() : '';
  const hook = (shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) => {
    own?.(shader, renderer);
    Object.assign(shader.uniforms, SUN_MAP);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSunAt;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        #ifdef USE_INSTANCING
          vSunAt = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vSunAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSunAt;
        uniform sampler2D sunMap;
        uniform vec4 sunMapArea;
        uniform vec2 sunMapAlong;
        uniform float sunMapHeights;
        uniform mat4 sunMapBox;
        uniform float sunMapUseBox;
        uniform float sunMapBeyond;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec2 at = vec2(dot(vSunAt.xz, sunMapAlong), vSunAt.z * sunMapAlong.x - vSunAt.x * sunMapAlong.y);
          vec2 shade = texture2D(sunMap, (at - sunMapArea.xy) * sunMapArea.zw).rg;
          float sun = shade.r;
          if (sunMapHeights > 0.5) sun = smoothstep(0.0, ${EDGE.toFixed(1)}, vSunAt.y - shade.${plant ? 'r' : 'g'});
          if (sunMapUseBox > 0.5) {
            vec4 c = sunMapBox * vec4(vSunAt, 1.0);
            sun = mix(sun, 1.0, smoothstep(0.02, 0.12, min(min(c.x, 1.0 - c.x), min(c.y, 1.0 - c.y))));
          }
          if (sunMapBeyond > 0.0) sun = mix(1.0, sun, smoothstep(sunMapBeyond * 0.85, sunMapBeyond, length(vViewPosition)));
          reflectedLight.directDiffuse *= sun;
          reflectedLight.directSpecular *= sun;
        }`);
  };
  // Ultra's cascaded shadows put their own hook in this place: environment.ts then runs both.
  material.onBeforeCompile = material.userData.ownShader = hook;
  material.customProgramCacheKey = () => `${key} sun map${plant ? ' plant' : ''}`;
}

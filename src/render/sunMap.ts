import * as THREE from 'three';
import { balancedOf, balancedRock, finRock, finsOf, rockShade } from '../sim/fins.ts';
import type { Stage } from '../sim/stage.ts';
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
 */

/** Metres per pixel of the map. */
const CELL = 2.5;

const noShade = () => texture(new Uint8Array([255]), 1, 1);

const SUN_MAP = {
  sunMap: { value: noShade() },
  /** Where the map begins (x, z), and 1 ÷ its size. */
  sunMapArea: { value: new THREE.Vector4(0, 0, 1, 1) },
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

/** Makes a material read the sun map. Call it once, after the material's own shader changes, if any. */
export function readSunMap(material: THREE.Material): void {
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
        uniform mat4 sunMapBox;
        uniform float sunMapUseBox;
        uniform float sunMapBeyond;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          float sun = texture2D(sunMap, (vSunAt.xz - sunMapArea.xy) * sunMapArea.zw).r;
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
  material.customProgramCacheKey = () => `${key} sun map`;
}

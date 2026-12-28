import * as THREE from 'three';
import type { StripesId } from './paints.ts';
import { stripesOf } from './paints.ts';

/** A band that is nowhere on the car. */
const NOWHERE = [9, 9] as const;

/**
 * Racing stripes, calculated while the paint is drawn: a shader is the small program that works out
 * the colour of every pixel, and Three.js lets a material add lines to its own. Ours knows where on
 * the car the pixel lies, and mixes in the stripes' colour when that is inside a band. So there is
 * no picture to load, and the edges are sharp from any distance.
 */
export class Stripes {
  /** Shared with the shader: a change here shows from the next frame on. */
  readonly #uniforms = {
    stripeBands: { value: new THREE.Vector4(...NOWHERE, ...NOWHERE) },
    stripeMirrored: { value: 0 },
    stripeColour: { value: new THREE.Color() },
  };

  constructor(paint: THREE.Material) {
    const hook = (shader: THREE.WebGLProgramParametersWithUniforms) => {
      Object.assign(shader.uniforms, this.#uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vOnCar;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOnCar = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${DECLARATIONS}`)
        .replace('#include <color_fragment>', `#include <color_fragment>${MIX}`);
    };
    // Ultra's cascaded shadows put their own hook in this place: environment.ts then runs both.
    paint.onBeforeCompile = paint.userData.ownShader = hook;
    // Three.js shares one program between materials whose hooks look the same.
    paint.customProgramCacheKey = () => 'stripes';
  }

  /** `colour`: "#rrggbb". */
  set(id: StripesId, colour: string): void {
    const { bands, mirrored } = stripesOf(id);
    // A mirrored band from 0 starts well before it, or its soft edge would show as a thin line in the middle.
    const [a, b] = [0, 1].map((i) => bands[i] ?? NOWHERE).map(([from, to]) => [mirrored && from === 0 ? -1 : from, to]);
    this.#uniforms.stripeBands.value.set(a[0], a[1], b[0], b[1]);
    this.#uniforms.stripeMirrored.value = mirrored ? 1 : 0;
    this.#uniforms.stripeColour.value.set(colour);
  }
}

/** fwidth: how much `v` changes from one pixel to the next, so an edge is always about a pixel soft. */
const DECLARATIONS = `
varying vec3 vOnCar;
uniform vec4 stripeBands;
uniform float stripeMirrored;
uniform vec3 stripeColour;
float stripeBand(float v, vec2 band) {
  float soft = max(fwidth(v) * 0.75, 1e-4);
  return smoothstep(band.x - soft, band.x + soft, v) * (1.0 - smoothstep(band.y - soft, band.y + soft, v));
}`;

const MIX = `
float across = mix(vOnCar.z, abs(vOnCar.z), stripeMirrored);
diffuseColor.rgb = mix(diffuseColor.rgb, stripeColour, max(stripeBand(across, stripeBands.xy), stripeBand(across, stripeBands.zw)));`;

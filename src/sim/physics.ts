import type RAPIER from '@dimforge/rapier3d-compat';

/** The simulation's fixed time step: 60 ticks per second. */
export const TICK_SECONDS = 1 / 60;

/** m/s², pointing down. */
export const GRAVITY = 9.81;

export type Rapier = typeof RAPIER;

let loaded: Promise<Rapier> | undefined;

/**
 * Loads Rapier (the physics engine, compiled to WebAssembly) once, in the browser or in Node.
 * Everything that uses Rapier awaits this first. The dynamic import gives Rapier its own file
 * in the build (about 4 MB, mostly the WebAssembly as text), downloaded alongside Three.js and
 * cached separately from the game code.
 */
export function loadPhysics(): Promise<Rapier> {
  loaded ??= import('@dimforge/rapier3d-compat').then(async ({ default: rapier }) => {
    await rapier.init();
    return rapier;
  });
  return loaded;
}

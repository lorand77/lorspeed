import { REVISION } from 'three';
import { startTestScene } from './render/testScene.ts';
import { loadPhysics } from './sim/physics.ts';

const debug = document.getElementById('debug')!;
debug.textContent = 'Loading…';

try {
  const [rapier] = await Promise.all([loadPhysics(), startTestScene(document.body)]);
  debug.textContent = `three r${REVISION} · rapier ${rapier.version()}`;
  // Tells tools/shot.py the page is ready to be photographed.
  document.documentElement.dataset.ready = '1';
} catch (error) {
  debug.textContent = `Failed to start: ${String(error)}`;
  document.documentElement.dataset.ready = 'error';
  throw error;
}

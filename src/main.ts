import { startGame } from './game.ts';

const debug = document.getElementById('debug')!;
debug.textContent = 'Loading…';

// URL options for screenshots: ?demo=4 (drive 4 s first), &steer=0.3, &cam=bonnet
const params = new URLSearchParams(location.search);
const demo = Number(params.get('demo') ?? 0);
const cam = params.get('cam');

try {
  await startGame(document.body, {
    demoSeconds: demo > 0 ? demo : undefined,
    demoSteer: Number(params.get('steer') ?? 0),
    camera: cam === 'bonnet' ? 'bonnet' : cam === 'chase' ? 'chase' : undefined,
  });
  // Tells tools/shot.py the page is ready to be photographed.
  document.documentElement.dataset.ready = '1';
} catch (error) {
  debug.textContent = `Failed to start: ${String(error)}`;
  document.documentElement.dataset.ready = 'error';
  throw error;
}

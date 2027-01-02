import { startGame } from './game.ts';
import { OFF } from './render/switches.ts';
import { showError, watchErrors } from './ui/errors.ts';

watchErrors();
if (OFF.has('blur')) document.documentElement.classList.add('no-blur');

const debug = document.getElementById('debug')!;
debug.textContent = 'Loading…';

// URL options: ?stage=tuscany-2 (drive it straight away; test: milestone 1's test ground;
// daily: today's Daily Stage),
// ?debug=1 (information line); for screenshots: ?menu=stages (main, stages, boards, achievements, car, account, controls, settings, credits, legal;
// pause with a stage), ?demo=20 (drive 20 s first; the autopilot on stages), &steer=0.3, &hb=3 (handbrake after 3 s),
// &cam=bonnet|orbit, &angle=0.7 (orbit angle, held), &hud=0, &eye=x,y,z&at=x,y,z (fixed camera);
// &ghost=1.5 (with demo or bench: race the autopilot's own drive, started 1.5 s earlier);
// &line=1 (the racing line; a demo then drives briskly); &dot=1 (the steering dot);
// ?updated=2: the game loaded itself again to get that version of the driving (game.ts);
// ?bench=1 (or ?bench=tuscany-2): the autopilot drives the stage, fps results at the finish.
const params = new URLSearchParams(location.search);
const bench = params.get('bench');
const demo = Number(params.get('demo') ?? 0);
const cam = params.get('cam');
const menu = params.get('menu');
const MENUS = ['main', 'stages', 'boards', 'achievements', 'profile', 'car', 'account', 'controls', 'settings', 'credits', 'legal', 'pause'] as const;
/** "x,y,z" → a point. */
const point = (text: string | null): [number, number, number] | undefined => {
  const v = text?.split(',').map(Number);
  return v && v.length === 3 && v.every(Number.isFinite) ? [v[0], v[1], v[2]] : undefined;
};

try {
  await startGame(document.body, {
    stage: params.get('stage') ?? (bench && bench !== '1' ? bench : undefined),
    bench: bench !== null,
    menu: MENUS.find((m) => m === menu),
    updatedTo: params.has('updated') ? Number(params.get('updated')) : undefined,
    debug: params.has('debug'),
    demoSeconds: demo > 0 ? demo : undefined,
    demoSteer: Number(params.get('steer') ?? 0),
    demoHandbrake: params.has('hb') ? Number(params.get('hb')) : undefined,
    ghostLead: params.has('ghost') ? Number(params.get('ghost')) : undefined,
    line: params.has('line'),
    dot: params.has('dot'),
    camera: cam === 'bonnet' || cam === 'chase' || cam === 'orbit' ? cam : undefined,
    orbitAngle: params.has('angle') ? Number(params.get('angle')) : undefined,
    hideHud: params.get('hud') === '0',
    eye: point(params.get('eye')),
    at: point(params.get('at')),
  });
  // Tells tools/shot.py the page is ready to be photographed.
  document.documentElement.dataset.ready = '1';
} catch (error) {
  debug.textContent = '';
  showError('The game failed to start', error);
}

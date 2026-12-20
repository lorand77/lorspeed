import * as THREE from 'three';
import { EngineSound } from './audio/engineSound.ts';
import { Controls, type Device } from './input/controls.ts';
import { CameraRig } from './render/cameras.ts';
import { CarView } from './render/carView.ts';
import { createRenderer, Environment } from './render/environment.ts';
import { buildGroundView } from './render/groundView.ts';
import { NO_INPUT, type CarInput } from './sim/input.ts';
import { FixedStep } from './sim/loop.ts';
import { TICK_SECONDS } from './sim/physics.ts';
import { testGround } from './sim/testGround.ts';
import { SimWorld } from './sim/world.ts';

export type GameOptions = {
  /** For screenshots: drive this many seconds with a scripted input before the first frame. */
  demoSeconds?: number;
  demoSteer?: number;
  camera?: 'chase' | 'bonnet';
};

const HELP: Record<Device, string> = {
  gamepad: 'RT gas · LT brake / reverse · A handbrake · X reset · Y camera · B look back · View restart · Menu pause',
  keyboard: 'W/↑ gas · S/↓ brake / reverse · A/D or ←/→ steer · Space handbrake · Backspace reset · C camera · B look back · R restart · Esc pause',
};

/** Milestone 1: the Asti on the test ground. Sets up everything and runs the frame loop. */
export async function startGame(container: HTMLElement, options: GameOptions = {}): Promise<void> {
  const renderer = createRenderer(container);
  const scene = new THREE.Scene();
  const sim = await SimWorld.create(testGround());
  const [environment, carView, sound] = await Promise.all([
    Environment.load(scene),
    CarView.load(sim.car.state),
    EngineSound.load(),
  ]);
  scene.add(buildGroundView(sim.ground, renderer), carView.root);

  const rig = new CameraRig();
  rig.setAspect(window.innerWidth / window.innerHeight);
  if (options.camera) rig.mode = options.camera;
  rig.snap(sim.car.state.rotation);
  window.addEventListener('resize', () => {
    rig.setAspect(window.innerWidth / window.innerHeight);
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const controls = new Controls(window);
  const loop = new FixedStep();
  const hud = document.getElementById('debug')!;
  const help = document.getElementById('help')!;
  const pausedBanner = document.getElementById('paused')!;
  let paused = false;
  let lookBack = false;

  const tick = (input: CarInput) => {
    sim.tick(input);
    carView.push(sim.car.state);
  };
  const afterJump = () => {
    carView.snap(sim.car.state);
    rig.snap(sim.car.state.rotation);
    loop.reset();
  };

  // Screenshot mode: drive a few seconds instantly, then show that moment.
  if (options.demoSeconds) {
    const steer = options.demoSteer ?? 0;
    for (let i = 0; i < options.demoSeconds / TICK_SECONDS; i++) {
      tick({ ...NO_INPUT, throttle: 1, steer: i * TICK_SECONDS > 1 ? steer : 0 });
      rig.update(sim.car.state.position, sim.car.state.rotation, TICK_SECONDS, false);
    }
  }

  // Frame-rate counter for the info line.
  let frames = 0;
  let fps = 0;
  let fpsSince = performance.now();
  let lastTime = -1;

  const frame = (time: number) => {
    const dt = lastTime < 0 ? 0 : Math.min(0.1, (time - lastTime) / 1000);
    lastTime = time;

    controls.poll();
    for (const action of controls.actions()) {
      if (action === 'pause') paused = !paused;
      else if (action === 'camera') rig.toggle();
      else if (action === 'restart') {
        sim.restart();
        afterJump();
        paused = false;
      } else if (action === 'reset') {
        sim.resetCar();
        afterJump();
      }
    }
    lookBack = controls.lookingBack();
    pausedBanner.hidden = !paused;

    const alpha = paused || options.demoSeconds ? 1 : loop.advance(dt, () => tick(controls.carInput(TICK_SECONDS)));
    carView.update(alpha);
    rig.update(carView.root.position, carView.root.quaternion, dt, lookBack);
    environment.follow(carView.root.position);
    sound.setMuted(paused);
    sound.update(sim.car.state.rpm, sim.car.state.load);
    renderer.render(scene, rig.camera);
    controls.endFrame();

    frames++;
    if (time - fpsSince >= 500) {
      fps = (frames * 1000) / (time - fpsSince);
      frames = 0;
      fpsSince = time;
      const s = sim.car.state;
      const gear = s.gear < 0 ? 'R' : String(s.gear);
      hud.textContent = `${Math.round(Math.abs(s.speed) * 3.6)} km/h · gear ${gear} · ${Math.round(s.rpm)} rpm · ${rig.mode} · ${controls.device} · ${Math.round(fps)} fps`;
      const g = controls.gamepad;
      hud.textContent += `\npad: ${g.status}${g.connected ? ` · steer ${g.steer.toFixed(2)} gas ${g.throttle.toFixed(2)} brake ${g.brake.toFixed(2)}` : ''}`;
      if (!sound.running) hud.textContent += '\nsound: click or press a key to hear it';
      help.textContent = HELP[controls.device];
    }
  };
  frame(performance.now());
  renderer.setAnimationLoop(frame);

  // Wait for a drawn frame before reporting ready.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

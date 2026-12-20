import * as THREE from 'three';
import stageIndexUrl from '../assets/stages/index.json?url';
import { EngineSound } from './audio/engineSound.ts';
import { Benchmark } from './bench.ts';
import { WorldSound } from './audio/worldSound.ts';
import { Controls, type Device } from './input/controls.ts';
import { loadBest, recordRun, type Best } from './records.ts';
import { CameraRig, type CameraMode } from './render/cameras.ts';
import { CarView } from './render/carView.ts';
import { createRenderer, Environment } from './render/environment.ts';
import { buildGroundView } from './render/groundView.ts';
import { QUALITY } from './render/quality.ts';
import { buildStageView, type GroundDrawing } from './render/stageView.ts';
import { TyreEffects } from './render/tyreEffects.ts';
import { loadSettings, saveSettings } from './settings.ts';
import { Autopilot } from './sim/autopilot.ts';
import { NO_INPUT, type CarInput } from './sim/input.ts';
import { FixedStep } from './sim/loop.ts';
import { TICK_SECONDS } from './sim/physics.ts';
import { RESET_PENALTY_SECONDS, StageRun, type RunEvent } from './sim/run.ts';
import { Stage, type StageData } from './sim/stage.ts';
import type { StageSummary } from './sim/stageIndex.ts';
import { testGround } from './sim/testGround.ts';
import { CAR } from './sim/tuning.ts';
import { SimWorld } from './sim/world.ts';
import { Hud, type FinishButton } from './ui/hud.ts';
import { Menus, type MenuScreen } from './ui/menus.ts';

export type GameOptions = {
  /** Drive this stage straight away, without the menus; 'test' = milestone 1's test ground. */
  stage?: string;
  /** Open this menu screen first (screenshots); 'pause' needs a stage. */
  menu?: MenuScreen;
  /** For screenshots: drive this many seconds before the first frame (the autopilot on stages). */
  demoSeconds?: number;
  demoSteer?: number;
  /** Test ground demo: pull the handbrake after this many seconds (slides, smoke). */
  demoHandbrake?: number;
  camera?: CameraMode;
  /** Orbit camera: start at this angle (radians, 0 = in front) and stay there (screenshots). */
  orbitAngle?: number;
  /** A fixed camera for pictures: where it is and what it looks at (world x, y, z). */
  eye?: [number, number, number];
  at?: [number, number, number];
  /** No HUD, help or banners (clean pictures for mockups). */
  hideHud?: boolean;
  /** Show the information line (speed, rpm, fps…); I toggles it. */
  debug?: boolean;
  /** Benchmark: the autopilot drives the stage in real time, the results show at the finish. */
  bench?: boolean;
};

const STAGE_FILES = import.meta.glob<string>(['../assets/stages/*.json', '!../assets/stages/index.json'], { query: '?url', import: 'default', eager: true });

const HELP: Record<Device, string> = {
  gamepad: 'RT gas · LT brake / reverse · A handbrake · X reset to road (+5 s) · Y camera · B look back · View restart · Menu pause',
  keyboard: 'W/↑ gas · S/↓ brake / reverse · A/D or ←/→ steer · Space handbrake · Backspace reset to road (+5 s) · C camera · B look back · R restart · Esc pause',
};

/** How long "GO" stays on screen, ms. */
const GO_SHOWN = 800;
/** The finish screen ignores buttons this long, ms (A is also the handbrake). */
const FINISH_BUTTONS_AFTER = 700;
/** Behind the menus the car is settled this long before it is shown, s. */
const SETTLE_SECONDS = 1.5;
const HOLD: CarInput = { ...NO_INPUT, handbrake: true };

/**
 * Vibration (subtle): a light buzz off the road, a thump on landing after a jump, a tap at
 * checkpoints and a longer one at the finish.
 */
const RUMBLE = {
  offRoadGrip: 0.9,
  offRoadEvery: 100, // ms between buzz updates (each lasts a little longer, so they overlap)
  minAirTicks: 15, // a quarter second in the air before a landing thumps
};

/** One stage (or the test ground): its physics world and its scenery. */
type Session = {
  id: string;
  stage: Stage | null;
  sim: SimWorld;
  view: GroundDrawing;
};

/** Where the game is: menus over the car at the start, driving, or paused over the frozen run. */
type Mode = 'menu' | 'driving' | 'paused';

async function loadStage(id: string): Promise<Stage> {
  const url = STAGE_FILES[`../assets/stages/${id}.json`];
  if (!url) throw new Error(`No stage "${id}"`);
  return new Stage((await (await fetch(url)).json()) as StageData);
}

/** Frees what the GPU holds for a stage's scenery (geometry, materials, textures). */
function disposeView(view: THREE.Object3D): void {
  view.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) value.dispose();
      m.dispose();
    }
  });
}

/** Sets up the game (renderer, car, sound, menus), opens the first screen and runs the frame loop. */
export async function startGame(container: HTMLElement, options: GameOptions = {}): Promise<void> {
  const stages = (await (await fetch(stageIndexUrl)).json()) as StageSummary[];
  const settings = loadSettings();

  const quality = () => QUALITY[settings.graphics];
  const renderer = createRenderer(container);
  const scene = new THREE.Scene();
  await document.fonts.load('700 20px "Barlow Semi Condensed"'); // the banners are drawn with it

  const openSession = async (id: string): Promise<Session> => {
    const stage = id === 'test' ? null : await loadStage(id);
    const sim = await SimWorld.create(stage ? stage.ground() : testGround());
    const view = stage ? await buildStageView(stage, renderer, quality()) : { root: buildGroundView(sim.ground, renderer), update: () => {} };
    return { id, stage, sim, view };
  };
  let session = await openSession(options.stage ?? stages[0].id);

  const [environment, carView, sound] = await Promise.all([Environment.load(scene), CarView.load(session.sim.car.state), EngineSound.load()]);
  const world = await WorldSound.load(sound.context, sound.master);
  const tyres = new TyreEffects();
  scene.add(session.view.root, carView.root, tyres.root);

  const rig = new CameraRig();
  rig.setAspect(window.innerWidth / window.innerHeight);
  /**
   * Prepares every shader of the scene now, while loading. The graphics card turns each material
   * into a small program the first time it is drawn, which can take from tens of milliseconds to
   * seconds; done lazily, the game would freeze the first time something new comes into view.
   */
  const prepare = () => renderer.compileAsync(scene, rig.camera);
  await prepare();
  if (options.orbitAngle !== undefined) rig.orbitAngle = options.orbitAngle;
  const followGround = () => {
    const stage = session.stage;
    rig.ground = stage ? (x, z) => stage.terrainHeight(x, z) : null;
  };
  followGround();
  /** The driving camera the player chose last (Y / C switches). */
  let driveCamera: CameraMode = options.camera === 'bonnet' ? 'bonnet' : 'chase';
  window.addEventListener('resize', () => {
    rig.setAspect(window.innerWidth / window.innerHeight);
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const controls = new Controls(window);
  const gamepad = controls.gamepad;
  const loop = new FixedStep();
  const hud = new Hud(container);
  const info = document.getElementById('debug')!;
  const help = document.getElementById('help')!;
  const loading = document.getElementById('loading')!;
  info.hidden = !options.debug;
  if (options.hideHud) container.classList.add('no-hud');

  /** The graphics preset the current drawing was made with. */
  let drawnWith = settings.graphics;
  const applySettings = () => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality().pixelRatio));
    environment.setQuality(quality());
    if (settings.graphics !== drawnWith) void redraw();
    gamepad.deadZone = settings.deadZone / 100;
    gamepad.sensitivity = settings.steering;
    sound.setVolume(settings.volume / 100);
  };
  applySettings();
  const vibrate = (strong: number, weak: number, ms: number) => {
    if (settings.vibration && controls.device === 'gamepad') gamepad.rumble(strong, weak, ms);
  };

  let mode: Mode = 'menu';
  let run: StageRun | null = null;
  let best: Best | null = null;
  const events: RunEvent[] = [];
  let goUntil = 0;
  let finishedAt = 0;
  /** A stage is loading: nothing to press. */
  let busy = false;
  // For vibration, from the ticks: time in the air, a landing to report, share of wheels on grass.
  let airTicks = 0;
  let landing = 0;
  let offRoad = 0;
  let nextBuzz = 0;
  // Benchmark mode: who drives and what is measured (both new for each run).
  let autopilot: Autopilot | null = null;
  let benchmark: Benchmark | null = null;

  const tick = (input: CarInput) => {
    const { sim } = session;
    const state = sim.car.state;
    sim.tick(mode !== 'driving' ? HOLD : run ? run.carInput(input, state) : input);
    carView.push(state);
    if (mode === 'driving') tyres.tick(state, TICK_SECONDS);
    const event = mode === 'driving' ? run?.update(state) : undefined;
    if (event) events.push(event);
    const grounded = state.wheels.filter((w) => w.onGround);
    if (grounded.length === 0) airTicks++;
    else {
      if (airTicks >= RUMBLE.minAirTicks) landing = Math.max(landing, Math.min(1, airTicks / 60));
      airTicks = 0;
    }
    offRoad = grounded.filter((w) => w.grip < RUMBLE.offRoadGrip).length / state.wheels.length;
  };
  const afterJump = () => {
    carView.snap(session.sim.car.state);
    rig.snap(session.sim.car.state.rotation);
    loop.reset();
    airTicks = 0;
    landing = 0;
  };

  /** A new run from the start line (or the test ground's start). */
  const restart = () => {
    session.sim.restart();
    afterJump();
    run = session.stage ? new StageRun(session.stage) : null;
    best = session.stage ? loadBest(session.stage.id) : null;
    events.length = 0;
    hud.reset();
    tyres.clear();
    if (options.bench && session.stage) {
      autopilot = new Autopilot(session.stage);
      benchmark = new Benchmark();
    }
    mode = 'driving';
    rig.mode = driveCamera;
    menus.close();
  };

  /** Back to the menus: the car waits at the start line, the camera circles it. */
  const toMenu = (screen: MenuScreen) => {
    mode = 'menu';
    session.sim.restart();
    for (let i = 0; i < SETTLE_SECONDS / TICK_SECONDS; i++) tick(HOLD);
    afterJump();
    run = null;
    autopilot = benchmark = null;
    hud.reset();
    tyres.clear();
    rig.mode = 'orbit';
    menus.open(screen, session.id);
  };

  /** Draws the current stage again (after the graphics preset changed). */
  const redraw = async () => {
    const { stage } = session;
    drawnWith = settings.graphics;
    if (!stage) return;
    const old = session.view;
    const view = await buildStageView(stage, renderer, quality());
    if (session.stage !== stage) return disposeView(view.root); // the stage changed meanwhile
    scene.remove(old.root);
    disposeView(old.root);
    session.view = view;
    scene.add(view.root);
    await prepare();
  };

  /** Loads another stage in place of the current one. */
  const switchStage = async (id: string) => {
    loading.hidden = false;
    try {
      const next = await openSession(id);
      drawnWith = settings.graphics;
      scene.remove(session.view.root);
      disposeView(session.view.root);
      session.sim.free();
      session = next;
      scene.add(session.view.root);
      followGround();
      await prepare();
    } finally {
      loading.hidden = true;
    }
  };

  const drive = async (id: string) => {
    if (busy) return;
    busy = true;
    menus.close();
    try {
      if (id !== session.id) await switchStage(id);
      restart();
    } finally {
      busy = false;
    }
  };

  const resetToRoad = () => {
    const { stage, sim } = session;
    if (!stage || !run) {
      sim.resetCar();
      afterJump();
      return;
    }
    const s = run.resetPoint();
    if (s === null) return;
    sim.placeCar(stage.pose(s, CAR.resetHeight));
    afterJump();
    hud.penalty(RESET_PENALTY_SECONDS);
  };

  const pause = () => {
    mode = 'paused';
    menus.setPauseLabel(session.stage ? `${session.stage.data.region} · ${session.stage.name}` : 'Test ground');
    menus.open('pause');
  };
  const resume = () => {
    menus.close();
    mode = 'driving';
    loop.reset();
  };

  const finishButton = (button: FinishButton) => {
    if (performance.now() < finishedAt + FINISH_BUTTONS_AFTER) return;
    if (button === 'retry') restart();
    else if (button === 'next') {
      const i = stages.findIndex((s) => s.id === session.id);
      void drive(stages[(i + 1) % stages.length].id);
    } else toMenu('stages');
  };
  hud.onFinishButton = finishButton;

  const menus = new Menus(container, stages, settings, gamepad, {
    drive: (id) => void drive(id),
    resume,
    restart,
    quit: () => toMenu('main'),
    settingsChanged: () => {
      saveSettings(settings);
      applySettings();
    },
  });

  if (options.stage || options.demoSeconds || options.bench) restart();
  else toMenu(options.menu ?? 'main');
  if (options.camera === 'orbit') rig.mode = 'orbit';

  // Screenshot mode: drive a few seconds instantly, then show that moment.
  if (options.demoSeconds) {
    const driver = session.stage ? new Autopilot(session.stage) : null;
    const steer = options.demoSteer ?? 0;
    for (let i = 0; i < options.demoSeconds / TICK_SECONDS; i++) {
      tick(driver ? driver.input(session.sim.car.state) : { ...NO_INPUT, throttle: 1, steer: i * TICK_SECONDS > 1 ? steer : 0, handbrake: options.demoHandbrake !== undefined && i * TICK_SECONDS > options.demoHandbrake });
      rig.update(session.sim.car.state.position, session.sim.car.state.rotation, TICK_SECONDS, false);
    }
  }
  if (options.menu === 'pause' && (mode as Mode) === 'driving') pause();

  // Frame-rate counter for the information line.
  let frames = 0;
  let fps = 0;
  let fpsSince = performance.now();
  let lastTime = -1;

  const frame = (time: number) => {
    const workStart = performance.now();
    const frameMs = lastTime < 0 ? 0 : time - lastTime;
    // Never negative: the browser's frame time can be a little earlier than the time the first
    // frame was drawn with (by hand, after a long start-up), which would swing the camera.
    const dt = lastTime < 0 ? 0 : Math.min(0.1, Math.max(0, (time - lastTime) / 1000));
    lastTime = time;

    controls.poll();
    if (busy) {
      // Loading a stage: nothing to press.
    } else if (mode !== 'driving') menus.update(controls.nav(time), controls.device);
    else {
      const finished = run?.phase === 'finished';
      if (finished) {
        if (controls.menuPressed('confirm')) finishButton('retry');
        else if (controls.menuPressed('next')) finishButton('next');
        else if (controls.menuPressed('back')) finishButton('menu');
      }
      for (const action of controls.actions()) {
        if ((mode as Mode) !== 'driving') break; // pause() changed it
        if (action === 'pause' && !finished) pause();
        else if (action === 'camera') driveCamera = rig.mode = rig.mode === 'chase' ? 'bonnet' : 'chase';
        else if (action === 'restart') restart();
        else if (action === 'reset' && !finished) resetToRoad();
      }
    }
    if (controls.keyboard.wasPressed('KeyI')) info.hidden = !info.hidden;

    const frozen = mode === 'paused' || options.demoSeconds !== undefined || busy;
    const alpha = frozen ? 1 : loop.advance(dt, () => tick(autopilot ? autopilot.input(session.sim.car.state) : controls.carInput(TICK_SECONDS)));
    // After the ticks: the session may have changed (a stage loaded).
    const { stage } = session;
    const state = session.sim.car.state;

    // What happened in this frame's ticks.
    for (const event of events) {
      if (!stage || !run) break;
      if (event.kind === 'go') goUntil = run.time < 0.5 ? time + GO_SHOWN : 0;
      else if (event.kind === 'checkpoint') {
        hud.checkpoint(event.index, stage.data.checkpoints.length, event.time, best?.splits[event.index] ?? null);
        vibrate(0.25, 0.35, 120);
      } else if (event.kind === 'finish' && benchmark) {
        finishedAt = performance.now();
        hud.showBenchmark(`${stage.data.region} · ${stage.name}`, benchmark.report(deviceLines()), controls.device);
      } else if (event.kind === 'finish') {
        const previous = recordRun(stage.id, event.time, run.splits);
        finishedAt = performance.now();
        hud.showFinish({ stageLabel: `${stage.data.region} · ${stage.name}`, time: event.time, previousBest: previous?.time ?? null, resets: run.resets, device: controls.device });
        vibrate(0.6, 0.6, 350);
      }
    }
    events.length = 0;

    // Vibration while driving.
    if (mode === 'driving' && !frozen) {
      if (landing > 0) {
        vibrate(0.35 + 0.65 * landing, 0.3, 120 + 180 * landing);
        landing = 0;
        nextBuzz = time + 250;
      } else if (offRoad > 0 && Math.abs(state.speed) > 3 && time >= nextBuzz) {
        const strength = offRoad * Math.min(1, Math.abs(state.speed) / 25);
        vibrate(0.05 * strength, 0.12 + 0.25 * strength, RUMBLE.offRoadEvery + 60);
        nextBuzz = time + RUMBLE.offRoadEvery;
      }
    }

    carView.update(alpha);
    tyres.update(mode === 'paused' ? 0 : dt);
    const holdAngle = options.orbitAngle !== undefined && mode !== 'driving';
    rig.update(carView.root.position, carView.root.quaternion, holdAngle ? 0 : dt, mode === 'driving' && controls.lookingBack());
    if (options.eye && options.at) {
      rig.camera.position.set(...options.eye);
      rig.camera.lookAt(...options.at);
    }
    environment.follow(carView.root.position);
    session.view.update(rig.camera.position);
    renderer.render(scene, rig.camera);
    sound.setMuted(mode !== 'driving' || busy);
    sound.update(state.rpm, state.load);
    world.setMuted(mode !== 'driving' || busy);
    world.update(state);

    container.classList.toggle('in-menu', mode !== 'driving');
    if (run) {
      hud.update(run.time, state.speed * 3.6);
      hud.countdown(run.phase === 'countdown' ? String(Math.ceil(run.countdown)) : time < goUntil ? 'GO' : null);
    } else hud.update(0, state.speed * 3.6);
    help.hidden = !(mode === 'driving' && (run?.phase === 'countdown' || !run));
    controls.endFrame();

    // Benchmark: measure the frames of the run itself (not the countdown or the finish screen).
    if (benchmark && run?.phase === 'running' && mode === 'driving' && frameMs > 0) {
      const { calls, triangles } = renderer.info.render;
      benchmark.frame(frameMs, performance.now() - workStart, run.progress, calls, triangles);
    }

    frames++;
    if (time - fpsSince >= 500) {
      fps = (frames * 1000) / (time - fpsSince);
      frames = 0;
      fpsSince = time;
      const gear = state.gear < 0 ? 'R' : String(state.gear);
      info.textContent = `${Math.round(Math.abs(state.speed) * 3.6)} km/h · gear ${gear} · ${Math.round(state.rpm)} rpm · ${rig.mode} · ${controls.device} · ${Math.round(fps)} fps`;
      if (run && stage) info.textContent += `\n${stage.id} · ${run.progress.toFixed(0)} of ${stage.length.toFixed(0)} m`;
      info.textContent += `\npad: ${gamepad.status}${gamepad.connected ? ` · steer ${gamepad.steer.toFixed(2)} gas ${gamepad.throttle.toFixed(2)} brake ${gamepad.brake.toFixed(2)}` : ''}`;
      help.textContent = HELP[controls.device] + (sound.running ? '' : '\nClick or press a key for sound');
    }
  };
  /** For the benchmark's results: what was measured on. */
  const deviceLines = () => {
    const gl = renderer.getContext();
    const named = gl.getExtension('WEBGL_debug_renderer_info');
    // Some browsers name the graphics card only through the extension, others in RENDERER.
    const gpu = String((named && gl.getParameter(named.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER));
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    return [
      `Graphics ${settings.graphics}: ${size.x} × ${size.y} pixels drawn (window ${window.innerWidth} × ${window.innerHeight}, × ${renderer.getPixelRatio()})`,
      `Graphics card: ${gpu}`,
      `Browser: ${navigator.userAgent}`,
    ];
  };

  frame(performance.now());
  renderer.setAnimationLoop(frame);

  // Wait for a drawn frame before reporting ready.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

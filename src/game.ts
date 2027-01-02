import * as THREE from 'three';
import stageIndexUrl from '../assets/stages/index.json?url';
import { earnedText } from './achievements.ts';
import { EngineSound } from './audio/engineSound.ts';
import { Benchmark, FRAME_PARTS, GraphicsTimer, type FramePart } from './bench.ts';
import { Music } from './audio/music.ts';
import { musicLevel } from './audio/musicLevel.ts';
import { WorldSound } from './audio/worldSound.ts';
import { Ghosts } from './ghosts.ts';
import { byTouch, Controls, type Device } from './input/controls.ts';
import { Account, type RunPost, type TryPost } from './net/account.ts';
import { canFillScreen, fillScreen, heldUpright, isBrave } from './phone.ts';
import { loadBest, recordRun, type Best } from './records.ts';
import { KeepAwake } from './wakeLock.ts';
import { CameraRig, type CameraMode } from './render/cameras.ts';
import { CarView } from './render/carView.ts';
import { lookOf } from './render/looks.ts';
import { paintOf, stripePaintOf } from './render/paints.ts';
import { createRenderer, Environment, graphicsCardName } from './render/environment.ts';
import { GhostView } from './render/ghostView.ts';
import { buildGroundView } from './render/groundView.ts';
import { QUALITY, startingPreset, type QualityName } from './render/quality.ts';
import { OFF } from './render/switches.ts';
import { RacingLineView } from './render/racingLineView.ts';
import { buildStageView, type GroundDrawing } from './render/stageView.ts';
import { TyreEffects } from './render/tyreEffects.ts';
import { GRAPHICS, loadSettings, saveSettings } from './settings.ts';
import { Autopilot, BRISK } from './sim/autopilot.ts';
import { shiftHint } from './sim/drivetrain.ts';
import { NO_INPUT, type CarInput } from './sim/input.ts';
import { dayOfDaily } from './sim/daily.ts';
import { decodeGhost, GhostRecorder } from './sim/ghost.ts';
import { gripLimit } from './sim/gripLimit.ts';
import { HANDLING } from './sim/handling.ts';
import { FixedStep } from './sim/loop.ts';
import { TICK_SECONDS } from './sim/physics.ts';
import { RESET_PENALTY_SECONDS, StageRun, type RunEvent } from './sim/run.ts';
import { Stage, type StageData } from './sim/stage.ts';
import type { StageSummary } from './sim/stageIndex.ts';
import { testGround } from './sim/testGround.ts';
import { CAR } from './sim/tuning.ts';
import { SimWorld } from './sim/world.ts';
import { racingLine } from './sim/racingLine.ts';
import { setDeviceDescription, showError, showNotice } from './ui/errors.ts';
import { formatTime, Hud, type FinishButton, type FinishInfo } from './ui/hud.ts';
import { UpdatePopup } from './ui/updatePopup.ts';
import { Menus, type AccountTab, type MenuScreen } from './ui/menus.ts';

export type GameOptions = {
  /** Drive this stage straight away, without the menus; 'test' = milestone 1's test ground. */
  stage?: string;
  /** Open this menu screen first (screenshots); 'pause' needs a stage. */
  menu?: MenuScreen;
  /** The page just loaded itself again to get this version of the driving (src/sim/handling.ts). */
  updatedTo?: number;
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
  /** Demo and benchmark: race a ghost of the autopilot's own drive that started this much earlier, s. */
  ghostLead?: number;
  /** Show the racing line, whatever the settings say (screenshots). */
  line?: boolean;
  /** Show the steering dot, whatever the settings say (screenshots). */
  dot?: boolean;
};

const STAGE_FILES = import.meta.glob<string>(['../assets/stages/*.json', '!../assets/stages/index.json'], { query: '?url', import: 'default', eager: true });

/** While driving on a phone the buttons say what they do. */
const HELP: Record<Exclude<Device, 'tilt' | 'touch'>, string> = {
  gamepad: 'RT gas · LT brake / reverse · A handbrake · X reset to road (+5 s) · Y camera · B look back · View restart · Menu pause',
  keyboard: 'W/↑ gas · S/↓ brake / reverse · A/D or ←/→ steer · Space handbrake · Backspace reset to road (+5 s) · C camera · B look back · R restart · Esc pause',
};
/** A line above it with the manual gearbox. */
const HELP_GEARS: typeof HELP = {
  gamepad: 'Manual gearbox: RB shift up · LB shift down',
  keyboard: 'Manual gearbox: E shift up · Q shift down',
};

/** Set (in this tab only) while the page reloads one graphics preset lower; the next start says so. */
const STEPPED_DOWN = 'lorspeed.steppedDown';
/** When the graphics card last stopped drawing in this tab (Date.now()). */
const LOST_AT = 'lorspeed.graphicsLostAt';
const CARD_TIME = new URLSearchParams(globalThis.location?.search ?? '').has('cardtime');
const PRESET_NAMES: Record<QualityName, string> = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };

/** How long "GO" stays on screen, ms. */
const GO_SHOWN = 800;
/** The finish screen ignores buttons this long, ms (A is also the handbrake). */
const FINISH_BUTTONS_AFTER = 700;
/** How long "The game has been updated" shows before the page loads itself again, ms. */
const UPDATE_SHOWN = 2500;
/** Behind the menus the car is settled this long before it is shown, s. */
const SETTLE_SECONDS = 1.5;
const HOLD: CarInput = { ...NO_INPUT, handbrake: true };

/**
 * Vibration (subtle): a light buzz off the road, a thump on landing after a jump, a knock at a post
 * or flag hit, a tap at checkpoints and a longer one at the finish.
 */
const RUMBLE = {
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
  // The fixed stages are part of the build; a Daily Stage comes from the server.
  const url = dayOfDaily(id) ? `/api/daily/${id}` : STAGE_FILES[`../assets/stages/${id}.json`];
  if (!url) throw new Error(`No stage "${id}"`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Stage "${id}": the server answered ${res.status}`);
  return new Stage((await res.json()) as StageData);
}

/** What the finish screen and the pause menu call a stage. */
const stageLabel = ({ data }: Stage) => `${dayOfDaily(data.id) ? 'Daily Stage' : data.region} · ${data.name}`;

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
  /** Who is playing (logged in, a guest, or no server): asked while the rest loads. */
  const account = new Account();
  const accountReady = account.start();
  /** What the game runs on: picks the first preset (the Xbox starts on Low), and goes into the benchmark's results and the error panel. */
  const gpu = graphicsCardName();
  const settings = loadSettings(startingPreset(gpu));

  const quality = () => QUALITY[settings.graphics];
  const renderer = createRenderer(container, quality().antialias);
  const keepAwake = new KeepAwake();
  const deviceLines = () => {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    return [
      `Graphics ${settings.graphics}: ${size.x} × ${size.y} pixels drawn (window ${window.innerWidth} × ${window.innerHeight}, × ${renderer.getPixelRatio()})`,
      `Graphics card: ${gpu}`,
      `Browser: ${navigator.userAgent}`,
      `Screen kept awake: ${keepAwake.status}`,
      // So a photo of the results says which switches (?off=…) the run had.
      `Address: ${location.pathname}${location.search}`,
    ];
  };
  setDeviceDescription(deviceLines);
  /** Frames drawn so far: tells whether the first frame was already too much, or something later. */
  let framesDrawn = 0;
  /**
   * The browser can take the 3D canvas away ("WebGL context lost"): graphics memory full (the
   * Xbox's Edge on Medium), a driver reset, or a phone putting a hidden page away. Then start
   * again, one preset lower if the page was on screen, once the browser gives the graphics back
   * (it did within 8 s on the Xbox) or after 10 s. A reload rather than rebuilding in place: it
   * also frees all memory. Already on Low: start again on Low, but a second loss within two
   * minutes shows the error panel (something else is wrong).
   */
  renderer.domElement.addEventListener('webglcontextlost', () => {
    // No more frames: once the graphics come back, drawing would need the shapes again, and their
    // JavaScript copies are gone (src/render/stageView.ts).
    renderer.setAnimationLoop(null);
    const shown = document.visibilityState === 'visible';
    const lower = GRAPHICS[GRAPHICS.indexOf(settings.graphics) - 1];
    const lostRecently = Date.now() - Number(sessionStorage.getItem(LOST_AT) ?? 0) < 120_000;
    sessionStorage.setItem(LOST_AT, String(Date.now()));
    if (shown && !lower && lostRecently) {
      const { memory } = renderer.info;
      const when = `after ${framesDrawn} frames, ${(performance.now() / 1000).toFixed(1)} s after the page opened`;
      showError(`The graphics card stopped drawing (WebGL context lost) ${when} · ${memory.geometries} geometries, ${memory.textures} textures on it`);
      return;
    }
    if (shown && lower) {
      settings.graphics = lower;
      saveSettings(settings);
      sessionStorage.setItem(STEPPED_DOWN, lower);
      showNotice(`The graphics card stopped drawing. Starting again on ${PRESET_NAMES[lower]} graphics…`);
    } else if (shown) showNotice('The graphics card stopped drawing. Starting again…');
    let restarting = false;
    const restart = () => {
      if (restarting) return;
      restarting = true;
      location.reload();
    };
    renderer.domElement.addEventListener('webglcontextrestored', restart);
    setTimeout(restart, 10_000);
  });
  const scene = new THREE.Scene();
  // ?debug=1: the scene for looking at from the browser console (or a test script).
  if (options.debug) Object.assign(globalThis, { lorspeedScene: scene });
  await document.fonts.load('700 20px "Barlow Semi Condensed"'); // the banners are drawn with it

  const openSession = async (id: string, stage: Stage | null): Promise<Session> => {
    const sim = await SimWorld.create(stage ? stage.ground() : testGround());
    const view = stage ? await buildStageView(stage, renderer, quality()) : { root: buildGroundView(sim.ground, renderer), update: () => {} };
    return { id, stage, sim, view };
  };
  let firstStage = options.stage ?? stages[0].id;
  if (firstStage === 'daily') {
    await accountReady;
    if (!account.daily) throw new Error('There is no Daily Stage: the server has none or can’t be reached');
    firstStage = account.daily.stage.id;
  }
  let session = await openSession(firstStage, firstStage === 'test' ? null : await loadStage(firstStage));

  const [environment, carView, sound] = await Promise.all([Environment.load(scene, lookOf(session.stage)), CarView.load(session.sim.car.state), EngineSound.load()]);
  const world = await WorldSound.load(sound.context, sound.master);
  const music = new Music(sound.context, sound.master);
  const tyres = new TyreEffects();
  const ghostView = new GhostView(carView.wholeShape());
  scene.add(session.view.root, carView.root, ghostView.root);
  if (!OFF.has('effects')) scene.add(tyres.root);

  const rig = new CameraRig();
  rig.setAspect(window.innerWidth / window.innerHeight);
  environment.useCamera(rig.camera);
  environment.setQuality(quality()); // before the shaders are prepared: Ultra's cascades change them
  /**
   * Prepares the shaders of `root` now, while loading. The graphics card turns each material into
   * a small program (a shader) the first time it is drawn, which can take from milliseconds to
   * seconds; done lazily, the game would freeze the first time something new comes into view.
   * One object per material at a time, with a pause between: compiling them all in one go can
   * keep the graphics driver busy so long that the browser thinks it hung and resets it (on the
   * Xbox, whose Edge compiles every shader again for Direct3D: "WebGL context lost").
   */
  const prepare = async (root: THREE.Object3D) => {
    environment.prepareMaterials(root);
    const seen = new Set<string>();
    const objects: THREE.Object3D[] = [];
    root.traverse((o) => {
      const material = (o as THREE.Mesh).material;
      if (!material) return;
      // The same material makes a different shader on copies (instancing).
      const key = [material].flat().map((m) => m.uuid).join() + ((o as THREE.InstancedMesh).isInstancedMesh ? 'i' : '');
      if (seen.has(key)) return;
      seen.add(key);
      objects.push(o);
    });
    for (const o of objects) {
      await renderer.compileAsync(o, rig.camera, scene);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  /** Debugging switches (src/render/switches.ts) that act on drawn objects. */
  const applySwitches = (root: THREE.Object3D) =>
    root.traverse((o) => {
      if (OFF.has('casters')) o.castShadow = false;
      if (OFF.has('receivers')) o.receiveShadow = false;
    });
  /**
   * Sends a stage's shapes and pictures to the graphics card now, an eighth at a time over eight
   * frames. Drawing would otherwise send each part the first time it comes into view: most of
   * the stage in one frame (a burst the Xbox's Edge ran out of memory on when a stage loaded),
   * the rest while driving (short freezes). Each eighth is drawn once with nothing hidden or
   * skipped; the loading screen covers it.
   */
  const upload = async (root: THREE.Object3D) => {
    const parts: THREE.Object3D[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) parts.push(o);
    });
    const portion = Math.ceil(parts.length / 8);
    for (let i = 0; i < parts.length; i += portion) {
      const batch = parts.slice(i, i + portion).map((o) => ({ o, visible: o.visible, culled: o.frustumCulled }));
      for (const { o } of batch) {
        o.visible = true;
        o.frustumCulled = false;
      }
      renderer.render(scene, rig.camera);
      for (const { o, visible, culled } of batch) {
        o.visible = visible;
        o.frustumCulled = culled;
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  };
  /** The racing line on the road: drawn for this stage if the settings ask for it (never in the benchmark, whose results are compared). */
  let line: { stage: Stage; view: RacingLineView } | null = null;
  const chooseLine = () => {
    const wanted = !options.bench && (options.line || settings.racingLine);
    const { stage } = session;
    if (line && (!wanted || line.stage !== stage)) {
      scene.remove(line.view.mesh);
      line.view.dispose();
      line = null;
    }
    if (!wanted || !stage || line) return;
    line = { stage, view: new RacingLineView(racingLine(stage)) };
    scene.add(line.view.mesh);
  };
  chooseLine(); // before the shaders are prepared
  await prepare(scene);
  applySwitches(scene);
  await upload(session.view.root);
  await upload(ghostView.root);
  if (options.orbitAngle !== undefined) rig.orbitAngle = options.orbitAngle;
  const followGround = () => {
    const stage = session.stage;
    tyres.setLook(lookOf(stage));
    rig.ground = stage ? (x, z) => stage.terrainHeight(x, z) : null;
  };
  followGround();
  /** The driving camera the player chose last (Y / C switches). */
  let driveCamera: CameraMode = options.camera === 'bonnet' ? 'bonnet' : 'chase';
  window.addEventListener('resize', () => {
    rig.setAspect(window.innerWidth / window.innerHeight);
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const controls = new Controls(window, container);
  const { gamepad, touch } = controls;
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
    carView.setPaint(paintOf(settings.paint).colour);
    carView.setStripes(settings.stripes, stripePaintOf(settings.paint, settings.stripeColour).colour);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality().pixelRatio));
    environment.setQuality(quality());
    environment.prepareMaterials(scene);
    tyres.setLight(quality().lightSmoke);
    if (settings.graphics !== drawnWith) void redraw();
    chooseLine();
    gamepad.deadZone = settings.deadZone / 100;
    gamepad.sensitivity = touch.sensitivity = settings.steering;
    touch.steering = settings.touchSteering;
    touch.autoGas = settings.autoGas;
    sound.setVolume(settings.volume / 100);
    music.setVolume(settings.music / 100);
  };
  applySettings();
  touch.onNoTilt = () => {
    const blocker = isBrave() ? 'Brave blocks' : 'This browser blocks';
    showNotice(`${blocker} tilt, so steer with the slider at the bottom left. Settings › Steer by says how to allow it.`, 8000);
  };
  const vibrate = (strong: number, weak: number, ms: number) => {
    if (settings.vibration && controls.device === 'gamepad') gamepad.rumble(strong, weak, ms);
  };

  let mode: Mode = 'menu';
  let run: StageRun | null = null;
  let best: Best | null = null;
  const ghosts = new Ghosts(account);
  let recorder = new GhostRecorder();
  /** The finished run's drive, as text. */
  let recording: string | null = null;
  /** The stage clock the ghost goes by; runs on after the finish. */
  let ghostTime = 0;
  /** Whose finish screen is showing (its buttons differ). */
  let finishWho: FinishInfo['who'] = 'offline';
  const events: RunEvent[] = [];
  let goUntil = 0;
  let finishedAt = 0;
  /** A stage is loading: nothing to press. */
  let busy = false;
  // For vibration, from the ticks: time in the air, a landing to report, share of wheels on grass.
  let airTicks = 0;
  let landing = 0;
  let offRoad = 0;
  /** A post or flag knocked over since the last frame: how hard, 0..1 (sound and vibration). */
  let knocked = 0;
  let nextBuzz = 0;
  // Benchmark mode: who drives and what is measured (both new for each run).
  let autopilot: Autopilot | null = null;
  let graphicsTimer: GraphicsTimer | null = null;
  let benchmark: Benchmark | null = null;

  /** The last tick's input, for the steering dot. */
  let given: CarInput = NO_INPUT;
  const tick = (input: CarInput) => {
    given = input;
    const { sim } = session;
    const state = sim.car.state;
    const down = sim.poles.knocks.length;
    sim.tick(mode !== 'driving' ? HOLD : run ? run.carInput(input, state) : input);
    if (sim.poles.knocks.length > down) knocked = Math.min(1, 0.3 + Math.abs(state.speed) / 30);
    carView.push(state);
    if (mode === 'driving') tyres.tick(state, TICK_SECONDS);
    const event = mode === 'driving' ? run?.update(state) : undefined;
    if (event) events.push(event);
    if (mode === 'driving' && run?.phase === 'running') recorder.tick(run.time, state);
    if (event?.kind === 'finish') recording = recorder.finish(state);
    const grounded = state.wheels.filter((w) => w.onGround);
    if (grounded.length === 0) airTicks++;
    else {
      if (airTicks >= RUMBLE.minAirTicks) landing = Math.max(landing, Math.min(1, airTicks / 60));
      airTicks = 0;
    }
    // The fields shake more than the verge.
    offRoad = grounded.reduce((sum, w) => sum + (w.surface === 'field' ? 1 : w.surface === 'verge' ? 0.5 : 0), 0) / state.wheels.length;
  };
  const afterJump = () => {
    carView.snap(session.sim.car.state);
    rig.snap(session.sim.car.state.rotation);
    loop.reset();
    airTicks = 0;
    landing = 0;
    knocked = 0;
  };

  /** The ghost for this run, as Settings says; it may come a moment later (from the server). */
  let ghostAsked = 0;
  let ghostChoice = settings.ghost;
  const chooseGhost = () => {
    const asked = ++ghostAsked;
    ghostChoice = settings.ghost;
    ghostView.set(null);
    if (!session.stage || options.bench || options.demoSeconds) return;
    void ghosts.pick(session.stage.id, settings.ghost).then((r) => {
      if (r && asked === ghostAsked) ghostView.set(r.ghost, r.time, r.name, formatTime(r.time));
    });
  };

  /**
   * Asked at every start: was the game updated since this page was loaded (an Xbox wakes up with the
   * page from days ago)? Then it loads itself again, back to stage select. Never during a run: the
   * answer normally comes in the countdown; if it comes later, the next start gets it.
   */
  let reloading = false;
  const updatePopup = new UpdatePopup(container);
  const loadNewVersion = (version: number, after: number) => {
    reloading = true;
    updatePopup.announce();
    const params = new URLSearchParams(location.search);
    params.delete('stage');
    params.set('menu', 'stages');
    params.set('updated', String(version));
    setTimeout(() => location.replace(`${location.pathname}?${params}`), after);
  };
  const checkVersion = async () => {
    if (options.bench || options.demoSeconds || reloading) return;
    const version = await account.newerVersion();
    // Once per version: if loading again didn't bring it (the server is just being updated), drive on.
    if (version === null || version === options.updatedTo || reloading) return;
    if (run?.phase === 'running') return;
    loadNewVersion(version, UPDATE_SHOWN);
  };
  /** At the finish: if this page is an old one, its time doesn't count. Says so, and offers to reload. */
  const offerNewVersion = async () => {
    const version = await account.newerVersion();
    if (version === null || reloading || mode !== 'driving' || run?.phase !== 'finished') return;
    updatePopup.ask(controls.device, () => loadNewVersion(version, 0));
  };

  /** The player's run under way, if the server hears about it: not a guest's, nor the autopilot's. */
  const ownTry = (): TryPost | null => {
    if (!account.user || !session.stage || run?.phase !== 'running' || options.bench || options.demoSeconds) return null;
    return {
      stage: session.stage.id,
      device: controls.device,
      gearbox: session.sim.car.manual ? 'manual' : 'automatic',
      handling: HANDLING,
      metres: Math.round(run.furthest - session.stage.data.start),
      seconds: Math.round((run.time - run.penalty) * 1000) / 1000,
    };
  };
  /** The run under way is given up (a restart, back to the menu): it counts as far as it got. */
  const giveUp = () => {
    const given = ownTry();
    if (given) void account.reportTry(given).then((earned) => earned.length && showNotice(earnedText(earned).trim(), 5000));
  };
  // The page is closed, or put away: a phone may never come back to it. If it does, the run goes on and is told again.
  const tellTry = () => {
    const now = ownTry();
    if (now) account.reportTryNow(now);
  };
  document.addEventListener('visibilitychange', () => document.hidden && tellTry());
  addEventListener('pagehide', tellTry);

  /** A new run from the start line (or the test ground's start). */
  const restart = () => {
    void checkVersion();
    giveUp();
    // The next song for a new drive; restarting halfway keeps the one playing.
    if (mode === 'menu' || run?.phase === 'finished') music.next();
    session.sim.restart();
    // Fixed for the whole run, so the leaderboard can say which it was. The autopilot can't shift.
    // There are no gear buttons on the screen: touch always drives the automatic.
    session.sim.car.manual = settings.gearbox === 'manual' && !options.bench && !options.demoSeconds && !byTouch(controls.device);
    afterJump();
    run = session.stage ? new StageRun(session.stage) : null;
    best = session.stage ? bestOf(session.stage.id) : null;
    recorder = new GhostRecorder();
    chooseGhost();
    events.length = 0;
    hud.reset();
    tyres.clear();
    if (options.bench && session.stage) {
      autopilot = new Autopilot(session.stage);
      benchmark = new Benchmark();
      // ?cardtime=1: also time the graphics card (crashed the benchmark on the Xbox, so not by default).
      if (CARD_TIME) graphicsTimer ??= new GraphicsTimer(renderer.getContext() as WebGL2RenderingContext);
      benchmark.cardTimed = graphicsTimer?.available ?? false;
    }
    mode = 'driving';
    rig.mode = driveCamera;
    menus.close();
  };

  /** The personal best the checkpoint gaps compare with: the account's, or this browser's. */
  const bestOf = (stageId: string): Best | null => {
    if (!account.user) return loadBest(stageId);
    const b = account.bests[stageId];
    return b ? { time: b.time, splits: b.splits, date: '' } : null;
  };

  /** Back to the menus: the car waits at the start line, the camera circles it. */
  const toMenu = (screen: MenuScreen, tab?: AccountTab) => {
    giveUp();
    mode = 'menu';
    session.sim.restart();
    for (let i = 0; i < SETTLE_SECONDS / TICK_SECONDS; i++) tick(HOLD);
    afterJump();
    run = null;
    autopilot = benchmark = null;
    hud.reset();
    tyres.clear();
    rig.mode = 'orbit';
    menus.open(screen, session.id, tab);
  };

  /** Draws the current stage again (after the graphics preset changed). */
  /** A stage's drawing is being replaced: the frame loop draws nothing, the loading screen shows. */
  let replacing = false;
  /**
   * Replaces the stage's drawing (`build` makes the new one), the old one freed first: two
   * stages at once is more than the Xbox's Edge holds.
   */
  const replaceDrawing = async (build: () => Promise<GroundDrawing>) => {
    loading.hidden = false;
    loading.classList.add('solid');
    replacing = true;
    try {
      scene.remove(session.view.root);
      disposeView(session.view.root);
      const view = await build();
      await prepare(view.root);
      applySwitches(view.root);
      scene.add(view.root);
      session.view = view;
      await upload(view.root);
    } finally {
      replacing = false;
      loading.hidden = true;
      loading.classList.remove('solid');
    }
  };

  /** The graphics preset changed: draw the stage again with it. */
  const redraw = async () => {
    const { stage } = session;
    if (busy) return;
    drawnWith = settings.graphics;
    if (!stage) return;
    busy = true;
    try {
      await replaceDrawing(() => buildStageView(stage, renderer, quality()));
    } finally {
      busy = false;
    }
  };

  /** Loads another stage in place of the current one. */
  const switchStage = async (id: string, stage: Stage) => {
    let next: Session | null = null;
    await replaceDrawing(async () => {
      await environment.setLook(lookOf(stage));
      next = await openSession(id, stage);
      return next.view;
    });
    if (!next) return;
    drawnWith = settings.graphics;
    session.sim.free();
    session = next;
    followGround();
    chooseLine();
  };

  /**
   * On a phone, before driving: full screen (Android) and tilt (an iPhone asks the player). Both
   * are allowed only straight after a tap, so call it first thing. Settles when tilt is answered.
   */
  const phoneReady = (): Promise<void> => {
    if (!byTouch(controls.device)) return Promise.resolve();
    // Tilt first: asking for the full screen uses up the tap.
    const tilt = touch.startTilt();
    void tilt.then(fillScreen);
    return tilt;
  };

  const drive = async (id: string) => {
    if (busy) return;
    busy = true;
    void checkVersion(); // before the stage loads, not only after
    const ready = phoneReady();
    menus.close();
    try {
      if (id !== session.id) {
        // Fetched before the current stage goes: without a connection, that one is still there.
        loading.hidden = false;
        let stage: Stage;
        try {
          stage = await loadStage(id);
        } catch (error) {
          console.error(error);
          toMenu('stages');
          showNotice('The stage can’t be loaded right now. Check the connection and try again.', 6000);
          return;
        } finally {
          loading.hidden = true;
        }
        await switchStage(id, stage);
      }
      await ready;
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
    menus.setPauseLabel(session.stage ? stageLabel(session.stage) : 'Test ground');
    menus.open('pause');
  };
  const resume = () => {
    void phoneReady();
    menus.close();
    mode = 'driving';
    loop.reset();
  };

  const finishButton = (button: FinishButton) => {
    if (performance.now() < finishedAt + FINISH_BUTTONS_AFTER) return;
    if (button === 'retry') {
      void phoneReady();
      restart();
    }
    else if (button === 'next') {
      const i = stages.findIndex((s) => s.id === session.id);
      void drive(stages[(i + 1) % stages.length].id);
    } else if (button === 'board') toMenu('boards');
    else if (button === 'signup' || button === 'login') toMenu('account', button);
    else toMenu('stages');
  };

  /** A run reached the finish: post it (logged in), keep it for after sign-up (a guest), or keep it here (no server). */
  const finishRun = (stage: Stage, finishedRun: StageRun, time: number) => {
    const post: RunPost = { stage: stage.id, time, splits: [...finishedRun.splits], resets: finishedRun.resets, device: controls.device, gearbox: session.sim.car.manual ? 'manual' : 'automatic', handling: HANDLING, ghost: recording ?? undefined };
    finishWho = account.user ? 'player' : account.guest ? 'guest' : 'offline';
    const previous = account.user ? (account.bests[stage.id]?.time ?? null) : (recordRun(stage.id, time, post.splits, post.ghost)?.time ?? null);
    if (previous === null || time < previous) ghosts.keep(stage.id, time, recording);
    hud.showFinish({ stageLabel: stageLabel(stage), time, previousBest: previous, resets: finishedRun.resets, device: controls.device, who: finishWho });
    if (finishWho === 'player') {
      void account.post(post).then((r) => {
        if (r.ok) {
          ghosts.forgetTop(stage.id);
          hud.finishPlace({ kind: 'posted', rank: r.value.rank, total: r.value.total, previousRank: r.value.previousRank, near: r.value.near, earned: r.value.earned });
        } else {
          hud.finishPlace({ kind: 'error', text: r.error });
          void offerNewVersion();
          // Not taken now (no connection): try again on the next start.
          if (/reached|try again/i.test(r.error)) account.keepForLater(post);
        }
      });
    } else if (finishWho === 'guest') {
      account.useFreeRun();
      account.keepForLater(post);
      void offerNewVersion();
      void account.wouldBe(stage.id, time).then((w) => hud.finishPlace(w ? { kind: 'would', ...w, today: dayOfDaily(stage.id) !== null } : { kind: 'error', text: 'The leaderboard can’t be reached right now.' }));
    }
  };
  hud.onFinishButton = finishButton;

  const menus = new Menus(container, stages, settings, controls, account, {
    drive: (id) => void drive(id),
    resume,
    restart: () => {
      void phoneReady();
      restart();
    },
    camera: () => {
      driveCamera = rig.mode = driveCamera === 'chase' ? 'bonnet' : 'chase';
      resume();
    },
    quit: () => toMenu('main'),
    settingsChanged: () => {
      saveSettings(settings);
      applySettings();
      if (run && settings.ghost !== ghostChoice) chooseGhost(); // from the pause menu: at once
      if (byTouch(controls.device)) void touch.startTilt(); // tilt chosen just now
    },
  });

  // A phone put away, or its back gesture (which ends the full screen): the run waits.
  const pauseOnPhone = () => {
    if (mode === 'driving' && !busy && !autopilot && run?.phase !== 'finished' && byTouch(controls.device)) pause();
  };
  document.addEventListener('visibilitychange', () => document.hidden && pauseOnPhone());
  document.addEventListener('fullscreenchange', () => !document.fullscreenElement && pauseOnPhone());
  // Held upright, a phone is asked to turn (style.css). With its rotation locked, a tap does it on Android.
  const turn = document.getElementById('turn')!;
  turn.querySelector<HTMLElement>('.btn')!.hidden = !canFillScreen();
  turn.addEventListener('click', fillScreen);
  if (options.bench) turn.remove(); // a benchmark runs in any position
  // Where nothing has to be asked, tilt can start now (a stage opened by its address).
  if (byTouch(controls.device) && options.stage) void touch.startTilt();

  account.onChange = () => menus.refresh();
  await accountReady;
  // A run that couldn't be posted last time (no connection): post it now.
  if (account.user && account.pending) {
    void account.postPending().then((p) => {
      if (p?.result.ok) showNotice(`Your ${formatTime(p.run.time)} from last time is posted: #${p.result.value.rank} of ${p.result.value.total}.${earnedText(p.result.value.earned)}`, 8000);
      else if (p && !p.result.ok && p.run.handling !== HANDLING) showNotice(`Your ${formatTime(p.run.time)} from last time couldn’t be posted: ${p.result.error}`, 8000);
    });
  }
  /** ?ghost=1.5: the autopilot drives the stage in one go, and its drive is the ghost. */
  const raceAutopilot = (stage: Stage) => {
    const { sim } = session;
    const driver = new Autopilot(stage);
    const drive = new StageRun(stage);
    const record = new GhostRecorder();
    sim.restart();
    for (let i = 0; i < 300 / TICK_SECONDS; i++) {
      sim.tick(drive.carInput(driver.input(sim.car.state), sim.car.state));
      const event = drive.update(sim.car.state);
      if (drive.phase === 'running') record.tick(drive.time, sim.car.state);
      if (event?.kind === 'finish') {
        const ghost = decodeGhost(record.finish(sim.car.state));
        return () => ghostView.set(ghost, event.time, 'AUTOPILOT', formatTime(event.time));
      }
    }
    return () => {};
  };
  const showAutopilot = options.ghostLead !== undefined && session.stage ? raceAutopilot(session.stage) : null;
  if (options.stage || options.demoSeconds || options.bench) restart();
  else toMenu(options.menu ?? 'main');
  if (options.updatedTo !== undefined) {
    showNotice('The game has been updated.', 5000);
    // Out of the address again, so a later reload starts as usual.
    const params = new URLSearchParams(location.search);
    params.delete('menu');
    params.delete('updated');
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
  }
  showAutopilot?.();
  if (options.camera === 'orbit') rig.mode = 'orbit';

  // Screenshot mode: drive a few seconds instantly, then show that moment.
  if (options.demoSeconds) {
    // With the racing line a brisk driver, so there is something red to see.
    const driver = session.stage ? new Autopilot(session.stage, options.line ? BRISK : null) : null;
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
  // The slowest frame of the last 5 s (debug line): a short freeze hardly moves the fps.
  let slowest = 0;
  let slowestShown = 0;
  let slowestSince = performance.now();
  let lastTime = -1;
  /** Benchmark: where this frame's work went (ms per part), and the physics ticks it ran. */
  const parts: Record<FramePart, number> = { input: 0, physics: 0, car: 0, scenery: 0, drawing: 0, sound: 0, hud: 0 };
  let partStart = 0;
  const lap = (part: FramePart) => {
    const now = performance.now();
    parts[part] += now - partStart;
    partStart = now;
  };
  let ticksThisFrame = 0;
  /** Where the car faces, for the minimap. */
  const facing = new THREE.Vector3();

  const frame = (time: number) => {
    if (heldUpright.matches) pauseOnPhone();
    const workStart = (partStart = performance.now());
    for (const part of FRAME_PARTS) parts[part] = 0;
    ticksThisFrame = 0;
    const frameMs = lastTime < 0 ? 0 : time - lastTime;
    // Never negative: the browser's frame time can be a little earlier than the time the first
    // frame was drawn with (by hand, after a long start-up), which would swing the camera.
    const dt = lastTime < 0 ? 0 : Math.min(0.1, Math.max(0, (time - lastTime) / 1000));
    lastTime = time;

    controls.poll();
    lap('input');
    if (busy || reloading) {
      // Loading a stage, or the page again: nothing to press.
    } else if (updatePopup.asking) {
      if (controls.menuPressed('confirm')) updatePopup.press(true);
      else if (controls.menuPressed('back')) updatePopup.press(false);
    } else if (mode !== 'driving') menus.update(controls.nav(time), controls.device);
    else {
      const done = run?.phase === 'finished';
      const guest = finishWho === 'guest' && !benchmark;
      if (done && guest) {
        // The free run's finish: sign up, log in or back to the menu.
        if (controls.menuPressed('confirm')) finishButton('signup');
        else if (controls.menuPressed('login')) finishButton('login');
        else if (controls.menuPressed('back')) finishButton('menu');
      } else if (done) {
        if (controls.menuPressed('confirm')) finishButton('retry');
        else if (controls.menuPressed('next')) finishButton('next');
        else if (controls.menuPressed('board') && finishWho === 'player') finishButton('board');
        else if (controls.menuPressed('back')) finishButton('menu');
      }
      for (const action of controls.actions()) {
        if ((mode as Mode) !== 'driving') break; // pause() changed it
        if (action === 'pause' && !done) pause();
        else if (action === 'camera') driveCamera = rig.mode = rig.mode === 'chase' ? 'bonnet' : 'chase';
        else if (action === 'restart' && done && guest) continue; // the free run is used
        else if (action === 'restart') restart();
        else if (action === 'reset' && !done) resetToRoad();
      }
    }
    if (controls.keyboard.wasPressed('KeyI')) info.hidden = !info.hidden;
    lap('input');

    const frozen = mode === 'paused' || options.demoSeconds !== undefined || busy || reloading;
    const alpha = frozen ? 1 : loop.advance(dt, () => {
      ticksThisFrame++;
      tick(autopilot ? autopilot.input(session.sim.car.state) : controls.carInput(TICK_SECONDS));
    });
    lap('physics');
    // After the ticks: the session may have changed (a stage loaded).
    const { stage } = session;
    const state = session.sim.car.state;

    // What happened in this frame's ticks.
    for (const event of events) {
      if (!stage || !run) break;
      if (event.kind === 'go') {
        goUntil = run.time < 0.5 ? time + GO_SHOWN : 0;
        const started = ownTry();
        if (started) account.startTry(started);
      }
      else if (event.kind === 'checkpoint') {
        hud.checkpoint(event.index, stage.data.checkpoints.length, event.time, best?.splits[event.index] ?? null);
        vibrate(0.25, 0.35, 120);
      } else if (event.kind === 'finish' && benchmark) {
        finishedAt = performance.now();
        hud.showBenchmark(stageLabel(stage), benchmark.report(deviceLines()), controls.device);
      } else if (event.kind === 'finish') {
        finishedAt = performance.now();
        finishRun(stage, run, event.time);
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
      } else if (knocked > 0) {
        vibrate(0.5 * knocked, 0.6 * knocked, 100);
        nextBuzz = time + 120;
      } else if (offRoad > 0 && Math.abs(state.speed) > 3 && time >= nextBuzz) {
        // Full already at walking-pace-plus: the fields keep the car slow, and should still shake.
        const strength = offRoad * Math.min(1, Math.abs(state.speed) / 12);
        vibrate(0.25 * strength, 0.12 + 0.3 * strength, RUMBLE.offRoadEvery + 60);
        nextBuzz = time + RUMBLE.offRoadEvery;
      }
    }

    carView.shake(mode === 'driving' && !frozen ? offRoad * Math.min(1, Math.abs(state.speed) / 8) : 0, dt);
    carView.update(alpha);
    // The car is drawn between the last two ticks, so the ghost goes by the clock in between too.
    if (run?.phase === 'finished') ghostTime += dt;
    else ghostTime = run && run.time > 0 ? run.time - (1 - alpha) * TICK_SECONDS + (options.ghostLead ?? 0) : 0;
    ghostView.update(run && mode !== 'menu' ? ghostTime : null, carView.root.position);
    tyres.update(mode === 'paused' ? 0 : dt);
    line?.view.update(state.speed, mode !== 'menu');
    const holdAngle = options.orbitAngle !== undefined && mode !== 'driving';
    rig.update(carView.root.position, carView.root.quaternion, holdAngle ? 0 : dt, mode === 'driving' && controls.lookingBack());
    if (options.eye && options.at) {
      rig.camera.position.set(...options.eye);
      rig.camera.lookAt(...options.at);
    }
    environment.follow(carView.root.position);
    lap('car');
    if (!replacing) {
      session.view.update(rig.camera.position);
      // Like the car, drawn between the last two ticks.
      session.view.updatePoles?.(session.sim.poles.knocks, session.sim.ticks - 1 + alpha);
      lap('scenery');
      if (benchmark) graphicsTimer?.begin();
      renderer.render(scene, rig.camera);
      if (benchmark) graphicsTimer?.end();
      lap('drawing');
      framesDrawn++;
    }
    // Only while the browser plays sound: until the first click or key press its clock stands
    // still, every change would wait in a queue that never empties, and each frame's changes
    // would cost more than the last (8 ms a frame on the Xbox by the end of a benchmark).
    if (!OFF.has('sound') && sound.running) {
      sound.setMuted(mode !== 'driving' || busy);
      sound.update(state.rpm, state.load);
      world.setMuted(mode !== 'driving' || busy);
      world.update(state);
      if (knocked > 0) world.knock(knocked);
      const toFinish = run && stage ? stage.data.checkpoints[stage.data.checkpoints.length - 1] - run.progress : 0;
      music.update(musicLevel({
        driving: mode === 'driving' && !busy,
        run: run && { phase: run.phase, sinceGo: run.time - run.penalty, toFinish, sinceFinish: (performance.now() - finishedAt) / 1000 },
      }));
    }
    knocked = 0;
    lap('sound');
    keepAwake.want(mode === 'driving');

    container.classList.toggle('in-menu', mode !== 'driving');
    // On a phone: its buttons, and a HUD that leaves the bottom corners to the thumbs.
    const onTouch = byTouch(controls.device) && !autopilot;
    container.classList.toggle('touch-hud', onTouch);
    // The controller went away in a manual run: nobody could change gear.
    if (onTouch && !gamepad.connected) session.sim.car.manual = false;
    touch.show(onTouch && mode === 'driving' && !busy && run?.phase !== 'finished', !run || run.phase === 'countdown');
    if (run) {
      hud.update(run.time, state.speed * 3.6);
      hud.countdown(run.phase === 'countdown' ? String(Math.ceil(run.countdown)) : time < goUntil ? 'GO' : null);
    } else hud.update(0, state.speed * 3.6);
    const { idleRpm, redlineRpm } = CAR.engine;
    hud.gear(session.sim.car.manual ? state.gear : null, (state.rpm - idleRpm) / (redlineRpm - idleRpm), shiftHint(CAR, state.gear, state.rpm, state.speed));
    // Not in the benchmark, whose results are compared.
    const dot = (settings.steeringDot || options.dot) && !options.bench && mode === 'driving' && run?.phase !== 'finished';
    const [left, right] = state.wheels; // the front ones
    // In reverse the brake pedal is the gas.
    hud.steering(dot ? given.steer : null, gripLimit(state.speed, (left.grip + right.grip) / 2), given.brake > 0.1 && state.gear > 0);
    hud.map.element.hidden = !(settings.minimap && run && stage);
    if (mode === 'driving' && settings.minimap && run && stage) {
      const { position, quaternion } = carView.root;
      facing.set(1, 0, 0).applyQuaternion(quaternion);
      hud.map.draw(stage, run.progress, position.x, position.z, facing.x, facing.z, dt, ghostView.position);
    }
    help.hidden = onTouch || !(mode === 'driving' && (run?.phase === 'countdown' || !run));
    lap('hud');
    controls.endFrame();
    lap('input');

    // Benchmark: measure the frames of the run itself (not the countdown or the finish screen).
    if (benchmark && run?.phase === 'running' && mode === 'driving' && frameMs > 0) {
      const { calls, triangles } = renderer.info.render;
      benchmark.frame(frameMs, performance.now() - workStart, parts, ticksThisFrame, run.progress, calls, triangles);
      if (graphicsTimer) benchmark.card(graphicsTimer.collect(), run.progress);
    }

    frames++;
    slowest = Math.max(slowest, frameMs);
    if (time - slowestSince >= 5000) {
      slowestShown = slowest;
      slowest = 0;
      slowestSince = time;
    }
    if (time - fpsSince >= 500) {
      fps = (frames * 1000) / (time - fpsSince);
      frames = 0;
      fpsSince = time;
      const gear = state.gear < 0 ? 'R' : String(state.gear);
      info.textContent = `${Math.round(Math.abs(state.speed) * 3.6)} km/h · gear ${gear} · ${Math.round(state.rpm)} rpm · ${rig.mode} · ${controls.device} · ${Math.round(fps)} fps (slowest frame in 5 s: ${Math.round(Math.max(slowest, slowestShown))} ms)`;
      if (run && stage) info.textContent += `\n${stage.id} · ${run.progress.toFixed(0)} of ${stage.length.toFixed(0)} m`;
      const { render: drawn, memory } = renderer.info;
      info.textContent += `\ngraphics ${renderer.getContext().isContextLost() ? 'LOST' : 'ok'} · ${drawn.calls} draws · ${(drawn.triangles / 1e6).toFixed(2)} M triangles · ${memory.geometries} geometries · ${memory.textures} textures`;
      info.textContent += `\npad: ${gamepad.status}${gamepad.connected ? ` · steer ${gamepad.steer.toFixed(2)} gas ${gamepad.throttle.toFixed(2)} brake ${gamepad.brake.toFixed(2)}` : ''}`;
      const keys = controls.device === 'gamepad' ? 'gamepad' : 'keyboard';
      help.textContent = (session.sim.car.manual ? `${HELP_GEARS[keys]}\n` : '') + HELP[keys] + (sound.running ? '' : '\nClick or press a key for sound');
    }
  };
  frame(performance.now());
  renderer.setAnimationLoop(frame);

  // Wait for a drawn frame before reporting ready.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  // Started again one preset lower after the graphics card gave up (above): say so, now it shows.
  const steppedDown = GRAPHICS.find((g) => g === sessionStorage.getItem(STEPPED_DOWN));
  if (steppedDown) {
    sessionStorage.removeItem(STEPPED_DOWN);
    showNotice(`The graphics card couldn't keep up, so the game now uses ${PRESET_NAMES[steppedDown]} graphics. Settings can change it.`, 10_000);
  }
}

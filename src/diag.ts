/**
 * Diagnostics page (diag.html), temporary: finds out why the Xbox's Edge loses the graphics
 * context ("WebGL context lost"). Not part of the game: delete it (with diag.html and its line in
 * vite.config.ts) once the Xbox works.
 *
 * Tests, chosen on the page (cursor or mouse):
 * - facts: what the browser and graphics card report;
 * - game: the real game's pieces added one at a time (sky, car, terrain, road, each kind of
 *   scenery, shadows, effects), then 30 s of driving and a resize test;
 * - memory: 32 MB more graphics memory every second until something gives;
 * - frame: one ever heavier frame per step, until Windows resets the graphics chip.
 * Every line is saved in the browser before its step runs, so after a crash the page shows how
 * far the last run got.
 */
import * as THREE from 'three';
import stageUrl from '../assets/stages/tuscany-1.json?url';
import { CameraRig } from './render/cameras.ts';
import { CarView } from './render/carView.ts';
import { createRenderer, Environment } from './render/environment.ts';
import { QUALITY, type QualityName } from './render/quality.ts';
import { buildStageView } from './render/stageView.ts';
import { TyreEffects } from './render/tyreEffects.ts';
import { Autopilot } from './sim/autopilot.ts';
import { NO_INPUT } from './sim/input.ts';
import { FixedStep } from './sim/loop.ts';
import { TICK_SECONDS } from './sim/physics.ts';
import { Stage, type StageData } from './sim/stage.ts';
import { SimWorld } from './sim/world.ts';

// ---- The log: on screen and saved in the browser ----

type Kind = '' | 'bad' | 'good' | 'head';
type Line = { t: number; text: string; kind: Kind };
type Run = { title: string; date: string; lines: Line[] };

const KEY = 'lorspeed.diag.runs';
const KEEP_RUNS = 8;
const panel = document.getElementById('log')!;

function loadRuns(): Run[] {
  try {
    const runs = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Run[];
    return Array.isArray(runs) ? runs : [];
  } catch {
    return [];
  }
}
const runs = loadRuns();
let run: Run | null = null;

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(runs.slice(0, KEEP_RUNS)));
  } catch {
    // Storage full or switched off: the screen still shows it.
  }
}

function lineText(line: Line): string {
  return `${line.t.toFixed(1).padStart(6)} s  ${line.text}`;
}

function show(line: Line, old = false): HTMLDivElement {
  const div = document.createElement('div');
  div.className = [line.kind, old && line.kind !== 'bad' ? 'old' : ''].join(' ').trim();
  div.textContent = lineText(line);
  panel.appendChild(div);
  panel.scrollTop = panel.scrollHeight;
  return div;
}

/** Adds a line to the current run (saved at once); `set` rewrites it when the step is done. */
function log(text: string, kind: Kind = ''): { set(text: string, kind?: Kind): void } {
  const line: Line = { t: performance.now() / 1000, text, kind };
  run?.lines.push(line);
  save();
  const div = show(line);
  return {
    set(next: string, nextKind: Kind = line.kind) {
      line.text = next;
      line.kind = nextKind;
      save();
      div.textContent = lineText(line);
      div.className = nextKind;
    },
  };
}

const mb = (bytes: number) => `${Math.round(bytes / 2 ** 20)} MB`;
/** JavaScript memory in use (Chrome and Edge only), as text. */
const heap = () => {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  return memory ? ` · JavaScript ${mb(memory.usedJSHeapSize)}` : '';
};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- Losing the graphics context ----

let lost = false;
class Lost extends Error {}

/** Logs a lost context with what was going on (`what`), and when it comes back. */
function watch(canvas: HTMLCanvasElement, what: () => string): void {
  canvas.addEventListener('webglcontextlost', (event) => {
    lost = true;
    event.preventDefault(); // allows the browser to give it back (logged below if it does)
    log(`GRAPHICS CONTEXT LOST ${what()}`, 'bad');
  });
  canvas.addEventListener('webglcontextrestored', () => log('The browser gave the graphics context back (restored).', 'good'));
}

/**
 * Calls `draw` every frame for `seconds` and returns how long frames took, ms (from one frame's
 * start to the next one's). Throws Lost when the context goes.
 */
async function frames(seconds: number, draw: (dt: number) => void): Promise<{ avg: number; worst: number; count: number }> {
  const times: number[] = [];
  let last = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
  const end = last + seconds * 1000;
  while (!lost) {
    const now = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    if (now >= end) break;
    times.push(now - last);
    draw(Math.min(0.1, (now - last) / 1000));
    last = now;
  }
  if (lost) throw new Lost();
  return { avg: times.reduce((a, b) => a + b, 0) / Math.max(1, times.length), worst: Math.max(0, ...times), count: times.length };
}

// ---- Facts ----

function facts(): void {
  log(`Page: ${location.href}`);
  log(`Browser: ${navigator.userAgent}`);
  log(`Window ${innerWidth} × ${innerHeight}, pixel ratio ${devicePixelRatio}, screen ${screen.width} × ${screen.height}`);
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const heap = (performance as Performance & { memory?: { jsHeapSizeLimit: number } }).memory;
  log(`Processor threads ${navigator.hardwareConcurrency}, device memory ${memory ?? '?'} GB (rough), JavaScript memory limit ${heap ? mb(heap.jsHeapSizeLimit) : '?'}`);
  const probe = () => Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
  const fast = probe().getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  const gl = fast ?? probe().getContext('webgl2');
  if (!gl) {
    log('No WebGL 2 at all: the browser has switched 3D graphics off. Restart Edge (or the console).', 'bad');
    return;
  }
  const named = gl.getExtension('WEBGL_debug_renderer_info');
  const card = String(named ? gl.getParameter(named.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  // Browsers fall back to drawing with the processor: SwiftShader (Chrome, Edge), WARP ("Basic
  // Render Driver", Windows), llvmpipe (Linux). Not every browser admits it in the first check.
  if (fast && !/swiftshader|basic render|llvmpipe|software/i.test(card)) log('WebGL 2 with hardware acceleration.', 'good');
  else log('WebGL 2 only in SOFTWARE: the browser has switched graphics acceleration off (after earlier crashes?). Restart Edge (or the console).', 'bad');
  log(`Graphics card: ${card}`);
  const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
  log(`Largest texture ${gl.getParameter(gl.MAX_TEXTURE_SIZE)}, largest drawing ${viewport[0]} × ${viewport[1]}, smoothing samples up to ${gl.getParameter(gl.MAX_SAMPLES)}`);
}

// ---- Plain WebGL helpers (memory and frame ladders) ----

function fullCanvas(): HTMLCanvasElement {
  const ratio = Math.min(devicePixelRatio, 1.5); // as the game on Medium
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(innerWidth * ratio), height: Math.round(innerHeight * ratio) });
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  document.body.appendChild(canvas);
  return canvas;
}

/** A triangle that covers the whole viewport (no vertex buffers needed), with uv 0..1. */
const COVER = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

function program(gl: WebGL2RenderingContext, fragment: string): WebGLProgram {
  const p = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, COVER],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader: ${gl.getShaderInfoLog(s)}`);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Shader program: ${gl.getProgramInfoLog(p)}`);
  return p;
}

// ---- Memory ladder ----

const TEXTURE = 2048; // 2048 × 2048 × 4 bytes = 16 MB each
const PER_STEP = 2;
const MEMORY_LIMIT = 4 * 2 ** 30;

async function memoryLadder(): Promise<void> {
  log('Memory ladder: 32 MB more pictures on the graphics card every second, each drawn every frame (as a small square on the right), up to 4 GB.', 'head');
  const canvas = fullCanvas();
  const gl = canvas.getContext('webgl2', { antialias: false });
  if (!gl) throw new Error('No WebGL 2');
  const textures: WebGLTexture[] = [];
  const bytes = () => textures.length * TEXTURE * TEXTURE * 4;
  watch(canvas, () => `with ${mb(bytes())} of pictures on the graphics card (plus the window's ${canvas.width} × ${canvas.height} drawing)`);
  gl.useProgram(program(gl, `#version 300 es
precision mediump float;
uniform sampler2D picture;
in vec2 uv;
out vec4 colour;
void main() { colour = texture(picture, uv); }`));
  const data = new Uint8Array(TEXTURE * TEXTURE * 4);
  const words = new Uint32Array(data.buffer);
  const cell = Math.round(26 * Math.min(devicePixelRatio, 1.5));
  const left = Math.round(canvas.width * 0.64);
  const columns = Math.max(1, Math.floor((canvas.width - left) / cell));
  const draw = () => {
    gl.clearColor(0.06, 0.08, 0.11, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    textures.forEach((t, i) => {
      const row = Math.floor(i / columns) % Math.floor(canvas.height / cell);
      gl.viewport(left + (i % columns) * cell, canvas.height - (row + 1) * cell, cell - 2, cell - 2);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
  };
  while (bytes() < MEMORY_LIMIT) {
    const line = log(`${mb(bytes() + PER_STEP * TEXTURE * TEXTURE * 4)}: adding…`);
    for (let k = 0; k < PER_STEP; k++) {
      const i = textures.length;
      // A different colour for each picture (the bytes are A B G R in a 32-bit word).
      words.fill(0xff000000 | ((i * 53) % 256 << 16) | ((i * 97) % 256 << 8) | (i * 151) % 256);
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, TEXTURE, TEXTURE);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TEXTURE, TEXTURE, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      textures.push(t);
      if (gl.getError() === gl.OUT_OF_MEMORY) {
        line.set(`${mb(bytes())}: the browser says OUT OF MEMORY`, 'bad');
        return;
      }
    }
    const f = await frames(1, draw);
    line.set(`${mb(bytes())}: ok · frames ${f.avg.toFixed(1)} ms (worst ${f.worst.toFixed(0)})`);
  }
  log(`Reached ${mb(MEMORY_LIMIT)} without losing the graphics context.`, 'good');
}

// ---- Heavy-frame ladder ----

const FRAME_LIMIT_MS = 6000;

async function frameLadder(): Promise<void> {
  log('Heavy-frame ladder: one frame at a time, each heavier, timed; stops at a 6-second frame.', 'head');
  const canvas = fullCanvas();
  const gl = canvas.getContext('webgl2', { antialias: false });
  if (!gl) throw new Error('No WebGL 2');
  let loops = 1;
  let lastMs = 0;
  watch(canvas, () => `while drawing a frame with ${loops} loops per pixel (the one before took ${lastMs.toFixed(0)} ms)`);
  const p = program(gl, `#version 300 es
precision highp float;
uniform int loops;
out vec4 colour;
void main() {
  float a = 0.0;
  for (int i = 0; i < loops; i++) a = fract(a * 1.618 + sin(gl_FragCoord.x * 0.01 + float(i)) * 0.5 + gl_FragCoord.y * 0.001);
  colour = vec4(a, a * 0.5, 1.0 - a, 1.0);
}`);
  gl.useProgram(p);
  const where = gl.getUniformLocation(p, 'loops');
  const pixel = new Uint8Array(4);
  for (;;) {
    const line = log(`${loops} loops per pixel…`);
    await pause(700);
    const start = performance.now();
    gl.uniform1i(where, loops);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // waits until the frame is drawn
    const ms = performance.now() - start;
    if (gl.isContextLost()) {
      await pause(2000); // the lost event comes a moment later
      throw new Lost();
    }
    line.set(`${loops} loops per pixel: ${ms.toFixed(0)} ms`);
    lastMs = ms;
    if (ms > FRAME_LIMIT_MS) break;
    loops = Math.ceil(loops * (ms < 30 ? 2 : 1.4));
  }
  log(`A ${(lastMs / 1000).toFixed(1)}-second frame went through: no time limit found.`, 'good');
}

// ---- The game, piece by piece ----

/**
 * Sizes seen so far, bytes: the game lets go of the JavaScript copies once they are on the
 * graphics card (arrays set to null, pictures closed), so they are remembered from before.
 */
const sizes = new WeakMap<object, number>();
function arrayBytes(a: { array: ArrayLike<number> | null; data?: object }): [object, number] {
  const key = a.data ?? a;
  const array = a.array as unknown as ArrayBufferView | null;
  if (array) sizes.set(key, array.buffer.byteLength);
  return [key, sizes.get(key) ?? 0];
}

/** About how much graphics memory a scene takes, bytes (geometry, pictures, shadow map, window). */
function estimate(scene: THREE.Scene, renderer: THREE.WebGLRenderer): number {
  const arrays = new Map<object, number>();
  const textures = new Set<THREE.Texture>();
  const add = (a: unknown) => arrays.set(...arrayBytes(a as { array: ArrayLike<number> | null; data?: object }));
  let bytes = 0;
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) {
      for (const a of Object.values(mesh.geometry.attributes)) add(a);
      if (mesh.geometry.index) add(mesh.geometry.index);
    }
    const instanced = o as THREE.InstancedMesh;
    if (instanced.isInstancedMesh) {
      add(instanced.instanceMatrix);
      if (instanced.instanceColor) add(instanced.instanceColor);
    }
    if (mesh.material) for (const m of [mesh.material].flat()) for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.add(v);
    const light = o as THREE.DirectionalLight;
    if (light.isDirectionalLight && light.castShadow) bytes += light.shadow.mapSize.x * light.shadow.mapSize.y * 4;
  });
  if (scene.background instanceof THREE.Texture) textures.add(scene.background);
  for (const size of arrays.values()) bytes += size;
  for (const t of textures) {
    const image = t.image as { width?: number; height?: number } | undefined;
    const perPixel = t.type === THREE.FloatType ? 16 : t.type === THREE.HalfFloatType ? 8 : 4;
    if (image?.width && image.height) sizes.set(t, image.width * image.height * perPixel * (t.generateMipmaps ? 4 / 3 : 1));
    bytes += sizes.get(t) ?? 0;
  }
  // The window's drawing: colour and depth, 4 samples each (smoothed edges), plus the shown copy.
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  return bytes + size.x * size.y * (8 * 4 + 4);
}

async function gameTest(qualityName: QualityName, shadowsFirst: boolean): Promise<void> {
  const quality = QUALITY[qualityName];
  log(`The game, piece by piece: Tuscany 1 on ${qualityName}${shadowsFirst ? ', shadows first' : ''}. Each piece is drawn for 4 s.`, 'head');
  const stage = new Stage((await (await fetch(stageUrl)).json()) as StageData);
  const sim = await SimWorld.create(stage.ground());
  for (let i = 0; i < 90; i++) sim.tick({ ...NO_INPUT, handbrake: true }); // settle on the start line
  const state = sim.car.state;

  const renderer = createRenderer(document.body, quality.antialias);
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality.pixelRatio));
  const scene = new THREE.Scene();
  let doing = 'starting';
  watch(renderer.domElement, () => `during "${doing}" · about ${mb(estimate(scene, renderer))} on the graphics card`);
  const rig = new CameraRig();
  rig.setAspect(innerWidth / innerHeight);
  rig.ground = (x, z) => stage.terrainHeight(x, z);
  rig.snap(state.rotation);
  rig.update(state.position, state.rotation, TICK_SECONDS, false);
  addEventListener('resize', () => {
    log(`The window changed size: ${innerWidth} × ${innerHeight}`);
    rig.setAspect(innerWidth / innerHeight);
    renderer.setSize(innerWidth, innerHeight);
  });

  const view = await buildStageView(stage, renderer, quality);
  log('Stage built in memory (nothing on the graphics card yet).');
  const gl = renderer.getContext();
  const pixel = new Uint8Array(4);
  /** Called every frame (from the driving step on: the car, camera and effects). */
  let every = (_dt: number) => view.update(rig.camera.position);

  const step = async (name: string, add: () => void | Promise<void>, seconds = 4) => {
    doing = name;
    const line = log(`${name}…`);
    await add();
    estimate(scene, renderer); // notes the sizes while the JavaScript copies are still there
    const start = performance.now();
    renderer.render(scene, rig.camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // waits until the frame is drawn
    const first = performance.now() - start;
    const { render, memory } = renderer.info;
    const counts = `${render.calls} draws · ${(render.triangles / 1e6).toFixed(2)} M triangles · ${memory.geometries} geometries, ${memory.textures} textures`;
    const f = await frames(seconds, (dt) => {
      every(dt);
      renderer.render(scene, rig.camera);
    });
    const then = f.count ? `then ${f.avg.toFixed(1)} ms (worst ${f.worst.toFixed(0)})` : `no other frame in ${seconds} s`;
    line.set(`${name}: ok · about ${mb(estimate(scene, renderer))}${heap()} · ${counts} · first frame ${first.toFixed(0)} ms, ${then}`, 'good');
  };

  let environment: Environment | null = null;
  await step('Empty scene', () => {});
  await step('Sky and sun, no shadows', async () => {
    environment = await Environment.load(scene);
    environment.setQuality({ ...quality, shadows: false });
    environment.follow(state.position);
  });
  const shadows = () => step(`Sun shadows (${quality.shadowMapSize} map${quality.sceneryShadows ? '' : ', only the car casts one'})`, () => environment!.setQuality(quality));
  if (shadowsFirst) await shadows();
  const car = await CarView.load(state);
  await step('Car', () => void scene.add(car.root));

  // The stage's parts, by name (src/render/stageView.ts), then each kind of scenery.
  const parts = new Map<string, THREE.Object3D[]>();
  const sceneryParts = new Map<string, THREE.Object3D[]>();
  for (const o of [...view.root.children]) {
    if (o.name === 'scenery') for (const s of [...o.children]) sceneryParts.set(s.name || 'other scenery', [...(sceneryParts.get(s.name || 'other scenery') ?? []), s]);
    else parts.set(o.name || 'start and finish', [...(parts.get(o.name || 'start and finish') ?? []), o]);
  }
  for (const [name, objects] of [...parts, ...sceneryParts]) {
    await step(`${name} (${objects.length} pieces)`, () => void scene.add(...objects));
  }
  if (!shadowsFirst) await shadows();

  const tyres = new TyreEffects();
  tyres.setLight(quality.lightSmoke);
  let slid = 0;
  await step('Tyre effects: skid marks and smoke (pretend slides)', () => {
    scene.add(tyres.root);
    every = (dt) => {
      slid += dt * 6;
      const wheels = state.wheels.map((w) => ({ ...w, onGround: true, slip: 14, contact: w.contact.clone().add(new THREE.Vector3(slid, 0, 0)) }));
      tyres.tick({ ...state, wheels }, dt);
      tyres.update(dt);
      view.update(rig.camera.position);
    };
  });

  const autopilot = new Autopilot(stage);
  const loop = new FixedStep();
  const drive = (dt: number) => {
    const alpha = loop.advance(dt, () => {
      sim.tick(autopilot.input(sim.car.state));
      car.push(sim.car.state);
      tyres.tick(sim.car.state, TICK_SECONDS);
    });
    car.update(alpha);
    rig.update(car.root.position, car.root.quaternion, dt, false);
    environment!.follow(car.root.position);
    view.update(rig.camera.position);
    tyres.update(dt);
  };
  await step('Driving with the autopilot', () => void (every = drive), 30);
  log(`Driven to ${Math.round(stage.project(sim.car.state.position.x, sim.car.state.position.z).s)} m along the road.`);
  await step('NOW move the cursor to the top of the screen and back, a few times', () => {}, 15);
  let small = false;
  await step('The game changes its own size 8 times', () => {
    let count = 0;
    const timer = setInterval(() => {
      small = !small;
      const w = Math.round(innerWidth * (small ? 0.8 : 1));
      const h = Math.round(innerHeight * (small ? 0.8 : 1));
      rig.setAspect(w / h);
      renderer.setSize(w, h);
      if (++count === 8 || lost) clearInterval(timer);
    }, 800);
  }, 8);
  log('Finished without losing the graphics context.', 'good');
}

// ---- The page ----

const TESTS: { href: string; title: string; about: string }[] = [
  { href: '?run=facts', title: 'Device facts', about: 'Quick and safe: what the browser and the graphics card report.' },
  { href: '?run=game&q=medium', title: 'The game, piece by piece (Medium)', about: 'Sky, car, terrain, road, each kind of scenery, shadows, effects; then 30 s of driving, a cursor test and a resize test. About 2½ minutes.' },
  { href: '?run=game&q=medium&shadows=first', title: 'The game, piece by piece, shadows first (Medium)', about: 'The same with the shadows switched on before everything else.' },
  { href: '?run=game&q=low', title: 'The game, piece by piece (Low)', about: 'The same on Low.' },
  { href: '?run=memory', title: 'Memory ladder', about: '32 MB more graphics memory every second, up to 4 GB. Meant to end in a crash: that shows the limit.' },
  { href: '?run=frame', title: 'Heavy-frame ladder', about: 'One ever heavier frame per step, up to 6 s. Meant to end in a crash: that shows the time limit.' },
];

function showRuns(): void {
  if (runs.length === 0) return;
  show({ t: 0, text: `Saved runs, newest first (the last ${KEEP_RUNS} are kept):`, kind: 'head' });
  for (const r of runs) {
    show({ t: 0, text: `── ${r.title} · ${r.date}`, kind: 'head' });
    for (const line of r.lines) show(line, true);
  }
}

function menu(): void {
  const menu = document.createElement('div');
  menu.id = 'menu';
  menu.innerHTML = '<div class="head">LorSpeed diagnostics: pick a test. Results are saved and shown here after a reload.</div>';
  for (const test of [...TESTS, { href: '?run=clear', title: 'Clear the saved runs', about: '' }]) {
    const a = document.createElement('a');
    a.href = test.href;
    a.textContent = test.title;
    if (test.about) a.appendChild(Object.assign(document.createElement('small'), { textContent: test.about }));
    menu.appendChild(a);
  }
  panel.appendChild(menu);
  showRuns();
  panel.scrollTop = 0;
}

function backLink(): void {
  const a = Object.assign(document.createElement('a'), { href: location.pathname, textContent: '← Back to the tests' });
  const menu = Object.assign(document.createElement('div'), { id: 'menu' });
  menu.appendChild(a);
  panel.appendChild(menu);
  panel.scrollTop = panel.scrollHeight;
}

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const test = params.get('run');
  if (test === 'clear') {
    localStorage.removeItem(KEY);
    location.replace(location.pathname);
    return;
  }
  const chosen = TESTS.find((t) => {
    const p = new URLSearchParams(t.href);
    return p.get('run') === test && p.get('q') === params.get('q') && p.get('shadows') === params.get('shadows');
  });
  if (!test || !chosen) {
    menu();
    return;
  }
  run = { title: chosen.title, date: new Date().toLocaleString(), lines: [] };
  runs.unshift(run);
  addEventListener('error', (event) => log(`Error: ${String(event.error?.stack ?? event.message)}`, 'bad'));
  addEventListener('unhandledrejection', (event) => log(`Error: ${String((event.reason as Error)?.stack ?? event.reason)}`, 'bad'));
  log(`${chosen.title}`, 'head');
  facts();
  try {
    if (test === 'memory') await memoryLadder();
    else if (test === 'frame') await frameLadder();
    else if (test === 'game') await gameTest(params.get('q') === 'low' ? 'low' : 'medium', params.get('shadows') === 'first');
  } catch (error) {
    if (!(error instanceof Lost)) log(`Error: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`, 'bad');
  }
  log('Done. Take a photo of this screen, or go back: the results are saved.');
  backLink();
}

void main();

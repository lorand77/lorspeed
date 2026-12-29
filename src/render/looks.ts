import * as THREE from 'three';
import middaySky from '../../assets/sky/kloofendal_48d_partly_cloudy_puresky.hdr?url';
import eveningSky from '../../assets/sky/syferfontein_18d_clear_puresky.hdr?url';
import grassUrl from '../../assets/textures/grass_ground_diff.jpg?url';
import redGroundUrl from '../../assets/textures/red_laterite_soil_stones_diff.jpg?url';
import { type LandId, landOf, SUNS } from '../sim/lands.ts';
import { fieldAt } from '../sim/scenery.ts';
import type { Stage } from '../sim/stage.ts';

/**
 * How each land looks (docs/look.md): sky, sun, haze, the ground's photo and colours, the road's
 * paint, the dust. What stands on it is drawn by sceneryView.ts.
 */
export type Look = {
  /** The sky photo, lighting the scene too; `turn`: about the vertical, so its sun is where ours is. */
  sky: { url: string; turn: number; brightness: number; light: number };
  sun: { x: number; y: number; z: number; colour: string; intensity: number };
  haze: { colour: string; near: number; far: number };
  /** How dark the scenery's baked shadows are, 0..1 (bakedShadows.ts). */
  shadow: number;
  /** The ground's photo, how many metres one copy covers, and what it's multiplied by (with the land's colour). */
  ground: { url: string; tile: number; brighten: THREE.Color };
  /** The land's colour at a place; `up`: 1 on flat ground, less on a slope. */
  land(stage: Stage, x: number, z: number, up: number, out: THREE.Color): THREE.Color;
  /** The flat land beyond the terrain (drawn without the photo). */
  beyond: THREE.Color;
  verge: { inner: string; outer: string };
  /** The centre line's colour, and the dust blown onto the road's edges, if any. */
  road: { centre: string; double: boolean; dust: string | null };
  /**
   * The start and finish banners and the checkpoints' flags: their colour, the letters', how much of
   * the light they throw back (0..1: the low evening sun bleaches a sign that throws back all of it)
   * and how much they glow by themselves, so that they read in the shade too.
   */
  signs: { colour: string; letters: string; lit: number; glow: number };
  /** The same two for the billboards' pictures (billboardsView.ts). */
  billboards: { lit: number; glow: number };
  /** Off the road: clods from the fields and the verge, and the dust (r, g, b). */
  clods: { field: Rgb; verge: Rgb; dust: Rgb };
};
type Rgb = readonly [number, number, number];

/** The ground photos' average colours (linear). */
const GRASS_MEAN = new THREE.Color(0.158, 0.119, 0.049);
const RED_GROUND_MEAN = new THREE.Color(0.132, 0.0499, 0.0283);

// ---- Tuscany ----

/**
 * Field colours (look.md palette): seven crops, then vineyard soil, olive grove grass, meadow.
 * Hedges darken field boundaries. The verge beside the road is its own strip (stageView.ts).
 */
const FIELD_COLOURS = ['#cf9a2c', '#e0b347', '#6f8f22', '#a9a032', '#8f5f35', '#c08a2e', '#5d8226', '#8d7a48', '#a39a55', '#86973a'].map((c) => new THREE.Color(c));
const HEDGE = new THREE.Color('#4d6532');
/** Vertex colours × the material's ×2.8 brightening × the grass photo. */
export const LAND_BRIGHTNESS = 0.9;
/** Field boundaries wander by up to this much, m, so fields aren't straight-edged polygons. */
const FIELD_WARP = 7;

function fieldColour(stage: Stage, x: number, z: number, _up: number, out: THREE.Color): THREE.Color {
  const wx = x + FIELD_WARP * (2 * smoothNoise(x / 50, z / 50) - 1);
  const wz = z + FIELD_WARP * (2 * smoothNoise(x / 50 + 17, z / 50 - 9) - 1);
  const field = fieldAt(stage.data.scenery.fields, wx, wz);
  out.copy(FIELD_COLOURS[field.kind] ?? FIELD_COLOURS[3]);
  if (field.edge < 5) out.lerp(HEDGE, 0.55 * (1 - field.edge / 5));
  out.multiplyScalar(0.85 + 0.3 * smoothNoise(x / 14 + 50, z / 14));
  return out.multiplyScalar(LAND_BRIGHTNESS);
}

// ---- Monument Valley ----

export const SAND = { light: new THREE.Color('#c4683a'), dark: new THREE.Color('#ab512b') };
const SLOPE = new THREE.Color('#93401f');

/** Red sand, lighter and darker in patches; bare rock where it's steep. */
function sandColour(_stage: Stage | null, x: number, z: number, up: number, out: THREE.Color): THREE.Color {
  const patches = 0.55 * smoothNoise(x / 55, z / 55) + 0.45 * smoothNoise(x / 13 + 31, z / 13);
  out.copy(SAND.light).lerp(SAND.dark, ramp(0.3, 0.7, patches));
  out.lerp(SLOPE, 0.8 * (1 - ramp(0.86, 0.97, up + (patches - 0.5) * 0.06)));
  // Multiplied with the photo later.
  return out.multiplyScalar(0.86 + 0.28 * smoothNoise(x / 160, z / 160 + 7)).multiplyScalar(LAND_BRIGHTNESS);
}

/** Turns the evening photo so that its sun (at 0.2 π from its +x towards +z) is where ours is. */
const skyTurn = (sun: { x: number; z: number }) => 0.2 * Math.PI - Math.atan2(sun.z, sun.x);

// ---- Arches ----

const SLICKROCK = { sand: new THREE.Color('#de925f'), darkSand: new THREE.Color('#cf7a49'), pale: new THREE.Color('#e3a074'), red: new THREE.Color('#d07a4c') };
const layerColour = new THREE.Color();

/** Orange sand; where the ground isn't flat, bare rock in pale and red layers, one above the other. */
function slickrockColour(stage: Stage, x: number, z: number, up: number, out: THREE.Color): THREE.Color {
  const patches = 0.55 * smoothNoise(x / 55, z / 55) + 0.45 * smoothNoise(x / 13 + 31, z / 13);
  out.copy(SLICKROCK.sand).lerp(SLICKROCK.darkSand, ramp(0.3, 0.7, patches));
  const y = stage.terrainHeight(x, z) + 3 * smoothNoise(x / 70, z / 70);
  layerColour.copy(SLICKROCK.pale).lerp(SLICKROCK.red, smoothNoise(y / 1.6, 0.5));
  out.lerp(layerColour, 0.85 * (1 - ramp(0.955, 0.99, up + (patches - 0.5) * 0.02)));
  return out.multiplyScalar(0.86 + 0.28 * smoothNoise(x / 160, z / 160 + 7)).multiplyScalar(LAND_BRIGHTNESS);
}

// ---- Bryce Canyon ----

const SOIL = { light: new THREE.Color('#d6935f'), dark: new THREE.Color('#c47a4c') };

/** Orange soil, washed down from the ribs; the rock on them is laid on in the shader (badlands.ts). */
function soilColour(_stage: Stage, x: number, z: number, _up: number, out: THREE.Color): THREE.Color {
  const patches = 0.55 * smoothNoise(x / 55, z / 55) + 0.45 * smoothNoise(x / 13 + 31, z / 13);
  out.copy(SOIL.light).lerp(SOIL.dark, ramp(0.3, 0.7, patches));
  return out.multiplyScalar(0.86 + 0.28 * smoothNoise(x / 160, z / 160 + 7)).multiplyScalar(LAND_BRIGHTNESS);
}

// ---- All of Utah ----

/** Blue: the opposite of the rock's orange (picked from six colours, docs/look.md). */
const UTAH_SIGNS: Look['signs'] = { colour: '#0060d8', letters: '#ffffff', lit: 0.3, glow: 0.22 };
const UTAH_BILLBOARDS: Look['billboards'] = { lit: 0.42, glow: 0.08 };

export const LOOKS: Record<LandId, Look> = {
  tuscany: {
    sky: { url: middaySky, turn: 0, brightness: 1, light: 0.7 },
    sun: { ...SUNS.tuscany, colour: '#fff0d6', intensity: 2.4 },
    haze: { colour: '#d6dcd6', near: 120, far: 1000 },
    shadow: 0.22,
    ground: { url: grassUrl, tile: 8, brighten: new THREE.Color(2.8, 2.8, 2.8) },
    land: fieldColour,
    beyond: FIELD_COLOURS[3].clone().multiplyScalar(LAND_BRIGHTNESS).multiply(GRASS_MEAN).multiplyScalar(2.8),
    verge: { inner: '#bcae62', outer: '#b3a55a' },
    road: { centre: '#f2f2ee', double: false, dust: null },
    signs: { colour: '#ffb020', letters: '#16130c', lit: 1, glow: 0.55 },
    billboards: { lit: 0.6, glow: 0.32 },
    clods: { field: [0.29, 0.25, 0.15], verge: [0.55, 0.5, 0.28], dust: [0.66, 0.58, 0.42] },
  },
  'monument-valley': {
    sky: { url: eveningSky, turn: skyTurn(SUNS['monument-valley']), brightness: 1.35, light: 0.75 },
    sun: { ...SUNS['monument-valley'], colour: '#ffb876', intensity: 3.1 },
    haze: { colour: '#d9b795', near: 350, far: 5200 },
    shadow: 0.42,
    ground: { url: redGroundUrl, tile: 5, brighten: new THREE.Color(1 / RED_GROUND_MEAN.r, 1 / RED_GROUND_MEAN.g, 1 / RED_GROUND_MEAN.b) },
    land: sandColour,
    beyond: SAND.light.clone().lerp(SAND.dark, 0.5).multiplyScalar(LAND_BRIGHTNESS),
    verge: { inner: '#c08256', outer: '#c06f42' },
    road: { centre: '#e5a91c', double: false, dust: '#b9683f' },
    signs: UTAH_SIGNS,
    billboards: UTAH_BILLBOARDS,
    clods: { field: [0.5, 0.25, 0.13], verge: [0.62, 0.36, 0.21], dust: [0.78, 0.5, 0.33] },
  },
  arches: {
    sky: { url: eveningSky, turn: skyTurn(SUNS.arches), brightness: 1.35, light: 0.75 },
    sun: { ...SUNS.arches, colour: '#ffb876', intensity: 3.1 },
    haze: { colour: '#d9b795', near: 250, far: 2600 },
    shadow: 0.42,
    ground: { url: redGroundUrl, tile: 5, brighten: new THREE.Color(1 / RED_GROUND_MEAN.r, 1 / RED_GROUND_MEAN.g, 1 / RED_GROUND_MEAN.b) },
    land: slickrockColour,
    beyond: SLICKROCK.sand.clone().lerp(SLICKROCK.darkSand, 0.5).multiplyScalar(LAND_BRIGHTNESS),
    verge: { inner: '#d6a47a', outer: '#d89868' },
    road: { centre: '#e5a91c', double: true, dust: '#c4774a' },
    signs: UTAH_SIGNS,
    billboards: UTAH_BILLBOARDS,
    clods: { field: [0.56, 0.31, 0.17], verge: [0.66, 0.42, 0.26], dust: [0.82, 0.58, 0.4] },
  },
  // More light in the shade than elsewhere: the walls light each other.
  bryce: {
    sky: { url: eveningSky, turn: skyTurn(SUNS.bryce), brightness: 1.35, light: 1 },
    sun: { ...SUNS.bryce, colour: '#ffb876', intensity: 3.1 },
    haze: { colour: '#d9b795', near: 150, far: 2400 },
    shadow: 0.42,
    ground: { url: redGroundUrl, tile: 5, brighten: new THREE.Color(1 / RED_GROUND_MEAN.r, 1 / RED_GROUND_MEAN.g, 1 / RED_GROUND_MEAN.b) },
    land: soilColour,
    beyond: SOIL.light.clone().lerp(SOIL.dark, 0.5).multiplyScalar(LAND_BRIGHTNESS),
    verge: { inner: '#cf9a70', outer: '#cd8a5a' },
    road: { centre: '#e5a91c', double: true, dust: '#c07a4c' },
    signs: UTAH_SIGNS,
    billboards: UTAH_BILLBOARDS,
    clods: { field: [0.55, 0.32, 0.19], verge: [0.65, 0.42, 0.27], dust: [0.82, 0.6, 0.43] },
  },
};

/** A stage's look; the test ground has Tuscany's sky. */
export const lookOf = (stage: Stage | null): Look => LOOKS[stage ? landOf(stage.data) : 'tuscany'];

/** Smooth random values 0..1 (for colours only). */
export function smoothNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const r = (i: number, j: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const top = r(ix, iz) + (r(ix + 1, iz) - r(ix, iz)) * u;
  const bottom = r(ix, iz + 1) + (r(ix + 1, iz + 1) - r(ix, iz + 1)) * u;
  return top + (bottom - top) * v;
}

function ramp(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

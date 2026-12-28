import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import grassTuftUrl from '../../assets/models/grass-tuft.glb?url';
import oliveTreeUrl from '../../assets/models/olive-tree.glb?url';
import { landOf } from '../sim/lands.ts';
import { Random } from '../sim/random.ts';
import { buildingBase, pieceBlock, pieces, SIZES, STRIDE } from '../sim/scenery.ts';
import type { Stage } from '../sim/stage.ts';
import { spiresOf, SPIRE_FOOTING } from '../sim/spires.ts';
import { type Badlands, SPIRE_SHAPES, spireGeometry, spireMaterial } from './badlands.ts';
import { bushPicture, crossedCards, desertPlants, grassPicture, juniperPicture, pinePicture, type Plant, plantMaterial } from './desert.ts';
import type { Quality } from './quality.ts';
import { buttes, sandstone } from './rocks.ts';
import { VERGE_WIDTH } from '../sim/surfaces.ts';
import { OFF } from './switches.ts';

/**
 * Draws a stage's scenery (src/sim/scenery.ts), as chosen in docs/look.md.
 *
 * Many copies of one thing (trees, tufts, vine rows) are drawn with instancing: the graphics
 * card draws one mesh many times in one go, each copy with its own position, turn and size.
 * The copies are grouped in squares of CHUNK metres, so squares outside the view are skipped,
 * and far squares switch to a simpler version (LOD, "level of detail").
 * Buildings, walls and rails are few and fixed: merged into one mesh each.
 */

const CHUNK = 160;
/** Bryce's spires and pines are seen from far off, all along the valley: bigger squares, fewer draws. */
const BIG_CHUNK = 200;
const Y = new THREE.Vector3(0, 1, 0);
const WALL_COLOURS = ['#dcc6a0', '#d2b48a', '#e2d2b4', '#c9a57a'].map((c) => new THREE.Color(c));

type Instance = { x: number; y: number; z: number; turn?: number; scale?: number; scaleY?: number; matrix?: THREE.Matrix4; colour?: THREE.Color };

/** One kind of thing in squares; near squares show `near`, far ones `far` (if any). */
type Lod = { centres: THREE.Vector3[]; near: THREE.Object3D[]; far: (THREE.Object3D | null)[]; range: number };

export class SceneryView {
  readonly root = new THREE.Group();
  readonly #lods: Lod[] = [];

  private constructor() {}

  static async build(stage: Stage, quality: Quality, rock: Badlands | null): Promise<SceneryView> {
    const view = new SceneryView();
    if (landOf(stage.data) !== 'tuscany') return view.#desert(stage, quality, rock);
    const s = stage.data.scenery;
    const heightAt = (x: number, z: number) => stage.terrainHeight(x, z);
    const random = new Random(stage.data.seed * 7 + 3);
    const [olive, tuft] = await Promise.all([loadModel(oliveTreeUrl, SIZES.oliveHeight), loadModel(grassTuftUrl, 0.7, '#c4b45e')]);

    // Cypresses: a turned outline (lathe), tall and narrow, dark green.
    const cypresses: Instance[] = [];
    for (let i = 0; i < s.cypresses.length; i += STRIDE.cypresses) {
      const [x, z, h] = s.cypresses.slice(i, i + 3);
      cypresses.push({ x, y: heightAt(x, z) - 0.3, z, turn: random.range(0, 6.28), scale: h / CYPRESS_HEIGHT, colour: new THREE.Color('#2f4b2b').multiplyScalar(random.range(0.85, 1.15)) });
    }
    if (!OFF.has('cypresses')) view.#add('cypresses', cypressGeometry(), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 }), cypresses, null, Infinity, true);

    // Olive trees: the model near, a grey-green blob on a trunk further away.
    const olives: Instance[] = [];
    for (let i = 0; i < s.olives.length; i += STRIDE.olives) {
      const [x, z, turn, scale] = s.olives.slice(i, i + 4);
      olives.push({ x, y: heightAt(x, z) - 0.1, z, turn, scale });
    }
    if (!OFF.has('olives')) view.#add('olive trees', olive.geometry, olive.material, olives, { geometry: oliveFar(), material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }) }, quality.detailRange, true);

    // Vine rows: leafy cut-out rows near, plain boxes far.
    const vines: Instance[] = [];
    for (const p of pieces(s.vines)) {
      const b = pieceBlock(heightAt, p, SIZES.vine.height, SIZES.vine.width);
      // The row geometry is 1 m long, centred, standing on y = 0: place it at the piece's middle, on the ground.
      const base = b.centre.clone().addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(b.rotation), -b.half.y);
      const matrix = new THREE.Matrix4().compose(base, b.rotation, new THREE.Vector3(b.half.x * 2, 1, 1));
      vines.push({ x: base.x, y: base.y, z: base.z, matrix, colour: new THREE.Color().setScalar(random.range(0.85, 1.1)) });
    }
    const vineMaterial = new THREE.MeshStandardMaterial({ map: vineTexture(random), alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true, roughness: 0.9 });
    const vineFarMaterial = new THREE.MeshStandardMaterial({ color: '#56722b', vertexColors: true, roughness: 0.9 });
    if (!OFF.has('vines')) view.#add('vine rows', vineGeometry(), vineMaterial, vines, { geometry: vineFar(), material: vineFarMaterial }, quality.detailRange, true);

    // Dry grass tufts, dense along the road (not stored: scattered here from the stage's seed).
    const tufts: Instance[] = [];
    const half = stage.width / 2;
    for (let i = 0; i < stage.road.length - 1; i++) {
      const p = stage.road[i];
      const d = stage.directions[i];
      for (const side of [-1, 1]) {
        for (let k = 0; k < quality.tuftsPerSide; k++) {
          const off = half + VERGE_WIDTH + 0.2 + random.next() * random.next() * 9; // the tufts begin with the fields
          const x = p.x - d.z * side * off + random.range(-1, 1) * d.x;
          const z = p.z + d.x * side * off + random.range(-1, 1) * d.z;
          if (stage.roadDistance(x, z) < half + 0.6) continue;
          tufts.push({ x, y: heightAt(x, z) - 0.05, z, turn: random.range(0, 6.28), scale: random.range(0.7, 1.5) });
        }
      }
    }
    if (!OFF.has('tufts')) view.#add('grass tufts', tuft.geometry, tuft.material, tufts, null, quality.tuftRange, false);

    if (!OFF.has('buildings')) view.root.add(Object.assign(buildings(stage, heightAt), { name: 'buildings' }), Object.assign(walls(stage, heightAt), { name: 'walls' }), Object.assign(rails(stage, heightAt), { name: 'rails' }));
    return view;
  }

  /** Utah: rocks (rocks.ts), Bryce's spires (badlands.ts), bushes and dry grass (desert.ts), junipers, pines, guard rails. */
  async #desert(stage: Stage, quality: Quality, rock: Badlands | null): Promise<SceneryView> {
    const heightAt = (x: number, z: number) => stage.terrainHeight(x, z);
    const random = new Random(stage.data.seed * 7 + 3);
    if (!OFF.has('buildings')) {
      if (rock) this.#spires(stage, quality, rock);
      else this.root.add(await (landOf(stage.data) === 'arches' ? sandstone : buttes)(stage, quality));
      this.root.add(Object.assign(rails(stage, heightAt), { name: 'rails' }));
    }
    const plants = desertPlants(stage, quality);
    const list = (from: Plant[], tint: string, wide: number): Instance[] =>
      from.map((p) => ({ x: p.x, y: heightAt(p.x, p.z) - 0.05, z: p.z, turn: p.turn, scale: p.scale * wide, scaleY: p.tall / wide, colour: new THREE.Color(tint).multiplyScalar(p.light) }));
    if (!OFF.has('olives')) this.#add('bushes', crossedCards(4, 0.25), plantMaterial(bushPicture(random)), list(plants.bushes, '#c9caa8', 1.25), null, quality.tuftRange * 2.5, true);
    const { junipers = [] } = stage.data.scenery;
    if (junipers.length && !OFF.has('olives')) {
      const trees: Instance[] = [];
      for (let i = 0; i < junipers.length; i += STRIDE.junipers) {
        const [x, z, turn, height] = junipers.slice(i, i + STRIDE.junipers);
        trees.push({ x, y: heightAt(x, z) - 0.1, z, turn, scale: height * 1.1, scaleY: 0.92, colour: new THREE.Color().setScalar(random.range(0.75, 1.15)) });
      }
      this.#add('junipers', crossedCards(6, 0.12), plantMaterial(juniperPicture(random)), trees, null, 1500, true);
    }
    const { pines = [] } = stage.data.scenery;
    if (pines.length && !OFF.has('olives')) {
      // Two kinds, by turns.
      for (const kind of [0, 1]) {
        const trees: Instance[] = [];
        for (let i = kind * STRIDE.pines; i < pines.length; i += 2 * STRIDE.pines) {
          const [x, z, turn, height] = pines.slice(i, i + STRIDE.pines);
          trees.push({ x, y: heightAt(x, z) - 0.2, z, turn, scale: height * 0.5, scaleY: 2, colour: new THREE.Color('#e6ddb8').multiplyScalar(random.range(0.8, 1.15)) });
        }
        this.#add('pines', crossedCards(5, 0), plantMaterial(pinePicture(random)), trees, null, 1500, true, BIG_CHUNK);
      }
    }
    if (!OFF.has('tufts')) this.#add('grass tufts', crossedCards(3, 0.12), plantMaterial(grassPicture(random)), list(plants.grass, '#ffffff', 1), null, quality.tuftRange, false);
    return this;
  }

  /** Bryce's spires: copies of a few shapes, turned and stretched; simpler ones further away. */
  #spires(stage: Stage, quality: Quality, rock: Badlands): void {
    const random = new Random(stage.data.seed * 7 + 11);
    const shapes: Instance[][] = Array.from({ length: SPIRE_SHAPES }, () => []);
    for (const s of spiresOf(stage.data.scenery.spires)) {
      const tall = s.height * (1 + SPIRE_FOOTING);
      shapes[random.int(0, SPIRE_SHAPES - 1)].push({ x: s.x, y: stage.terrainHeight(s.x, s.z), z: s.z, turn: random.range(0, 6.28), scale: s.radius, scaleY: tall / s.radius });
    }
    const material = spireMaterial(rock);
    shapes.forEach((list, k) => {
      const near = spireGeometry(k, quality.spire.rings, quality.spire.around);
      this.#add('spires', near, material, list, { geometry: spireGeometry(k, 8, 5), material }, quality.spire.range, true, BIG_CHUNK);
    });
  }

  /** Every frame: near or far versions by distance from the camera. */
  update(camera: THREE.Vector3): void {
    for (const lod of this.#lods) {
      for (let i = 0; i < lod.centres.length; i++) {
        const near = lod.centres[i].distanceToSquared(camera) < lod.range * lod.range;
        lod.near[i].visible = near;
        const far = lod.far[i];
        if (far) far.visible = !near;
      }
    }
  }

  /** Copies of a mesh in squares (and a far version per square). */
  #add(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, list: Instance[], far: { geometry: THREE.BufferGeometry; material: THREE.Material } | null, range: number, castShadow: boolean, chunk = CHUNK): void {
    const squares = new Map<string, Instance[]>();
    for (const it of list) {
      const key = `${Math.floor(it.x / chunk)},${Math.floor(it.z / chunk)}`;
      let square = squares.get(key);
      if (!square) squares.set(key, (square = []));
      square.push(it);
    }
    const lod: Lod = { centres: [], near: [], far: [], range: range + chunk * 0.7 };
    const q = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();
    const m = new THREE.Matrix4();
    const make = (g: THREE.BufferGeometry, mat: THREE.Material, items: Instance[], shadow: boolean) => {
      const mesh = new THREE.InstancedMesh(g, mat, items.length);
      mesh.name = name;
      items.forEach((it, i) => {
        if (it.matrix) m.copy(it.matrix);
        else m.compose(position.set(it.x, it.y, it.z), q.setFromAxisAngle(Y, it.turn ?? 0), scale.set(it.scale ?? 1, (it.scale ?? 1) * (it.scaleY ?? 1), it.scale ?? 1));
        mesh.setMatrixAt(i, m);
        if (it.colour) mesh.setColorAt(i, it.colour);
      });
      mesh.computeBoundingSphere(); // the copies' extent, so squares out of view are skipped
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      this.root.add(mesh);
      return mesh;
    };
    for (const items of squares.values()) {
      const centre = new THREE.Vector3();
      for (const it of items) centre.add(position.set(it.x, it.y, it.z));
      lod.centres.push(centre.divideScalar(items.length));
      lod.near.push(make(geometry, material, items, castShadow));
      // Ultra draws the full version everywhere: no far one.
      lod.far.push(far && range < Infinity ? make(far.geometry, far.material, items, false) : null);
    }
    if (range < Infinity) this.#lods.push(lod);
  }
}

/** A model as one geometry and one material, scaled to a height, standing on y = 0. */
async function loadModel(url: string, height: number, tint?: string): Promise<{ geometry: THREE.BufferGeometry; material: THREE.Material }> {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  let parts: THREE.BufferGeometry[] = [];
  let material: THREE.Material | null = null;
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    parts.push(g);
    material ??= o.material as THREE.Material;
  });
  // Merging needs all parts indexed or none.
  if (parts.some((g) => !g.index)) parts = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const k = height / (box.max.y - box.min.y);
  geometry.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2).scale(k, k, k);
  const m = (material as unknown as THREE.MeshStandardMaterial).clone();
  if (tint) m.color.set(tint);
  return { geometry, material: m };
}

/** A cypress's outline, [radius, height] from the ground up, m (12.6 m tall; scaled per tree). */
export const CYPRESS_OUTLINE = [[0, 0], [0.75, 0.6], [1.15, 2.5], [1.15, 5], [0.9, 8], [0.5, 10.5], [0.12, 12.2], [0, 12.6]];
export const CYPRESS_HEIGHT = 12.6;

/** A cypress, 12.6 m tall: a lathe outline with a slightly uneven surface. */
function cypressGeometry(): THREE.BufferGeometry {
  const outline = CYPRESS_OUTLINE.map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(outline, 10);
  const p = g.attributes.position;
  const random = new Random(11);
  for (let i = 0; i < p.count; i++) {
    const k = 1 + random.range(-0.1, 0.1);
    p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k);
  }
  // Close the seam the lathe leaves (first and last columns share positions).
  g.computeVertexNormals();
  return g;
}

/** Far olive tree: a trunk and a flattened grey-green blob, 5 m tall. */
function oliveFar(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.18, 0.28, 2, 5).translate(0, 1, 0).toNonIndexed();
  const crown = new THREE.IcosahedronGeometry(1, 0).scale(2.4, 1.6, 2.4).translate(0, 3.2, 0);
  const paint = (g: THREE.BufferGeometry, colour: string) => {
    const c = new THREE.Color(colour);
    const a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    g.deleteAttribute('uv');
    return g;
  };
  return mergeGeometries([paint(trunk, '#5a4a3a'), paint(crown, '#7d8c5c')]);
}

/** Metres of vine row one repeat of the vine texture covers. */
const VINE_TILE = 2;
/** The vine texture's rows: the canopy covers heights 0.5–1.6 m, the bare trunks below it. */
export const VINE_TOP = 1.6;
export const VINE_CANOPY = 0.5;

/**
 * A vine row 1 m long, centred on x = 0 (stretched to each piece's length, ~12 m, so the texture
 * repeats 12 ÷ VINE_TILE times along it): three upright cut-out layers of leaves (the middle one
 * with the trunks below) and a leafy top, the shape coming from the texture's transparent gaps.
 */
function vineGeometry(): THREE.BufferGeometry {
  const repeats = 12 / VINE_TILE;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colours: number[] = [];
  // A quad from its four corners (x, y, z, u, v each), facing either way (the material is two-sided).
  const quad = (light: number, ...c: number[][]) => {
    for (const k of [0, 1, 2, 2, 1, 3]) {
      const [x, y, z, u, v] = c[k];
      positions.push(x, y, z);
      uvs.push(u, v);
      // Darker low down, where the leaves shade each other (and the bright meadow in the sky
      // photo would otherwise light them from below).
      const shade = light * (0.45 + 0.55 * Math.min(1, Math.max(0, (y - VINE_CANOPY) / (VINE_TOP - VINE_CANOPY))));
      colours.push(shade, shade, shade);
    }
  };
  const canopyV = VINE_CANOPY / VINE_TOP;
  // Middle layer: trunks and leaves.
  quad(1, [-0.5, 0, 0, 0, 0], [0.5, 0, 0, repeats, 0], [-0.5, VINE_TOP, 0, 0, 1], [0.5, VINE_TOP, 0, repeats, 1]);
  // Side layers: leaves only, shifted along the row so their gaps don't line up.
  for (const z of [-0.26, 0.26]) {
    const shift = z > 0 ? 0.37 : 0.71;
    quad(1, [-0.5, VINE_CANOPY, z, shift, canopyV], [0.5, VINE_CANOPY, z, shift + repeats, canopyV], [-0.5, VINE_TOP - 0.08, z, shift, 1], [0.5, VINE_TOP - 0.08, z, shift + repeats, 1]);
  }
  // Top: the leafy band seen from above (darker: it faces the bright sky).
  const y = VINE_TOP - 0.12;
  quad(0.7, [-0.5, y, -0.3, 0.2, canopyV + 0.15], [0.5, y, -0.3, 0.2 + repeats, canopyV + 0.15], [-0.5, y, 0.3, 0.2, 0.92], [0.5, y, 0.3, 0.2 + repeats, 0.92]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * The vine texture, VINE_TILE metres of row: clusters of leaves in several greens over the canopy
 * height, ragged at the top and bottom, and two gnarled trunks below; transparent elsewhere.
 */
function vineTexture(random: Random): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 200; // 1.6 m high: 125 px per metre
  const g = c.getContext('2d')!;
  const px = c.width / VINE_TILE;
  const yOf = (m: number) => c.height - m * px;
  // Trunks: dark, slightly crooked, two per tile.
  g.strokeStyle = '#4a3a2a';
  g.lineCap = 'round';
  for (const at of [0.5, 1.5]) {
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(at * px, yOf(0));
    g.quadraticCurveTo((at + random.range(-0.1, 0.1)) * px, yOf(0.3), (at + random.range(-0.06, 0.06)) * px, yOf(VINE_CANOPY + 0.1));
    g.stroke();
  }
  // Leaves: overlapping round clusters, the canopy's edges ragged; drawn with wrap-around so the
  // texture tiles without a seam.
  const greens = ['#3f5a22', '#4d6b28', '#5b7a2e', '#6a8a35', '#7a9a3c'];
  for (let i = 0; i < 700; i++) {
    const x = random.range(0, c.width);
    const h = VINE_CANOPY + 0.08 + random.next() * (VINE_TOP - VINE_CANOPY - 0.18);
    const r = random.range(5, 12);
    g.fillStyle = greens[Math.floor(random.next() * greens.length)];
    for (const dx of [-c.width, 0, c.width]) {
      g.beginPath();
      g.ellipse(x + dx, yOf(h), r, r * 0.8, random.range(0, 3.14), 0, Math.PI * 2);
      g.fill();
    }
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/** Far vine row: a plain box of the same size. */
function vineFar(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 0.9, 0.6).translate(0, 1.0, 0);
  const p = g.attributes.position;
  const colours = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) colours.fill(p.getY(i) > 1 ? 1 : 0.4, i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return g;
}

/** A window bay of a Tuscan house wall: plaster, a window with green shutters (tinted by the wall colour). */
function windowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);
  // Soft plaster blotches.
  const random = new Random(5);
  for (let i = 0; i < 120; i++) {
    g.fillStyle = `rgba(150,120,90,${random.range(0.02, 0.07)})`;
    g.beginPath();
    g.arc(random.range(0, 128), random.range(0, 128), random.range(3, 12), 0, 6.28);
    g.fill();
  }
  // The window: y from the top of the canvas (the bay's top is the floor above).
  g.fillStyle = '#2a2a2a';
  g.fillRect(50, 34, 28, 46);
  g.fillStyle = '#3d5a3a';
  g.fillRect(34, 32, 16, 50);
  g.fillRect(78, 32, 16, 50);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = 36; y < 80; y += 5) {
    g.fillRect(36, y, 12, 1.5);
    g.fillRect(80, y, 12, 1.5);
  }
  g.fillStyle = '#e8e0d0';
  g.fillRect(46, 80, 36, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Every building: plastered walls with windows (UVs in bays and floors) and a terracotta hip roof. */
function buildings(stage: Stage, heightAt: (x: number, z: number) => number): THREE.Group {
  const s = stage.data.scenery.buildings;
  const wall = { positions: [] as number[], uvs: [] as number[], colours: [] as number[] };
  const roof = { positions: [] as number[], colours: [] as number[] };
  const random = new Random(stage.data.seed + 17);
  const BAY = 3.4;
  const FLOOR = 3;
  for (let i = 0; i < s.length; i += STRIDE.buildings) {
    const [x, z, dx, dz, w, d, h, colourIndex] = s.slice(i, i + 8);
    const base = buildingBase(heightAt, x, z, dx, dz, w, d);
    const floors = Math.max(1, Math.round(h / FLOOR));
    const top = base + floors * FLOOR + 0.3;
    const bottom = base - SIZES.buildingFooting;
    // Local (along width, along depth) to world: local x along (dx, dz), local z along (−dz, dx).
    const at = (lx: number, lz: number) => [x + lx * dx - lz * dz, z + lx * dz + lz * dx];
    const corners = [at(-w / 2, -d / 2), at(w / 2, -d / 2), at(w / 2, d / 2), at(-w / 2, d / 2)];
    const colour = WALL_COLOURS[colourIndex % WALL_COLOURS.length];
    for (let k = 0; k < 4; k++) {
      const [ax, az] = corners[k];
      const [bx, bz] = corners[(k + 1) % 4];
      const length = Math.hypot(bx - ax, bz - az);
      const bays = Math.max(1, Math.round(length / BAY));
      // v counts floors from the ground (the texture's window sits in the middle of each floor).
      const v0 = (bottom - base) / FLOOR;
      const v1 = (top - base) / FLOOR;
      // Two triangles wound so they face outwards (counter-clockwise seen from outside).
      wall.positions.push(ax, bottom, az, ax, top, az, bx, bottom, bz, bx, bottom, bz, ax, top, az, bx, top, bz);
      wall.uvs.push(0, v0, 0, v1, bays, v0, bays, v0, 0, v1, bays, v1);
      for (let n = 0; n < 6; n++) wall.colours.push(colour.r, colour.g, colour.b);
    }
    // Hip roof: ridge along the longer side, overhanging eaves.
    const o = 0.45;
    const W = w / 2 + o;
    const D = d / 2 + o;
    const rise = Math.min(w, d) * 0.27;
    const ridge = w >= d ? [at(-(W - D), 0), at(W - D, 0)] : [at(0, -(D - W)), at(0, D - W)];
    const e = [at(-W, -D), at(W, -D), at(W, D), at(-W, D)];
    const ry = top + rise;
    const tile = new THREE.Color('#b4552f').multiplyScalar(random.range(0.85, 1.1));
    const tri = (p: number[][], ys: number[]) => {
      p.forEach((q, k) => roof.positions.push(q[0], ys[k], q[1]));
      for (let n = 0; n < 3; n++) roof.colours.push(tile.r, tile.g, tile.b);
    };
    const [r0, r1] = ridge;
    if (w >= d) {
      tri([e[0], r1, e[1]], [top, ry, top]);
      tri([e[0], r0, r1], [top, ry, ry]);
      tri([e[2], r0, e[3]], [top, ry, top]);
      tri([e[2], r1, r0], [top, ry, ry]);
      tri([e[1], r1, e[2]], [top, ry, top]);
      tri([e[3], r0, e[0]], [top, ry, top]);
    } else {
      tri([e[1], r1, e[2]], [top, ry, top]);
      tri([e[1], r0, r1], [top, ry, ry]);
      tri([e[3], r0, e[0]], [top, ry, top]);
      tri([e[3], r1, r0], [top, ry, ry]);
      tri([e[0], r0, e[1]], [top, ry, top]);
      tri([e[2], r1, e[3]], [top, ry, top]);
    }
  }
  const group = new THREE.Group();
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wall.positions, 3));
  wg.setAttribute('uv', new THREE.Float32BufferAttribute(wall.uvs, 2));
  wg.setAttribute('color', new THREE.Float32BufferAttribute(wall.colours, 3));
  wg.computeVertexNormals();
  const walls = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ map: windowTexture(), vertexColors: true, roughness: 0.9 }));
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(roof.positions, 3));
  rg.setAttribute('color', new THREE.Float32BufferAttribute(roof.colours, 3));
  rg.computeVertexNormals();
  const roofs = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }));
  for (const m of [walls, roofs]) {
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
}

/** Dry-stone wall texture: irregular courses of pale stones. */
function stoneTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#6d6455';
  g.fillRect(0, 0, 256, 128);
  const random = new Random(23);
  for (let y = 0; y < 128; ) {
    const h = random.range(14, 24);
    for (let x = -random.range(0, 20); x < 256; ) {
      const w = random.range(18, 40);
      const v = random.range(0.78, 1.05);
      g.fillStyle = `rgb(${Math.round(196 * v)},${Math.round(184 * v)},${Math.round(160 * v)})`;
      g.beginPath();
      g.roundRect(x + 1.5, y + 1.5, w - 3, h - 3, 4);
      g.fill();
      x += w;
    }
    y += h;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** A box per straight piece, merged; UVs in metres (u per `tile` m). */
function piecesMesh(list: number[], heightAt: (x: number, z: number) => number, height: number, width: number, tile: number, material: THREE.Material): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  for (const p of pieces(list)) {
    const b = pieceBlock(heightAt, p, height, width);
    // Sunk a little, so the uneven ground doesn't show a gap under it.
    const g = new THREE.BoxGeometry(b.half.x * 2, height + 0.4, width).translate(0, -0.2, 0);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * b.half.x * 2) / tile, (uv.getY(i) * height) / (tile / 2));
    g.applyMatrix4(new THREE.Matrix4().compose(b.centre, b.rotation, new THREE.Vector3(1, 1, 1)));
    parts.push(g);
  }
  const mesh = new THREE.Mesh(parts.length ? mergeGeometries(parts) : new THREE.BufferGeometry(), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function walls(stage: Stage, heightAt: (x: number, z: number) => number): THREE.Mesh {
  return piecesMesh(stage.data.scenery.walls, heightAt, SIZES.wall.height, SIZES.wall.width, 2, new THREE.MeshStandardMaterial({ map: stoneTexture(), roughness: 1 }));
}

/** Guard rails: a steel band on posts every 2 m. */
function rails(stage: Stage, heightAt: (x: number, z: number) => number): THREE.Group {
  const group = new THREE.Group();
  // Rusted steel in Bryce Canyon, as in the real parks.
  const steel = new THREE.MeshStandardMaterial(landOf(stage.data) === 'bryce' ? { color: '#97664a', roughness: 0.8, metalness: 0.1 } : { color: '#b9bec2', roughness: 0.45, metalness: 0.6 });
  const list = stage.data.scenery.rails;
  // The band: a thin box from 0.45 to 0.75 m (the collider is the full height).
  const band: number[] = [];
  for (const p of pieces(list)) band.push(p.x1, p.z1, p.x2, p.z2);
  const bandMesh = piecesMesh(band, (x, z) => heightAt(x, z) + 0.45 + 0.2, 0.3, 0.08, 4, steel);
  group.add(bandMesh);
  const posts: THREE.Vector3[] = [];
  for (const p of pieces(list)) {
    const n = Math.max(1, Math.round(Math.hypot(p.x2 - p.x1, p.z2 - p.z1) / 2));
    for (let k = 0; k < n; k++) {
      const x = p.x1 + ((p.x2 - p.x1) * k) / n;
      const z = p.z1 + ((p.z2 - p.z1) * k) / n;
      posts.push(new THREE.Vector3(x, heightAt(x, z), z));
    }
  }
  const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.9, 0.1).translate(0, 0.35, 0), steel, posts.length);
  posts.forEach((p, i) => post.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)));
  post.castShadow = true;
  group.add(post);
  return group;
}

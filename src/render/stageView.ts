import * as THREE from 'three';
import asphaltUrl from '../../assets/textures/clean_asphalt_diff.jpg?url';
import { badlands, disposeWith, layRock } from './badlands.ts';
import { BANNER_POLE, knockablePoles, type Knock } from '../sim/roadside.ts';
import type { Stage } from '../sim/stage.ts';
import { LAND_BRIGHTNESS, type Look, lookOf, smoothNoise } from './looks.ts';
import type { Quality } from './quality.ts';
import { SANDSTONE } from './rocks.ts';
import { readSunMap, setSunMap } from './sunMap.ts';
import { VERGE_WIDTH } from '../sim/surfaces.ts';
import { OFF } from './switches.ts';
import { bakedShadows } from './bakedShadows.ts';
import { billboardsView } from './billboardsView.ts';
import { PolesView } from './polesView.ts';
import { SceneryView } from './sceneryView.ts';

/**
 * Terrain is drawn in square pieces of this many cells (512 m), so the parts behind the camera
 * are skipped. Big ones: each piece costs a draw call, and handing those over is much of each
 * frame on the Xbox (64-cell pieces made 43–81 draws, mostly far away under the fog).
 */
const CHUNK = 128;
/** One copy of the road texture covers this length of road, m (one dash and one gap). */
const ROAD_TILE = 12;

/** What the game holds of a stage's (or the test ground's) drawing. */
export type GroundDrawing = {
  root: THREE.Group;
  /** Every frame, with the camera's position (near/far detail). */
  update(camera: THREE.Vector3): void;
  /** Every frame: the posts and flags knocked over, at this tick count (with a fraction). */
  updatePoles?(knocks: readonly Knock[], ticks: number): void;
};

/**
 * Draws a stage: terrain with the field patchwork, road with painted lines, start and finish,
 * the roadside posts and the checkpoints' flags (polesView.ts), the scenery (sceneryView.ts) and the
 * billboards (billboardsView.ts).
 */
export async function buildStageView(stage: Stage, renderer: THREE.WebGLRenderer, quality: Quality): Promise<GroundDrawing> {
  const look = lookOf(stage);
  const group = new THREE.Group();
  const rock = stage.data.scenery.spires ? await badlands(stage) : null;
  const scenery = SceneryView.build(stage, quality, rock);
  const loader = new THREE.TextureLoader();
  const [ground, asphalt] = await Promise.all([loader.loadAsync(look.ground.url), loader.loadAsync(asphaltUrl)]);
  const anisotropy = renderer.capabilities.getMaxAnisotropy();

  ground.wrapS = ground.wrapT = THREE.RepeatWrapping;
  ground.colorSpace = THREE.SRGBColorSpace;
  ground.anisotropy = anisotropy;
  // The ground photos are dark: brighten them (grass, look.md: ×2.8) and tint them with vertex colours.
  const terrainMaterial = new THREE.MeshStandardMaterial({ map: ground, vertexColors: true, roughness: 0.95, color: look.ground.brighten });
  if (rock) {
    layRock(terrainMaterial, rock, [0.7, 0.88, 1]);
    disposeWith(terrainMaterial, rock);
  }
  // Named parts: the diagnostics page (src/diag.ts) adds them one at a time.
  const named = (name: string, objects: THREE.Object3D[]) => objects.map((o) => Object.assign(o, { name }));
  if (!OFF.has('terrain')) group.add(...named('terrain', [...terrainChunks(stage, look, terrainMaterial), landBeyond(stage, look)]));
  const poles = new PolesView(stage, knockablePoles(stage));
  if (!OFF.has('road')) group.add(...named('road', [road(stage, look, asphalt, anisotropy), poles.root, ...lines(stage, look.signs)]));
  if (!OFF.has('terrain')) group.add(...named('verge', [verge(stage, look, ground)]));
  const [view, billboards] = await Promise.all([scenery, billboardsView(stage, look, anisotropy)]);
  view.root.name = 'scenery';
  if (!OFF.has('scenery')) group.add(view.root, ...named('billboards', [billboards]));
  // Low graphics: only the car casts a shadow (the sun's shadow map is drawn with far less).
  if (!quality.sceneryShadows) group.traverse((o) => (o.castShadow = false));
  // Where rocks shade the road (Arches, Bryce Canyon), everything but Arches' rocks reads the sun map.
  setSunMap(stage, look);
  // Every preset: the scenery's shadows to the horizon, worked out once (bakedShadows.ts).
  if (!OFF.has('scenery') && !OFF.has('baked')) group.add(bakedShadows(stage, look, quality));
  if (stage.data.scenery.fins || rock) {
    group.traverse((o) => {
      const material = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (material && o.name !== SANDSTONE) for (const m of [material].flat()) readSunMap(m, m.userData.plant);
    });
  }
  freeCopiesOnceDrawn(group);
  return { root: group, update: (camera) => view.update(camera), updatePoles: (knocks, ticks) => poles.update(knocks, ticks) };
}

/**
 * Shapes are built in JavaScript arrays and copied to the graphics card when first drawn; after
 * that the arrays are only memory (about 25 MB for a stage). Let them go once copied: the Xbox's
 * Edge has little memory, and phones gain too. Bounds are computed first (drawing skips what is
 * out of view by them). Nothing draws a stage again from these arrays: a new graphics preset
 * builds the stage anew, and a lost graphics card reloads the page (src/game.ts). The posts are
 * the exception: they move when the car hits them, so their places are marked as changing.
 */
function freeCopiesOnceDrawn(root: THREE.Object3D): void {
  const free = function (this: { array: unknown }) {
    this.array = null;
  };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    for (const a of [...Object.values(g.attributes), g.index]) if (a instanceof THREE.BufferAttribute && a.usage === THREE.StaticDrawUsage) a.onUpload(free);
    const instanced = o as THREE.InstancedMesh;
    if (instanced.isInstancedMesh) {
      if (!instanced.boundingSphere) instanced.computeBoundingSphere();
      if (instanced.instanceMatrix.usage === THREE.StaticDrawUsage) instanced.instanceMatrix.onUpload(free);
      instanced.instanceColor?.onUpload(free);
    }
  });
}

function terrainChunks(stage: Stage, look: Look, material: THREE.Material): THREE.Mesh[] {
  const t = stage.data.terrain;
  const h = stage.heights;
  const meshes: THREE.Mesh[] = [];
  const colour = new THREE.Color();
  for (let cz = 0; cz < t.nz - 1; cz += CHUNK) {
    for (let cx = 0; cx < t.nx - 1; cx += CHUNK) {
      const wx = Math.min(CHUNK, t.nx - 1 - cx) + 1; // points along x in this chunk
      const wz = Math.min(CHUNK, t.nz - 1 - cz) + 1;
      const positions = new Float32Array(wx * wz * 3);
      const normals = new Float32Array(wx * wz * 3);
      const uvs = new Float32Array(wx * wz * 2);
      const colours = new Float32Array(wx * wz * 3);
      for (let j = 0; j < wz; j++) {
        for (let i = 0; i < wx; i++) {
          const ix = cx + i;
          const iz = cz + j;
          const k = j * wx + i;
          const x = t.x0 + ix * t.cell;
          const z = t.z0 + iz * t.cell;
          positions.set([x, h[iz * t.nx + ix], z], k * 3);
          // Normal from the neighbours' heights (the same across chunk borders: no seams).
          const hl = h[iz * t.nx + Math.max(0, ix - 1)];
          const hr = h[iz * t.nx + Math.min(t.nx - 1, ix + 1)];
          const hd = h[Math.max(0, iz - 1) * t.nx + ix];
          const hu = h[Math.min(t.nz - 1, iz + 1) * t.nx + ix];
          const n = new THREE.Vector3(hl - hr, 2 * t.cell, hd - hu).normalize();
          normals.set([n.x, n.y, n.z], k * 3);
          uvs.set([x / look.ground.tile, z / look.ground.tile], k * 2);
          look.land(stage, x, z, n.y, colour);
          colours.set([colour.r, colour.g, colour.b], k * 3);
        }
      }
      const index: number[] = [];
      for (let j = 0; j < wz - 1; j++) {
        for (let i = 0; i < wx - 1; i++) {
          const a = j * wx + i;
          index.push(a, a + wx, a + 1, a + 1, a + wx, a + wx + 1);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
      geometry.setIndex(index);
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = !!stage.data.scenery.spires; // Bryce's ribs and walls
      mesh.receiveShadow = true;
      meshes.push(mesh);
    }
  }
  return meshes;
}

/** Flat land at the edge height all round the terrain, out to the haze, so the land has no visible end. */
function landBeyond(stage: Stage, look: Look): THREE.Mesh {
  const t = stage.data.terrain;
  const inset = t.cell; // tucked just under the terrain's edge
  const x0 = t.x0 + inset;
  const z0 = t.z0 + inset;
  const x1 = t.x0 + (t.nx - 1) * t.cell - inset;
  const z1 = t.z0 + (t.nz - 1) * t.cell - inset;
  const far = 10000;
  // A big square with the terrain's rectangle cut out (drawn in x, -z, then laid flat).
  const shape = new THREE.Shape([new THREE.Vector2(x0 - far, -(z0 - far)), new THREE.Vector2(x1 + far, -(z0 - far)), new THREE.Vector2(x1 + far, -(z1 + far)), new THREE.Vector2(x0 - far, -(z1 + far))]);
  shape.holes.push(new THREE.Path([new THREE.Vector2(x0, -z0), new THREE.Vector2(x0, -z1), new THREE.Vector2(x1, -z1), new THREE.Vector2(x1, -z0)]));
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: look.beyond, roughness: 1 }));
  mesh.position.y = t.edgeHeight - 0.2;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * The verge: a strip of short dry grass (look C, picked 2026-12-24) or, in the desert, gravelly sand on both sides of the road, VERGE_WIDTH wide, where the
 * physics has it (src/sim/surfaces.ts); the fields begin at its outer edge. Its own shape rather
 * than terrain colours: the terrain's 4 m grid can't draw a clean edge.
 */
function verge(stage: Stage, look: Look, ground: THREE.Texture): THREE.Mesh {
  const half = stage.width / 2;
  const n = stage.road.length;
  // Per road point: left outer, left inner, right inner, right outer.
  const positions = new Float32Array(n * 4 * 3);
  const uvs = new Float32Array(n * 4 * 2);
  const colours = new Float32Array(n * 4 * 3);
  const inner = new THREE.Color(look.verge.inner).multiplyScalar(LAND_BRIGHTNESS);
  const outer = new THREE.Color(look.verge.outer).multiplyScalar(LAND_BRIGHTNESS);
  const c = new THREE.Color();
  stage.road.forEach((p, i) => {
    const d = stage.directions[i];
    [-(half + VERGE_WIDTH), -half, half, half + VERGE_WIDTH].forEach((off, k) => {
      const x = p.x - d.z * off;
      const z = p.z + d.x * off;
      const v = i * 4 + k;
      positions.set([x, Math.max(p.y - 0.04, stage.terrainHeight(x, z) + 0.02), z], v * 3);
      uvs.set([x / look.ground.tile, z / look.ground.tile], v * 2);
      c.copy(k === 1 || k === 2 ? inner : outer).multiplyScalar(0.9 + 0.2 * smoothNoise(x / 9, z / 9));
      colours.set([c.r, c.g, c.b], v * 3);
    });
  });
  const index: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    for (const k of [0, 2]) {
      const a = i * 4 + k;
      const b = a + 4;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ map: ground, vertexColors: true, roughness: 0.95, color: look.ground.brighten, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

function road(stage: Stage, look: Look, asphalt: THREE.Texture, anisotropy: number): THREE.Mesh {
  const { vertices, indices } = stage.roadMesh();
  const spacing = stage.data.road.spacing;
  const uvs = new Float32Array((vertices.length / 3) * 2);
  for (let i = 0; i < stage.road.length; i++) uvs.set([0, (i * spacing) / ROAD_TILE, 1, (i * spacing) / ROAD_TILE], i * 4);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  const texture = new THREE.CanvasTexture(roadCanvas(asphalt.image as HTMLImageElement, stage.width, look.road));
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  // Drawn a little in front of the terrain under it, so the two never flicker through each other.
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

/** The asphalt photo with the painted lines: solid white edges, a dashed centre line (Arches: a double solid one); in the desert, sand blown onto its sides. */
function roadCanvas(asphalt: HTMLImageElement, width: number, look: Look['road']): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const g = canvas.getContext('2d')!;
  g.drawImage(asphalt, 0, 0, 512, 512);
  g.drawImage(asphalt, 0, 512, 512, 512);
  g.fillStyle = 'rgba(40,40,44,0.3)';
  g.fillRect(0, 0, 512, 1024);
  const px = 512 / width; // pixels per metre across
  const py = 1024 / ROAD_TILE; // and along
  if (look.dust) {
    for (const [from, to] of [[0, 0.8 * px], [512, 512 - 0.8 * px]]) {
      const drift = g.createLinearGradient(from, 0, to, 0);
      drift.addColorStop(0, `${look.dust}cc`);
      drift.addColorStop(1, `${look.dust}00`);
      g.fillStyle = drift;
      g.fillRect(Math.min(from, to), 0, 0.8 * px, 1024);
    }
  }
  g.fillStyle = '#f2f2ee';
  g.fillRect(0.25 * px, 0, 0.15 * px, 1024);
  g.fillRect(512 - 0.4 * px, 0, 0.15 * px, 1024);
  g.fillStyle = look.centre;
  if (look.double) for (const x of [-0.2, 0.08]) g.fillRect(256 + x * px, 0, 0.12 * px, 1024);
  else g.fillRect(256 - 0.06 * px, 0, 0.12 * px, 4.5 * py); // 4.5 m dash, 7.5 m gap
  return canvas;
}

/** Chequered lines across the road at the start and the finish, with a banner over each (its poles are solid: roadside.ts). */
function lines(stage: Stage, signs: Look['signs']): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const checker = document.createElement('canvas');
  checker.width = 256;
  checker.height = 32;
  const g = checker.getContext('2d')!;
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 2; j++) {
      g.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f0';
      g.fillRect(i * 16, j * 16, 16, 16);
    }
  }
  const checkerTexture = new THREE.CanvasTexture(checker);
  checkerTexture.colorSpace = THREE.SRGBColorSpace;
  const lineMaterial = new THREE.MeshStandardMaterial({ map: checkerTexture, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });

  for (const [s, label] of [
    [stage.data.start, 'START'],
    [stage.data.checkpoints.at(-1)!, 'FINISH'],
  ] as const) {
    const p = stage.at(s);
    const yaw = Math.atan2(-p.direction.z, p.direction.x);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(1.0, stage.width), lineMaterial);
    line.rotation.set(-Math.PI / 2, yaw, 0, 'YXZ');
    line.position.copy(p.position);
    out.push(line);
    out.push(banner(label, stage.width + 2 * BANNER_POLE.offset, p.position, yaw, signs));
  }
  return out;
}

function banner(label: string, span: number, at: THREE.Vector3, yaw: number, signs: Look['signs']): THREE.Group {
  const group = new THREE.Group();
  const poleMaterial = new THREE.MeshStandardMaterial({ color: '#d9d9d4', roughness: 0.5, metalness: 0.3 });
  for (const side of [-1, 1]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(BANNER_POLE.radius, BANNER_POLE.radius, BANNER_POLE.height, 10), poleMaterial);
    pole.position.set(0, BANNER_POLE.height / 2, (side * span) / 2);
    pole.castShadow = true;
    group.add(pole);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = signs.colour;
  g.fillRect(0, 0, 1024, 128);
  g.fillStyle = signs.letters;
  g.font = '700 92px "Barlow Semi Condensed", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 512, 68);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // Slightly self-lit, so its colour shows even in its own shadow.
  const lit = new THREE.Color().setScalar(signs.lit);
  const face = new THREE.MeshStandardMaterial({ map: texture, color: lit, roughness: 0.7, emissive: '#ffffff', emissiveMap: texture, emissiveIntensity: signs.glow });
  const edge = new THREE.MeshStandardMaterial({ color: new THREE.Color(signs.colour).multiply(lit), roughness: 0.7, emissive: signs.colour, emissiveIntensity: signs.glow * 0.73 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.1, span), [face, face, edge, edge, edge, edge]);
  board.position.y = 5.0;
  board.castShadow = true;
  group.add(board);
  group.position.copy(at);
  group.rotation.y = yaw;
  return group;
}

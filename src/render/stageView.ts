import * as THREE from 'three';
import asphaltUrl from '../../assets/textures/clean_asphalt_diff.jpg?url';
import grassUrl from '../../assets/textures/grass_ground_diff.jpg?url';
import type { Stage } from '../sim/stage.ts';

/** Terrain is drawn in square pieces of this many cells, so the parts behind the camera are skipped. */
const CHUNK = 64;
/** The grass photo covers this many metres (look.md: 8 m). */
const GRASS_TILE = 8;
/** One copy of the road texture covers this length of road, m (one dash and one gap). */
const ROAD_TILE = 12;
/** Roadside posts: every this many metres, this far from the road's edge. */
const POST_SPACING = 40;
const POST_OFFSET = 1.0;

/**
 * Draws a stage: terrain, road with painted lines, roadside posts, start and finish. Milestone 2:
 * plain grass land; the Tuscan scenery (fields, trees, houses) comes in milestone 3.
 */
export async function buildStageView(stage: Stage, renderer: THREE.WebGLRenderer): Promise<THREE.Group> {
  const group = new THREE.Group();
  const loader = new THREE.TextureLoader();
  const [grass, asphalt] = await Promise.all([loader.loadAsync(grassUrl), loader.loadAsync(asphaltUrl)]);
  const anisotropy = renderer.capabilities.getMaxAnisotropy();

  grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
  grass.colorSpace = THREE.SRGBColorSpace;
  grass.anisotropy = anisotropy;
  // The grass photo is dark: brighten it (look.md: ×2.8) and tint it with vertex colours.
  const terrainMaterial = new THREE.MeshStandardMaterial({ map: grass, vertexColors: true, roughness: 0.95 });
  terrainMaterial.color.setScalar(2.8);
  group.add(...terrainChunks(stage, terrainMaterial), landBeyond(stage));
  group.add(road(stage, asphalt, anisotropy), posts(stage), ...lines(stage));
  return group;
}

function terrainChunks(stage: Stage, material: THREE.Material): THREE.Mesh[] {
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
          uvs.set([x / GRASS_TILE, z / GRASS_TILE], k * 2);
          landColour(x, z, colour);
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
      mesh.receiveShadow = true;
      meshes.push(mesh);
    }
  }
  return meshes;
}

/** Warm grass colours, varying gently over the land (look.md palette; fields come in milestone 3). */
const LAND = ['#a9a032', '#c08a2e', '#6f8f22', '#cf9a2c'].map((c) => new THREE.Color(c));
function landColour(x: number, z: number, out: THREE.Color): THREE.Color {
  const a = smoothNoise(x / 260, z / 260);
  const b = smoothNoise(x / 90 + 31, z / 90 - 17);
  out.copy(LAND[0]).lerp(LAND[1], a * 0.45).lerp(LAND[2], Math.max(0, b - 0.4) * 1.1);
  return out.multiplyScalar(0.36); // the material brightens ×2.8
}

/** Smooth random values 0..1 (for colours only). */
function smoothNoise(x: number, z: number): number {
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

/** Flat land at the edge height all round the terrain, out to the haze, so the land has no visible end. */
function landBeyond(stage: Stage): THREE.Mesh {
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
  // The grass photo's average colour (linear) × the brightening × the land tint.
  const colour = landColour(0, 0, new THREE.Color()).multiply(new THREE.Color(0.158, 0.119, 0.049)).multiplyScalar(2.8);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: colour, roughness: 1 }));
  mesh.position.y = t.edgeHeight - 0.2;
  mesh.receiveShadow = true;
  return mesh;
}

function road(stage: Stage, asphalt: THREE.Texture, anisotropy: number): THREE.Mesh {
  const { vertices, indices } = stage.roadMesh();
  const spacing = stage.data.road.spacing;
  const uvs = new Float32Array((vertices.length / 3) * 2);
  for (let i = 0; i < stage.road.length; i++) uvs.set([0, (i * spacing) / ROAD_TILE, 1, (i * spacing) / ROAD_TILE], i * 4);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  const texture = new THREE.CanvasTexture(roadCanvas(asphalt.image as HTMLImageElement, stage.width));
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  // Drawn a little in front of the terrain under it, so the two never flicker through each other.
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

/** The asphalt photo with the painted lines: solid white edges, a dashed centre line. */
function roadCanvas(asphalt: HTMLImageElement, width: number): HTMLCanvasElement {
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
  g.fillStyle = '#f2f2ee';
  g.fillRect(0.25 * px, 0, 0.15 * px, 1024);
  g.fillRect(512 - 0.4 * px, 0, 0.15 * px, 1024);
  g.fillRect(256 - 0.06 * px, 0, 0.12 * px, 4.5 * py); // 4.5 m dash, 7.5 m gap
  return canvas;
}

/** White posts with a black band, both sides of the road (they also help judge speed). */
function posts(stage: Stage): THREE.Group {
  const spots: THREE.Vector3[] = [];
  for (let s = 0; s < stage.length; s += POST_SPACING) {
    const p = stage.at(s);
    for (const side of [-1, 1]) {
      const off = side * (stage.width / 2 + POST_OFFSET);
      spots.push(new THREE.Vector3(p.position.x - p.direction.z * off, p.position.y, p.position.z + p.direction.x * off));
    }
  }
  const group = new THREE.Group();
  const parts = [
    { geometry: new THREE.BoxGeometry(0.12, 1.0, 0.12), colour: '#f4f4f0', y: 0.45 },
    { geometry: new THREE.BoxGeometry(0.13, 0.2, 0.13), colour: '#151515', y: 0.75 },
  ];
  const m = new THREE.Matrix4();
  for (const part of parts) {
    const mesh = new THREE.InstancedMesh(part.geometry, new THREE.MeshStandardMaterial({ color: part.colour, roughness: 0.6 }), spots.length);
    spots.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(p.x, p.y + part.y, p.z)));
    mesh.castShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Chequered lines across the road at the start and the finish, with a banner over each. */
function lines(stage: Stage): THREE.Object3D[] {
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
    out.push(banner(label, stage.width + 2 * (POST_OFFSET + 0.4), p.position, yaw));
  }
  return out;
}

function banner(label: string, span: number, at: THREE.Vector3, yaw: number): THREE.Group {
  const group = new THREE.Group();
  const poleMaterial = new THREE.MeshStandardMaterial({ color: '#d9d9d4', roughness: 0.5, metalness: 0.3 });
  for (const side of [-1, 1]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 5.6, 10), poleMaterial);
    pole.position.set(0, 2.8, (side * span) / 2);
    pole.castShadow = true;
    group.add(pole);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ffb020';
  g.fillRect(0, 0, 1024, 128);
  g.fillStyle = '#16130c';
  g.font = '700 92px "Barlow Semi Condensed", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 512, 68);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // Slightly self-lit, so it reads as the accent colour even in its own shadow.
  const face = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.7, emissive: '#ffffff', emissiveMap: texture, emissiveIntensity: 0.55 });
  const edge = new THREE.MeshStandardMaterial({ color: '#ffb020', roughness: 0.7, emissive: '#ffb020', emissiveIntensity: 0.4 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.1, span), [face, face, edge, edge, edge, edge]);
  board.position.y = 5.0;
  board.castShadow = true;
  group.add(board);
  group.position.copy(at);
  group.rotation.y = yaw;
  return group;
}

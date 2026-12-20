import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import asphaltUrl from '../../assets/textures/clean_asphalt_diff.jpg?url';
import asphaltRoughUrl from '../../assets/textures/clean_asphalt_rough.jpg?url';
import type { Ground, Look } from '../sim/ground.ts';

/** The asphalt photo covers this many metres. */
const ASPHALT_TILE = 5;
/** Painted lines on the test ground, every this many metres (to judge speed). */
const LINE_SPACING = 50;

/** Draws the test ground from the same shape list the physics uses. */
export function buildGroundView(ground: Ground, renderer: THREE.WebGLRenderer): THREE.Group {
  const group = new THREE.Group();
  const materials: Record<Look, THREE.Material> = {
    ground: asphaltMaterial(renderer, ground.halfSize * 2),
    wall: new THREE.MeshStandardMaterial({ color: '#b9b4aa', roughness: 0.9 }),
    ramp: new THREE.MeshStandardMaterial({ color: '#a8a39a', roughness: 0.85, flatShading: true }),
    bump: new THREE.MeshStandardMaterial({ color: '#e0b020', roughness: 0.6 }),
    road: new THREE.MeshStandardMaterial({ color: '#555' }),
    scenery: new THREE.MeshStandardMaterial({ color: '#777' }),
  };

  for (const shape of ground.shapes) {
    let mesh: THREE.Mesh;
    if (shape.kind === 'box' && shape.look === 'ground') {
      // The floor: just its top face.
      mesh = new THREE.Mesh(new THREE.PlaneGeometry(shape.half.x * 2, shape.half.z * 2), materials.ground);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(shape.centre.x, shape.centre.y + shape.half.y, shape.centre.z);
    } else if (shape.kind === 'box') {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(shape.half.x * 2, shape.half.y * 2, shape.half.z * 2), materials[shape.look]);
      mesh.position.set(shape.centre.x, shape.centre.y, shape.centre.z);
    } else if (shape.kind === 'hull') {
      mesh = new THREE.Mesh(new ConvexGeometry(shape.points.map((p) => new THREE.Vector3(p.x, p.y, p.z))), materials[shape.look]);
    } else if (shape.kind === 'bump') {
      mesh = new THREE.Mesh(new THREE.CapsuleGeometry(shape.radius, shape.halfLength * 2, 4, 24), materials[shape.look]);
      mesh.rotation.x = Math.PI / 2;
      mesh.position.set(shape.centre.x, shape.centre.y, shape.centre.z);
    } else continue; // stage shapes: drawn by stageView.ts
    mesh.receiveShadow = true;
    mesh.castShadow = shape.look !== 'ground';
    group.add(mesh);
  }

  group.add(paintedLines(ground));
  return group;
}

function asphaltMaterial(renderer: THREE.WebGLRenderer, size: number): THREE.MeshStandardMaterial {
  const loader = new THREE.TextureLoader();
  const repeat = size / ASPHALT_TILE;
  const tiled = (url: string, srgb: boolean) => {
    const t = loader.load(url);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  };
  return new THREE.MeshStandardMaterial({
    map: tiled(asphaltUrl, true),
    roughnessMap: tiled(asphaltRoughUrl, false),
  });
}

/** A grid of white lines every 50 m, and a wide start line. */
function paintedLines(ground: Ground): THREE.Mesh {
  const strips: THREE.BufferGeometry[] = [];
  const strip = (x: number, z: number, sizeX: number, sizeZ: number) => {
    const g = new THREE.PlaneGeometry(sizeX, sizeZ);
    g.rotateX(-Math.PI / 2);
    g.translate(x, 0.01, z);
    strips.push(g);
  };
  const h = ground.halfSize;
  for (let d = -h + LINE_SPACING; d < h; d += LINE_SPACING) {
    strip(d, 0, 0.15, h * 2);
    strip(0, d, h * 2, 0.15);
  }
  strip(ground.start.x + 3, ground.start.z, 0.6, 8);
  const material = new THREE.MeshStandardMaterial({
    color: '#e8e8e0',
    roughness: 0.7,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(mergeGeometries(strips), material);
  mesh.receiveShadow = true;
  return mesh;
}

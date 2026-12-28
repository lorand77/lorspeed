import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buttesOf, footOf, noise } from '../sim/buttes.ts';
import { balancedOf, finsOf, toFin } from '../sim/fins.ts';
import { landOf } from '../sim/lands.ts';
import { Random } from '../sim/random.ts';
import type { Stage } from '../sim/stage.ts';
import { VERGE_WIDTH } from '../sim/surfaces.ts';
import type { Quality } from './quality.ts';

/**
 * The plants of Utah (docs/look.md): bushes and dry grass, which are only decoration: scattered
 * here from the stage's seed, not stored and not solid; and the pictures they and the junipers are drawn with.
 */

export type Plant = { x: number; z: number; turn: number; scale: number; tall: number; light: number };

/** Bushes lie in patches; dry grass grows by the road. The same every time for a stage and a preset. */
export function desertPlants(stage: Stage, quality: Quality): { bushes: Plant[]; grass: Plant[] } {
  const random = new Random(stage.data.seed * 7 + 5);
  const list = buttesOf(stage.data.scenery.buttes).filter((b) => stage.outside(b.x, b.z) < 200);
  const fins = finsOf(stage.data.scenery.fins).filter((f) => stage.outside(f.x0, f.z0) < 200);
  const stones = balancedOf(stage.data.scenery.balanced);
  // Arches has more rock and less sand: its bushes stand further apart.
  const land = landOf(stage.data);
  const patchy = land === 'arches' ? 0.16 : land === 'bryce' ? 0.3 : 0.05;
  // Nothing grows on Bryce's steep ribs.
  const steep = (x: number, z: number) => land === 'bryce' && Math.abs(stage.terrainHeight(x + 2, z) - stage.terrainHeight(x - 2, z)) + Math.abs(stage.terrainHeight(x, z + 2) - stage.terrainHeight(x, z - 2)) > 2.2;
  const free = stage.width / 2 + VERGE_WIDTH;
  const spot = (i: number, off: number): Plant | null => {
    const p = stage.road[i];
    const d = stage.directions[i];
    const x = p.x - d.z * off + random.range(-1, 1) * d.x;
    const z = p.z + d.x * off + random.range(-1, 1) * d.z;
    const plant = { x, z, turn: random.range(0, 6.28), scale: random.next(), tall: random.range(0.75, 1.1), light: random.range(0.75, 1.15) };
    if (stage.roadDistance(x, z) < free + 0.3 || steep(x, z)) return null;
    if (list.some((b) => Math.hypot(b.x - x, b.z - z) < footOf(b) * 0.95)) return null;
    return fins.some((f) => toFin(f, x, z) < f.half * 1.6 + 1) || stones.some((b) => Math.hypot(b.x - x, b.z - z) < 7 * b.size) ? null : plant;
  };
  const bushes: Plant[] = [];
  const grass: Plant[] = [];
  for (let i = 0; i < stage.road.length - 1; i++) {
    for (const side of [-1, 1]) {
      for (let k = 0; k < quality.bushesPerSide; k++) {
        const b = spot(i, side * (free + 1 + 150 * random.next() ** 1.7));
        if (b && noise(b.x / 17, 7, b.z / 17) + 0.5 * noise(b.x / 60, 1, b.z / 60) > patchy) bushes.push({ ...b, scale: 0.6 + b.scale * 1.15 });
      }
      for (let k = 0; k < quality.tuftsPerSide / 2; k++) {
        const g = spot(i, side * (free + 0.3 + 26 * random.next() ** 2));
        if (g && noise(g.x / 9, 4, g.z / 9) > -0.15) grass.push({ ...g, scale: 0.35 + g.scale * 0.5 });
      }
    }
  }
  return { bushes, grass };
}

/** `count` upright pictures crossing in the middle, 1 m wide and high; lit as if they faced up, like the ground they stand on. */
export function crossedCards(count: number, lean: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.48, 0).rotateX((i % 2 ? 1 : -1) * lean).rotateY((i / count) * Math.PI + 0.2);
    const n = g.attributes.normal;
    for (let k = 0; k < n.count; k++) n.setXYZ(k, 0, 1, 0);
    parts.push(g);
  }
  return mergeGeometries(parts);
}

export function plantMaterial(picture: THREE.Texture): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ map: picture, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 });
  // Three.js turns the light round on a surface's back; a leaf is lit the same from both sides.
  const hook = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  material.onBeforeCompile = material.userData.ownShader = hook;
  material.customProgramCacheKey = () => 'plants';
  material.userData.plant = true; // (sunMap.ts)
  return material;
}

function picture(draw: (g: CanvasRenderingContext2D, size: number) => void, size = 256, height = size): THREE.CanvasTexture {
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height });
  draw(canvas.getContext('2d')!, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Sagebrush: twigs fanning out from the ground to a loose dome of small grey-green leaves. */
export function bushPicture(random: Random): THREE.CanvasTexture {
  const leaves = ['#767c5e', '#8f9678', '#63694c', '#a5aa8b', '#545a40'];
  return picture((g, size) => {
    g.lineCap = 'round';
    for (let i = 0; i < 95; i++) {
      // A twig's end: anywhere in a half circle, higher in the middle, with an uneven edge.
      const a = random.range(-1.35, 1.35);
      const reach = Math.sqrt(random.next()) * (0.8 + 0.2 * noise(a * 4, 2.5, 0.5));
      const x = size / 2 + Math.sin(a) * reach * size * 0.44;
      const y = size - Math.cos(a) * reach * size * 0.86 - 6;
      g.strokeStyle = i % 2 ? '#6a5a48' : '#7d6c57';
      g.lineWidth = random.range(1, 2.4);
      g.beginPath();
      g.moveTo(size / 2 + Math.sin(a) * 12, size);
      g.quadraticCurveTo(size / 2 + (x - size / 2) * 0.35, y + (size - y) * 0.35, x, y);
      g.stroke();
      for (let k = 0; k < 17; k++) {
        g.fillStyle = leaves[random.int(0, leaves.length - 1)];
        g.beginPath();
        g.ellipse(x + random.range(-15, 15), y + random.range(-13, 13), random.range(1.6, 3.2), random.range(3, 6.5), random.range(-0.9, 0.9), 0, 7);
        g.fill();
      }
    }
  });
}

/** Dry grass: a tuft of pale yellow blades. */
export function grassPicture(random: Random): THREE.CanvasTexture {
  const blades = ['#cdb36a', '#b8994e', '#e0cb87', '#a88a48'];
  return picture((g, size) => {
    g.lineCap = 'round';
    for (let i = 0; i < 150; i++) {
      const a = random.range(-0.75, 0.75);
      const l = size * random.range(0.52, 0.93) * (1 - 0.35 * (a / 0.75) ** 2);
      const x = size / 2 + random.range(-20, 20);
      g.strokeStyle = blades[random.int(0, 3)];
      g.lineWidth = random.range(1.2, 3.2);
      g.beginPath();
      g.moveTo(x, size);
      g.quadraticCurveTo(x + Math.sin(a) * l * 0.45, size - l * 0.6, x + Math.sin(a) * l, size - Math.cos(a) * l);
      g.stroke();
    }
  });
}

/** A juniper: a few bare stems and a dense, dark, rounded crown. */
export function juniperPicture(random: Random): THREE.CanvasTexture {
  const greens = ['#3e4d2b', '#51613a', '#2f3b22', '#657246'];
  return picture((g, size) => {
    g.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const a = random.range(-0.5, 0.5);
      const l = size * random.range(0.35, 0.6);
      g.strokeStyle = i % 2 ? '#5d4a38' : '#6d5844';
      g.lineWidth = random.range(3, 6);
      g.beginPath();
      g.moveTo(size / 2 + random.range(-6, 6), size);
      g.quadraticCurveTo(size / 2 + Math.sin(a) * l * 0.4, size - l * 0.6, size / 2 + Math.sin(a) * l, size - Math.cos(a) * l);
      g.stroke();
    }
    for (let i = 0; i < 560; i++) {
      const a = random.range(0, 6.28);
      const out = Math.sqrt(random.next()) * (0.86 + 0.14 * noise(Math.cos(a) * 3, Math.sin(a) * 3, 1.5));
      g.fillStyle = greens[i % 4];
      g.beginPath();
      g.ellipse(size / 2 + Math.cos(a) * out * size * 0.43, size * 0.42 + Math.sin(a) * out * size * 0.37, random.range(4, 10), random.range(3, 6), a, 0, 7);
      g.fill();
    }
  });
}

/** A ponderosa pine: an orange trunk, bare below, and an open crown of needle tufts. Twice as tall as wide. */
export function pinePicture(random: Random): THREE.CanvasTexture {
  const bark = ['#9c5d38', '#7f4a2c', '#ad6d45'];
  const needles = ['#2c3d1c', '#3b5027', '#4b6231', '#243216', '#5c733c'];
  return picture((g, w) => {
    const h = w * 2;
    const k = w / 512;
    const lean = random.range(-10, 10) * k;
    const trunk = (y: number) => w / 2 + lean * (1 - y / h) + 3 * k * Math.sin(y / (70 * k));
    g.lineCap = 'round';
    for (let y = h; y > h * 0.06; y -= 4 * k) {
      const r = (2.5 + (8.5 * y) / h) * k;
      g.fillStyle = bark[random.int(0, 2)];
      g.fillRect(trunk(y) - r, y - 4 * k, r * 2, 5 * k);
    }
    const tuft = (x: number, y: number, r: number) => {
      for (let i = 0; i < 80; i++) {
        const a = random.range(0, 6.28);
        g.strokeStyle = needles[random.int(0, 4)];
        g.lineWidth = random.range(0.8, 1.7) * k;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(a) * r * random.range(0.5, 1), y + Math.sin(a) * r * random.range(0.4, 0.8));
        g.stroke();
      }
    };
    for (let i = 0; i < 74; i++) {
      const down = (i / 74) ** 0.9;
      const y = h * (0.05 + 0.65 * down);
      const reach = (i % 2 ? 1 : -1) * w * 0.46 * Math.min(1, 0.12 + 1.5 * down) * (down > 0.8 ? 0.8 : 1) * random.range(0.45, 1);
      const x = trunk(y);
      const drop = Math.abs(reach) * random.range(-0.1, 0.28);
      g.strokeStyle = '#5d3e28';
      g.lineWidth = 2.6 * k;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + reach, y + drop);
      g.stroke();
      for (let u = 0.25; u <= 1; u += 0.17) tuft(x + reach * u, y + drop * u, random.range(12, 22) * k);
    }
  }, 512, 1024);
}

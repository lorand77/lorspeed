import * as THREE from 'three';
import { type BillboardPart, billboardParts, billboardSize } from '../sim/billboards.ts';
import type { Stage } from '../sim/stage.ts';
import type { Look } from './looks.ts';

/** Every design's picture; only those on the stage are loaded. */
const PICTURES = import.meta.glob<string>('../../assets/billboards/*.webp', { query: '?url', import: 'default', eager: true });

const WOOD = '#6b5138';
const BACK = '#5a4634';
/** How much the wood glows by itself: driving towards the sun, its shaded side would look black. */
const WOOD_GLOW = 0.3;

/** The old signs for the other Lor games (src/sim/billboards.ts): a picture in front, plain boards behind, on wooden posts. */
export async function billboardsView(stage: Stage, look: Look, anisotropy: number): Promise<THREE.Group> {
  const root = new THREE.Group();
  if (stage.billboards.length === 0) return root;
  const loader = new THREE.TextureLoader();
  const pictures = await Promise.all(stage.billboards.map((b) => loader.loadAsync(PICTURES[`../../assets/billboards/${b.design}.webp`])));

  const wood: BillboardPart[] = [];
  const place = (o: THREE.Object3D, { centre, rotation }: BillboardPart) => {
    o.position.copy(centre);
    o.quaternion.copy(rotation);
  };
  stage.billboards.forEach((b, i) => {
    const parts = billboardParts(b, (x, z) => stage.terrainHeight(x, z));
    wood.push(...parts.wood);
    const picture = pictures[i];
    picture.colorSpace = THREE.SRGBColorSpace;
    picture.anisotropy = anisotropy;
    // One design has blocks missing: the picture is see-through there (alphaTest), and so is the back.
    const { lit, glow } = look.billboards;
    const front = new THREE.MeshStandardMaterial({ map: picture, color: new THREE.Color().setScalar(lit), roughness: 0.9, alphaTest: 0.5, emissive: '#ffffff', emissiveMap: picture, emissiveIntensity: glow });
    const plain = silhouette(picture.image as HTMLImageElement, BACK);
    const back = new THREE.MeshStandardMaterial({ map: plain, roughness: 0.95, alphaTest: 0.5, side: THREE.BackSide, emissive: '#ffffff', emissiveMap: plain, emissiveIntensity: WOOD_GLOW });
    const { width, height, thickness } = billboardSize(b);
    for (const [material, z] of [[front, thickness / 2], [back, 0]] as const) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height).translate(0, 0, z), material);
      place(face, parts.board);
      face.castShadow = material === front;
      face.receiveShadow = true;
      root.add(face);
    }
  });

  // All the wood in one draw.
  const beams = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: WOOD, roughness: 0.95, emissive: WOOD, emissiveIntensity: WOOD_GLOW }), wood.length);
  const beam = new THREE.Object3D();
  wood.forEach((part, i) => {
    place(beam, part);
    beam.scale.copy(part.half).multiplyScalar(2);
    beam.updateMatrix();
    beams.setMatrixAt(i, beam.matrix);
  });
  beams.castShadow = beams.receiveShadow = true;
  root.add(beams);
  return root;
}

/** A small plain picture with another one's see-through places. */
function silhouette(image: HTMLImageElement, colour: string): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 48;
  const g = canvas.getContext('2d')!;
  g.drawImage(image, 0, 0, 96, 48);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = colour;
  g.fillRect(0, 0, 96, 48);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

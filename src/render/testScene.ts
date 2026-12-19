import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import carUrl from '../../assets/cars/asti-stradale-89.glb?url';
import skyUrl from '../../assets/sky/kloofendal_48d_partly_cloudy_puresky.hdr?url';
import grassUrl from '../../assets/textures/grass_ground_diff.jpg?url';

/**
 * Milestone 0's test scene: a spinning lit cube next to the Asti on a grass plane under the
 * Tuscany sky. Settings (sun, sky strength, camera) are the ones chosen in docs/look.md.
 * Resolves once the car and sky are loaded and the first frame is drawn.
 */
export async function startTestScene(container: HTMLElement): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 2000);
  camera.position.set(-4.2, 1.9, 4.8);
  camera.lookAt(0.6, 0.7, 0);

  // The sun: warm white, high, with a shadow box just around the car.
  const sun = new THREE.DirectionalLight('#fff0d6', 2.4);
  sun.position.set(-6, 16, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 50 });
  sun.shadow.bias = -0.0004;
  scene.add(sun);

  // Ground: the grass photo texture repeated every 8 m.
  const grass = new THREE.TextureLoader().load(grassUrl);
  grass.colorSpace = THREE.SRGBColorSpace;
  grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
  grass.repeat.set(200 / 8, 200 / 8);
  grass.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshStandardMaterial({ map: grass, color: '#c8b070' }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // The cube, in the UI accent colour, floating beside the car.
  const cube = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: '#ffb020', roughness: 0.4 }),
  );
  cube.position.set(-1.5, 1.4, -3.5);
  cube.castShadow = true;
  scene.add(cube);

  const [sky, gltf] = await Promise.all([
    new HDRLoader().loadAsync(skyUrl),
    new GLTFLoader().loadAsync(carUrl),
  ]);

  // The photo sky is both the background and the light that reflects off the paint.
  sky.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = sky;
  scene.environment = sky;
  scene.environmentIntensity = 0.7;

  // The car: stand it on the ground, centred on the origin.
  const car = gltf.scene;
  car.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  const box = new THREE.Box3().setFromObject(car);
  const centre = box.getCenter(new THREE.Vector3());
  car.position.set(-centre.x, -box.min.y, -centre.z);
  scene.add(car);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const timer = new THREE.Timer();
  renderer.setAnimationLoop((time) => {
    timer.update(time);
    const dt = timer.getDelta();
    cube.rotation.x += 0.5 * dt;
    cube.rotation.y += 0.8 * dt;
    renderer.render(scene, camera);
  });

  // Wait for the first drawn frame.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

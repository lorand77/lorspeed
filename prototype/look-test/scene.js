import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

// ---------- variant settings from the URL ----------
const P = new URLSearchParams(location.search);
const V = {
  sky: P.get('sky') || 'kloofendal_48d_partly_cloudy_puresky',
  textured: P.get('textured') === '1',
  palette: P.get('palette') || 'natural',
  density: +(P.get('density') || 1),
  cam: P.get('cam') || 'high',
  fogNear: +(P.get('fogNear') || 250),
  fogFar: +(P.get('fogFar') || 1600),
  sun: P.get('sun') || 'ffffff',
  sunI: +(P.get('sunI') || 2.2),
  car: P.get('car') || '1e5bd8',
  seed: +(P.get('seed') || 7),
};
const W = 1280, H = 720;

// ---------- seeded random + noise ----------
let s = V.seed * 9301 + 49297;
const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
const perm = new Uint8Array(512); { const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) perm[i] = p[i & 255]; }
const grad = (h, x, y) => { const g = h & 7; const u = g < 4 ? x : y, v = g < 4 ? y : x; return ((g & 1) ? -u : u) + ((g & 2) ? -2 * v : 2 * v); };
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
function noise(x, y) { const X = Math.floor(x) & 255, Y = Math.floor(y) & 255; x -= Math.floor(x); y -= Math.floor(y); const u = fade(x), v = fade(y);
  const a = perm[X] + Y, b = perm[X + 1] + Y;
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(grad(perm[a], x, y), grad(perm[b], x - 1, y), u), THREE.MathUtils.lerp(grad(perm[a + 1], x, y - 1), grad(perm[b + 1], x - 1, y - 1), u), v) * 0.35; }
const fbm = (x, y, o = 5) => { let a = 1, f = 1, t = 0, n = 0; for (let i = 0; i < o; i++) { t += a * noise(x * f, y * f); n += a; a *= 0.5; f *= 2.02; } return t / n; };

// ---------- road (spline in XZ) ----------
const ctrl = [[-780, 260], [-560, 200], [-420, 120], [-300, 150], [-170, 70], [-70, 30], [0, 0], [70, -45], [140, -40], [210, -110], [290, -150], [360, -95], [450, -150], [560, -90], [700, -160], [800, -120]];
const curve = new THREE.CatmullRomCurve3(ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
const N = Math.round(curve.getLength() / 2);
const pts = curve.getSpacedPoints(N);

// natural hills + a few placed bumps
const bumps = [];
function baseH(x, z) {
  let h = 38 * fbm(x / 420 + 10, z / 420 + 3) + 6 * fbm(x / 90, z / 90, 3);
  for (const b of bumps) { const d2 = ((x - b.x) ** 2 + (z - b.z) ** 2) / (b.r * b.r); h += b.h * Math.exp(-d2); }
  return h;
}
// car frame (for placing features relative to the view)
const carIdx = pts.findIndex(p => p.x >= 0);
const carP = pts[carIdx].clone();
const fwd = pts[carIdx + 3].clone().sub(pts[carIdx - 3]).setY(0).normalize();
const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
const at = (f, r) => carP.clone().addScaledVector(fwd, f).addScaledVector(right, r);
const farm = at(230, -95); bumps.push({ x: farm.x, z: farm.z, r: 70, h: 22 });
const town = at(900, 260); bumps.push({ x: town.x, z: town.z, r: 160, h: 70 });

// road heights: sample, smooth
const ry = pts.map(p => baseH(p.x, p.z));
let sm = ry.slice(); for (let pass = 0; pass < 6; pass++) { const n = sm.slice(); for (let i = 0; i < sm.length; i++) { let t = 0, c = 0; for (let k = -8; k <= 8; k++) { const j = i + k; if (j >= 0 && j < sm.length) { t += sm[j]; c++; } } n[i] = t / c; } sm = n; }
pts.forEach((p, i) => p.y = sm[i]);

function nearestRoad(x, z) {
  let best = 1e9, bi = 0;
  for (let i = 0; i < pts.length; i += 4) { const d = (pts[i].x - x) ** 2 + (pts[i].z - z) ** 2; if (d < best) { best = d; bi = i; } }
  for (let i = Math.max(0, bi - 4); i < Math.min(pts.length, bi + 5); i++) { const d = (pts[i].x - x) ** 2 + (pts[i].z - z) ** 2; if (d < best) { best = d; bi = i; } }
  return { d: Math.sqrt(best), y: pts[bi].y };
}
const sstep = (a, b, x) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function groundH(x, z) {
  const h = baseH(x, z); const r = nearestRoad(x, z);
  if (r.d > 34) return h;
  return THREE.MathUtils.lerp(r.y - 0.25, h, sstep(8, 34, r.d));
}

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const hdr = await new RGBELoader().loadAsync(`../../assets/sky/${V.sky}.hdr`);
hdr.mapping = THREE.EquirectangularReflectionMapping;
scene.background = hdr; scene.environment = hdr; scene.environmentIntensity = +(P.get('env') || 0.55);
if (P.get('bg') !== 'hdr') { const c = document.createElement('canvas'); c.width = 2; c.height = 256; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#2f6fc4'); gr.addColorStop(0.42, '#7fb0e2'); gr.addColorStop(0.5, '#d4e6f3'); gr.addColorStop(1, '#d4e6f3'); g.fillStyle = gr; g.fillRect(0, 0, 2, 256); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping; scene.background = t; }
const fogCol = new THREE.Color(V.palette === 'warm' ? 0xd6dcd6 : 0xcadcea);
scene.fog = new THREE.Fog(fogCol, V.fogNear, V.fogFar);

const sun = new THREE.DirectionalLight(new THREE.Color('#' + V.sun), V.sunI);
sun.position.copy(carP).add(new THREE.Vector3(-60, 160, 90)); sun.target.position.copy(carP);
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -140, right: 140, top: 140, bottom: -140, near: 1, far: 500 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);

// ---------- terrain with field patchwork ----------
const SIZE = 1800, SEG = 560;
const tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG); tg.rotateX(-Math.PI / 2);
tg.translate(carP.x + fwd.x * 500, 0, carP.z + fwd.z * 500);
const pal = V.palette === 'warm'
  ? ['#cf9a2c', '#e0b347', '#6f8f22', '#a9a032', '#8f5f35', '#c08a2e', '#5d8226']
  : ['#b8963e', '#cdb05a', '#5f8030', '#8e9a40', '#86643f', '#a88a42', '#4f7330'];
const palC = pal.map(c => new THREE.Color(c));
const seeds = []; for (let i = 0; i < 420; i++) seeds.push({ x: carP.x - 400 + rnd() * 1800, z: carP.z - 900 + rnd() * 1800, c: palC[Math.floor(rnd() * palC.length)] });
const verge = new THREE.Color(V.palette === 'warm' ? '#a89a48' : '#8f9150'), hedge = new THREE.Color('#4d6532');
const pos = tg.attributes.position, cols = new Float32Array(pos.count * 3), tmp = new THREE.Color();
for (let i = 0; i < pos.count; i++) {
  const x = pos.getX(i), z = pos.getZ(i);
  const r = nearestRoad(x, z), h = baseH(x, z);
  pos.setY(i, r.d > 34 ? h : THREE.MathUtils.lerp(r.y - 0.25, h, sstep(8, 34, r.d)));
  // voronoi fields (warped)
  const wx = x + 25 * noise(x / 60, z / 60), wz = z + 25 * noise(x / 60 + 5, z / 60 + 5);
  let d1 = 1e9, d2 = 1e9, c1 = null; for (const sd of seeds) { const d = (sd.x - wx) ** 2 + (sd.z - wz) ** 2; if (d < d1) { d2 = d1; d1 = d; c1 = sd.c; } else if (d < d2) d2 = d; }
  tmp.copy(c1);
  const edge = Math.sqrt(d2) - Math.sqrt(d1);
  if (edge < 3) tmp.lerp(hedge, 0.55 * (1 - edge / 3));
  tmp.lerp(verge, 1 - sstep(8, 15, r.d));
  const v = 0.08 * fbm(x / 12, z / 12, 3); tmp.offsetHSL(0, 0, v);
  cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
}
tg.setAttribute('color', new THREE.BufferAttribute(cols, 3)); tg.computeVertexNormals();
const texLoader = new THREE.TextureLoader();
const tmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
if (V.textured) { const g = await texLoader.loadAsync('../../assets/textures/' + (P.get('grass') || 'grass_ground') + '_diff.jpg'); g.wrapS = g.wrapT = THREE.RepeatWrapping; g.colorSpace = THREE.SRGBColorSpace; g.repeat.set(SIZE / 8, SIZE / 8); tmat.map = g; tmat.color.setScalar(+(P.get('gmul') || 2.8)); }
const terrain = new THREE.Mesh(tg, tmat); terrain.receiveShadow = true; scene.add(terrain);

// ---------- road mesh with painted lines ----------
const cv = document.createElement('canvas'); cv.width = 512; cv.height = 1024; const cx = cv.getContext('2d');
if (V.textured) { const img = await new Promise(res => { const im = new Image(); im.onload = () => res(im); im.src = '../../assets/textures/clean_asphalt_diff.jpg'; }); cx.drawImage(img, 0, 0, 512, 1024); cx.fillStyle = 'rgba(40,40,44,0.35)'; cx.fillRect(0, 0, 512, 1024); }
else { cx.fillStyle = '#4a4b4f'; cx.fillRect(0, 0, 512, 1024); for (let i = 0; i < 9000; i++) { const g = 60 + Math.floor(rnd() * 30); cx.fillStyle = `rgba(${g},${g},${g + 3},0.5)`; cx.fillRect(rnd() * 512, rnd() * 1024, 2, 2); } }
cx.fillStyle = '#f2f2ee'; cx.fillRect(18, 0, 12, 1024); cx.fillRect(482, 0, 12, 1024);
cx.fillRect(250, 0, 12, 420); cx.fillRect(250, 512, 12, 420);
const roadTex = new THREE.CanvasTexture(cv); roadTex.wrapT = THREE.RepeatWrapping; roadTex.colorSpace = THREE.SRGBColorSpace; roadTex.anisotropy = 8;
const RW = 7.2, rp = [], ru = [], ri = [];
let dist = 0;
for (let i = 0; i < pts.length; i++) {
  const p = pts[i], q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
  const t = q.clone().sub(o).setY(0).normalize(), n = new THREE.Vector3(-t.z, 0, t.x);
  if (i) dist += p.distanceTo(pts[i - 1]);
  for (const sgn of [-1, 1]) { const v = p.clone().addScaledVector(n, sgn * RW / 2); rp.push(v.x, p.y + 0.02, v.z); ru.push(sgn < 0 ? 0 : 1, dist / 14); }
  if (i) { const a = (i - 1) * 2; ri.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
}
const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2)); rg.setIndex(ri); rg.computeVertexNormals();
const road = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.85 })); road.receiveShadow = true; scene.add(road);

// ---------- helpers for instanced props ----------
const dummy = new THREE.Object3D();
function instanced(geo, mat, list, cast = true) {
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((t, i) => { dummy.position.set(t.x, t.y, t.z); dummy.rotation.set(0, t.ry || 0, 0); dummy.scale.set(t.sx || t.s || 1, t.sy || t.s || 1, t.sz || t.s || 1); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); if (t.c) m.setColorAt(i, t.c); });
  m.castShadow = cast; m.receiveShadow = true; scene.add(m); return m;
}
const free = (x, z, min = 11) => nearestRoad(x, z).d > min;

// roadside posts (white with black band), every 40 m both sides
const posts = [], bands = [];
for (let i = 0; i < pts.length; i += 20) { const p = pts[i], q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)]; const t = q.clone().sub(o).setY(0).normalize(); for (const sgn of [-1, 1]) { const x = p.x - t.z * sgn * 4.6, z = p.z + t.x * sgn * 4.6; posts.push({ x, y: p.y + 0.5, z }); bands.push({ x, y: p.y + 0.85, z }); } }
instanced(new THREE.BoxGeometry(0.12, 1.0, 0.12), new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.6 }), posts);
instanced(new THREE.BoxGeometry(0.13, 0.2, 0.13), new THREE.MeshStandardMaterial({ color: 0x111111 }), bands, false);

// cypress: avenue from road to farmhouse + scattered
const cyGeo = new THREE.LatheGeometry([[0, 0], [0.75, 0.6], [1.15, 2.5], [1.15, 5], [0.9, 8], [0.5, 10.5], [0.12, 12.2], [0, 12.6]].map(([r, y]) => new THREE.Vector2(r, y)), 10);
const cyMat = new THREE.MeshStandardMaterial({ color: 0x2f4b2b, roughness: 0.95 });
const cyp = [];
const aStart = at(150, -12), aDir = farm.clone().sub(aStart).setY(0); const aLen = aDir.length(); aDir.normalize(); const aN = new THREE.Vector3(-aDir.z, 0, aDir.x);
for (let d = 8; d < aLen - 14; d += 9) for (const sg of [-1, 1]) { const x = aStart.x + aDir.x * d + aN.x * sg * 4, z = aStart.z + aDir.z * d + aN.z * sg * 4; cyp.push({ x, y: groundH(x, z) - 0.3, z, s: 0.9 + rnd() * 0.3 }); }
for (let i = 0; i < 70 * V.density; i++) { const f = 30 + rnd() * 700, r = (rnd() - 0.5) * 700; const p = at(f, r); if (free(p.x, p.z)) { const n = 1 + Math.floor(rnd() * 3); for (let k = 0; k < n; k++) { const x = p.x + k * 3.5, z = p.z + k * 1.5; cyp.push({ x, y: groundH(x, z) - 0.3, z, s: 0.8 + rnd() * 0.4 }); } } }
instanced(cyGeo, cyMat, cyp);


// ---------- downloaded models (round 3) ----------
const useModels = P.get('models') === '1';
const gl = new GLTFLoader();
async function loadParts(name, targetH, tint) {
  const root = (await gl.loadAsync('../../assets/models/' + name + '.glb')).scene; root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
  const k = targetH / size.y, parts = [];
  const norm = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2));
  root.traverse(o => { if (o.isMesh) { if (tint) { o.material = o.material.clone(); const c = tint[o.material.name] || tint['*']; if (c) o.material.color.set(c); } const g = o.geometry.clone(); g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(norm, o.matrixWorld)); parts.push({ g, m: o.material }); } });
  return parts;
}
function placeModel(parts, list, cast = true) {
  for (const { g, m } of parts) { const im = new THREE.InstancedMesh(g, m, list.length);
    list.forEach((t, i) => { dummy.position.set(t.x, t.y, t.z); dummy.rotation.set(0, t.ry || 0, 0); dummy.scale.setScalar(t.s || 1); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); });
    im.castShadow = cast; im.receiveShadow = true; scene.add(im); }
}
const M = useModels ? {
  olive: await loadParts('olive-tree', 5.0), tuft: await loadParts('grass-tuft', 0.7, { '*': '#a39a4a' }),
  bush: [], bushF: [], rock: [], house: null,
} : null;

// olive groves: trunk + grey-green crown
const oT = [], oC = [];
const groves = [at(70, 45), at(330, 120), at(120, -160)]; if (V.density > 1) groves.push(at(40, -60), at(520, -40), at(260, 230));
for (const g of groves) for (let a = 0; a < 7; a++) for (let b = 0; b < 6; b++) { const x = g.x + a * 9 + rnd() * 2, z = g.z + b * 9 + rnd() * 2; if (!free(x, z)) continue; const y = groundH(x, z); const s = 0.8 + rnd() * 0.4; oT.push({ x, y: y + 0.9 * s, z, s }); oC.push({ x, y: y + 2.6 * s, z, sx: 2.3 * s, sy: 1.5 * s, sz: 2.3 * s, ry: rnd() * 6 }); }
if (useModels) placeModel(M.olive, oT.map(t => ({ x: t.x, y: t.y - 0.9 * t.s - 0.1, z: t.z, s: t.s, ry: rnd() * 6.28 })));
else { instanced(new THREE.CylinderGeometry(0.18, 0.28, 1.8, 6), new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: 1 }), oT);
instanced(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x7d8c5c, roughness: 0.9, flatShading: true }), oC); }
const nearOlive = (x, z) => oT.some(t => (t.x - x) ** 2 + (t.z - z) ** 2 < 49);

// vineyards: rows of short hedge segments on the slopes
const vines = [];
const vys = [at(160, 115), at(300, -60)]; if (V.density > 1) vys.push(at(200, 170), at(420, 60));
for (const v of vys) { const ang = rnd() * Math.PI; const dx = Math.cos(ang), dz = Math.sin(ang); for (let row = 0; row < 22; row++) for (let k = 0; k < 26; k++) { const x = v.x + dx * k * 2.6 - dz * row * 2.6, z = v.z + dz * k * 2.6 + dx * row * 2.6; if (!free(x, z, 13) || nearOlive(x, z)) continue; vines.push({ x, y: groundH(x, z) + 0.55, z, ry: -ang, sx: 2.7, sy: 1.1, sz: 0.55 }); } }
instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x5f7f2e, roughness: 0.9 }), vines);

// farmhouses (walls + hip roof) and a hill town
const walls = [], roofs = [];
function house(x, z, w, h, d, ry) { const y = groundH(x, z); walls.push({ x, y: y + h / 2 - 0.5, z, sx: w, sy: h, sz: d, ry, c: new THREE.Color(['#dcc6a0', '#d2b48a', '#e2d2b4', '#c9a57a'][Math.floor(rnd() * 4)]) }); roofs.push({ x, y: y + h - 0.5 + 1.4, z, sx: w * 0.75, sy: 2.8, sz: d * 0.75, ry: ry + Math.PI / 4 }); }
if (useModels && M.house) { placeModel(M.house, [{ x: farm.x, y: groundH(farm.x, farm.z) - 0.6, z: farm.z, ry: 0.3 }]); const h2 = at(60, -40); placeModel(M.house, [{ x: h2.x, y: groundH(h2.x, h2.z) - 0.6, z: h2.z, ry: 1.2, s: 0.8 }]); }
else { house(farm.x, farm.z, 16, 8, 10, 0.3); house(farm.x + 10, farm.z + 9, 6, 13, 6, 0.3); house(farm.x - 14, farm.z + 4, 9, 5, 7, 0.3); }
for (let i = 0; i < 6 * V.density; i++) { const p = at(120 + rnd() * 600, (rnd() - 0.5) * 600); if (free(p.x, p.z, 25)) house(p.x, p.z, 10 + rnd() * 6, 6 + rnd() * 3, 8 + rnd() * 4, rnd() * 3); }
for (let i = 0; i < 45; i++) { const a = rnd() * 6.28, r = rnd() * 55; house(town.x + Math.cos(a) * r, town.z + Math.sin(a) * r, 8 + rnd() * 8, 6 + rnd() * 6, 8 + rnd() * 8, rnd() * 0.4); }
house(town.x + 5, town.z - 5, 6, 34, 6, 0.2);
const wallGeo = new THREE.BoxGeometry(1, 1, 1);
const roofGeo = new THREE.ConeGeometry(Math.SQRT2 / 1.0 * 0.9, 1, 4);
instanced(wallGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), walls);
instanced(roofGeo, new THREE.MeshStandardMaterial({ color: 0xb4552f, roughness: 0.8, flatShading: true }), roofs);


// roadside vegetation (models only)
if (useModels) {
  const tufts = [], bushes = [], bushesF = [], rocks = [];
  for (let i = Math.max(0, carIdx - 20); i < Math.min(pts.length - 2, carIdx + 320); i++) {
    const p = pts[i], t = pts[i + 1].clone().sub(p).setY(0).normalize();
    for (const sg of [-1, 1]) {
      for (let k = 0; k < 6; k++) { const off = 4.4 + rnd() * rnd() * 10, x = p.x - t.z * sg * off + (rnd() - 0.5) * 2, z = p.z + t.x * sg * off + (rnd() - 0.5) * 2; tufts.push({ x, y: groundH(x, z) - 0.05, z, s: 0.7 + rnd() * 0.8, ry: rnd() * 6.28 }); }
      if (rnd() < 0.12) { const off = 6.5 + rnd() * 9, x = p.x - t.z * sg * off, z = p.z + t.x * sg * off; (rnd() < 0.35 ? bushesF : bushes).push({ x, y: groundH(x, z) - 0.1, z, s: 0.8 + rnd() * 0.9, ry: rnd() * 6.28 }); }
      if (rnd() < 0.03) { const off = 6 + rnd() * 8, x = p.x - t.z * sg * off, z = p.z + t.x * sg * off; rocks.push({ x, y: groundH(x, z) - 0.3, z, s: 0.5 + rnd() * 1.0, ry: rnd() * 6.28 }); }
    }
  }
  placeModel(M.tuft, tufts, false); if (P.get('shrubs') === '1') { placeModel(M.bush, bushes); placeModel(M.bushF, bushesF); } placeModel(M.rock, rocks);
}

// ---------- the car ----------
const gltf = await new GLTFLoader().loadAsync('../../assets/cars/asti-stradale-89.glb');
const car = gltf.scene;
car.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.material.name === 'APGRPA89_Bodymat') { o.material = o.material.clone(); o.material.color.set('#' + V.car); } if (/Badges|Numberplates/.test(o.name)) o.visible = false; } });
let box = new THREE.Box3().setFromObject(car); const cc = box.getCenter(new THREE.Vector3());
const holder = new THREE.Group(); car.position.set(-cc.x, -box.min.y, -cc.z); holder.add(car);
const cp = pts[carIdx + 25]; const ct = pts[carIdx + 28].clone().sub(pts[carIdx + 22]).setY(0).normalize();
holder.position.set(cp.x, cp.y + 0.03, cp.z); holder.rotation.y = Math.atan2(-ct.z, ct.x);
scene.add(holder);

// ---------- camera ----------
const cam = new THREE.PerspectiveCamera(58, W / H, 0.5, 4000);
const camCfg = { high: [8.5, 3.6, 7], higher: [11, 6.0, 9], wide: [0, 0, 0] }[V.cam];
if (V.cam === 'wide') { cam.position.copy(at(-60, 160)).setY(groundH(at(-60, 160).x, at(-60, 160).z) + 70); cam.lookAt(at(260, -20).setY(20)); cam.fov = 50; cam.updateProjectionMatrix(); }
else { cam.position.copy(cp).addScaledVector(ct, -camCfg[0]).setY(cp.y + camCfg[1]); cam.lookAt(cp.clone().addScaledVector(ct, camCfg[2]).setY(cp.y + 1.0)); }
sun.position.copy(cp).add(new THREE.Vector3(-60, 160, 90)); sun.target.position.copy(cp);
if (V.cam === 'wide') { sun.target.position.copy(at(200, 0)); sun.position.copy(sun.target.position).add(new THREE.Vector3(-60, 160, 90)); Object.assign(sun.shadow.camera, { left: -400, right: 400, top: 400, bottom: -400, far: 800 }); sun.shadow.camera.updateProjectionMatrix(); }

renderer.render(scene, cam);
document.title = 'done';

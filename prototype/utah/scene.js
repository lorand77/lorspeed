// Utah look test: ?place=valley|arches|bryce & light=midday|golden. Sets data-ready when drawn.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cut, fbm, fin, hoodoo, join, mesa, mix, noise, ridge, rng, smooth, surface, weather } from './rocks.js';

const q = new URLSearchParams(location.search);
const golden = q.get('light') === 'golden';
const place = q.get('place') ?? 'valley';
const num = (k, d) => (q.has(k) ? Number(q.get(k)) : d);
const TEX = '/shots/utah/assets/';
const random = rng(7);
const between = (a, b) => a + (b - a) * random();

const PLACES = {
  valley: {
    road: (x) => 16 * smooth(40, 330, x) - 70 * smooth(420, 1100, x),
    level: (x) => 24 * (1 - smooth(-40, 380, x)) + 3.5 * Math.sin(x / 75) * smooth(120, 300, x),
    land: (x, z) => 24 * (1 - smooth(-40, 380, x)) + 7 * fbm(x / 110, 1, z / 110) + 1.2 * fbm(x / 14, 2, z / 14) + 10 * smooth(0.15, 0.3, fbm(x / 170 + 4, 3, z / 170)) * smooth(40, 90, Math.abs(z)),
    sand: ['#c4683a', '#b2572f'], strata: [[-20, '#a8492a'], [40, '#b4532f'], [75, '#8f3a22'], [90, '#b95a34'], [100, '#96402a'], [115, '#c0603a'], [190, '#b9552f'], [240, '#c8683f'], [270, '#a34a2c'], [330, '#c57048']],
    line: 'dashed', sun: [-0.8, -0.62], fog: [350, 5200],
  },
  arches: {
    road: (x) => -6 * smooth(-40, 60, x) + 60 * smooth(70, 300, x) ** 1.3,
    level: (x) => 2.5 * Math.sin(x / 60) + 7 * smooth(80, 260, x),
    land: (x, z) => 2.5 * Math.sin(x / 60) + 7 * smooth(80, 260, x) + 12 * smooth(-0.02, 0.32, fbm(x / 60 + 3, 1, z / 60, 3)) + 1.3 * fbm(x / 12, 2, z / 12) + 0.35 * noise(x / 40, fbm(x / 60 + 3, 1, z / 60, 3) * 40),
    sand: ['#d07c48', '#bf6437'], strata: [[-10, '#b8552f'], [3, '#d2784a'], [7, '#c4633a'], [12, '#d98a5a'], [17, '#c9653a'], [22, '#dc8552'], [30, '#cf6d40'], [40, '#e09a68'], [60, '#cc7146']],
    line: 'double', sun: [-0.85, 0.52], fog: [250, 2600],
  },
  bryce: {
    road: (x) => 26 * smooth(10, 120, x) - 85 * smooth(95, 300, x),
    level: (x) => -21 * smooth(-30, 330, x) ** 1.0,
    sand: ['#c07a4c', '#a9603a'], strata: [[-60, '#a8451f'], [-34, '#c0542a'], [-22, '#cc6231'], [-16, '#d98350'], [-12, '#c25a2c'], [-5, '#d06a38'], [1, '#e09a6c'], [4, '#c85f30'], [12, '#d87440'], [17, '#ecc29f'], [20, '#d57242'], [27, '#dc8453'], [31, '#f1dcc6'], [35, '#e3a47c'], [40, '#f3e2d0'], [47, '#e2a27a'], [70, '#d9946a']],
    line: 'double', sun: [-0.9, 0.2], fog: [150, 2400],
  },
};
const P = PLACES[place];

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
const load = (url, colour = true) => new THREE.TextureLoader().loadAsync(url).then((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; if (colour) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; });

// ---- Light and sky ----
const elevation = (golden ? 17 : 52) * (Math.PI / 180);
const [sx, sz] = P.sun, sl = Math.hypot(sx, sz);
const sunDir = new THREE.Vector3((sx / sl) * Math.cos(elevation), Math.sin(elevation), (sz / sl) * Math.cos(elevation));
const sky = await new HDRLoader().loadAsync(golden ? TEX + 'syferfontein_18d_clear.hdr' : '/assets/sky/kloofendal_48d_partly_cloudy_puresky.hdr');
sky.mapping = THREE.EquirectangularReflectionMapping;
scene.background = scene.environment = sky;
// Turn the photo so that its sun is where ours is.
const turn = 0.2 * Math.PI - Math.atan2(sz, sx);
scene.backgroundRotation.y = scene.environmentRotation.y = turn;
scene.environmentIntensity = golden ? 0.75 : 0.7;
scene.backgroundIntensity = golden ? 1.35 : 1;
scene.fog = new THREE.Fog(golden ? '#d9b795' : '#cfd3d6', ...P.fog);
const sun = new THREE.DirectionalLight(golden ? '#ffb876' : '#fff0d6', golden ? 3.1 : 2.6);
const R = num('shadow', 230);
Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 2200 });
sun.target.position.set(R * 0.72, 0, 0);
sun.position.copy(sun.target.position).addScaledVector(sunDir, 1000);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(num('map', 4096));
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.12;
scene.add(sun, sun.target);

// ---- The rock and sand material ----
const [cliff, ground, asphalt] = await Promise.all([load(TEX + 'cliff_side.jpg'), load(TEX + 'red_laterite_soil_stones.jpg'), load('/assets/textures/clean_asphalt_diff.jpg')]);
const strataCanvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1024 });
const Y0 = P.strata[0][0], Y1 = P.strata.at(-1)[0];
{
  const g = strataCanvas.getContext('2d'), grad = g.createLinearGradient(0, 1024, 0, 0);
  for (const [y, c] of P.strata) grad.addColorStop((y - Y0) / (Y1 - Y0), c);
  g.fillStyle = grad;
  g.fillRect(0, 0, 1, 1024);
}
const strata = new THREE.CanvasTexture(strataCanvas);
strata.colorSpace = THREE.SRGBColorSpace;
function rockMaterial({ sandy = 1, slope = [0.72, 0.86], relief = 0.02 } = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 1 });
  m.customProgramCacheKey = () => `rock${sandy}${slope}${relief}`;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { tCliff: { value: cliff }, tGround: { value: ground }, tStrata: { value: strata }, sandA: { value: new THREE.Color(P.sand[0]) }, sandB: { value: new THREE.Color(P.sand[1]) } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        mat4 toWorld = modelMatrix;
        #ifdef USE_INSTANCING
          toWorld = modelMatrix * instanceMatrix;
        #endif
        vW = (toWorld * vec4(transformed, 1.0)).xyz; vN = normalize(mat3(toWorld) * objectNormal);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; varying vec3 vN;
      uniform sampler2D tCliff, tGround, tStrata; uniform vec3 sandA, sandB;
      float h3(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
      float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
      float grey(vec3 c){ return dot(c, vec3(.4,.5,.1)); }
      // The photo from three sides, each where the surface faces it ("triplanar"): no stretching on cliffs.
      float photo(vec3 p, vec3 w){ return (w.x*grey(texture2D(tCliff,p.zy).rgb)+w.y*grey(texture2D(tCliff,p.xz).rgb)+w.z*grey(texture2D(tCliff,p.xy).rgb)) / .115; }
      float rockBump;`)
      .replace('#include <color_fragment>', `
        vec3 wn = normalize(vN), w = pow(abs(wn), vec3(4.)); w /= w.x + w.y + w.z;
        float away = length(vW - cameraPosition);
        float bend = (n3(vW * .012) - .5) * 9. + (n3(vW * vec3(.09,.3,.09)) - .5) * 1.6;
        vec3 rock = texture2D(tStrata, vec2(.5, clamp((vW.y + bend * ${place === 'valley' ? '1.0' : '.35'} - ${Y0.toFixed(1)}) / ${(Y1 - Y0).toFixed(1)}, .002, .998))).rgb;
        float fine = mix(photo(vW / 6., w), 1., smoothstep(40., 260., away));
        float wide = photo(vW / 47., w);
        rockBump = fine * .7 + wide * .8;
        float steep = 1. - smoothstep(.35, .75, abs(wn.y));
        float varnish = smoothstep(.56, .8, n3(vec3(vW.xz * .22, vW.y * .018))) * .5 + smoothstep(.6, .8, n3(vec3(vW.xz * .9, vW.y * .05))) * .25;
        ${place === 'bryce' ? 'rock *= .8 + .4 * n3(vec3(vW.xz * .01, (vW.y + bend * .3) * 1.15)); ' : ''}rock *= clamp(.42 + .3 * fine + .3 * wide, .3, 1.5) * (1. - varnish * steep * .8);
        float patches = n3(vec3(vW.xz * .05, 3.)) * .6 + n3(vec3(vW.xz * .4, 5.)) * .4;
        float grit = grey(texture2D(tGround, vW.xz / 4.).rgb) / .062;
        vec3 sand = mix(sandA, sandB, smoothstep(.3, .7, patches)) * mix(1., clamp(.55 + .45 * grit, .4, 1.6), 1. - smoothstep(60., 320., away)) * (.88 + .24 * n3(vec3(vW.xz * .013, 1.)));
        float flatness = smoothstep(${slope[0].toFixed(2)}, ${slope[1].toFixed(2)}, wn.y + (patches - .5) * .16) * ${sandy.toFixed(2)};
        diffuseColor.rgb = mix(rock * ${place === 'bryce' ? 'vec3(.74, .6, .52)' : 'vec3(1.)'}, sand, flatness);
        `)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
          float k = ${relief.toFixed(3)} * (1. - smoothstep(8., 45., away)) * (1. - flatness);
          vec3 r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1) * faceDirection;
          vec3 g = sign(det) * (dFdx(rockBump) * r1 + dFdy(rockBump) * r2);
          normal = normalize(abs(det) * normal - k * g); }`);
  };
  return m;
}
const rock = rockMaterial({ sandy: place === 'bryce' ? 0.25 : 0.85, slope: place === 'arches' ? [0.9, 1.02] : [0.72, 0.9] });
const add = (geometry, material = rock, x = 0, y = 0, z = 0, turnBy = 0, shadow = true) => {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.rotation.y = turnBy;
  m.castShadow = shadow;
  m.receiveShadow = true;
  scene.add(m);
  return m;
};

// ---- The road: a line of points every metre of x ----
const road = [];
for (let x = -60, s = 0; x < 1700; x++) {
  const z = P.road(x), slope = P.road(x + 0.5) - P.road(x - 0.5), l = Math.hypot(1, slope);
  road.push({ x, z, y: P.level(x), dx: 1 / l, dz: slope / l, s });
  s += l;
}
/** How far right (+) or left (−) of the road a point is, and the nearest road point. */
function beside(x, z) {
  let i = Math.min(road.length - 1, Math.max(0, Math.round(x + 60)));
  for (let step = 64; step >= 1; step >>= 1) for (let again = true; again; ) {
    again = false;
    for (const j of [i - step, i + step]) if (road[j] && (road[j].x - x) ** 2 + (road[j].z - z) ** 2 < (road[i].x - x) ** 2 + (road[i].z - z) ** 2) { i = j; again = true; }
  }
  const r = road[i];
  return { side: (z - r.z) * r.dx - (x - r.x) * r.dz, r };
}
const WIDTH = 7.2;
/** Bryce: the road goes down into an amphitheatre: ribs of rock on both sides, a high wall all round. */
function bryceLand(x, z, side, r) {
  const u = r.s, a = Math.abs(side), left = side < 0;
  const edge = 8.5 + 3 * noise(u / 19, left ? 4 : 14) + 1.5 * noise(u / 6, left ? 9 : 19), d = Math.max(0, a - edge);
  const w = u + 7 * noise(d / 16, u / 40, left ? 1 : 2);
  // Ribs run down towards the road, broken into teeth along their crest.
  const rib = ridge(w / 15, left ? 2 : 5, d / 70) ** 2.4, teeth = 0.62 + 0.75 * Math.max(0, noise(u / 5, d / 5, 3)) + 0.3 * noise(u / 2.2, d / 2.2);
  const floor = left ? 34 * smooth(2, 62, d) + 16 * smooth(60, 150, d) : -9 * smooth(0, 26, d) + 64 * smooth(70, 230, d);
  const high = left ? 21 * smooth(0, 14, d) * (1 - smooth(70, 130, d)) : 23 * smooth(3, 24, d) * (1 - 0.35 * smooth(120, 260, d));
  return r.y + floor + high * rib * teeth + 1.6 * fbm(x / 9, 3, z / 9) * smooth(0, 8, d) + 0.4 * fbm(x / 7, 2, z / 7);
}
function height(x, z) {
  const { side, r } = beside(x, z);
  const a = Math.abs(side), flat = WIDTH / 2 + 2.2;
  const land = place === 'bryce' ? bryceLand(x, z, side, r) : P.land(x, z);
  const base = r.y - 0.06;
  const blend = place === 'bryce' ? 3 : Math.max(9, 2.2 * Math.abs(land - base));
  return a < flat ? base : mix(base, land, smooth(flat, flat + blend, a));
}

// ---- The land: a grid, fine near the camera and coarser with the distance ----
{
  const xs = [], zs = [];
  for (let x = -45; x < 9000; x += Math.max(0.8, Math.abs(x - 20) * (place === 'bryce' ? 0.006 : 0.012))) xs.push(x);
  const half = [];
  for (let z = 0.4; z < 6000; z += Math.max(0.8, (z - 45) * 0.014)) half.push(z);
  zs.push(...half.map((z) => -z).reverse(), ...half);
  const pos = new Float32Array(xs.length * zs.length * 3), index = [];
  zs.forEach((z, j) => xs.forEach((x, i) => pos.set([x, height(x, z), z], (j * xs.length + i) * 3)));
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) { const a = j * xs.length + i, b = a + xs.length; index.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  add(g, rockMaterial({ sandy: 1, relief: 0, slope: place === 'arches' ? [0.955, 0.99] : [0.66, 0.84] }));
}
{
  const pos = [], uv = [], index = [];
  road.forEach((r, i) => {
    for (const k of [0.5, -0.5]) { pos.push(r.x - r.dz * k * WIDTH, r.y, r.z + r.dx * k * WIDTH); uv.push(k + 0.5, r.s / 12); }
    if (i) index.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1);
  });
  const c = Object.assign(document.createElement('canvas'), { width: 512, height: 1024 }), g = c.getContext('2d'), px = 512 / WIDTH;
  for (const y of [0, 512]) g.drawImage(asphalt.image, 0, y, 512, 512);
  g.fillStyle = 'rgba(70,58,54,0.25)'; g.fillRect(0, 0, 512, 1024);
  for (const x of [0, 1]) { const dust = g.createLinearGradient(x * 512, 0, x ? 512 - 60 : 60, 0); dust.addColorStop(0, P.sand[0] + 'cc'); dust.addColorStop(1, P.sand[0] + '00'); g.fillStyle = dust; g.fillRect(0, 0, 512, 1024); }
  g.fillStyle = '#ecebe4';
  for (const x of [0.3, WIDTH - 0.44]) g.fillRect(x * px, 0, 0.14 * px, 1024);
  g.fillStyle = '#e5a91c';
  if (P.line === 'double') for (const x of [-0.2, 0.08]) g.fillRect(256 + x * px, 0, 0.12 * px, 1024);
  else g.fillRect(256 - 0.06 * px, 0, 0.12 * px, 1024 * 0.36);
  const t = new THREE.CanvasTexture(c);
  t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  add(geo, new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), 0, 0, 0, 0, false);
}

// ---- Plants: cut-out cards ----
function plantTexture(draw, w = 256, h = 256) {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** Crossed upright cards, 1 m wide and high, lit as if they faced up. */
function cards(n, lean = 0.25) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.48, 0).rotateX((i % 2 ? 1 : -1) * lean).rotateY((i / n) * Math.PI + 0.2);
    g.attributes.normal.array.forEach((_, k, a) => (a[k] = k % 3 === 1 ? 1 : 0));
    parts.push(g);
  }
  return mergeGeometries(parts);
}
const strokes = (colours, count, spread, tall) => (g, w, h) => {
  g.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const a = between(-spread, spread), l = h * between(tall * 0.55, tall) * (1 - 0.35 * (a / spread) ** 2), x = w / 2 + between(-0.08, 0.08) * w;
    g.strokeStyle = colours[Math.floor(random() * colours.length)];
    g.lineWidth = between(1.2, 3.4);
    g.beginPath(); g.moveTo(x, h);
    g.quadraticCurveTo(x + Math.sin(a) * l * 0.45, h - l * 0.6, x + Math.sin(a) * l, h - Math.cos(a) * l);
    g.stroke();
  }
};
function scatter(geometry, map, n, size, spot, tint = '#ffffff', stretch = 1) {
  const material = new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 });
  // Both sides of a card are lit alike.
  material.onBeforeCompile = (s) => (s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);'));
  material.customProgramCacheKey = () => 'plants';
  const m = new THREE.InstancedMesh(geometry, material, n);
  const o = new THREE.Object3D(), c = new THREE.Color();
  let k = 0;
  for (let tries = 0; k < n && tries < n * 30; tries++) {
    const at = spot();
    if (!at) continue;
    const s = between(...size);
    o.position.set(at[0], height(...at) - 0.05, at[1]); o.rotation.y = random() * 6.3; o.scale.set(s * stretch, s * between(0.75, 1.1), s * stretch); o.updateMatrix();
    m.setMatrixAt(k, o.matrix); m.setColorAt(k, c.set(tint).multiplyScalar(between(0.75, 1.15))); k++;
  }
  m.count = k; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  scene.add(m);
}
const roadside = (near, far, long, thin = 0.45) => () => {
  const x = between(-8, long), side = (random() < 0.5 ? -1 : 1) * (near + (far - near) * random() ** 1.8);
  if (noise(x / 13, 7, side / 13) < thin - 0.75) return null;
  const r = road[Math.round(x + 60)];
  return [r.x - r.dz * side, r.z + r.dx * side];
};
/** A desert bush: twigs that fork, with small pale leaves at their ends. */
const bush = (twigs, leaves, stems = 11) => (g, w, h) => {
  g.lineCap = 'round';
  const grow = (x, y, a, l, d) => {
    const x2 = x + Math.sin(a) * l, y2 = y - Math.cos(a) * l;
    g.strokeStyle = twigs[d % twigs.length]; g.lineWidth = Math.max(1.2, 4.2 - d);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
    if (d >= 2) for (let i = 0; i < 9; i++) { g.fillStyle = leaves[Math.floor(random() * leaves.length)]; g.beginPath(); g.ellipse(x2 + between(-13, 13), y2 + between(-12, 12), between(1.6, 3.4), between(3, 7), between(-0.9, 0.9), 0, 7); g.fill(); }
    if (d < 4) for (let i = 0; i < 2 + (random() < 0.45); i++) grow(x2, y2, a * 0.8 + between(-0.55, 0.55), l * between(0.62, 0.86), d + 1);
  };
  for (let i = 0; i < stems; i++) grow(w / 2 + between(-14, 14), h, between(-0.8, 0.8), h * between(0.14, 0.225), 0);
};
const sage = plantTexture(bush(['#6a5a48', '#7d6c57'], ['#8f9678', '#a5aa8b', '#7b8264', '#b8ba9c', '#666c50']));
const gold = plantTexture(strokes(['#cdb36a', '#b8994e', '#e0cb87', '#a88a48'], 150, 0.75, 0.95));

// ---- The three places ----
if (place === 'valley') {
  const butte = (x, z, o, turnBy = 0) => add(mesa(o), rock, x, -4, z, turnBy, false);
  // A mitten: a butte and its thumb.
  butte(1180, -400, { rx: 120, rz: 78, h: 262, seed: 3, spread: 2.3 }, 0.9);
  butte(1130, -262, { rx: 24, rz: 19, h: 214, seed: 8, talus: 0.5, spread: 3.6, taper: 0.3, square: 2.2 }, 0.3);
  butte(1750, 330, { rx: 118, rz: 92, h: 285, seed: 21, spread: 2.2 }, 0.4);
  butte(1700, 540, { rx: 26, rz: 22, h: 222, seed: 5, talus: 0.5, spread: 3.6, taper: 0.34, square: 2.2 }, 1);
  butte(1500, 1080, { rx: 300, rz: 150, h: 270, seed: 33, spread: 1.75, wobble: 0.35 }, 1.2);
  butte(3300, -1500, { rx: 700, rz: 260, h: 330, seed: 41, spread: 1.5, wobble: 0.4 }, 1.4);
  butte(4100, 260, { rx: 330, rz: 170, h: 360, seed: 52, spread: 1.8, wobble: 0.35 }, 1.5);
  for (const [i, z] of [-520, -430, -385].entries()) butte(3000, z, { rx: 32 - i * 5, rz: 26, h: 250 - i * 38, seed: 60 + i, talus: 0.46, spread: 4, taper: 0.4, square: 2 });
  scatter(cards(4), sage, 5200, [0.5, 1.5], roadside(7, 150, 330), '#bfc09f', 1.25);
  scatter(cards(3, 0.12), gold, 2600, [0.35, 0.8], roadside(5.8, 60, 200, 0.3), '#ffffff');
} else if (place === 'arches') {
  const AX = 78, r = road[AX + 60];
  const arch = (x, y, z) => {
    let d = fin(x, y, z, { x0: AX + 14, z0: r.z - 92, x1: AX - 3, z1: r.z + 42, h: 29, w: 5.2, base: r.y - 2 });
    // The openings: a big one over the road, and a window in the wall beside it.
    const wide = (z - r.z + 0.5) / 13.2, up = (y - r.y + 1) / 17.5;
    d = cut(d, (Math.hypot(wide, up) - 1) * 12, 3.4);
    d = cut(d, (Math.hypot((z - r.z + 43) / 7.2, (y - r.y - 13) / 4.6) - 1) * 5, 2.4);
    // Fallen blocks and feet.
    for (const [bx, bz, s] of [[AX - 9, r.z - 17, 3.4], [AX - 8, r.z - 25, 4.6], [AX - 5, r.z + 21, 4]]) d = join(d, Math.hypot(x - bx, (y - r.y) * 1.3, z - bz) - s, 3);
    return d + weather(x, y, z, 1.15);
  };
  add(surface(arch, [AX - 20, r.y - 5, r.z - 104], [AX + 32, r.y + 40, r.z + 52], 0.6));
  // A balanced rock right of the road.
  const bx = 44, bz = 31, by = height(bx, bz);
  const balanced = (x, y, z) => {
    const h = y - by, neck = Math.hypot(x - bx, z - bz) - mix(5.4, 1.7, smooth(-1, 12.4, h) ** 0.8);
    const foot = Math.max(neck, h - 12.6);
    const stone = (Math.hypot((x - bx - 0.4) / 4.3, (h - 16.8) / 4.9, (z - bz) / 3.7) - 1) * 4;
    return Math.min(foot, stone) + weather(x, y, z, 0.72);
  };
  add(surface(balanced, [bx - 10, by - 3, bz - 10], [bx + 10, by + 24, bz + 10], 0.38));
  // Rows of fins behind and to the left.
  const rows = [[120, -150, 300, -95, 40, 9], [150, -215, 380, -150, 46, 11], [60, -120, 130, -98, 24, 7], [230, -60, 420, -8, 34, 9], [250, 190, 470, 235, 44, 12], [170, 150, 300, 180, 30, 9]];
  for (const [x0, z0, x1, z1, h, w] of rows) {
    const base = Math.min(height(x0, z0), height(x1, z1)) - 3, o = { x0, z0, x1, z1, h, w: w * 0.8, base };
    const f = (x, y, z) => fin(x, y, z, o) + 1.9 * weather(x * 0.6, y * 0.6, z * 0.6) + 2.6 * (ridge((x + z * 0.3) / 13, 3, z / 60) ** 6 - 0.2);
    add(surface(f, [Math.min(x0, x1) - 22, base - 1, Math.min(z0, z1) - 22], [Math.max(x0, x1) + 22, base + h * 1.4 + 6, Math.max(z0, z1) + 22], 1.5));
  }
  scatter(cards(4), sage, 1500, [0.5, 1.3], roadside(7, 90, 230, 0.6), '#b9bd95', 1.25);
  scatter(cards(3, 0.12), gold, 1700, [0.35, 0.75], roadside(5.8, 50, 180, 0.6));
  const juniper = plantTexture((g, w, h) => {
    strokes(['#5d4a38', '#6d5844'], 7, 0.5, 0.6)(g, w, h);
    for (let i = 0; i < 520; i++) { const a = random() * 6.3, d = Math.sqrt(random()), x = w / 2 + Math.cos(a) * d * w * 0.42, y = h * 0.42 + Math.sin(a) * d * h * 0.36; g.fillStyle = ['#3e4d2b', '#51613a', '#2f3b22', '#657246'][i % 4]; g.beginPath(); g.ellipse(x, y, between(4, 10), between(3, 6), a, 0, 7); g.fill(); }
  });
  scatter(cards(6, 0.12), juniper, 60, [2.4, 4.6], roadside(13, 110, 240, 0.5), '#ffffff', 1.1);
} else {
  // Spires on the ribs of the amphitheatre, in a few shapes.
  const shapes = Array.from({ length: 9 }, (_, i) => hoodoo(i * 13 + 5, { width: [0.115, 0.15, 0.095][i % 3], cap: i % 2 ? 0.8 : 0.3 }));
  const spots = [];
  for (let tries = 0; tries < 40000 && spots.length < num('spires', 1500); tries++) {
    const r = road[Math.floor(between(66, 560))], side = (random() < 0.4 ? -1 : 1) * (12 + 190 * random() ** 1.5);
    const x = r.x - r.dz * side, z = r.z + r.dx * side;
    const near = beside(x, z), d = Math.abs(near.side);
    if (d < 11.5) continue;
    const y = height(x, z), around = (height(x + 4, z) + height(x - 4, z) + height(x, z + 4) + height(x, z - 4)) / 4;
    if (y < around + 0.9) continue; // on a rib
    if (spots.some((s) => (s[0] - x) ** 2 + (s[2] - z) ** 2 < 5)) continue;
    const h = between(7, 19) * smooth(6, 26, d) + 3.5;
    spots.push([x, y - h * 0.22, z, h * 1.22]);
  }
  shapes.forEach((g, k) => {
    const mine = spots.filter((_, i) => i % shapes.length === k), m = new THREE.InstancedMesh(g, rock, mine.length), o = new THREE.Object3D();
    mine.forEach(([x, y, z, h], i) => { const w = Math.min(1.5, 12 / h) * between(0.75, 1.2); o.position.set(x, y, z); o.rotation.y = random() * 6.3; o.scale.set(h * w, h, h * w); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
    m.castShadow = m.receiveShadow = true; m.frustumCulled = false; scene.add(m);
  });
  document.title = `${spots.length} spires`;
  // Far plateaus over the valley.
  for (const [x, z, rx, rz, h, s] of []) add(mesa({ rx, rz, h, seed: s, spread: 1.5, wobble: 0.4, around: 300 }), rock, x, -150, z, 0.5, false);
  // Ponderosa pines: an orange trunk, bare below, and an open crown of needle tufts.
  for (let k = 0; k < 4; k++) {
    const map = plantTexture((g, w, h) => {
      const lean = between(-10, 10), trunk = (y) => w / 2 + lean * (1 - y / h) + 3 * Math.sin(y / 70);
      g.lineCap = 'round';
      for (let y = h; y > h * 0.06; y -= 4) { g.fillStyle = ['#9c5d38', '#7f4a2c', '#ad6d45'][Math.floor(random() * 3)]; const r = mix(2.5, 11, y / h); g.fillRect(trunk(y) - r, y - 4, r * 2, 5); }
      const tuft = (x, y, r) => { for (let i = 0; i < 80; i++) { const a = random() * 6.3; g.strokeStyle = ['#2c3d1c', '#3b5027', '#4b6231', '#243216', '#5c733c'][Math.floor(random() * 5)]; g.lineWidth = between(0.8, 1.7); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * r * between(0.5, 1), y + Math.sin(a) * r * between(0.4, 0.8)); g.stroke(); } };
      for (let i = 0; i < 74; i++) {
        const v = (i / 74) ** 0.9, y = mix(h * 0.05, h * 0.7, v), side = i % 2 ? 1 : -1;
        const reach = w * 0.46 * Math.min(1, 0.12 + 1.5 * v) * (v > 0.8 ? 0.8 : 1) * between(0.45, 1), x0 = trunk(y), x1 = x0 + side * reach, y1 = y + reach * between(-0.1, 0.28);
        g.strokeStyle = '#5d3e28'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y1); g.stroke();
        for (let u = 0.25; u <= 1; u += 0.17) tuft(mix(x0, x1, u), mix(y, y1, u), between(12, 22));
      }
    }, 512, 1024);
    scatter(cards(5, 0), map, 55, [8, 19], () => {
      const r = road[Math.floor(between(66, 560))], far = random() < 0.45, side = far ? -between(80, 170) : (random() < 0.5 ? -1 : 1) * between(8.5, 60), x = r.x - r.dz * side, z = r.z + r.dx * side;
      const y = height(x, z), level = Math.max(...[[3, 0], [-3, 0], [0, 3], [0, -3]].map(([a, b]) => Math.abs(height(x + a, z + b) - y)));
      return Math.abs(beside(x, z).side) < 8 || level > 2.6 ? null : [x, z];
    }, '#d9cfa6', 0.5);
  }
  // A guard rail of rusted steel along the drop.
  {
    const steel = new THREE.MeshStandardMaterial({ color: '#6e4630', roughness: 0.8, metalness: 0.2 }), beams = [], posts = [];
    for (let i = 50; i < 240; i += 4) {
      const [a, b] = [road[i], road[i + 4]].map((r) => new THREE.Vector3(r.x - r.dz * 4.9, r.y, r.z + r.dx * 4.9)), l = a.distanceTo(b), turnBy = -Math.atan2(b.z - a.z, b.x - a.x);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      for (const y of [0.52, 0.66]) beams.push(new THREE.BoxGeometry(l + 0.02, 0.11, 0.07).rotateY(turnBy).translate(mid.x, mid.y + y, mid.z));
      posts.push(new THREE.BoxGeometry(0.12, 1, 0.14).rotateY(turnBy).translate(a.x, a.y + 0.2, a.z));
    }
    add(mergeGeometries([...beams, ...posts]), steel);
  }
  scatter(cards(3, 0.12), gold, 2200, [0.3, 0.7], () => { const at = roadside(5.6, 45, 190, 0.6)(); return at && beside(...at).side < 7 ? at : null; }, '#e9dfae');
}

// ---- The car ----
{
  const gltf = await new GLTFLoader().loadAsync('/assets/cars/asti-stradale-89.glb');
  const car = gltf.scene.getObjectByName('RootNode');
  car.removeFromParent();
  car.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (o.material.name === 'APGRPA89_Bodymat') o.material.color.set(q.get('car') ?? '#1e5bd8'); } });
  const box = new THREE.Box3().setFromObject(car), r = road[60], group = new THREE.Group();
  const slope = Math.atan2(road[62].y - road[58].y, 4);
  group.rotation.set(0, Math.atan2(-r.dz, r.dx), slope, 'YZX');
  group.position.set(r.x, r.y - box.min.y, r.z + 1.7);
  group.add(car);
  scene.add(group);
}

// ---- The camera: the game's (8.5 m behind, 3.6 m up, looking 7 m ahead) ----
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.3, 20000);
const eye = q.get('eye')?.split(',').map(Number), at = q.get('at')?.split(',').map(Number);
const lane = 1.7;
camera.position.set(...(eye ?? [-8.5, P.level(-8.5) + 3.6, road[51].z + lane]));
camera.lookAt(...(at ?? [7, P.level(7) + num('look', 1.2), road[67].z + lane]));
renderer.render(scene, camera);
const gl = renderer.getContext();
gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
console.info(`${place}: ${(renderer.info.render.triangles / 1e6).toFixed(2)} M triangles`);
document.documentElement.dataset.ready = '1';

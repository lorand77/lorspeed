import * as THREE from 'three';
import type { Ghost } from '../sim/ghost.ts';

/**
 * The look (look.md): close up only the ghost's edges glow, so the road shows through it; further
 * away it fills in and gets a white outline, to stay easy to see. In between it changes gradually.
 */
const LOOK = {
  colour: [0.6, 0.84, 1.0],
  /** Where the change begins and ends, m from the camera (which is 8.5 m behind the car). */
  from: 16,
  to: 42,
  /** How solid the car's surfaces, its edges and the outline are: [close, far]. */
  fill: [0.13, 0.5],
  edges: [0.87, 0.4],
  outline: [0, 0.9],
  /** The outline's width, as a share of the distance: the same on the screen everywhere. */
  outlineWidth: 0.0032,
};
/** The ghost vanishes as it gets this near the player's car (they start in the same place), m. */
const HIDDEN = 1.5;
const SHOWN = 4;
/** The name tag appears between these, m: up close it would cover the road. */
const TAG_FROM = 8;
const TAG_TO = 16;
const TAG_HEIGHT = 2.1;
/** Past the finish the ghost rolls on and fades, s. */
const FADE_OUT = 0.6;
/** After everything else see-through (skid marks 1, smoke 2). */
const ORDER = 10;

const vec2 = ([a, b]: number[]) => `vec2(${a.toFixed(3)}, ${b.toFixed(3)})`;
const VERTEX = `
  uniform float grow;
  uniform float pull;
  varying vec3 vNormal;
  varying vec3 vToEye;
  varying float vDistance;
  void main() {
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    vDistance = -p.z;
    vNormal = normalize(normalMatrix * normal);
    vToEye = normalize(-p.xyz);
    p.xyz += vNormal * grow * vDistance;
    gl_Position = projectionMatrix * p;
    if (pull > 0.0) {
      // The same place on the screen, but as near as if it were "pull" metres closer.
      vec4 nearer = projectionMatrix * vec4(p.xy, min(p.z + pull, -0.5), 1.0);
      gl_Position.z = nearer.z / nearer.w * gl_Position.w;
    }
  }`;
const FRAGMENT_HEAD = `
  uniform float show;
  varying vec3 vNormal;
  varying vec3 vToEye;
  varying float vDistance;
  float between(vec2 closeAndFar) {
    return mix(closeAndFar.x, closeAndFar.y, smoothstep(${LOOK.from.toFixed(1)}, ${LOOK.to.toFixed(1)}, vDistance));
  }`;
const FRAGMENT_END = `
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** `shape`: the whole car as one shape (CarView.wholeShape). */
export class GhostView {
  readonly root = new THREE.Group();
  /** Where it is now, for the minimap; null while there is no ghost to see. */
  position: THREE.Vector3 | null = null;
  readonly #car = new THREE.Group();
  readonly #outline: THREE.Mesh[];
  readonly #show = { value: 1 };
  readonly #tag: THREE.Sprite;
  readonly #canvas = document.createElement('canvas');
  readonly #pose = { position: new THREE.Vector3(), rotation: new THREE.Quaternion() };
  #ghost: Ghost | null = null;
  #time = 0;

  constructor(shape: THREE.BufferGeometry) {
    const material = (fragment: string, more: THREE.ShaderMaterialParameters, grow = 0, pull = 0) =>
      new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: fragment, uniforms: { show: this.#show, grow: { value: grow }, pull: { value: pull } }, transparent: true, ...more });
    const nothing = 'void main() { gl_FragColor = vec4(0.0); }';
    const draw = (m: THREE.Material, step: number) => {
      const mesh = new THREE.Mesh(shape, m);
      mesh.renderOrder = ORDER + step;
      this.#car.add(mesh);
      return mesh;
    };
    // First only how far away each point is ("depth"), so that of the see-through car just the
    // surfaces facing the camera show, not the seats and the wheels behind them.
    draw(material(nothing, { colorWrite: false }), 0);
    draw(material(`${FRAGMENT_HEAD}
  void main() {
    vec3 n = normalize(vNormal);
    vec3 up = normalize((viewMatrix * vec4(0.3, 1.0, 0.2, 0.0)).xyz);
    float light = 0.6 + 0.4 * max(dot(n, up), 0.0);
    // 0 where a surface faces the camera, 1 where it turns away: the car's edges.
    float edge = pow(1.0 - abs(dot(n, normalize(vToEye))), 2.0);
    vec3 colour = mix(vec3(${LOOK.colour.map((c) => c.toFixed(3)).join(', ')}) * light, vec3(0.92, 0.98, 1.0), edge);
    gl_FragColor = vec4(colour, show * min(1.0, between(${vec2(LOOK.fill)}) + edge * between(${vec2(LOOK.edges)})));${FRAGMENT_END}`, {}), 1);
    // The outline: the car again in white, a little fatter, seen only where the car itself isn't.
    // For that the car's depth is drawn once more as if 4 m nearer, in front of all of the fat one.
    this.#outline = [
      draw(material(nothing, { colorWrite: false }, 0, 4), 2),
      draw(material(`${FRAGMENT_HEAD}
  void main() {
    gl_FragColor = vec4(vec3(1.0), show * between(${vec2(LOOK.outline)}));${FRAGMENT_END}`, { side: THREE.BackSide, depthWrite: false }, LOOK.outlineWidth), 3),
    ];

    this.#canvas.width = 512;
    this.#canvas.height = 80;
    const map = new THREE.CanvasTexture(this.#canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    // Always the same size on the screen.
    this.#tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, toneMapped: false, fog: false, sizeAttenuation: false, depthWrite: false, transparent: true }));
    this.#tag.scale.set(0.2, 0.2 * (this.#canvas.height / this.#canvas.width), 1);
    this.#tag.center.set(0.5, 0);
    this.#tag.renderOrder = ORDER + 4;
    this.root.add(this.#car, this.#tag);
  }

  /** The ghost to show from now on, with its name tag ("YOUR BEST", "1:23.10"); null: none. */
  set(ghost: Ghost | null, time = 0, name = '', timeText = ''): void {
    this.#ghost = ghost;
    this.#time = time;
    if (ghost) this.#drawTag(name, timeText);
  }

  #drawTag(name: string, time: string): void {
    const { width, height } = this.#canvas;
    const ctx = this.#canvas.getContext('2d')!;
    ctx.clearRect(0, 0, width, height);
    ctx.font = '700 44px "Barlow Semi Condensed"';
    const nameWidth = ctx.measureText(name).width;
    const box = nameWidth + 18 + ctx.measureText(time).width + 40;
    const left = (width - box) / 2;
    ctx.fillStyle = 'rgba(12, 16, 22, 0.72)';
    ctx.beginPath();
    ctx.roundRect(left, 6, box, height - 12, 12);
    ctx.fill();
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffb020';
    ctx.fillText(name, left + 20, height / 2 + 2);
    ctx.fillStyle = '#fff';
    ctx.fillText(time, left + 38 + nameWidth, height / 2 + 2);
    (this.#tag.material as THREE.SpriteMaterial).map!.needsUpdate = true;
  }

  /** Every frame: `time` on the stage clock (null: no run), and where the player's car is drawn. */
  update(time: number | null, player: THREE.Vector3): void {
    const { smoothstep } = THREE.MathUtils;
    const left = time === null ? 0 : 1 - Math.max(0, time - this.#time) / FADE_OUT;
    this.position = null;
    if (!this.#ghost || time === null || left <= 0) {
      this.root.visible = false;
      return;
    }
    this.#ghost.at(time, this.#pose);
    this.#car.position.copy(this.#pose.position);
    this.#car.quaternion.copy(this.#pose.rotation);
    this.position = this.#car.position;
    const away = this.#car.position.distanceTo(player);
    const show = Math.min(1, left) * smoothstep(away, HIDDEN, SHOWN);
    this.root.visible = show > 0;
    this.#show.value = show;
    // Not there yet close to the camera: saves drawing the car twice more.
    for (const mesh of this.#outline) mesh.visible = away > LOOK.from - 12;
    this.#tag.position.copy(this.#car.position);
    this.#tag.position.y += TAG_HEIGHT;
    this.#tag.material.opacity = show * smoothstep(away, TAG_FROM, TAG_TO);
    this.#tag.visible = this.#tag.material.opacity > 0;
  }
}

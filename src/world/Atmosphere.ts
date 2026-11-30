import * as THREE from 'three';
import { ACTIVE_ROUTE } from '../config/routes';
import { MATERIALS } from './materials';

/**
 * Owner, 1 Dec ("we want the world to feel huge and the way to do that is add atmospheric fog quite a lot… the
 * mountains in the far distance are all so one-dimensional… add fog and good lighting to make the world feel bigger"):
 * three things that give the world depth, all cheap and all outside the play area, so gameplay reads as before.
 *
 * 1. Depth fog that starts past the play view (`FOG_START`) and thickens fast beyond it: what the gameplay camera sees
 *    (within 30 m or so) stays crisp, while the far end of a long train, the lake's far side and the ranges behind
 *    melt into the sky's haze in layers (aerial perspective). Every material's fog goes through three's
 *    `fog_fragment`, so one patch covers the lit materials, the water, the scenery, sprites and particles.
 * 2. A sky dome: a gradient from the fog's colour at the horizon (so fogged things dissolve into it) to a deeper
 *    zenith, with a soft glow band low over the horizon. It follows the camera and is drawn first, under everything.
 * 3. The far ranges: three layers of mountains each side of the line (across the lake, and behind the land), shaped
 *    from seamless ridge noise with valleys, spurs and peaks, forested on their lower slopes, rock above, a little
 *    snow on the furthest; each further layer paler, so the fog gives them depth. They slide past very slowly as the
 *    train moves (parallax), wrapping seamlessly.
 */

/**
 * Metres from the camera before any fog; past it the haze builds exponentially (not as the square, three's FogExp2,
 * which held everything clear and then shut like a wall): about a fifth at 60 m, a third at 100, half at 150, three
 * quarters at 250, so the far ranges keep their shapes and their layers while fading into the sky.
 */
export const FOG_START = 26;
/** The fog's density is the light key's (Lighting) times this. */
export const FOG_GAIN = 0.85;

let installed = false;

/** Fog with a start distance (once, before any shader compiles). */
export function installAtmosphericFog(): void {
  if (installed) return;
  installed = true;
  THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(
    'float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );',
    `float nxFogD = max( 0.0, vFogDepth - ${FOG_START.toFixed(1)} );
		float fogFactor = 1.0 - exp( - fogDensity * nxFogD );`,
  );
}

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize( position );
  vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  gl_Position = p.xyww;
}
`;

const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uGlow;
uniform float uGlowAmount;
varying vec3 vDir;
void main() {
  float h = clamp( vDir.y, -1.0, 1.0 );
  // Below the horizon the haze holds (the far plane is fogged to the same colour); above it eases to the zenith.
  float up = smoothstep( 0.0, 0.55, max( h, 0.0 ) );
  vec3 c = mix( uHorizon, uZenith, up );
  // A soft glow just over the horizon, strongest toward the light's side.
  float band = exp( - pow( max( h, 0.0 ) * 9.0, 2.0 ) );
  c += uGlow * band * uGlowAmount;
  gl_FragColor = vec4( c, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** The sky dome (see the file's comment). */
export class SkyDome {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = {
    uHorizon: { value: new THREE.Color() },
    uZenith: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color('#FFC89A') },
    uGlowAmount: { value: 0.12 },
  };

  constructor() {
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 24, 12), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.userData.noAudit = true;
    this.mesh.name = 'sky';
  }

  /** Follows the camera; the colours from the fog (the horizon) and the night (how deep the zenith goes). */
  update(camera: THREE.Camera, fogColor: THREE.Color, night: number): void {
    this.mesh.position.copy(camera.position);
    const u = this.uniforms;
    u.uHorizon.value.copy(fogColor);
    u.uZenith.value.copy(fogColor).multiplyScalar(0.62 - 0.12 * night);
    u.uZenith.value.lerp(ZENITH_TINT, 0.18);
    u.uGlow.value.set(night > 0.5 ? '#9AA8D8' : '#FFC08A');
    u.uGlowAmount.value = 0.1 + 0.1 * (1 - night);
  }
}

const ZENITH_TINT = new THREE.Color('#202C5C');

// ─── The far ranges ──────────────────────────────────────────────────────────

/** How long one repeat of the ranges is (m, along the line); each strip is two repeats long. */
const PERIOD = 480;
/** Spacing of the ridge's samples along the line, and how many across a range. */
const STEP_Z = 5;
const ACROSS = 14;
/**
 * The ranges are drawn only while the camera looks out far enough to see them: the play camera looks steeply down
 * (48°) and never sees past the near fields, so they cost nothing in play; the cinematic shots look out level.
 */
const SHOW_BELOW_PITCH = 0.42;

interface RangeLayer {
  /** Its crest's distance from the track (m; negative: across the lake). */
  x: number;
  /** How deep the range is across (m), its crest's height and its foot's. */
  depth: number;
  height: number;
  base: number;
  /** How fast it slides past against the countryside (parallax: 0 still, 1 with the scenery). */
  parallax: number;
  /** Paler and bluer with distance (0 its own colours, 1 the far colour). */
  haze: number;
  snow: boolean;
  seed: number;
  /** Trees standing on its lower slopes (how many in one repeat). */
  trees: number;
}

/** Route 1 has wooded hills becoming mountains; the coast dry olive hills becoming bare ranges. */
const COAST = ACTIVE_ROUTE.scenery.water !== undefined;
const PALETTES = COAST
  ? { forest: ['#5C6B3E', '#6B7746', '#4F5C36'], field: ['#9A9454', '#8C8A50'], rock: ['#A88F70', '#9C8466', '#B39C7C'], snow: '#EDE4D6', far: '#B6B2C4', tree: '#3F4E2C' }
  : { forest: ['#2C4A31', '#33553A', '#28432D'], field: ['#5E7A43', '#6B8448'], rock: ['#6A707A', '#5E6670', '#787E88'], snow: '#E6ECF4', far: '#7C86A8', tree: '#223B28' };

const LAYERS: RangeLayer[] = [
  // Across the lake: wooded hills on the far shore, a range behind them, the high peaks furthest.
  { x: -150, depth: 70, height: 28, base: -3, parallax: 0.16, haze: 0.08, snow: false, seed: 1, trees: 1100 },
  { x: -205, depth: 90, height: 52, base: -4, parallax: 0.09, haze: 0.3, snow: false, seed: 2, trees: 0 },
  { x: -265, depth: 110, height: 84, base: -6, parallax: 0.05, haze: 0.52, snow: !COAST, seed: 3, trees: 0 },
  // Behind the land: the downs, then the hills, then the mountains.
  { x: 118, depth: 60, height: 22, base: 3, parallax: 0.2, haze: 0.08, snow: false, seed: 4, trees: 1100 },
  { x: 175, depth: 90, height: 46, base: 2, parallax: 0.11, haze: 0.32, snow: false, seed: 5, trees: 0 },
  { x: 240, depth: 110, height: 78, base: 0, parallax: 0.06, haze: 0.55, snow: !COAST, seed: 6, trees: 0 },
];

/** Seamless ridge noise along the line (a sum of sines whose periods divide PERIOD), in [0, 1]. */
function ridge(z: number, seed: number): number {
  const w = (Math.PI * 2) / PERIOD;
  let h = 0;
  let amp = 1;
  let norm = 0;
  const ks = [1, 3, 5, 9, 17, 29];
  for (let o = 0; o < ks.length; o++) {
    const phase = seed * (1.7 + o * 2.3);
    // Low octaves smooth, higher ones sharpened (pointed peaks, rounded valleys).
    const s = o < 2 ? 0.5 + 0.5 * Math.sin(ks[o] * w * z + phase) : 1 - Math.abs(Math.sin(ks[o] * w * z * 0.5 + phase));
    h += amp * s;
    norm += amp;
    amp *= 0.55;
  }
  return h / norm;
}

/** A smooth hash in [0, 1] (for colour patches): seamless along z. */
function patch(x: number, z: number, seed: number): number {
  const w = (Math.PI * 2) / PERIOD;
  return 0.5 + 0.25 * Math.sin(z * w * 23 + x * 0.21 + seed) + 0.25 * Math.sin(z * w * 41 - x * 0.37 + seed * 3.1);
}

/** The far ranges (see the file's comment). */
export class FarRanges {
  readonly group = new THREE.Group();
  private readonly layers: { mesh: THREE.Object3D; def: RangeLayer }[] = [];
  private readonly dir = new THREE.Vector3();

  constructor() {
    this.group.name = 'farRanges';
    // The land behind the countryside's last field, out to the foot of the hills (it ended in a hard edge on the sky).
    const foreland = new THREE.Mesh(buildForeland(), MATERIALS.scenery);
    foreland.frustumCulled = false;
    foreland.userData.noAudit = true;
    this.group.add(foreland);
    this.layers.push({ mesh: foreland, def: FORELAND });
    for (const def of LAYERS) {
      const mesh = new THREE.Mesh(buildLayer(def), MATERIALS.scenery);
      mesh.frustumCulled = false;
      mesh.userData.noAudit = true;
      if (def.trees > 0) mesh.add(buildTrees(def));
      this.group.add(mesh);
      this.layers.push({ mesh, def });
    }
  }

  /** Slides each layer by its share of the countryside's scroll (seamless), shown only to a camera looking out. */
  update(scroll: number, camera: THREE.Camera): void {
    camera.getWorldDirection(this.dir);
    this.group.visible = -this.dir.y < SHOW_BELOW_PITCH;
    for (const { mesh, def } of this.layers) {
      const z = (((scroll * def.parallax) % PERIOD) + PERIOD) % PERIOD;
      mesh.position.z = z - PERIOD * 1.5;
    }
  }
}

/** The foreland moves with the nearest hills. */
const FORELAND: RangeLayer = { x: 0, depth: 0, height: 0, base: 0, parallax: 0.24, haze: 0, snow: false, seed: 9, trees: 0 };
/** It runs from under the countryside's last field (x, in world metres) to past the first range's foot. */
const FORELAND_X0 = 12;
/** Where the countryside's own ground ends (the foreland runs under it until there, so it never shows through). */
const FIELD_EDGE = 46;
const FORELAND_X1 = 112;

/** A triangle's corners in the order that makes its face point up (lit from the sky, seen from above). */
function upward(a: number[], b: number[], c: number[]): number[][] {
  const ux = b[0] - a[0];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vz = c[2] - a[2];
  // y of (b - a) × (c - a).
  return uz * vx - ux * vz >= 0 ? [a, b, c] : [a, c, b];
}

/** A smooth-shaded grid (indexed, up-facing) from a height and a colour per vertex. */
function grid(nx: number, nz: number, at: (i: number, k: number) => [number, number, number], colour: (x: number, y: number, z: number, slope: number) => THREE.Color): THREE.BufferGeometry {
  const positions = new Float32Array((nx + 1) * (nz + 1) * 3);
  for (let k = 0; k <= nz; k++) {
    for (let i = 0; i <= nx; i++) {
      const [x, y, z] = at(i, k);
      positions.set([x, y, z], (k * (nx + 1) + i) * 3);
    }
  }
  const index: number[] = [];
  const p = (i: number, k: number): number[] => {
    const o = (k * (nx + 1) + i) * 3;
    return [positions[o], positions[o + 1], positions[o + 2], k * (nx + 1) + i];
  };
  for (let k = 0; k < nz; k++) {
    for (let i = 0; i < nx; i++) {
      for (const t of [[p(i, k), p(i + 1, k), p(i, k + 1)], [p(i + 1, k), p(i + 1, k + 1), p(i, k + 1)]]) {
        for (const v of upward(t[0], t[1], t[2])) index.push(v[3]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const normal = g.getAttribute('normal');
  const colors = new Float32Array(positions.length);
  for (let v = 0; v < positions.length / 3; v++) {
    const c = colour(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2], 1 - normal.getY(v));
    colors.set([c.r, c.g, c.b], v * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return litAttributes(g);
}

/** The lit scenery material's other attributes (GeoBuilder writes them for everything else): no pattern, matte. */
function litAttributes(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const count = g.getAttribute('position').count;
  const surface = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    surface[i * 4] = 0.05;
    surface[i * 4 + 3] = 1;
  }
  g.setAttribute('aColor2', g.getAttribute('color'));
  g.setAttribute('aPattern', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  g.setAttribute('aSurface', new THREE.BufferAttribute(surface, 4));
  g.computeBoundingSphere();
  return g;
}

const tmpA = new THREE.Color();
const tmpB = new THREE.Color();

/** Gently rolling fields in patches of green, rising from the last field's height to the hills' foot. */
function buildForeland(): THREE.BufferGeometry {
  // The countryside's own meadow greens (terrain.ts GROUND), so the last field runs on into it without a seam.
  const fields = COAST ? ['#7A8A4E', '#6E7D45', '#86935A', '#9A9454'] : ['#5A8A45', '#4F7E40', '#5F8E48', '#4B7A3F', '#6A9450'];
  const nz = Math.round((PERIOD * 2) / STEP_Z);
  const nx = 16;
  return grid(nx, nz, (i, k) => {
    const u = i / nx;
    const z = k * STEP_Z;
    const x = FORELAND_X0 + (FORELAND_X1 - FORELAND_X0) * u;
    // Under the countryside's ground until its edge (seen only where a station hides it), then rolling on up.
    const out = Math.max(0, (x - FIELD_EDGE) / (FORELAND_X1 - FIELD_EDGE));
    return [x, -0.3 + Math.max(0, x - FORELAND_X0) * 0.04 + out * 2.2 + (ridge(z * 3 + u * 400, 9) - 0.5) * 2.4 * out, z];
  }, (x, _y, z) => {
    const n = patch(x, z, 4);
    tmpA.set(fields[Math.floor(n * fields.length * 0.999)]);
    return tmpA.multiplyScalar(0.92 + 0.16 * patch(x * 2.3, z * 1.7, 8));
  });
}

/** One range: a smooth ridge across (a crest a little past the middle), seamless noise along, painted by height. */
function buildLayer(def: RangeLayer): THREE.BufferGeometry {
  const nz = Math.round((PERIOD * 2) / STEP_Z);
  const side = Math.sign(def.x);
  const x0 = def.x - side * def.depth * 0.35;
  const far = new THREE.Color(PALETTES.far);
  return grid(ACROSS, nz, (i, k) => {
    const u = i / ACROSS;
    const z = k * STEP_Z;
    return [x0 + side * def.depth * u, rangeHeight(def, u, z), z];
  }, (x, y, z, slope) => {
    const rel = (y - def.base) / def.height;
    const n = patch(x, z, def.seed);
    tmpA.set(PALETTES.forest[Math.floor(n * 2.999)]);
    // Clearings and fields among the trees low down.
    tmpB.set(PALETTES.field[Math.floor(patch(x * 1.9, z * 1.3, def.seed + 5) * 1.999)]);
    tmpA.lerp(tmpB, THREE.MathUtils.smoothstep(patch(x * 0.7, z * 2.1, def.seed + 2), 0.62, 0.72) * (1 - THREE.MathUtils.smoothstep(rel, 0.2, 0.4)));
    // Rock above the tree line, and on steep faces.
    tmpB.set(PALETTES.rock[Math.floor(patch(x * 1.4, z, def.seed + 3) * 2.999)]);
    tmpA.lerp(tmpB, THREE.MathUtils.smoothstep(rel + slope * 0.8 + (n - 0.5) * 0.15, 0.5, 0.72));
    if (def.snow) {
      tmpB.set(PALETTES.snow);
      tmpA.lerp(tmpB, THREE.MathUtils.smoothstep(rel - slope * 0.5 + (n - 0.5) * 0.12, 0.74, 0.84));
    }
    return tmpA.lerp(far, def.haze);
  });
}

function rangeHeight(def: RangeLayer, u: number, z: number): number {
  const crest = ridge(z, def.seed);
  const spur = ridge(z * 1.7 + 113, def.seed + 7);
  const peakAt = 0.42 + 0.12 * (spur - 0.5);
  const across = u < peakAt ? Math.sin((u / peakAt) * Math.PI * 0.5) : Math.cos(((u - peakAt) / (1 - peakAt)) * Math.PI * 0.5);
  const shaped = Math.pow(Math.max(0, across), 1.15);
  return def.base + def.height * shaped * (0.35 + 0.65 * crest) * (0.85 + 0.3 * spur * shaped);
}

/**
 * Trees on a near range's lower slopes and along its foot: a dark, fine-grained edge of forest against the sky and
 * the haze (conifers in the countryside, cypresses on the coast), one instanced draw per range.
 */
function buildTrees(def: RangeLayer): THREE.InstancedMesh {
  const cone = new THREE.ConeGeometry(1, 1, 6, 1);
  cone.translate(0, 0.5, 0);
  cone.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cone.getAttribute('position').count * 3).fill(1), 3));
  const geo = litAttributes(cone.toNonIndexed());
  // The tree's colour: the instance colour (the material multiplies vertex colours by it).
  const mesh = new THREE.InstancedMesh(geo, MATERIALS.scenery, def.trees * 2);
  mesh.frustumCulled = false;
  mesh.userData.noAudit = true;
  const side = Math.sign(def.x);
  const x0 = def.x - side * def.depth * 0.35;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const tree = new THREE.Color(PALETTES.tree);
  let n = 0;
  for (let rep = 0; rep < 2; rep++) {
    for (let t = 0; t < def.trees; t++) {
      const h1 = fract(Math.sin(t * 12.9898 + def.seed * 78.233) * 43758.5453);
      const h2 = fract(Math.sin(t * 39.3468 + def.seed * 11.135) * 24634.6345);
      const h3 = fract(Math.sin(t * 73.156 + def.seed * 52.235) * 13758.937);
      const z = (t + h1 * 0.8) / def.trees * PERIOD + rep * PERIOD;
      const u = 0.01 + h2 * 0.42;
      const y = rangeHeight(def, u, z);
      const rel = (y - def.base) / def.height;
      if (rel > 0.55) continue;
      const height = (COAST ? 4.5 : 5) + h3 * 3.5;
      pos.set(x0 + side * def.depth * u, y - 0.6, z);
      sc.set(height * (COAST ? 0.18 : 0.34), height, height * (COAST ? 0.18 : 0.34));
      m.compose(pos, q, sc);
      mesh.setMatrixAt(n, m);
      mesh.setColorAt(n, tmpA.copy(tree).multiplyScalar(0.85 + h3 * 0.3).lerp(new THREE.Color(PALETTES.far), def.haze));
      n++;
    }
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

function fract(v: number): number {
  return v - Math.floor(v);
}

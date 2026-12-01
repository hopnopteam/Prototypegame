import * as THREE from 'three';

/** The most lamps the wet deck reflects (a platform has about a dozen). */
export const WET_MAX_LAMPS = 24;
/**
 * The wet deck's look (all in the shader below, tuned by eye on every tier): how big the puddles are and how much of the
 * stone they cover, the reflections' length and width in water and on damp stone, how fast and how far the ripples nudge
 * them, the lamps' pools, the sky's sheen and how much darker the wet patches are.
 */
const WET = {
  puddleScale: 0.55, puddleFrom: 0.5, puddleTo: 0.7,
  streakLength: [1.4, 1.0], streakWidth: [0.32, 0.22], streakCore: 0.45, streakWater: 0.85, streakDamp: 0.24,
  rippleScale: 1.6, rippleSpeed: 0.06, rippleReach: [0.04, 0.18],
  pool: 0.42, poolRadius: 2.2,
  sky: '#6F8DC4', skySheen: 0.15, darken: 0.07,
  lamp: '#FFB868',
};
let wetMaterial: THREE.ShaderMaterial | null = null;
/** The shared wet-deck material (one per game: the uniforms follow whichever platform is shown). */
export function wetDeckMaterial(): THREE.ShaderMaterial {
  if (wetMaterial) return wetMaterial;
  const f = (n: number): string => n.toFixed(4);
  wetMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uLamps: { value: Array.from({ length: WET_MAX_LAMPS }, () => new THREE.Vector4()) },
      uCount: { value: 0 },
      uCam: { value: new THREE.Vector3(10, 20, 10) },
      uTime: { value: 0 },
      uNight: { value: 1 },
      uLamp: { value: new THREE.Color(WET.lamp) },
      uSky: { value: new THREE.Color(WET.sky) },
      uLinear: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      #define MAX_LAMPS ${WET_MAX_LAMPS}
      uniform vec4 uLamps[MAX_LAMPS];
      uniform int uCount;
      uniform vec3 uCam;
      uniform float uTime;
      uniform float uNight;
      uniform vec3 uLamp;
      uniform vec3 uSky;
      uniform float uLinear;
      varying vec3 vLocal;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 u = fract(p);
        u = u * u * (3.0 - 2.0 * u);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) { return 0.55 * noise(p) + 0.3 * noise(p * 2.13 + 3.7) + 0.15 * noise(p * 4.41 - 1.9); }
      void main() {
        vec2 p = vLocal.xz;
        // Puddles lie still on the flags; everything else is damp.
        float n = fbm(p * ${f(WET.puddleScale)});
        float water = smoothstep(${f(WET.puddleFrom)}, ${f(WET.puddleTo)}, n);
        float damp = 0.4 + 0.6 * smoothstep(0.3, ${f(WET.puddleTo)}, n);
        // Slow ripples cross the water: they nudge where a reflection lands, a little on stone, more in a puddle.
        float t = uTime * ${f(WET.rippleSpeed)};
        vec2 ripple = vec2(noise(p * ${f(WET.rippleScale)} + vec2(t, t * 0.7)), noise(p * ${f(WET.rippleScale)} + vec2(-t * 0.8, t) + 7.3)) - 0.5;
        vec2 q = p + ripple * mix(${f(WET.rippleReach[0])}, ${f(WET.rippleReach[1])}, water);
        float len = mix(${f(WET.streakLength[0])}, ${f(WET.streakLength[1])}, water);
        float wid = mix(${f(WET.streakWidth[0])}, ${f(WET.streakWidth[1])}, water);
        float shine = mix(${f(WET.streakDamp)}, ${f(WET.streakWater)}, water);
        vec3 light = vec3(0.0);
        for (int i = 0; i < MAX_LAMPS; i++) {
          if (i >= uCount) break;
          vec4 L = uLamps[i];
          // Where the lamp's mirror image meets the ground for this camera, and the line toward the camera from it.
          float k = uCam.y / (uCam.y + L.y);
          vec2 m = uCam.xz + k * (L.xz - uCam.xz);
          vec2 ax = normalize(uCam.xz - L.xz);
          vec2 d = q - m;
          float along = dot(d, ax);
          float across = dot(d, vec2(-ax.y, ax.x));
          // A little longer toward the camera than away from it.
          float l = along > 0.0 ? len : len * 0.55;
          // A bright core in a softer halo, the core sharper in standing water.
          float a2 = (along * along) / (l * l);
          float streak = exp(-(across * across) / (wid * wid) - a2) + ${f(WET.streakCore)} * water * exp(-(across * across) / (wid * wid * 0.12) - a2 * 1.6);
          vec2 c = p - (L.xz + vec2(-0.35, 0.0));
          float pool = exp(-dot(c, c) / ${f(WET.poolRadius * WET.poolRadius)});
          light += L.w * (streak * shine + pool * ${f(WET.pool)} * damp);
        }
        // Display values (what is added on screen): turned linear where the frame is post-processed, so every tier sees the
        // same (converting them the other way lifted the faint tails into a wash over the whole deck).
        vec3 col = (uLamp * light + uSky * water * ${f(WET.skySheen)}) * uNight;
        col = mix(col, pow(max(col, vec3(0.0)), vec3(2.2)), uLinear);
        gl_FragColor = vec4(col, water * ${f(WET.darken)} * uNight);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquation: THREE.AddEquation,
    toneMapped: false,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return wetMaterial;
}

/** The material if it has been made (the platform updates its uniforms only then). */
export function wetDeck(): THREE.ShaderMaterial | null {
  return wetMaterial;
}

import * as THREE from 'three';
import { FIGURE_RIM, NEW_LOOK } from '../config/look';
import { VISUALS } from '../config/visuals';
import { PALETTE } from './palette';
import { SURFACES, type Surface } from './surfaces';
import { DETAIL_LAYERS, DETAIL_STRIDE, detailTuning } from './detail';

/**
 * Pattern ids painted by the shared "patterned" material. Patterns are computed in the fragment shader from
 * object-space position (no textures, crisp at any resolution, anti-aliased with screen derivatives), with
 * a second colour carried per vertex. One material draws every wallpaper, carpet, checker and parquet.
 */
export const PATTERN = {
  none: 0,
  checker: 1,
  /** Stripes that change along x (run along z). */
  stripesX: 2,
  /** Stripes that change along z (run along x). */
  stripesZ: 3,
  diamond: 4,
  /** Basket-weave parquet. */
  parquet: 5,
  dots: 6,
  /** Vertical wallpaper stripes on whichever way a wall faces. */
  wallpaper: 7,
  /** Thin pinstripes on whichever way a wall faces. */
  pinstripe: 8,
  /** Floorboard seams running along z. */
  planks: 9,
  /**
   * MPH-style floorboards along z: long planks, each its own tone (a random share of the second colour),
   * soft seams and staggered end joints. `scale` is the plank width.
   */
  boards: 10,
  /** Chevron parquet: diagonal blocks mirrored column to column (luxurious rooms). `scale` is the column width. */
  chevron: 11,
  /** Plaid (session 21, the bar's Luxury carpet): broad crossing bands with fine lines. `scale` is the band width. */
  plaid: 12,
  /**
   * Trellis (session 39, the café's carpets): a fine diagonal lattice with a stud at every crossing and a small diamond
   * in each cell, in three tones of the two colours. `scale` sets the cell size.
   */
  trellis: 13,
  /**
   * Grime (session 79, owner: "the walls of the broken things… too clean… absolutely shabby"): damp-stained plaster on
   * a run-down wall. Mottled blotches, rising damp darkest at the floor with a wavy tide line, and dirty drips running
   * down from the top, all in the second colour. Walls only (it reads its height from the face).
   */
  grime: 14,
} as const;

const PATTERN_VERTEX_HEAD = /* glsl */ `
attribute vec3 aColor2;
attribute vec2 aPattern;
varying vec3 vColor2;
varying vec2 vPattern;
varying vec3 vObjPos;
varying vec3 vObjNormal;
`;

const PATTERN_VERTEX_BODY = /* glsl */ `
vColor2 = aColor2;
vPattern = aPattern;
vObjPos = position;
vObjNormal = normal;
`;

/** The carriages' floor height (CarriageView's FLOOR_Y), where the grime pattern's rising damp starts. */
const GRIME_FLOOR_Y = '0.55';

const PATTERN_FRAGMENT_HEAD = /* glsl */ `
uniform highp sampler2DArray uNxDetail;
uniform vec2 uNxDetailK[${DETAIL_LAYERS.length}];
varying vec3 vColor2;
varying vec2 vPattern;
varying vec3 vObjPos;
varying vec3 vObjNormal;
// Anti-aliased square wave: 1 near integers, 0 near halves.
float sqw(float v) {
  float t = abs(fract(v) - 0.5) * 2.0;
  float w = fwidth(v) * 2.0 + 1e-5;
  return clamp((t - 0.5) / w + 0.5, 0.0, 1.0);
}
float thin(float v, float width) {
  float t = abs(fract(v) - 0.5) * 2.0;
  float w = fwidth(v) * 2.0 + 1e-5;
  return clamp((t - (1.0 - width)) / w + 0.5, 0.0, 1.0);
}
float hash21(vec2 q) {
  return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453);
}
float vnoise(vec2 q) {
  vec2 i = floor(q);
  vec2 f = fract(q);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), f.x), f.y);
}
float patternMask(vec3 pos, vec3 n, vec2 pat) {
  float type = pat.x;
  // Fix list 5.3: each face is painted in its own plane (floors and tops from above, sides from the side). Every
  // pattern used to be projected from above, so on a side face (a counter front, a crate, a slab's edge) it
  // smeared into streaks along one axis or a flat band.
  vec3 an = abs(n);
  vec2 p = (an.y >= an.x && an.y >= an.z ? pos.xz : (an.x >= an.z ? pos.zy : pos.xy)) / pat.y;
  float h = (abs(n.x) > abs(n.z) ? pos.z : pos.x) / pat.y;
  if (type < 1.5) { float a = sqw(p.x * 0.5); float b = sqw(p.y * 0.5); return a + b - 2.0 * a * b; }
  if (type < 2.5) return sqw(p.x * 0.5);
  if (type < 3.5) return sqw(p.y * 0.5);
  if (type < 4.5) { vec2 q = vec2(p.x + p.y, p.x - p.y) * 0.7071; float a = sqw(q.x * 0.5); float b = sqw(q.y * 0.5); return a + b - 2.0 * a * b; }
  if (type < 5.5) {
    vec2 cell = floor(p);
    float parity = mod(cell.x + cell.y, 2.0);
    float along = parity < 0.5 ? p.x : p.y;
    return max(sqw(along * 2.0) * 0.6, thin(p.x, 0.05) + thin(p.y, 0.05));
  }
  if (type < 6.5) { float d = length(fract(p) - 0.5); float w = fwidth(d) + 1e-5; return 1.0 - smoothstep(0.17 - w, 0.17 + w, d); }
  if (type < 7.5) return sqw(h * 0.5);
  if (type < 8.5) return thin(h, 0.14);
  if (type < 9.5) return thin(p.x, 0.08) + thin(p.y * 0.23 + floor(p.x) * 0.37, 0.03);
  if (type > 13.5) {
    // Grime: along the wall (h) and up it (pos.y, the floor at ${GRIME_FLOOR_Y}).
    float up = pos.y - ${GRIME_FLOOR_Y};
    vec2 q = vec2(h, pos.y / pat.y);
    float blot = vnoise(q * 1.7) * 0.62 + vnoise(q * 4.3 + 7.1) * 0.38;
    // Water stains: a soft fill with a darker ring where each one dried.
    float stains = smoothstep(0.56, 0.7, blot) * 0.42 + (1.0 - smoothstep(0.0, 0.018, abs(blot - 0.6))) * 0.5;
    float tideTop = 0.26 + (vnoise(vec2(h * 2.2, 3.3)) - 0.5) * 0.16;
    float damp = (1.0 - smoothstep(tideTop - 0.12, tideTop, up)) * 0.55 + (1.0 - smoothstep(0.0, 0.022, abs(up - tideTop))) * 0.35;
    float col = floor(h * 5.0);
    float runs = step(0.62, hash21(vec2(col, 1.7)));
    float drip = runs * (1.0 - smoothstep(0.006, 0.016, abs(fract(h * 5.0) - 0.5) * 0.2)) * smoothstep(0.35 + hash21(vec2(col, 5.3)) * 0.45, 1.05, up) * 0.5;
    return clamp(max(max(stains, damp), drip), 0.0, 1.0);
  }
  if (type > 12.5) {
    // Trellis: the lattice lines, a stud where they cross and a smaller diamond (a lighter tone) in each cell.
    vec2 q = vec2(p.x + p.y, p.x - p.y) * 0.7071;
    float lattice = max(thin(q.x, 0.06), thin(q.y, 0.06));
    vec2 c = abs(fract(q) - 0.5);
    float dm = max(c.x, c.y);
    float wd = fwidth(dm) + 1e-5;
    float motif = 1.0 - smoothstep(0.12 - wd, 0.12 + wd, dm);
    float dk = length(fract(q + 0.5) - 0.5);
    float wk = fwidth(dk) + 1e-5;
    float stud = 1.0 - smoothstep(0.1 - wk, 0.1 + wk, dk);
    return max(max(lattice * 0.5, stud * 0.9), motif * 0.75);
  }
  if (type > 11.5) {
    // Plaid: two crossing sets of broad bands (overlaps darkest) with a fine line through each band.
    float a = sqw(p.x * 0.5);
    float b = sqw(p.y * 0.5);
    float lines = max(thin(p.x + 0.5, 0.07), thin(p.y + 0.5, 0.07));
    return clamp((a + b) * 0.38 + lines * 0.75, 0.0, 1.0);
  }
  if (type > 10.5) {
    // Chevron: columns of diagonal blocks, the diagonal flipping each column; each block its own tone.
    float c = floor(p.x);
    float s = mod(c, 2.0) < 0.5 ? 1.0 : -1.0;
    float d = (p.y + s * fract(p.x)) * 2.2;
    float seamC = thin(p.x, 0.05);
    float seamD = thin(d, 0.07);
    float tone = hash21(vec2(c, floor(d)));
    return max(max(seamC, seamD) * 0.85, tone * 0.35);
  }
  // Boards: plank index across, a staggered segment index along; each board gets its own tone.
  float ix = floor(p.x);
  float along = p.y * 0.2 + hash21(vec2(ix, 3.1)) * 5.0;
  float tone = hash21(vec2(ix, floor(along)));
  float seam = max(thin(p.x, 0.06), thin(along, 0.02));
  return max(seam * 0.9, tone * 0.32);
}
`;

const PATTERN_FRAGMENT_BODY = /* glsl */ `
#include <color_fragment>
// Session 49: the pattern id and an optional photo detail layer share one float (world/detail.ts).
float nxLayer = floor(vPattern.x / ${DETAIL_STRIDE.toFixed(1)} + 0.001) - 1.0;
float nxType = vPattern.x - (nxLayer + 1.0) * ${DETAIL_STRIDE.toFixed(1)};
if (nxType > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vColor2, clamp(patternMask(vObjPos, vObjNormal, vec2(nxType, vPattern.y)), 0.0, 1.0));
if (nxLayer > -0.5) {
  // The photo divided by its own average (stored at half scale): grain and natural variation over our own colour.
  vec2 nxK = uNxDetailK[int(nxLayer + 0.5)];
  vec3 nxAn = abs(vObjNormal);
  vec2 nxP = (nxAn.y >= nxAn.x && nxAn.y >= nxAn.z ? vObjPos.xz : (nxAn.x >= nxAn.z ? vObjPos.zy : vObjPos.xy)) / nxK.x;
  vec3 nxD = texture(uNxDetail, vec3(nxP, nxLayer)).rgb * 2.0;
  diffuseColor.rgb *= mix(vec3(1.0), nxD, nxK.y);
}
`;

/**
 * Shared by every lit material: the baked light maps (world/LightMap.ts) of the train and of the platform
 * (which slides in and out with its own offset), how strongly they show (the night amount), and the night's
 * glow on self-lit parts. One object referenced by every compiled program, so one write updates them all.
 *
 * A map's box packs the world → texture mapping: uv = xz * (box.x, box.z) + (box.y, box.w).
 */
export const LIGHT_UNIFORMS = {
  uNxLightMap: { value: null as THREE.Texture | null },
  uNxLightBox: { value: new THREE.Vector4(0, -10, 0, -10) },
  uNxPlatMap: { value: null as THREE.Texture | null },
  uNxPlatBox: { value: new THREE.Vector4(0, -10, 0, -10) },
  /**
   * Session 22: each room's lamps on or off (world/RoomDimmer.ts): a small map over the train that scales the
   * train's baked lamp light (1 lit, 0 dark), for lights out and a covered room. Same box packing as above.
   */
  uNxDimMap: { value: null as THREE.Texture | null },
  uNxDimBox: { value: new THREE.Vector4(0, 0.5, 0, 0.5) },
  uNxLightOn: { value: 1 },
  /** Night amount scaling per-vertex glow (lamps, crystal). */
  uNxGlow: { value: 0 },
  /**
   * The night sky that brass, varnish, glass and water reflect: an analytic gradient (zenith, horizon, ground)
   * and a moon glint, instead of a pre-filtered environment map (a fraction of the cost on a phone, and the
   * same on every tier). World space; written by Lighting.
   */
  uNxSkyZenith: { value: new THREE.Color('#0B1330') },
  uNxSkyHorizon: { value: new THREE.Color('#2E4478') },
  uNxSkyGround: { value: new THREE.Color('#0A0C14') },
  uNxMoonDir: { value: new THREE.Vector3(-0.45, 0.8, -0.3).normalize() },
  uNxMoonColor: { value: new THREE.Color('#E6EEFF') },
  uNxSkyAmount: { value: 0.35 },
  /**
   * The conductor's rim light (session 16, in place of the ring on the floor): colour × strength, applied only
   * to the parts CharacterBatch marks as highlighted. Written by ConductorGear.
   */
  uNxHighlight: { value: new THREE.Color('#FFC75A') },
  /**
   * Session 49: the photo detail layers (world/detail.ts, filled from assets/textures/detail.jpg at start-up by
   * world/detailTextures.ts) and each layer's (metres per repeat, strength). Until they load, a flat grey layer
   * that changes nothing.
   */
  uNxDetail: { value: flatDetailTexture() as THREE.Texture },
  uNxDetailK: { value: detailTuning().map((k) => new THREE.Vector2(k.x, k.y)) },
};

/** A neutral detail array (every texel 0.5, which multiplies by 1) for before the real one has loaded, and for tests. */
export function flatDetailTexture(): THREE.DataArrayTexture {
  const n = DETAIL_LAYERS.length;
  const data = new Uint8Array(4 * n).fill(128);
  const tex = new THREE.DataArrayTexture(data, 1, 1, n);
  tex.needsUpdate = true;
  return tex;
}

/** Heights in the light map are measured from the train's floor. */
const LIGHT_FLOOR_Y = 0.55;
/** How much of the platform's baked lamp light reaches things a metre and more above the flags (see `nxBaked`). */
const PLATFORM_LIGHT_HIGH = 0.3;

interface LitOptions {
  /** Painted patterns (aColor2 / aPattern). */
  pattern?: boolean;
  /** Per-vertex surfaces (aSurface) or one surface for the whole material. */
  surface?: 'vertex' | Surface;
  /** Reads the baked light (lamps, window spill, contact shading). */
  light?: boolean;
  /** Drawn by CharacterBatch: each vertex names its instance (aNxInst), see `pullMaterial`. */
  pull?: boolean;
  /** People (session 38): a little light of their own so they never sink into a dark floor and read as see-through. */
  figure?: boolean;
}

interface Recipe {
  kind: 'lit' | 'glow';
  params: THREE.MeshStandardMaterialParameters;
  options: LitOptions;
}

const LIT_VERTEX_HEAD = /* glsl */ `
attribute vec4 aSurface;
varying vec4 vNxSurface;
varying vec3 vNxWorld;
varying float vNxHighlight;
`;

const LIT_VERTEX_BODY = /* glsl */ `
vNxSurface = aSurface;
vNxHighlight = 0.0;
#ifdef NX_PULL
vNxHighlight = nxInstHl;
#endif
{
  vec4 nxWorld = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  nxWorld = instanceMatrix * nxWorld;
  #endif
  #ifdef USE_BATCHING
  nxWorld = batchingMatrix * nxWorld;
  #endif
  vNxWorld = (modelMatrix * nxWorld).xyz;
}
`;

const LIT_FRAGMENT_HEAD = /* glsl */ `
varying vec4 vNxSurface;
varying vec3 vNxWorld;
varying float vNxHighlight;
uniform vec3 uNxHighlight;
uniform vec4 uNxFixedSurface;
#ifdef NX_LIGHT
uniform sampler2D uNxLightMap;
uniform vec4 uNxLightBox;
uniform sampler2D uNxPlatMap;
uniform vec4 uNxPlatBox;
uniform sampler2D uNxDimMap;
uniform vec4 uNxDimBox;
uniform float uNxLightOn;
vec4 nxBaked(vec3 p) {
  vec4 a = texture2D(uNxLightMap, p.xz * uNxLightBox.xz + uNxLightBox.yw);
  a.rgb *= texture2D(uNxDimMap, p.xz * uNxDimBox.xz + uNxDimBox.yw).r;
  vec4 b = texture2D(uNxPlatMap, p.xz * uNxPlatBox.xz + uNxPlatBox.yw);
  // Owner (1 Dec: the ticket counter's light "way too harsh"): the platform's lamp light is baked for the flags; at full
  // strength a metre up it turned the counter top and the guests beside a lamp flat orange. The flags keep all of it,
  // things standing on them a share that eases off from the knee to counter height (the train's own light is unchanged).
  b.rgb *= mix(1.0, ${PLATFORM_LIGHT_HIGH.toFixed(2)}, smoothstep(0.25, 1.0, p.y - ${LIGHT_FLOOR_Y.toFixed(2)}));
  return vec4(a.rgb + b.rgb, a.a * b.a);
}
#endif
uniform float uNxGlow;
uniform vec3 uNxSkyZenith;
uniform vec3 uNxSkyHorizon;
uniform vec3 uNxSkyGround;
uniform vec3 uNxMoonDir;
uniform vec3 uNxMoonColor;
uniform float uNxSkyAmount;
/** The night sky seen along a world direction, blurred toward its average as the surface gets rougher. */
vec3 nxSky(vec3 r, float rough) {
  float up = r.y;
  vec3 sky = mix(uNxSkyHorizon, uNxSkyZenith, smoothstep(0.05, 0.85, up));
  sky = mix(uNxSkyGround, sky, smoothstep(-0.25, 0.04, up));
  vec3 avg = (uNxSkyZenith + uNxSkyHorizon * 2.0 + uNxSkyGround) * 0.25;
  // Owner (25 Nov: "reflecting stuff for no reason sometimes"): a pin-sharp glint (exponent 900) on a small polished
  // face lit a pixel or two that popped on and off as the camera moved (no MSAA on any tier). A broader, softer lobe.
  float shine = mix(140.0, 6.0, rough);
  float glint = pow(max(dot(r, uNxMoonDir), 0.0), shine) * (shine + 2.0) * 0.008;
  return mix(sky, avg, rough * rough) + uNxMoonColor * glint;
}
vec4 nxSurface() {
  #ifdef NX_VERTEX_SURFACE
  return vNxSurface;
  #else
  return uNxFixedSurface;
  #endif
}
`;

/**
 * The baked light as soft fill (lamps and window spill near the floor, fading high up) and its contact shading
 * (strongest at floor level, gone by knee height), then a soft rim on velvet and wool.
 */
/**
 * The conductor's highlight: a thin rim of warm light on the silhouette (how sharply it hugs the edge and its
 * strength there) and a lift of their own colours (a share of the albedo added as light: brighter, same hue),
 * like a hero's key light on a night set.
 */
// Session 33 (owner: "our main character looks slightly opaque"): the bright gold rim glowed round the whole outline,
// so the edges read as see-through against the floor; now only a faint edge and a small colour lift remain.
const HIGHLIGHT_EDGE_POWER = 6.0;
const HIGHLIGHT_RIM = 0.1;
const HIGHLIGHT_FILL = 0.08;
/** How much of their own colour people give off (session 38, owner: "a weird opacity issue with the player and character models"): at night they were lit like the floor and their edges melted into it. */
const FIGURE_LIFT = NEW_LOOK ? FIGURE_RIM.lift : 0.16;
/** The brightest a specular highlight may get (linear), kept under the bloom threshold. */
/**
 * The smoothest any surface is lit (owner, 25 Nov: "flickering… they keep reflecting stuff"): glass, marble and ceramic
 * at their own roughness (0.06–0.2) made pin-point sun highlights that sparkled on and off as the camera moved. Window
 * panes have their own material and keep their gleam.
 */
const MIN_ROUGHNESS = 0.32;
const SPECULAR_MAX = Math.min(0.9, VISUALS.night.bloom.threshold * 0.9);
/**
 * Lit surfaces (not lamps) never pass the bloom threshold (High, Ultra): the light they reflect is eased into a soft
 * shoulder from `LIT_KNEE` up to `LIT_CEILING` of the threshold. Owner (4 Dec: "that flashbang reflection where it hits
 * insanely hard"): a white marble café table in the golden-hour sun sat right at the threshold, so the smallest gleam
 * tipped it over and the whole table flared into a halo, on and off as the camera moved.
 */
const LIT_KNEE = 0.72 * VISUALS.night.bloom.threshold;
const LIT_CEILING = 0.94 * VISUALS.night.bloom.threshold;

const LIT_LIGHTS = /* glsl */ `
#if defined( RE_IndirectSpecular )
{
  // Sky reflections (world space) through three's own split-sum: fresnel, roughness and metalness apply.
  vec3 nxN = inverseTransformDirection(geometryNormal, viewMatrix);
  vec3 nxV = inverseTransformDirection(geometryViewDir, viewMatrix);
  vec3 nxR = reflect(-nxV, nxN);
  radiance += nxSky(nxR, roughnessFactor) * uNxSkyAmount;
  iblIrradiance += nxSky(nxN, 1.0) * (uNxSkyAmount * PI);
}
#endif
#ifdef NX_LIGHT
float nxAo = 1.0;
{
  vec4 nxB = nxBaked(vNxWorld);
  float nxH = vNxWorld.y - ${LIGHT_FLOOR_Y.toFixed(2)};
  irradiance += nxB.rgb * (uNxLightOn * (1.0 - smoothstep(1.3, 2.6, nxH)));
  nxAo = mix(nxB.a, 1.0, smoothstep(0.06, 0.85, nxH));
}
#endif
#include <lights_fragment_end>
{
  // Highlights glint but never bloom: only lamps and glowing things pass the bloom threshold, so a gold rail
  // catching the moon stays a gleam instead of a smear (scaled as a whole, so gold stays gold).
  // Owner (4 Dec: "that flashbang reflection where it hits insanely hard"): capped on its own, a highlight still sat
  // on top of a bright surface (a white marble café table in the golden-hour sun), so the sum went white. The
  // highlight now only fills the headroom the lit surface leaves under the cap (dark polished wood keeps its gleam).
  vec3 nxSp = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
  float nxSm = max(max(nxSp.r, nxSp.g), nxSp.b);
  vec3 nxDf = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
  float nxRoom = max(${SPECULAR_MAX.toFixed(2)} - max(max(nxDf.r, nxDf.g), nxDf.b), 0.0);
  float nxK = min(1.0, nxRoom / max(nxSm, 1e-4));
  reflectedLight.directSpecular *= nxK;
  reflectedLight.indirectSpecular *= nxK;
}
#ifdef NX_LIGHT
reflectedLight.indirectDiffuse *= nxAo;
reflectedLight.directDiffuse *= mix(1.0, nxAo, 0.55);
reflectedLight.indirectSpecular *= nxAo;
#endif
{
  // Velvet and wool catch a soft rim of light at grazing angles.
  float nxSheen = 1.0 - nxSurface().w;
  if (nxSheen > 0.0) {
    float nxRim = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0);
    reflectedLight.directDiffuse *= 1.0 + nxSheen * nxRim * 1.4;
    reflectedLight.indirectDiffuse *= 1.0 + nxSheen * nxRim * 1.4;
  }
}
{
  // A soft shoulder under the bloom threshold for everything lit (see LIT_KNEE): only lamps and glows bloom.
  vec3 nxT = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular;
  float nxTm = max(max(nxT.r, nxT.g), nxT.b);
  if (nxTm > ${LIT_KNEE.toFixed(3)}) {
    float nxW = ${(LIT_CEILING - LIT_KNEE).toFixed(3)};
    float nxS = (${LIT_KNEE.toFixed(3)} + nxW * (1.0 - exp(-(nxTm - ${LIT_KNEE.toFixed(3)}) / nxW))) / nxTm;
    reflectedLight.directDiffuse *= nxS;
    reflectedLight.indirectDiffuse *= nxS;
    reflectedLight.directSpecular *= nxS;
    reflectedLight.indirectSpecular *= nxS;
  }
}
if (vNxHighlight > 0.001) {
  // The conductor: a soft rim of warm light round the silhouette and a touch of fill, so the eye finds them on
  // any floor without a marking on the ground (which clipped into beds and walls). Kept under the bloom threshold.
  float nxEdge = pow(1.0 - saturate(dot(normal, geometryViewDir)), ${HIGHLIGHT_EDGE_POWER.toFixed(1)});
  totalEmissiveRadiance += vNxHighlight * (uNxHighlight * (nxEdge * ${HIGHLIGHT_RIM.toFixed(2)}) + diffuseColor.rgb * ${HIGHLIGHT_FILL.toFixed(2)});
}
#ifdef NX_FIGURE
totalEmissiveRadiance += diffuseColor.rgb * ${FIGURE_LIFT.toFixed(2)};
#endif
`;

/**
 * Lite shading (session 18, owner: "the performance in mobile is completely trash… insane frame rate drops…
 * the whole game is completely blurred"): the phone tiers light every surface per vertex instead of per
 * pixel. The geometry is flat-shaded low-poly, so a face's three vertices share its normal and per-vertex light
 * is the face's light: the moon, the fill, the sky and the analytic sky reflection come out the same, at a
 * fraction of the cost (no GGX, no DFG lookup, no per-pixel sky). Per pixel only what really varies across a
 * face remains: the painted pattern, the moon's shadow, the baked lamplight and contact shading, and fog. That
 * leaves room to draw phones at a crisp resolution.
 */
const LITE_VERTEX_HEAD = /* glsl */ `
#include <lights_pars_begin>
uniform vec4 uNxFixedSurface;
uniform vec3 uNxSkyZenith;
uniform vec3 uNxSkyHorizon;
uniform vec3 uNxSkyGround;
uniform vec3 uNxMoonDir;
uniform float uNxSkyAmount;
varying vec4 vNxMoon;
varying vec3 vNxRest;
varying vec3 vNxEnv;
vec3 nxSkyV(vec3 r, float rough) {
  float up = r.y;
  vec3 sky = mix(uNxSkyHorizon, uNxSkyZenith, smoothstep(0.05, 0.85, up));
  sky = mix(uNxSkyGround, sky, smoothstep(-0.25, 0.04, up));
  vec3 avg = (uNxSkyZenith + uNxSkyHorizon * 2.0 + uNxSkyGround) * 0.25;
  return mix(sky, avg, rough * rough);
}
`;

/** The tightest moon glint the per-vertex (Low, Medium) lighting draws: broad enough to interpolate across a big face. */
const LITE_SHINE_MAX = 14;

const LITE_VERTEX_BODY = /* glsl */ `
{
  #ifdef NX_VERTEX_SURFACE
  vec4 nxSurf = aSurface;
  #else
  vec4 nxSurf = uNxFixedSurface;
  #endif
  float nxRough = max(1.0 - nxSurf.x, ${MIN_ROUGHNESS.toFixed(2)});
  vec3 nxNv = normalize(transformedNormal);
  vec3 nxMoon = vec3(0.0);
  float nxSpec = 0.0;
  vec3 nxRest = getAmbientLightIrradiance(ambientLightColor);
  vec3 nxViewV = normalize(-(modelViewMatrix * vec4(transformed, 1.0)).xyz);
  #if NUM_DIR_LIGHTS > 0
  for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
    vec3 l = directionalLights[i].direction;
    float d = max(dot(nxNv, l), 0.0);
    if (i == 0) {
      // The moon (the shadow-casting light comes first): its share is shadowed per pixel; a Blinn glint whose
      // tightness follows the surface's smoothness. Session 53b (owner: "still getting flashbanged on the café
      // countertop"): worked out per vertex, a tight glint (exponent up to 240, peak ~10× the moon) lit a whole large
      // face whenever one corner caught it, then dropped, so a varnished counter top flashed as the camera moved. Per
      // vertex only a broad lobe interpolates smoothly; crisp glints are the per-pixel (High, Ultra) path's.
      nxMoon = directionalLights[i].color * d;
      float shine = mix(${LITE_SHINE_MAX.toFixed(1)}, 4.0, nxRough);
      vec3 h = normalize(l + nxViewV);
      nxSpec = pow(max(dot(nxNv, h), 0.0), shine) * (shine + 8.0) * 0.04 * d;
    } else {
      nxRest += directionalLights[i].color * d;
    }
  }
  #endif
  #if NUM_HEMI_LIGHTS > 0
  for (int i = 0; i < NUM_HEMI_LIGHTS; i++) nxRest += getHemisphereLightIrradiance(hemisphereLights[i], nxNv);
  #endif
  vec3 nxNw = inverseTransformDirection(nxNv, viewMatrix);
  vec3 nxVw = normalize(cameraPosition - vNxWorld);
  nxRest += nxSkyV(nxNw, 1.0) * (uNxSkyAmount * PI);
  vNxMoon = vec4(nxMoon, nxSpec);
  vNxRest = nxRest;
  // The night sky the surface reflects (fresnel-weighted; tinted by F0 per pixel).
  float nxFres = pow(1.0 - max(dot(nxNw, nxVw), 0.0), 5.0);
  vNxEnv = nxSkyV(reflect(-nxVw, nxNw), nxRough) * uNxSkyAmount * ((1.0 - nxRough) * (1.0 - nxRough)) * (0.25 + 0.75 * nxFres + nxSurf.y);
}
`;

const LITE_FRAGMENT_HEAD = /* glsl */ `
varying vec4 vNxMoon;
varying vec3 vNxRest;
varying vec3 vNxEnv;
`;

const LITE_LIGHTS = /* glsl */ `
vec3 geometryNormal = normal;
vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );
float nxShadow = 1.0;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
{
  DirectionalLightShadow nxSh = directionalLightShadows[ 0 ];
  #if defined( SHADOWMAP_TYPE_PCF )
  // Four hardware-filtered compares (each a 2×2 PCF) on a rotated grid a texel apart. Session 20: one tap left
  // stair-stepped edges on the floor under every wall on a sharp phone screen (read as "weird textures");
  // four soften them for three more fetches.
  vec4 nxSc = vDirectionalShadowCoord[ 0 ];
  nxSc.xyz /= nxSc.w;
  nxSc.z += nxSh.shadowBias;
  if ( receiveShadow && nxSc.x >= 0.0 && nxSc.x <= 1.0 && nxSc.y >= 0.0 && nxSc.y <= 1.0 && nxSc.z <= 1.0 ) {
    vec2 nxT = 1.0 / nxSh.shadowMapSize;
    float nxLit = texture( directionalShadowMap[ 0 ], vec3( nxSc.xy + vec2( -0.9, -0.35 ) * nxT, nxSc.z ) )
      + texture( directionalShadowMap[ 0 ], vec3( nxSc.xy + vec2( 0.35, -0.9 ) * nxT, nxSc.z ) )
      + texture( directionalShadowMap[ 0 ], vec3( nxSc.xy + vec2( 0.9, 0.35 ) * nxT, nxSc.z ) )
      + texture( directionalShadowMap[ 0 ], vec3( nxSc.xy + vec2( -0.35, 0.9 ) * nxT, nxSc.z ) );
    nxShadow = mix( 1.0, nxLit * 0.25, nxSh.shadowIntensity );
  }
  #else
  nxShadow = receiveShadow ? getShadow( directionalShadowMap[ 0 ], nxSh.shadowMapSize, nxSh.shadowIntensity, nxSh.shadowBias, nxSh.shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.0;
  #endif
}
#endif
vec4 nxS = nxSurface();
vec3 nxDiffuse = diffuseColor.rgb * (1.0 - nxS.y) * RECIPROCAL_PI;
vec3 nxF0 = mix(vec3(0.04), diffuseColor.rgb, nxS.y);
vec3 nxBakedLight = vec3(0.0);
float nxAo = 1.0;
#ifdef NX_LIGHT
{
  vec4 nxB = nxBaked(vNxWorld);
  float nxH = vNxWorld.y - ${LIGHT_FLOOR_Y.toFixed(2)};
  nxBakedLight = nxB.rgb * (uNxLightOn * (1.0 - smoothstep(1.3, 2.6, nxH)));
  nxAo = mix(nxB.a, 1.0, smoothstep(0.06, 0.85, nxH));
}
#endif
reflectedLight.indirectDiffuse = nxDiffuse * (vNxRest + nxBakedLight) * nxAo;
reflectedLight.directDiffuse = nxDiffuse * vNxMoon.rgb * nxShadow * mix(1.0, nxAo, 0.55);
{
  vec3 nxSpec = nxF0 * (vNxEnv * nxAo + uNxMoonColor * (vNxMoon.a * nxShadow));
  float nxM = max(max(nxSpec.r, nxSpec.g), nxSpec.b);
  // Only the headroom the lit surface leaves (see LIT_LIGHTS): no white flare on a bright table top.
  vec3 nxLit = reflectedLight.indirectDiffuse + reflectedLight.directDiffuse;
  float nxRoom = max(${SPECULAR_MAX.toFixed(2)} - max(max(nxLit.r, nxLit.g), nxLit.b), 0.0);
  reflectedLight.indirectSpecular = nxSpec * min(1.0, nxRoom / max(nxM, 1e-4));
}
{
  float nxSheen = 1.0 - nxS.w;
  if (nxSheen > 0.0) {
    float nxRim = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0);
    reflectedLight.directDiffuse *= 1.0 + nxSheen * nxRim * 1.4;
    reflectedLight.indirectDiffuse *= 1.0 + nxSheen * nxRim * 1.4;
  }
}
if (vNxHighlight > 0.001) {
  float nxEdge = pow(1.0 - saturate(dot(normal, geometryViewDir)), ${HIGHLIGHT_EDGE_POWER.toFixed(1)});
  totalEmissiveRadiance += vNxHighlight * (uNxHighlight * (nxEdge * ${HIGHLIGHT_RIM.toFixed(2)}) + diffuseColor.rgb * ${HIGHLIGHT_FILL.toFixed(2)});
}
#ifdef NX_FIGURE
totalEmissiveRadiance += diffuseColor.rgb * ${FIGURE_LIFT.toFixed(2)};
#endif
`;

/** Lite shading on (the phone tiers) or off (full physically based shading). Set before the first compile. */
let liteShading = false;

/** Every material built from a recipe (and its clipped clones), to recompile when the shading mode changes. */
const shaded = new Set<THREE.Material>();

/**
 * Switches every lit material between lite (per-vertex) and full shading. Programs are cached per mode, so a
 * tier change recompiles once; call it before warm-up so the first frame already has the right shaders.
 */
export function setLiteShading(on: boolean): void {
  if (on === liteShading) return;
  liteShading = on;
  for (const m of shaded) m.needsUpdate = true;
}

export function isLiteShading(): boolean {
  return liteShading;
}

/**
 * Session 32 (characters swapping heads and bodies on Android): three's BatchedMesh finds each part's matrix through
 * gl_DrawID and an integer lookup texture, and on some Android GPUs that lookup comes back wrong, so one person's body
 * was drawn with another's matrix (the conductor's cap on a sleeping guest, a guest's head on the conductor) and the
 * mix-up changed whenever the draw order did. CharacterBatch now gives every part its own copy of its vertices, each
 * vertex carrying its instance number (`aNxInst`), and the vertex shader reads that instance's matrix from a float
 * texture: no draw id, no integer texture, no multi-draw, one draw per material as before. Three's own batching code
 * (normals, world position, projection) runs on `batchingMatrix`, so only its two batching chunks are replaced.
 * The matrix's unused [0][3] carries the conductor's rim-light highlight.
 */
const PULL_DEFINES = { USE_BATCHING: '', NX_PULL: '' };
const PULL_VERTEX_PARS = /* glsl */ `
attribute float aNxInst;
uniform highp sampler2D uNxInstTex;
float nxInstHl;
mat4 nxInstMatrix(const in float instance) {
  int size = textureSize(uNxInstTex, 0).x;
  int j = int(instance + 0.5) * 4;
  int x = j % size;
  int y = j / size;
  mat4 m = mat4(
    texelFetch(uNxInstTex, ivec2(x, y), 0),
    texelFetch(uNxInstTex, ivec2(x + 1, y), 0),
    texelFetch(uNxInstTex, ivec2(x + 2, y), 0),
    texelFetch(uNxInstTex, ivec2(x + 3, y), 0));
  nxInstHl = m[0][3];
  m[0][3] = 0.0;
  return m;
}
`;

/** The texture of instance matrices a pull material reads (set by CharacterBatch). */
export function pullTexture(material: THREE.Material): { value: THREE.Texture | null } {
  const ud = material.userData as { nxInst?: { value: THREE.Texture | null } };
  return (ud.nxInst ??= { value: null });
}

function pullShader(material: THREE.Material, shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.uniforms.uNxInstTex = pullTexture(material);
  shader.vertexShader = shader.vertexShader
    .replace('#include <batching_pars_vertex>', PULL_VERTEX_PARS)
    .replace('#include <batching_vertex>', 'mat4 batchingMatrix = nxInstMatrix(aNxInst);');
}

/**
 * The CharacterBatch variant of a material: the same look, its matrices pulled per vertex (see PULL_DEFINES). Lit
 * materials are rebuilt from their recipe; the blob shadow's basic material is cloned.
 */
export function pullMaterial(base: THREE.Material): THREE.Material {
  const recipe = recipes.get(base);
  if (recipe) return build({ ...recipe, options: { ...recipe.options, pull: true, figure: base === MATERIALS.character } });
  const m = base.clone();
  m.defines = { ...(m.defines ?? {}), ...PULL_DEFINES };
  m.onBeforeCompile = (shader) => pullShader(m, shader);
  m.customProgramCacheKey = () => 'nx-pull-basic';
  return m;
}

/** Adds patterns, per-vertex surfaces, the baked light and glow to a physically based material. */
function patchLit(material: THREE.MeshStandardMaterial, options: LitOptions): void {
  const fixed = typeof options.surface === 'object' ? options.surface : SURFACES.matte;
  const fixedSurface = new THREE.Vector4(1 - fixed.roughness, fixed.metalness, fixed.glow ?? 0, 1 - (fixed.sheen ?? 0));
  const defines: Record<string, string | number> = {};
  if (options.surface === 'vertex') defines.NX_VERTEX_SURFACE = '';
  if (options.light) defines.NX_LIGHT = '';
  if (options.pull) Object.assign(defines, PULL_DEFINES);
  if (options.figure) defines.NX_FIGURE = '';
  material.defines = { ...(material.defines ?? {}), ...defines };
  shaded.add(material);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNxFixedSurface = { value: fixedSurface };
    Object.assign(shader.uniforms, LIGHT_UNIFORMS);
    const lite = liteShading;
    let vs = LIT_VERTEX_HEAD + shader.vertexShader;
    // The vertex lighting needs three's light uniforms and helpers, after <common> (PI, saturate).
    if (lite) vs = vs.replace('#include <common>', `#include <common>\n${LITE_VERTEX_HEAD}`);
    let fs = (lite ? LITE_FRAGMENT_HEAD : '') + LIT_FRAGMENT_HEAD + shader.fragmentShader;
    vs = vs.replace('#include <begin_vertex>', `#include <begin_vertex>\n${LIT_VERTEX_BODY}${lite ? LITE_VERTEX_BODY : ''}`);
    if (options.pattern) {
      vs = PATTERN_VERTEX_HEAD + vs.replace('#include <begin_vertex>', `#include <begin_vertex>\n${PATTERN_VERTEX_BODY}`);
      fs = PATTERN_FRAGMENT_HEAD + fs.replace('#include <color_fragment>', PATTERN_FRAGMENT_BODY);
    }
    fs = fs
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = max(1.0 - nxSurface().x, ${MIN_ROUGHNESS.toFixed(2)});`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = nxSurface().y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * nxSurface().z * uNxGlow;');
    if (lite) {
      fs = fs
        .replace('#include <lights_physical_fragment>', '')
        .replace('#include <lights_fragment_begin>', LITE_LIGHTS)
        .replace('#include <lights_fragment_maps>', '')
        .replace('#include <lights_fragment_end>', '');
    } else {
      fs = fs.replace('#include <lights_fragment_end>', LIT_LIGHTS);
    }
    shader.vertexShader = vs;
    shader.fragmentShader = fs;
    if (options.pull) pullShader(material, shader);
  };
  const key = `nx|${options.pattern ? 'p' : ''}|${options.surface === 'vertex' ? 'v' : 'f'}|${options.light ? 'l' : ''}|${options.pull ? 'pull' : ''}|${options.figure ? 'fig' : ''}`;
  material.customProgramCacheKey = () => `${key}|${liteShading ? 'lite' : 'pbr'}`;
}

let nightNow = 0;
const recipes = new Map<THREE.Material, Recipe>();

function build(recipe: Recipe): THREE.Material {
  const p = recipe.params;
  let material: THREE.MeshStandardMaterial;
  if (recipe.kind === 'lit') {
    material = new THREE.MeshStandardMaterial(p);
    patchLit(material, recipe.options);
  } else {
    // Lamp shades and bulbs: self-lit, so they read (and bloom) whatever the tier.
    material = new THREE.MeshStandardMaterial({ ...p, roughness: 0.6, metalness: 0 });
    patchLit(material, { surface: SURFACES.matte });
  }
  recipes.set(material, recipe);
  return material;
}

const lit = (params: THREE.MeshStandardMaterialParameters, options: LitOptions): THREE.Material => build({ kind: 'lit', params, options });

/**
 * Window panes, seen from outside (warm, framed, below the bloom threshold) or from inside (night glass):
 * unlit, a soft vertical gradient (brighter toward the sill, where the reading lamps are) and drawn curtain
 * edges, tinted per vertex (each class has its curtains). The outside and inside faces are separate quads
 * and carry their side in uv.y > 1 (inside) so one material draws both.
 */
function paneMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexColors: true,
    fog: true,
    clipping: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uGlow: { value: 0 },
      uNight: { value: 1 },
      uGlass: { value: new THREE.Color(VISUALS.night.window.nightGlass) },
      uDay: { value: new THREE.Color(PALETTE.windowDay) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vTint;
      #include <fog_pars_vertex>
      #include <clipping_planes_pars_vertex>
      void main() {
        vUv = uv;
        vTint = color;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uGlow;
      uniform float uNight;
      uniform vec3 uGlass;
      uniform vec3 uDay;
      varying vec2 vUv;
      varying vec3 vTint;
      #include <fog_pars_fragment>
      #include <clipping_planes_pars_fragment>
      void main() {
        #include <clipping_planes_fragment>
        bool inside = vUv.y > 1.0;
        vec2 p = vec2(vUv.x, fract(vUv.y));
        vec3 day = uDay * (0.82 + 0.18 * p.y);
        vec3 color;
        if (inside) {
          // Night glass from inside: deep blue, a faint cool sheen across the top, the curtains at the sides.
          float sheen = smoothstep(0.55, 1.0, p.y) * 0.16;
          color = mix(day, uGlass * (1.0 + sheen) + vec3(0.04, 0.05, 0.09) * sheen, uNight);
        } else {
          // Lamplit from inside: warm, brightest low (the lamps), a little cooler near the top.
          vec3 warm = mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.8, 0.52), p.y);
          float body = 0.72 + 0.28 * (1.0 - p.y);
          color = mix(day, warm * body * uGlow, uNight);
        }
        // Curtains drawn at both sides (tinted per class), with a soft fold.
        float edge = min(p.x, 1.0 - p.x);
        float curtain = 1.0 - smoothstep(0.1, 0.16, edge);
        float fold = 0.85 + 0.15 * sin(p.x * 60.0);
        vec3 cloth = vTint * fold * mix(0.95, inside ? 0.55 : 0.75 * uGlow, uNight);
        color = mix(color, cloth, curtain * step(0.01, length(vTint - vec3(1.0))));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}

/**
 * Shared materials. Static geometry is merged and vertex-coloured, with painted patterns, per-part surfaces
 * (brass, varnish, velvet) and the baked light. Every quality tier uses these same materials, so the game
 * looks the same everywhere; tiers only change resolution and effects.
 */
/**
 * A soft glow that can only ever add light (session 24, owner: lamps drew as dark squares on a phone). The
 * texture is opaque: white in the middle fading to pure black at the edges, and the blend is ONE + ONE, so
 * whatever a device does with alpha, the black corners add nothing. Not tone-mapped and no fog, so black stays
 * black (the night grade lifts the shadows: a tone-mapped black corner would add a faint blue square).
 * `radial` draws the canvas: centre (cx, cy), inner and outer radius, and up to three stops of brightness.
 */
const glowTextures = new Map<string, THREE.CanvasTexture>();
export function glowTexture(width: number, height: number, cx: number, cy: number, r0: number, r1: number, stops: [number, number][]): THREE.CanvasTexture {
  const key = `${width}x${height}:${cx},${cy}:${r0},${r1}:${stops.join(';')}`;
  const cached = glowTextures.get(key);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  const g = ctx.createRadialGradient(cx, cy, r0, cx, cy, r1);
  for (const [at, v] of stops) {
    const b = Math.round(255 * v);
    g.addColorStop(at, `rgb(${b},${b},${b})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  const t = new THREE.CanvasTexture(c);
  // Read as plain numbers: the stops are linear brightness (times `color`, which carries the hue).
  t.colorSpace = THREE.NoColorSpace;
  glowTextures.set(key, t);
  return t;
}

/**
 * Whether the frame is drawn straight to the screen (Low and Medium: no post-processing). There each material's colour is
 * gamma-encoded before it is added, so an added glow's faint tail is lifted into a wide wash that ends in a visible ring
 * where its 8-bit gradient reaches zero; glows read their gradient as sRGB there (see `PlatformView`). Set by `Stage`.
 */
export const GLOW_OUTPUT = { direct: false };

/** Blending settings for `glowTexture` glows: added as they are (brightness through `color`, not opacity). */
export const ADD_GLOW = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendEquation: THREE.AddEquation,
  toneMapped: false,
  fog: false,
} as const;

export const MATERIALS = {
  /** The train, platform and props. */
  solid: lit({ vertexColors: true }, { pattern: true, surface: 'vertex', light: true }),
  /** The train's paint job (body and trim): enamel, tinted by the livery colour. */
  livery: lit({ vertexColors: true, color: '#9A7462' }, { surface: SURFACES.paint, light: true }),
  liveryTrim: lit({ vertexColors: true, color: '#7A6D66' }, { surface: SURFACES.paint, light: true }),
  /** Everything outside the train: moonlit, and warmed by the train's window spill where it passes. */
  scenery: lit({ vertexColors: true }, { pattern: true, surface: 'vertex', light: true }),
  /** The ground's own texture is painted by Scenery. */
  ground: lit({}, { surface: SURFACES.stone, light: true }),
  /** Interior floors. */
  floor: lit({ vertexColors: true }, { pattern: true, surface: 'vertex', light: true }),
  // Both faces of the thin panes block the moon in the shadow pass (each pane is a single quad).
  windows: Object.assign(paneMaterial(), { shadowSide: THREE.DoubleSide }) as THREE.Material,
  /** Lamp shades and bulbs: lit from within at night. */
  lamps: build({ kind: 'glow', params: { vertexColors: true, emissive: new THREE.Color('#FFD68A'), emissiveIntensity: 0.05 }, options: {} }),
  lamp: new THREE.MeshBasicMaterial({ color: PALETTE.lampGlow }) as THREE.Material,
  character: lit({ vertexColors: true }, { surface: 'vertex', light: true }),
  shadow: new THREE.MeshBasicMaterial({ color: '#1A1420', transparent: true, opacity: 0.24, depthWrite: false }) as THREE.Material,
  lockedOverlay: new THREE.MeshBasicMaterial({ color: '#3C4A63', transparent: true, opacity: 0.32, depthWrite: false }) as THREE.Material,
};

/** Extra lit materials made at runtime (per-class liveries). */
const extras = new Map<string, THREE.Material>();

/** A lit material made once per key (per-class liveries). */
export function litMaterial(key: string, params: THREE.MeshStandardMaterialParameters, options: LitOptions): THREE.Material {
  let m = extras.get(key);
  if (!m) {
    m = lit(params, options);
    extras.set(key, m);
  }
  return m;
}

/**
 * 0 = day, 1 = full night. Lights do the staging (moon, baked lamplight); this sets what glows: windows, lamp
 * shades and any self-lit part.
 */
export function setNightAmount(amount: number): void {
  nightNow = amount;
  applyNight();
}

function applyNight(): void {
  const n = nightNow;
  const night = VISUALS.night;
  const pane = MATERIALS.windows as THREE.ShaderMaterial;
  pane.uniforms.uGlow.value = night.window.glow;
  pane.uniforms.uNight.value = n;
  (MATERIALS.lamps as THREE.MeshStandardMaterial).emissiveIntensity = 0.08 + night.lampGlow * n;
  LIGHT_UNIFORMS.uNxGlow.value = n * 2.5;
  LIGHT_UNIFORMS.uNxLightOn.value = 0.25 + 0.75 * n;
}

/** Soft round contact shadow under characters (the sun shadow does the rest). */
export const SHADOW_GEOMETRY = new THREE.CircleGeometry(0.3, 20).rotateX(-Math.PI / 2);

/**
 * The ring round a job's badge as the job is done (session 27): the badge's own sprite shader with one step added, a
 * sweep from the top, clockwise, as far as `fill` (green), the rest a faint dark track. `map` is the ring's shape (a white
 * annulus on the badge's canvas). One program for every badge; each material keeps its own `fill`.
 */
export function createFillMaterial(map: THREE.Texture): THREE.SpriteMaterial {
  const material = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false });
  const fill = { value: 0 };
  material.userData.fill = fill;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFill = fill;
    shader.uniforms.uFillColor = { value: FILL_COLOR };
    shader.uniforms.uTrackColor = { value: FILL_TRACK };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float uFill;\nuniform vec3 uFillColor;\nuniform vec3 uTrackColor;\nvoid main() {')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          // The badge's disc is centred at (64, 56) on its 128-pixel canvas (sprites.ts, JOB_BADGE_*).
          vec2 d = vMapUv - vec2(0.5, 0.5625);
          float a = fract(atan(d.x, d.y) / (2.0 * PI) + 1.0);
          float on = step(a, uFill) * step(0.001, uFill);
          diffuseColor.rgb = mix(uTrackColor, uFillColor, on);
          diffuseColor.a *= mix(0.4, 1.0, on);
        }`,
      );
  };
  material.customProgramCacheKey = () => 'nx-job-fill';
  return material;
}

/** The job ring's fresh green (the same green as a tile filling) and its dark track. */
const FILL_COLOR = new THREE.Color('#62CC5A');
const FILL_TRACK = new THREE.Color('#2A2433');

/** Repaints the locomotive and rear deck (livery parts are white in geometry and take the material colour). */
export function setLivery(body: string, trim: string): void {
  (MATERIALS.livery as THREE.MeshStandardMaterial).color.set(body);
  (MATERIALS.liveryTrim as THREE.MeshStandardMaterial).color.set(trim);
}

/**
 * The refurbishment wipe shows the new carriage on one side of a moving line and the old one on the other:
 * clones of the train's materials that keep only one side of a plane. The clones live for the whole game and
 * are compiled at start-up (see Stage.warmUp): a clone made per wipe and thrown away after compiled fresh
 * shaders every time, a stall of a few hundred milliseconds on a phone at the best moment of the game.
 */
export interface ClipSide {
  readonly plane: THREE.Plane;
  readonly map: Map<THREE.Material, THREE.Material>;
}

const CLIP_BASE = (): THREE.Material[] => [MATERIALS.solid, MATERIALS.floor, MATERIALS.livery, MATERIALS.liveryTrim, MATERIALS.windows, MATERIALS.lamps, MATERIALS.lockedOverlay];
/** One pair of sides per wipe running at once (two refits bought back to back each get their own line). */
const clipSlots: Record<'front' | 'back', ClipSide>[] = [];

/** The clipped clones for one side of a wipe (`extra`: per-class liveries, cloned once each). */
export function clipSide(side: 'front' | 'back', extra: THREE.Material[] = [], slot = 0): ClipSide {
  while (clipSlots.length <= slot) {
    clipSlots.push({
      front: { plane: new THREE.Plane(new THREE.Vector3(0, 0, -1), 0), map: new Map() },
      back: { plane: new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), map: new Map() },
    });
  }
  const s = clipSlots[slot][side];
  for (const source of [...CLIP_BASE(), ...extra]) {
    if (s.map.has(source)) continue;
    const clone = source.clone();
    const recipe = recipes.get(source);
    if (recipe) patchLit(clone as THREE.MeshStandardMaterial, recipe.kind === 'glow' ? { surface: SURFACES.matte } : recipe.options);
    else if ((source as THREE.ShaderMaterial).isShaderMaterial) (clone as THREE.ShaderMaterial).uniforms = (source as THREE.ShaderMaterial).uniforms;
    clone.clippingPlanes = [s.plane];
    s.map.set(source, clone);
  }
  return s;
}

/** The first wipe's clipped clones (both sides), for compiling up front (later slots share their shaders). */
export function clippedClones(): THREE.Material[] {
  return [...clipSide('front').map.values(), ...clipSide('back').map.values()];
}

/** Swaps every mesh under `root` onto its clipped clone (or back, with `restore`). */
export function swapMaterials(root: THREE.Object3D, map: Map<THREE.Material, THREE.Material>, restore = false): void {
  const reverse = restore ? new Map([...map].map(([a, b]) => [b, a] as const)) : map;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    // A list (a venue's seats, drawn in runs) swaps each of its materials.
    if (Array.isArray(mesh.material)) {
      if (mesh.material.some((m) => reverse.has(m))) mesh.material = mesh.material.map((m) => reverse.get(m) ?? m);
      return;
    }
    const next = reverse.get(mesh.material);
    if (next) mesh.material = next;
  });
}

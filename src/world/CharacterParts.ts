import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { weldVertices as mergeVertices } from './weld';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GeoBuilder, type PartStyle } from './geo';
import { modelEntry, type ModelId, type Recolor } from './models/library';

/**
 * The people's art direction (session 30, owner: "the player model and NPC models… have no proper form and actual art
 * direction", with reference sheets of soft toy-like figures). Every person is built from the same few rounded forms:
 *
 * - a big, softly squared head (a superellipsoid, not a ball) with ears, two small dark oval eyes set wide, a button
 *   nose and a small red mouth; no blush, no outline;
 * - hair as one chunky cap that grows out of the skull (one deformed shell per hairdo, so the hairline is a clean line
 *   where the shell meets the head and nothing floats);
 * - a short tee or shirt torso (a lathe, so it is round and soft), short puffed sleeves or long ones, a long coat or a
 *   dress where the type calls for it;
 * - thin arms ending in round mitten hands, legs in trousers or bare under a skirt with a sock, and chunky sneakers
 *   with a pale sole.
 *
 * Proportions follow the references: the head is about a third of the height, the legs a little longer than the
 * torso, the hands reach the top of the thigh. Everything is smooth-shaded vertex colour on the shared character
 * material, so a crowd stays one draw (CharacterBatch).
 */

export const HIP_Y = 0.42;
export const SHOULDER_Y = 0.75;
export const SHOULDER_X = 0.158;
export const HEAD_Y = 1.0;
/** Head half-sizes (width, height, depth) and the squareness of its superellipsoid (2 is a ball). */
export const HEAD = { a: 0.205, b: 0.198, c: 0.19, n: 2.6 };
export const HEAD_TOP = HEAD_Y + HEAD.b;
/** The torso is a lathe squashed front to back by this much. */
export const TORSO_DEPTH = 0.8;
/** Where the hand ends, below the shoulder pivot (arm length). */
export const HAND_Y = -0.335;
/** The leg's length below the hip pivot, to the sole. */
export const LEG_LENGTH = HIP_Y;
/**
 * Character pass 2 (owner, 26 Nov: "far better character models with better limbs and animations"): arms bend at the
 * elbow and legs at the knee. The elbow sits this far below the shoulder pivot, the knee this far below the hip pivot.
 */
export const ELBOW_Y = -0.165;
export const KNEE_Y = -0.205;
/** The neck pivot: the head turns and nods about it (it is its own part since pass 2). */
export const NECK_Y = 0.835;

import type { HairStyle, Outfit } from '../config/crowd';
export type { HairStyle, Outfit };

const SOFT: PartStyle = { shade: 0.88 };
const FLAT: PartStyle = { shade: 1 };
const EYE = '#1F2B57';
const LIPS = '#C24E56';
const SOLE = '#F2EEE6';

/** A colour a little darker (a neckline, a seam). */
function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex).multiplyScalar(k);
  return `#${c.getHexString()}`;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Radial distance to the head's surface along a unit direction. */
function headRadius(ux: number, uy: number, uz: number): number {
  const { a, b, c, n } = HEAD;
  const k = Math.abs(ux / a) ** n + Math.abs(uy / b) ** n + Math.abs(uz / c) ** n;
  return k > 0 ? k ** (-1 / n) : 0;
}

/** The z of the face's surface at (x, y) (head space, y measured from the head's centre). */
export function faceZ(x: number, y: number): number {
  const { a, b, c, n } = HEAD;
  const k = 1 - Math.abs(x / a) ** n - Math.abs(y / b) ** n;
  return k > 0 ? c * k ** (1 / n) : 0;
}

/** A unit sphere with welded seams, so a deformed copy shades smoothly all round. */
function weldedSphere(widthSegments: number, heightSegments: number): THREE.BufferGeometry {
  const s = new THREE.SphereGeometry(1, widthSegments, heightSegments);
  s.deleteAttribute('uv');
  s.deleteAttribute('normal');
  const g = mergeVertices(s, 1e-5);
  s.dispose();
  return g;
}

/** A sphere pushed onto `radius(ux, uy, uz)`, normals smoothed after. */
function deformed(widthSegments: number, heightSegments: number, radius: (ux: number, uy: number, uz: number) => number): THREE.BufferGeometry {
  const g = weldedSphere(widthSegments, heightSegments);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const r = radius(x, y, z);
    p.setXYZ(i, x * r, y * r, z * r);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * How much hair covers the skull in a direction (0 bare, 1 full), and how far it stands off it. The shell is drawn a
 * little inside the skull where it is bare, so it disappears under the skin with a clean hairline.
 */
function hairCover(style: HairStyle, ux: number, uy: number, uz: number): number {
  const side = Math.abs(ux);
  switch (style) {
    case 'bald': {
      // A horseshoe of hair round the back and over the ears, the crown bare.
      const band = smoothstep(-0.55, -0.42, uy) * (1 - smoothstep(0.12, 0.26, uy));
      return band * (1 - smoothstep(0.05, 0.3, uz));
    }
    case 'bob':
    case 'long': {
      // To the jaw at the sides and back, a straight fringe over the forehead; the face stays open.
      // The face stays open out past the eyes and the temples: the hair falls beside it, never across a cheek.
      const face = smoothstep(0.18, 0.48, uz) * (1 - smoothstep(0.68, 0.86, side));
      // The fringe ends in locks: its edge dips into points across the forehead (owner, 30 Nov: "high quality hair").
      const line = -0.62 + (0.48 + 0.62) * face;
      return smoothstep(line - 0.06, line + 0.04, uy);
    }
    default: {
      // Short hair: down to the nape at the back, above the ears at the sides, a hairline high on the forehead.
      const back = smoothstep(-0.65, 0.05, uz);
      let line = -0.55 + (0.12 + 0.55) * back;
      const front = smoothstep(0.22, 0.72, uz);
      let fringe = style === 'side' ? 0.46 - 0.2 * smoothstep(-0.3, 0.6, ux) : style === 'bun' ? 0.36 : 0.44 - 0.06 * side;
      if (style === 'curly') fringe = 0.4;
      line += (fringe - line) * front;
      return smoothstep(line - 0.05, line + 0.05, uy);
    }
  }
}

/**
 * The locks of a hairdo, combed from the crown down (owner, 30 Nov: "the hair… super bad and very very low res"): a
 * ridge (1) or a groove (0) in a direction, running along the meridians and waving a little, so the hair reads as
 * clumps of strands rather than a cap. Near the crown, where they meet, they fade into a whorl.
 */
function hairLocks(style: HairStyle, ux: number, uy: number, uz: number): number {
  if (style === 'curly') {
    // Curls: round knots all over, each one its own bump.
    const k = Math.sin(ux * 15 + 0.4) * Math.sin(uy * 13 + 1.1) * Math.sin(uz * 14 + 2.3) + 0.45 * Math.sin(ux * 23 + uz * 19);
    return Math.max(0, Math.min(1, 0.5 + 0.6 * k));
  }
  const phi = Math.atan2(ux, uz);
  const long = style === 'bob' || style === 'long';
  const count = long ? 15 : style === 'bald' ? 10 : 12;
  // Side-parted hair is combed away from its parting; the rest straight back from the crown.
  const comb = style === 'side' ? 0.7 * Math.sin(phi + 0.9) : 0;
  const wave = 0.45 * Math.sin(uy * 6.2 + phi * 2.1) + comb;
  const ridge = 0.5 + 0.5 * Math.cos(phi * count + wave);
  // Finer strands inside each lock, so it reads as combed hair rather than a moulded cap.
  const fine = 0.5 + 0.5 * Math.cos(phi * count * 4 + wave * 3 + 1.3);
  const crown = 1 - smoothstep(0.78, 0.97, uy);
  return 0.5 + (ridge * 0.55 + fine * 0.45 - 0.5) * crown;
}

/** The parting of side-parted hair: 1 on the line (a little to the figure's right, over the top), 0 off it. */
function parting(style: HairStyle, ux: number, uy: number, uz: number): number {
  if (style !== 'side') return 0;
  return (1 - smoothstep(0.015, 0.05, Math.abs(ux + 0.32))) * smoothstep(0.3, 0.45, uy) * smoothstep(-0.55, -0.2, uz);
}

/**
 * The hair's colour at a direction, as a factor on its own colour: deep in the grooves, light on the ridges, a band of
 * sheen across the crown where the light catches the locks, darker underneath at the nape.
 */
function hairTint(style: HairStyle, ux: number, uy: number, uz: number): number {
  const lock = hairLocks(style, ux, uy, uz);
  let k = 0.77 + 0.3 * lock;
  // The sheen: a ring round the upper head, brightest on the ridges and toward the camera's side (front and up).
  const band = Math.exp(-(((uy - 0.5) / 0.17) ** 2)) * (0.55 + 0.45 * smoothstep(-0.6, 0.5, uz));
  k += band * lock * lock * (style === 'curly' ? 0.22 : 0.34);
  k *= 1 - 0.16 * smoothstep(-0.05, -0.55, uy);
  k *= 1 - 0.45 * parting(style, ux, uy, uz);
  return k;
}

function hairThickness(style: HairStyle, ux: number, uy: number, uz: number): number {
  return hairBulk(style, ux, uy, uz) + (hairLocks(style, ux, uy, uz) - 0.5) * (style === 'curly' ? 0.05 : 0.018) - parting(style, ux, uy, uz) * 0.03;
}

function hairBulk(style: HairStyle, _ux: number, uy: number, uz: number): number {
  const top = Math.max(0, uy);
  switch (style) {
    case 'bald':
      return 0.07;
    case 'curly':
      // Lumpy curls all over.
      return 0.12 + top * 0.06;
    case 'quiff':
      // A swept-up wave over the forehead.
      return 0.1 + top * 0.06 + 0.12 * smoothstep(0.1, 0.7, uz) * smoothstep(0.35, 0.8, uy);
    case 'bob':
    case 'long':
      return 0.1 + top * 0.06 + 0.04 * smoothstep(0.0, -0.5, uy);
    default:
      return 0.09 + top * 0.07;
  }
}

const headCache = new Map<string, { hair: THREE.BufferGeometry; skin: THREE.BufferGeometry }>();

/** The head's mesh: columns round the vertical, rows down each meridian. */
const HEAD_COLUMNS = 40;
const HAIR_ROWS = 12;
const SKIN_ROWS = 16;
/** The hair stands this far off the skull at its edge (a share of the skull's radius): a sculpted lip, not a stain. */
const HAIR_LIP = 0.028;
/** Over this many radians above its edge the hair rises from the lip to its full thickness. */
const HAIR_RISE = 0.3;

function direction(theta: number, phi: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(Math.sin(theta) * Math.sin(phi), Math.cos(theta), Math.sin(theta) * Math.cos(phi));
}

const dirScratch = new THREE.Vector3();
/** The polar angle where the hair ends on a meridian (searched down from the crown, where every hairdo but the bald one covers). */
function hairEdge(style: HairStyle, phi: number): number {
  const covered = (theta: number): boolean => {
    const d = direction(theta, phi, dirScratch);
    return hairCover(style, d.x, d.y, d.z) >= 0.5;
  };
  let lo = 0.02;
  let hi = lo;
  while (hi < Math.PI - 0.05 && covered(hi)) hi += 0.04;
  lo = Math.max(0.02, hi - 0.04);
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (covered(mid)) lo = mid; else hi = mid;
  }
  // A hairline is never ruled: it wanders a little round the head.
  return (lo + hi) / 2 + 0.035 * Math.sin(phi * 5 + 0.7) + 0.02 * Math.sin(phi * 9 + 2.1);
}

/** A grid between two polar angles per column (rows inclusive), pushed out by `radius`; the pole and the seam welded. */
function band(theta0: (phi: number) => number, theta1: (phi: number) => number, rows: number, radius: (theta: number, phi: number, edge: number) => number, edgeOf: (phi: number) => number): THREE.BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  const d = new THREE.Vector3();
  for (let j = 0; j <= HEAD_COLUMNS; j++) {
    const phi = (j / HEAD_COLUMNS) * Math.PI * 2 - Math.PI;
    const a = theta0(phi);
    const b = theta1(phi);
    const edge = edgeOf(phi);
    for (let i = 0; i <= rows; i++) {
      const theta = a + ((b - a) * i) / rows;
      direction(theta, phi, d);
      const r = radius(theta, phi, edge);
      positions.push(d.x * r, d.y * r, d.z * r);
    }
  }
  for (let j = 0; j < HEAD_COLUMNS; j++) {
    for (let i = 0; i < rows; i++) {
      const p = j * (rows + 1) + i;
      const q = (j + 1) * (rows + 1) + i;
      // Wound so the faces look outward (columns run +x across the front, rows down it).
      index.push(p, p + 1, q, p + 1, q + 1, q);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  const welded = mergeVertices(g, 1e-6);
  g.dispose();
  welded.computeVertexNormals();
  return welded;
}

/**
 * Owner, 30 Nov ("the hair… super bad and very very low res… PS2"): the hair is sculpted. The head is built in two
 * parts that meet on a row of the mesh laid exactly along the hairline, so the line is crisp at any distance (painted
 * across a grid it broke into stair steps), with the hair standing off the skull in a small lip there and rising into
 * its locks above it. Session 32's one-mesh rule holds: both parts share their edge row, nothing crosses anything.
 */
function headWithHair(style: HairStyle, hatted: boolean): { hair: THREE.BufferGeometry; skin: THREE.BufferGeometry } {
  const key = `${style}:${hatted}`;
  let g = headCache.get(key);
  if (!g) {
    const edges = new Map<number, number>();
    const edgeOf = (phi: number): number => {
      let e = edges.get(phi);
      if (e === undefined) { e = hairEdge(style, phi); edges.set(phi, e); }
      return e;
    };
    const skull = (theta: number, phi: number): number => {
      const d = direction(theta, phi, dirScratch);
      return headRadius(d.x, d.y, d.z);
    };
    const hair = band(() => 0, edgeOf, HAIR_ROWS, (theta, phi, edge) => {
      const d = direction(theta, phi, dirScratch);
      const full = hatted ? 0.03 + hairBulk(style, d.x, d.y, d.z) * 0.12 : hairThickness(style, d.x, d.y, d.z);
      const rise = smoothstep(0, HAIR_RISE, edge - theta);
      return skull(theta, phi) * (1 + HAIR_LIP + (full - HAIR_LIP) * rise);
    }, edgeOf);
    // The lip: from the hair's edge straight in to the skull, in the hair's colour.
    const lip = band(edgeOf, (phi) => edgeOf(phi) + 1e-4, 1, (theta, phi, edge) => skull(theta, phi) * (theta <= edge ? 1 + HAIR_LIP : 1), edgeOf);
    const skin = band((phi) => edgeOf(phi) + 1e-4, () => Math.PI, SKIN_ROWS, (theta, phi) => skull(theta, phi), edgeOf);
    // Welded into one surface (no hairline crack can catch the light), shaded smooth round the lip.
    const joined = mergeGeometries([hair, lip]);
    hair.dispose();
    lip.dispose();
    joined.deleteAttribute('normal');
    const merged = mergeVertices(joined, 1e-6);
    joined.dispose();
    merged.computeVertexNormals();
    g = { hair: merged, skin };
    headCache.set(key, g);
  }
  return { hair: g.hair.clone(), skin: g.skin.clone() };
}

/** The bald hairdo: a horseshoe of hair round the back, painted on the skull (it has no single edge to build along). */
function baldHead(): THREE.BufferGeometry {
  return deformed(40, 30, (ux, uy, uz) => headRadius(ux, uy, uz) * (1 + smoothstep(0.15, 0.85, hairCover('bald', ux, uy, uz)) * 0.07));
}

/** How much a point on the head (head space) is hair rather than skin, for the bald horseshoe. */
function hairWeight(style: HairStyle, x: number, y: number, z: number): number {
  const len = Math.hypot(x, y, z) || 1;
  return smoothstep(0.3, 0.7, hairCover(style, x / len, y / len, z / len));
}

/** The curtain of long hair's locks round the back (phi from the front, through the back). */
const CURTAIN = { from: Math.PI * 0.72, to: Math.PI * 1.28, locks: 11, top: -0.02, bottom: -0.33 };

function curtainLock(phi: number, y: number): number {
  return 0.5 + 0.5 * Math.cos((phi - CURTAIN.from) * (CURTAIN.locks * 2 * Math.PI) / (CURTAIN.to - CURTAIN.from) + Math.sin(y * 9) * 0.5);
}

let curtainCache: THREE.BufferGeometry | null = null;
function curtainGeometry(): THREE.BufferGeometry {
  if (!curtainCache) {
    const { top, bottom } = CURTAIN;
    // A thin closed loop in profile: down the outside, round the ends, up the inside.
    const profile: THREE.Vector2[] = [];
    const rows = 9;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const y = top + (bottom - top) * t;
      profile.push(new THREE.Vector2(0.212 - 0.03 * t * t, y));
    }
    profile.push(new THREE.Vector2(0.162, bottom + 0.012));
    for (let i = rows; i >= 0; i--) {
      const t = i / rows;
      profile.push(new THREE.Vector2(0.17 - 0.02 * t * t, top + (bottom - top) * t + 0.01));
    }
    const g = new THREE.LatheGeometry(profile, 30, CURTAIN.from, CURTAIN.to - CURTAIN.from);
    g.deleteAttribute('uv');
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const r = Math.hypot(x, z) || 1;
      const phi = Math.atan2(x, z) < 0 ? Math.atan2(x, z) + Math.PI * 2 : Math.atan2(x, z);
      // Each lock bulges, and its tip curls a little shorter or longer than the next.
      const lock = curtainLock(phi, y);
      const k = (r + (lock - 0.5) * 0.022) / r;
      const tip = y < bottom + 0.05 ? (lock - 0.5) * 0.05 : 0;
      p.setXYZ(i, x * k, y + tip, z * k);
    }
    g.computeVertexNormals();
    curtainCache = g;
  }
  return curtainCache.clone();
}

function curtainTint(x: number, y: number, z: number): number {
  let phi = Math.atan2(x, z);
  if (phi < 0) phi += Math.PI * 2;
  const lock = curtainLock(phi, y);
  const sheen = Math.exp(-(((y + 0.09) / 0.06) ** 2));
  return (0.72 + 0.34 * lock + sheen * lock * 0.25) * (1 - 0.18 * smoothstep(-0.12, -0.3, y));
}

let bunCache: THREE.BufferGeometry | null = null;
function bunGeometry(): THREE.BufferGeometry {
  if (!bunCache) {
    bunCache = deformed(18, 14, (ux, uy, uz) => 1 + 0.07 * (bunSpiral(ux, uy, uz) - 0.5));
    bunCache.scale(0.088, 0.08, 0.088);
  }
  return bunCache.clone();
}

function bunSpiral(ux: number, uy: number, uz: number): number {
  return 0.5 + 0.5 * Math.cos(Math.atan2(ux, uy) * 5 + uz * 7);
}

function bunTint(x: number, y: number, z: number): number {
  const len = Math.hypot(x, y, z) || 1;
  return 0.72 + 0.4 * bunSpiral(x / len, y / len, z / len);
}

/** A lathe round the y axis from [radius, height] pairs, its seam at the back, squashed front to back. */
function lathe(profile: [number, number][], segments = 24, depth = TORSO_DEPTH): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments, Math.PI, Math.PI * 2);
  g.scale(1, 1, depth);
  g.deleteAttribute('uv');
  return g;
}

/**
 * Cloth relief (owner, 30 Nov: "better detailed clothes, that aren't as one-dimensional"): how far the cloth sinks
 * at a point (metres, never outward on the body, so nothing new can clip), by the angle round the body (0 the front,
 * ±π/2 the sides) and the height.
 */
type Folds = (phi: number, y: number) => number;

/** A profile with points added every `step` along it, so folds and creases have vertices to live on. */
function resample(profile: [number, number][], step: number, within?: [number, number]): [number, number][] {
  const out: [number, number][] = [profile[0]];
  for (let i = 1; i < profile.length; i++) {
    const [r0, y0] = profile[i - 1];
    const [r1, y1] = profile[i];
    // An end cap (a segment to the axis) stays one span: the folds never reach it.
    if (r0 === 0 || r1 === 0) { out.push(profile[i]); continue; }
    const at = (t: number): [number, number] => [r0 + (r1 - r0) * t, y0 + (y1 - y0) * t];
    // Only the part of the segment inside `within` (where the folds are) gets the extra rows.
    let t0 = 0;
    let t1 = 1;
    if (within && y1 !== y0) {
      const ta = (within[0] - y0) / (y1 - y0);
      const tb = (within[1] - y0) / (y1 - y0);
      t0 = Math.max(0, Math.min(ta, tb));
      t1 = Math.min(1, Math.max(ta, tb));
    }
    if (t1 <= t0) { out.push(profile[i]); continue; }
    if (t0 > 0) out.push(at(t0));
    const n = Math.max(1, Math.ceil((Math.hypot(r1 - r0, y1 - y0) * (t1 - t0)) / step));
    for (let k = 1; k <= n; k++) out.push(at(t0 + ((t1 - t0) * k) / n));
    if (t1 < 1) out.push(profile[i]);
  }
  return out;
}

/** The angle round a lathe's axis at a point of it (0 toward +z, the front), undoing its squash. */
function angleOf(x: number, z: number, depth: number): number {
  return Math.atan2(x, z / depth);
}

/** A lathe of cloth: finer rows, sunk by `folds` along each point's way to the axis. */
function clothLathe(profile: [number, number][], folds: Folds, segments = 32, depth = TORSO_DEPTH, step = 0.012, within?: [number, number]): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(resample(profile, step, within).map(([r, y]) => new THREE.Vector2(r, y)), segments, Math.PI, Math.PI * 2);
  g.deleteAttribute('uv');
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 1e-5) continue;
    const k = Math.max(0, r + Math.min(0, folds(Math.atan2(x, z), y))) / r;
    p.setXYZ(i, x * k, y, z * k * depth);
  }
  const welded = mergeVertices(g, 1e-6);
  g.dispose();
  welded.computeVertexNormals();
  return welded;
}

/** The shade of cloth from its folds (deeper is darker) and its seams (`seams` a factor, 1 none). */
function clothShade(folds: Folds, seams: Folds, depth = TORSO_DEPTH, cx = 0, cy = 0, cz = 0): (x: number, y: number, z: number) => number {
  return (x, y, z) => {
    const phi = angleOf(x - cx, z - cz, depth);
    return (1 + Math.min(0, folds(phi, y - cy)) * 22) * seams(phi, y - cy);
  };
}

/** A soft groove: 1 on a line, falling off over `width`. */
function groove(d: number, width: number): number {
  return Math.exp(-((d / width) ** 2));
}

/** The distance in angle between two angles round the body. */
function angleGap(a: number, b: number): number {
  let d = Math.abs(a - b) % (Math.PI * 2);
  if (d > Math.PI) d = Math.PI * 2 - d;
  return d;
}

/**
 * A top's folds: soft ripples where it gathers over the belt, drag folds from under each arm toward the waist, a
 * little pull across the back of the shoulders.
 */
function topFolds(outfit: Outfit, gathered: boolean): Folds {
  const loose = outfit === 'tee' || outfit === 'shirt';
  return (phi, y) => {
    let d = 0;
    const a = Math.abs(phi);
    if (gathered) {
      const band = smoothstep(0.43, 0.46, y) * (1 - smoothstep(0.5, 0.56, y));
      d -= 0.0045 * band * (0.5 + 0.5 * Math.sin((y - 0.45) * 130 + 1.6 * Math.sin(phi * 3 + 0.4)));
    }
    // Drag folds: from the armpit (a ≈ 1.3 at the chest's top) toward the front of the waist.
    if (a < 1.75 && y > 0.47 && y < 0.74) {
      const u = (a - 0.55) / 0.85;
      const v = (y - 0.47) / 0.25;
      const fade = smoothstep(0.47, 0.53, y) * (1 - smoothstep(0.68, 0.74, y));
      for (const off of [0, 0.32]) d -= (loose ? 0.0034 : 0.0024) * fade * groove(u - v - off, 0.08);
    }
    // Under the shoulder blades.
    if (a > 2.3 && y > 0.62 && y < 0.76) d -= 0.0025 * groove(y - 0.69, 0.018) * smoothstep(2.3, 2.6, a);
    return d;
  };
}

/** Seams and stitching drawn in the cloth's own shade: the side seams, the shoulders', a jacket's front and back. */
function topSeams(outfit: Outfit): Folds {
  const tailored = outfit === 'jacket' || outfit === 'coat';
  return (phi, y) => {
    let k = 1;
    k *= 1 - 0.16 * groove(angleGap(phi, Math.PI / 2), 0.035);
    k *= 1 - 0.16 * groove(angleGap(phi, -Math.PI / 2), 0.035);
    if (y > 0.74) k *= 1 - 0.1 * groove(y - 0.77, 0.008);
    if (tailored) {
      k *= 1 - 0.18 * groove(angleGap(phi, Math.PI), 0.03);
      if (y < 0.78) k *= 1 - 0.22 * groove(angleGap(phi, 0), 0.022);
    }
    // A light along the top of the shoulders where the cloth is pulled smooth.
    k *= 1 + 0.06 * smoothstep(0.7, 0.79, y);
    return k;
  };
}

/** Pleats in a skirt: deeper toward the hem (they open as the cloth falls), each one a soft fold. */
function pleats(count: number, waist: number, hem: number, deep: number): Folds {
  return (phi, y) => -deep * smoothstep(waist, hem, y) * (0.5 + 0.5 * Math.cos(phi * count + 0.3));
}

/** A point on the torso's surface at a height, `x` across it, and the surface's turn there (for pockets and badges). */
function onTorso(profile: [number, number][], x: number, y: number): { z: number; turn: number } {
  const R = profileRadius(profile, y);
  const u = Math.min(0.95, Math.abs(x) / R);
  const z = R * TORSO_DEPTH * Math.sqrt(1 - u * u);
  const turn = Math.atan2(x / (R * R), z / (R * TORSO_DEPTH) ** 2);
  return { z, turn };
}

/** A patch pocket or a flap sewn flat on the front, a darker seam along its top. */
function patch(b: GeoBuilder, profile: [number, number][], color: string, x: number, y: number, w: number, h: number, flap: boolean): void {
  const { z, turn } = onTorso(profile, x, y);
  const t = flap ? 0.007 : 0.005;
  b.add(new RoundedBoxGeometry(w, h, t, 2, Math.min(0.006, t * 0.45)), shade(color, flap ? 0.94 : 0.97), x, y, z + t * 0.3, 0, turn, 0, SOFT);
  b.add(new THREE.BoxGeometry(w * 0.92, 0.0035, t * 0.6), shade(color, 0.78), x, y + h * 0.5 - (flap ? 0.003 : 0.008), z + t * 0.75, 0, turn, 0, FLAT);
}

export interface FigureSpec {
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  outfit: Outfit;
  top: string;
  /** A second colour for the top: stripes on a tee, the lapels and buttons of a jacket or coat. */
  trim?: string;
  stripes?: boolean;
  pants: string;
  belt?: boolean;
  fur?: string;
  moustache?: boolean;
  glasses?: boolean;
  /** A hat sits on the hair: the hair lies flat under it. */
  hatted?: boolean;
  /** An apron covers the front: nothing sewn on the chest that would poke through its bib. */
  apron?: boolean;
}

/** The torso's profile as [radius, height] pairs (a lathe squashed front to back by `TORSO_DEPTH`). */
export const CHEST: [number, number][] = [[0, 0.43], [0.138, 0.43], [0.15, 0.47], [0.155, 0.56], [0.153, 0.66], [0.148, 0.71], [0.132, 0.765], [0.098, 0.8], [0.06, 0.816], [0, 0.82]];
/** The trousers' seat. */
export const HIPS: [number, number][] = [[0, 0.35], [0.125, 0.35], [0.142, 0.39], [0.144, 0.44], [0, 0.46]];
/** What hangs below the waist, waist first: a dress to the knee, a gown to the ankle, a coat's tails to the knee. */
export const SKIRTS = {
  dress: [[0.15, 0.47], [0.17, 0.4], [0.2, 0.3], [0.215, 0.22]] as [number, number][],
  gown: [[0.15, 0.47], [0.17, 0.38], [0.2, 0.24], [0.228, 0.12]] as [number, number][],
  coat: [[0.16, 0.5], [0.165, 0.44], [0.178, 0.34], [0.19, 0.25]] as [number, number][],
};
/** The radius of a profile at a height (0 outside it), for placing things on the figure and for the clip test. */
export function profileRadius(profile: [number, number][], y: number): number {
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, y0] = profile[i];
    const [r1, y1] = profile[i + 1];
    if ((y - y0) * (y - y1) <= 0 && y0 !== y1) return r0 + ((y - y0) / (y1 - y0)) * (r1 - r0);
  }
  return 0;
}

/** The head, face and hair. */
export function addHead(b: GeoBuilder, f: FigureSpec): void {
  const hatted = f.hatted ?? false;
  if (f.hairStyle === 'bald') {
    b.add(baldHead(), f.skin, 0, HEAD_Y, 0, 0, 0, 0, { shade: 0.86 });
    b.blendLast(f.hair, (x, y, z) => hairWeight('bald', x, y - HEAD_Y, z));
  } else {
    const head = headWithHair(f.hairStyle, hatted);
    b.add(head.skin, f.skin, 0, HEAD_Y, 0, 0, 0, 0, { shade: 0.86 });
    b.add(head.hair, f.hair, 0, HEAD_Y, 0, 0, 0, 0, { shade: 0.9 });
    // Strands, the sheen and the parting (under a hat the hair lies flat: only its edge shows, in one tone).
    if (!hatted) {
      b.tintLast((x, y, z) => {
        const len = Math.hypot(x, y - HEAD_Y, z) || 1;
        return hairTint(f.hairStyle, x / len, (y - HEAD_Y) / len, z / len);
      });
    }
  }
  const open = f.hairStyle !== 'bob' && f.hairStyle !== 'long';
  if (open) {
    // Ears: round and a little forward of centre, so they read from the three-quarter view.
    for (const s of [-1, 1]) b.add(new THREE.SphereGeometry(0.05, 8, 6).scale(0.55, 1, 0.8), f.skin, s * 0.2, HEAD_Y - 0.02, 0.01, 0, 0, 0, SOFT);
  }
  if (f.hairStyle === 'bun') {
    // A twisted bun: strands spiralling into its middle.
    b.add(bunGeometry(), f.hair, 0, HEAD_Y + 0.15, -0.16, -0.5, 0, 0, { shade: 0.9 });
    b.tintLast((x, y, z) => bunTint(x, y - HEAD_Y - 0.15, z + 0.16));
  }
  if (f.hairStyle === 'long') {
    // Long hair falls down the back in locks, a curtain of strands rather than a block.
    b.add(curtainGeometry(), f.hair, 0, HEAD_Y, -0.005, 0, 0, 0, { shade: 0.86 });
    b.tintLast((x, y, z) => curtainTint(x, y - HEAD_Y, z + 0.005));
  }

  // The face: small dark ovals for eyes set wide and low, a button nose, a small red mouth.
  for (const x of [-0.078, 0.078]) {
    b.add(new THREE.SphereGeometry(0.024, 8, 6).scale(0.78, 1.3, 0.45), EYE, x, HEAD_Y - 0.005, faceZ(x, -0.005) - 0.002, 0, 0, 0, FLAT);
    // A tiny catchlight, up and to the side, which gives the toy face its life.
    b.add(new THREE.SphereGeometry(0.007, 6, 4), '#FFFFFF', x + 0.006, HEAD_Y + 0.008, faceZ(x, 0.008) + 0.006, 0, 0, 0, FLAT);
  }
  // Session 67 (classic figures, finer details): soft brows above the eyes, which give the face its expression.
  for (const x of [-0.078, 0.078]) {
    b.add(new THREE.CapsuleGeometry(0.0075, 0.03, 3, 6).rotateZ(Math.PI / 2 + Math.sign(x) * 0.12), shade(f.hair, 0.7), x * 1.02, HEAD_Y + 0.05, faceZ(x, 0.05) - 0.001, 0, 0, 0, FLAT);
  }
  b.add(new THREE.SphereGeometry(0.03, 8, 6).scale(1, 0.9, 0.8), f.skin, 0, HEAD_Y - 0.055, faceZ(0, -0.055) + 0.008, 0, 0, 0, { shade: 0.94 });
  b.add(new THREE.SphereGeometry(0.03, 10, 6).scale(0.85, 0.42, 0.4), LIPS, 0, HEAD_Y - 0.112, faceZ(0, -0.112) - 0.002, 0, 0, 0, FLAT);
  if (f.moustache) {
    for (const s of [-1, 1]) b.add(new THREE.SphereGeometry(0.04, 10, 6).scale(1.25, 0.5, 0.6), f.hair, s * 0.04, HEAD_Y - 0.083, faceZ(0, -0.083) + 0.004, 0, 0, s * -0.3, FLAT);
  }
  if (f.glasses) {
    for (const x of [-0.078, 0.078]) b.add(new THREE.TorusGeometry(0.044, 0.008, 6, 16), '#2B2733', x, HEAD_Y - 0.005, faceZ(x, -0.005) + 0.012, 0, 0, 0, FLAT);
    b.box(0, HEAD_Y + 0.005, faceZ(0, 0.005) + 0.012, 0.07, 0.01, 0.01, '#2B2733', 0, FLAT);
  }
}

/** The torso, its hem, and whatever covers the hips (trousers, a skirt, a coat's tails). */
export function addTorso(b: GeoBuilder, f: FigureSpec, seated = false): void {
  // Session 32: rounder, fuller shoulders that meet the sleeves (they used to fall away under them, leaving a notch).
  const chest = CHEST;
  if (f.stripes && f.trim) {
    // A striped tee: the same lathe cut into bands of the two colours.
    const bands: [number, number][] = [[0.43, 0.52], [0.52, 0.555], [0.555, 0.6], [0.6, 0.635], [0.635, 0.68], [0.68, 0.815]];
    bands.forEach(([y0, y1], i) => b.add(lathe(slice(chest, y0, y1)), i % 2 === 1 ? f.trim! : f.top, 0, 0, 0, 0, 0, 0, SOFT));
  } else {
    // Owner, 30 Nov ("better detailed clothes"): the top has folds, seams and a light along the shoulders.
    const folds = topFolds(f.outfit, f.belt === true && !seated);
    b.add(clothLathe(chest, folds, 28, TORSO_DEPTH, 0.02, [0.43, 0.76]), f.top, 0, 0, 0, 0, 0, 0, SOFT);
    b.tintLast(clothShade(folds, topSeams(f.outfit)));
  }
  if (f.outfit === 'shirt' && !f.apron) shirtFront(b, f);
  if (f.outfit === 'tee' && !f.stripes && !f.apron) patch(b, chest, f.top, -0.065, 0.655, 0.055, 0.06, false);
  // A short neck so the head sits on the shoulders rather than in them, and a soft neckline where it meets the top.
  b.cylinder(0, 0.82, 0, 0.055, 0.06, 0.06, f.skin, 12, 'y', SOFT);
  if (f.outfit !== 'coat' || !f.fur) b.add(new THREE.TorusGeometry(0.066, 0.014, 6, 18).scale(1, 1, 0.9), shade(f.top, 0.88), 0, 0.812, 0, Math.PI / 2, 0, 0, SOFT);

  switch (f.outfit) {
    case 'dress':
      // A skirt to the knee, flaring from the waist (seated, it lies over the lap and falls over the knees).
      if (seated) lap(b, f.pants, 0.24);
      else skirt(b, SKIRTS.dress, 0.22, f.pants, 14);
      break;
    case 'gown':
      // A long skirt to the ankle (seated, over the lap and down to the shoes).
      if (seated) lap(b, f.pants, 0.12);
      else skirt(b, SKIRTS.gown, 0.12, f.pants, 16);
      break;
    case 'coat': {
      // A long coat to the knee over the trousers, a collar and two buttons in the trim colour.
      if (seated) {
        // Seated, the tails part over the thighs: the coat to the seat, its skirts lying beside and under the legs.
        b.add(lathe([[0, 0.38], [0.165, 0.38], [0.165, 0.44], [0.16, 0.5]], 24), f.top, 0, 0, 0, 0, 0, 0, SOFT);
        for (const s of [-1, 1]) b.rounded(s * 0.155, 0.39, -0.02, 0.05, 0.11, 0.24, 0.025, f.top, SOFT);
      } else {
        b.add(lathe([[0, SKIRTS.coat[SKIRTS.coat.length - 1][1]], ...[...SKIRTS.coat].reverse()], 24), f.top, 0, 0, 0, 0, 0, 0, SOFT);
      }
      hips(b, f);
      if (!seated) for (const sx of [-1, 1]) patch(b, SKIRTS.coat, f.top, sx * 0.1, 0.4, 0.075, 0.03, true);
      const trim = f.fur ?? f.trim ?? f.top;
      if (f.fur) b.add(new THREE.TorusGeometry(0.12, 0.05, 8, 18).scale(1, 1, 0.82), f.fur, 0, 0.79, 0, Math.PI / 2, 0, 0, { shade: 0.92 });
      else for (const s of [-1, 1]) b.add(new THREE.BoxGeometry(0.06, 0.16, 0.02), trim, s * 0.05, 0.72, 0.112, -0.12, s * 0.25, s * 0.35, FLAT);
      for (const y of [0.6, 0.5]) b.sphere(0, y, faceDepth(y) + 0.004, 0.016, trim, 0, 1, FLAT);
      break;
    }
    case 'jacket': {
      // A uniform jacket: a hem just over the hips, a row of buttons.
      b.add(lathe([[0, 0.39], [0.168, 0.39], [0.164, 0.44]], 24), f.top, 0, 0, 0, 0, 0, 0, SOFT);
      hips(b, f);
      if (f.trim && !f.apron) for (const y of [0.68, 0.59, 0.5]) b.sphere(0, y, faceDepth(y) + 0.004, 0.017, f.trim, 0, 1, FLAT);
      // Pocket flaps at the hips and a welt at the breast.
      for (const sx of [-1, 1]) patch(b, chest, f.top, sx * 0.085, 0.475, 0.07, 0.026, true);
      if (!f.apron) patch(b, chest, f.top, 0.072, 0.675, 0.05, 0.012, true);
      break;
    }
    default:
      hips(b, f);
      break;
  }
}

/** A skirt or gown hanging from the waist, pleated, its waist seam a shade deeper. */
function skirt(b: GeoBuilder, profile: [number, number][], hem: number, color: string, count: number): void {
  const waist = profile[0][1];
  // Pleats only sink into the cloth, from its own outline: the legs inside keep their margin under the deepest fold.
  const folds = pleats(count, waist - 0.03, hem, 0.0035);
  const outer = profile.map(([r, y]) => [r + 0.0035 * smoothstep(waist - 0.03, hem, y), y] as [number, number]);
  b.add(clothLathe([...outer, [0, hem]].reverse() as [number, number][], folds, 2 * count + 4, TORSO_DEPTH, 0.05), color, 0, 0, 0, 0, 0, 0, SOFT);
  b.tintLast(clothShade(folds, (_phi, y) => 1 - 0.18 * groove(y - (waist - 0.012), 0.006)));
}

/** A shirt's front: a collar in two points, a button placket and a breast pocket. */
function shirtFront(b: GeoBuilder, f: FigureSpec): void {
  const c = f.trim ?? f.top;
  for (const sx of [-1, 1]) {
    const collar = new THREE.BufferGeometry();
    // A flat triangle with a little thickness: from the neck's side down to a point on the chest.
    const pts = [
      [sx * 0.06, 0.822, 0.035], [sx * 0.012, 0.79, faceDepth(0.79) + 0.004], [sx * 0.07, 0.765, faceDepth(0.765) - 0.012],
    ];
    const v: number[] = [];
    for (const off of [0.004, 0]) {
      for (const [x, y, z] of pts) v.push(x, y, z + off);
    }
    collar.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    collar.setIndex(sx > 0 ? [0, 1, 2, 5, 4, 3, 0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5, 2, 5, 0, 0, 5, 3] : [0, 2, 1, 3, 4, 5, 0, 1, 3, 1, 4, 3, 1, 2, 4, 2, 5, 4, 2, 0, 5, 0, 3, 5]);
    collar.computeVertexNormals();
    b.add(collar, shade(c, 1.04), 0, 0, 0, 0, 0, 0, FLAT);
  }
  b.box(0, 0.62, faceDepth(0.62) + 0.002, 0.022, 0.3, 0.004, shade(f.top, 1.05), 0, FLAT);
  for (const y of [0.71, 0.63, 0.55]) b.sphere(0, y, faceDepth(y) + 0.006, 0.008, '#F4EFE6', 0, 0.6, FLAT);
  patch(b, CHEST, f.top, 0.07, 0.66, 0.052, 0.058, false);
}

/**
 * Session 67: a skirt seated. The thighs lie forward along the seat (CharacterView's sit pose: about 81° from the hip,
 * the knee 0.2 m out), so a rigid skirt would let them through its front; seated, the cloth is a drape over the lap from
 * the waist to past the knees, falling in front of the shins down to `hem`.
 */
function lap(b: GeoBuilder, color: string, hem: number): void {
  b.add(lathe([[0, 0.4], [0.158, 0.4], [0.16, 0.44], [0.15, 0.47]], 24), color, 0, 0, 0, 0, 0, 0, SOFT);
  // Over the thighs, from under the seat to just past the knees.
  b.rounded(0, 0.415, 0.06, 0.34, 0.12, 0.34, 0.05, color, SOFT);
  // Falling from the knees in front of the shins.
  b.rounded(0, (0.45 + hem) / 2, 0.235, 0.33, 0.45 - hem, 0.06, 0.03, color, SOFT);
}

/** The trousers' seat (the legs hang from the hip pivots under it) and, if worn, a belt with a buckle. */
function hips(b: GeoBuilder, f: FigureSpec): void {
  b.add(lathe(HIPS, 24), f.pants, 0, 0, 0, 0, 0, 0, SOFT);
  if (f.belt) {
    b.add(lathe([[0.147, 0.425], [0.15, 0.44], [0.147, 0.455]], 24), '#5A3A26', 0, 0, 0, 0, 0, 0, FLAT);
    b.box(0, 0.44, faceDepth(0.44) + 0.012, 0.035, 0.026, 0.008, '#D9B45A', 0, FLAT);
  }
}

/** How far the torso's front stands out at a height (for buttons and badges). */
export function faceDepth(y: number): number {
  return 0.152 * TORSO_DEPTH * (y > 0.7 ? 0.95 : 1);
}

/** The part of a lathe profile between two heights (for stripes), interpolated at the cuts. */
function slice(profile: [number, number][], y0: number, y1: number): [number, number][] {
  const at = (y: number): number => {
    for (let i = 1; i < profile.length; i++) {
      const [r0, a] = profile[i - 1];
      const [r1, c] = profile[i];
      if ((y >= a && y <= c) || (y <= a && y >= c)) return c === a ? r1 : r0 + ((y - a) / (c - a)) * (r1 - r0);
    }
    return 0;
  };
  const out: [number, number][] = [[at(y0), y0]];
  for (const p of profile) if (p[1] > y0 && p[1] < y1 && p[0] > 0) out.push(p);
  out.push([at(y1), y1]);
  return out;
}

/** One leg, hanging from the hip pivot: trousers or a bare leg with a sock, and a chunky sneaker. */
export function legGeometry(color: string, shoe: string, bare: boolean, skin: string, sock: string): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const foot = -LEG_LENGTH;
  if (bare) {
    b.cylinder(0, -0.2, 0, 0.034, 0.03, 0.36, skin, 10, 'y', SOFT);
    b.cylinder(0, foot + 0.1, 0, 0.036, 0.036, 0.07, sock, 10, 'y', SOFT);
  } else {
    b.cylinder(0, -0.16, 0, 0.062, 0.056, 0.32, color, 12, 'y', SOFT);
    b.cylinder(0, foot + 0.11, 0, 0.058, 0.058, 0.04, color, 12, 'y', { shade: 0.8 });
    b.cylinder(0, foot + 0.085, 0, 0.034, 0.034, 0.03, sock, 10, 'y', SOFT);
  }
  // The sneaker: a rounded upper over a pale sole, toes forward.
  b.add(new THREE.SphereGeometry(0.068, 12, 8).scale(0.86, 0.6, 1.42), shoe, 0, foot + 0.045, 0.03, 0, 0, 0, { shade: 0.9 });
  b.rounded(0, foot + 0.012, 0.03, 0.12, 0.024, 0.2, 0.05, SOLE, FLAT);
  return b.build();
}

/** One arm, hanging from the shoulder pivot: a puffed short sleeve or a long one, a thin arm, a round mitten hand. */
export function armGeometry(sleeve: string, skin: string, long: boolean, side: 1 | -1, carry: 'briefcase' | 'handbag' | null, cuff?: string): THREE.BufferGeometry {
  const b = new GeoBuilder();
  if (long) {
    b.add(lathe([[0, 0.025], [0.045, 0.02], [0.046, -0.05], [0.04, -0.25], [0.039, -0.27], [0, -0.27]].reverse() as [number, number][], 12, 1), sleeve, 0, 0, 0, 0, 0, 0, SOFT);
    if (cuff) b.cylinder(0, -0.26, 0, 0.045, 0.045, 0.025, cuff, 12, 'y', FLAT);
    b.cylinder(0, -0.29, 0, 0.03, 0.03, 0.04, skin, 10, 'y', SOFT);
  } else {
    b.add(lathe([[0, 0.03], [0.046, 0.024], [0.052, -0.035], [0.047, -0.1], [0, -0.104]].reverse() as [number, number][], 12, 1), sleeve, 0, 0, 0, 0, 0, 0, SOFT);
    b.cylinder(0, -0.2, 0, 0.031, 0.029, 0.2, skin, 10, 'y', SOFT);
  }
  b.add(new THREE.SphereGeometry(0.046, 12, 8).scale(0.86, 1.08, 0.9), skin, 0, HAND_Y + 0.02, 0.004, 0, 0, 0, { shade: 0.92 });
  if (carry === 'briefcase' && side === 1) {
    b.rounded(0, HAND_Y - 0.1, 0.02, 0.07, 0.18, 0.26, 0.03, '#6B4430', SOFT);
    b.box(0, HAND_Y - 0.005, 0.02, 0.02, 0.03, 0.08, '#4A2E20', 0, FLAT);
  }
  if (carry === 'handbag' && side === -1) b.rounded(0, HAND_Y - 0.08, 0, 0.08, 0.13, 0.19, 0.04, '#C94F6D', SOFT);
  return b.build();
}

/** Closed eyes for the sleepers: skin lids over the eyes and a lash line. */
export function eyelidGeometry(skin: string): THREE.BufferGeometry {
  const b = new GeoBuilder();
  for (const x of [-0.078, 0.078]) {
    b.add(new THREE.SphereGeometry(0.032, 10, 8).scale(1, 1.15, 0.5), skin, x, HEAD_Y - 0.005, faceZ(x, -0.005) + 0.002, 0, 0, 0, FLAT);
    b.box(x, HEAD_Y - 0.02, faceZ(x, -0.02) + 0.014, 0.05, 0.01, 0.008, EYE, 0, FLAT);
  }
  return b.build();
}

/**
 * The figure kit's role keys (art/blender/figure_kit.py paints the hands and shoes in pure hues; each is recoloured to
 * the look's own colour here).
 */
const FIG_BAND = { sat: [0.6, 1] as [number, number], val: [0.2, 1] as [number, number] };
function figKeys(skin: string, shoe: string, sole: string, lace: string): Recolor[] {
  return [
    { hue: [345, 15], ...FIG_BAND, ref: '#FF2A2A', to: skin },
    { hue: [105, 135], ...FIG_BAND, ref: '#2AFF2A', to: shoe },
    { hue: [225, 255], ...FIG_BAND, ref: '#2A2AFF', to: sole },
    { hue: [45, 75], ...FIG_BAND, ref: '#FFFF2A', to: lace },
  ];
}

/** A kit model placed with its top centre at (x, top, z), scaled uniformly. */
function kitAt(b: GeoBuilder, id: ModelId, x: number, top: number, z: number, scale: number, keys: Recolor[]): void {
  const e = modelEntry(id);
  b.model(id, x, top - (e.max[1] - e.min[1]) * scale, z, 0, scale, scale, scale, { recolor: keys, shade: 0.92, surface: 'matte' });
}

/** A rounded rod down the y axis from `y0` to `y1` (y1 < y0), its ends capped with balls (a limb segment). */
function rod(b: GeoBuilder, y0: number, y1: number, r0: number, r1: number, color: string, style: PartStyle = SOFT): void {
  b.cylinder(0, (y0 + y1) / 2, 0, r0, r1, y0 - y1, color, 12, 'y', style);
  b.sphere(0, y0, 0, r0, color, 1, 1, style);
  b.sphere(0, y1, 0, r1, color, 1, 1, style);
}

/** A sleeve's creases: a few soft rings between two heights, deeper and closer on the inside of the bend (+z). */
function sleeveFolds(top: number, bottom: number): Folds {
  return (phi, y) => {
    if (y > top || y < bottom) return 0;
    const t = (y - bottom) / (top - bottom);
    const inside = 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(phi));
    return -0.0028 * inside * Math.sin(t * Math.PI) * (0.5 + 0.5 * Math.cos(t * Math.PI * 5 + phi * 1.5));
  };
}

/**
 * A trouser leg from `y0` down to `y1`: a pressed crease down the front, a seam down each side, and soft folds between
 * `foldTop` and `foldBottom` (behind the knee, or where the leg breaks over the shoe).
 */
function trouserLeg(b: GeoBuilder, y0: number, y1: number, r0: number, r1: number, color: string, foldTop: number, foldBottom: number): void {
  const folds = sleeveFolds(foldTop, foldBottom);
  // Round ends like the old rods' balls, so the knee and the hip stay filled as they bend.
  const profile: [number, number][] = [];
  for (let i = 0; i <= 4; i++) {
    const a = (i / 4) * (Math.PI / 2);
    profile.push([r1 * Math.sin(a), y1 - r1 * Math.cos(a)]);
  }
  for (let i = 0; i <= 4; i++) {
    const a = (i / 4) * (Math.PI / 2);
    profile.push([r0 * Math.cos(a), y0 + r0 * Math.sin(a)]);
  }
  b.add(clothLathe(profile, folds, 14, 1, 0.012, [foldBottom, foldTop]), color, 0, 0, 0, 0, 0, 0, SOFT);
  b.tintLast(clothShade(folds, (phi) => (1 + 0.08 * groove(angleGap(phi, 0), 0.07)) * (1 - 0.12 * groove(angleGap(phi, Math.PI / 2), 0.06)) * (1 - 0.12 * groove(angleGap(phi, -Math.PI / 2), 0.06)), 1));
}

/** The upper arm, from the shoulder pivot to the elbow: a puffed short sleeve over a bare arm, or a long sleeve. */
export function upperArmGeometry(sleeve: string, skin: string, long: boolean): THREE.BufferGeometry {
  const b = new GeoBuilder();
  if (long) {
    // Creases gather toward the inside of the elbow as the sleeve bends there.
    const folds = sleeveFolds(ELBOW_Y + 0.045, ELBOW_Y - 0.01);
    b.add(clothLathe([[0, 0.03], [0.046, 0.024], [0.048, -0.04], [0.043, ELBOW_Y + 0.02], [0.04, ELBOW_Y - 0.005], [0, ELBOW_Y - 0.03]].reverse() as [number, number][], folds, 14, 1, 0.01, [ELBOW_Y - 0.01, ELBOW_Y + 0.045]), sleeve, 0, 0, 0, 0, 0, 0, SOFT);
    b.tintLast(clothShade(folds, (phi) => 1 - 0.14 * groove(angleGap(phi, Math.PI), 0.06), 1));
  } else {
    b.add(lathe([[0, 0.03], [0.047, 0.024], [0.053, -0.035], [0.048, -0.1], [0.036, -0.112], [0, -0.112]].reverse() as [number, number][], 14, 1), sleeve, 0, 0, 0, 0, 0, 0, SOFT);
    // A cuffed hem round the sleeve's edge.
    b.add(new THREE.TorusGeometry(0.045, 0.008, 6, 14), shade(sleeve, 0.86), 0, -0.1, 0, Math.PI / 2, 0, 0, SOFT);
    rod(b, -0.09, ELBOW_Y, 0.031, 0.029, skin);
  }
  return b.build();
}

/**
 * The forearm and hand, from the elbow pivot: the sleeve or bare arm down to the wrist, a cuff on a long sleeve, and the
 * sculpted mitten hand (figure kit) with its thumb toward the body's middle.
 */
export function forearmGeometry(sleeve: string, skin: string, long: boolean, side: 1 | -1, carry: 'briefcase' | 'handbag' | null, cuff?: string): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const wrist = HAND_Y - ELBOW_Y + 0.05;
  if (long) {
    // The sleeve rucks a little above the cuff.
    const folds = sleeveFolds(wrist + 0.075, wrist + 0.03);
    b.add(clothLathe([[0, 0.035], [0.04, 0.02], [0.041, -0.01], [0.038, wrist + 0.04], [0.039, wrist + 0.012], [0, wrist + 0.01]].reverse() as [number, number][], folds, 16, 1, 0.01, [wrist + 0.03, wrist + 0.075]), sleeve, 0, 0, 0, 0, 0, 0, SOFT);
    b.tintLast(clothShade(folds, (phi) => 1 - 0.14 * groove(angleGap(phi, Math.PI), 0.06), 1));
    b.cylinder(0, wrist + 0.018, 0, 0.042, 0.042, 0.024, cuff ?? shade(sleeve, 0.86), 14, 'y', FLAT);
  } else {
    rod(b, 0.01, wrist + 0.01, 0.029, 0.026, skin);
  }
  // Side −1 is the figure's right (x < 0): its thumb points toward +x; the kit's right hand has its thumb toward −x.
  kitAt(b, side === 1 ? 'fig_hand_r' : 'fig_hand_l', 0, wrist + 0.02, 0.004, 0.8, figKeys(skin, skin, skin, skin));
  if (carry === 'briefcase' && side === 1) {
    b.rounded(0, HAND_Y - ELBOW_Y - 0.1, 0.02, 0.07, 0.18, 0.26, 0.03, '#6B4430', SOFT);
    b.box(0, HAND_Y - ELBOW_Y - 0.005, 0.02, 0.02, 0.03, 0.08, '#4A2E20', 0, FLAT);
  }
  if (carry === 'handbag' && side === -1) b.rounded(0, HAND_Y - ELBOW_Y - 0.08, 0, 0.08, 0.13, 0.19, 0.04, '#C94F6D', SOFT);
  return b.build();
}

/** The thigh, from the hip pivot to the knee: trousers, or a bare leg under a skirt. */
export function thighGeometry(color: string, bare: boolean, skin: string): THREE.BufferGeometry {
  const b = new GeoBuilder();
  if (bare) rod(b, -0.06, KNEE_Y, 0.036, 0.033, skin);
  else trouserLeg(b, -0.02, KNEE_Y, 0.064, 0.058, color, KNEE_Y + 0.05, KNEE_Y);
  return b.build();
}

/**
 * The shin and shoe, from the knee pivot: the trouser leg with a turned hem (or a bare leg and a sock), and the
 * figure kit's chunky sneaker, or a smart shoe for uniforms, coats and gowns.
 */
export function shinGeometry(color: string, shoe: string, bare: boolean, skin: string, sock: string, smart: boolean): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const foot = -(LEG_LENGTH + KNEE_Y);
  const shoeTop = foot + (smart ? 0.06 : 0.085);
  if (bare) {
    rod(b, 0, shoeTop + 0.02, 0.033, 0.029, skin);
    b.cylinder(0, shoeTop + 0.005, 0, 0.034, 0.034, 0.05, sock, 12, 'y', SOFT);
  } else {
    // The trouser leg breaks over the shoe: soft folds just above the turned hem.
    trouserLeg(b, 0.02, shoeTop + 0.03, 0.058, 0.053, color, shoeTop + 0.1, shoeTop + 0.045);
    b.cylinder(0, shoeTop + 0.03, 0, 0.057, 0.057, 0.03, shade(color, 0.82), 16, 'y', SOFT);
    b.cylinder(0, shoeTop + 0.005, 0, 0.034, 0.034, 0.03, sock, 10, 'y', SOFT);
  }
  const keys = smart ? figKeys(skin, shoe, '#2A221E', shade(shoe, 0.7)) : figKeys(skin, shoe, SOLE, '#F7F4EC');
  const id: ModelId = smart ? 'fig_smart' : 'fig_sneaker';
  const e = modelEntry(id);
  const sc = smart ? 1.08 : 1.02;
  b.model(id, 0, foot, 0.035, 0, sc, sc, sc, { recolor: keys, shade: 0.92, surface: smart ? 'leather' : 'matte' });
  void e;
  return b.build();
}

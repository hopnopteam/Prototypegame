import { welded } from './weld';
import * as THREE from 'three';
import type { StaffRole } from '../core/types';
import type { IconName } from '../ui/icons';
import { GeoBuilder } from './geo';
import { softSlab } from './Cloth';
import { MATERIALS, SHADOW_GEOMETRY } from './materials';
import { PALETTE } from './palette';
import { bubbleTexture, makeSprite, moodBubbleTexture, type BubbleStyle, type Mood } from './sprites';
import { WORLD_UI_LAYER } from './CameraRig';
import { ECONOMY } from '../config/economy';
import { addHead, addTorso, CHEST, ELBOW_Y, HIPS, profileRadius, SKIRTS, TORSO_DEPTH, eyelidGeometry, faceDepth, forearmGeometry, HAND_Y, HEAD_TOP, HEAD_Y, HIP_Y, KNEE_Y, LEG_LENGTH, NECK_Y, SHOULDER_X, SHOULDER_Y, shinGeometry, thighGeometry, upperArmGeometry, type FigureSpec, type HairStyle, type Outfit } from './CharacterParts';
import { offFrame, underPopup } from './screenMask';
import type { CharacterBatch } from './CharacterBatch';

export type HatKind = 'conductor' | 'boater' | 'bowler' | 'pillbox' | 'cap' | 'beanie' | 'bun' | 'crown' | 'tophat' | 'toque' | 'none';
export type AccessoryKind = 'briefcase' | 'backpack' | 'handbag' | 'flower' | 'furcoat' | 'apron' | 'child' | 'camera' | 'sash' | 'basket' | 'hymnbook' | 'cane' | 'surfboard' | 'partner' | 'whistle' | 'lei' | 'none';

export interface CharacterLook {
  body: string;
  accent: string;
  skin: string;
  hair: string;
  pants?: string;
  hat?: HatKind;
  accessory?: AccessoryKind;
  /** Staff and the conductor animate their arms (for carrying). */
  arms?: boolean;
  /** A little moustache (the conductor). */
  moustache?: boolean;
  /** Conductor's cap (or boater) colours; default navy with a red band. */
  hatColor?: string;
  bandColor?: string;
  /** Shoe colour (the conductor's shoes change with speed upgrades). */
  shoe?: string;
  /** Session 23, a crowd of individuals: round spectacles, and hair that falls to the shoulders. */
  glasses?: boolean;
  longHair?: boolean;
  /**
   * Session 30, the new figures: the hairdo, what they wear (a tee, a shirt, a uniform jacket, a long coat, a dress to
   * the knee or a gown), stripes on the top in `trim`, long or short sleeves, a belt and the sock colour. Each is
   * inferred when absent (uniforms with `arms` wear a jacket, everyone else a tee).
   */
  hairStyle?: HairStyle;
  outfit?: Outfit;
  trim?: string;
  stripes?: boolean;
  sleeves?: 'short' | 'long';
  belt?: boolean;
  sock?: string;
}

/** Character pass 2: the stack sits on the forearms, held out level in front (they were straight arms at shoulder height). */
export const STACK_BASE_Y = 0.665;
/** How far outside the load's side the carrying hands sit, and the reach the arm turns out over (metres). */
const GRIP_OUTSIDE = 0.04;
const GRIP_REACH = 0.3;
const SHOE = '#2A2433';
/** Session 38b: the mood bubble's world size (its canvas is square), how fast a bubble pops in, and how much higher it hangs. */
const MOOD_BUBBLE_SIZE = 1.0;
const BUBBLE_POP_RATE = 4.5;
const MOOD_BUBBLE_LIFT = 0.08;
/** World size of a guest's request bubble (fix list 3.4: smaller, was 0.9). */
const BUBBLE_SIZE = 0.74;
/** Lounging (the Beach Lounge): how far the body tips back, and the hip's height over the root (the lounger's top). */
const LOUNGE_TILT = 1.05;
const LOUNGE_HIP = 0.06;
/** How far the body drops to sit (hips onto a seat about 0.24 m up). */
const SIT_DROP = HIP_Y - 0.26;
/** The share of a scooter kick cycle the back foot is down pushing; the rest is coasting. */
const RIDE_PUSH = 0.45;
/** The arms' reach forward to the scooter's handlebar. */
const RIDE_ARM = -1.05;

const bodyCache = new Map<string, THREE.BufferGeometry>();
const limbCache = new Map<string, THREE.BufferGeometry>();

/** The look's figure: the outfit, sleeves and hairdo it implies when it does not say. */
export function figureOf(look: CharacterLook): FigureSpec & { long: boolean } {
  const fur = look.accessory === 'furcoat';
  const outfit: Outfit = fur ? 'coat' : look.outfit ?? (look.arms ? 'jacket' : 'tee');
  const hairStyle: HairStyle = look.hairStyle ?? (look.longHair ? 'long' : look.hat === 'bun' ? 'bun' : 'short');
  return {
    skin: look.skin,
    hair: look.hair,
    hairStyle,
    outfit,
    top: look.body,
    trim: look.trim ?? look.accent,
    stripes: look.stripes,
    pants: look.pants ?? '#3A3440',
    belt: look.belt ?? (outfit === 'tee' || outfit === 'shirt'),
    fur: fur ? look.accent : undefined,
    moustache: look.moustache,
    glasses: look.glasses,
    hatted: look.hat !== undefined && look.hat !== 'none' && look.hat !== 'bun',
    apron: look.accessory === 'apron',
    long: look.sleeves ? look.sleeves === 'long' : outfit === 'jacket' || outfit === 'coat' || outfit === 'shirt' || outfit === 'gown',
  };
}

/** Merged body: torso, head with a face and hair, a hat, and the accessory that tells you who they are. */
const headCache = new Map<string, THREE.BufferGeometry>();

/**
 * The head, face, hair and hat, about the neck pivot (character pass 2: the head is its own part, so a figure can turn
 * to look, nod as it pays and tilt its head as it waits).
 */
function headGeometry(look: CharacterLook): THREE.BufferGeometry {
  const key = JSON.stringify([look.skin, look.hair, look.hairStyle, look.longHair, look.hat, look.hatColor, look.bandColor, look.accent, look.body, look.moustache, look.glasses, look.accessory === 'furcoat', look.outfit, look.arms]);
  const cached = headCache.get(key);
  if (cached) return cached;
  const b = new GeoBuilder();
  const f = figureOf(look);
  addHead(b, f);
  const T = HEAD_TOP;
  const flat = { shade: 1 };
  switch (look.hat) {
    case 'conductor': {
      const crown = look.hatColor ?? PALETTE.navy;
      b.cylinder(0, T + 0.02, -0.01, 0.235, 0.215, 0.13, crown, 20, 'y', { shade: 0.86 });
      b.cylinder(0, T - 0.03, -0.01, 0.22, 0.22, 0.05, look.bandColor ?? PALETTE.locoRed, 20, 'y', flat);
      b.add(new THREE.CylinderGeometry(0.17, 0.17, 0.022, 16, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 0.72), shadeOf(crown), 0, T - 0.055, 0.12, 0.25, 0, 0, flat);
      b.sphere(0, T + 0.01, 0.215, 0.032, PALETTE.gold, 1, 1, flat);
      break;
    }
    case 'boater':
      b.cylinder(0, T - 0.02, -0.01, 0.34, 0.34, 0.026, look.hatColor ?? '#E8D29A', 22, 'y', { shade: 0.95 });
      b.cylinder(0, T + 0.05, -0.01, 0.19, 0.2, 0.13, look.hatColor ?? '#E8D29A', 20, 'y', { shade: 0.9 });
      b.cylinder(0, T + 0.015, -0.01, 0.204, 0.204, 0.05, look.bandColor ?? PALETTE.raspberry, 20, 'y', flat);
      break;
    case 'bowler':
      b.cylinder(0, T - 0.03, -0.01, 0.29, 0.29, 0.024, look.hatColor ?? '#2B2A30', 22, 'y', { shade: 0.95 });
      b.sphere(0, T - 0.02, -0.01, 0.215, look.hatColor ?? '#2B2A30', 2, 0.82, { shade: 0.86 });
      b.cylinder(0, T - 0.005, -0.01, 0.214, 0.214, 0.04, look.bandColor ?? '#4A3A36', 20, 'y', flat);
      break;
    case 'pillbox':
      b.cylinder(0, T + 0.04, 0, 0.14, 0.14, 0.12, look.hatColor ?? look.body, 18, 'y', { shade: 0.9 });
      b.cylinder(0, T - 0.01, 0, 0.144, 0.144, 0.026, PALETTE.gold, 18, 'y', flat);
      break;
    case 'cap':
      // A baseball cap: a soft crown over the hair and a peak forward.
      b.add(dome(0.236, 0.74, 0.56), look.hatColor ?? look.accent, 0, HEAD_Y + 0.045, -0.005, 0, 0, 0, { shade: 0.9 });
      b.add(new THREE.CylinderGeometry(0.15, 0.15, 0.022, 16, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 1.15), shadeOf(look.hatColor ?? look.accent), 0, HEAD_Y + 0.085, 0.17, 0.12, 0, 0, flat);
      b.sphere(0, HEAD_Y + 0.215, -0.005, 0.022, shadeOf(look.hatColor ?? look.accent), 0, 1, flat);
      break;
    case 'beanie':
      b.add(dome(0.234, 0.85, 0.52), look.accent, 0, HEAD_Y + 0.06, -0.01, 0, 0, 0, { shade: 0.9 });
      b.cylinder(0, HEAD_Y + 0.07, -0.01, 0.238, 0.238, 0.06, shadeOf(look.accent), 20, 'y', flat);
      b.sphere(0, HEAD_Y + 0.27, -0.02, 0.055, PALETTE.linen, 1, 1, flat);
      break;
    case 'crown': {
      b.cylinder(0, T + 0.06, -0.02, 0.14, 0.13, 0.07, PALETTE.gold, 16, 'y', { shade: 0.9, surface: 'brass' });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
        b.cone(Math.cos(a) * 0.12, T + 0.13, -0.02 + Math.sin(a) * 0.12, 0.03, 0.08, PALETTE.gold, 6, { shade: 1, surface: 'brass' });
      }
      b.sphere(0, T + 0.06, 0.115, 0.022, PALETTE.raspberry, 0, 1, { shade: 1, surface: 'crystal' });
      break;
    }
    case 'tophat':
      b.cylinder(0, T - 0.02, -0.01, 0.28, 0.28, 0.026, look.hatColor ?? '#1E1B24', 22, 'y', { shade: 0.95, surface: 'leather' });
      b.cylinder(0, T + 0.13, -0.01, 0.17, 0.18, 0.29, look.hatColor ?? '#1E1B24', 20, 'y', { shade: 0.9, surface: 'leather' });
      b.cylinder(0, T + 0.03, -0.01, 0.182, 0.182, 0.05, look.bandColor ?? PALETTE.gold, 20, 'y', flat);
      break;
    case 'toque':
      b.cylinder(0, T + 0.02, -0.01, 0.2, 0.2, 0.1, PALETTE.linen, 18, 'y', { shade: 0.95 });
      b.sphere(0, T + 0.16, -0.01, 0.23, PALETTE.linen, 2, 0.72, { shade: 0.9 });
      break;
    default:
      break;
  }
  const head = b.build();
  head.translate(0, -NECK_Y, 0);
  const welds = welded(head);
  headCache.set(key, welds);
  return welds;
}

/** The body: the torso and what is worn on it (the head is its own part, `headGeometry`). */
function bodyGeometry(look: CharacterLook, seated = false): THREE.BufferGeometry {
  // Only a skirt, a gown or a coat changes when seated (session 67): the rest share the standing body.
  const f = figureOf(look);
  if (seated && !(f.outfit in SKIRTS)) seated = false;
  const key = JSON.stringify(look) + (seated ? ':seated' : '');
  const cached = bodyCache.get(key);
  if (cached) return cached;
  const b = new GeoBuilder();
  addTorso(b, f, seated);
  const flat = { shade: 1 };
  const front = (y: number): number => faceDepth(y);
  switch (look.accessory) {
    case 'backpack':
      b.rounded(0, 0.6, -0.2, 0.28, 0.34, 0.15, 0.06, look.accent, { shade: 0.82 });
      b.rounded(0, 0.53, -0.285, 0.2, 0.12, 0.04, 0.02, shadeOf(look.accent), flat);
      // Session 32: straps that run from the front up over each shoulder to the pack (they were flat bars on the chest).
      for (const s of [-1, 1]) {
        b.add(new THREE.TorusGeometry(0.1, 0.014, 6, 12, Math.PI).scale(1, 0.75, 1.35), '#5A3A26', s * 0.088, 0.72, -0.02, 0, Math.PI / 2, 0, flat);
        b.box(s * 0.088, 0.62, front(0.62) + 0.004, 0.032, 0.2, 0.012, '#5A3A26', 0, flat);
      }
      break;
    case 'flower':
      b.sphere(0.08, 0.68, front(0.68) + 0.01, 0.038, look.accent, 1);
      b.sphere(0.08, 0.68, front(0.68) + 0.035, 0.018, PALETTE.mustard, 1);
      break;
    case 'apron':
      b.add(apronGeometry(f), PALETTE.linen, 0, 0, 0, 0, 0, 0, { shade: 1 });
      break;
    case 'camera':
      b.rounded(0, 0.6, front(0.6) + 0.04, 0.14, 0.09, 0.06, 0.02, '#2B2B33', flat);
      b.cylinder(0, 0.6, front(0.6) + 0.085, 0.032, 0.032, 0.04, '#5A6273', 12, 'z');
      for (const s of [-1, 1]) b.box(s * 0.07, 0.7, front(0.7), 0.014, 0.16, 0.01, '#2B2B33', 0, flat);
      break;
    case 'sash':
      b.add(new THREE.BoxGeometry(0.06, 0.48, 0.02), look.accent, 0.01, 0.6, front(0.6) + 0.01, 0.08, 0, 0.62, { shade: 1, surface: 'fabric' });
      b.sphere(0.07, 0.67, front(0.67) + 0.02, 0.028, PALETTE.gold, 1, 1, { shade: 1, surface: 'brass' });
      break;
    // Phase 1, the Countryside Express's own passengers.
    case 'basket': {
      // A farmer's wicker basket of produce on the hip: apples, a cabbage, carrot tops.
      const bx = 0.2;
      const by = 0.46;
      const bz = front(0.46) - 0.02;
      b.rounded(bx, by, bz, 0.16, 0.1, 0.13, 0.03, '#B98A4E', { shade: 0.85, surface: 'fabric' });
      b.add(new THREE.TorusGeometry(0.065, 0.01, 6, 12, Math.PI), '#8C6438', bx, by + 0.05, bz, 0, Math.PI / 2, 0, flat);
      b.sphere(bx - 0.035, by + 0.06, bz + 0.02, 0.032, '#C0392B', 1);
      b.sphere(bx + 0.03, by + 0.065, bz - 0.01, 0.038, '#7FA34E', 1);
      b.sphere(bx + 0.01, by + 0.06, bz + 0.04, 0.028, '#D9542A', 1);
      break;
    }
    case 'lei': {
      // The Grand Departure's welcome: a garland of flowers round the neck, hanging in a loop across the chest.
      const colors = [look.accent, '#F7C443', '#FBF5EE', '#F27BAA'];
      for (let i = 0; i < 9; i++) {
        const t = i / 8;
        const x = -0.12 + 0.24 * t;
        const y = 0.76 - 0.09 * Math.sin(t * Math.PI);
        b.sphere(x, y, front(y) + 0.012, 0.03, colors[i % colors.length], 1, 1, { shade: 1, surface: 'fabric' });
      }
      break;
    }
    case 'hymnbook':
      // The choir's hymn book held open at the chest, a gold edge to its pages.
      b.box(0, 0.6, front(0.6) + 0.04, 0.15, 0.11, 0.02, '#2A1E22', 0.15, flat);
      b.box(0, 0.6, front(0.6) + 0.052, 0.13, 0.095, 0.006, '#F2EAD8', 0.15, flat);
      break;
    case 'cane':
      // A walking cane at the grandfather's side, its crook by the hand.
      b.cylinder(0.24, 0.25, front(0.3) - 0.04, 0.012, 0.012, 0.5, '#5E4232', 8, 'y', flat);
      b.add(new THREE.TorusGeometry(0.035, 0.012, 6, 10, Math.PI), '#5E4232', 0.24, 0.5, front(0.3) - 0.04, 0, Math.PI / 2, 0, flat);
      break;
    case 'handbag':
      for (let i = 0; i < 5; i++) b.sphere(-0.08 + i * 0.04, 0.79 - Math.abs(i - 2) * 0.012, front(0.79) + 0.01, 0.018, PALETTE.linen, 0, 1, flat);
      break;
    // Phase 4, the Riviera. A surfer's board stood on its tail at their side, under the arm: blue with a white stripe.
    case 'surfboard': {
      const sx = 0.3;
      const board = new THREE.SphereGeometry(0.5, 16, 10).scale(0.26, 1, 0.05);
      b.add(board, '#4FA8E0', sx, 0.55, -0.04, 0, 0, 0.08, { shade: 0.95, surface: 'varnish' });
      b.box(sx - 0.002, 0.55, -0.012, 0.03, 0.86, 0.006, '#FFFFFF', 0.08, flat);
      b.box(sx, 0.62, -0.012, 0.12, 0.03, 0.006, '#F28C2E', 0.08, flat);
      break;
    }
    // The lifeguard's whistle on a red cord.
    case 'whistle':
      b.add(new THREE.TorusGeometry(0.1, 0.008, 5, 14, Math.PI).scale(1, 1.4, 1), '#C0283A', 0, 0.72, front(0.68) - 0.02, Math.PI, 0, 0, flat);
      b.rounded(0, 0.6, front(0.6) + 0.02, 0.05, 0.03, 0.03, 0.01, '#E8E2D6', { shade: 1, surface: 'steel' });
      break;
    default:
      break;
  }
  const geometry = welded(b.build());
  bodyCache.set(key, geometry);
  return geometry;
}

/** The crown of a soft hat: the top `frac` of a sphere of `radius`, squashed to `sy`, open underneath. */
function dome(radius: number, sy: number, frac: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(radius, 22, 12, 0, Math.PI * 2, 0, Math.PI * frac);
  g.scale(1, sy, 1);
  return g;
}

/**
 * An apron's bib and skirt over the front of the torso. Owner, 30 Nov ("better detailed clothes… not one-dimensional"):
 * the skirt is curved round whatever it is tied over (a dress flares under it; a flat panel let the dress through),
 * with a waistband, a pocket and soft folds.
 */
function apronGeometry(f: FigureSpec): THREE.BufferGeometry {
  const g = new GeoBuilder();
  g.rounded(0, 0.585, faceDepth(0.585) + 0.006, 0.17, 0.22, 0.012, 0.02, PALETTE.linen, { shade: 1 });
  const under = f.outfit === 'dress' || f.outfit === 'gown' ? SKIRTS[f.outfit] : HIPS;
  // Clear of the cloth under it (pleats stand up to 3.5 mm proud of a skirt's outline).
  const R = (y: number): number => Math.max(profileRadius(CHEST, y), profileRadius(under, y), 0.14) + 0.0085;
  const top = 0.475;
  const hem = 0.265;
  const outer: THREE.Vector2[] = [];
  const inner: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const y = top + ((hem - top) * i) / 10;
    outer.push(new THREE.Vector2(R(y) + 0.005, y));
    inner.unshift(new THREE.Vector2(R(y), y));
  }
  const shell = new THREE.LatheGeometry([...outer, ...inner, outer[0].clone()], 18, -0.85, 1.7);
  shell.deleteAttribute('uv');
  shell.scale(1, 1, TORSO_DEPTH);
  g.add(shell, PALETTE.linen, 0, 0, 0, 0, 0, 0, { shade: 1 });
  // Soft folds hanging from the waistband, and its edges.
  g.tintLast((x, y, z) => {
    const phi = Math.atan2(x, z / TORSO_DEPTH);
    return (0.93 + 0.07 * Math.cos(phi * 9)) * (1 - 0.1 * smoothFall(y - hem, 0.012));
  });
  g.add(new THREE.LatheGeometry([new THREE.Vector2(R(top) + 0.004, top - 0.014), new THREE.Vector2(R(top) + 0.007, top), new THREE.Vector2(R(top) + 0.004, top + 0.014)], 24, -Math.PI, Math.PI * 2).scale(1, 1, TORSO_DEPTH), shadeOf(PALETTE.linen), 0, 0, 0, 0, 0, 0, { shade: 1 });
  const py = 0.39;
  g.rounded(0.05, py, R(py) * TORSO_DEPTH + 0.008, 0.07, 0.06, 0.006, 0.006, shadeOf(PALETTE.linen), { shade: 1 });
  return g.build();
}

/** 1 at zero, falling off over `width` (an edge's shade). */
function smoothFall(d: number, width: number): number {
  return Math.exp(-((d / width) ** 2));
}

/** A limb part, built once per look and kept (welded, so the batch draws fewer vertices). */
function limb(key: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = limbCache.get(key);
  if (!g) {
    g = welded(build());
    limbCache.set(key, g);
  }
  return g;
}

/** Smart shoes for uniforms, coats, jackets and gowns; sneakers for everyone in a tee or a shirt. */
function smartShoes(f: FigureSpec): boolean {
  return f.outfit === 'jacket' || f.outfit === 'coat' || f.outfit === 'gown';
}

function thighGeometryFor(look: CharacterLook): THREE.BufferGeometry {
  const f = figureOf(look);
  const bare = f.outfit === 'dress' || f.outfit === 'gown';
  return limb(`thigh:${f.pants}:${bare}:${look.skin}`, () => thighGeometry(f.pants, bare, look.skin));
}

function shinGeometryFor(look: CharacterLook): THREE.BufferGeometry {
  const f = figureOf(look);
  const bare = f.outfit === 'dress' || f.outfit === 'gown';
  const smart = smartShoes(f);
  return limb(`shin:${f.pants}:${look.shoe}:${bare}:${look.skin}:${look.sock}:${smart}`, () => shinGeometry(f.pants, look.shoe ?? SHOE, bare, look.skin, look.sock ?? '#F4F1EA', smart));
}

function upperArmGeometryFor(look: CharacterLook): THREE.BufferGeometry {
  const f = figureOf(look);
  return limb(`upper:${look.body}:${look.skin}:${f.long}`, () => upperArmGeometry(look.body, look.skin, f.long));
}

function forearmGeometryFor(look: CharacterLook, side: 1 | -1): THREE.BufferGeometry {
  const f = figureOf(look);
  const carried = look.accessory === 'briefcase' || look.accessory === 'handbag' ? look.accessory : null;
  const cuff = f.outfit === 'jacket' && look.accent !== look.body ? look.accent : undefined;
  return limb(`fore:${look.body}:${look.skin}:${f.long}:${carried}:${side}:${cuff}`, () => forearmGeometry(look.body, look.skin, f.long, side, carried, cuff));
}

/**
 * Final audit (B03): a figure's geometry is built the first time its look is seen, about 45 ms on a desktop and 140–210
 * ms on a slow phone, and day riders arriving mid-stop paid that on the spot (a visible freeze at a busy station).
 * The game builds every look its passengers can wear ahead of time, one piece a frame (`Guests.warmLooks`); each yield
 * here is one cached piece.
 */
export function* warmLookSteps(look: CharacterLook): Generator<void, void> {
  headGeometry(look);
  yield;
  bodyGeometry(look, false);
  yield;
  bodyGeometry(look, true);
  yield;
  thighGeometryFor(look);
  shinGeometryFor(look);
  yield;
  upperArmGeometryFor(look);
  forearmGeometryFor(look, -1);
  forearmGeometryFor(look, 1);
  eyelidGeometryFor(look.skin);
  yield;
}

function shadeOf(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number): number => Math.max(0, Math.min(255, v - 28));
  return `#${((c((n >> 16) & 255) << 16) | (c((n >> 8) & 255) << 8) | c(n & 255)).toString(16).padStart(6, '0')}`;
}

/** Sleepers lie on their back: the body's back rests this far above the root (on the mattress). */
const SLEEP_LIFT = 0.2;
const blanketCache = new Map<string, THREE.BufferGeometry>();
const eyelidCache = new Map<string, THREE.BufferGeometry>();

/** A plump blanket from the shoulders to past the feet, with a folded-back linen edge. */
function blanketGeometry(color: string): THREE.BufferGeometry {
  let g = blanketCache.get(color);
  if (!g) {
    g = new GeoBuilder()
      // Zero clipping: 20 cm past the feet (35 cm reached the next cabana's wall past a short bed's foot).
      // Owner (4 Dec: "too stiff"): a soft duvet, every edge rounded, settling lower over the legs with soft folds,
      // and a rolled-back sheet at the chest; inside the box the old ones filled, so nothing new can clip.
      .add(softSlab(0.64, 0.3, 0.85, { radius: 0.11, wrinkle: 0.014, seed: 3, step: 0.05, profile: (z) => -0.07 * Math.max(0, (z + 0.1) / 0.525) ** 1.4 }), color, 0, 0.22, -0.225, 0, 0, 0, { shade: 0.9, surface: 'fabric' })
      .add(softSlab(0.66, 0.28, 0.12, { radius: 0.055, wrinkle: 0.005, seed: 5, step: 0.04 }), PALETTE.linen, 0, 0.235, -0.64, 0, 0, 0, { shade: 0.95, surface: 'fabric' })
      .build();
    blanketCache.set(color, g);
  }
  return g;
}

function eyelidGeometryFor(skin: string): THREE.BufferGeometry {
  let g = eyelidCache.get(skin);
  if (!g) {
    g = eyelidGeometry(skin);
    eyelidCache.set(skin, g);
  }
  return g;
}

/**
 * Little things people do (the world reacts to them): sweeping a cabin, reading on the bed, sipping the tea
 * you brought, checking a watch in the queue, washing hands, stamping tickets, hugging a pillow.
 */
/** Gestures made standing at a counter; not drawn while walking faster than `GESTURE_WALK_SPEED` (m/s). */
const COUNTER_GESTURES: ReadonlySet<string> = new Set(['stamp', 'work']);
const GESTURE_WALK_SPEED = 0.8;

export type CharacterAction = 'none' | 'sweep' | 'read' | 'sip' | 'watch' | 'wash' | 'stamp' | 'hug' | 'wave' | 'look' | 'phone' | 'chat' | 'yawn' | 'waveTicket' | 'stomp' | 'pickup' | 'place' | 'cheer' | 'work' | 'skim' | 'tipCap' | 'heels' | 'jig';

/**
 * Character pass 2: the quick moves that answer what a figure just did. They restart each time they are asked for (a
 * pickup per item taken, a reach per thing handed over), so picking up three towels reads as three quick dips.
 */
const SNAP_ACTIONS: ReadonlySet<CharacterAction> = new Set(['pickup', 'place', 'cheer']);
/** How long each of them lasts (s). */
const SNAP_SECONDS: Partial<Record<CharacterAction, number>> = { pickup: 0.34, place: 0.32, cheer: 0.95 };
type PropKind = 'broom' | 'paper' | 'cup' | 'stamp' | 'bundle' | 'phone' | 'ticket' | 'net';

const propCache = new Map<PropKind, THREE.BufferGeometry>();
/** Hand-held props, built once and shared (positioned for the body group, facing +z). */
function propGeometry(kind: PropKind): THREE.BufferGeometry {
  let g = propCache.get(kind);
  if (g) return g;
  const b = new GeoBuilder();
  const style = { shade: 0.95 };
  switch (kind) {
    case 'broom':
      // Held at the hands, leaning forward so the brush sweeps just in front of the feet.
      b.cylinder(0, 0, 0, 0.018, 0.018, 0.72, '#A87A4E', 6, 'y', style);
      b.rounded(0, -0.38, 0, 0.26, 0.08, 0.07, 0.03, '#E2B653', style);
      break;
    case 'net':
      // The pool's skimmer (owner, 26 Nov: "what does our player do exactly?"): a long pole held in both hands,
      // reaching down and out over the water to a hoop of green net.
      b.cylinder(0, -0.2, 0.5, 0.016, 0.016, 1.5, '#E9E4D8', 6, 'z', style);
      b.cylinder(0, -0.2, -0.1, 0.022, 0.022, 0.12, '#3FA0C8', 6, 'z', style);
      b.add(new THREE.TorusGeometry(0.17, 0.014, 6, 16).rotateX(Math.PI / 2), '#E9E4D8', 0, -0.2, 1.4, 0, 0, 0, style);
      b.add(new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.7, 1), '#5FA86A', 0, -0.205, 1.4, 0, 0, 0, style);
      break;
    case 'paper': {
      // An open broadsheet (owner, 2 Dec: "fix the animation of NPCs reading"): two pages opened in a shallow V toward
      // the reader, the fold away from them, held at the outer edges (READ_*). The camera sees the outside pages: the
      // masthead and columns of print on the back page, a headline, a photo and print on the front.
      const print = (cx: number, cz: number, a: number, u: number, y: number, w: number, h: number, color: string): void => {
        // A mark on a page's outer face: page-local (u across, y up), lifted off the paper along its normal.
        const n = READ_PAGE_D / 2 + 0.002;
        b.box(cx + u * Math.cos(a) + n * Math.sin(a), y, cz - u * Math.sin(a) + n * Math.cos(a), w, h, 0.003, color, a, style);
      };
      for (const s of [-1, 1]) {
        const a = s * READ_PAGE_ANGLE;
        const cx = s * READ_PAGE_W / 2 * Math.cos(READ_PAGE_ANGLE);
        const cz = (READ_PAGE_W / 2) * Math.sin(READ_PAGE_ANGLE);
        b.box(cx, 0, cz, READ_PAGE_W, READ_PAGE_H, READ_PAGE_D, '#F2ECDD', a, style);
        const at = (u: number, y: number, w: number, h: number, color: string): void => print(cx, cz, a, u, y, w, h, color);
        const ox = 0;
        if (s < 0) {
          // The front page (on the reader's left, facing out): masthead, a rule, a headline, a photo and two columns.
          at(ox, 0.11, 0.16, 0.028, '#2B2622');
          at(ox, 0.088, 0.17, 0.004, '#2B2622');
          at(ox - 0.01, 0.07, 0.15, 0.014, '#4A4440');
          at(-0.035, 0.015, 0.09, 0.07, '#8C857A');
          for (let k = 0; k < 6; k++) at(0.052, 0.04 - k * 0.014, 0.06, 0.005, '#9C968C');
          for (let k = 0; k < 4; k++) at(-0.035, -0.04 - k * 0.014, 0.09, 0.005, '#9C968C');
          for (let k = 0; k < 4; k++) at(0.052, -0.054 - k * 0.014, 0.06, 0.005, '#9C968C');
        } else {
          // The back page: a headline and three columns of small print.
          at(ox, 0.1, 0.15, 0.012, '#4A4440');
          for (const cu of [-0.06, 0, 0.06]) for (let k = 0; k < 11; k++) at(cu, 0.075 - k * 0.016, 0.048, 0.005, '#9C968C');
        }
      }
      // The fold.
      b.box(0, 0, READ_PAGE_W * Math.sin(READ_PAGE_ANGLE), 0.006, READ_PAGE_H, 0.004, '#D9D1BF', 0, style);
      break;
    }
    case 'cup':
      b.cylinder(0, 0, 0, 0.045, 0.036, 0.08, PALETTE.porcelain, 10, 'y', style);
      b.cylinder(0, 0.035, 0, 0.038, 0.038, 0.012, '#9B6B45', 10, 'y', style);
      b.cylinder(0, -0.045, 0, 0.07, 0.07, 0.01, PALETTE.porcelain, 12, 'y', style);
      break;
    case 'stamp':
      b.cylinder(0, 0, 0, 0.022, 0.022, 0.1, '#6E5140', 8, 'y', style);
      b.cylinder(0, -0.065, 0, 0.045, 0.045, 0.03, '#C0485C', 10, 'y', style);
      break;
    case 'bundle':
      // A pillow or folded blanket hugged to the chest.
      b.rounded(0, 0, 0, 0.36, 0.22, 0.14, 0.06, '#FFFFFF', style);
      break;
    case 'ticket':
      // A train ticket waved overhead (session 24: travellers who missed the train), cream with a red band.
      b.box(0, 0, 0, 0.13, 0.08, 0.008, '#FBF3DF', 0, style);
      b.box(-0.035, 0, 0.0045, 0.025, 0.08, 0.002, '#C0485C', 0, { shade: 1 });
      break;
    case 'phone':
      // A phone held to the ear (rides in the right hand), its screen lit.
      b.rounded(0, 0, 0, 0.05, 0.13, 0.018, 0.008, '#25222B', style);
      b.box(0, 0.005, 0.0095, 0.038, 0.1, 0.002, '#9FD3E8', 0, { shade: 1 });
      break;
  }
  g = b.build();
  propCache.set(kind, g);
  return g;
}

/** Which prop goes with which action, and where it sits on the body (hand height, in front). */
/** How often a reader flicks the paper straight, and how long the flick takes (s). */
const READ_FLICK_EVERY = 4.6;
const READ_FLICK_SECONDS = 0.4;
/** The newspaper a guest reads (owner, 2 Dec): its middle in the body's frame, held open below the chin. */
const READ_Y = 0.63;
const READ_Z = 0.3;
/** The paper's tilt (rad): its top leans back toward the reader's eyes a little. */
const READ_TILT = -0.12;
/** Each page's size and how far it opens toward the reader from the fold (rad). */
const READ_PAGE_W = 0.2;
const READ_PAGE_H = 0.27;
const READ_PAGE_D = 0.008;
const READ_PAGE_ANGLE = 0.3;
/** The arms that hold it, solved once: each hand at a page's outer edge, half way up. */
const ACTION_PROPS: Partial<Record<CharacterAction, { kind: PropKind; pos: [number, number, number]; rot: [number, number, number] }>> = {
  sweep: { kind: 'broom', pos: [0.08, 0.46, 0.26], rot: [0.75, 0, 0] },
  skim: { kind: 'net', pos: [0.04, 0.62, 0.2], rot: [0.32, 0, 0] },
  read: { kind: 'paper', pos: [0, READ_Y, READ_Z], rot: [READ_TILT, 0, 0] },
  stamp: { kind: 'stamp', pos: [0.2, 0.6, 0.3], rot: [0, 0, 0] },
  hug: { kind: 'bundle', pos: [0, 0.58, 0.3], rot: [0, 0, 0] },
};

/**
 * The arm pose [pitch x, turn-out z, elbow e] that puts a hand at (tx, ty, tz) from its shoulder (the right arm; the
 * left mirrors it, `side` in the walk): a small coordinate search, cheap enough when the target changes; callers cache.
 */
let readHold: number[] | null = null;
function readPose(): number[] {
  if (readHold) return readHold;
  const edgeX = READ_PAGE_W * Math.cos(READ_PAGE_ANGLE) + 0.012;
  // The outer edges stand at the paper's own depth (the pages open forward to the fold).
  const edgeZ = READ_Z - 0.02;
  readHold = solveArm(edgeX - SHOULDER_X, READ_Y - SHOULDER_Y, edgeZ, [0, 0, 0]);
  return readHold;
}

function solveArm(tx: number, ty: number, tz: number, q: number[]): number[] {
  // The hand anchor's place for a pose, relative to the shoulder (the right arm; the left mirrors it): the arm is
  // turned out by z, then pitched by x, the forearm bent by e at the elbow (three's XYZ order).
  const err = (x: number, z: number, e: number): number => {
    const sy = ELBOW_Y + HAND_AT * Math.cos(e);
    const sz = HAND_AT * Math.sin(e);
    const px = -sy * Math.sin(z);
    const py0 = sy * Math.cos(z);
    const py = py0 * Math.cos(x) - sz * Math.sin(x);
    const pz = py0 * Math.sin(x) + sz * Math.cos(x);
    // Sideways counts most: a hand short of the side is a hand inside the load.
    return 12 * Math.max(0, tx - px) ** 2 + (px - tx) ** 2 + (py - ty) ** 2 + (pz - tz) ** 2 + 0.002 * (e + 1.1) ** 2;
  };
  q[0] = -0.5; q[1] = Math.asin(Math.max(-1, Math.min(1, tx / GRIP_REACH))); q[2] = -1.1;
  const lo = [-1.9, -0.25, -2.3];
  const hi = [0.2, 0.9, -0.05];
  let step = 0.4;
  let best = err(q[0], q[1], q[2]);
  for (let it = 0; it < 60 && step > 0.002; it++) {
    let moved = false;
    for (let k = 0; k < 3; k++) {
      for (const d of [step, -step]) {
        const old = q[k];
        q[k] = Math.max(lo[k], Math.min(hi[k], old + d));
        const e = err(q[0], q[1], q[2]);
        if (e < best) { best = e; moved = true; } else q[k] = old;
      }
    }
    if (!moved) step /= 2;
  }
  return q;
}

/**
 * A chibi character: merged body + separate legs (and arms for staff), a blob shadow, an optional speech
 * bubble, and an anchor where carried items stack.
 */
/** Session 67: how far an arm may be eased clear of the body at most (rad). */
const ARM_CLEAR_MAX = 1.1;
/** The sleeve's top, this far along the arm from the shoulder pivot, is tucked into the round shoulder by design. */
const SHOULDER_JOINT = 0.11;
/** Points along the arm's centre line: [on the forearm, height below its pivot, the limb's radius there]. */
const ARM_SAMPLES: [boolean, number, number][] = [[false, -0.12, 0.048], [false, -0.14, 0.048], [false, ELBOW_Y + 0.02, 0.046], [false, ELBOW_Y, 0.046], [true, -0.03, 0.043], [true, -0.06, 0.043], [true, -0.09, 0.042], [true, -0.12, 0.042], [true, HAND_Y - ELBOW_Y + 0.03, 0.045], [true, HAND_Y - ELBOW_Y, 0.048], [true, HAND_Y - ELBOW_Y - 0.035, 0.045]];
/** Points along the leg: [on the shin, height below its pivot, forward] (the shoe's toe and heel too); the leg's radius is the look's. */
const ARM_SAMPLE_COUNT = ARM_SAMPLES.length;
const ARM_ON_FORE = Uint8Array.from(ARM_SAMPLES, (x) => (x[0] ? 1 : 0));
const ARM_Y = Float64Array.from(ARM_SAMPLES, (x) => x[1]);
const ARM_R = Float64Array.from(ARM_SAMPLES, (x) => x[2]);
const LEG_SAMPLES: [boolean, number, number, number][] = [[false, -0.06, 0, 0], [false, -0.1, 0, 0], [false, -0.14, 0, 0], [false, -0.18, 0, 0], [false, KNEE_Y, 0, 0], [true, -0.04, 0, 0], [true, -0.08, 0, 0], [true, -0.12, 0, 0], [true, -0.16, 0, 0.06], [true, -0.13, 0.07, 0.035], [true, -0.15, 0.115, 0.03], [true, -0.17, 0.13, 0.03], [true, -0.15, -0.045, 0.03], [true, -0.2, -0.05, 0.03], [true, -0.19, 0.06, 0.05], [true, -0.02, 0, 0], [false, -0.2, 0, 0]];

/**
 * Bags in the hands (owner: "I liked before how he had two bags in each hand"): a suitcase hangs from each hand by its
 * handle, at this size, and a second one in the same hand hangs beside it on the outside. The arm is held out just far
 * enough that the inner case clears the hips, the legs and whatever hangs below the waist (BAG_CLEAR).
 */
export const BAG_SCALE = 0.55;
/** The case's depth across the body (the suitcase model is 0.34 m deep; it hangs turned along the body). */
export const BAG_DEPTH = 0.34 * BAG_SCALE;
/** How far below the middle of the mitten the top of the case's handle sits (the bar through the closed hand). */
export const BAG_HANDLE_IN = 0.024;
/** The gap left between the inner case and the body below the waist. */
const BAG_CLEAR = 0.035;
/** The arm's length to the middle of the hand, for working out how far out to hold it. */
const ARM_TO_HAND = 0.32;
/** The stack anchor's depth in front of the body (m), and where the carrying hands take its bottom item: this far up
 * its side and this far in from its back (the solve gets as close as the arm reaches). */
const STACK_Z = 0.29;
const HOLD_UNDER = 0.04;
const HOLD_BEHIND = -0.02;
/** The hand anchor: the middle of the mitten, below the elbow. */
const HAND_AT = HAND_Y - ELBOW_Y + 0.025;

/**
 * Session 69, the porter's trolley: the arm's pose on its handle (pitch, out-angle, elbow) and where that puts the hand
 * (the same arm geometry as `holdPose`), so the handle bar is made to meet the hands.
 */
const TROLLEY_ARM = [-0.6, 0.1, -0.5] as const;
const TROLLEY_HAND = ((): { x: number; y: number; z: number } => {
  const [x, z, e] = TROLLEY_ARM;
  const sy = ELBOW_Y + HAND_AT * Math.cos(e);
  const sz = HAND_AT * Math.sin(e);
  const py0 = sy * Math.cos(z);
  return { x: SHOULDER_X - sy * Math.sin(z), y: SHOULDER_Y + py0 * Math.cos(x) - sz * Math.sin(x), z: py0 * Math.sin(x) + sz * Math.cos(x) };
})();
let trolleyGeo: THREE.BufferGeometry | null = null;
/** The porter's platform trolley: a walnut deck on four small wheels, brass side rails and a handle bar at the hands. */
function trolleyGeometry(): THREE.BufferGeometry {
  if (trolleyGeo) return trolleyGeo;
  const b = new GeoBuilder();
  const brass = { surface: 'brass' as const, shade: 1 };
  const h = TROLLEY_HAND;
  const deckZ0 = h.z + 0.08;
  const deckZ1 = deckZ0 + 0.62;
  const half = 0.27;
  b.box(0, 0.13, (deckZ0 + deckZ1) / 2, half * 2, 0.04, deckZ1 - deckZ0, PALETTE.walnut, 0, { shade: 0.9, surface: 'wood' });
  for (const x of [-half + 0.06, half - 0.06]) for (const z of [deckZ0 + 0.08, deckZ1 - 0.08]) b.cylinder(x, 0.055, z, 0.055, 0.055, 0.04, PALETTE.ink, 10, 'x', { shade: 0.8 });
  // The side rails and the front post at each corner.
  for (const x of [-half, half]) {
    b.box(x, 0.3, (deckZ0 + deckZ1) / 2, 0.022, 0.022, deckZ1 - deckZ0, PALETTE.brass, 0, brass);
    b.box(x, 0.22, deckZ1 - 0.012, 0.022, 0.18, 0.022, PALETTE.brass, 0, brass);
    // The back upright, leaning from the deck up to the handle.
    const dy = h.y - 0.15;
    const dz = h.z + 0.01 - (deckZ0 + 0.01);
    b.add(new THREE.BoxGeometry(0.024, Math.hypot(dy, dz), 0.024), PALETTE.brass, x, (h.y + 0.15) / 2, (h.z + deckZ0) / 2 + 0.01, Math.atan2(dz, dy), 0, 0, brass);
  }
  b.cylinder(0, h.y, h.z + 0.01, 0.019, 0.019, half * 2 + 0.06, PALETTE.brass, 10, 'x', brass);
  trolleyGeo = b.build();
  return trolleyGeo;
}
/** The ground speed (m/s) the walk cycle is drawn at, at most, while `runGait` is 0. */
const WALK_ANIM_SPEED = 2.6;

export class CharacterView {
  /** 0 keeps the walk cycle at a walk whatever the pace (the conductor before any speed upgrade), 1 lets it run. */
  runGait = 1;
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly stackAnchor = new THREE.Object3D();
  /** Where a bag in each hand hangs from (children of the elbows, turned each frame so what hangs from them hangs straight). */
  readonly handAnchors: THREE.Object3D[] = [];
  /** Where a carried surfboard rides: on its edge under the left arm, pointing the way they walk. */
  readonly boardAnchor = new THREE.Object3D();
  /** Session 69: the porter's luggage trolley, on the floor in front of them (bags ride on its deck). */
  readonly trolleyAnchor = new THREE.Object3D();
  private trolleyMesh: THREE.Mesh | null = null;
  private pushing = false;
  private readonly legs: THREE.Object3D[] = [];
  private readonly arms: THREE.Object3D[] = [];
  private readonly shadow: THREE.Mesh;
  private bubble: THREE.Sprite | null = null;
  private bubbleKey = '';
  private phase = Math.random() * 10;
  private carrying = false;
  private pose: 'stand' | 'sleep' | 'sit' | 'lounge' = 'stand';
  /** Standing (or walking), not sitting, lying or lounging. */
  get standing(): boolean {
    return this.pose === 'stand';
  }
  private bubbleTime = 0;
  private bubbleBaseY = 1.85;
  private bubbleZ = 0;
  /** Session 38b: the face in the bubble (null for a plain icon bubble) and whether it is the wide mood bubble. */
  private bubbleMood: Mood | null = null;
  private bubbleWide = false;
  private squash = 0;
  /** Session 38b: the walk's swing and forward lean, eased in and out. */
  private swingNow = 0;
  /** The way the character faces (radians about y): the root's rotation is always (tilt, yaw, 0), written whole. */
  private yaw = 0;
  /** The train's sway, for those aboard and awake. */
  private tilt(): number {
    return this.pose === 'sleep' || !this.leans ? 0 : CharacterView.lean;
  }
  private leanNow = 0;
  private blanket: THREE.Mesh | null = null;
  private eyelids: THREE.Mesh | null = null;
  /** The current action and how much longer it lasts (callers refresh it while it goes on). */
  private action: CharacterAction = 'none';
  private actionTime = 0;
  private actionClock = 0;
  private readonly props = new Map<PropKind, THREE.Mesh>();
  private readonly inHand = new Map<PropKind, THREE.Mesh>();
  /** The whole train's sway (radians about x): everyone lurches when it brakes or pulls away. */
  static lean = 0;
  /** Aboard the train (sways with it); people on the platform or by the line stand still. */
  leans = true;
  /** When set (the game sets it), every character is drawn through this batch: one draw for the crowd. */
  static batch: CharacterBatch | null = null;

  private readonly bodyMesh: THREE.Mesh;
  private readonly headMesh: THREE.Mesh;
  /** Character pass 2: the neck, knees and elbows (each a pivot below its hip, shoulder or the body). */
  private readonly head = new THREE.Object3D();
  private readonly knees: THREE.Object3D[] = [];
  private readonly elbows: THREE.Object3D[] = [];
  private readonly thighMeshes: THREE.Mesh[] = [];
  private readonly shinMeshes: THREE.Mesh[] = [];
  private readonly upperMeshes: THREE.Mesh[] = [];
  private readonly foreMeshes: THREE.Mesh[] = [];

  constructor(public look: CharacterLook, scale = 1) {
    // Debug tools (the clip detector) find a figure's view, and so its pose, from its root.
    Object.defineProperty(this.root.userData, 'view', { value: this, enumerable: false });
    this.root.add(this.body);
    for (const side of [-1, 1] as const) {
      const pivot = new THREE.Object3D();
      pivot.position.set(side * 0.078, HIP_Y, 0);
      const thigh = castsShadow(new THREE.Mesh(thighGeometryFor(look), MATERIALS.character));
      pivot.add(thigh);
      const knee = new THREE.Object3D();
      knee.position.y = KNEE_Y;
      const shin = castsShadow(new THREE.Mesh(shinGeometryFor(look), MATERIALS.character));
      knee.add(shin);
      pivot.add(knee);
      this.body.add(pivot);
      this.legs.push(pivot);
      this.knees.push(knee);
      this.thighMeshes.push(thigh);
      this.shinMeshes.push(shin);
    }
    this.skirt = (SKIRTS as Record<string, [number, number][]>)[figureOf(look).outfit] ?? null;
    this.legRadius = figureOf(look).outfit === 'coat' ? 0.068 : 0.04;
    this.bodyMesh = castsShadow(new THREE.Mesh(bodyGeometry(look), MATERIALS.character));
    this.body.add(this.bodyMesh);
    this.head.position.y = NECK_Y;
    this.headMesh = castsShadow(new THREE.Mesh(headGeometry(look), MATERIALS.character));
    this.head.add(this.headMesh);
    this.body.add(this.head);

    for (const side of [-1, 1] as const) {
      const pivot = new THREE.Object3D();
      pivot.position.set(side * SHOULDER_X, SHOULDER_Y, 0);
      const upper = castsShadow(new THREE.Mesh(upperArmGeometryFor(look), MATERIALS.character));
      pivot.add(upper);
      const elbow = new THREE.Object3D();
      elbow.position.y = ELBOW_Y;
      const fore = castsShadow(new THREE.Mesh(forearmGeometryFor(look, side), MATERIALS.character));
      elbow.add(fore);
      pivot.add(elbow);
      const hand = new THREE.Object3D();
      hand.position.y = HAND_AT;
      elbow.add(hand);
      this.handAnchors.push(hand);
      pivot.rotation.z = side * 0.1;
      this.body.add(pivot);
      this.arms.push(pivot);
      this.elbows.push(elbow);
      this.upperMeshes.push(upper);
      this.foreMeshes.push(fore);
    }

    this.stackAnchor.position.set(0, STACK_BASE_Y, STACK_Z);
    this.body.add(this.stackAnchor);
    this.measureFigure();
    this.boardAnchor.position.set(-0.27, 0.43, 0.04);
    this.body.add(this.boardAnchor);
    this.root.add(this.trolleyAnchor);

    this.shadow = new THREE.Mesh(SHADOW_GEOMETRY, MATERIALS.shadow);
    this.shadow.userData.noAudit = true;
    this.shadow.position.y = 0.012;
    this.root.add(this.shadow);
    this.root.scale.setScalar(scale);
    CharacterView.batch?.register(this.root);
  }

  /**
   * The first-person build: the body is not drawn (the camera is its eyes), only what it carries, with the stack held
   * low in front of the eyes (`stackY`, `stackZ`, in the figure's own scale).
   */
  firstPerson(stackY: number, stackZ: number): void {
    this.stackAnchor.position.set(0, stackY - this.body.position.y, stackZ);
    const keep = (o: THREE.Object3D): boolean => {
      for (let n: THREE.Object3D | null = o; n && n !== this.root; n = n.parent) {
        if (n === this.stackAnchor || n === this.boardAnchor || n === this.trolleyAnchor || this.handAnchors.includes(n)) return true;
      }
      return false;
    };
    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite) {
        if (!keep(o)) o.visible = false;
      }
    });
  }

  /** Changes outfit in place (geometry is cached per look, so this is cheap after the first time). */
  setLook(look: CharacterLook): void {
    this.look = look;
    this.skirt = (SKIRTS as Record<string, [number, number][]>)[figureOf(look).outfit] ?? null;
    this.legRadius = figureOf(look).outfit === 'coat' ? 0.068 : 0.04;
    this.bodyMesh.geometry = bodyGeometry(look, this.pose === 'sit' || this.pose === 'lounge');
    this.headMesh.geometry = headGeometry(look);
    this.thighMeshes.forEach((m) => (m.geometry = thighGeometryFor(look)));
    this.shinMeshes.forEach((m) => (m.geometry = shinGeometryFor(look)));
    this.upperMeshes.forEach((m) => (m.geometry = upperArmGeometryFor(look)));
    this.foreMeshes.forEach((m, i) => (m.geometry = forearmGeometryFor(look, i === 0 ? -1 : 1)));
    this.measureFigure();
  }

  /**
   * Owner ("the player animation looks stiff when walking, it glitches"): measured, the hands jumped up to 24 cm in a
   * single frame while walking. The arms hung at 0.1 rad, inside the chest by design, so the clearance push (keepClear)
   * ran on every frame, and the way it pushed (forward or out) flipped as the arm swung through. Each figure now finds
   * the angle its arm rests at clear of its own body (bisection), so a walking arm swings free and the push is left for
   * the poses that need it; also where its face is (a tall stack in front is kept clear of it) and how far out a bag
   * in the hand must hang to clear what is below the waist.
   */
  private measureFigure(): void {
    const arm = this.arms[1];
    const elbow = this.elbows[1];
    const x = arm.rotation.x;
    const z = arm.rotation.z;
    const e = elbow.rotation.x;
    arm.rotation.x = 0;
    elbow.rotation.x = -0.18;
    let lo = 0;
    let hi = 0.9;
    for (let k = 0; k < 14; k++) {
      const mid = (lo + hi) / 2;
      arm.rotation.z = mid;
      if (this.armDepth(1) > 0) lo = mid; else hi = mid;
    }
    this.restZ = hi + 0.015;
    arm.rotation.set(x, 0, z);
    elbow.rotation.x = e;
    // The widest the body gets where a bag hangs (from the hand down to a case's height below it).
    let r = 0;
    for (let y = 0.18; y <= 0.5; y += 0.01) r = Math.max(r, this.solidRadius(y), 0.078 + this.legRadius + 0.03);
    this.bagR = r;
    // The longest stride the cloth below the waist allows, over a whole walk cycle (the knee as the walk bends it).
    this.strideCap = 9;
    const skirt = this.skirt;
    if (skirt) {
      const lx = [this.legs[0].rotation.x, this.legs[1].rotation.x];
      const kx = [this.knees[0].rotation.x, this.knees[1].rotation.x];
      const fits = (cap: number): boolean => {
        for (let k = 0; k < 32; k++) {
          const ph = (k / 32) * Math.PI * 2;
          const sn = Math.sin(ph);
          const cs = Math.cos(ph);
          this.legs[0].rotation.x = sn * cap;
          this.legs[1].rotation.x = -sn * cap;
          this.knees[0].rotation.x = 0.04 + Math.max(0, -cs) * cap * 1.3 + Math.max(0, sn) * cap * 0.25;
          this.knees[1].rotation.x = 0.04 + Math.max(0, cs) * cap * 1.3 + Math.max(0, -sn) * cap * 0.25;
          if (this.legOutside(0, skirt) || this.legOutside(1, skirt)) return false;
        }
        return true;
      };
      let lo = 0;
      let hi = 0.8;
      for (let k = 0; k < 12; k++) {
        const mid = (lo + hi) / 2;
        if (fits(mid)) lo = mid; else hi = mid;
      }
      this.strideCap = lo;
      for (let i = 0; i < 2; i++) { this.legs[i].rotation.x = lx[i]; this.knees[i].rotation.x = kx[i]; }
    }
    const g = this.headMesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    this.faceFront = g.boundingBox!.max.z;
    this.faceLow = NECK_Y + g.boundingBox!.min.y;
  }
  /** The longest stride (leg swing, rad) the cloth below the waist allows (measured per figure). */
  private strideCap = 9;
  /** The arm's resting angle out from the body, clear of it (rad; measured per figure). */
  private restZ = 0.3;
  /** The body's widest radius where a bag hangs (m). */
  private bagR = 0.16;
  /** How far forward the face (and a hat's brim) reaches in the body's frame, and the height its lowest point is at. */
  faceFront = 0.24;
  faceLow = 0.8;
  /** Bags in each hand (0, 1 or 2). */
  private readonly handBags = [0, 0];

  /** Bags hanging from the hands: how many in the left (0) and the right (1). */
  setHandBags(left: number, right: number): void {
    this.handBags[0] = left;
    this.handBags[1] = right;
  }

  /** The arm angle out from the body that holds `n` bags clear of it. */
  private bagAbduct(n: number): number {
    const handX = this.bagR + BAG_CLEAR + (n >= 2 ? BAG_DEPTH : BAG_DEPTH / 2);
    return Math.max(this.restZ, Math.asin(Math.min(0.95, (handX - SHOULDER_X) / ARM_TO_HAND)));
  }
  /** The arm's carrying pose (pitch, out-angle, elbow) for the current grip, solved once per grip. */
  private holdKey = '';
  private readonly hold = [-0.5, 0.3, -1.1];
  private holdPose(): number[] {
    const tx = this.gripHalf + GRIP_OUTSIDE - SHOULDER_X;
    const ty = STACK_BASE_Y + HOLD_UNDER - SHOULDER_Y;
    const tz = STACK_Z + this.stackReach - HOLD_BEHIND;
    const key = `${tx.toFixed(3)} ${tz.toFixed(3)}`;
    if (key === this.holdKey) return this.hold;
    this.holdKey = key;
    return solveArm(tx, ty, tz, this.hold);
  }
  /** Which way each arm was last pushed clear (forward or out), held so it never flips back and forth. */
  private readonly armFront = [false, false];
  /** How much a tall stack in front has been moved forward to clear the face (m); the arms reach for it. */
  stackReach = 0;

  /** Leg pivots (for footwear attachments) and the body group (for chest and shoulder gear). */
  get legPivots(): readonly THREE.Object3D[] {
    return this.legs;
  }

  /** The knees (footwear rides on the shin: its sole is `LEG_LENGTH + KNEE_Y` below the knee). */
  get kneePivots(): readonly THREE.Object3D[] {
    return this.knees;
  }

  private lastStrideSide = true;
  private footfall = false;

  /** True once each time a foot has landed in the walk cycle since the last call (footstep sounds follow it). */
  takeFootfall(): boolean {
    const f = this.footfall;
    this.footfall = false;
    return f;
  }

  /**
   * Riding a scooter (session 36, owner: "the player just stands on top of it"): the front foot on the deck, the
   * back foot kicking off the floor in a rhythm while moving, hands on the handlebar, a lean into the ride.
   */
  riding = false;
  /** How high the deck stands off the floor while riding. */
  rideLift = 0;
  private kick = 0;
  /** Right arm up, waving (onlookers by the line, the station master's flag). */
  waving = false;
  private waveTime = Math.random() * 10;

  /** Puts something in the right hand (a flag, a balloon); it follows the arm, waving included. */
  holdInRightHand(object: THREE.Object3D): void {
    object.position.y += HAND_Y - ELBOW_Y;
    this.elbows[1].add(object);
  }

  setPosition(x: number, y: number, z: number): void {
    this.root.position.set(x, y, z);
  }

  setFacing(angle: number): void {
    // The whole rotation, never one angle of it: an Euler read back from a quaternion (render interpolation puts poses
    // back that way) may hold a turn as (π, π − y, π), and writing y alone into that turns the figure upside down.
    this.yaw = angle;
    this.root.rotation.set(this.tilt(), angle, 0);
  }

  /**
   * What the figure is carrying, which sets the arms (character pass 2): a stack held out in front on bent arms (the
   * forearms under it), a surfboard tucked under the left arm, a box on the right shoulder steadied by the right hand.
   */
  setCarrying(carrying: boolean, board = false, box = false): void {
    this.carrying = carrying;
    this.carryBoard = board;
    this.carryBox = box;
  }

  /**
   * Session 69 (the Stage B list: "the porter's trolley"): pushing the luggage trolley, both hands on its brass handle,
   * the bags on its deck. The trolley is there only while it carries something.
   */
  setTrolley(on: boolean): void {
    if (on === this.pushing) return;
    this.pushing = on;
    if (on) {
      this.trolleyMesh ??= new THREE.Mesh(trolleyGeometry(), MATERIALS.solid);
      this.trolleyMesh.userData.shared = true;
      this.trolleyAnchor.add(this.trolleyMesh);
    } else if (this.trolleyMesh) this.trolleyAnchor.remove(this.trolleyMesh);
  }

  /**
   * How wide what is carried in front is (its half width, metres): the hands take it by its sides, just outside them
   * (owner: "holds and picks up things in a glitched manner… zero clipping": the hands used to meet in the middle,
   * inside the tray, the crate or the suitcase).
   */
  setGrip(halfWidth: number): void {
    this.gripHalf = halfWidth;
  }
  private gripHalf = 0.12;
  private carryBoard = false;
  private carryBox = false;
  /** How many things are on the stack (a tall one makes the figure lean back to balance it). */
  stackCount = 0;
  /** Eased joint targets (knees and elbows), so every pose change is quick but never a snap. */
  private readonly kneeNow = [0, 0];
  private readonly elbowNow = [-0.12, -0.12];
  private readonly kneeAim = [0, 0];
  private readonly elbowAim = [-0.12, -0.12];
  private headYaw = 0;
  private headPitch = 0;

  /**
   * Do something for a moment (`seconds`), or keep doing it by calling every frame: the cleaner sweeps
   * while they clean, the porter stamps while checking in. Props appear only while the action runs.
   */
  /** The ground speed this frame (for gestures that are only made standing). */
  private gaitSpeed = 0;

  act(action: CharacterAction, seconds = 0.25): void {
    const same = action === this.action;
    if (SNAP_ACTIONS.has(action)) {
      // A snap move starts over each time (a dip per item), unless it has only just begun.
      const length = SNAP_SECONDS[action] ?? seconds;
      if (!same || this.actionClock > length * 0.45) this.actionClock = 0;
      this.action = action;
      this.actionTime = length - this.actionClock;
      return;
    }
    // A snap move in progress finishes before an ordinary action takes the arms.
    if (SNAP_ACTIONS.has(this.action) && this.actionTime > 0) return;
    if (!same) this.actionClock = 0;
    this.action = action;
    this.actionTime = Math.max(same ? this.actionTime : 0, seconds);
  }

  get currentAction(): CharacterAction {
    return this.action;
  }

  private showProp(kind: PropKind | null): void {
    for (const [k, mesh] of this.props) mesh.visible = k === kind;
    if (!kind || this.props.has(kind)) return;
    const spec = Object.values(ACTION_PROPS).find((p) => p?.kind === kind);
    if (!spec) return;
    const mesh = new THREE.Mesh(propGeometry(kind), MATERIALS.character);
    mesh.userData.shared = true;
    mesh.castShadow = true;
    mesh.position.set(...spec.pos);
    mesh.rotation.set(...spec.rot);
    this.body.add(mesh);
    this.props.set(kind, mesh);
  }

  /** The tea cup and the phone ride in the right hand (they follow the arm up to the mouth or the ear). */
  private showInHand(kind: PropKind | null): void {
    if (kind && !this.inHand.has(kind)) {
      const mesh = new THREE.Mesh(propGeometry(kind), MATERIALS.character);
      mesh.userData.shared = true;
      mesh.position.set(0, HAND_Y - ELBOW_Y + (kind === 'phone' ? -0.03 : kind === 'ticket' ? -0.08 : -0.03), kind === 'phone' ? 0.03 : 0.06);
      this.elbows[1].add(mesh);
      this.inHand.set(kind, mesh);
    }
    for (const [k, mesh] of this.inHand) mesh.visible = k === kind;
  }

  /** Arms, body and props for the current action (after the walk cycle has had its say). */
  private applyAction(dt: number): void {
    if (this.actionTime > 0) {
      this.actionTime -= dt;
      this.actionClock += dt;
      if (this.actionTime <= 0) this.action = 'none';
    }
    // Zero clipping: a counter gesture (stamping a ticket, working a machine) belongs to someone standing at the
    // counter. A job's area is generous, so it could carry on while walking past, the arm out through the wall.
    if (this.gaitSpeed > GESTURE_WALK_SPEED && COUNTER_GESTURES.has(this.action)) {
      this.showProp(null);
      this.showInHand(null);
      return;
    }
    const a = this.action;
    const spec = ACTION_PROPS[a];
    this.showProp(spec ? spec.kind : null);
    this.showInHand(a === 'sip' ? 'cup' : a === 'phone' ? 'phone' : a === 'waveTicket' ? 'ticket' : null);
    if (a === 'none') return;
    const t = this.actionClock;
    const ease = Math.min(1, dt * 16);
    const aim = (i: number, x: number, z: number, elbow = -0.35): void => {
      this.arms[i].rotation.x += (x - this.arms[i].rotation.x) * ease;
      this.arms[i].rotation.z += (z - this.arms[i].rotation.z) * ease;
      this.elbowAim[i] = elbow;
    };
    // Owner, 30 Nov ("picking up multiple things… is getting clipped"): with something already in the hands (a stack,
    // bags, a board, the trolley) the take and the hand-over keep the holding arms and an upright body (tipping forward
    // drove the head into the stack and the hands through it) and only bob at the knees.
    const bags = this.handBags[0] + this.handBags[1] > 0;
    const holding = this.carrying || this.carryBoard || this.carryBox || this.pushing || bags;
    if (holding && (a === 'pickup' || a === 'place')) {
      // Bags hanging at the sides take no dip at all (the bent knees came up into them).
      if (bags && !this.carrying) return;
      const k = Math.sin(Math.min(1, t / (SNAP_SECONDS[a] ?? 0.34)) * Math.PI);
      const still = this.swingNow < 0.2 ? 1 : 0.45;
      const dip = a === 'pickup' ? 1 : 0.5;
      this.kneeAim[0] = Math.max(this.kneeAim[0], 0.45 * k * still * dip);
      this.kneeAim[1] = Math.max(this.kneeAim[1], 0.45 * k * still * dip);
      this.legs[0].rotation.x -= 0.22 * k * still * dip;
      this.legs[1].rotation.x -= 0.22 * k * still * dip;
      this.body.position.y -= 0.04 * k * still * dip;
      return;
    }
    switch (a) {
      case 'pickup': {
        // A quick dip to take something: knees bend, the body tips forward, both hands reach down and in, then up again.
        const k = Math.sin(Math.min(1, t / (SNAP_SECONDS.pickup ?? 0.34)) * Math.PI);
        const still = this.swingNow < 0.2 ? 1 : 0.45;
        aim(0, -0.75 * k, 0.12, -0.55 * k - 0.1);
        aim(1, -0.75 * k, -0.12, -0.55 * k - 0.1);
        this.kneeAim[0] = Math.max(this.kneeAim[0], 0.75 * k * still);
        this.kneeAim[1] = Math.max(this.kneeAim[1], 0.75 * k * still);
        this.legs[0].rotation.x -= 0.38 * k * still;
        this.legs[1].rotation.x -= 0.38 * k * still;
        this.body.position.y -= 0.075 * k * still;
        this.body.rotation.x += 0.32 * k;
        this.headPitch = 0.22 * k;
        break;
      }
      case 'place': {
        // Handing over or setting down: a step of the body forward and both hands out, palms up, then back.
        const k = Math.sin(Math.min(1, t / (SNAP_SECONDS.place ?? 0.32)) * Math.PI);
        aim(0, -1.25 * k, 0.15 * k, -0.25 - 0.2 * (1 - k));
        aim(1, -1.25 * k, -0.15 * k, -0.25 - 0.2 * (1 - k));
        this.body.rotation.x += 0.16 * k;
        this.body.position.y -= 0.02 * k;
        this.headPitch = 0.12 * k;
        break;
      }
      case 'cheer': {
        // A little celebration: arms flung up and a hop or two.
        const d = SNAP_SECONDS.cheer ?? 0.95;
        const up = Math.min(1, t / 0.12) * Math.min(1, (d - t) / 0.18 + 0.2);
        aim(0, -2.85 * up, 0.42 * up, -0.25);
        aim(1, -2.85 * up, -0.42 * up, -0.25);
        const hop = Math.max(0, Math.sin(t * 13)) * Math.max(0, 1 - t / d);
        this.body.position.y += hop * 0.07;
        this.kneeAim[0] = Math.max(this.kneeAim[0], (1 - hop) * 0.25 * up);
        this.kneeAim[1] = Math.max(this.kneeAim[1], (1 - hop) * 0.25 * up);
        this.headPitch = -0.18 * up;
        break;
      }
      case 'work': {
        // Busy hands at a counter (making a drink, writing a ticket): both forearms forward at waist height, working.
        const w1 = Math.sin(t * 9);
        aim(0, -0.55 + w1 * 0.08, 0.12, -1.05 - w1 * 0.12);
        aim(1, -0.55 - w1 * 0.08, -0.12, -1.05 + w1 * 0.12);
        this.body.rotation.x += 0.08;
        this.headPitch = 0.2;
        break;
      }
      case 'sweep':
        // Both hands on the broom, a side-to-side sweep from the hips.
        aim(0, -0.55, 0.45, -0.55);
        aim(1, -0.45, -0.35, -0.6);
        this.kneeAim[0] = 0.18;
        this.kneeAim[1] = 0.18;
        this.headPitch = 0.25;
        this.body.rotation.y = Math.sin(t * 7) * 0.32;
        this.body.position.y -= 0.03;
        break;
      case 'skim':
        // Both hands forward on the pole, leaning over the water, drawing the net slowly from side to side.
        aim(0, -1.0, 0.25, -0.5);
        aim(1, -0.95, -0.2, -0.55);
        this.kneeAim[0] = 0.22;
        this.kneeAim[1] = 0.12;
        this.headPitch = 0.35;
        this.body.rotation.x += 0.12;
        this.body.rotation.y = Math.sin(t * 2.6) * 0.42;
        break;
      case 'read': {
        // Both hands at the paper's outer edges (solved, so they hold it; the old pose crossed the arms at the chin and
        // left the paper floating), the eyes running along the lines, and now and then a flick to straighten it.
        const hold = readPose();
        const c = t % READ_FLICK_EVERY;
        const flick = c < READ_FLICK_SECONDS ? Math.sin((c / READ_FLICK_SECONDS) * Math.PI) : 0;
        aim(0, hold[0] - flick * 0.08, -hold[1], hold[2]);
        aim(1, hold[0] - flick * 0.08, hold[1], hold[2]);
        this.headPitch = 0.34;
        this.headYaw = Math.sin(t * 1.7) * 0.1;
        this.body.rotation.x += Math.sin(t * 1.1) * 0.015;
        const paper = this.props.get('paper');
        if (paper) {
          paper.position.y = READ_Y + flick * 0.025;
          paper.rotation.x = READ_TILT - flick * 0.1;
        }
        break;
      }
      case 'sip': {
        // Lift, sip, lower, on a slow loop.
        const cycle = t % 2.2;
        const up = cycle < 0.35 ? cycle / 0.35 : cycle < 1.1 ? 1 : cycle < 1.45 ? 1 - (cycle - 1.1) / 0.35 : 0;
        aim(1, -0.5 - up * 0.55, -0.3 * up, -0.6 - up * 1.55);
        this.headPitch = -0.12 * up;
        break;
      }
      case 'watch': {
        const raised = t % 3.6 < 1.4;
        aim(0, raised ? -0.9 : 0, raised ? 0.55 : 0.1, raised ? -1.35 : -0.15);
        if (raised) this.body.rotation.x += 0.06;
        this.headPitch = raised ? 0.35 : 0;
        break;
      }
      case 'wash':
        aim(0, -0.7 + Math.sin(t * 11) * 0.12, 0.3, -0.75);
        aim(1, -0.7 - Math.sin(t * 11) * 0.12, -0.3, -0.75);
        this.headPitch = 0.3;
        break;
      case 'stamp': {
        const down = Math.max(0, Math.sin(t * 9));
        aim(1, -0.9 + down * 0.5, -0.2, -0.7 + down * 0.3);
        this.headPitch = 0.25;
        const stamp = this.props.get('stamp');
        if (stamp) stamp.position.y = 0.6 - down * 0.12;
        break;
      }
      case 'hug':
        aim(0, -0.8, 0.5, -1.1);
        aim(1, -0.8, -0.5, -1.1);
        this.headPitch = 0.15;
        this.body.rotation.z = Math.sin(t * 2.5) * 0.06;
        break;
      case 'wave':
        aim(1, -2.75, 0.25 + Math.sin(t * 9) * 0.25, -0.35 + Math.sin(t * 9) * 0.35);
        break;
      case 'stomp': {
        // Fix list 4.1: missed the train and storming off: fists low and pumping, leaning into each heavy step.
        const beat = Math.sin(t * 10);
        aim(0, beat * 0.7, 0.18, -1.2);
        aim(1, -beat * 0.7, -0.18, -1.2);
        this.headPitch = 0.25;
        this.body.position.y += Math.abs(beat) * 0.07;
        this.body.rotation.x += 0.2;
        this.body.rotation.z = beat * 0.07;
        break;
      }
      case 'waveTicket':
        // Waving the ticket overhead, a little hop now and then: "wait for me!"
        aim(1, -2.85, 0.2 + Math.sin(t * 10) * 0.3, -0.3 + Math.sin(t * 10) * 0.3);
        this.body.position.y += Math.max(0, Math.sin(t * 5)) * 0.04;
        break;
      case 'look': {
        // Looking about: a slow turn one way, a pause, then the other (hands behind the back).
        aim(0, 0.35, 0.05, -0.6);
        aim(1, 0.35, -0.05, -0.6);
        const k = t % 5;
        const side = k < 1.2 ? Math.sin((k / 1.2) * Math.PI * 0.5) : k < 2.4 ? 1 : k < 3.6 ? Math.cos(((k - 2.4) / 1.2) * Math.PI) : -1 + Math.min(1, (k - 3.6) / 1.4);
        this.body.rotation.y = side * 0.25;
        this.headYaw = side * 0.55;
        break;
      }
      case 'phone':
        // On the phone: the hand at the ear, the other on the hip, a nod now and then.
        aim(1, -0.35, -0.4, -2.35);
        aim(0, 0.15, 0.4, -1.2);
        this.headYaw = -0.15;
        this.body.rotation.x += Math.max(0, Math.sin(t * 2.2)) * 0.06;
        break;
      case 'chat': {
        // Talking with their hands: one gesture, then the other, a little bob.
        const g = Math.sin(t * 4.2);
        aim(0, -0.45 - Math.max(0, g) * 0.4, 0.35, -0.8 - Math.max(0, g) * 0.5);
        aim(1, -0.45 - Math.max(0, -g) * 0.4, -0.35, -0.8 - Math.max(0, -g) * 0.5);
        this.headYaw = Math.sin(t * 0.9) * 0.2;
        this.body.position.y += Math.abs(Math.sin(t * 4.2)) * 0.015;
        break;
      }
      case 'tipCap': {
        // Owner, 30 Nov ("fun idle animations when the player is standing"): a finger to the cap's peak and a nod.
        const k = Math.min(1, t / 0.3) * Math.max(0, Math.min(1, (1.4 - t) / 0.35));
        aim(1, -2.25 * k, -0.42 * k, -1.75 * k);
        this.headPitch = 0.18 * k * (0.6 + 0.4 * Math.sin(Math.min(1, t / 0.9) * Math.PI));
        this.headYaw = -0.12 * k;
        break;
      }
      case 'heels': {
        // Hands behind the back, rocking up onto the toes and back down, as a conductor waits on a platform.
        aim(0, 0.35, 0.05, -0.6);
        aim(1, 0.35, -0.05, -0.6);
        const up = Math.max(0, Math.sin(t * 4.4));
        this.body.position.y += up * 0.03;
        this.body.rotation.x += up * 0.05;
        this.headPitch = -0.08 * up;
        break;
      }
      case 'jig': {
        // A little two-step: a hop from foot to foot, elbows out and swinging, the head bobbing along.
        const beat = Math.sin(t * 8);
        aim(0, beat * 0.45, 0.32, -1.35);
        aim(1, -beat * 0.45, -0.32, -1.35);
        this.kneeAim[0] = Math.max(this.kneeAim[0], Math.max(0, beat) * 0.6);
        this.kneeAim[1] = Math.max(this.kneeAim[1], Math.max(0, -beat) * 0.6);
        this.legs[0].rotation.x -= Math.max(0, beat) * 0.25;
        this.legs[1].rotation.x -= Math.max(0, -beat) * 0.25;
        this.body.position.y += Math.abs(beat) * 0.035;
        this.body.rotation.z = beat * 0.06;
        this.headYaw = beat * 0.15;
        break;
      }
      case 'yawn': {
        // A big stretch: both arms up overhead, leaning back, then down again.
        const k = Math.min(1, t / 0.5) * (t > 1.6 ? Math.max(0, 1 - (t - 1.6) / 0.5) : 1);
        aim(0, -2.9 * k, 0.35 * k, -0.3 * k);
        aim(1, -2.9 * k, -0.35 * k, -0.3 * k);
        this.headPitch = -0.3 * k;
        this.body.rotation.x -= 0.12 * k;
        break;
      }
    }
  }

  /**
   * Session 56 (owner: "the band guys are just standing there and bouncing"): a player in the station's brass band,
   * posed after `update` on the beat `t` (in beats). Everyone sways with the tune and taps a foot; the trumpet is
   * held to the lips and its bell lifts on the phrase, the tuba rocks side to side, the drummer strikes on every beat
   * with the hands in turn.
   */
  playInstrument(kind: 'trumpet' | 'tuba' | 'drum', t: number): void {
    const beat = t * Math.PI;
    const sway = Math.sin(beat * 0.5);
    const lift = Math.abs(Math.sin(beat));
    this.body.position.y += lift * 0.035;
    this.body.rotation.z = sway * (kind === 'tuba' ? 0.11 : 0.06);
    this.body.rotation.y = sway * 0.1;
    // A foot taps on the beat (the other one stays planted).
    this.legs[0].rotation.x = -Math.max(0, Math.sin(beat)) * 0.28;
    this.legs[1].rotation.x = 0;
    const [left, right] = this.arms;
    this.elbows[0].rotation.x = kind === 'drum' ? -0.6 : -1.2;
    this.elbows[1].rotation.x = kind === 'drum' ? -0.6 : -1.1;
    if (kind === 'trumpet') {
      // Four-beat phrases: the bell rises through the phrase, then a breath.
      const phrase = (t % 4) / 4;
      this.body.rotation.x = -0.05 - Math.sin(phrase * Math.PI) * 0.16;
      left.rotation.set(-1.45 - Math.sin(beat * 2) * 0.04, 0, -0.25);
      right.rotation.set(-1.4 + Math.sin(beat * 2) * 0.06, 0, 0.3);
    } else if (kind === 'tuba') {
      this.body.rotation.x = 0.04 + lift * 0.04;
      left.rotation.set(-0.95, 0, -0.15);
      right.rotation.set(-1.1, 0, 0.35);
    } else {
      this.body.rotation.x = 0.1;
      const hitL = Math.max(0, Math.sin(beat));
      const hitR = Math.max(0, -Math.sin(beat));
      left.rotation.set(-0.7 - hitL * 0.7, 0, -0.2);
      right.rotation.set(-0.7 - hitR * 0.7, 0, 0.2);
    }
  }

  /** A little squash-and-stretch hop (pickups, payments). */
  bounce(amount = 1): void {
    this.squash = Math.max(this.squash, amount);
  }

  /**
   * `sleep` lays the character on their back with the head toward local −z (put the root at the foot end
   * of the pillow + 1 m), closes their eyes and tucks them under a blanket of `blanketColor`.
   */
  setPose(pose: 'stand' | 'sleep' | 'sit' | 'lounge', blanketColor = PALETTE.greyWool): void {
    if (pose === this.pose && (pose !== 'sleep' || this.blanket?.userData.color === blanketColor)) return;
    this.pose = pose;
    this.bodyMesh.geometry = bodyGeometry(this.look, pose === 'sit' || pose === 'lounge');
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
    this.body.scale.set(1, 1, 1);
    this.shadow.visible = pose === 'stand';
    this.bubbleZ = 0;
    if (pose === 'sleep') {
      this.body.rotation.x = -Math.PI / 2;
      this.body.position.set(0, SLEEP_LIFT, 0);
      this.body.scale.z = 0.8;
      this.bubbleZ = -HEAD_Y;
      if (!this.blanket || this.blanket.userData.color !== blanketColor) {
        if (this.blanket) this.root.remove(this.blanket);
        this.blanket = new THREE.Mesh(blanketGeometry(blanketColor), MATERIALS.character);
        this.blanket.userData.color = blanketColor;
        this.blanket.userData.shared = true;
        this.blanket.castShadow = true;
        this.root.add(this.blanket);
      }
      if (!this.eyelids) {
        this.eyelids = new THREE.Mesh(eyelidGeometryFor(this.look.skin), MATERIALS.character);
        this.eyelids.userData.shared = true;
        this.eyelids.position.y = -NECK_Y;
        this.head.add(this.eyelids);
      }
    } else if (pose === 'sit') {
      this.body.position.y = -SIT_DROP;
    } else if (pose === 'lounge') {
      // Reclined on a lounger: the body tipped back about the hip, which rests on the lounger (the root's height).
      const a = LOUNGE_TILT;
      this.body.rotation.x = -a;
      this.body.position.set(0, LOUNGE_HIP - HIP_Y * Math.cos(a), HIP_Y * Math.sin(a));
    }
    if (this.blanket) this.blanket.visible = pose === 'sleep';
    if (this.eyelids) this.eyelids.visible = pose === 'sleep';
    if (this.bubble) this.bubble.position.z = this.bubbleZ;
  }

  /**
   * `ring` (0..steps, or -1 for none) draws a ring around the bubble. Fix list 3.4 (owner: "no countdowns over
   * passengers"): gameplay no longer passes one; quick service still earns the bigger tip, unseen.
   */
  showBubble(icon: IconName | null, style: BubbleStyle = 'request', height = 1.85, ring = -1): void {
    const key = icon ? `${icon}:${style}:${ring}` : '';
    if (key === this.bubbleKey) return;
    const sameIcon = icon !== null && this.bubbleKey.startsWith(`${icon}:${style}:`);
    this.bubbleKey = key;
    if (!icon) {
      if (this.bubble) this.bubble.visible = false;
      return;
    }
    this.bubbleMood = null;
    this.bubbleWide = false;
    if (!this.bubble) {
      // Fix list 3.4: a small bubble with just the wanted thing (was 0.9, with a countdown ring round it).
      this.bubble = makeSprite(bubbleTexture(icon, style, ring), BUBBLE_SIZE);
      this.bubble.name = 'bubble';
      // Bubbles are world UI: hidden with the pads on the title screen and in the intro.
      this.bubble.layers.set(WORLD_UI_LAYER);
      this.root.add(this.bubble);
    } else {
      (this.bubble.material as THREE.SpriteMaterial).map = bubbleTexture(icon, style, ring);
      (this.bubble.material as THREE.SpriteMaterial).needsUpdate = true;
    }
    this.bubble.visible = true;
    this.bubbleBaseY = height;
    this.bubble.position.set(0, height, this.bubbleZ);
    // A ring tick is not a new bubble: only pop in when the icon itself changes.
    if (!sameIcon) this.bubbleTime = 0;
  }

  /**
   * Session 38b (after the ad playable): how a passenger feels, a drawn face in their bubble beside what they want
   * (`icon`), or the face alone. `null` hides it. Shares the bubble sprite with `showBubble`.
   */
  showMood(mood: Mood | null, icon: IconName | null = null, height = 1.85): void {
    // Owner (3 Dec): no faces (config `switches.moodFaces`). What they want stays, a plain pin with its icon; a
    // pleased or cross face alone goes (a "thank you" with the icon again would read as a new request).
    if (!ECONOMY.switches.moodFaces) {
      this.showBubble(mood && mood !== 'love' ? icon : null, 'request', height);
      return;
    }
    if (!mood) {
      this.showBubble(null);
      return;
    }
    const key = `mood:${mood}:${icon ?? ''}`;
    if (key === this.bubbleKey) return;
    // Pops in again only when the face changes (a new wish keeps the same face: a little re-pop all the same).
    const sameMood = this.bubbleKey.startsWith(`mood:${mood}:`) && mood !== 'love';
    this.bubbleKey = key;
    const texture = moodBubbleTexture(mood, icon);
    if (!this.bubble) {
      this.bubble = makeSprite(texture, MOOD_BUBBLE_SIZE);
      this.bubble.name = 'bubble';
      this.bubble.layers.set(WORLD_UI_LAYER);
      this.root.add(this.bubble);
    } else {
      (this.bubble.material as THREE.SpriteMaterial).map = texture;
      (this.bubble.material as THREE.SpriteMaterial).needsUpdate = true;
    }
    this.bubbleMood = mood;
    this.bubbleWide = true;
    this.bubble.visible = true;
    this.bubbleBaseY = height + MOOD_BUBBLE_LIFT;
    this.bubble.position.set(0, this.bubbleBaseY, this.bubbleZ);
    if (!sameMood) this.bubbleTime = 0;
  }

  get hasBubble(): boolean {
    return this.bubbleKey !== '';
  }

  /** `speed` is the current ground speed in m/s; drives walk cycle amplitude and rate. */
  update(dt: number, speed: number): void {
    // The arms' clearance push (keepClear) is for this frame's drawing only: the animation carries on from the pose it
    // asked for, so a push never builds up from frame to frame (owner: "hands in the air when idle or after a movement").
    for (let i = 0; i < 2; i++) {
      if (!this.armPushed[i]) continue;
      this.armPushed[i] = false;
      this.arms[i].rotation.x = this.armIntent[i * 2];
      this.arms[i].rotation.z = this.armIntent[i * 2 + 1];
    }
    // Session 64 (owner: "walk only, no running animations until we get the upgrade for movement"): the animation's
    // pace stops at a walk until the conductor has shoes or a speed level (`runGait` 1); the ground speed is unchanged.
    this.gaitSpeed = speed;
    if (this.runGait < 1) speed = Math.min(speed, WALK_ANIM_SPEED);
    this.bubbleTime += dt;
    if (this.bubble?.visible) {
      // Pop in with a small overshoot, then bob gently so requests catch the eye. Fix list 6.3: shrunk away while a
      // pop-up or label is over it on screen.
      // Session 38b (after the ad playable): a springy pop (a quick overshoot that settles), a slow breath once in, a
      // gentle bob, and a cross passenger's bubble shakes.
      const pop = Math.min(1, this.bubbleTime * BUBBLE_POP_RATE);
      const p = this.root.position;
      const wide = this.bubbleWide ? MOOD_BUBBLE_SIZE : 0.9;
      // De-Slop B3: and while it would be cut off at the screen's edge.
      const masked = underPopup(p.x, p.y + this.bubbleBaseY, p.z) || offFrame(p.x, p.y + this.bubbleBaseY + wide * 0.4, p.z, wide * (this.bubbleWide ? 0.5 : 0.36));
      const spring = pop < 1 ? Math.min(1.25, 1 - Math.cos(pop * Math.PI * 2.6) * Math.exp(-pop * 4.5)) : 1 + Math.sin(this.bubbleTime * 3) * 0.02;
      const s = masked ? 0.0001 : wide * spring;
      this.bubble.scale.set(s, s, 1);
      this.bubble.position.x = this.bubbleMood === 'angry' ? Math.sin(this.bubbleTime * 38) * 0.015 : 0;
      this.bubble.position.y = this.bubbleBaseY + Math.sin(this.bubbleTime * 2.4) * 0.025;
    }
    this.root.rotation.set(this.tilt(), this.yaw, 0);
    this.kneeAim[0] = this.kneeAim[1] = 0.03;
    this.headYaw = 0;
    this.headPitch = 0;
    if (this.pose !== 'stand') {
      // Sitting: thighs forward along the seat, shins straight down from the knee (pass 2: the knee bends). Lounging:
      // legs out straight along the lounger, one knee up.
      const lounge = this.pose === 'lounge';
      this.legs[0].rotation.x = this.pose === 'sit' ? -1.42 : lounge ? -(Math.PI / 2 - LOUNGE_TILT) - 0.35 : 0;
      this.legs[1].rotation.x = this.pose === 'sit' ? -1.42 : lounge ? -(Math.PI / 2 - LOUNGE_TILT) : 0;
      this.kneeAim[0] = this.pose === 'sit' ? 1.42 : lounge ? 0.7 : 0;
      this.kneeAim[1] = this.pose === 'sit' ? 1.42 : 0;
      if (lounge) {
        // Hands behind the head, the head lifted to look out.
        for (let i = 0; i < 2; i++) {
          this.arms[i].rotation.x = -2.7;
          this.arms[i].rotation.z = (i === 0 ? -1 : 1) * 0.55;
          this.elbowAim[i] = -2.1;
        }
        this.headPitch = 0.45;
        this.headYaw = Math.sin(this.phase * 0.3) * 0.15;
      }
      this.phase += dt;
      // Slow breathing: the blanket rises and falls.
      if (this.pose === 'sleep' && this.blanket) this.blanket.scale.y = 1 + Math.sin(this.phase * 1.6) * 0.06;
      if (this.pose === 'sit') {
        this.body.position.y = -SIT_DROP;
        this.body.rotation.set(0, 0, 0);
        // Seated hands rest on the lap, elbows bent; an action takes them.
        if (this.action === 'none') for (let i = 0; i < 2; i++) {
          const arm = this.arms[i];
          arm.rotation.x += (-0.45 - arm.rotation.x) * Math.min(1, dt * 12);
          this.elbowAim[i] = -0.75;
        }
        this.headYaw = Math.sin(this.phase * 0.35) * 0.18;
        this.applyAction(dt);
      } else if (!lounge) {
        for (let i = 0; i < 2; i++) this.elbowAim[i] = -0.1;
      }
      this.applyJoints(dt, this.pose === 'sit' ? 30 : 12);
      return;
    }

    if (this.riding) {
      this.animateRide(dt, speed);
      for (let i = 0; i < 2; i++) this.elbowAim[i] = -0.45;
      this.kneeAim[0] = 0.25;
      this.applyAction(dt);
      this.body.scale.set(1, 1, 1);
      this.applyJoints(dt, 18);
      return;
    }
    for (const leg of this.legs) leg.scale.y = 1;
    const moving = speed > 0.2;
    // Small quick steps where the cloth shortens the stride (a gown), so the feet keep up with the ground.
    const quick = moving && this.swingNow > this.strideCap ? Math.min(1.6, Math.sqrt(this.swingNow / this.strideCap)) : 1;
    this.phase += dt * (moving ? (3 + speed * 2.2) * quick : 1.6);
    // Session 38b (after the ad playable): the swing and the forward lean ease in and out, so starting and stopping
    // never snap the legs.
    const swingTarget = moving ? Math.min(0.75, 0.25 + speed * 0.12) : 0;
    this.swingNow += (swingTarget - this.swingNow) * Math.min(1, dt * (moving ? 14 : 10));
    const swing = this.swingNow;
    const s = Math.sin(this.phase);
    // A foot lands at each end of the stride (the swing turns), twice a cycle.
    const side = Math.cos(this.phase) >= 0;
    if (moving && side !== this.lastStrideSide) this.footfall = true;
    this.lastStrideSide = side;
    const c = Math.cos(this.phase);
    // Under a skirt, a gown or a coat's tails the stride is never longer than the cloth allows (measured once per
    // figure, strideCap): shortening it frame by frame made the feet jump.
    const stride = Math.min(swing, this.strideCap);
    this.legs[0].rotation.x = s * stride;
    this.legs[1].rotation.x = -s * stride;
    // Pass 2: the knee folds as its leg swings through (the foot clears the floor) and straightens to land.
    this.kneeAim[0] = 0.04 + Math.max(0, -c) * stride * 1.3 + Math.max(0, s) * stride * 0.25;
    this.kneeAim[1] = 0.04 + Math.max(0, c) * stride * 1.3 + Math.max(0, -s) * stride * 0.25;
    // A step's bob while walking, a slow breath while standing; the forward lean eases with the pace. A tall stack
    // makes the walker lean back to balance it.
    // A smooth bob (it used to follow |cos|, which turns sharply at every footfall: a jolt each step).
    const walkBob = c * c * 0.05 * (swing / 0.75);
    this.body.position.y = walkBob + (1 - Math.min(1, swing / 0.3)) * Math.sin(this.phase) * 0.008;
    const balance = this.carrying ? -Math.min(0.09, Math.max(0, this.stackCount - 2) * 0.02) : 0;
    this.leanNow += ((moving ? 0.08 : 0) + balance - this.leanNow) * Math.min(1, dt * 10);
    this.body.rotation.x = this.leanNow;
    // Standing still, the weight shifts from one foot to the other now and then, and the head looks about.
    const idle = 1 - Math.min(1, swing / 0.2);
    this.body.position.x = Math.sin(this.phase * 0.55) * 0.012 * idle;
    this.headYaw = Math.sin(this.phase * 0.42) * 0.22 * idle - s * 0.06 * (1 - idle);
    // Owner ("looks stiff"): the hips turn with the stride and the weight rolls onto the foot that is down, the head
    // keeping level against both, so the walk is not a stiff post with swinging limbs. A tall stack or bags keep the
    // turn smaller (the load steadies it), and a stack held in front of the face keeps the head still.
    const loaded = this.carrying || this.handBags[0] + this.handBags[1] > 0 ? 0.5 : 1;
    const walkShare = Math.min(1, swing / 0.5);
    this.walkTwist = s * 0.07 * walkShare * loaded;
    this.walkRoll = -s * c * 0.05 * walkShare;
    if (this.stackReach > 0 || (this.carrying && this.stackCount > 2)) this.headYaw *= 0.2;

    // An action owns the arms while it runs; otherwise they swing with the walk (or carry, or wave). Taking or handing
    // over something with the hands already full keeps the holding arms (applyAction only bobs the knees then), so
    // they follow a new bag or a taller stack at once instead of waiting for the move to end.
    const fullHands = this.carrying || this.carryBoard || this.carryBox || this.pushing || this.handBags[0] + this.handBags[1] > 0;
    if (this.action === 'none' || (fullHands && (this.action === 'pickup' || this.action === 'place'))) {
      for (let i = 0; i < 2; i++) {
        const arm = this.arms[i];
        const side = i === 0 ? -1 : 1;
        // The arm swings a moment behind the leg (it is carried along by the turning body), from its rest angle clear
        // of the body.
        let x = (i === 0 ? -1 : 1) * Math.sin(this.phase - 0.25) * swing * 0.8;
        let z = side * this.restZ;
        // The elbow bends more as the arm swings forward, and a little all the time (a relaxed arm is never straight).
        let elbow = -0.18 - Math.max(0, -x) * 0.75;
        const bags = this.handBags[i];
        if (bags > 0) {
          // A suitcase in the hand: the arm hangs nearly straight, held out just clear of the body by the case's
          // weight, and swings a little with the stride.
          x = (i === 0 ? -1 : 1) * Math.sin(this.phase - 0.25) * swing * 0.16;
          z = side * this.bagAbduct(bags);
          elbow = -0.06;
        }
        if (this.carrying) {
          // Holding the stack out in front: upper arms forward, forearms level under it, hands at its sides. A stack
          // moved out to clear the face is reached for (the arms further forward, the elbows opened).
          // Each hand is put at the side of the bottom item, a finger's width outside it, by a small two-bone solve
          // (holdPose): as far out in front as the stack sits, reaching straighter for one moved out to clear the face.
          const hold = this.holdPose();
          x = hold[0] + Math.sin(this.phase * 2) * 0.03 * swing;
          z = side * hold[1];
          elbow = hold[2];
        }
        if (this.pushing) {
          // Both hands on the trolley's handle bar, arms forward, elbows a little bent.
          x = TROLLEY_ARM[0] + Math.sin(this.phase * 2) * 0.015 * swing;
          z = side * TROLLEY_ARM[1];
          elbow = TROLLEY_ARM[2];
        }
        if (this.carryBoard && i === 0) {
          // A surfboard under the left arm: the arm out round it, the forearm along it, the hand under its rail.
          x = -0.15;
          z = side * 0.42;
          elbow = -0.6;
        }
        if (this.carryBox && i === 1) {
          // A box on the right shoulder: the arm raised and the hand steadying it from the side.
          x = -2.25;
          z = side * 0.3;
          elbow = -1.25;
        }
        if (this.waving && i === 1) {
          x = -2.75;
          elbow = -0.35;
        }
        arm.rotation.x += (x - arm.rotation.x) * Math.min(1, dt * 16);
        if (!(this.waving && i === 1)) arm.rotation.z += (z - arm.rotation.z) * Math.min(1, dt * 16);
        this.elbowAim[i] = elbow;
      }
      if (this.waving) {
        this.waveTime += dt;
        this.arms[1].rotation.z = 0.25 + Math.sin(this.waveTime * 9) * 0.4;
        this.elbowAim[1] = -0.35 + Math.sin(this.waveTime * 9) * 0.3;
      }
    }

    this.body.rotation.y = this.walkTwist;
    this.body.rotation.z = this.walkRoll;
    this.head.rotation.z = -this.walkRoll;
    this.applyAction(dt);
    this.applyJoints(dt, 20);

    if (this.squash > 0) {
      this.squash = Math.max(0, this.squash - dt * 4);
      const k = Math.sin(this.squash * Math.PI) * 0.12;
      this.body.scale.set(1 + k, 1 - k, 1 + k);
    } else {
      // Standing still, a slow breath (barely there: it only keeps a waiting figure from looking frozen).
      const breath = moving ? 0 : Math.sin(this.phase * 1.3) * 0.012;
      this.body.scale.set(1, 1 + breath, 1);
    }
  }

  /** Eases the knees, elbows and head toward their targets (quick: crisp but never a snap). */
  private applyJoints(dt: number, rate: number): void {
    const k = Math.min(1, dt * rate);
    for (let i = 0; i < 2; i++) {
      this.kneeNow[i] += (this.kneeAim[i] - this.kneeNow[i]) * k;
      this.elbowNow[i] += (this.elbowAim[i] - this.elbowNow[i]) * k;
      this.knees[i].rotation.x = this.kneeNow[i];
      this.elbows[i].rotation.x = this.elbowNow[i];
    }
    const h = Math.min(1, dt * 8);
    this.head.rotation.y += (this.headYaw - this.head.rotation.y) * h;
    this.head.rotation.x += (this.headPitch - this.head.rotation.x) * h;
    this.keepClear();
    this.straightenHands();
  }

  private readonly handQ = new THREE.Quaternion();
  private readonly handQ2 = new THREE.Quaternion();
  /** What hangs from a hand hangs straight down (in the body's frame), whatever angle the arm is at. */
  private straightenHands(): void {
    for (let i = 0; i < 2; i++) {
      if (this.handBags[i] === 0) continue;
      const a = this.handAnchors[i];
      this.handQ.setFromEuler(this.arms[i].rotation);
      this.handQ2.setFromEuler(this.elbows[i].rotation);
      this.handQ.multiply(this.handQ2).invert();
      a.quaternion.copy(this.handQ);
    }
  }

  /**
   * Session 67 (owner: "no clipping in their clothing or anything they interact with"): whatever pose the animation
   * asked for, the arms stand clear of the body and the legs stay inside a skirt, a gown or a coat's tails. After the
   * joints are set, each arm is eased just far enough forward (when it crosses the front) or out (at the side) to
   * clear the torso, and a skirted figure's stride is shortened just enough to keep the knees and shins under the
   * cloth: each found by bisection, so the pose changes no more than it must. tests/classicClip.test.ts measures it.
   */
  private keepClear(): void {
    if (this.pose === 'sleep') return;
    // Final audit (B05): the clearance is for the drawing only; a figure the renderer culled last frame skips it (it
    // was a fifth of the simulation on a full train, the platform's townsfolk and everyone out of view included).
    if (this.root.userData.nxDrawn === false) return;
    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i];
      if (this.armDepth(i) <= 0) continue;
      const side = i === 0 ? -1 : 1;
      // Which way out: forward when the arm crosses the front of the body, sideways otherwise.
      // Walking or standing empty-handed the arm is only ever eased out to the side (it swings forward and back, so
      // a forward push would chase it). Otherwise the way out is kept once chosen, and changes only when the deepest
      // point is well to the other side, so it never flips from one frame to the next.
      const deep = this.clearScratch.z;
      let front = this.armFront[i];
      if (this.action === 'none' && !this.carrying) front = false;
      else if (deep > 0.06) front = true;
      else if (deep < -0.02) front = false;
      this.armFront[i] = front;
      const x0 = arm.rotation.x;
      const z0 = arm.rotation.z;
      this.armIntent[i * 2] = x0;
      this.armIntent[i * 2 + 1] = z0;
      this.armPushed[i] = true;
      const apply = (t: number): void => {
        if (front) arm.rotation.x = x0 - t * ARM_CLEAR_MAX;
        else arm.rotation.z = z0 + side * t * ARM_CLEAR_MAX;
      };
      // The push is found afresh every frame from the pose the animation asked for (it never builds up), so it may
      // reach a little further than one step used to: up to twice ARM_CLEAR_MAX, the least that clears.
      let lo = 0;
      let hi = 1;
      apply(hi);
      if (this.armDepth(i) > 0) {
        hi = 2;
        apply(hi);
      }
      if (this.armDepth(i) > 0) {
        lo = hi;
      } else {
        for (let k = 0; k < 8; k++) {
          const mid = (lo + hi) / 2;
          apply(mid);
          if (this.armDepth(i) > 0) lo = mid; else hi = mid;
        }
      }
      apply(hi);
    }
    const skirt = this.skirt;
    if (!skirt || this.pose !== 'stand') return;
    for (let i = 0; i < 2; i++) {
      const leg = this.legs[i];
      const knee = this.knees[i];
      if (!this.legOutside(i, skirt)) continue;
      const lx = leg.rotation.x;
      const kx = knee.rotation.x;
      let lo = 0;
      let hi = 1;
      for (let k = 0; k < 7; k++) {
        const mid = (lo + hi) / 2;
        leg.rotation.x = lx * mid;
        knee.rotation.x = kx * mid;
        if (this.legOutside(i, skirt)) hi = mid; else lo = mid;
      }
      leg.rotation.x = lx * lo;
      knee.rotation.x = kx * lo;
    }
  }

  private readonly clearScratch = new THREE.Vector3();
  /** The arms' rotation (x, z) as the animation asked for it, before this frame's clearance push. */
  private readonly armIntent = [0, 0, 0, 0];
  private walkTwist = 0;
  private walkRoll = 0;
  private readonly armPushed = [false, false];

  /** How far (m) the arm's deepest sample sinks into the body below the armpit (≤ 0 when clear); the point is kept. */
  private armDepth(i: number): number {
    const arm = this.arms[i];
    const elbow = this.elbows[i];
    arm.updateMatrix();
    elbow.updateMatrix();
    // Session 84 (phone performance): a sample at (0, y, 0) only needs the matrices' second and fourth columns, done
    // by hand (this runs up to a dozen times an arm a frame for everyone on screen).
    const a = arm.matrix.elements;
    const e = elbow.matrix.elements;
    let worst = -1;
    let wx = 0;
    let wy = 0;
    let wz = 0;
    for (let s = 0; s < ARM_SAMPLE_COUNT; s++) {
      const onFore = ARM_ON_FORE[s] === 1;
      const y = ARM_Y[s];
      // The top of the sleeve meets the shoulder by design; everything further along the arm stands clear.
      if (-y < SHOULDER_JOINT && !onFore) continue;
      let qx = 0;
      let qy = y;
      let qz = 0;
      if (onFore) {
        qx = e[4] * y + e[12];
        qy = e[5] * y + e[13];
        qz = e[6] * y + e[14];
      }
      const px = a[0] * qx + a[4] * qy + a[8] * qz + a[12];
      const py = a[1] * qx + a[5] * qy + a[9] * qz + a[13];
      if (py < 0.05) continue;
      const pz = a[2] * qx + a[6] * qy + a[10] * qz + a[14];
      const R = this.solidRadius(py);
      if (R <= 0) continue;
      // Inflate the body by the limb's own radius (the sample is on the limb's centre line).
      const r = ARM_R[s];
      const k = Math.hypot(px / (R + r), pz / (R * TORSO_DEPTH + r));
      const depth = (1 - k) * (R + r);
      if (depth > worst) { worst = depth; wx = px; wy = py; wz = pz; }
    }
    this.clearScratch.set(wx, wy, wz);
    return worst;
  }

  /** Whether a leg's thigh, knee or shin pokes out of the skirt above its hem. */
  private legOutside(i: number, skirt: [number, number][]): boolean {
    const leg = this.legs[i];
    const knee = this.knees[i];
    leg.updateMatrix();
    knee.updateMatrix();
    const hem = skirt[skirt.length - 1][1];
    const waist = skirt[0][1];
    const p = this.clearScratch;
    // Bare legs under a skirt or gown, or a coat's trousers (and the shoe's toe reaches a little further).
    const legR = this.legRadius;
    for (const [onShin, y, z, own] of LEG_SAMPLES) {
      p.set(0, y, z);
      const r = own || legR;
      if (onShin) p.applyMatrix4(knee.matrix);
      p.applyMatrix4(leg.matrix);
      // A little below the hem too, so the cloth keeps a margin over the leg as it passes the edge.
      if (p.y <= hem - 0.015 || p.y >= waist) continue;
      // Just under the hem the cloth's own edge is the limit (the profile has no radius below it).
      const R = profileRadius(skirt, Math.max(p.y, hem));
      if (R <= r) return true;
      if (Math.hypot(p.x / (R - r), p.z / (R * TORSO_DEPTH - r)) > 1) return true;
    }
    return false;
  }

  /** The body's solid at a height: the chest, then the skirt (or the trousers' seat) below it. */
  private solidRadius(y: number): number {
    const r = profileRadius(CHEST, y);
    const skirt = this.skirt;
    return Math.max(r, profileRadius(skirt ?? HIPS, y));
  }

  /** What hangs below the waist for this look (null for trousers), for keeping the legs inside it. */
  private skirt: [number, number][] | null = null;
  /** The leg's radius under it: bare legs under a dress or gown, trousers under a coat. */
  private legRadius = 0.066;

  /**
   * The scooter ride: a kick cycle while moving (the back leg reaches down and back to the floor, stretching a
   * little so the toe touches, the body dipping on the front knee), coasting between kicks; standing still, both
   * feet on the deck. A footfall is reported as the kicking foot meets the floor.
   */
  private animateRide(dt: number, speed: number): void {
    const moving = speed > 0.3;
    const before = this.kick;
    if (moving) this.kick = (this.kick + dt * (0.9 + speed * 0.12)) % 1;
    else this.kick = 0;
    const push = moving && this.kick < RIDE_PUSH ? Math.sin((this.kick / RIDE_PUSH) * Math.PI) : 0;
    if (moving && before < RIDE_PUSH * 0.5 && this.kick >= RIDE_PUSH * 0.5) this.footfall = true;
    const lean = moving ? 0.1 + 0.05 * push : 0.03;
    const bodyY = this.rideLift - 0.035 * push;
    this.body.position.y = bodyY;
    this.body.rotation.set(lean, 0, 0.035 * push);
    // The front foot stays planted on the deck; the back foot kicks.
    const front = this.legs[0];
    front.rotation.x = -lean - 0.08;
    front.scale.y = 1;
    const back = this.legs[1];
    const angle = 0.1 + 0.55 * push;
    back.rotation.x = angle - lean;
    const reach = (HIP_Y + bodyY) / (LEG_LENGTH * Math.cos(angle));
    back.scale.y = 1 + (reach - 1) * push;
    if (this.action === 'none') {
      for (let i = 0; i < 2; i++) {
        const arm = this.arms[i];
        arm.rotation.x += (RIDE_ARM - lean - arm.rotation.x) * Math.min(1, dt * 14);
        const rest = i === 0 ? -0.06 : 0.06;
        arm.rotation.z += (rest - arm.rotation.z) * Math.min(1, dt * 14);
      }
    }
  }

  /**
   * Session 32: makes a pooled character a fresh one (a new guest from the pool). Every field a character carries is
   * set again here, so nothing of whoever wore it before survives: look, size, pose, eyes, bubble, action, props,
   * walk cycle, transforms and visibility. It is drawn through the batch again from the next frame.
   */
  reset(look: CharacterLook, scale: number): void {
    this.setLook(look);
    if (this.eyelids) this.eyelids.geometry = eyelidGeometryFor(look.skin);
    this.setPose('stand');
    this.showBubble(null);
    this.bubbleTime = 0;
    this.bubbleBaseY = 1.85;
    this.bubbleMood = null;
    this.bubbleWide = false;
    this.action = 'none';
    this.actionTime = 0;
    this.actionClock = 0;
    for (const mesh of this.props.values()) mesh.visible = false;
    for (const mesh of this.inHand.values()) mesh.visible = false;
    this.carrying = false;
    this.setTrolley(false);
    this.riding = false;
    this.rideLift = 0;
    this.kick = 0;
    this.waving = false;
    this.leans = true;
    this.squash = 0;
    this.swingNow = 0;
    this.leanNow = 0;
    this.footfall = false;
    this.phase = Math.random() * 10;
    this.body.position.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.body.scale.set(1, 1, 1);
    for (const leg of this.legs) {
      leg.rotation.set(0, 0, 0);
      leg.scale.set(1, 1, 1);
    }
    this.arms.forEach((arm, i) => arm.rotation.set(0, 0, (i === 0 ? -1 : 1) * 0.1));
    for (let i = 0; i < 2; i++) {
      this.kneeNow[i] = this.kneeAim[i] = 0;
      this.elbowNow[i] = this.elbowAim[i] = -0.12;
      this.knees[i].rotation.set(0, 0, 0);
      this.elbows[i].rotation.set(0, 0, 0);
    }
    this.head.rotation.set(0, 0, 0);
    this.carryBoard = false;
    this.carryBox = false;
    this.handBags[0] = 0;
    this.handBags[1] = 0;
    this.stackReach = 0;
    this.walkTwist = 0;
    this.walkRoll = 0;
    this.stackCount = 0;
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.yaw = 0;
    this.root.scale.setScalar(scale);
    this.root.visible = true;
    this.shadow.visible = true;
    CharacterView.batch?.register(this.root);
  }

  /** Session 32: back to the pool (out of the scene and the batch; its meshes and materials are kept for reuse). */
  park(): void {
    this.root.removeFromParent();
    CharacterView.batch?.unregister(this.root);
  }

  dispose(): void {
    if (this.bubble) (this.bubble.material as THREE.SpriteMaterial).dispose();
    CharacterView.batch?.unregister(this.root);
  }
}

export const CONDUCTOR_LOOK: CharacterLook = {
  body: PALETTE.navy, accent: PALETTE.gold, skin: '#F1C7A5', hair: '#4A3426', pants: PALETTE.navyDark, hat: 'conductor', arms: true, moustache: true,
};

/** Staff uniforms: bellhop purple for attendants, signal red for porters, mustard for supply runners. */
export const STAFF_LOOKS: Record<StaffRole, CharacterLook> = {
  attendant: { body: '#7B5AA6', accent: '#7B5AA6', skin: '#E3AE87', hair: '#2F2520', pants: '#6A4C93', hat: 'pillbox', accessory: 'apron', arms: true, outfit: 'dress', sleeves: 'long', hairStyle: 'bob' },
  porter: { body: '#C8453A', accent: '#C8453A', skin: '#C98E68', hair: '#1D1616', pants: '#3A2A2E', hat: 'pillbox', arms: true },
  runner: { body: '#E0A93B', accent: '#3F6E5A', skin: '#F2CFB3', hair: '#8C5A32', pants: '#5A4632', hat: 'cap', arms: true },
  // The venue carriages' staff (session 20): each reads as their job at a glance.
  barista: { body: '#6B4A36', accent: '#3F6E5A', skin: '#E9BC97', hair: '#3A2418', pants: '#2F2A28', hat: 'cap', accessory: 'apron', arms: true },
  chef: { body: '#F2EEE6', accent: '#F2EEE6', skin: '#D9A07A', hair: '#2A1C16', pants: '#3B3B44', hat: 'toque', accessory: 'apron', arms: true, moustache: true },
  waiter: { body: '#1F2433', accent: '#F2EEE6', skin: '#F0C8A8', hair: '#5A3A22', pants: '#1A1C26', accessory: 'flower', arms: true },
  bartender: { body: '#8E2F45', accent: PALETTE.gold, skin: '#B97E5A', hair: '#141012', pants: '#22181C', hat: 'none', accessory: 'sash', arms: true },
  host: { body: '#2E5A7A', accent: '#2E5A7A', skin: '#F2CFB3', hair: '#C9A15A', pants: '#22324A', hat: 'pillbox', arms: true },
  // Session 21: the cinema's projectionist, in an usher's red jacket with gold braid and a cap.
  projectionist: { body: '#A3283A', accent: PALETTE.gold, skin: '#E3AE87', hair: '#2A1C16', pants: '#22181C', hat: 'pillbox', accessory: 'sash', arms: true },
  // Phase 4, the Riviera: the children's entertainer in a striped top and a bright cap, the masseur in a mint tunic,
  // the lifeguard in red with a sun cap and a whistle.
  entertainer: { body: '#F7B32B', accent: '#4FA8E0', skin: '#E3AE87', hair: '#C9532F', pants: '#4FA8E0', hat: 'cap', hatColor: '#F25C54', arms: true, outfit: 'tee', stripes: true, trim: '#FFFFFF', hairStyle: 'curly', shoe: '#F25C54' },
  masseur: { body: '#9FD8C8', accent: '#F2EEE6', skin: '#C98E68', hair: '#1D1616', pants: '#F2EEE6', hat: 'none', arms: true, outfit: 'shirt', sleeves: 'short', hairStyle: 'bun', shoe: '#F2EEE6' },
  lifeguard: { body: '#D9363E', accent: '#F2EEE6', skin: '#D49A6E', hair: '#E8CF8E', pants: '#F2C94C', hat: 'cap', hatColor: '#F2EEE6', accessory: 'whistle', arms: true, outfit: 'tee', sleeves: 'short', hairStyle: 'short', shoe: '#F2EEE6' },
};

/**
 * A trained helper's look (session 36, owner: "the Expert Attendant should look different, more professional, and
 * visually more distinct"): from the staff level named here, the uniform changes. The Expert Attendant is a head
 * housekeeper: a tailored aubergine jacket with gold buttons and sash, a peaked cap with a gold band, her hair in a bun.
 */
export const EXPERT_STAFF_LOOKS: Partial<Record<StaffRole, { fromLevel: number; look: CharacterLook }>> = {
  attendant: {
    fromLevel: 3,
    look: {
      body: '#4A3262', accent: PALETTE.gold, skin: '#E3AE87', hair: '#2F2520', pants: '#2A2034', hat: 'conductor', hatColor: '#4A3262',
      bandColor: PALETTE.gold, accessory: 'sash', arms: true, outfit: 'jacket', sleeves: 'long', hairStyle: 'bun', trim: '#F2EEE6', shoe: '#1A1418',
    },
  },
};

function castsShadow<T extends THREE.Mesh>(mesh: T): T {
  mesh.castShadow = true;
  return mesh;
}

import { TrainCat } from './TrainCat';
import { VISUALS } from '../config/visuals';
import { ACTIVE_ROUTE } from '../config/routes';
import * as THREE from 'three';
import { LOOK_SUN_OFFSET, NEW_LOOK, SUN_PATCH } from '../config/look';
import { FIRST_PERSON, FPS } from '../config/cameraStyle';
import { rect, type CarriageType, type Rect, type VenueKind } from '../core/types';
import type { ComfortKey } from '../config/content';
import { bedMessParts, buildLitter, buildMessPiece, buildMessPillow, LITTER_KINDS, seeded, type BedMess, type MessPiece } from './Mess';
import { GeoBuilder, PaneBuilder, type PartStyle } from './geo';
import { hangingTowel, rolledTowel, softSlab } from './Cloth';
import { key, modelEntry, type ModelId } from './models/library';
import { seatModel } from './models/place';
import {
  CARRIAGE_LENGTH,
  COVER_BASE,
  COVER_INSET,
  COVER_TOP,
  DOOR_Z0,
  DOOR_Z1,
  EXTERIOR_WALL_HEIGHT,
  GANGWAY_HALF,
  GANGWAY_LENGTH,
  HALF_WIDTH,
  INNER,
  INTERIOR_WALL_HEIGHT,
  PARTITION_HEIGHT,
  ROOM_DOOR,
  PARTITION_X0,
  PARTITION_X1,
  REAR_VESTIBULE,
  WALL,
  isVenueType,
  royalBathRect,
  RACK_SHORT_Z1,
  type CabinLayout,
  type CarriageLayout,
  type PropDef,
  type WallBox,
} from './layout';
import { ADD_GLOW, glowTexture, litMaterial, MATERIALS, PATTERN } from './materials';
import { compactSteps, mergePlanes, shiftObjectBoxes } from './geo';
import { CARRIAGE_THEMES, CLASS_THEMES, PALETTE, shadeHex, type CarriageTheme } from './palette';
import { smoothstep01 } from '../core/math';
import { classOfTier, isPassengerType, type ClassDef } from '../config/classes';
import { SURFACES } from './surfaces';
import { buildCobwebs, floorSteps, sandPatch, type WindowCorner } from './Floors';
import { sandHeight } from './Sand';
import { buildTropicalProp, TROPICAL } from './TropicalProps';
import { STATIC_CASTER_LAYER } from './Lighting';
import type { LampAnchor } from './Lighting';
import { REFLECT_LAYER } from './Water';
import { buildBarBulbs, buildDomeCanopy, buildPassPlate, buildTableDirt, buildVenueProp, projectorLens, screenArea } from './VenueProps';
import { bubbleTexture, filmTexture, FILM_COLS, FILM_FPS, FILM_FRAMES, FILM_ROWS, makeSprite, poolTexture } from './sprites';
import { WORLD_UI_LAYER } from './CameraRig';
import type { IconName } from '../ui/icons';

/** Metres between ceiling lights along a room or corridor (lamp pools). */
/** How far boards nailed over a run-down window stand off the wall's inside face (clear of the frame). */
const BOARD_PROUD = 0.06;
const LAMP_SPACING = 3.2;
/**
 * Session 69, light from the lamps you see: parts of one lamp lie within this of each other; a lamp in the room's
 * walls counts for it (sconces stand on the wall's face, just outside the room's floor); a pool lies at most this far
 * in front of its lamp; the room's light shared between its lamps; and what a room with no lamp of its own keeps.
 */
const GLOW_MERGE = 0.3;
const GLOW_IN_ROOM = 0.15;
const POOL_OUT = 0.45;
const LAMP_SHARE = 1.15;
const UNLIT_FILL = 0.4;

/** Height of every walkable floor (train and platform); the ground is at y = 0. */
export const FLOOR_Y = 0.55;
/**
 * The chassis trim line ends this much short of the carriage (both ends together): an odd length, so its end
 * faces never fall in the plane of a floorboard's end (session 19: one flickered at a sleeper's rear).
 */
const TRIM_INSET = 0.093;
/** Mattress top above the floor, for every bed at every tier (sleepers lie here). */
export const BED_TOP = 0.4;

/** Wall anatomy, in metres above the floor. */
const WAINSCOT = 0.34;
/** The usual side-window band (a carriage may set its own: `CarriageLayout.windowBand`). */
export const WINDOW_Y0 = 0.44;
export const WINDOW_Y1 = 0.94;
const SKIN = 0.05;
const LIFT = 0.006;
const WINDOW_SLOT = 1.55;

/** Window spacing along a side wall; shared with the exterior dressing so window boxes sit under windows. */
export function windowSpacing(len: number): { count: number; slot: number; width: number } {
  const count = len > 1.2 ? Math.floor(len / WINDOW_SLOT) : 0;
  const slot = count > 0 ? len / count : 0;
  return { count, slot, width: Math.min(0.9, slot - 0.45) };
}
const FLAT: PartStyle = { shade: 1 };
/**
 * Heights (above the floor) of everything lying flat on it, each in its own layer at least 4 mm from the
 * next: rooms 0–6 mm, runners 12, cabin mess from 40.
 */
/** Trims and rails stop this short of a wall's ends, so their end faces never share a plane with it. */
const END_INSET = 0.006;
/** A rect shortened at both ends of its long axis. */
const shortenEnds = (r: Rect, by: number): Rect => (r.z1 - r.z0 >= r.x1 - r.x0 ? rect(r.x0, r.z0 + by, r.x1, r.z1 - by) : rect(r.x0 + by, r.z0, r.x1 - by, r.z1));
/** Supply stand steps: stock sits on these. */
const SHELF_LOW = 0.3;
const SHELF_HIGH = 0.62;
const SHELF_TOP = 0.012;
/**
 * Mess pieces are built a little bigger than their MESS_CELL so they read at phone zoom (session 17: 1.35, was
 * 1.9, when a newspaper was half a metre across and the rooms looked like a toy box).
 */
const MESS_SCALE = 1.35;
/** The guest's one floor piece lies this far out from the bed's side (centre), in the lane by the bed. */
const MESS_BESIDE_BED = 0.27;
/** …and at least this far from the tip they left (centres), so the two never touch. */
const MESS_TIP_CLEAR = 0.56;
/** …and clear of a nightstand at the bed's head (from the head wall). */
const MESS_HEAD_CLEAR = 0.62;

/** What each piece of a used room does as it arrives and as it is tidied (session 23). */
type MessRole = 'floor' | 'litter' | 'sheet' | 'duvet' | 'corner' | 'pillow';

interface MessPart {
  mesh: THREE.Mesh;
  role: MessRole;
  /** Its order within its kind (litter is swept up one bit after another). */
  k: number;
  home: { x: number; y: number; z: number; ry: number; scale: number };
}

interface CabinMess {
  group: THREE.Group;
  items: THREE.Mesh[];
  parts: MessPart[];
  key: string;
  /** The cleaning spot: swept pieces fly here. */
  heart: { x: number; z: number };
  /** The made pillow under the askew one (where it is put back). */
  pillowHome: { x: number; z: number };
  /** Seconds since the guest left (the room "arrives" untidy over a moment), and the tidy's progress (0..1). */
  appear: number;
  clean: number;
}

/** A little overshoot as something pops into place (0..1 in, a touch past 1 near the end, then 1). */
function easeOutBackLite(t: number): number {
  const c = 1.6;
  const u = t - 1;
  return t <= 0 ? 0 : 1 + (c + 1) * u * u * u + c * u * u;
}

/** Seconds the used room takes to show up as its guest gets up and goes (the bed rumples, things drop). */
const MESS_APPEAR_SECONDS = 1.1;
/**
 * Litter round the cleaning spot: how far out (beyond the conductor's feet, still on the room's clear floor), at
 * which angles (never toward the doorway, at angle π), and how big.
 */
const LITTER_RING = [0.5, 0.56, 0.48, 0.54];
const LITTER_ANGLES = [0.55, 2.2, 4.0, 5.5];
const LITTER_SCALE = 1.35;


/** The washroom stock stand: panel width, board tops and overall height (metres above the floor). */
/** Session 53: a toilet cubicle's panels (thickness, the gap at the floor, height), the stub by the front wall, the post
 * by the front panel, and how far its door stands open (radians from shut). */
// Zero clipping: a wider doorway (guests brushed its edges walking in) and a door that swings just past flat, toward
// the front (at 1.35 its leaf brushed a guest at the loo's spot).
const CUBICLE = { thick: 0.035, gap: 0.1, height: 0.86, stub: 0.02, post: 0.1, open: 1.55, inset: 0.035 };
/** Session 53: the shower's curtain rail and corner shelf heights. */
const SHOWER = { rail: 1.0, shelf: 0.74 };
/** The shower tray's height (a low walk-in tray, under the 1 cm a foot may rest in). */
const SHOWER_TRAY = 0.01;
/** How far out from the wall the shower's rain head hangs. */
const SHOWER_HEAD_OUT = 0.15;
/** How far in from the shower's back end its riser stands (clear of the gathered curtain at the corner). */
const SHOWER_RISER_BACK = 0.17;
/** The rail's stub across the open side, from the wall to just past the gathered curtain. */
const SHOWER_STUB = 0.28;
const WASH_SHELF = { side: 0.03, middle: 0.33, top: 0.6, height: 0.64 };
/**
 * Room doors (session 16, owner: "the doors are half animated… make them feel like part of the train"): two
 * hinged leaves per doorway, as tall as the cut-away partition, that swing into the room. The partition beside a
 * doorway is only ~0.3 m, too short for sliding leaves to clear a 1.4 m opening (they used to stop at a third of
 * it); a swing reads clearly from above and needs no wall to hide in.
 */
const LEAF_HEIGHT = (FIRST_PERSON ? FPS.doorHeight : PARTITION_HEIGHT) - 0.04;
const { hingeInset: HINGE_INSET, meetGap: LEAF_MEET_GAP, swing: DOOR_SWING, thickness: LEAF_THICKNESS } = ROOM_DOOR;
/** The gangway's concertina sides. */
/** The first-person build closes the gangway up to the doors' head (a corridor between the cars). */
const BELLOWS_HEIGHT = FIRST_PERSON ? FPS.doorHeight + 0.06 : 0.4;
/** Session 69: the lobby's folded linen (one layer's thickness) and the ribbon round each pile. */
const LINEN_LAYER = 0.075;
const LINEN_RIBBON = 0.035;
/** Session 69: the gangway's chequer plate (steel and its raised tread), the lips at its ends and the bellows' folds. */
const GANGWAY_STEEL = '#7E7B78';
const GANGWAY_TREAD = '#9A9792';
const GANGWAY_EDGE = '#5E5B58';
const GANGWAY_LIP = 0.08;
const BELLOWS_FOLD = 0.1;
/** The lobby clock hangs on the front wall between the tea urn and the linen cupboard. */
const CLOCK_X = -1.03;
/** A cabin's picture and wireless shelf sit on the knee-high partition (their tops stay under its cap). */
const PICTURE_Y = INTERIOR_WALL_HEIGHT - 0.14;
/** De-Slop B4: the skirting board's height, and the run-down tier's grimy board. */
const SKIRT_H = 0.07;
/** The lobby's key cabinet behind the desk (session 72): on the floor against the lake wall, under the window sill. */
const KEY_CABINET = { wallGap: 0.016, depth: 0.16, z0: 2.6, z1: 3.5, height: 0.38, cols: 5 };
const SKIRT_WORN_H = 0.12;
const SKIRT_WORN = '#43392F';
/** Session 79: the stains, damp and drips on run-down plaster (PATTERN.grime), upper wall and lower band. */
const WALL_GRIME = '#7A6B53';
const WALL_GRIME_LOW = '#5A4C3A';
/** Session 79: fallen plaster on run-down walls (buildBrokenPlaster): sizes, how far each layer stands proud, colours. */
const PLASTER_MIN_WALL = 1.2;
const PLASTER_END_CLEAR = 0.35;
const PLASTER_CLEAR = 0.45;
const PLASTER_COMFORT_STRIP = 0.8;
/** Furniture low enough that damage can go high on the wall over it (none of it, nor a room's comforts, reaches 0.85 m). */
const PLASTER_LOW_PROPS: ReadonlySet<string> = new Set(['bed', 'bench', 'luggageRack', 'table', 'sofa', 'armchair', 'chair', 'stool', 'bin', 'basket']);
const PLASTER_HIGH_HT = 0.11;
const PLASTER_RIM = 0.006;
const PLASTER_GAP = 0.012;
const PLASTER_LATH = 0.021;
const PLASTER_CRACK_W = 0.012;
/** Cracks stand clear of the rim and the gap (their own plane, so nothing flickers where they meet). */
const PLASTER_CRACK_OUT = 0.0165;
const PLASTER_CRACK_DEPTH = 0.003;
const PLASTER_BOARD = 0.034;
const PLASTER_NAIL = 0.04;
const PLASTER_EDGE = '#D3C9B0';
const PLASTER_DARK = '#2E2620';
const PLASTER_CRACK = '#3E342A';
const RADIO_SHELF_Y = INTERIOR_WALL_HEIGHT - 0.32;

/** How a carriage looks at a refurbishment tier: the whole rags-to-riches story in one table. */
interface Finish {
  wall: string;
  wallLow: string;
  /** Lower wall is wood panelling rather than paint (Luxurious, and passenger classes from Business). */
  panelled: boolean;
  /** The panelling's colour (walnut, or burgundy in the Royal Suite). */
  panel: string;
  cap: string;
  floor: string;
  floorSeam: string;
  floorPattern: number;
  floorScale: number;
  room: string;
  roomSeam: string;
  roomPattern: number;
  roomScale: number;
  runner: { body: string; edge: string } | null;
  curtains: boolean;
  /** The curtains' colour where it is not the carriage theme's (a venue's own). */
  curtain?: string;
  /** 0 bare bulbs, 1 shaded lamps, 2 sconces, 3 brass sconces. */
  lamps: number;
  /** Stacked white globe sconces (the bar's Luxury refit, from the owner's reference). */
  globes?: boolean;
  decor: boolean;
}

/**
 * The venues' walls by refit tier (session 21): worn, then plain cream, then the venue's own colours, then each one's
 * grand finish (the café's green panelling, the dining car's walnut, the bar's warm wood under cream with globe
 * sconces, the dome's midnight blue, the picture palace's mahogany under deep red).
 */
/** Phase 4, the Pool Car: the water's height over the floor (the basin is raised; VenueProps builds it to this), and its leaves. */
export const POOL_WATER_Y = 0.36;
/** The Beach Lounge's lagoon: the water's height over the boards, just under the sand round it. */
const LAGOON_WATER_Y = 0.035;
const POOL_LEAVES = 16;

const VENUE_WALLS: Record<VenueKind, { wall: string; wallLow: string; panel?: string; cap?: string; curtain?: string }[]> = {
  // Fix list 5.4–5.5: the café bright and airy (whitewash, then sage, then green and gold), the dining car warm and
  // evening (oatmeal over terracotta, then claret, then walnut and gold), so they never look alike.
  cafe: [
    { wall: '#F5F0E5', wallLow: '#DCD3C0' },
    { wall: '#F6F0E1', wallLow: '#A9C49C', curtain: '#F2E2B8' },
    { wall: '#F3EADA', wallLow: '#2F5A3E', panel: '#2F5A3E', cap: PALETTE.gold, curtain: '#F2E9D6' },
  ],
  dining: [
    { wall: '#EADBC7', wallLow: '#9C5D50' },
    { wall: '#E6D0BE', wallLow: '#7A2A36', curtain: '#D9B25A' },
    { wall: '#EBD9C2', wallLow: PALETTE.walnut, panel: PALETTE.walnut, cap: PALETTE.gold, curtain: '#7A2A36' },
  ],
  bar: [
    { wall: '#E8E4DA', wallLow: '#A9BCB7' },
    { wall: '#C9DBD7', wallLow: '#24585A', curtain: '#E2B653' },
    { wall: '#F2EBDD', wallLow: '#5A3A28', panel: '#5A3A28', cap: PALETTE.brass, curtain: '#F2E9D6' },
  ],
  dome: [
    { wall: '#E6EBEF', wallLow: '#BCCAD6' },
    { wall: '#CBDDEB', wallLow: '#3E6A93', curtain: '#E2B653' },
    { wall: '#D6DEEC', wallLow: '#22324F', panel: '#22324F', cap: PALETTE.gold, curtain: '#E2B653' },
  ],
  cinema: [
    { wall: '#8C8590', wallLow: '#55505C', cap: '#3A3940' },
    { wall: '#4A3F4E', wallLow: '#6B2A4A', cap: PALETTE.walnutDark, curtain: '#A3283A' },
    { wall: '#7A2A30', wallLow: '#5A2C1E', panel: '#5A2C1E', cap: PALETTE.gold, curtain: '#8E1F2B' },
  ],
  // Phase 4, the Riviera: the play car whitewash, then sunshine and sky, then candy stripes under a gold cap; the spa
  // stone, sage, then teak panelling; the pool white tile, aqua, then blue and white with brass.
  kids: [
    { wall: '#F4F0E4', wallLow: '#D9D2BE' },
    { wall: '#F8E7A8', wallLow: '#8FCBEA', curtain: '#F25C54' },
    { wall: '#FBEFD0', wallLow: '#E8604C', panel: '#4FA8E0', cap: PALETTE.gold, curtain: '#F7B32B' },
  ],
  spa: [
    { wall: '#ECE7DC', wallLow: '#C9C1AE' },
    { wall: '#DCE6D8', wallLow: '#8FA88A', curtain: '#F2E9D6' },
    { wall: '#EEE6D6', wallLow: '#8A6A4A', panel: '#8A6A4A', cap: PALETTE.brass, curtain: '#E9DFC8' },
  ],
  pool: [
    { wall: '#EEF3F2', wallLow: '#C7D6D6' },
    { wall: '#E7F3F4', wallLow: '#4FB4C9', curtain: '#F7F4EE' },
    { wall: '#F4F7F6', wallLow: '#1E5F8E', panel: '#1E5F8E', cap: PALETTE.brass, curtain: '#F7F4EE' },
  ],
};
// Phase 4: a route's own walls for a venue type it shares (the Riviera's smoothie bar and seafood diner).
for (const [type, dress] of Object.entries(ACTIVE_ROUTE.dress ?? {})) {
  if (dress?.walls && type in VENUE_WALLS) VENUE_WALLS[type as VenueKind] = dress.walls;
}

function venueFinish(kind: VenueKind, tier: number): Finish | null {
  if (tier <= 0) return null;
  const w = VENUE_WALLS[kind][Math.min(3, tier) - 1];
  const boards = { floor: PALETTE.boards, floorSeam: PALETTE.boardsSeam, floorPattern: PATTERN.boards, floorScale: 0.3, room: PALETTE.boards, roomSeam: PALETTE.boardsSeam, roomPattern: PATTERN.boards, roomScale: 0.3 };
  return {
    ...boards,
    wall: w.wall, wallLow: w.wallLow, panelled: !!w.panel, panel: w.panel ?? PALETTE.walnut, cap: w.cap ?? PALETTE.walnut,
    runner: null, curtains: tier >= 2, curtain: w.curtain, lamps: Math.min(3, tier), globes: kind === 'bar' && tier >= 3, decor: false,
  };
}

function finishFor(type: CarriageType, tier: number, t: CarriageTheme): Finish {
  const tiled = type === 'bathroom';
  const venue = isVenueType(type) ? venueFinish(type as VenueKind, tier) : null;
  if (venue) return venue;
  if (isPassengerType(type) && tier >= 3) {
    // Business, First Class and the Royal Suite: panelled, a runner edged in silver or gold, brass sconces.
    const edge = tier === 3 ? '#C9D2DC' : PALETTE.gold;
    // First Class panels in polished mahogany under a gold cap (session 53; they were deep navy), Business keeps walnut,
    // the Royal Suite burgundy.
    const panel = tier >= 5 ? '#5A1A28' : tier === 4 ? '#5C2E21' : PALETTE.walnut;
    return {
      wall: t.wall, wallLow: t.wallLow, panelled: true, panel, cap: tier >= 4 ? PALETTE.gold : PALETTE.walnut,
      floor: PALETTE.boards, floorSeam: PALETTE.boardsSeam, floorPattern: PATTERN.boards, floorScale: 0.3,
      room: PALETTE.boards, roomSeam: PALETTE.boardsSeam, roomPattern: PATTERN.boards, roomScale: 0.3,
      // First Class's corridor runner is its champagne carpet (session 53: a sapphire runner made the corridor a dark band).
      runner: { body: tier === 4 ? t.carpet : t.deep, edge }, curtains: true, lamps: 3, decor: true,
    };
  }
  if (tier <= 0) {
    return {
      wall: PALETTE.wallWorn, wallLow: PALETTE.wallWornLow, panelled: false, panel: PALETTE.walnut, cap: '#857A69',
      floor: PALETTE.plankWorn, floorSeam: PALETTE.plankWornSeam, floorPattern: PATTERN.boards, floorScale: 0.3,
      room: PALETTE.plankWorn, roomSeam: PALETTE.plankWornSeam, roomPattern: PATTERN.boards, roomScale: 0.3,
      runner: null, curtains: false, lamps: 0, decor: false,
    };
  }
  const oakRoom = tiled ? { room: '#F4F1EA', roomSeam: '#DCE3E0', roomPattern: PATTERN.checker, roomScale: 0.3 } : { room: PALETTE.boards, roomSeam: PALETTE.boardsSeam, roomPattern: PATTERN.boards, roomScale: 0.3 };
  // Cabins keep their floorboards at every tier: the mat is what gets finer.
  const carpetRoom = oakRoom;
  const base = {
    wall: t.wall, wallLow: t.wallLow, panelled: tier >= 3, panel: PALETTE.walnut, cap: PALETTE.walnut,
    floor: PALETTE.boards, floorSeam: PALETTE.boardsSeam, floorPattern: PATTERN.boards, floorScale: 0.3,
  };
  // Repaired: sound, clean and plain (neutral paint); the carriage's own colours arrive at Cosy.
  if (tier === 1) return { ...base, wall: '#EFEADF', wallLow: '#D8D0C0', ...oakRoom, runner: null, curtains: false, lamps: 1, decor: false };
  if (tier === 2) return { ...base, ...carpetRoom, runner: { body: t.deep, edge: t.wall }, curtains: true, lamps: 2, decor: false };
  return { ...base, ...carpetRoom, runner: { body: t.deep, edge: PALETTE.gold }, curtains: true, lamps: 3, decor: true };
}

interface Slot {
  x: number;
  y: number;
  z: number;
  ry?: number;
}

const tmpMatrix = new THREE.Matrix4();
/**
 * A blind hangs this far back from the outer face of the rooms' wall (the face the camera sees), in front of the
 * lamplit glass and the sash bar: drawn down, it hides the lit window.
 */
const BLIND_INSET = 0.012;
const tmpQuat = new THREE.Quaternion();
const tmpPos = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);
const tmpScale = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);

/**
 * A row of stock (towels, rolls, suitcases) as instanced meshes: one draw per look however much is on the
 * shelf. Slots fill in order; slot i uses geometry i % looks.
 */
class StockRack {
  private readonly meshes: THREE.InstancedMesh[];
  private shown = -1;

  constructor(parent: THREE.Group, geometries: THREE.BufferGeometry[], slots: Slot[], castShadow = false, label = 'stock') {
    const looks = geometries.length;
    this.meshes = geometries.map((geometry, k) => {
      const capacity = Math.max(1, Math.ceil((slots.length - k) / looks));
      const mesh = new THREE.InstancedMesh(geometry, MATERIALS.solid, capacity);
      // Each instance is an object for the clipping audit.
      mesh.userData.stock = label;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      mesh.userData.shared = true;
      parent.add(mesh);
      return mesh;
    });
    slots.forEach((slot, i) => {
      tmpQuat.setFromAxisAngle(UP, slot.ry ?? 0);
      tmpMatrix.compose(tmpPos.set(slot.x, slot.y, slot.z), tmpQuat, ONE);
      this.meshes[i % looks].setMatrixAt(Math.floor(i / looks), tmpMatrix);
    });
    for (const mesh of this.meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      // Bounds over every slot, so culling stays right whatever is shown.
      mesh.computeBoundingSphere();
      mesh.count = 0;
    }
    this.looks = looks;
  }

  private readonly looks: number;

  /** Takes the stock out of the carriage (its geometries are shared and kept). */
  remove(parent: THREE.Group): void {
    for (const mesh of this.meshes) parent.remove(mesh);
  }

  show(count: number): void {
    if (count === this.shown) return;
    this.shown = count;
    this.meshes.forEach((mesh, k) => {
      mesh.count = Math.max(0, Math.min(mesh.instanceMatrix.count, Math.ceil((count - k) / this.looks)));
    });
  }
}

/** A doorway's sliding door: two leaves that part and slide into the wall on either side. */
export interface RoomDoor {
  kind: 'cabin' | 'bath';
  index: number;
  /** Doorway centre in carriage-local coordinates. */
  x: number;
  z: number;
  open: number;
  locked: boolean;
  width: number;
  /** First of this door's two instances in the carriage's leaf mesh. */
  instance: number;
  /** Each leaf's hinge (z, at the front and back posts), and the leaves' length: they meet in the middle. */
  hinges: [number, number];
  leafLength: number;
}

/**
 * One carriage as a clean dollhouse cross-section, built from its floor plan and its refurbishment tier:
 * two-skin walls (interior finish inside, livery outside) with windows; a flat, quiet floor per room;
 * sliding doors on every room; the gangway to the next car; furniture that improves with the tier.
 * Static parts merge into a handful of meshes. Things that change (beds that pop in, dirt, stock, doors)
 * are small separate meshes the gameplay layer toggles.
 */
/** Sliced builds (session 16): walls and props laid per slice before a frame may end. */
const WALLS_PER_SLICE = 3;
const PROPS_PER_SLICE = 4;
/** Bags on each board of the lobby rack: the short rack's one board, then each board of the long one. */
const RACK_CASES_SHORT = 4;
const RACK_CASES_LONG = 5;

/** Phase 1, the Broken state: how far a crack stands proud of the pane, and the thickness of a flake of paint. */
const CRACK_PROUD = 0.012;
/** De-Slop B6: the cracked pane's rays (angle, length in metres, the turn at its kink). */
const CRACK_RAYS: readonly [number, number, number][] = [[0.3, 0.26, 0.22], [1.25, 0.2, -0.3], [2.2, 0.24, 0.25], [3.3, 0.18, -0.2], [4.3, 0.25, 0.3], [5.4, 0.16, -0.25]];
const PEEL_DEPTH = 0.006;
/** The Broken tier's grime: water streaks stand this far proud of the wall; the dirt band along the wall's foot. */
const STREAK_DEPTH = 0.004;
const GRIME_DEPTH = 0.36;
const GRIME_THICK = 0.004;
const GRIME_LIFT = 0.008;

export class CarriageView {
  readonly group = new THREE.Group();
  readonly cabinBeds: THREE.Group[] = [];
  /** Window blinds in the cabins (session 22): down at lights out. One instanced draw for the carriage. */
  private blinds: THREE.InstancedMesh | null = null;
  private readonly blindSlots: { cabin: number; x: number; y: number; z: number; width: number }[] = [];
  private readonly blindLevel: number[] = [];
  readonly bathroomFixtures: THREE.Group[] = [];
  readonly roomDoors: RoomDoor[] = [];
  /** Washing-machine drums: spun by animate() so the laundry is always going. */
  private readonly spinners: THREE.Object3D[] = [];

  /** Comfort props per room (lamps, flowers, radios; soaps, towel rails), rebuilt when one is bought. */
  /** Each room's comforts: one group, or two while the comfort just bought still has its own (popping in). */
  private cabinComforts: THREE.Group[][] = [];
  private bathComforts: THREE.Group[][] = [];
  /** Each cabin's mess after a guest leaves: pieces that clear away as it is tidied, and floor stains. */
  private readonly mess: CabinMess[] = [];
  /** Each cabin's mat: its own material, so a dirty room's mat dims and brightens back as it is tidied. */
  private readonly cabinLocked: boolean[] = [];
  private readonly bathLocked: boolean[] = [];
  private readonly doors: THREE.Mesh[] = [];
  private readonly bathroomTowels: StockRack[] = [];
  private readonly bathroomRolls: StockRack[] = [];
  private shelfTowels: StockRack | null = null;
  private shelfRolls: StockRack | null = null;
  private luggage: StockRack | null = null;
  /** The lobby rack's upgrades bought (session 26): 0 short with an old trunk, 1 long, 2 long and brass. */
  private rackLevel = 0;
  private rackMesh: THREE.Mesh | null = null;
  private suitcaseGeos: THREE.BufferGeometry[] = [];
  private luggageCount = 0;
  /** Every room door's two leaves, instanced: one draw for the whole carriage. */
  private leafMesh: THREE.InstancedMesh | null = null;
  private doorOpen = 0;
  readonly theme: CarriageTheme;
  /** What sleepers are tucked under: matches the bedspread at this tier. */
  readonly blanketColor: string;
  private readonly finish: Finish;

  /** A passenger carriage's class (from its tier); null for service cars. */
  readonly cls: ClassDef | null;
  /** The paint outside: the class's own livery on passenger carriages, the train's livery on service cars. */
  readonly liveryBody: THREE.Material;
  readonly liveryTrim: THREE.Material;

  /** Venue carriages (session 20): each table, stool or row of seats, shown once bought. */
  /**
   * Final audit (B07): a venue's tables, stools and rows in one mesh (and one for their lamps), drawn as the runs of
   * open groups (seats open front to back, so usually one run: one draw for a whole café instead of one a table). A
   * group being dropped in by its purchase is drawn on its own meanwhile (`venueGroupObject`).
   */
  private venueSeats: { solid: THREE.Mesh | null; glow: THREE.Mesh | null; ranges: { s: [number, number]; g: [number, number] }[]; open: boolean[]; dropping: Set<number> } | null = null;
  /** The dining car's plates left on a table after a meal, per table. */
  private readonly venueDirt: THREE.Group[] = [];
  /** What menu and station tiles add (the pastries, a second machine, the piano, telescopes), by unlock key. */
  private readonly venueExtras = new Map<string, THREE.Group>();
  /** Plates waiting on the dining car's pass. */
  private readonly passPlates: THREE.Group[] = [];
  /** The bar's party bulbs: one mesh, lit a bulb at a time through its draw range. */
  private barBulbs: THREE.Mesh | null = null;
  private barBulbCount = 0;
  private barLit = -1;
  private barParty = false;
  private clock = 0;
  /** The cinema (session 21): the picture on the screen and the projector's beam, shown while a film is on. */
  private filmPicture: THREE.Mesh | null = null;
  private filmBeam: THREE.Mesh | null = null;
  private filmOn = false;
  /** Phase 4: the Pool Car's water (two shimmering layers), its leaves, and the play car's puppets. */
  private poolWater: THREE.Mesh[] = [];
  private poolLeaves: THREE.Mesh | null = null;
  private poolLeafCount = 0;
  private puppets: THREE.Group | null = null;
  /** The dome's "next view" bubble. */
  private venueSign: THREE.Sprite | null = null;
  private venueSignKey = '';

  /**
   * `sliced`: build nothing yet; the owner runs `buildSteps()` a slice at a time over several frames (a refit or
   * a coupling during play must never stall a frame; session 16). Otherwise it is built at once (loading a save).
   */
  constructor(readonly layout: CarriageLayout, readonly index: number, readonly tier = 0, sliced = false) {
    const passenger = isPassengerType(layout.type);
    this.cls = passenger ? classOfTier(tier) : null;
    const cls = this.cls;
    // Phase 1: the Family Sleeper keeps its own warm colours through its refits (its class shows in the finish).
    this.theme = cls && cls.id !== 'basic' && layout.type !== 'familySleeper' ? CLASS_THEMES[cls.id] : CARRIAGE_THEMES[layout.type];
    this.finish = finishFor(layout.type, tier, this.theme);
    // De-Slop B4: the kicked-down duvet is the made bed's own blanket (the bed model's cover is the class's deep colour).
    this.blanketColor = tier <= 0 ? '#6C6152' : tier >= 4 ? this.theme.blanket : this.theme.deep;
    this.liveryBody = cls ? litMaterial(`livery:${cls.id}`, { vertexColors: true, color: cls.livery.body }, { surface: SURFACES.paint, light: true }) : MATERIALS.livery;
    this.liveryTrim = cls ? litMaterial(`trim:${cls.id}`, { vertexColors: true, color: cls.livery.trim }, { surface: tier >= 4 ? SURFACES.brass : SURFACES.paint, light: true }) : MATERIALS.liveryTrim;
    if (sliced) return;
    const steps = this.buildSteps();
    while (!steps.next().done) {
      // built at once
    }
  }

  /** The whole build in small slices (each yield is a point where a frame may end). */
  *buildSteps(): Generator<void, void, void> {
    yield* this.buildStatic();
    yield* this.buildRooms();
    this.buildBlinds();
    this.built = true;
    this.rebuildDressing();
    yield* this.buildVenue();
    this.buildRoomDoors();
    this.buildDoors();
    yield;
    this.buildStock();
    this.buildCat();
    // Final audit (B06): the carriage's merged meshes in smaller numbers (about 40% less memory, page and GPU).
    yield* compactSteps(this.group);
    CarriageView.shadowEpoch++;
  }

  /** The lobby cat, curled up on the reception desk (session 18); null in carriages without a desk. */
  cat: TrainCat | null = null;

  private buildCat(): void {
    // The lobby's own cat: a second entrance's desk has none (there was one on each).
    const desk = this.layout.type === 'lobby' ? this.layout.props.find((p) => p.kind === 'desk') : undefined;
    if (!desk) return;
    this.cat = new TrainCat();
    // The desk's top: a trestle table when run down, a felt-topped counter once repaired (see buildProp).
    this.cat.place(desk.rect, FLOOR_Y + (this.tier <= 0 ? 0.84 : 0.925));
    this.group.add(this.cat.group);
  }

  /**
   * Bumped whenever something that casts into the static moon shadow appears, disappears or is finished
   * (a carriage built, a bed or a fixture shown): TrainState redraws the static shadows when it changes.
   */
  static shadowEpoch = 0;

  setCabinLocked(cabin: number, locked: boolean): void {
    if (this.cabinLocked[cabin] !== locked) CarriageView.shadowEpoch++;
    const bed = this.cabinBeds[cabin];
    const room = this.layout.cabins[cabin]?.room;
    if (room) this.setCover(`cabin:${cabin}`, room, locked);
    if (bed) bed.visible = !locked;
    for (const g of this.cabinComforts[cabin] ?? []) g.visible = !locked;
    const changed = (this.cabinLocked[cabin] ?? false) !== locked;
    this.cabinLocked[cabin] = locked;
    if (changed) this.rebuildDressing();
    const mess = this.mess[cabin];
    if (mess && locked) mess.group.visible = false;
    const door = this.roomDoors.find((d) => d.kind === 'cabin' && d.index === cabin);
    if (door) door.locked = locked;
  }

  setBathroomLocked(bathroom: number, locked: boolean): void {
    CarriageView.shadowEpoch++;
    this.bathLocked[bathroom] = locked;
    if (locked) {
      this.bathroomTowels[bathroom]?.show(0);
      this.bathroomRolls[bathroom]?.show(0);
    }
    const fixtures = this.bathroomFixtures[bathroom];
    const room = this.layout.bathrooms[bathroom]?.room;
    if (room) this.setCover(`bath:${bathroom}`, room, locked);
    if (fixtures) fixtures.visible = !locked;
    for (const g of this.bathComforts[bathroom] ?? []) g.visible = !locked;
    const door = this.roomDoors.find((d) => d.kind === 'bath' && d.index === bathroom);
    if (door) door.locked = locked;
  }

  /** A cabin after its guest leaves: the bed they slept in, something of theirs on the floor, dust and crumbs. */
  setDirt(cabin: number, spots: boolean[]): void {
    const mess = this.mess[cabin];
    if (!mess) return;
    // A room still for sale has nothing in it to tidy.
    const dirty = spots.some(Boolean) && !this.cabinLocked[cabin];
    if (mess.group.visible === dirty) return;
    mess.group.visible = dirty;
    mess.clean = 0;
    if (dirty) this.poseMess(mess);
  }

  /** The guest has just got up and gone: the room turns untidy over a moment instead of all at once. */
  playMessArrival(cabin: number): void {
    const mess = this.mess[cabin];
    if (!mess) return;
    mess.appear = 0;
    this.poseMess(mess);
  }

  /**
   * Covered rooms (session 22): a locked room wears a low lid on its knee-high walls (with a brass padlock), so
   * nobody can see into it until it is bought. It sits no higher than the walls at its edges and rises gently
   * inward, so it never hides more of the corridor than the walls already do. `takeCover` hands a lid to the
   * reveal, which lifts it away.
   */
  private readonly covers = new Map<string, THREE.Group>();

  private setCover(key: string, room: Rect, on: boolean): void {
    const lid = this.covers.get(key);
    if (on && !lid) {
      const group = buildCover(room);
      this.covers.set(key, group);
      this.group.add(group);
    } else if (!on && lid) {
      this.covers.delete(key);
      this.group.remove(lid);
      disposeTree(lid);
    }
  }

  /** A room's lid, taken off the carriage for the reveal to lift away (it disposes of it); null if it has none. */
  takeCover(key: string): THREE.Group | null {
    const lid = this.covers.get(key) ?? null;
    if (lid) this.covers.delete(key);
    return lid;
  }

  /** The view has finished building (sliced builds run over several frames). */
  private built = false;
  /** Each class's furnishings round the open rooms (the stool and lantern, the desk, the minibar…): one merged mesh. */
  private dressing: THREE.Mesh[] = [];

  /**
   * Session 22: a locked room shows nothing inside, so the class furnishings are drawn for the open rooms only,
   * merged per carriage (a solid mesh and its lamp glow) and rebuilt when a room opens.
   */
  private rebuildDressing(): void {
    if (!this.built || !this.cls) return;
    for (const mesh of this.dressing) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
    }
    this.dressing = [];
    const solid = new GeoBuilder();
    const glow = new GeoBuilder();
    for (const cabin of this.layout.cabins) if (!this.cabinLocked[cabin.index]) buildClassDressing(solid, glow, cabin, this.tier, this.theme);
    for (const [builder, material] of [[solid, MATERIALS.solid], [glow, MATERIALS.lamps]] as const) {
      if (builder.isEmpty) continue;
      const mesh = new THREE.Mesh(builder.build(), material);
      mesh.castShadow = material === MATERIALS.solid;
      mesh.receiveShadow = true;
      if (mesh.castShadow) mesh.layers.enable(STATIC_CASTER_LAYER);
      this.group.add(mesh);
      this.dressing.push(mesh);
    }
  }

  /** A cabin's window blinds: 0 up, 1 down (lights out). */
  setBlind(cabin: number, level: number): void {
    if (!this.blinds || this.blindLevel[cabin] === level) return;
    this.blindLevel[cabin] = level;
    this.layBlinds();
  }

  /** Every window's blind on this carriage (the opening's covered carriage): 0 up, 1 down. */
  setAllBlinds(level: number): void {
    if (!this.blinds || this.allBlinds === level) return;
    this.allBlinds = level;
    this.layBlinds();
  }

  private allBlinds = 0;
  /** The reveal rolls every blind up one after another, front to back (0 all down … 1 all up), or null. */
  private blindSweep: number | null = null;

  /** Session 23: the opening reveal's blinds, rolling up in a wave along the carriage. */
  setBlindSweep(t: number | null): void {
    if (this.blindSweep === t) return;
    this.blindSweep = t;
    this.layBlinds();
  }

  private layBlinds(): void {
    const mesh = this.blinds;
    if (!mesh) return;
    let any = false;
    const n = this.blindSlots.length;
    this.blindSlots.forEach((slot, i) => {
      let all = this.allBlinds;
      if (this.blindSweep !== null) {
        // Slots run front to back along the wall; each rolls up over a third of the sweep, a little after the last.
        const k = Math.min(1, Math.max(0, (this.blindSweep * (n + 2) - i) / 3));
        all = 1 - k * k * (3 - 2 * k);
      }
      const level = Math.max(slot.cabin >= 0 ? (this.blindLevel[slot.cabin] ?? 0) : 0, all);
      if (level > 0) any = true;
      tmpMatrix.makeScale(1, Math.max(0.001, level), slot.width).setPosition(slot.x, slot.y, slot.z);
      mesh.setMatrixAt(i, tmpMatrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = any;
  }

  /**
   * The opening's covered carriage (session 22): a slate roof over the whole carriage, sitting on its walls, so
   * nothing inside shows until it is opened. `takeCarriageCover` hands it to the reveal.
   */
  private roof: THREE.Mesh | null = null;

  setCarriageCovered(on: boolean): void {
    if (on && !this.roof) {
      this.roof = buildCarriageRoof();
      this.group.add(this.roof);
    } else if (!on && this.roof) {
      this.group.remove(this.roof);
      this.roof.geometry.dispose();
      this.roof = null;
    }
  }

  takeCarriageCover(): THREE.Mesh | null {
    const roof = this.roof;
    this.roof = null;
    return roof;
  }

  /**
   * Blinds for the cabins' windows on the rooms' outer wall (the face the camera looks at): a cream roller blind
   * in each opening, in front of the lamplit glass, hung from its top so it unrolls downward. One instanced mesh;
   * all up to start.
   */
  private buildBlinds(): void {
    const [WY0, WY1] = this.layout.windowBand;
    for (const wall of this.layout.walls) {
      if (wall.kind !== 'exterior' || wall.x0 <= 0 || wall.z1 - wall.z0 < wall.x1 - wall.x0) continue;
      const { count, slot, width } = windowSpacing(wall.z1 - wall.z0);
      for (let i = 0; i < count; i++) {
        const zc = wall.z0 + slot * (i + 0.5);
        // A cabin's own windows go down at lights out; every window goes down while the carriage is covered.
        const cabin = this.layout.cabins.find((c) => zc - width / 2 > c.room.z0 && zc + width / 2 < c.room.z1);
        this.blindSlots.push({ cabin: cabin ? cabin.index : -1, x: wall.x1 - BLIND_INSET, y: FLOOR_Y + WY1 - 0.006, z: zc, width: width - 0.03 });
      }
    }
    if (this.blindSlots.length === 0) return;
    // One metre wide and the band's height, hung from its top; each window scales it to its own width.
    const height = WY1 - WY0 - 0.012;
    const b = new GeoBuilder();
    b.object('blind');
    const fabric = this.finish.curtains ? this.finish.curtain ?? this.theme.curtain : '#EFE6D2';
    b.box(0, -height / 2, 0, 0.006, height, 1, fabric, 0, { shade: 0.95 });
    b.box(0, -height + 0.008, 0, 0.012, 0.016, 1, PALETTE.walnut, 0, FLAT);
    const mesh = new THREE.InstancedMesh(b.build(), MATERIALS.solid, this.blindSlots.length);
    this.blindSlots.forEach((slot, i) => mesh.setMatrixAt(i, tmpMatrix.makeScale(1, 0.001, slot.width).setPosition(slot.x, slot.y, slot.z)));
    mesh.visible = false;
    // Each blind is its own object for the clipping audit.
    mesh.userData.stock = 'blind';
    this.blinds = mesh;
    this.group.add(mesh);
  }

  /**
   * Tidying (0..1, session 23: something you watch happen). The dust, crumbs and wrapper are swept in to the broom
   * one after another and puff away; their thing on the floor is picked up (up into the conductor's hands, gone);
   * then the bed: the pillow is put straight with a plump, the thrown-back corner turned down, the creased sheet
   * smoothed, and the duvet pulled up the bed and flat. `onPop` hears each swept piece go (world position).
   */
  setDirtFade(cabin: number, _spot: number, progress: number, onPop?: (x: number, y: number, z: number) => void): void {
    const mess = this.mess[cabin];
    if (!mess || !mess.group.visible) return;
    const before = mess.clean;
    mess.clean = progress;
    if (progress === before && mess.appear >= MESS_APPEAR_SECONDS) return;
    this.poseMess(mess, onPop, before);
  }

  /** Where every piece of a used room is now, from how far it has arrived and how far it has been tidied. */
  private poseMess(mess: CabinMess, onPop?: (x: number, y: number, z: number) => void, before = mess.clean): void {
    const a = Math.min(1, mess.appear / MESS_APPEAR_SECONDS);
    const c = mess.clean;
    const window = (t: number, from: number, span: number): number => Math.min(1, Math.max(0, (t - from) / span));
    const smooth = (t: number): number => t * t * (3 - 2 * t);
    const hide = (part: MessPart, gone: boolean, pop: boolean): void => {
      if (part.mesh.visible && gone && pop && onPop && c > before) {
        part.mesh.getWorldPosition(tmpPos);
        onPop(tmpPos.x, tmpPos.y + 0.15, tmpPos.z);
      }
      part.mesh.visible = !gone;
    };
    for (const part of mess.parts) {
      const { mesh, home } = part;
      mesh.position.set(home.x, home.y, home.z);
      mesh.rotation.set(0, home.ry, 0);
      mesh.scale.setScalar(home.scale);
      switch (part.role) {
        case 'litter': {
          // Arriving: each bit pops into place. Tidying: swept along the floor to the broom, a few little hops.
          const show = easeOutBackLite(window(a, 0.3 + part.k * 0.08, 0.25));
          const t = window(c, 0.04 + part.k * 0.09, 0.2);
          const e = smooth(t);
          mesh.position.set(home.x + (mess.heart.x - home.x) * e, home.y + Math.abs(Math.sin(e * Math.PI * 3)) * 0.04, home.z + (mess.heart.z - home.z) * e);
          mesh.scale.setScalar(Math.max(0.001, home.scale * show * (1 - 0.6 * e)));
          hide(part, t >= 1, true);
          break;
        }
        case 'floor': {
          // Arriving: it drops from their hand and bounces. Tidying: picked up, up into the conductor's hands.
          const drop = window(a, 0.45, 0.4);
          const fall = drop < 0.7 ? 1 - (drop / 0.7) ** 2 : Math.sin(((drop - 0.7) / 0.3) * Math.PI) * 0.12;
          const t = window(c, 0.34, 0.22);
          const e = smooth(t);
          mesh.position.set(
            home.x + (mess.heart.x - home.x) * e,
            home.y + 0.55 * fall * (drop > 0 ? 1 : 0) + (0.95 * e + Math.sin(e * Math.PI) * 0.3),
            home.z + (mess.heart.z - home.z) * e,
          );
          mesh.rotation.y = home.ry + (1 - drop) * 1.2 + e * 2.5;
          mesh.scale.setScalar(Math.max(0.001, home.scale * (drop > 0 ? 1 : 0.001) * (1 - 0.6 * e)));
          hide(part, t >= 1, true);
          break;
        }
        case 'pillow': {
          // Knocked askew as they get up; put straight with a plump, then it is the made pillow again.
          const askew = smooth(window(a, 0, 0.45));
          const t = window(c, 0.52, 0.18);
          const e = smooth(t);
          const k = askew * (1 - e);
          mesh.position.set(mess.pillowHome.x + (home.x - mess.pillowHome.x) * k, home.y, mess.pillowHome.z + (home.z - mess.pillowHome.z) * k);
          mesh.rotation.y = home.ry * k;
          const plump = Math.sin(e * Math.PI) * 0.18;
          mesh.scale.set(1 + plump, Math.max(0.001, (0.82 + 0.18 * (1 - askew)) * (1 + plump)), 1 + plump);
          hide(part, t >= 1, false);
          break;
        }
        case 'corner': {
          const up = smooth(window(a, 0.1, 0.4));
          const t = window(c, 0.56, 0.16);
          const e = smooth(t);
          mesh.rotation.y = home.ry * up * (1 - e);
          mesh.scale.set(1, Math.max(0.001, up * (1 - 0.9 * e)), 1);
          hide(part, t >= 1, false);
          break;
        }
        case 'sheet': {
          const up = smooth(window(a, 0, 0.35));
          const t = window(c, 0.6, 0.3);
          mesh.scale.set(1, Math.max(0.001, up * (1 - smooth(t))), 1);
          hide(part, t >= 1, false);
          break;
        }
        case 'duvet': {
          // Kicked down into a roll as they get up; pulled back up the bed and smoothed flat.
          const kicked = smooth(window(a, 0, 0.5));
          const t = window(c, 0.62, 0.34);
          const e = smooth(t);
          const spread = 1 - kicked + e;
          mesh.position.z = home.z - Math.min(1, spread) * mesh.userData.reach;
          mesh.scale.set(1, Math.max(0.001, 0.15 + 0.85 * kicked * (1 - e)), 1 + 0.9 * Math.min(1, spread));
          hide(part, t >= 1, false);
          break;
        }
      }
    }
  }

  setBathroomStock(bathroom: number, towels: number, rolls: number): void {
    // A locked washroom shows nothing inside (session 22).
    const open = !this.bathLocked[bathroom];
    this.bathroomTowels[bathroom]?.show(open ? towels : 0);
    this.bathroomRolls[bathroom]?.show(open ? rolls : 0);
  }

  setShelfStock(towels: number, rolls: number): void {
    this.shelfTowels?.show(towels);
    this.shelfRolls?.show(rolls);
  }

  setLuggageCount(count: number): void {
    this.luggageCount = count;
    this.luggage?.show(count);
  }

  /** The lobby rack grows (session 26): rebuilt in place, the bags laid out again on the new rack. */
  setRackLevel(level: number): void {
    if (level === this.rackLevel) return;
    this.rackLevel = level;
    if (!this.built) return;
    this.buildRack();
    this.buildLuggage();
    this.luggage?.show(this.luggageCount);
    CarriageView.shadowEpoch++;
  }

  /** The lobby's luggage rack, on its own so an upgrade rebuilds only it. */
  private buildRack(): void {
    if (this.rackMesh) {
      this.group.remove(this.rackMesh);
      this.rackMesh.geometry.dispose();
      this.rackMesh = null;
    }
    const rack = this.layout.props.find((p) => p.kind === 'rack');
    if (!rack) return;
    const b = new GeoBuilder();
    buildLobbyRack(b, rack.rect, this.tier, this.rackLevel);
    if (b.isEmpty) return;
    const mesh = new THREE.Mesh(b.build(), MATERIALS.solid);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.layers.enable(STATIC_CASTER_LAYER);
    this.group.add(mesh);
    this.rackMesh = mesh;
  }

  /** Where the bags stand: on the lobby rack by its level, or on a Luggage Car's two long racks. */
  private buildLuggage(): void {
    if (this.luggage) {
      this.luggage.remove(this.group);
      this.luggage = null;
    }
    const cases: Slot[] = [];
    const lobby = this.layout.props.find((p) => p.kind === 'rack');
    if (lobby) {
      const r = lobby.rect;
      const end = this.rackLevel >= 1 ? r.z1 : RACK_SHORT_Z1;
      const cx = (r.x0 + r.x1) / 2;
      const top = this.rackLevel >= 1 ? RACK_CASES_LONG : RACK_CASES_SHORT;
      const low = this.rackLevel >= 1 ? RACK_CASES_LONG : 0;
      for (let i = 0; i < top; i++) cases.push({ x: cx, y: FLOOR_Y + 0.86, z: r.z0 + (end - r.z0) * ((i + 0.5) / top), ry: Math.PI / 2 });
      for (let i = 0; i < low; i++) cases.push({ x: cx, y: FLOOR_Y + 0.44, z: r.z0 + (end - r.z0) * ((i + 0.5) / low), ry: Math.PI / 2 });
    }
    for (const rack of this.layout.props.filter((p) => p.kind === 'luggageRack')) {
      const capacity = 8;
      const cols = 2;
      const rows = Math.ceil(capacity / cols);
      const depth = rack.rect.z1 - rack.rect.z0;
      for (let i = 0; i < capacity; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols) % rows;
        const x = rack.rect.x0 + (rack.rect.x1 - rack.rect.x0) * ((col + 0.5) / cols);
        const z = rack.rect.z0 + depth * ((row + 0.5) / rows);
        cases.push({ x, y: FLOOR_Y + 0.86, z, ry: Math.PI / 2 });
      }
    }
    if (cases.length > 0) this.luggage = new StockRack(this.group, this.suitcaseGeos, cases, true, 'stock:luggage');
  }

  /** 0 = closed, 1 = open. Platform doors slide along the carriage. */
  setDoorOpen(amount: number): void {
    if (amount === this.doorOpen) return;
    this.doorOpen = amount;
    for (const door of this.doors) {
      const closedZ = door.userData.closedZ as number;
      // Not quite the whole width: the open leaf stops clear of the first window frame along the wall.
      door.position.z = closedZ + amount * (DOOR_Z1 - DOOR_Z0) * 0.88;
    }
  }

  /** Slides a room door: the two leaves part and disappear into the wall on either side. */
  /** 0 shut, 1 open: both leaves swing into the room together (eased, so they settle softly either way). */
  setRoomDoor(door: RoomDoor, amount: number): void {
    if (amount === door.open || !this.leafMesh) return;
    door.open = amount;
    const swing = DOOR_SWING * smoothstep01(amount);
    for (let k = 0; k < 2; k++) {
      // The front leaf points back along the doorway when shut and turns toward the room (+x) as it opens; the
      // back leaf is its mirror image.
      const yaw = k === 0 ? swing : Math.PI - swing;
      tmpPos.set(door.x, FLOOR_Y + LEAF_HEIGHT / 2, door.hinges[k]);
      tmpQuat.setFromAxisAngle(UP, yaw);
      tmpMatrix.compose(tmpPos, tmpQuat, tmpScale.set(1, 1, door.leafLength));
      this.leafMesh.setMatrixAt(door.instance + k, tmpMatrix);
    }
    this.leafMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Dresses every room with the comforts bought for this carriage and returns one group per room (each
   * pivots on its cluster of props, so the gameplay layer can pop them in). Locked rooms stay bare. With `fresh`, the
   * comfort just bought is built in groups of its own and only those are returned (owner, after the final audit: only
   * the new thing pops in, not everything the rooms already had).
   */
  setComforts(keys: readonly ComfortKey[], fresh?: ComfortKey): THREE.Group[] {
    for (const g of [...this.cabinComforts.flat(), ...this.bathComforts.flat()]) {
      this.group.remove(g);
      g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    this.cabinComforts = [];
    this.bathComforts = [];
    if (keys.length === 0) return [];
    const split = fresh !== undefined && keys.includes(fresh);
    const make = (build: (b: GeoBuilder, glow: GeoBuilder, screens: ScreenQuad[]) => void, pivot: { x: number; z: number }, visible: boolean): THREE.Group | null => {
      const b = new GeoBuilder();
      const glow = new GeoBuilder();
      const screens: ScreenQuad[] = [];
      build(b, glow, screens);
      if (b.isEmpty && glow.isEmpty && screens.length === 0) return null;
      const group = new THREE.Group();
      group.position.set(pivot.x, FLOOR_Y, pivot.z);
      for (const [builder, material] of [[b, MATERIALS.solid], [glow, MATERIALS.lamps]] as const) {
        if (builder.isEmpty) continue;
        const geometry = builder.build();
        geometry.translate(-pivot.x, -FLOOR_Y, -pivot.z);
        shiftObjectBoxes(geometry, -pivot.x, -FLOOR_Y, -pivot.z);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = material === MATERIALS.solid;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      if (screens.length) {
        const mesh = new THREE.Mesh(screenGeometry(screens, pivot), tvScreenMaterial());
        mesh.renderOrder = 2;
        group.add(mesh);
      }
      group.visible = visible;
      this.group.add(group);
      return group;
    };
    // Which comforts each group draws: everything, or (when one was just bought) all but it, then it alone.
    const passes: ((k: ComfortKey) => boolean)[] = split ? [(k) => k !== fresh, (k) => k === fresh] : [() => true];
    const out: THREE.Group[] = [];
    passes.forEach((emit, pass) => {
      const returned = !split || pass === 1;
      for (const cabin of this.layout.cabins) {
        const pivot = { x: cabin.bed.x0 - 0.2, z: cabin.room.z0 + 0.2 };
        const group = make((b, glow, screens) => buildCabinComforts(b, glow, cabin, keys, this.theme, this.tier, emit, fresh, screens), pivot, this.cabinBeds[cabin.index]?.visible ?? true);
        if (!group) continue;
        (this.cabinComforts[cabin.index] ??= []).push(group);
        if (returned) out.push(group);
      }
      for (const bath of this.layout.bathrooms) {
        const fixtures = this.layout.props.filter((p) => (p.kind === 'sink' || p.kind === 'bathtub' || p.kind === 'shower') && rectInside(p.rect, bath.room));
        const pivot = { x: 0, z: bath.room.z0 + 0.3 };
        const group = make((b, glow) => buildBathComforts(b, glow, bath.room, fixtures, keys, this.theme, this.tier, emit), pivot, this.bathroomFixtures[bath.index]?.visible ?? true);
        if (!group) continue;
        (this.bathComforts[bath.index] ??= []).push(group);
        if (returned) out.push(group);
      }
    });
    return out;
  }

  /** The televisions' picture: a cartoon stepped a frame at a time, the same on every set. */
  static stepScreens(dt: number): void {
    if (!tvTexture) return;
    tvClock += dt;
    const frame = Math.floor(tvClock * FILM_FPS) % FILM_FRAMES;
    tvTexture.offset.set((frame % FILM_COLS) / FILM_COLS, 1 - (Math.floor(frame / FILM_COLS) + 1) / FILM_ROWS);
  }

  /**
   * Where this carriage's light comes from, for the lamp pools (carriage-local): a ceiling light every few
   * metres along each room and the corridor, like the lamps of a real sleeper, just above the cut-away walls.
   */
  /** The height of the outside walls (the dome's glass rises from their top). */
  private exteriorHeight(): number {
    return this.layout.walls.find((w) => w.kind === 'exterior')?.height ?? 1.1;
  }

  /**
   * A venue's furniture that comes and goes: each table, stool or row (shown once bought), the plates left on a
   * dining table, what the menu and station tiles add, the plates on the pass and the bar's party bulbs. All
   * hidden until the game says otherwise (Venues.syncView).
   */
  private *buildVenue(): Generator<void, void, void> {
    const venue = this.layout.venue;
    if (!venue) return;
    const part = (build: (b: GeoBuilder, glow: GeoBuilder) => void, cast = true): THREE.Group => {
      const b = new GeoBuilder();
      const glow = new GeoBuilder();
      build(b, glow);
      const group = new THREE.Group();
      if (!b.isEmpty) {
        const mesh = new THREE.Mesh(b.build(), MATERIALS.solid);
        mesh.castShadow = cast;
        mesh.receiveShadow = true;
        if (cast) mesh.layers.enable(STATIC_CASTER_LAYER);
        group.add(mesh);
      }
      if (!glow.isEmpty) group.add(new THREE.Mesh(glow.build(), MATERIALS.lamps));
      group.visible = false;
      this.group.add(group);
      return group;
    };
    const props = (indices: number[]) => (b: GeoBuilder, glow: GeoBuilder): void => {
      for (const i of indices) {
        const prop = this.layout.props[i];
        b.object(`prop:${prop.kind}`);
        glow.object(`prop:${prop.kind}~glow`);
        buildProp(b, glow, prop, this.theme, this.tier, this.layout.type);
        b.endObject();
        glow.endObject();
      }
    };
    const seatSolid = new GeoBuilder();
    const seatGlow = new GeoBuilder();
    const seatParts: { s: [number, number]; g: [number, number] }[] = [];
    for (const g of venue.groups) {
      const s0 = seatSolid.partCount;
      const g0 = seatGlow.partCount;
      props(g.props)(seatSolid, seatGlow);
      seatParts[g.index] = { s: [s0, seatSolid.partCount], g: [g0, seatGlow.partCount] };
      if (venue.kind === 'dining') {
        const table = this.layout.props[g.props[0]];
        this.venueDirt[g.index] = part((b) => {
          b.object('venue:plates');
          buildTableDirt(b, table);
          b.endObject();
        }, false);
      }
      yield;
    }
    this.buildVenueSeats(seatSolid, seatGlow, seatParts);
    yield;
    for (const e of venue.extras) {
      this.venueExtras.set(e.key, part(props(e.props)));
      yield;
    }
    if (venue.kind === 'dining') {
      const pass = this.layout.props.find((p) => p.kind === 'pass');
      if (pass) {
        const r = pass.rect;
        const cz = (r.z0 + r.z1) / 2;
        for (let i = 0; i < 3; i++) {
          const x = r.x0 + 0.17 + i * ((r.x1 - r.x0 - 0.34) / 2);
          this.passPlates.push(part((b) => {
            b.object('venue:passPlate');
            buildPassPlate(b, x, cz, this.tier);
            b.endObject();
          }, false));
        }
      }
    }
    if (venue.kind === 'cinema') this.buildFilm();
    if (venue.water) this.buildPoolWater(venue.water);
    if (venue.lagoon) this.buildPoolWater(venue.lagoon, LAGOON_WATER_Y, false);
    if (venue.kind === 'kids') this.buildPuppets();
    const bar = this.layout.props.find((p) => p.kind === 'bar');
    if (bar) {
      const glow = new GeoBuilder();
      buildBarBulbs(glow, bar);
      const geometry = glow.build();
      this.barBulbs = new THREE.Mesh(geometry, MATERIALS.lamps);
      this.barBulbCount = 8;
      this.group.add(this.barBulbs);
      this.setBarLit(0);
    }
  }

  /**
   * The cinema's film: a picture on the screen whose colours drift scene to scene, and a soft beam from the
   * projector's lens to it. Both additive like the headlight's beam (the same shader program, so a film starting
   * never compiles one).
   */
  private buildFilm(): void {
    const screen = this.layout.props.find((p) => p.kind === 'screen');
    const projector = this.layout.props.find((p) => p.kind === 'projector');
    if (!screen) return;
    const a = screenArea(screen, this.tier);
    const x = a.x + 0.004;
    const quad = (points: number[][], colours: number[][]): THREE.BufferGeometry => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colours.flat(), 3));
      return geo;
    };
    const film = (opacity: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false });
    // Fix list 5.6: the picture is a looping cartoon (sprites.filmTexture) on a plane facing +x into the house. Its
    // material is the textured, transparent, untoned one the warm-up compiles, so starting a film compiles nothing.
    const picture = new THREE.PlaneGeometry(a.z1 - a.z0, a.y1 - a.y0).rotateY(Math.PI / 2).translate(x, (a.y0 + a.y1) / 2, (a.z0 + a.z1) / 2);
    this.filmPicture = new THREE.Mesh(picture, new THREE.MeshBasicMaterial({ map: filmTexture(), transparent: true, toneMapped: false }));
    this.filmPicture.visible = false;
    this.filmPicture.renderOrder = 2;
    this.group.add(this.filmPicture);
    if (projector) {
      const l = projectorLens(projector, this.tier);
      const lens = [l.x, l.y, l.z];
      const c = [[x, a.y0 + 0.06, a.z0 + 0.1], [x, a.y0 + 0.06, a.z1 - 0.1], [x, a.y1 - 0.06, a.z1 - 0.1], [x, a.y1 - 0.06, a.z0 + 0.1]];
      const bright = [1, 0.92, 0.72];
      const dim = [0.22, 0.2, 0.16];
      const points: number[][] = [];
      const colours: number[][] = [];
      for (let i = 0; i < 4; i++) {
        points.push(lens, c[i], c[(i + 1) % 4]);
        colours.push(bright, dim, dim);
      }
      this.filmBeam = new THREE.Mesh(quad(points, colours), film(0.16));
      this.filmBeam.visible = false;
      this.filmBeam.renderOrder = 3;
      this.group.add(this.filmBeam);
    }
  }

  /**
   * Phase 4, the Pool Car's water: two planes of the caustic tile (`poolTexture`) sliding over each other, lit from
   * below like a pool at night; the leaves that blow in float on it (shown a few at a time as they gather).
   */
  private buildPoolWater(r: Rect, waterY = POOL_WATER_Y, leaves = true): void {
    const y = FLOOR_Y + waterY;
    if (!leaves) {
      // The lagoon's bed: pale wet sand under clear shallow water, a band of foam round its edge.
      const bed = new GeoBuilder();
      bed.object('venue:lagoonBed');
      bed.slab({ x0: r.x0 + 0.01, z0: r.z0 + 0.01, x1: r.x1 - 0.01, z1: r.z1 - 0.01 }, FLOOR_Y, FLOOR_Y + 0.004, '#BFD9C8', 0, 0, { shade: 1, detail: 'sand' });
      bed.endObject();
      const m = new THREE.Mesh(bed.build(), MATERIALS.solid);
      m.receiveShadow = true;
      this.group.add(m);
    }
    for (const [i, scale] of [[0, 1.6], [1, 2.3]] as const) {
      const texture = poolTexture().clone();
      texture.needsUpdate = true;
      texture.repeat.set((r.x1 - r.x0) / scale, (r.z1 - r.z0) / scale);
      const plane = new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0).rotateX(-Math.PI / 2).translate((r.x0 + r.x1) / 2, y + i * 0.004, (r.z0 + r.z1) / 2);
      const mesh = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false, opacity: i === 0 ? 0.9 : 0.5, depthWrite: i === 0 }));
      mesh.renderOrder = 2 + i;
      mesh.userData.object = 'venue:water';
      this.poolWater.push(mesh);
      this.group.add(mesh);
    }
    if (!leaves) return;
    const b = new GeoBuilder();
    b.object('venue:leaves');
    let seed = 11;
    const rand = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < POOL_LEAVES; i++) {
      const x = r.x0 + 0.2 + rand() * (r.x1 - r.x0 - 0.4);
      const z = r.z0 + 0.2 + rand() * (r.z1 - r.z0 - 0.4);
      const tone = ['#C9A03E', '#8FA84A', '#B5732C', '#6E8C3A'][i % 4];
      b.add(new THREE.SphereGeometry(0.5, 6, 3).scale(0.09, 0.012, 0.05), tone, x, y + 0.012, z, 0, rand() * Math.PI, 0, { shade: 0.95 });
    }
    b.endObject();
    this.poolLeaves = new THREE.Mesh(b.build(), MATERIALS.solid);
    this.poolLeaves.renderOrder = 4;
    this.group.add(this.poolLeaves);
    this.setPoolLeaves(0);
  }

  /** Phase 4: how leafy the pool is (0–1): that share of its leaves float on the water. */
  setPoolLeaves(share: number): void {
    const mesh = this.poolLeaves;
    if (!mesh) return;
    const count = Math.round(Math.max(0, Math.min(1, share)) * POOL_LEAVES);
    if (count === this.poolLeafCount) return;
    this.poolLeafCount = count;
    const index = mesh.geometry.index;
    const total = index ? index.count : mesh.geometry.getAttribute('position').count;
    mesh.geometry.setDrawRange(0, Math.round((total / POOL_LEAVES) * count));
    mesh.visible = count > 0;
  }

  /** Phase 4, the Kids' Play Car: two glove puppets in the theatre's window (they come up while a show is on). */
  private buildPuppets(): void {
    const theatre = this.layout.props.find((p) => p.kind === 'puppetTheatre');
    if (!theatre) return;
    const r = theatre.rect;
    const x = r.x1 - 0.14;
    const cz = (r.z0 + r.z1) / 2;
    const b = new GeoBuilder();
    b.object('venue:puppets');
    for (const [dz, body, hat] of [[-0.28, '#F25C54', '#F7B32B'], [0.28, '#4FA8E0', '#7CCB7A']] as const) {
      b.cone(x, FLOOR_Y + 0.98, cz + dz, 0.1, 0.24, body, 10, { shade: 0.95, surface: 'fabric' });
      b.sphere(x, FLOOR_Y + 1.16, cz + dz, 0.075, '#F2C9A0', 1, 1, { shade: 0.95 });
      b.cone(x, FLOOR_Y + 1.27, cz + dz, 0.06, 0.12, hat, 8, { shade: 0.95, surface: 'fabric' });
      b.sphere(x + 0.07, FLOOR_Y + 1.17, cz + dz - 0.025, 0.012, '#2B2230', 0, 1, { shade: 1 });
      b.sphere(x + 0.07, FLOOR_Y + 1.17, cz + dz + 0.025, 0.012, '#2B2230', 0, 1, { shade: 1 });
    }
    b.endObject();
    const mesh = new THREE.Mesh(b.build(), MATERIALS.solid);
    this.puppets = new THREE.Group();
    this.puppets.add(mesh);
    this.puppets.visible = false;
    this.group.add(this.puppets);
  }

  /** Phase 4, the Honeymoon Suites: a do-not-disturb hanger over a room's door, on the corridor side. */
  private readonly dndSigns = new Map<number, THREE.Sprite>();
  setDndSign(index: number, on: boolean): void {
    let sign = this.dndSigns.get(index);
    if (!sign && !on) return;
    const cabin = this.layout.cabins[index];
    if (!sign && cabin) {
      sign = makeSprite(bubbleTexture('dnd', 'plain'), 0.5);
      sign.name = 'dnd-sign';
      sign.layers.set(WORLD_UI_LAYER);
      sign.position.set(PARTITION_X0 - 0.2, FLOOR_Y + 1.45, (cabin.door[0] + cabin.door[1]) / 2);
      this.group.add(sign);
      this.dndSigns.set(index, sign);
    }
    if (sign) sign.visible = on;
  }

  /** Phase 4: the puppet show's progress (0..1), or below 0 when none is on. */
  setVenueShow(progress: number): void {
    if (this.puppets) this.puppets.visible = progress >= 0;
  }

  /** The film's progress (0..1), or below 0 when none is on: the picture and the beam show while it plays. */
  setVenueFilm(progress: number): void {
    const on = progress >= 0;
    if (on === this.filmOn) return;
    this.filmOn = on;
    if (this.filmPicture) this.filmPicture.visible = on;
    if (this.filmBeam) this.filmBeam.visible = on;
  }

  /** The film plays: the cartoon steps frame to frame (a texture offset), the light flickering a little. */
  private animateFilm(): void {
    const mesh = this.filmPicture;
    if (!mesh || !this.filmOn) return;
    const material = mesh.material as THREE.MeshBasicMaterial;
    const frame = Math.floor(Math.abs(this.clock) * FILM_FPS) % FILM_FRAMES;
    material.map?.offset.set((frame % FILM_COLS) / FILM_COLS, 1 - (Math.floor(frame / FILM_COLS) + 1) / FILM_ROWS);
    const flicker = 0.92 + 0.08 * Math.sin(this.clock * 23) * Math.sin(this.clock * 7);
    material.color.setScalar(flicker);
    if (this.filmBeam) (this.filmBeam.material as THREE.MeshBasicMaterial).opacity = 0.12 + 0.04 * flicker;
  }

  /** The seats' two meshes, every group's vertex range in them, all closed. */
  private buildVenueSeats(solid: GeoBuilder, glow: GeoBuilder, parts: { s: [number, number]; g: [number, number] }[]): void {
    const mesh = (b: GeoBuilder, material: THREE.Material, cast: boolean): { mesh: THREE.Mesh | null; starts: number[]; end: number } => {
      if (b.isEmpty) return { mesh: null, starts: [], end: 0 };
      const geometry = b.build();
      const m = new THREE.Mesh(geometry, [material]);
      m.castShadow = cast;
      m.receiveShadow = true;
      if (cast) m.layers.enable(STATIC_CASTER_LAYER);
      this.group.add(m);
      return { mesh: m, starts: geometry.userData.partStarts as number[], end: geometry.getAttribute('position').count };
    };
    const s = mesh(solid, MATERIALS.solid, true);
    const g = mesh(glow, MATERIALS.lamps, false);
    const at = (starts: number[], end: number, part: number): number => (part < starts.length ? starts[part] : end);
    const ranges = parts.map((p) => ({
      s: [at(s.starts, s.end, p.s[0]), at(s.starts, s.end, p.s[1])] as [number, number],
      g: [at(g.starts, g.end, p.g[0]), at(g.starts, g.end, p.g[1])] as [number, number],
    }));
    this.venueSeats = { solid: s.mesh, glow: g.mesh, ranges, open: parts.map(() => false), dropping: new Set() };
    this.drawVenueSeats();
  }

  /** The open groups that are not being dropped in, as runs of vertices (one draw a run). */
  private drawVenueSeats(): void {
    const seats = this.venueSeats;
    if (!seats) return;
    for (const which of ['s', 'g'] as const) {
      const mesh = which === 's' ? seats.solid : seats.glow;
      if (!mesh) continue;
      const geometry = mesh.geometry;
      geometry.clearGroups();
      let runStart = -1;
      let runEnd = -1;
      seats.ranges.forEach((r, i) => {
        if (!r) return;
        const [a, b] = r[which];
        if (b <= a) return;
        if (!seats.open[i] || seats.dropping.has(i)) return;
        if (runStart >= 0 && a === runEnd) runEnd = b;
        else {
          if (runStart >= 0) geometry.addGroup(runStart, runEnd - runStart, 0);
          runStart = a;
          runEnd = b;
        }
      });
      if (runStart >= 0) geometry.addGroup(runStart, runEnd - runStart, 0);
      mesh.visible = geometry.groups.length > 0;
    }
  }

  /** A table, stool or row of seats bought (or not yet). */
  setVenueGroupOpen(group: number, open: boolean): void {
    const seats = this.venueSeats;
    if (!seats || !seats.ranges[group] || seats.open[group] === open) return;
    seats.open[group] = open;
    this.drawVenueSeats();
    CarriageView.shadowEpoch++;
    if (!open && this.venueDirt[group]) this.venueDirt[group].visible = false;
  }

  /**
   * A venue group's furniture (a table and its chairs) on its own, for its arrival when bought: a copy of its part
   * of the seats' meshes, drawn instead of it until `userData.settled` is called (the drop's end), then freed.
   */
  venueGroupObject(group: number): THREE.Object3D | undefined {
    const seats = this.venueSeats;
    const r = seats?.ranges[group];
    if (!seats || !r || !seats.open[group]) return undefined;
    const object = new THREE.Group();
    const piece = (mesh: THREE.Mesh | null, [a, b]: [number, number], material: THREE.Material, cast: boolean): void => {
      if (!mesh || b <= a) return;
      const src = mesh.geometry;
      const geometry = new THREE.BufferGeometry();
      // The range is in draw order: index positions on a welded mesh (geo.ts `weldSteps`), vertices otherwise.
      const index = src.index;
      for (const [name, attr] of Object.entries(src.attributes)) {
        const from = attr as THREE.BufferAttribute;
        const Ctor = from.array.constructor as new (n: number) => THREE.TypedArray;
        const array = new Ctor((b - a) * from.itemSize);
        const source = from.array as THREE.TypedArray;
        const size = from.itemSize;
        if (index) for (let i = a; i < b; i++) { const v = index.getX(i); for (let c = 0; c < size; c++) array[(i - a) * size + c] = source[v * size + c]; }
        else array.set(source.subarray(a * size, b * size));
        const copy = from instanceof THREE.Float16BufferAttribute ? new THREE.Float16BufferAttribute(array, from.itemSize) : new THREE.BufferAttribute(array, from.itemSize, from.normalized);
        geometry.setAttribute(name, copy);
      }
      const m = new THREE.Mesh(geometry, material);
      m.castShadow = cast;
      m.receiveShadow = true;
      object.add(m);
    };
    piece(seats.solid, r.s, MATERIALS.solid, true);
    piece(seats.glow, r.g, MATERIALS.lamps, false);
    seats.dropping.add(group);
    this.drawVenueSeats();
    this.group.add(object);
    object.userData.settled = (): void => {
      seats.dropping.delete(group);
      this.drawVenueSeats();
      object.removeFromParent();
      object.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    };
    return object;
  }

  /** The plates a diner left on their table (until it is cleared). */
  setVenueDirty(group: number, dirty: boolean): void {
    const g = this.venueDirt[group];
    if (g) g.visible = dirty && !!this.venueSeats?.open[group];
  }

  /** What a menu or station tile adds (its group, already shown), for its arrival when bought. */
  venueExtraObject(key: string): THREE.Object3D | undefined {
    return this.venueExtras.get(key);
  }

  /** What has been bought from the menu and station tiles (by unlock key). */
  setVenueExtras(keys: readonly string[]): void {
    for (const [key, group] of this.venueExtras) {
      const show = keys.includes(key);
      if (group.visible !== show) CarriageView.shadowEpoch++;
      group.visible = show;
    }
  }

  /** Plates the chef has left on the pass. */
  setVenuePass(count: number): void {
    this.passPlates.forEach((p, i) => (p.visible = i < count));
  }

  /**
   * The venue's meter. The bar: its eight bulbs light one by one as drinks are paid for and twinkle through
   * Happy Hour. The dome: a small bubble over the seats while a view is coming up (the last third of the wait).
   */
  setVenueSign(icon: IconName, progress: number, active: boolean): void {
    if (this.barBulbs) {
      this.barParty = active;
      if (!active) this.setBarLit(Math.floor(Math.max(0, Math.min(1, progress)) * this.barBulbCount + 1e-6));
      return;
    }
    const sign = this.layout.venue?.sign;
    if (!sign) return;
    const show = progress > 0.66;
    const ring = Math.round((1 - progress) * 12);
    const key = show ? `${icon}:${ring}` : '';
    if (key === this.venueSignKey) return;
    this.venueSignKey = key;
    if (!show) {
      if (this.venueSign) this.venueSign.visible = false;
      return;
    }
    const texture = bubbleTexture(icon, 'intent', ring);
    if (!this.venueSign) {
      this.venueSign = makeSprite(texture, 0.62);
      this.venueSign.name = 'venue-sign';
      this.venueSign.layers.set(WORLD_UI_LAYER);
      this.venueSign.position.set(sign.x, FLOOR_Y + 1.7, sign.z);
      this.group.add(this.venueSign);
    }
    (this.venueSign.material as THREE.SpriteMaterial).map = texture;
    this.venueSign.visible = true;
  }

  private setBarLit(count: number): void {
    if (!this.barBulbs || count === this.barLit) return;
    this.barLit = count;
    const index = this.barBulbs.geometry.index;
    const total = index ? index.count : this.barBulbs.geometry.getAttribute('position').count;
    this.barBulbs.geometry.setDrawRange(0, Math.round((total / this.barBulbCount) * count));
    this.barBulbs.visible = count > 0;
  }

  lampAnchors(originZ: number): LampAnchor[] {
    const out: LampAnchor[] = [];
    const y = FLOOR_Y + 1.25;
    // Fix list 5.4: in a refitted dining car each table's lamp and candle pool their light on the cloth.
    const table = this.tier >= 1 ? VISUALS.night.light.venues[this.layout.type]?.table : undefined;
    if (table) {
      for (const p of this.layout.props) {
        if (p.kind !== 'diningTable') continue;
        out.push({ x: (p.rect.x0 + p.rect.x1) / 2, y: FLOOR_Y + 0.95, z: originZ + (p.rect.z0 + p.rect.z1) / 2, strength: table.strength, radius: table.radius });
      }
    }
    // Session 69 (the Stage B list: "every interior lamp pool tied to a visible lamp"): a room's light comes from the
    // lamps you can see in it (the sconces on its walls, the lantern on the stool, the desk lamp), each pool on the
    // floor in front of its lamp. A room with no lamp of its own keeps only a faint fill (what spills in from the
    // corridor and the windows), so no bright pool lies where nothing shines.
    const glows = this.glowSpots();
    for (const room of this.layout.rooms) {
      const w = room.x1 - room.x0;
      const d = room.z1 - room.z0;
      if (w < 0.6 || d < 0.6) continue;
      const alongZ = d >= w;
      const length = alongZ ? d : w;
      const count = Math.max(1, Math.round(length / LAMP_SPACING));
      const strength = Math.min(1, 0.55 + (w * d) / 10);
      const own = glows.filter((g) => g.x >= room.x0 - GLOW_IN_ROOM && g.x <= room.x1 + GLOW_IN_ROOM && g.z >= room.z0 && g.z <= room.z1);
      if (own.length > 0) {
        const cx = (room.x0 + room.x1) / 2;
        const cz = (room.z0 + room.z1) / 2;
        // The same light shared between however many lamps the room has.
        const each = strength * Math.min(1, LAMP_SHARE / Math.sqrt(own.length));
        for (const g of own) {
          // The pool falls in front of the lamp, toward the middle of the room.
          const x = g.x + Math.sign(cx - g.x) * Math.min(Math.abs(cx - g.x), POOL_OUT);
          const z = g.z + Math.sign(cz - g.z) * Math.min(Math.abs(cz - g.z), POOL_OUT);
          out.push({ x, y, z: originZ + z, strength: each });
        }
        continue;
      }
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        out.push({
          x: alongZ ? (room.x0 + room.x1) / 2 : room.x0 + w * t,
          y,
          z: originZ + (alongZ ? room.z0 + d * t : (room.z0 + room.z1) / 2),
          strength: strength * UNLIT_FILL,
        });
      }
    }
    return out;
  }

  /**
   * Session 69: where this carriage's lamps glow (in its own coordinates): every part drawn in the lamp material (wall
   * sconces, bare bulbs, lamp shades, lanterns, candles), gathered into one spot per lamp.
   */
  private glowSpots(): { x: number; z: number }[] {
    const spots: { x: number; z: number; n: number }[] = [];
    this.group.updateWorldMatrix(true, true);
    const toLocal = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    const m = new THREE.Matrix4();
    const v = new THREE.Vector3();
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const lamp = Array.isArray(mesh.material) ? mesh.material.includes(MATERIALS.lamps) : mesh.material === MATERIALS.lamps;
      if (!mesh.isMesh || !lamp || !mesh.visible || mesh === this.barBulbs) return;
      m.multiplyMatrices(toLocal, mesh.matrixWorld);
      const pos = mesh.geometry.getAttribute('position');
      if (!pos) return;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        const spot = spots.find((sp) => Math.abs(sp.x / sp.n - v.x) < GLOW_MERGE && Math.abs(sp.z / sp.n - v.z) < GLOW_MERGE);
        if (spot) {
          spot.x += v.x;
          spot.z += v.z;
          spot.n++;
        } else spots.push({ x: v.x, z: v.z, n: 1 });
      }
    });
    return spots.map((sp) => ({ x: sp.x / sp.n, z: sp.z / sp.n }));
  }

  dispose(): void {
    for (const m of [this.filmPicture, this.filmBeam]) (m?.material as THREE.Material | undefined)?.dispose();
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry && !(mesh.userData.shared as boolean)) mesh.geometry.dispose();
    });
  }

  // ─── Static build ──────────────────────────────────────────────────────────

  private *buildStatic(): Generator<void, void, void> {
    const L = CARRIAGE_LENGTH;
    const s = new GeoBuilder();
    const f = new GeoBuilder();
    const liv = new GeoBuilder();
    const trim = new GeoBuilder();
    const glass = new PaneBuilder();
    const lamps = new GeoBuilder();
    const fin = this.finish;

    // Chassis: a skirt in the livery with a trim line, dark bogies below. Skirt and trim are hollow frames,
    // so the space under the floor stays open for the run-down subfloor and joists to show through holes.
    const skirtW = HALF_WIDTH * 2 - 0.06;
    const skirtL = L - 0.12;
    const rim = 0.14;
    for (const side of [-1, 1]) {
      liv.box(side * (skirtW / 2 - rim / 2), 0.46, L / 2, rim, 0.16, skirtL, '#FFFFFF', 0, { shade: 0.8 });
      liv.box(0, 0.46, L / 2 + side * (skirtL / 2 - rim / 2), skirtW - rim * 2 - 0.004, 0.16, rim, '#FFFFFF', 0, { shade: 0.8 });
      // The trim line stands 2 cm proud of the floor's ends (its end faces never flush with a board's).
      trim.box(side * (HALF_WIDTH - 0.01 - rim / 2), 0.525, L / 2, rim, 0.025, L - TRIM_INSET, '#FFFFFF', 0, FLAT);
      trim.box(0, 0.525, L / 2 + side * ((L - TRIM_INSET) / 2 - rim / 2), HALF_WIDTH * 2 - 0.02 - rim * 2 - 0.004, 0.025, rim, '#FFFFFF', 0, FLAT);
    }
    s.box(0, 0.28, L / 2, HALF_WIDTH * 2 - 0.6, 0.2, L - 0.8, PALETTE.undercarriage);
    for (const z of [2.3, L - 2.3]) {
      s.box(0, 0.2, z, 2.4, 0.18, 2.2, PALETTE.wheel);
      for (const x of [-1.28, 1.28]) for (const dz of [-0.6, 0.6]) s.cylinder(x, 0.24, z + dz, 0.25, 0.25, 0.13, PALETTE.wheel, 12, 'x');
    }
    for (const z of [0.02, L - 0.02]) for (const x of [-1.3, 1.3]) s.cylinder(x, 0.42, z, 0.11, 0.11, 0.25, PALETTE.chrome, 10, 'z');

    // Floor: the tier's boards (broken and old, then repaired, polished, parquet), rooms and rugs (Floors.ts).
    // Passenger classes: Comfort and Business polished boards, First a navy carpet with gold (fix list 5.2), Royal marble.
    const floorTier = this.cls ? [0, 1, 2, 2, 3, 4][this.tier] ?? 4 : this.tier;
    yield;
    yield* floorSteps(f, this.layout, floorTier, this.theme, this.index * 7 + this.layout.type.length);
    yield;
    this.buildSunPatches();
    this.buildTropicalTrim();
    this.buildBeachDecor();
    if (this.tier <= 0) {
      const windows = this.cameraSideWindows();
      const webs = buildCobwebs(windows, this.index + 3);
      if (webs) this.group.add(webs);
      // Session 51 (owner: "not shabby enough"): every fourth window on the camera's side boarded over from inside,
      // two weathered planks nailed across it (the Repair takes them down).
      const bottom = FLOOR_Y + this.layout.windowBand[0];
      windows.forEach((win, i) => {
        if ((i + this.index) % 4 !== 3) return;
        // Never behind furniture standing against that wall (a bar, a shelf, a banquette).
        const reach = win.x + win.inward * 0.45;
        if (this.layout.props.some((p) => p.rect.z0 < win.z1 + 0.1 && p.rect.z1 > win.z0 - 0.1 && p.rect.x0 < Math.max(win.x, reach) && p.rect.x1 > Math.min(win.x, reach))) return;
        const top = win.top;
        const zc = (win.z0 + win.z1) / 2;
        const span = win.z1 - win.z0 + 0.12;
        const px = win.x + win.inward * BOARD_PROUD;
        f.object('decor:boardedWindow');
        for (const [dy, tilt, off] of [[0.3, 0.18, 0], [0.7, -0.14, 0.028]] as [number, number, number][]) {
          // The second plank lies over the first where they cross, never in the same plane.
          f.add(new THREE.BoxGeometry(0.022, 0.09, span), dy < 0.5 ? '#8A7F6E' : '#7C7262', px + win.inward * off, bottom + (top - bottom) * dy, zc, tilt, 0, 0, { shade: 0.9, detail: 'woodWorn' });
        }
        f.endObject();
      });
      this.buildWear(f, windows, bottom);
      this.buildBrokenPlaster(f);
    }
    if (fin.runner && (this.layout.cabins.length > 0 || this.layout.bathrooms.length > 0)) {
      const z0 = this.layout.type === 'lobby' ? 6.1 : this.frontDepth() + 0.05;
      const z1 = L - REAR_VESTIBULE - 0.05;
      const x0 = -INNER + 0.12;
      const x1 = PARTITION_X0 - 0.12;
      f.slab(rect(x0, z0, x1, z1), FLOOR_Y, FLOOR_Y + LIFT, fin.runner.edge, 0, 0, FLAT);
      // First Class's runner is woven like its cabins' carpet (session 53), so the corridor never reads as a flat band.
      const woven: PartStyle = this.tier === 4 && isPassengerType(this.layout.type)
        ? { pattern: PATTERN.trellis, color2: shadeHex(fin.runner.body, 16), scale: 0.26, shade: 1, surface: 'velvet', detail: 'wool' }
        : FLAT;
      f.slab(rect(x0 + 0.05, z0 + 0.05, x1 - 0.05, z1 - 0.05), FLOOR_Y + LIFT, FLOOR_Y + LIFT * 2, fin.runner.body, 0, 0, woven);
    }

    // Service cars get a runner down the aisle once they are cosy.
    if (fin.runner && (this.layout.type === 'supply' || this.layout.type === 'luggage')) {
      const hw = this.layout.type === 'supply' ? 0.55 : 0.5;
      f.slab(rect(-hw, 3.0, hw, L - REAR_VESTIBULE - 0.3), FLOOR_Y, FLOOR_Y + LIFT, fin.runner.edge, 0, 0, FLAT);
      f.slab(rect(-hw + 0.05, 3.05, hw - 0.05, L - REAR_VESTIBULE - 0.35), FLOOR_Y + LIFT, FLOOR_Y + LIFT * 2, fin.runner.body, 0, 0, FLAT);
    }

    // Gangway to the next car: a steel plate between concertina bellows. Session 69 (de-slop T19: "the rear of the
    // train reads as blockout"): the plate is chequer plate with a worn steel lip at each end where it bridges the
    // buffers, and the bellows are real folds (alternating ribs) rather than one striped block.
    f.box(0, FLOOR_Y - 0.02, L + GANGWAY_LENGTH / 2, 1.36, 0.04, GANGWAY_LENGTH - 0.02, GANGWAY_STEEL, 0, { pattern: PATTERN.diamond, color2: GANGWAY_TREAD, scale: 0.07, shade: 1, surface: 'iron' });
    for (const z of [L + GANGWAY_LIP / 2 + 0.02, L + GANGWAY_LENGTH - GANGWAY_LIP / 2 - 0.02]) f.box(0, FLOOR_Y, z, 1.32, 0.02, GANGWAY_LIP, GANGWAY_EDGE, 0, { shade: 1, surface: 'iron' });
    // Low bellows (session 15): the camera looks into the next carriage over them.
    const folds = Math.round((GANGWAY_LENGTH - 0.02) / BELLOWS_FOLD);
    const fold = (GANGWAY_LENGTH - 0.02) / folds;
    for (const x of [-0.74, 0.74]) {
      for (let k = 0; k < folds; k++) {
        const out = k % 2 === 0;
        s.box(x + Math.sign(x) * (out ? 0.015 : -0.01), FLOOR_Y + BELLOWS_HEIGHT / 2, L + 0.01 + (k + 0.5) * fold, out ? 0.12 : 0.08, BELLOWS_HEIGHT - (out ? 0 : 0.03), fold - 0.004, out ? '#4A4851' : '#34323A', 0, { shade: 0.8 });
      }
    }

    yield;
    let n = 0;
    for (const wall of this.layout.walls) {
      this.buildWall(s, liv, trim, glass, lamps, wall);
      if (++n % WALLS_PER_SLICE === 0) yield;
    }
    if (FIRST_PERSON) this.buildCeiling(s, liv, lamps);
    yield;
    n = 0;
    // A venue's tables and extras are built on their own (they appear when bought): see buildVenue.
    const owned = new Set<PropDef>();
    const venue = this.layout.venue;
    if (venue) {
      for (const g of venue.groups) for (const i of g.props) owned.add(this.layout.props[i]);
      for (const e of venue.extras) for (const i of e.props) owned.add(this.layout.props[i]);
    }
    for (const prop of this.layout.props) {
      if (owned.has(prop)) continue;
      if (prop.kind === 'bed' || prop.kind === 'toilet' || prop.kind === 'sink' || prop.kind === 'bathtub' || prop.kind === 'washShelf' || prop.kind === 'cubicle' || prop.kind === 'shower') continue;
      if (prop.kind === 'plant' && this.tier < 2) continue;
      // The lobby rack is built on its own (it grows with its upgrades: buildRack).
      if (prop.kind === 'rack') continue;
      s.object(`prop:${prop.kind}`);
      lamps.object(`prop:${prop.kind}~glow`);
      buildProp(s, lamps, prop, this.theme, this.tier, this.layout.type);
      s.endObject();
      lamps.endObject();
      if (++n % PROPS_PER_SLICE === 0) yield;
    }
    yield;
    this.buildDecor(s, lamps);
    yield;
    this.buildDoorFrames(s);
    this.buildSpinners();
    // The dome's glass: its own mesh that throws no shadow (session 21: as part of the shell it laid a dark band
    // over the whole lake side of the room, which read as an empty, unlit half).
    const canopy = new GeoBuilder();
    if (this.layout.type === 'dome') buildDomeCanopy(canopy, -HALF_WIDTH + WALL / 2, FLOOR_Y + this.exteriorHeight(), 0.5, CARRIAGE_LENGTH - 0.5, this.tier);
    yield;

    const add = (builder: GeoBuilder, material: THREE.Material, cast: boolean, receive: boolean, reflect = false): void => {
      if (builder.isEmpty) return;
      const mesh = new THREE.Mesh(builder.build(), material);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      // The carriage's fixed shell casts into the static moon shadow on the phone tiers (Lighting).
      if (cast) mesh.layers.enable(STATIC_CASTER_LAYER);
      // The outside of the train (paint, glowing windows) is mirrored in the lake on the high tiers.
      if (reflect) mesh.layers.enable(REFLECT_LAYER);
      this.group.add(mesh);
    };
    // Each merge is its own slice: the big ones (the shell, the floor) take a few milliseconds apiece.
    add(s, MATERIALS.solid, true, true);
    add(canopy, MATERIALS.solid, false, true);
    yield;
    add(liv, this.liveryBody, true, true, true);
    add(trim, this.liveryTrim, false, true, true);
    yield;
    add(f, MATERIALS.floor, false, true);
    yield;
    if (!glass.isEmpty) {
      const panes = new THREE.Mesh(glass.build(), MATERIALS.windows);
      panes.layers.enable(REFLECT_LAYER);
      // The glass stops the moon (session 20): through bare openings it laid pale streaks along the corridor
      // floor under every window, which read as stray marks, not moonlight.
      panes.castShadow = true;
      panes.layers.enable(STATIC_CASTER_LAYER);
      this.group.add(panes);
    }
    add(lamps, MATERIALS.lamps, false, false, true);
    yield;
  }

  /**
   * The mess a guest leaves: the bed they slept in (in pieces, so tidying it can be watched), one thing of theirs
   * on the floor beside it, and a little dust and litter round the cleaning spot. Each piece is its own small
   * mesh; the neat bed underneath is what is left.
   */
  private buildMess(cabin: CabinLayout): CabinMess {
    const group = new THREE.Group();
    group.visible = false;
    this.group.add(group);
    const heart = cabin.spots[0] ?? cabin.center;
    const pillowZ = cabin.bed.z0 + 0.27;
    const mess: CabinMess = { group, items: [], parts: [], key: '', heart: { x: heart.x, z: heart.z }, pillowHome: { x: (cabin.bed.x0 + cabin.bed.x1) / 2, z: pillowZ }, appear: MESS_APPEAR_SECONDS, clean: 0 };
    this.mess[cabin.index] = mess;
    // A default mess (previews and the audit); the game sets each guest's own with setMess().
    this.setMess(cabin.index, ['newspaper'], 'unmade', 1);
    return mess;
  }

  /**
   * What the last guest left: their thing on the floor beside the bed (always the same place, clear of the
   * cleaning pad, the tip and the nightstand), a few bits of litter round the pad, and the bed in its pieces.
   */
  setMess(cabinIndex: number, pieces: readonly MessPiece[], bed: BedMess, seed: number): void {
    const mess = this.mess[cabinIndex];
    const cabin = this.layout.cabins[cabinIndex];
    if (!mess || !cabin) return;
    const key = `${pieces.join(',')}|${bed}|${seed}`;
    if (key === mess.key) return;
    mess.key = key;
    for (const item of mess.items) {
      mess.group.remove(item);
      item.geometry.dispose();
    }
    mess.items.length = 0;
    mess.parts.length = 0;
    const rand = seeded(seed);
    // Zero clipping: on the room's rag rug a piece lies on the rug, not inside it.
    const rug = ragRug(cabin, this.tier);
    const floorAt = (x: number, z: number): number => (rug && x > rug.x0 - 0.12 && x < rug.x1 + 0.12 && z > rug.z0 - 0.12 && z < rug.z1 + 0.12 ? FLOOR_Y + RAG_RUG_TOP + 0.001 : FLOOR_Y + LIFT);
    const add = (role: MessRole, k: number, build: (b: GeoBuilder) => void, x: number, y: number, z: number, ry: number, scale: number, name: string): THREE.Mesh => {
      const b = new GeoBuilder();
      build(b);
      const mesh = new THREE.Mesh(b.build(), MATERIALS.solid);
      mesh.userData.object = `mess:${name}`;
      mesh.castShadow = role === 'floor' || role === 'duvet' || role === 'pillow';
      mesh.position.set(x, y, z);
      mesh.rotation.y = ry;
      mesh.scale.setScalar(scale);
      mess.group.add(mesh);
      mess.items.push(mesh);
      mess.parts.push({ mesh, role, k, home: { x, y, z, ry, scale } });
      return mesh;
    };
    // Litter round the cleaning spot (inside the pad's clear floor), turned at random.
    const litter = 3 + Math.floor(rand() * 2);
    for (let k = 0; k < litter; k++) {
      const angle = LITTER_ANGLES[k] + (rand() - 0.5) * 0.3;
      const r = LITTER_RING[k];
      add('litter', k, (b) => buildLitter(b, LITTER_KINDS[(k + seed) % LITTER_KINDS.length]), mess.heart.x + Math.cos(angle) * r, floorAt(mess.heart.x + Math.cos(angle) * r, mess.heart.z + Math.sin(angle) * r), mess.heart.z + Math.sin(angle) * r, rand() * Math.PI, LITTER_SCALE, 'litter');
    }
    const slot = this.messSlot(cabin);
    const piece = pieces[0];
    // Quarter turns only: a piece's square cell stays a square cell.
    if (piece) add('floor', 0, (b) => buildMessPiece(b, piece, 0), slot.x, floorAt(slot.x, slot.z), slot.z, Math.floor(rand() * 4) * (Math.PI / 2), MESS_SCALE, piece);
    // The bed: its pieces sit on the made cover, round their own pivots.
    const r = cabin.bed;
    const w = r.x1 - r.x0 - 0.1;
    const d = r.z1 - r.z0 - 0.3;
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2 + 0.1;
    const top = FLOOR_Y + BED_TOP + 0.03;
    const blanket = roomBedding(this.blanketColor, cabin.index);
    const parts = bedMessParts(w, d, blanket, shadeHex(blanket, -26));
    add('sheet', 0, parts.sheet.build, cx + parts.sheet.x, top, cz + parts.sheet.z, 0, 1, 'bed-sheet');
    const duvet = add('duvet', 0, parts.duvet.build, cx + parts.duvet.x, top, cz + parts.duvet.z, 0, 1, 'bed-duvet');
    // How far up the bed it travels as it is pulled up (to cover where they lay).
    duvet.userData.reach = d * 0.32;
    add('corner', 0, parts.corner.build, cx + parts.corner.x, top, cz + parts.corner.z, parts.corner.ry, 1, 'bed-corner');
    const pillowW = Math.min(0.62, w - 0.3);
    add('pillow', 0, (b) => buildMessPillow(b, pillowW), mess.pillowHome.x + 0.07, top + 0.075, mess.pillowHome.z + 0.06, 0.32, 1, 'bed-pillow');
    if (mess.group.visible) this.poseMess(mess);
  }

  /** Where a guest's one floor piece lies: beside the middle of the bed, nudged clear of the tip and the head. */
  private messSlot(cabin: CabinLayout): { x: number; z: number } {
    const bed = cabin.bed;
    const x = bed.x0 - MESS_BESIDE_BED;
    let z = Math.max((bed.z0 + bed.z1) / 2, cabin.room.z0 + MESS_HEAD_CLEAR);
    const tip = cabin.tipPile;
    if (Math.hypot(tip.x - x, tip.z - z) < MESS_TIP_CLEAR) {
      const dx = Math.min(Math.abs(tip.x - x), MESS_TIP_CLEAR);
      const dz = Math.sqrt(MESS_TIP_CLEAR * MESS_TIP_CLEAR - dx * dx);
      const towardHead = tip.z - dz;
      z = towardHead >= cabin.room.z0 + MESS_HEAD_CLEAR ? towardHead : tip.z + dz;
    }
    return { x, z };
  }




  /** A drum of washing behind each machine's round window, turning slowly. */
  private buildSpinners(): void {
    for (const prop of this.layout.props) {
      if (prop.kind !== 'laundry') continue;
      const r = prop.rect;
      const d = r.z1 - r.z0;
      const w = r.x1 - r.x0;
      const count = Math.max(1, Math.floor(d / 0.78));
      const size = Math.min(w - 0.06, 0.62);
      for (let i = 0; i < count; i++) {
        const geo = new GeoBuilder()
          .cylinder(0, 0, 0, size * 0.33, size * 0.33, 0.012, '#6FA3C8', 20, 'y', FLAT)
          .box(0, 0.009, 0, size * 0.5, 0.008, 0.08, PALETTE.towel, 0, FLAT)
          .box(0, 0.013, 0, 0.08, 0.008, size * 0.44, '#F4EEE2', 0, FLAT)
          .build();
        const drum = new THREE.Mesh(geo, MATERIALS.solid);
        drum.position.set(r.x1 - size / 2 - 0.03, FLOOR_Y + 0.862, r.z0 + (d / count) * (i + 0.5));
        drum.rotation.y = i * 1.3;
        this.group.add(drum);
        this.spinners.push(drum);
      }
    }
  }

  /** Per-frame life: the laundry turns. */
  animate(dt: number): void {
    this.clock += dt;
    for (const mess of this.mess) {
      if (!mess || !mess.group.visible || mess.appear >= MESS_APPEAR_SECONDS) continue;
      mess.appear = Math.min(MESS_APPEAR_SECONDS, mess.appear + dt);
      this.poseMess(mess);
    }
    if (this.barBulbs && this.barParty) this.setBarLit(Math.floor(this.clock * 6) % 2 === 0 ? this.barBulbCount : Math.floor(this.clock * 12) % this.barBulbCount);
    this.animateFilm();
    // Phase 4: the pool shimmers (its two layers drift apart), the puppets bob through their show.
    if (this.poolWater.length) {
      const t = this.clock;
      (this.poolWater[0].material as THREE.MeshBasicMaterial).map?.offset.set(t * 0.035, t * 0.021);
      (this.poolWater[1].material as THREE.MeshBasicMaterial).map?.offset.set(-t * 0.027, t * 0.031);
      if (this.poolLeaves) this.poolLeaves.position.set(Math.sin(t * 0.4) * 0.05, 0, Math.cos(t * 0.33) * 0.07);
    }
    if (this.puppets?.visible) {
      const t = this.clock;
      this.puppets.position.y = Math.abs(Math.sin(t * 5)) * 0.06;
    }
    for (let i = 0; i < this.spinners.length; i++) this.spinners[i].rotation.y += dt * (2.6 + (i % 2) * 0.7);
  }

  /** The window openings on the long wall whose inside faces the camera (the lake side), front to back. */
  /**
   * Phase 1, the Broken state (owner: "peeling paint, a cracked window"): on the wall the camera looks at, one window in
   * four has a cracked pane (pale lines running out from where something hit it), and the paint is flaking off below
   * the windows in patches (the bare plaster under it and a curl of old paint at its edge). The Repair takes it away.
   */
  private buildWear(f: GeoBuilder, windows: WindowCorner[], bottom: number): void {
    const L = CARRIAGE_LENGTH;
    const blocked = (x: number, inward: number, z0: number, z1: number): boolean => {
      const reach = x + inward * 0.45;
      return this.layout.props.some((p) => p.rect.z0 < z1 + 0.1 && p.rect.z1 > z0 - 0.1 && p.rect.x0 < Math.max(x, reach) && p.rect.x1 > Math.min(x, reach));
    };
    windows.forEach((win, i) => {
      if ((i + this.index) % 4 !== 1 || blocked(win.x, win.inward, win.z0, win.z1)) return;
      // The crack: a star of thin pale lines from a point a third of the way across the pane.
      const px = win.x + win.inward * CRACK_PROUD;
      // Session 69 (de-slop T11: "the same crack on window after window"): each pane breaks its own way: where it was
      // struck, how the star is turned, mirrored or not, how long and how many its rays (a fixed pattern by window
      // and carriage, no randomness).
      const v = (i * 7 + this.index * 3) % 5;
      const cy = bottom + (win.top - bottom) * (0.48 + ((i * 3 + this.index) % 4) * 0.08);
      const cz = win.z0 + (win.z1 - win.z0) * (0.28 + ((i * 5 + this.index * 2) % 5) * 0.11);
      const turn = v * 1.13;
      const flip = (i + this.index) % 2 === 0 ? 1 : -1;
      const rays = CRACK_RAYS.filter((_, k) => (k + v) % 6 !== 5 || v % 2 === 0);
      const size = 0.75 + ((i * 11 + this.index) % 4) * 0.13;
      f.object('decor:crackedWindow');
      // De-Slop B6 ("a proper cracked pane"): a spider-web break. Kinked radial cracks from the point of impact, a
      // ring of short cracks joining them, and a crazed white spot where it was struck (six straight sticks read
      // as scratches on the paint).
      const ylo = bottom + 0.02;
      const yhi = win.top - 0.02;
      const inPane = (y: number, z: number): boolean => y > ylo && y < yhi && z > win.z0 + 0.02 && z < win.z1 - 0.02;
      const crack = (y0: number, z0: number, y1: number, z1: number, w: number): void => {
        if (!inPane(y0, z0) || !inPane(y1, z1)) return;
        const len = Math.hypot(y1 - y0, z1 - z0);
        if (len < 0.01) return;
        f.add(new THREE.BoxGeometry(0.004, w, len), '#EEF4F7', px, (y0 + y1) / 2, (z0 + z1) / 2, -Math.atan2(y1 - y0, z1 - z0), 0, 0, { shade: 1 });
      };
      const ring: [number, number][] = [];
      for (const [a0, l0, k0] of rays) {
        const angle = flip * a0 + turn;
        const len = l0 * size;
        const kink = flip * k0;
        const ky = cy + Math.sin(angle) * len * 0.5;
        const kz = cz + Math.cos(angle) * len * 0.5;
        crack(cy, cz, ky, kz, 0.009);
        crack(ky, kz, cy + Math.sin(angle + kink) * len, cz + Math.cos(angle + kink) * len, 0.006);
        ring.push([cy + Math.sin(angle) * len * 0.32, cz + Math.cos(angle) * len * 0.32]);
      }
      ring.forEach(([y, z], k) => {
        const [ny, nz] = ring[(k + 1) % ring.length];
        crack(y, z, ny, nz, 0.005);
      });
      f.add(new THREE.CircleGeometry(0.03, 10).rotateY(win.inward > 0 ? Math.PI / 2 : -Math.PI / 2), '#EEF4F7', px, cy, cz, 0, 0, 0, { shade: 1 });
      f.endObject();
    });
    // Owner (after De-Slop B: "the Broken look is still far too clean… genuinely super bad and dusty… not glitched"):
    // rust-brown water streaks run down from every window sill; along the foot of the wall between the windows lies a
    // band of ground-in dirt with rubble on it (plaster crumbs, brick bits, a splinter of board, glass under a cracked
    // pane). All of it on the wall's face or the floor's edge strip, where the holes and the furniture never are.
    windows.forEach((win, i) => {
      if (blocked(win.x, win.inward, win.z0, win.z1)) return;
      f.object('decor:waterStreaks');
      for (let k = 0; k < 3; k++) {
        const z = win.z0 + ((k + 1) / 4) * (win.z1 - win.z0) + (((i * 7 + k * 5) % 3) - 1) * 0.04;
        const len = 0.18 + ((i * 7 + k * 3 + this.index) % 5) * 0.07;
        const yTop = bottom - 0.015;
        if (yTop - len < FLOOR_Y + SKIRT_WORN_H + 0.04) continue;
        f.add(new THREE.BoxGeometry(STREAK_DEPTH, len, 0.03 + (k % 2) * 0.015), k === 1 ? '#6E5A40' : '#857158', win.x + win.inward * STREAK_DEPTH / 2, yTop - len / 2, z, 0, 0, 0, { shade: 0.9 });
      }
      f.endObject();
    });
    const gaps: { x: number; inward: number; z0: number; z1: number; i: number }[] = [];
    windows.forEach((win, i) => {
      const next = windows[i + 1];
      const z0 = win.z1 + 0.15;
      const z1 = (next ? next.z0 : L - 0.6) - 0.15;
      if (z1 - z0 > 0.45 && !blocked(win.x, win.inward, z0, z1)) gaps.push({ x: win.x, inward: win.inward, z0, z1, i });
    });
    for (const gap of gaps) {
      const { x, inward, z0, z1, i } = gap;
      const zc = (z0 + z1) / 2;
      const span = z1 - z0;
      // Ground-in dirt along the wall's foot (just over the boards, so it never shares their plane).
      f.object('decor:grime');
      f.add(new THREE.BoxGeometry(GRIME_DEPTH, GRIME_THICK, span), '#463C31', x + inward * (0.06 + GRIME_DEPTH / 2), FLOOR_Y + GRIME_LIFT, zc, 0, 0, 0, { shade: 0.8 });
      f.add(new THREE.BoxGeometry(GRIME_DEPTH * 0.55, GRIME_THICK, span * 0.6), '#3A3129', x + inward * (0.06 + GRIME_DEPTH * 0.3), FLOOR_Y + GRIME_LIFT + 0.002, zc + span * 0.12, 0, 0, 0, { shade: 0.8 });
      f.endObject();
      // Rubble on it.
      f.object('decor:rubble');
      const n = 5 + ((i + this.index) % 3);
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) / n;
        const sz = 0.035 + ((k * 13 + i * 7) % 5) * 0.012;
        const px = x + inward * (0.12 + ((k * 11 + i) % 4) * 0.045);
        const pz = z0 + span * (0.15 + u * 0.7) + (((k * 5 + i) % 3) - 1) * 0.05;
        const colour = k % 4 === 0 ? '#9A5A44' : k % 4 === 1 ? '#8A7860' : '#CFC6B4';
        f.add(new THREE.BoxGeometry(sz, sz * 0.6, sz * 1.2), colour, px, FLOOR_Y + GRIME_LIFT + GRIME_THICK + sz * 0.3, pz, 0, ((k * 37 + i * 11) % 7) * 0.4, 0, { shade: 0.9 });
      }
      // A splinter of board, lying along the wall.
      f.add(new THREE.BoxGeometry(0.05, 0.018, 0.42), '#6E6252', x + inward * 0.3, FLOOR_Y + GRIME_LIFT + GRIME_THICK + 0.009, zc - span * 0.25, 0, 0.35, 0, { shade: 0.85, detail: 'woodWorn' });
      f.endObject();
    }
    // Peeling paint between the windows, low on the wall where the camera sees it.
    windows.forEach((win, i) => {
      const next = windows[i + 1];
      const z0 = win.z1 + 0.1;
      const z1 = (next ? next.z0 : L - 0.6) - 0.1;
      if (z1 - z0 < 0.3 || (i + this.index) % 2 !== 0 || blocked(win.x, win.inward, z0, z1)) return;
      const zc = (z0 + z1) / 2;
      const w = Math.min(0.42, z1 - z0);
      const y = FLOOR_Y + 0.3 + ((i * 37 + this.index * 11) % 5) * 0.06;
      if (y + 0.12 > bottom) return;
      f.object('decor:peelingPaint');
      f.add(new THREE.BoxGeometry(PEEL_DEPTH, 0.2, w), '#C2B49A', win.x + win.inward * PEEL_DEPTH / 2, y, zc, 0, 0, 0, { shade: 0.95 });
      f.add(new THREE.BoxGeometry(PEEL_DEPTH, 0.06, w * 0.7), '#E8E0CC', win.x + win.inward * PEEL_DEPTH * 1.5, y + 0.11, zc + w * 0.08, 0.12, 0, 0, { shade: 1 });
      f.add(new THREE.BoxGeometry(PEEL_DEPTH, 0.09, w * 0.35), '#B3A486', win.x + win.inward * PEEL_DEPTH / 2, y - 0.16, zc - w * 0.2, 0, 0, 0, { shade: 0.9 });
      f.endObject();
    });
  }

  /**
   * Session 79 (owner: "the walls of the broken things… too clean… absolutely shabby, broken, low level"; then "the
   * broken feel should be different in each wall… all same walls would look very weird and clone like"): most walls
   * between rooms carry damage on the face the camera sees, each wall its own kind, size, place and height: plaster
   * fallen away from the laths (a ragged hole), a long crack branching down from the top, a board nailed askew over a
   * hole, or a pair of small holes. A fixed pattern by wall and carriage (no randomness); never behind furniture, a
   * room's comforts or a washroom's fittings, nor near a wall's end. The Repair takes it away.
   */
  private buildBrokenPlaster(f: GeoBuilder): void {
    // A small integer hash: neighbouring walls (and the same wall in another carriage) land far apart.
    const pick = (wi: number, salt: number, n: number): number => {
      let x = (wi + 1) * 374761393 + (this.index + 7) * 668265263 + salt * 2246822519;
      x = Math.imul(x ^ (x >>> 13), 1274126177);
      return ((x ^ (x >>> 16)) >>> 0) % n;
    };
    this.layout.walls.forEach((wall, wi) => {
      if (wall.kind !== 'interior' || pick(wi, 1, 5) === 0) return;
      const alongZ = wall.z1 - wall.z0 >= wall.x1 - wall.x0;
      const len = alongZ ? wall.z1 - wall.z0 : wall.x1 - wall.x0;
      if (len < PLASTER_MIN_WALL) return;
      // The face toward the camera (+x for walls along the train, +z for walls across it).
      const face = alongZ ? wall.x1 : wall.z1;
      const start = alongZ ? wall.z0 : wall.x0;
      let kind = pick(wi, 2, 4);
      // The damage's own size, place along the wall and height.
      let w = [0.26, 0.4, 0.34, 0.5][kind] * (0.8 + pick(wi, 3, 5) * 0.1);
      let ht = 0.16 + pick(wi, 4, 4) * 0.04;
      let along = start + PLASTER_END_CLEAR + (len - 2 * PLASTER_END_CLEAR - w) * (pick(wi, 5, 9) / 8) + w / 2;
      let cy = FLOOR_Y + Math.min(wall.height - ht / 2 - 0.12, 0.42 + pick(wi, 6, 6) * 0.08);
      // Clear of the dado rail (a hole through it would share its plane): above it if there is room, else below.
      const rail = FLOOR_Y + WAINSCOT;
      const reach = ht * 0.8 + 0.05;
      if (kind !== 1 && Math.abs(cy - rail) < reach) cy = rail + reach + ht / 2 < FLOOR_Y + wall.height - 0.08 ? rail + reach : rail - reach;
      const dir = pick(wi, 7, 2) ? 1 : -1;
      // Nothing standing in front of it. Where only low furniture stands (a bed, a bench, a sofa) the damage goes
      // high on the wall instead, a small hole or a crack from the top, clear over it.
      const front = (): Rect => (alongZ
        ? rect(face, along - w / 2 - 0.12, face + PLASTER_CLEAR, along + w / 2 + 0.12)
        : rect(along - w / 2 - 0.12, face, along + w / 2 + 0.12, face + PLASTER_CLEAR));
      const hits = (q: Rect, r: Rect): boolean => q.x0 < r.x1 && q.x1 > r.x0 && q.z0 < r.z1 && q.z1 > r.z0;
      // A cabin's comforts stand along the wall at the head of the bed, beside it (the minibar reaches high): over the
      // bed itself is the only place there for damage, high up.
      const comfortCabin = this.layout.cabins.find((c) => hits(rect(c.room.x0, c.room.z0, c.room.x1, c.room.z0 + PLASTER_COMFORT_STRIP), front()));
      if (comfortCabin) {
        if (alongZ) return;
        const bw = comfortCabin.bed.x1 - comfortCabin.bed.x0 - 0.1;
        if (bw < 0.24) return;
        w = Math.min(w, 0.3, bw);
        along = comfortCabin.bed.x0 + 0.05 + bw / 2;
      }
      const r = front();
      if (this.layout.bathrooms.some((b) => hits(b.room, r))) return;
      // Nor where another wall meets this one.
      if (this.layout.walls.some((o, oi) => oi !== wi && hits(o, r))) return;
      const inFront = this.layout.props.filter((p) => hits(p.rect, r));
      const high = inFront.length > 0 || comfortCabin !== undefined;
      if (high && inFront.some((p) => !PLASTER_LOW_PROPS.has(p.kind))) return;
      if (high) {
        kind = kind === 2 ? 1 : kind === 3 ? 0 : kind;
        w = Math.min(w, 0.3);
        ht = PLASTER_HIGH_HT;
        cy = FLOOR_Y + wall.height - 0.1 - ht / 2;
      }
      // A box on the face: `out` is where its front stands off the wall, `u` along the wall, `y` its centre height.
      const put = (u: number, y: number, du: number, dy: number, out: number, depth: number, colour: string, tilt = 0, detail?: 'woodWorn'): void => {
        const geo = alongZ ? new THREE.BoxGeometry(depth, dy, du) : new THREE.BoxGeometry(du, dy, depth);
        const off = out - depth / 2;
        if (alongZ) f.add(geo, colour, face + off, y, u, -tilt, 0, 0, { shade: 0.9, ...(detail ? { detail } : {}) });
        else f.add(geo, colour, u, y, face + off, 0, 0, tilt, { shade: 0.9, ...(detail ? { detail } : {}) });
      };
      const top = FLOOR_Y + wall.height - 0.04;
      const crack = (u0: number, y0: number, u1: number, y1: number, width = PLASTER_CRACK_W): void => {
        // Both ends kept on the plaster: a crack's branch off a hole's top corner climbed past the cap.
        const clampY = (y: number): number => Math.min(top, Math.max(FLOOR_Y + SKIRT_WORN_H + 0.03, y));
        const y0c = clampY(y0);
        const y1c = clampY(y1);
        put((u0 + u1) / 2, (y0c + y1c) / 2, Math.hypot(u1 - u0, y1c - y0c) + width * 0.5, width, PLASTER_CRACK_OUT, PLASTER_CRACK_DEPTH, PLASTER_CRACK, Math.atan2(y1c - y0c, u1 - u0));
      };
      // A ragged hole: broken plaster round it, the dark gap behind (two overlapping pieces, so it is never a neat
      // rectangle), and laths across it, one snapped short.
      const hole = (u: number, y: number, hw: number, hh: number, salt: number): void => {
        const ou = (pick(wi, salt, 3) - 1) * hw * 0.25;
        const oy = (pick(wi, salt + 1, 2) ? 1 : -1) * hh * 0.3;
        put(u, y, hw + 0.06, hh + 0.05, PLASTER_RIM, PLASTER_RIM, PLASTER_EDGE);
        put(u + ou, y + oy, hw * 0.6 + 0.05, hh * 0.55 + 0.04, PLASTER_RIM, PLASTER_RIM, PLASTER_EDGE);
        put(u, y, hw, hh, PLASTER_GAP, PLASTER_GAP - PLASTER_RIM, PLASTER_DARK);
        put(u + ou, y + oy, hw * 0.6, hh * 0.55, PLASTER_GAP, PLASTER_GAP - PLASTER_RIM, PLASTER_DARK);
        const laths = Math.max(2, Math.round(hh / 0.055));
        const snapped = pick(wi, salt + 2, laths);
        for (let k = 0; k < laths; k++) {
          const ly = y - hh / 2 + (k + 0.5) * (hh / laths);
          const short = k === snapped ? 0.5 : 1;
          put(u - dir * (1 - short) * hw * 0.25, ly, hw * 0.94 * short, 0.024, PLASTER_LATH, PLASTER_LATH - PLASTER_GAP, k % 2 ? '#8A6A48' : '#7A5C3E', k === (snapped + 1) % laths ? 0.07 * dir : 0, 'woodWorn');
        }
      };
      f.object('decor:brokenPlaster');
      if (kind === 0 || kind === 3) {
        if (kind === 0) hole(along, cy, w, ht, 10);
        else {
          // A pair of small holes, one higher than the other.
          hole(along - w * 0.28, cy + ht * 0.4, w * 0.36, ht * 0.7, 10);
          hole(along + w * 0.3, cy - ht * 0.35, w * 0.3, ht * 0.6, 20);
        }
        // Cracks running off the hole's corners.
        const u0 = along + dir * (w / 2);
        const y0 = cy + ht / 2;
        const k1u = u0 + dir * (0.06 + pick(wi, 8, 3) * 0.03);
        const k1y = y0 + 0.07 + pick(wi, 9, 3) * 0.03;
        crack(u0, y0, k1u, k1y);
        crack(k1u, k1y, k1u + dir * 0.05, k1y + 0.1);
        const u2 = along - dir * (w / 2);
        const y2 = cy - ht / 2;
        crack(u2, y2, u2 - dir * 0.11, y2 - 0.07);
        crack(u2 - dir * 0.11, y2 - 0.07, u2 - dir * 0.14, y2 - 0.18);
      } else if (kind === 1) {
        // A long crack from the top of the wall down, zigzagging, with a branch and a chip of plaster missing.
        let u = along - dir * w * 0.3;
        let y = top;
        const steps = high ? 2 : 4 + pick(wi, 11, 2);
        for (let k = 0; k < steps; k++) {
          const nu = u + dir * (0.05 + pick(wi, 12 + k, 4) * 0.025) * (k % 2 ? -0.6 : 1);
          const ny = y - (0.09 + pick(wi, 20 + k, 3) * 0.03);
          crack(u, y, nu, ny, k < 2 ? PLASTER_CRACK_W * 1.3 : PLASTER_CRACK_W);
          if (k === 1 && !high) {
            crack(nu, ny, nu + dir * 0.12, ny - 0.05, PLASTER_CRACK_W * 0.8);
            crack(nu + dir * 0.12, ny - 0.05, nu + dir * 0.17, ny - 0.13, PLASTER_CRACK_W * 0.8);
          }
          u = nu;
          y = ny;
        }
        put(along - dir * w * 0.3 + dir * 0.03, top - 0.05, 0.08, 0.06, PLASTER_RIM, PLASTER_RIM, PLASTER_EDGE);
        put(along - dir * w * 0.3 + dir * 0.03, top - 0.05, 0.06, 0.045, PLASTER_GAP, PLASTER_GAP - PLASTER_RIM, PLASTER_DARK);
      } else {
        // A weathered board nailed askew over a hole, the hole's dark edge showing round it, two rusty nail heads.
        put(along, cy, w * 0.7, ht, PLASTER_RIM, PLASTER_RIM, PLASTER_EDGE);
        put(along, cy, w * 0.62, ht * 0.85, PLASTER_GAP, PLASTER_GAP - PLASTER_RIM, PLASTER_DARK);
        const tilt = dir * (0.18 + pick(wi, 13, 3) * 0.07);
        put(along, cy, w, 0.11, PLASTER_BOARD, PLASTER_BOARD - PLASTER_GAP, pick(wi, 14, 2) ? '#8A7F6E' : '#7C7262', tilt, 'woodWorn');
        for (const side of [-1, 1]) {
          const nu = along + side * w * 0.4;
          const ny = cy + side * Math.tan(tilt) * w * 0.4;
          put(nu, ny, 0.02, 0.02, PLASTER_NAIL, PLASTER_NAIL - PLASTER_BOARD, '#5A4030');
        }
      }
      f.endObject();
    });
  }

  /**
   * Visual overhaul (owner, 24 Nov: "Riviera sun streaks through the windows", ref 2): where the route's low sun stands on
   * the windows' side, each window throws a warm patch onto the floor, slanted the way the sun comes in, stopped by the
   * first wall along the carriage it reaches. Additive decals (they can only add light), one draw a carriage.
   */
  private buildSunPatches(): void {
    const off = NEW_LOOK && SUN_PATCH.enabled ? LOOK_SUN_OFFSET[ACTIVE_ROUTE.id] : undefined;
    if (!off || off[0] >= 0) return;
    const kx = -off[0] / off[1];
    const kz = -off[2] / off[1];
    const [h0, h1] = this.layout.windowBand;
    const planes: THREE.BufferGeometry[] = [];
    for (const win of this.cameraSideWindows()) {
      let xFar = win.x + h1 * kx;
      // The first wall along the carriage between the window and the patch's far end stops the light there.
      for (const wall of this.layout.walls) {
        if (wall.kind !== 'interior' || wall.z1 - wall.z0 < wall.x1 - wall.x0) continue;
        if (wall.z1 < win.z0 + h0 * kz || wall.z0 > win.z1 + h1 * kz) continue;
        if (wall.x0 > win.x + 0.05) xFar = Math.min(xFar, wall.x0);
      }
      const xNear = win.x + h0 * kx;
      if (xFar <= xNear + 0.1) continue;
      // A parallelogram: its near edge from the window's sill, its far edge from its head, each shifted along z.
      const g = new THREE.BufferGeometry();
      // Over a sand floor the light lies on the sand's crests and drifts (world/Sand.ts), not under them.
      const y = FLOOR_Y + (sandPatch(this.layout, this.tier, this.index * 7 + this.layout.type.length) ? 0.14 : SUN_PATCH.lift);
      const tFar = (xFar - win.x) / kx;
      const pos = [
        xNear, y, win.z0 + h0 * kz,
        xNear, y, win.z1 + h0 * kz,
        xFar, y, win.z1 + tFar * kz,
        xFar, y, win.z0 + tFar * kz,
      ];
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      planes.push(g);
    }
    if (!planes.length) return;
    const material = (CarriageView.sunMaterial ??= new THREE.MeshBasicMaterial({
      map: glowTexture(64, 64, 32, 32, 0, 40, [[0, 1], [0.4, 0.85], [0.75, 0.35], [1, 0]]),
      color: new THREE.Color(SUN_PATCH.color).multiplyScalar(SUN_PATCH.strength),
      ...ADD_GLOW,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }));
    const mesh = new THREE.Mesh(mergePlanes(planes), material);
    mesh.renderOrder = 1;
    mesh.userData.object = 'decor:sunPatch~glow';
    this.group.add(mesh);
  }
  private static sunMaterial: THREE.MeshBasicMaterial | undefined;

  /**
   * The Riviera revamp (new look; art/blender/tropical_kit.py): thatched eaves along both outer walls from Driftwood
   * up, a flower lei over every window on the far wall from Bamboo up. Hung outside the walls' faces, never over a room.
   */
  private buildTropicalTrim(): void {
    if (!NEW_LOOK || ACTIVE_ROUTE.id !== 'riviera' || this.tier < 1) return;
    const b = new GeoBuilder();
    const top = FLOOR_Y + EXTERIOR_WALL_HEIGHT;
    const thatch = modelEntry('thatch_strip');
    const th = thatch.max[1] - thatch.min[1];
    for (const wall of this.layout.walls) {
      if (wall.kind !== 'exterior' || wall.z1 - wall.z0 < wall.x1 - wall.x0) continue;
      const outside = wall.x1 <= 0 ? wall.x0 - 0.04 : wall.x1 + 0.04;
      const n = Math.max(1, Math.round((wall.z1 - wall.z0 - 0.3) / 0.95));
      const step = (wall.z1 - wall.z0 - 0.3) / n;
      b.object('decor:thatch');
      for (let i = 0; i < n; i++) b.model('thatch_strip', outside, top - th + 0.05, wall.z0 + 0.15 + step * (i + 0.5), Math.PI / 2, step / 0.96, 1, 1, { shade: 0.95, surface: 'fabric' });
      b.endObject();
    }
    if (this.tier >= 2) {
      const lei = modelEntry('lei');
      const lh = lei.max[1] - lei.min[1];
      // Only over a window with nothing standing against the wall beside it (a shelf, a sideboard, a partition's end).
      const clearAt = (win: WindowCorner): boolean => {
        const r = { x0: win.x, z0: win.z0 - 0.12, x1: win.x + 0.35, z1: win.z1 + 0.12 };
        const hit = (q: Rect): boolean => q.x0 < r.x1 && q.x1 > r.x0 && q.z0 < r.z1 && q.z1 > r.z0;
        return !this.layout.props.some((p) => hit(p.rect)) && !this.layout.walls.some((w) => w.kind === 'interior' && hit(w));
      };
      for (const win of this.cameraSideWindows()) {
        if (!clearAt(win)) continue;
        b.object('decor:lei');
        b.model('lei', win.x + 0.07, top - 0.03 - lh, (win.z0 + win.z1) / 2, Math.PI / 2, (win.z1 - win.z0 + 0.1) / 1.0, 1, 1, { shade: 1, surface: 'fabric' });
        b.endObject();
      }
    }
    const mesh = new THREE.Mesh(b.build(), MATERIALS.solid);
    mesh.layers.enable(STATIC_CASTER_LAYER);
    this.group.add(mesh);
  }

  /**
   * The Riviera revamp: what the sea leaves on a sand floor (art/blender/beach_kit.py): a sandcastle, a bucket and
   * spade, shells, a starfish, a branch of driftwood, along the drifts by the side walls wherever nothing stands and no
   * door opens, each settled into the sand.
   */
  private buildBeachDecor(): void {
    const sand = sandPatch(this.layout, this.tier, this.index * 7 + this.layout.type.length);
    if (!sand) return;
    const walls = this.layout.walls.map((w) => ({ x0: w.x0, z0: w.z0, x1: w.x1, z1: w.z1 }));
    const blocked = (r: Rect): boolean =>
      this.layout.props.some((p) => p.rect.x0 < r.x1 && p.rect.x1 > r.x0 && p.rect.z0 < r.z1 && p.rect.z1 > r.z0)
      || this.layout.connectors.some((c) => c.rect.x0 < r.x1 + 0.3 && c.rect.x1 > r.x0 - 0.3 && c.rect.z0 < r.z1 && c.rect.z1 > r.z0)
      || sand.holes.some((h) => h.x0 < r.x1 + 0.1 && h.x1 > r.x0 - 0.1 && h.z0 < r.z1 + 0.1 && h.z1 > r.z0 - 0.1);
    const pieces: [ModelId, number, number][] = this.tier >= 2
      ? [['sandcastle', 0.42, 0.3], ['shells', 0.2, 0.05], ['bucket_spade', 0.3, 0.16], ['starfish', 0.18, 0.03], ['driftwood', 0.8, 0.12]]
      : [['shells', 0.2, 0.05], ['driftwood', 0.8, 0.12], ['starfish', 0.18, 0.03]];
    const b = new GeoBuilder();
    let k = this.index;
    for (const side of [-1, 1]) {
      const x = side * (INNER - 0.3);
      for (let z = sand.area.z0 + 0.9; z < sand.area.z1 - 0.9; z += 1.35) {
        const [id, size, height] = pieces[k % pieces.length];
        const half = size / 2 + 0.05;
        if (blocked({ x0: x - half, z0: z - half, x1: x + half, z1: z + half })) continue;
        k++;
        const e = modelEntry(id);
        const sc = Math.min(size / Math.max(e.max[0] - e.min[0], e.max[2] - e.min[2]), height / (e.max[1] - e.min[1]));
        const y = FLOOR_Y + sandHeight(walls, x, z, sand.seed) - 0.012;
        b.object('decor:beach');
        b.model(id, x, y, z, id === 'driftwood' ? Math.PI / 2 + side * 0.2 : (k * 1.7) % (Math.PI * 2), sc, sc, sc, { shade: 0.95, surface: id === 'shells' ? 'ceramic' : 'matte' });
        b.endObject();
      }
    }
    if (k === this.index) return;
    const mesh = new THREE.Mesh(b.build(), MATERIALS.solid);
    mesh.layers.enable(STATIC_CASTER_LAYER);
    this.group.add(mesh);
  }

  private cameraSideWindows(): WindowCorner[] {
    const out: WindowCorner[] = [];
    for (const wall of this.layout.walls) {
      if (wall.kind !== 'exterior' || wall.x1 > 0 || wall.z1 - wall.z0 < wall.x1 - wall.x0) continue;
      const { count, slot, width } = windowSpacing(wall.z1 - wall.z0);
      for (let i = 0; i < count; i++) {
        const zc = wall.z0 + slot * (i + 0.5);
        out.push({ x: wall.x1, inward: 1, z0: zc - width / 2, z1: zc + width / 2, top: FLOOR_Y + this.layout.windowBand[1] });
      }
    }
    return out.sort((a, b) => a.z0 - b.z0);
  }

  private frontDepth(): number {
    if (!this.layout.frontNode) return 0;
    let depth = 0;
    for (const room of this.layout.rooms) if (room.z0 <= WALL + 0.01 && room.z1 < CARRIAGE_LENGTH / 2) depth = Math.max(depth, room.z1);
    return depth;
  }

  /**
   * The first-person build (config/cameraStyle.ts): the wall over every doorway, a ceiling over the whole carriage with a
   * flush lamp over every room, a roof over it seen from the platform, and a covered gangway to the next car.
   */
  private buildCeiling(s: GeoBuilder, liv: GeoBuilder, lamps: GeoBuilder): void {
    const top = FLOOR_Y + FPS.wallHeight;
    const head = FLOOR_Y + FPS.doorHeight;
    const L = CARRIAGE_LENGTH;
    s.object('fps:lintel');
    for (const w of this.layout.lintels ?? []) {
      const alongZ = w.z1 - w.z0 >= w.x1 - w.x0;
      // A doorway's head: the wall's finish under a moulding, a touch inside the wall's own faces.
      const r = alongZ ? rect(w.x0 + 0.004, w.z0, w.x1 - 0.004, w.z1) : rect(w.x0, w.z0 + 0.004, w.x1, w.z1 - 0.004);
      if (w.kind === 'interior' || this.tier > 0) s.slab(r, head, top, this.tier <= 0 ? '#8C8273' : this.finish.wall, 0, 0, { shade: 0.86 });
      else s.slab(r, head, top, '#7B7266', 0, 0, { shade: 0.8 });
      s.slab(alongZ ? rect(r.x0 - 0.02, r.z0, r.x1 + 0.02, r.z1) : rect(r.x0, r.z0 - 0.02, r.x1, r.z1 + 0.02), head - 0.03, head, this.tier <= 0 ? '#5E544A' : this.finish.cap, 0, 0, FLAT);
    }
    s.endObject();
    s.object('fps:ceiling');
    const worn = this.tier <= 0;
    const ceiling = worn ? '#A39889' : TROPICAL ? '#F2E3C2' : '#EFE5D2';
    s.slab(rect(-INNER, WALL, INNER, L - WALL), top - 0.001, top + 0.04, ceiling, 0, 0, worn ? { pattern: PATTERN.grime, color2: WALL_GRIME, scale: 1, shade: 0.9 } : { shade: 0.95 });
    // Ribs across it every metre and a half, like a coach's roof hoops.
    for (let z = 1.2; z < L - 0.6; z += 1.5) s.box(0, top - 0.018, z, INNER * 2 - 0.02, 0.036, 0.05, worn ? '#6E6457' : this.finish.cap, 0, FLAT);
    s.endObject();
    // The roof, seen from the platform: a shallow curve in the livery over the walls' cap.
    liv.slab(rect(-HALF_WIDTH - 0.06, 0, HALF_WIDTH + 0.06, L), top + 0.05, top + 0.09, '#FFFFFF', 0, 0, { shade: 0.7 });
    for (const [half, y0, y1] of [[HALF_WIDTH - 0.35, top + 0.09, top + 0.15], [HALF_WIDTH - 0.9, top + 0.15, top + 0.2], [HALF_WIDTH - 1.6, top + 0.2, top + 0.24]] as const) {
      liv.slab(rect(-half, 0.1, half, L - 0.1), y0, y1, '#FFFFFF', 0, 0, { shade: 0.62 });
    }
    // A flush lamp over every room and along the corridor.
    lamps.object('fps:ceilingLamp~glow');
    for (const room of this.layout.rooms) {
      const cx = (room.x0 + room.x1) / 2;
      const len = room.z1 - room.z0;
      const n = Math.max(1, Math.round(len / 3.2));
      for (let i = 0; i < n; i++) {
        const cz = room.z0 + (len * (i + 0.5)) / n;
        s.cylinder(cx, top - 0.012, cz, 0.09, 0.09, 0.02, worn ? '#5E544A' : PALETTE.brass, 10, 'y', FLAT);
        lamps.sphere(cx, top - 0.04, cz, 0.06, PALETTE.lampShade, 0, 1, FLAT);
      }
    }
    lamps.endObject();
    // The gangway: a roof and side panels over it, so the walk to the next car is a short covered passage.
    if (this.layout.rearNode) {
      s.object('fps:gangway');
      s.slab(rect(-GANGWAY_HALF - 0.12, L, GANGWAY_HALF + 0.12, L + GANGWAY_LENGTH), head + 0.06, head + 0.1, '#3C3A42', 0, 0, { shade: 0.8 });
      s.endObject();
    }
  }

  private buildWall(s: GeoBuilder, liv: GeoBuilder, trim: GeoBuilder, glass: PaneBuilder, lamps: GeoBuilder, wall: WallBox): void {
    const alongZ = wall.z1 - wall.z0 >= wall.x1 - wall.x0;
    if (wall.kind === 'interior') this.partition(s, wall, wall.height, alongZ);
    else if (alongZ) this.sideWall(s, liv, trim, glass, lamps, wall);
    else this.endWall(s, liv, trim, wall);
  }

  /** The inside finish of any wall face: a lower band (paint or panelling) and the upper wall. */
  private innerFinish(s: GeoBuilder, r: Rect, y0: number, y1: number, rail: Rect): void {
    const fin = this.finish;
    const low = Math.min(y1, FLOOR_Y + WAINSCOT);
    // The Riviera revamp: a wainscot of upright bamboo canes under sand-washed plaster, a cane rail between them.
    if (TROPICAL && this.tier >= 1) {
      const tiki = this.tier >= (isPassengerType(this.layout.type) ? 4 : 3);
      if (low > y0) s.slab(r, y0, low, tiki ? '#8A5A32' : '#C9A65E', 0, 0, { pattern: PATTERN.wallpaper, color2: tiki ? '#6B4426' : '#A8853F', scale: 0.07, shade: 0.88, surface: 'wood' });
      if (y1 > low) s.slab(r, Math.max(y0, low), y1, tiki ? '#F6E6C6' : '#F3E8CE', 0, 0, { shade: 0.85 });
      if (y0 <= FLOOR_Y + WAINSCOT && y1 >= FLOOR_Y + WAINSCOT) s.slab(shortenEnds(rail, END_INSET), FLOOR_Y + WAINSCOT - 0.012, FLOOR_Y + WAINSCOT + 0.018, tiki ? '#4A2E1A' : '#9C7A3E', 0, 0, FLAT);
      return;
    }
    // Visual overhaul: the lower band reads as painted panels (raised frames) and the upper wall as soft paint.
    // Session 79 (owner: "the walls of the broken things… too clean… absolutely shabby"): the run-down tier's plaster
    // is damp-stained, blotched and streaked with drips (PATTERN.grime), darker on the lower band.
    const worn = this.tier <= 0;
    const lowGrime: PartStyle = worn ? { pattern: PATTERN.grime, color2: WALL_GRIME_LOW, scale: 1 } : {};
    const upGrime: PartStyle = worn ? { pattern: PATTERN.grime, color2: WALL_GRIME, scale: 1 } : {};
    if (low > y0) s.slab(r, y0, low, fin.panelled ? fin.panel : fin.wallLow, 0, 0, { shade: 0.82, surface: fin.panelled ? 'varnish' : 'matte', ...(NEW_LOOK ? { detail: 'panel' as const } : {}), ...lowGrime });
    if (y1 > low) s.slab(r, Math.max(y0, low), y1, fin.wall, 0, 0, { shade: NEW_LOOK ? 0.8 : 0.96, ...upGrime });
    if (fin.panelled && y0 <= FLOOR_Y + WAINSCOT && y1 >= FLOOR_Y + WAINSCOT) s.slab(shortenEnds(rail, END_INSET), FLOOR_Y + WAINSCOT - 0.012, FLOOR_Y + WAINSCOT + 0.018, PALETTE.brass, 0, 0, FLAT);
    // De-Slop B4: a skirting board along the floor and a wooden dado rail on every painted wall (the walls read as
    // flat cards without them); the run-down tier's skirting is a battered, grimy board, taller where dirt collects.
    if (y0 <= FLOOR_Y + 0.001) {
      s.slab(shortenEnds(rail, END_INSET), y0, y0 + (worn ? SKIRT_WORN_H : SKIRT_H), worn ? SKIRT_WORN : shadeHex(fin.cap, -14), 0, 0, { shade: worn ? 0.7 : 0.88, surface: worn ? 'matte' : 'varnish' });
    }
    if (!fin.panelled && y0 <= FLOOR_Y + WAINSCOT && y1 >= FLOOR_Y + WAINSCOT) {
      s.slab(shortenEnds(rail, END_INSET), FLOOR_Y + WAINSCOT - 0.01, FLOOR_Y + WAINSCOT + 0.014, this.tier <= 0 ? '#7B6A57' : fin.cap, 0, 0, { shade: 0.95, surface: this.tier <= 0 ? 'matte' : 'varnish' });
    }
  }

  /** Interior wall: the finish on both faces and a clean wooden cap. */
  private partition(s: GeoBuilder, r: Rect, h: number, alongZ: boolean): void {
    const grow = (d: number): Rect => (alongZ ? rect(r.x0 - d, r.z0, r.x1 + d, r.z1) : rect(r.x0, r.z0 - d, r.x1, r.z1 + d));
    this.innerFinish(s, r, FLOOR_Y, FLOOR_Y + h, grow(0.01));
    // Visual overhaul: a chunky rounded cap with a visible lip either side (the cut-away of refs 2 and 3).
    if (NEW_LOOK) s.slab(grow(0.03), FLOOR_Y + h, FLOOR_Y + h + 0.068, this.finish.cap, 0, 0, { shade: 1, surface: 'varnish' });
    else s.slab(grow(0.015), FLOOR_Y + h, FLOOR_Y + h + 0.04, this.finish.cap, 0, 0, FLAT);
  }

  /**
   * Long exterior wall: interior finish on the inside skin, livery outside, a band of windows (with
   * curtains from tier 2) and lamps between them, and a rounded cornice where the roof would be.
   */
  private sideWall(s: GeoBuilder, liv: GeoBuilder, trim: GeoBuilder, glass: PaneBuilder, lamps: GeoBuilder, r: WallBox): void {
    const fin = this.finish;
    const left = r.x0 < 0;
    const inner = left ? rect(r.x1 - SKIN, r.z0, r.x1, r.z1) : rect(r.x0, r.z0, r.x0 + SKIN, r.z1);
    const outer = left ? rect(r.x0, r.z0, r.x1 - SKIN, r.z1) : rect(r.x0 + SKIN, r.z0, r.x1, r.z1);
    const innerFace = left ? r.x1 : r.x0;
    const inward = left ? 1 : -1;
    const rail = left ? rect(inner.x0, r.z0, inner.x1 + 0.01, r.z1) : rect(inner.x0 - 0.01, r.z0, inner.x1, r.z1);
    const h = r.height;
    const len = r.z1 - r.z0;
    const zr = (z0: number, z1: number, base: Rect): Rect => rect(base.x0, z0, base.x1, z1);
    const white = '#FFFFFF';
    const [WY0, WY1] = this.layout.windowBand;

    if (h < WY0) {
      // Cut down to a sill (the side-view camera build): the inside finish, the livery outside and its cap, no windows.
      this.innerFinish(s, inner, FLOOR_Y, FLOOR_Y + h, rail);
      liv.slab(outer, 0.38, FLOOR_Y + h, white, 0, 0, { shade: 0.85 });
      trim.slab(rect(outer.x0 - (left ? 0.004 : 0), r.z0 + END_INSET, outer.x1 + (left ? 0 : 0.004), r.z1 - END_INSET), FLOOR_Y + 0.28, FLOOR_Y + 0.32, white, 0, 0, FLAT);
      liv.slab(rect(r.x0 - (left ? 0.05 : 0), r.z0, r.x1 + (left ? 0 : 0.05), r.z1), FLOOR_Y + h, FLOOR_Y + h + 0.05, white, 0, 0, { shade: 0.92 });
      return;
    }

    // Below and above the windows: solid.
    this.innerFinish(s, inner, FLOOR_Y, FLOOR_Y + WY0, rail);
    this.innerFinish(s, inner, FLOOR_Y + WY1, FLOOR_Y + h, rail);
    liv.slab(outer, 0.38, FLOOR_Y + WY0, white, 0, 0, { shade: 0.85 });
    liv.slab(outer, FLOOR_Y + WY1, FLOOR_Y + h, white, 0, 0, FLAT);
    trim.slab(rect(outer.x0 - (left ? 0.004 : 0), r.z0 + END_INSET, outer.x1 + (left ? 0 : 0.004), r.z1 - END_INSET), FLOOR_Y + 0.28, FLOOR_Y + 0.32, white, 0, 0, FLAT);

    const { count, slot, width } = windowSpacing(len);
    if (count === 0) {
      this.innerFinish(s, inner, FLOOR_Y + WY0, FLOOR_Y + WY1, rail);
      liv.slab(outer, FLOOR_Y + WY0, FLOOR_Y + WY1, white, 0, 0, FLAT);
    } else {
      let cursor = r.z0;
      for (let i = 0; i < count; i++) {
        const zc = r.z0 + slot * (i + 0.5);
        const w0 = zc - width / 2;
        const w1 = zc + width / 2;
        this.innerFinish(s, zr(cursor, w0, inner), FLOOR_Y + WY0, FLOOR_Y + WY1, rail);
        liv.slab(zr(cursor, w0, outer), FLOOR_Y + WY0, FLOOR_Y + WY1, white, 0, 0, FLAT);
        // The glass: a lamplit pane set back in the outer face (curtains painted on it from tier 2) and night
        // glass on the room side; a framed opening with a sash bar outside. Thin quads, so seen from above
        // nothing glows: the light shows on the faces and spills onto the ground (the light map).
        const outerFace = left ? r.x0 : r.x1;
        const out = left ? -1 : 1;
        const y0 = FLOOR_Y + WY0;
        const y1 = FLOOR_Y + WY1;
        // Session 53 (owner: "fix the train windows wherever you see them weirdly glitched"): the frame stood 7 cm
        // proud with the glass 3.5 cm back, so from the gameplay camera's height the near side read as loose sticks
        // with a sliver of light. Now the glass sits just inside the face under a slim frame (never sharing a face
        // with the panels round it), and curtains hang as flat drapes over the wall either side under a pelmet.
        glass.paneX(outerFace - out * 0.012, y0, y1, w0, w1, out as 1 | -1, false, fin.curtains ? fin.curtain ?? this.theme.curtain : '#FFFFFF');
        // First person: no night glass on the room side, so the scenery shows through the window.
        if (!FIRST_PERSON) glass.paneX(innerFace - inward * 0.022, y0, y1, w0, w1, inward as 1 | -1, true);
        trim.box(outerFace + out * 0.012, y0 - 0.015, zc, 0.02, 0.03, width + 0.07, white, 0, FLAT);
        trim.box(outerFace + out * 0.011, y1 + 0.013, zc, 0.018, 0.026, width + 0.07, white, 0, FLAT);
        for (const pz of [w0 - 0.012, w1 + 0.012]) trim.box(outerFace + out * 0.01, (y0 + y1) / 2, pz, 0.016, y1 - y0 - 0.002, 0.024, white, 0, FLAT);
        trim.box(outerFace + out * 0.004, y0 + (y1 - y0) * 0.64, zc, 0.006, 0.018, width - 0.004, white, 0, FLAT);
        s.box(innerFace + inward * 0.025, FLOOR_Y + WY0 + 0.012, zc, 0.05, 0.024, width + 0.06, fin.cap, 0, FLAT);
        if (fin.curtains) {
          const curtain = fin.curtain ?? this.theme.curtain;
          for (const side of [-1, 1]) {
            const edge = zc + side * (width / 2);
            // Full drapes from the window's head to below its sill (the walls between rooms are as tall as the
            // outer walls now, so a drape no longer has to clear a knee-high wall).
            const hem = INTERIOR_WALL_HEIGHT >= WY1 ? Math.max(0.06, WY0 - 0.12) : Math.max(WY0 + 0.02, INTERIOR_WALL_HEIGHT + 0.06);
            const head = WY1 + 0.03;
            s.box(innerFace + inward * 0.018, FLOOR_Y + (hem + head) / 2, edge + side * 0.0283, 0.012, head - hem, 0.1267, curtain, 0, { shade: 0.82 });
          }
          s.box(innerFace + inward * 0.024, FLOOR_Y + WY1 + 0.035, zc, 0.02, 0.05, width + 0.1873, curtain, 0, { shade: 0.9 });
        }
        // Lamps between windows: a bare bulb in the old carriage, proper sconces once refurbished.
        const lampEvery = fin.lamps >= 2 ? 2 : 3;
        if (i < count - 1 && i % lampEvery === 0) {
          const pz = zc + slot / 2;
          if (fin.lamps === 0) {
            // Bare bulbs on a flex: plain, not yet shaded.
            s.box(innerFace + inward * 0.02, FLOOR_Y + 0.9, pz, 0.02, 0.1, 0.02, PALETTE.ink, 0, FLAT);
            lamps.sphere(innerFace + inward * 0.05, FLOOR_Y + 0.82, pz, 0.035, PALETTE.lampShade, 0, 1, FLAT);
          } else if (fin.globes) {
            // Two white globes stacked on a brass bracket (the bar's Luxury refit).
            s.box(innerFace + inward * 0.03, FLOOR_Y + 0.62, pz, 0.06, 0.02, 0.025, PALETTE.brass, 0, { ...FLAT, surface: 'brass' });
            s.box(innerFace + inward * 0.062, FLOOR_Y + 0.7, pz, 0.014, 0.16, 0.014, PALETTE.brass, 0, { ...FLAT, surface: 'brass' });
            lamps.sphere(innerFace + inward * 0.062, FLOOR_Y + 0.69, pz, 0.042, '#FFF4DE', 1, 1, FLAT);
            lamps.sphere(innerFace + inward * 0.062, FLOOR_Y + 0.8, pz, 0.036, '#FFF4DE', 1, 1, FLAT);
          } else {
            s.box(innerFace + inward * 0.035, FLOOR_Y + 0.72, pz, 0.07, 0.025, 0.025, fin.lamps >= 3 ? PALETTE.brass : fin.cap, 0, FLAT);
            lamps.cylinder(innerFace + inward * 0.09, FLOOR_Y + 0.78, pz, 0.04, 0.065, 0.09, PALETTE.lampShade, 10, 'y', { shade: 0.9 });
          }
        }
        cursor = w1;
      }
      this.innerFinish(s, zr(cursor, r.z1, inner), FLOOR_Y + WY0, FLOOR_Y + WY1, rail);
      liv.slab(zr(cursor, r.z1, outer), FLOOR_Y + WY0, FLOOR_Y + WY1, white, 0, 0, FLAT);
    }
    // Cap and cornice: the carriage outline you read from above, in the livery.
    liv.slab(rect(r.x0 - (left ? 0.05 : 0), r.z0, r.x1 + (left ? 0 : 0.05), r.z1), FLOOR_Y + h, FLOOR_Y + h + 0.05, white, 0, 0, { shade: 0.92 });
    liv.cylinder(left ? r.x0 - 0.02 : r.x1 + 0.02, FLOOR_Y + h + 0.03, (r.z0 + r.z1) / 2, 0.06, 0.06, len, white, 8, 'z', FLAT);
  }

  /** End wall: interior finish inside (it faces the camera at the front of each car), livery outside. */
  private endWall(s: GeoBuilder, liv: GeoBuilder, trim: GeoBuilder, r: WallBox): void {
    const front = r.z0 < CARRIAGE_LENGTH / 2;
    const inner = front ? rect(r.x0, r.z1 - SKIN, r.x1, r.z1) : rect(r.x0, r.z0, r.x1, r.z0 + SKIN);
    const outer = front ? rect(r.x0, r.z0, r.x1, r.z1 - SKIN) : rect(r.x0, r.z0 + SKIN, r.x1, r.z1);
    const rail = front ? rect(r.x0, inner.z0, r.x1, inner.z1 + 0.01) : rect(r.x0, inner.z0 - 0.01, r.x1, inner.z1);
    const h = r.height;
    const white = '#FFFFFF';
    this.innerFinish(s, inner, FLOOR_Y, FLOOR_Y + h, rail);
    liv.slab(outer, 0.38, FLOOR_Y + h, white, 0, 0, { shade: 0.85 });
    // The stripe stops just short of the gangway opening, so its end never shares a face with the panel's.
    trim.slab(rect(r.x0 + 0.006, outer.z0 - (front ? 0.004 : 0), r.x1 - 0.006, outer.z1 + (front ? 0 : 0.004)), FLOOR_Y + 0.28, FLOOR_Y + 0.32, white, 0, 0, FLAT);
    liv.slab(rect(r.x0, r.z0 - (front ? 0.05 : 0), r.x1, r.z1 + (front ? 0 : 0.05)), FLOOR_Y + h, FLOOR_Y + h + 0.05, white, 0, 0, { shade: 0.92 });
  }

  /**
   * Session 72 (owner: "what is this… weirdly placed"): the key rack behind the desk. It hung on the lake-side wall in
   * the window band, so from the camera it floated over the glass and the curtains. Now it is a low pigeon-hole cabinet
   * standing on the floor against that wall, wholly under the window sill, clear of the skirting and the dado rail, and
   * shallow enough to leave the staff lane behind the desk open: a plinth, a carcass, a top board, two rows of
   * pigeon-holes facing the desk with a key on a brass tag in some of them (gilt edging at the Luxury tier).
   */
  private keyCabinet(s: GeoBuilder): void {
    const back = -INNER + KEY_CABINET.wallGap;
    const front = back + KEY_CABINET.depth;
    const cx = (back + front) / 2;
    const { z0, z1, height, cols } = KEY_CABINET;
    const len = z1 - z0;
    const cz = (z0 + z1) / 2;
    const wood = this.tier >= 3 ? PALETTE.walnutDark : PALETTE.walnut;
    const edge = this.tier >= 3 ? PALETTE.gold : PALETTE.walnutDark;
    s.object('decor:keyrack');
    // Plinth, carcass and a top board with a lip.
    s.box(cx + 0.004, FLOOR_Y + 0.03, cz, KEY_CABINET.depth - 0.012, 0.06, len - 0.03, PALETTE.walnutDark, 0, FLAT);
    s.box(cx, FLOOR_Y + 0.06 + (height - 0.08) / 2, cz, KEY_CABINET.depth, height - 0.08, len, wood, 0, { shade: 0.92, surface: 'varnish' });
    s.box(cx + 0.006, FLOOR_Y + height - 0.01, cz, KEY_CABINET.depth + 0.012, 0.02, len + 0.03, edge, 0, { shade: 1, surface: 'varnish' });
    // Two rows of pigeon-holes on the face toward the desk: dark recesses with a key on a brass tag in some.
    const holeW = (len - 0.06) / cols;
    for (let row = 0; row < 2; row++) {
      const y = FLOOR_Y + 0.11 + row * 0.12;
      for (let col = 0; col < cols; col++) {
        const z = z0 + 0.03 + holeW * (col + 0.5);
        s.box(front + 0.001, y + 0.04, z, 0.004, 0.09, holeW - 0.03, PALETTE.ink, 0, { shade: 0.6 });
        if ((row * 3 + col) % 3 !== 1) {
          s.box(front + 0.005, y + 0.03, z, 0.006, 0.035, 0.022, PALETTE.brass, 0, { shade: 1, surface: 'brass' });
          s.box(front + 0.006, y + 0.06, z, 0.004, 0.025, 0.006, PALETTE.gold, 0, FLAT);
        }
      }
    }
    s.endObject();
  }

  /** A few touches that grow with the tier: a clock and key rack in the lobby, frames and rugs later. */
  private buildDecor(s: GeoBuilder, lamps: GeoBuilder): void {
    const type = this.layout.type;
    const fin = this.finish;
    const frontWallZ = WALL + 0.012;
    const frame = (x: number, y: number, w: number, hgt: number, canvas: string): void => {
      s.object('decor:frame');
      s.box(x, FLOOR_Y + y, frontWallZ, w, hgt, 0.02, PALETTE.gold, 0, FLAT);
      s.box(x, FLOOR_Y + y, frontWallZ + 0.011, w - 0.06, hgt - 0.06, 0.004, canvas, 0, FLAT);
      s.endObject();
    };

    if (type === 'lobby' && this.tier >= 1) {
      // A clock on the front wall, and (once cosy) the pigeon-hole key rack behind the desk.
      s.object('decor:clock');
      s.cylinder(CLOCK_X, FLOOR_Y + 0.74, frontWallZ + 0.01, 0.16, 0.16, 0.03, this.tier >= 3 ? PALETTE.gold : PALETTE.walnut, 18, 'z', FLAT);
      s.cylinder(CLOCK_X, FLOOR_Y + 0.74, frontWallZ + 0.026, 0.13, 0.13, 0.01, PALETTE.linen, 18, 'z', FLAT);
      s.box(CLOCK_X, FLOOR_Y + 0.78, frontWallZ + 0.034, 0.012, 0.08, 0.004, PALETTE.ink, 0, FLAT);
      s.box(CLOCK_X + 0.035, FLOOR_Y + 0.74, frontWallZ + 0.034, 0.07, 0.012, 0.004, PALETTE.ink, 0, FLAT);
      s.endObject();
      if (this.tier >= 2) this.keyCabinet(s);
    }
    // Session 17: no painted queue places. Flat discs over the old boards read as stains, not as a line; the
    // guests waiting in it are the line (and from the Cosy refit the waiting rug frames it).
    if (fin.decor && type !== 'lobby') {
      // Pictures only where nothing already stands against the front wall.
      const wallFree = (x: number, w: number): boolean => !this.layout.props.some((p) => p.rect.z0 < 0.8 && p.rect.x0 < x + w / 2 && p.rect.x1 > x - w / 2);
      if (wallFree(-1.35, 0.44)) frame(-1.35, 0.66, 0.44, 0.32, PALETTE.frameCanvas[this.index % 4]);
      if (wallFree(1.35, 0.44)) frame(1.35, 0.66, 0.44, 0.32, PALETTE.frameCanvas[(this.index + 1) % 4]);
    }

    for (const cabin of this.layout.cabins) {
      const { bed } = cabin;
      if (fin.lamps >= 2) {
        s.box(INNER - 0.035, FLOOR_Y + 0.74, bed.z0 + 0.3, 0.05, 0.025, 0.025, fin.lamps >= 3 ? PALETTE.brass : PALETTE.walnut, 0, FLAT);
        lamps.cylinder(INNER - 0.09, FLOOR_Y + 0.8, bed.z0 + 0.3, 0.035, 0.06, 0.08, PALETTE.lampShade, 10, 'y', { shade: 0.9 });
      }
    }

    for (const bath of this.layout.bathrooms) {
      const sink = this.layout.props.find((p) => p.kind === 'sink' && rectInside(p.rect, bath.room));
      if (sink && this.tier >= 1) {
        const cz = (sink.rect.z0 + sink.rect.z1) / 2;
        // Standing a little proud of the wall: where a window falls behind the sink, the mirror hangs in front of
        // its curtains, never in the same plane.
        s.box(INNER - 0.075, FLOOR_Y + 1.0, cz, 0.03, 0.28, 0.46, this.tier >= 3 ? PALETTE.gold : PALETTE.walnut, 0, FLAT);
        s.box(INNER - 0.095, FLOOR_Y + 1.0, cz, 0.01, 0.22, 0.4, '#DDEEF3', 0, FLAT);
      }
    }
  }

  private *buildRooms(): Generator<void, void, void> {
    for (const cabin of this.layout.cabins) {
      const bed = new GeoBuilder();
      const bedLamps = new GeoBuilder();
      bed.object('bed');
      // Phase 1: the Family Sleeper's beds are bunks.
      buildProp(bed, bedLamps, { kind: 'bed', rect: cabin.bed, variant: this.layout.type === 'familySleeper' ? 'bunk' : undefined }, this.theme, this.tier, this.layout.type, cabin.index);
      const bedGroup = new THREE.Group();
      const centerX = (cabin.bed.x0 + cabin.bed.x1) / 2;
      const centerZ = (cabin.bed.z0 + cabin.bed.z1) / 2;
      const geometry = bed.build();
      geometry.translate(-centerX, -FLOOR_Y, -centerZ);
      shiftObjectBoxes(geometry, -centerX, -FLOOR_Y, -centerZ);
      const mesh = new THREE.Mesh(geometry, MATERIALS.solid);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.layers.enable(STATIC_CASTER_LAYER);
      bedGroup.add(mesh);
      bedGroup.position.set(centerX, FLOOR_Y, centerZ);
      this.group.add(bedGroup);
      this.cabinBeds[cabin.index] = bedGroup;

      yield;
      this.buildMess(cabin);
      yield;
    }

    for (const bath of this.layout.bathrooms) {
      const builder = new GeoBuilder();
      const bathLamps = new GeoBuilder();
      for (const prop of this.layout.props) {
        if ((prop.kind === 'toilet' || prop.kind === 'sink' || prop.kind === 'bathtub' || prop.kind === 'washShelf' || prop.kind === 'cubicle' || prop.kind === 'shower') && rectInside(prop.rect, bath.room)) {
          builder.object(prop.kind === 'washShelf' ? 'prop:washShelf' : `fixture:${prop.kind}`);
          buildProp(builder, bathLamps, prop, this.theme, this.tier, this.layout.type);
        }
      }
      const group = new THREE.Group();
      const mesh = new THREE.Mesh(builder.build(), MATERIALS.solid);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.layers.enable(STATIC_CASTER_LAYER);
      group.add(mesh);
      this.group.add(group);
      this.bathroomFixtures[bath.index] = group;
      yield;
    }
  }



  /**
   * Room doors: two leaves per doorway inside the partition's thickness, so they vanish into the wall when
   * open. They sit a little lower than the wall and wear the carriage's accent, with a frame and a
   * threshold (built into the static mesh), so a doorway reads as one from above even when shut.
   */
  private buildRoomDoors(): void {
    const doors: { kind: 'cabin' | 'bath'; index: number; span: [number, number] }[] = [
      ...this.layout.cabins.map((c) => ({ kind: 'cabin' as const, index: c.index, span: c.door })),
      ...this.layout.bathrooms.map((b) => ({ kind: 'bath' as const, index: b.index, span: b.door })),
    ];
    if (doors.length === 0) return;
    const x = (PARTITION_X0 + PARTITION_X1) / 2;
    const colour = this.tier <= 0 ? '#A48B72' : this.theme.deep;
    const panel = this.tier <= 0 ? '#B79E84' : shadeHex(this.theme.deep, 18);
    const metal = this.doorMetal();
    // One leaf, one metre long from its hinge (z = 0) toward +z; each instance is scaled to its length. Its face
    // is a raised panel, a brass rail along the top and a handle near the free end, a clear centimetre proud of
    // the leaf (flush trims flicker).
    const leaf = new GeoBuilder()
      .box(0, 0, 0.5, LEAF_THICKNESS, LEAF_HEIGHT, 1, colour, 0, { shade: 0.85 })
      .box(0, -0.03, 0.5, LEAF_THICKNESS + 0.02, LEAF_HEIGHT * 0.55, 0.7, panel, 0, FLAT)
      .box(0, LEAF_HEIGHT / 2 + 0.006, 0.5, LEAF_THICKNESS + 0.01, 0.012, 1, metal, 0, FLAT)
      .box(0, 0.06, 0.88, LEAF_THICKNESS + 0.05, 0.05, 0.03, metal, 0, FLAT)
      .build();
    const mesh = new THREE.InstancedMesh(leaf, MATERIALS.solid, doors.length * 2);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.leafMesh = mesh;
    doors.forEach((d, i) => {
      const width = d.span[1] - d.span[0];
      const hinges: [number, number] = [d.span[0] + HINGE_INSET, d.span[1] - HINGE_INSET];
      const leafLength = width / 2 - HINGE_INSET - LEAF_MEET_GAP / 2;
      const door: RoomDoor = { kind: d.kind, index: d.index, x, z: (d.span[0] + d.span[1]) / 2, open: -1, locked: false, width, instance: i * 2, hinges, leafLength };
      this.roomDoors.push(door);
      this.setRoomDoor(door, 0);
    });
    mesh.computeBoundingSphere();
    this.group.add(mesh);
  }

  private doorMetal(): string {
    return this.tier >= 5 ? PALETTE.gold : this.tier >= 2 ? PALETTE.brass : this.tier <= 0 ? PALETTE.iron : '#C9B79C';
  }

  /** Door frames and thresholds, merged into the carriage's static mesh. */
  private buildDoorFrames(s: GeoBuilder): void {
    const x = (PARTITION_X0 + PARTITION_X1) / 2;
    const thick = PARTITION_X1 - PARTITION_X0;
    const spans = [...this.layout.cabins.map((c) => c.door), ...this.layout.bathrooms.map((b) => b.door)];
    for (const span of spans) {
      for (const z of span) s.box(x, FLOOR_Y + (PARTITION_HEIGHT + 0.06) / 2, z, thick + 0.04, PARTITION_HEIGHT + 0.06, 0.06, this.finish.cap, 0, { shade: 0.85 });
      s.box(x, FLOOR_Y + 0.004, (span[0] + span[1]) / 2, thick, 0.008, span[1] - span[0], this.doorMetal(), 0, FLAT);
    }
  }

  private buildDoors(): void {
    const len = DOOR_Z1 - DOOR_Z0;
    const body = new GeoBuilder()
      .box(0, 0, 0, 0.07, 1.05, len, '#FFFFFF', 0, { shade: 0.85 })
      .build();
    const details = new GeoBuilder()
      .box(0.04, 0.2, 0, 0.012, 0.34, len * 0.55, PALETTE.windowDay, 0, FLAT)
      .box(0.045, -0.05, len * 0.3, 0.02, 0.14, 0.03, PALETTE.brass, 0, FLAT)
      .build();
    const steps = new GeoBuilder();
    for (const door of this.layout.doors) {
      const group = new THREE.Group();
      const closedZ = (door.z0 + door.z1) / 2;
      const mesh = new THREE.Mesh(body, this.liveryBody);
      mesh.castShadow = true;
      group.add(mesh, new THREE.Mesh(details, MATERIALS.solid));
      group.position.set(HALF_WIDTH + 0.05, FLOOR_Y + 0.52, closedZ);
      group.userData.closedZ = closedZ;
      this.group.add(group);
      this.doors.push(group as unknown as THREE.Mesh);
      steps.box(HALF_WIDTH + 0.18, FLOOR_Y - 0.03, closedZ, 0.35, 0.05, len, PALETTE.brass, 0, FLAT);
    }
    if (!steps.isEmpty) this.group.add(new THREE.Mesh(steps.build(), MATERIALS.solid));
  }

  private buildStock(): void {
    // Trims stand a clear centimetre proud of what they wrap (flush trims flicker).
    const towelGeo = new GeoBuilder()
      // A folded towel, soft at every edge, its stripe woven across the folded front (it was a box with a band on it).
      .add(softSlab(0.26, 0.09, 0.2, { radius: 0.038, puff: 0.006, wrinkle: 0.004, seed: 2 }), PALETTE.towel, 0, 0, 0, 0, 0, 0, { shade: 0.8, surface: 'fabric', detail: 'wool' })
      .blendLast(PALETTE.towelStripe, (_x, _y, z) => (z > 0.055 && z < 0.085 ? 1 : 0))
      .build();
    const rollGeo = new GeoBuilder().cylinder(0, 0, 0, 0.065, 0.065, 0.12, PALETTE.rollPaper, 12, 'x', { shade: 0.9 }).build();
    const suitcaseGeos = ['#C98A5E', '#5E7FA0', '#D9B45E', '#6E9C86'].map((color) =>
      new GeoBuilder()
        .rounded(0, 0, 0, 0.42, 0.26, 0.3, 0.05, color)
        .box(0, 0.14, 0, 0.14, 0.04, 0.05, PALETTE.ink, 0, FLAT)
        .box(-0.11, 0, 0, 0.03, 0.28, 0.32, PALETTE.creamBand, 0, FLAT)
        .box(0.11, 0, 0, 0.03, 0.28, 0.32, PALETTE.creamBand, 0, FLAT)
        .build(),
    );

    // Each washroom's stock lives on its own open shelf by the door: towels on top, rolls below.
    for (const bath of this.layout.bathrooms) {
      const shelf = this.layout.props.find((p) => p.kind === 'washShelf' && rectInside(p.rect, bath.room));
      if (!shelf) continue;
      const r = shelf.rect;
      const cz = (r.z0 + r.z1) / 2;
      const inner = r.x0 + WASH_SHELF.side;
      const towels: Slot[] = [];
      const rolls: Slot[] = [];
      for (let i = 0; i < 4; i++) {
        towels.push({ x: inner + 0.135 + (i % 2) * 0.27, y: FLOOR_Y + WASH_SHELF.top + 0.045 + Math.floor(i / 2) * 0.09, z: cz });
        rolls.push({ x: inner + 0.07 + i * 0.135, y: FLOOR_Y + WASH_SHELF.middle + 0.065, z: cz });
      }
      this.bathroomTowels[bath.index] = new StockRack(this.group, [towelGeo], towels, false, 'stock:towel');
      this.bathroomRolls[bath.index] = new StockRack(this.group, [rollGeo], rolls, false, 'stock:roll');
    }

    const towelShelf = this.layout.props.find((p) => p.kind === 'shelfTowel');
    const rollShelf = this.layout.props.find((p) => p.kind === 'shelfRoll');
    if (towelShelf) this.shelfTowels = new StockRack(this.group, [towelGeo], this.shelfSlots(towelShelf.rect, 16, -1), false, 'stock:shelfTowel');
    if (rollShelf) this.shelfRolls = new StockRack(this.group, [rollGeo], this.shelfSlots(rollShelf.rect, 16, 1), false, 'stock:shelfRoll');

    this.suitcaseGeos = suitcaseGeos;
    this.buildRack();
    this.buildLuggage();
  }

  /** Stock positions on a stepped supply stand: the low step (by the aisle) fills first. */
  private shelfSlots(r: Rect, count: number, wallSide: number): Slot[] {
    const slots: Slot[] = [];
    const perStep = count / 2;
    const quarter = (r.x1 - r.x0) / 4;
    const cx = (r.x0 + r.x1) / 2;
    for (let i = 0; i < count; i++) {
      const high = i >= perStep;
      const col = i % perStep;
      slots.push({
        x: cx + (high ? wallSide : -wallSide) * quarter,
        y: FLOOR_Y + (high ? SHELF_HIGH : SHELF_LOW) + SHELF_TOP + 0.06,
        z: r.z0 + 0.35 + (col + 0.5) * ((r.z1 - r.z0 - 0.7) / perStep),
      });
    }
    return slots;
  }
}

const rectInside = (inner: Rect, outer: Rect): boolean => inner.x0 >= outer.x0 - 0.01 && inner.x1 <= outer.x1 + 0.01 && inner.z0 >= outer.z0 - 0.01 && inner.z1 <= outer.z1 + 0.01;

/**
 * Furniture from a footprint, dressed for the carriage's tier: tier 0 is second-hand (iron cots, crates,
 * a dented kettle), tier 1 honest wood, tier 2 upholstered, tier 3 velvet and brass. `lamps` collects
 * shades that glow at night.
 */

/** A television's picture, facing +x (toward the bed and the camera): its centre and size. */
interface ScreenQuad { x: number; y: number; z: number; w: number; h: number }

let tvTexture: THREE.Texture | null = null;
let tvMaterial: THREE.MeshBasicMaterial | null = null;
let tvClock = 0;
/**
 * The rooms' televisions show the cinema's cartoon (the night train past moonlit hills), each on its own copy of the
 * sheet so its frame steps whether or not a film is on. The material is the textured, transparent, untoned one the
 * warm-up compiles (Stage.warmUp), so a television bought compiles nothing.
 */
function tvScreenMaterial(): THREE.MeshBasicMaterial {
  if (tvMaterial) return tvMaterial;
  tvTexture = filmTexture().clone();
  tvTexture.needsUpdate = true;
  tvMaterial = new THREE.MeshBasicMaterial({ map: tvTexture, transparent: true, toneMapped: false });
  return tvMaterial;
}

/** The middle of a film frame, a little wider than tall (the frames are a wide strip), on each screen. */
const TV_FRAME_U0 = 0.33;
const TV_FRAME_U1 = 0.67;
function screenGeometry(screens: ScreenQuad[], pivot: { x: number; z: number }): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (const q of screens) {
    const n = pos.length / 3;
    const x = q.x - pivot.x;
    const y = q.y - FLOOR_Y;
    const z = q.z - pivot.z;
    // Facing +x: the picture's left edge (as seen from +x) is at +z.
    pos.push(x, y - q.h / 2, z + q.w / 2, x, y - q.h / 2, z - q.w / 2, x, y + q.h / 2, z - q.w / 2, x, y + q.h / 2, z + q.w / 2);
    uv.push(TV_FRAME_U0, 0, TV_FRAME_U1, 0, TV_FRAME_U1, 1, TV_FRAME_U0, 1);
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/**
 * Cabin comforts, clustered at the head of the bed where the camera sees them (owner, after the final audit: "added
 * to every room but aren't noticed when bought", so each is its real thing at a size that reads): a nightstand with a
 * lit table lamp (its pleated shade glowing), a vase of roses, a television with a picture on its screen, and a
 * minibar on a wall shelf, lit inside, its bottles and treats seen through its door. `emit` says which comforts this
 * group draws (the one just bought pops in on its own); the nightstand belongs to whichever of the lamp and the
 * flowers was there first.
 */
function buildCabinComforts(b: GeoBuilder, glow: GeoBuilder, cabin: CabinLayout, keys: readonly ComfortKey[], _theme: CarriageTheme, tier: number, emit: (k: ComfortKey) => boolean = () => true, fresh?: ComfortKey, screens: ScreenQuad[] = []): void {
  const y = FLOOR_Y;
  const wallZ = cabin.room.z0;
  const wood = tier >= 2 ? PALETTE.walnut : '#A98D6F';
  const nx1 = cabin.bed.x0 - 0.04;
  const nx0 = nx1 - 0.28;
  const nz0 = wallZ + 0.04;
  const nz1 = nz0 + 0.3;
  const ncx = (nx0 + nx1) / 2;
  const hasLamp = keys.includes('lamp');
  const hasFlowers = keys.includes('flowers');
  const standOwner: ComfortKey = hasLamp && hasFlowers ? (fresh === 'lamp' ? 'flowers' : 'lamp') : hasLamp ? 'lamp' : 'flowers';
  if ((hasLamp || hasFlowers) && emit(standOwner)) {
    b.object('comfort:nightstand');
    // Session 51: Quaternius's nightstand on tapered legs, a drawer with a brass pull, fitted to the spot.
    const e = modelEntry('nightstand');
    b.model('nightstand', ncx, y, (nz0 + nz1) / 2, Math.PI, (nx1 - nx0) / (e.max[0] - e.min[0]), 0.45 / (e.max[1] - e.min[1]), (nz1 - nz0) / (e.max[2] - e.min[2]), { recolor: [key('wood', wood), key('cover', PALETTE.brass)], surface: 'varnish' });
  }
  if (hasLamp && emit('lamp')) {
    b.object('comfort:lamp');
    glow.object('comfort:lamp~glow');
    // Back corner, the vase in the front one: they never touch. A turned brass foot and stem, and a pleated drum shade
    // that glows warm, a finial on top: the lamp is on.
    const lx = nx0 + 0.08;
    const lz = nz0 + 0.08;
    const top = y + 0.45;
    const metal = tier >= 3 ? PALETTE.gold : PALETTE.brass;
    b.cylinder(lx, top + 0.012, lz, 0.045, 0.052, 0.024, metal, 14, 'y', { surface: 'brass' });
    b.sphere(lx, top + 0.05, lz, 0.026, metal, 1, 1, { surface: 'brass' });
    b.cylinder(lx, top + 0.12, lz, 0.009, 0.011, 0.14, metal, 8, 'y', { surface: 'brass' });
    glow.add(new THREE.CylinderGeometry(0.052, 0.075, 0.12, 16), PALETTE.lampShade, lx, top + 0.24, lz, 0, 0, 0, { shade: 0.95, pattern: PATTERN.wallpaper, color2: shadeHex(PALETTE.lampShade, -8), scale: 0.02 });
    b.add(new THREE.TorusGeometry(0.075, 0.004, 4, 20), metal, lx, top + 0.18, lz, Math.PI / 2, 0, 0, { surface: 'brass' });
    b.sphere(lx, top + 0.315, lz, 0.011, metal, 1, 1, { surface: 'brass' });
    b.endObject();
    glow.endObject();
  }
  if (hasFlowers && emit('flowers')) {
    b.object('comfort:flowers');
    // Roses (the Honeymoon Suites' comfort): a cut-glass vase of red roses, their leaves between them, and a couple of
    // petals fallen on the nightstand.
    const vx = nx1 - 0.065;
    const vz = nz1 - 0.065;
    const top = y + 0.45;
    b.cylinder(vx, top + 0.08, vz, 0.044, 0.032, 0.16, '#DCEBF0', 12, 'y', { shade: 1, surface: 'glass' });
    // Eleven roses in two rings and one on top, tight round the vase (the lamp stands in the back corner).
    const blooms: [number, number, number][] = [[0, 0.235, 0]];
    for (let i = 0; i < 6; i++) blooms.push([Math.cos(i * 1.047) * 0.034, 0.205, Math.sin(i * 1.047) * 0.034]);
    for (let i = 0; i < 4; i++) blooms.push([Math.cos(i * 1.571 + 0.78) * 0.018, 0.225, Math.sin(i * 1.571 + 0.78) * 0.018]);
    blooms.forEach(([dx, dy, dz], i) => {
      b.sphere(vx + dx, top + dy, vz + dz, 0.027, i % 3 === 0 ? '#B01E35' : '#C8283F', 1, 0.85, { shade: 0.95, surface: 'velvet' });
      b.sphere(vx + dx, top + dy + 0.014, vz + dz, 0.013, '#7E1426', 1, 0.7, FLAT);
    });
    for (const [dx, dz] of [[0.05, -0.012], [-0.03, 0.03], [0.012, 0.046]]) b.add(new THREE.SphereGeometry(0.024, 8, 5).scale(1, 0.25, 0.5), '#4E7A43', vx + dx, top + 0.175, vz + dz, 0, Math.atan2(dz, dx), 0.5, { shade: 0.9, surface: 'foliage' });
    for (const [dx, dz] of [[-0.085, 0.035], [-0.05, 0.05]]) b.add(new THREE.SphereGeometry(0.016, 8, 4).scale(1, 0.18, 0.7), '#C8283F', vx + dx, top + 0.005, vz + dz, 0, dx * 20, 0, FLAT);
    b.endObject();
  }
  // A little picture above, on the wall between the door and the bed (the television stands there once bought).
  if (hasFlowers && !keys.includes('tv') && emit('flowers')) {
    b.object('comfort:picture');
    const fx = cabin.room.x0 + 0.24;
    b.box(fx, y + PICTURE_Y, wallZ + 0.012, 0.3, 0.2, 0.02, PALETTE.gold, 0, FLAT);
    b.box(fx, y + PICTURE_Y, wallZ + 0.026, 0.24, 0.14, 0.004, PALETTE.frameCanvas[cabin.index % 4], 0, FLAT);
    b.endObject();
  }
  if (keys.includes('tv') && emit('tv')) {
    // Session 38: a little television on a low cabinet in the corner by the corridor wall, before the door, its screen
    // turned toward the bed (and the camera). Now a walnut set on tapered legs with a cream bezel round a lit screen
    // playing a cartoon, a speaker grille and dials beside it, and rabbit-ear aerials.
    const tx0 = cabin.room.x0 + 0.03;
    const tz0 = wallZ + 0.05;
    const tz1 = Math.min(cabin.door[0] - 0.08, tz0 + 0.46);
    if (tz1 - tz0 > 0.3) {
      const tzc = (tz0 + tz1) / 2;
      const len = tz1 - tz0;
      b.object('comfort:tv');
      b.slab(rect(tx0, tz0, tx0 + 0.3, tz1), y, y + 0.32, wood, 0, 0, { shade: 0.8 });
      b.slab(rect(tx0, tz0, tx0 + 0.3, tz1), y + 0.32, y + 0.34, PALETTE.walnutDark, 0, -0.01, FLAT);
      const set = tier >= 3 ? PALETTE.walnutDark : '#8C5E3C';
      const sw = Math.min(0.4, len - 0.04);
      const sh = 0.28;
      const sx = tx0 + 0.15;
      const sy = y + 0.34 + sh / 2 + 0.005;
      b.rounded(sx, sy, tzc, 0.24, sh, sw, 0.035, set, { shade: 0.85, surface: 'varnish' });
      const face = sx + 0.12;
      // The bezel and the screen (on the room side), the grille and two dials beside it.
      const screenW = sw * 0.62;
      const screenZ = tzc + sw * 0.13;
      b.rounded(face + 0.004, sy + 0.005, screenZ, 0.012, 0.2, screenW + 0.04, 0.02, '#EDE4D0', { shade: 1, surface: 'varnish' });
      screens.push({ x: face + 0.014, y: sy + 0.005, z: screenZ, w: screenW, h: 0.16 });
      const gz = tzc - sw / 2 + (sw - screenW - 0.04) / 2 - 0.005;
      b.box(face + 0.003, sy + 0.04, gz, 0.008, 0.12, 0.06, '#C9B48A', 0, { shade: 1, pattern: PATTERN.stripesZ, color2: '#9C8560', scale: 0.012 });
      for (const dy of [-0.06, -0.1]) b.cylinder(face + 0.01, sy + dy, gz, 0.016, 0.016, 0.014, PALETTE.brass, 10, 'x', { surface: 'brass' });
      for (const lean of [-0.42, 0.42]) b.add(new THREE.CylinderGeometry(0.0035, 0.0035, 0.22, 4).rotateX(lean), PALETTE.chrome, sx - 0.02, sy + sh / 2 + 0.1, tzc + lean * 0.11, 0, 0, 0, { shade: 1, surface: 'steel' });
      b.sphere(sx - 0.02, sy + sh / 2 + 0.01, tzc, 0.022, PALETTE.brass, 1, 0.5, { surface: 'brass' });
      b.endObject();
    }
  }
  if (keys.includes('minibar') && emit('minibar')) {
    // Fix list 4.6: a minibar on a wall shelf beside the picture (where the wireless stood). Now a little cabinet lit
    // inside, open at the front behind a brass rim so its shelf shows: a bottle of fizz, a cola, a chocolate bar, crisps.
    const rx = (cabin.room.x0 + 0.42 + nx0) / 2 + 0.04;
    b.object('comfort:minibar');
    glow.object('comfort:minibar~glow');
    const sy = y + RADIO_SHELF_Y;
    const body = tier >= 3 ? PALETTE.walnut : '#B5835A';
    const metal = tier >= 3 ? PALETTE.gold : PALETTE.brass;
    b.box(rx, sy, wallZ + 0.085, 0.34, 0.02, 0.17, PALETTE.walnutDark, 0, FLAT);
    // The cabinet: back, sides, top and a base, open at the front.
    const cz0 = wallZ + 0.012;
    const depth = 0.14;
    const W = 0.29;
    const H = 0.21;
    b.box(rx, sy + 0.01 + H / 2, cz0 + 0.008, W, H, 0.016, body, 0, { shade: 0.85 });
    for (const s of [-1, 1]) b.box(rx + s * (W / 2 - 0.008), sy + 0.01 + H / 2, cz0 + depth / 2, 0.016, H, depth, body, 0, { shade: 0.85, surface: 'varnish' });
    b.box(rx, sy + 0.01 + H - 0.008, cz0 + depth / 2, W, 0.016, depth, body, 0, { shade: 0.9, surface: 'varnish' });
    b.box(rx, sy + 0.018, cz0 + depth / 2, W, 0.016, depth, body, 0, { shade: 0.85, surface: 'varnish' });
    glow.box(rx, sy + 0.01 + H / 2, cz0 + 0.018, W - 0.04, H - 0.04, 0.004, '#FFF1D0', 0, FLAT);
    b.box(rx, sy + 0.115, cz0 + depth / 2, W - 0.03, 0.008, depth - 0.02, '#DCEBF0', 0, { shade: 1, surface: 'glass' });
    // Below the shelf: a bottle of fizz and a cola; above it: a chocolate bar and crisps.
    b.cylinder(rx - 0.09, sy + 0.065, cz0 + 0.07, 0.018, 0.018, 0.075, '#3F7F5A', 10, 'y', { shade: 1, surface: 'glass' });
    b.cylinder(rx - 0.09, sy + 0.108, cz0 + 0.07, 0.007, 0.014, 0.02, PALETTE.gold, 8, 'y', { surface: 'brass' });
    b.cylinder(rx - 0.04, sy + 0.06, cz0 + 0.07, 0.016, 0.016, 0.065, '#B3202E', 10, 'y', { shade: 1, surface: 'glass' });
    b.box(rx + 0.04, sy + 0.05, cz0 + 0.07, 0.07, 0.05, 0.03, '#2F6FB0', 0, FLAT);
    b.box(rx - 0.06, sy + 0.14, cz0 + 0.07, 0.08, 0.035, 0.02, '#6B4128', 0, FLAT);
    b.box(rx - 0.06, sy + 0.14, cz0 + 0.081, 0.05, 0.02, 0.004, '#F6D04D', 0, FLAT);
    b.box(rx + 0.05, sy + 0.15, cz0 + 0.07, 0.07, 0.055, 0.03, '#FFD35C', 0, FLAT);
    // A brass rim round the opening.
    const fz = cz0 + depth + 0.004;
    for (const dy of [0.018, H + 0.002]) b.box(rx, sy + dy, fz, W + 0.01, 0.012, 0.008, metal, 0, { surface: 'brass' });
    for (const s of [-1, 1]) b.box(rx + s * (W / 2), sy + 0.01 + H / 2, fz, 0.012, H, 0.008, metal, 0, { surface: 'brass' });
    b.endObject();
    glow.endObject();
  }
}

/**
 * Washroom comforts (session 30, owner: "upgrades like Soap… should have some sort of visible visual"): each reads from
 * the gameplay camera. Soaps: a fluffy bath mat in the room's colour by the basin (or the tub), a soap tray of
 * coloured bars with a pump bottle, and a little lit candle and a sprig in a glass on the counter or the tub's rim.
 * Towel Rails: a polished ladder rail standing against the front wall with two thick towels folded over it, and a
 * stack of rolled towels on its foot. `emit` says which of the two this group draws.
 */
function buildBathComforts(b: GeoBuilder, glow: GeoBuilder, room: Rect, fixtures: PropDef[], keys: readonly ComfortKey[], theme: CarriageTheme, tier: number, emit: (k: ComfortKey) => boolean = () => true): void {
  const y = FLOOR_Y;
  if (keys.includes('soap') && emit('soap')) {
    for (const f of fixtures) {
      const r = f.rect;
      const tub = f.kind !== 'sink';
      b.object(`comfort:soapmat@${f.kind}`);
      // The mat lies on the floor in front of the fixture (toward the corridor, −x), clear of the door and the pads.
      const mx1 = r.x0 - 0.04;
      const mx0 = mx1 - 0.5;
      const mz0 = tub ? r.z0 + 0.15 : r.z0 - 0.08;
      const mz1 = tub ? r.z1 - 0.15 : r.z1 + 0.08;
      b.rounded((mx0 + mx1) / 2, y + 0.012, (mz0 + mz1) / 2, mx1 - mx0, 0.016, mz1 - mz0, 0.08, '#FBF6EE', FLAT);
      b.rounded((mx0 + mx1) / 2, y + 0.024, (mz0 + mz1) / 2, mx1 - mx0 - 0.07, 0.01, mz1 - mz0 - 0.07, 0.06, theme.blanket, { shade: 1, surface: 'fabric' });
      b.endObject();
      b.object(`comfort:soap@${f.kind}`);
      glow.object(`comfort:soap@${f.kind}~glow`);
      // In the shower the soaps go on its corner shelf (session 53).
      const shower = f.kind === 'shower';
      const top = shower ? y + SHOWER.shelf : tub ? y + 0.5 : y + 0.79;
      const sx = shower ? r.x1 - 0.08 : tub ? r.x1 - 0.06 : r.x1 - 0.1;
      const sz = shower ? r.z0 + 0.42 : tub ? r.z0 + 0.2 : r.z0 + 0.12;
      // A wooden tray of three coloured bars and a tall pump bottle.
      b.rounded(sx, top + 0.008, sz + 0.07, 0.09, 0.016, 0.2, 0.02, '#B5835A', { shade: 0.9, surface: 'wood' });
      ['#F2A7B5', '#AFCBA7', '#F4D58A'].forEach((c, i) => b.rounded(sx, top + 0.03, sz + 0.01 + i * 0.06, 0.07, 0.028, 0.05, 0.012, c, FLAT));
      b.cylinder(sx, top + 0.075, sz - 0.07, 0.03, 0.03, 0.15, '#F2A7B5', 12, 'y', { shade: 0.9, surface: 'ceramic' });
      b.cylinder(sx, top + 0.165, sz - 0.07, 0.008, 0.008, 0.03, PALETTE.brass, 6, 'y');
      // A lit candle in a little glass, and a sprig of lavender in a bud vase (not in the shower).
      if (tub && !shower) {
        b.cylinder(sx, top + 0.03, sz + 0.24, 0.026, 0.024, 0.06, '#E9DFC8', 12, 'y', { shade: 1, surface: 'glass' });
        glow.cylinder(sx, top + 0.068, sz + 0.24, 0.006, 0.004, 0.018, '#FFD08A', 6, 'y', FLAT);
        b.cylinder(sx, top + 0.04, sz - 0.15, 0.014, 0.016, 0.08, '#DCEBF0', 10, 'y', { shade: 1, surface: 'glass' });
        for (const [dx, dz] of [[0.01, 0.005], [-0.008, -0.006], [0.0, 0.012]]) b.cylinder(sx + dx, top + 0.12, sz - 0.15 + dz, 0.006, 0.004, 0.08, '#8E7BC2', 6, 'y', FLAT);
      }
      b.endObject();
      glow.endObject();
    }
  }
  if (keys.includes('rail') && emit('rail')) {
    b.object('comfort:rail');
    // Standing against the front wall between the stock shelf and the toilet.
    const x0 = 0.24;
    const x1 = 0.78;
    const z = room.z0 + 0.1;
    const metal = tier >= 3 ? PALETTE.gold : PALETTE.brass;
    for (const px of [x0, x1]) b.cylinder(px, y + 0.4, z, 0.018, 0.018, 0.8, metal, 8, 'y', { surface: 'brass' });
    for (const py of [0.2, 0.38, 0.56, 0.74]) b.cylinder((x0 + x1) / 2, y + py, z, 0.013, 0.013, x1 - x0, metal, 6, 'x', { surface: 'brass' });
    for (const px of [x0, x1]) b.cylinder(px, y + 0.012, z, 0.04, 0.04, 0.024, metal, 10, 'y', { surface: 'brass' });
    for (const px of [x0, x1]) b.sphere(px, y + 0.81, z, 0.024, metal, 1, 1, { surface: 'brass' });
    // Two thick towels folded over the bars, each with a stripe, and rolled towels stacked on the foot.
    // Owner (4 Dec: "too stiff"): each towel hangs over its bar as one soft cloth (up the back, round the bar, down the
    // front) with folds down its length and a woven stripe near the hem.
    const t1 = (x0 + x1) / 2 - 0.12;
    b.add(hangingTowel(0.23, 0.3, { gap: 0.028, thickness: 0.014, fold: 0.004, seed: 1 }), theme.blanket, t1, y + 0.74, z, 0, 0, 0, { shade: 0.95, surface: 'fabric', detail: 'wool' })
      .blendLast(PALETTE.towelStripe, (_x, py) => (Math.abs(py - (y + 0.52)) < 0.018 ? 1 : 0));
    const t2 = (x0 + x1) / 2 + 0.13;
    b.add(hangingTowel(0.21, 0.24, { gap: 0.028, thickness: 0.014, fold: 0.004, seed: 4 }), '#FBF6EE', t2, y + 0.56, z, 0, 0, 0, { shade: 0.95, surface: 'fabric', detail: 'wool' })
      .blendLast(theme.blanket, (_x, py) => (Math.abs(py - (y + 0.38)) < 0.016 ? 1 : 0));
    for (let i = 0; i < 3; i++) b.add(rolledTowel(0.12, 0.04, i), i === 1 ? theme.blanket : '#FBF6EE', (x0 + x1) / 2 - 0.1 + i * 0.1, y + 0.08 + (i === 1 ? 0.07 : 0), z + 0.02, 0, Math.PI / 2, 0, { shade: 0.95, surface: 'fabric', detail: 'wool' });
    b.endObject();
  }
}

/**
 * The lobby's luggage rack by its upgrades (session 26): short, with an old steamer trunk standing in the rest of its
 * place along the wall; then long; then long in polished walnut and brass with a brass rail along its front. Two boards
 * at every level (the bags go on both once it is long), so it never grows taller and never hides the floor beside it.
 */
/**
 * The morning papers, folded and stacked (session 28): three on top of one another, a little askew, the top one with
 * its headline and photo. 0.2 m across and 0.27 m long, standing on `y`.
 */
function newspaperStack(b: GeoBuilder, x: number, y: number, z: number): void {
  const offsets = [[0, 0], [0.012, -0.008], [-0.006, 0.01]];
  offsets.forEach(([dx, dz], i) => b.box(x + dx, y + 0.012 + i * 0.023, z + dz, 0.2, 0.022, 0.27, '#F3EEE2', 0, { shade: 0.95 }));
  const top = y + 0.012 + 2 * 0.023 + 0.011;
  const [tx, tz] = offsets[2];
  // The print stands 4 mm proud of the paper (closer than 3 mm the two faces would flicker at a distance).
  b.box(x + tx, top + 0.002, z + tz - 0.08, 0.17, 0.004, 0.035, '#2B2230', 0, { shade: 1 });
  b.box(x + tx - 0.04, top + 0.002, z + tz + 0.04, 0.07, 0.004, 0.09, '#9DB8CF', 0, { shade: 1 });
}

/**
 * The reception desk's bell and register (session 51b): a domed bell on a round base with its striker, and a bound
 * ledger with cream page edges, a ribbon and a pen beside it; tin and a scuffed exercise book at first, then brass and
 * leather, and from Business a gilt bell and a green morocco register with a fountain pen.
 */
function deskThings(b: GeoBuilder, cx: number, top: number, z0: number, cz: number, tier: number): void {
  const bell = tier <= 0 ? PALETTE.iron : tier >= 3 ? PALETTE.gold : PALETTE.brass;
  const bx = cx + 0.11;
  const bz = z0 + 0.3;
  b.cylinder(bx, top + 0.012, bz, 0.07, 0.075, 0.024, tier <= 0 ? '#5A5048' : PALETTE.walnutDark, 18, 'y', { surface: 'varnish' });
  b.add(new THREE.SphereGeometry(0.058, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), bell, bx, top + 0.024, bz, 0, 0, 0, { surface: tier <= 0 ? 'steel' : 'brass', shade: 0.9 });
  b.cylinder(bx, top + 0.09, bz, 0.008, 0.008, 0.02, bell, 8, 'y', { surface: 'brass' });
  b.sphere(bx, top + 0.103, bz, 0.013, bell, 1, 0.9);
  // The ledger: a cover a little bigger than its pages, the page block's cream edges showing, a ribbon out of the end.
  const lx = cx - 0.05;
  const lz = cz + 0.21;
  const cover = tier <= 0 ? '#8C7A5E' : tier >= 3 ? '#2F5A46' : '#7A2E2A';
  b.box(lx, top + 0.006, lz, 0.27, 0.012, 0.37, cover, 0.08, { surface: 'leather', shade: 0.85 });
  b.box(lx + 0.004, top + 0.024, lz, 0.25, 0.024, 0.35, '#F1E8D4', 0.08, { shade: 0.95 });
  b.box(lx, top + 0.042, lz, 0.27, 0.012, 0.37, cover, 0.08, { surface: 'leather', shade: 0.85 });
  if (tier >= 1) b.box(lx + 0.06, top + 0.0515, lz, 0.03, 0.005, 0.36, PALETTE.gold, 0.08, { surface: 'brass' });
  b.box(lx - 0.06, top + 0.02, lz + 0.2, 0.02, 0.004, 0.06, '#B8323A', 0.08, FLAT);
  b.cylinder(lx + 0.17, top + 0.008, lz + 0.02, 0.008, 0.008, 0.15, tier >= 3 ? '#1E2A24' : '#2B2230', 8, 'z', { surface: 'varnish' });
  b.cylinder(lx + 0.17, top + 0.008, lz + 0.1, 0.0085, 0.0085, 0.02, tier >= 1 ? PALETTE.gold : '#9A9A9A', 8, 'z', { surface: 'brass' });
}

/** Fits a model to a height, centred on (x, z), standing on y. */
function fitModel(b: GeoBuilder, id: Parameters<GeoBuilder['model']>[0], x: number, y: number, z: number, height: number, rotY = 0, recolor: ReturnType<typeof key>[] = [], surface: PartStyle['surface'] = 'ceramic'): void {
  const e = modelEntry(id);
  const sc = height / (e.max[1] - e.min[1]);
  b.model(id, x, y, z, rotY, sc, sc, sc, { recolor, surface, shade: 0.92 });
}

/**
 * The lobby's tea counter top (session 51b, owner: "the kettle and the sandwiches… on top of these tables… not utilizing
 * new elements… and the upgrades that come with it"), from the Tiny Treats models, by tier: a kettle, a plate of
 * sandwiches and the papers on the crate; then a kettle, a stack of mugs and a sandwich; then a teapot with china cups,
 * a sugar bowl and the milk; from Business a thermos urn, a jar of biscuits and sandwiches on a stand. The papers are
 * always there, where they are picked up.
 */
function counterThings(b: GeoBuilder, cx: number, top: number, cz: number, tier: number): void {
  newspaperStack(b, cx - 0.32, top, cz);
  if (TROPICAL) {
    cz += 0.05;
    // The Riviera (owner: "the place where we pick smoothie from still is using old assets, teapot etc"): a juice bar
    // top (art/blender/riviera_kit2.py): a blender and a fruit bowl when run down, then a three-flavour juice dispenser,
    // a row of smoothie cups and the fruit; at Tiki Paradise coconut drinks and a hibiscus too.
    if (tier <= 1) {
      fitModel(b, 'blender', cx, top, cz - 0.05, 0.3, 0, [], 'glass');
      fitModel(b, 'fruit_bowl', cx + 0.24, top, cz + 0.14, 0.16, 0, [], 'matte');
      if (tier >= 1) fitModel(b, 'cup_row', cx + 0.2, top, cz - 0.16, 0.14, Math.PI / 2, [], 'glass');
    } else {
      fitModel(b, 'juice_dispenser', cx + 0.02, top, cz - 0.02, 0.34, Math.PI / 2, [], 'glass');
      fitModel(b, 'cup_row', cx + 0.25, top, cz - 0.14, 0.15, Math.PI / 2, [], 'glass');
      fitModel(b, 'fruit_bowl', cx + 0.26, top, cz + 0.18, 0.17, 0, [], 'matte');
      if (tier >= 3) {
        fitModel(b, 'coconut_drink', cx - 0.15, top, cz + 0.27, 0.16, 0, [], 'matte');
        fitModel(b, 'hibiscus', cx - 0.12, top, cz - 0.2, 0.05, 0, [], 'fabric');
      }
    }
    return;
  }
  if (tier <= 1) {
    fitModel(b, 'kettle', cx, top, cz, 0.26, Math.PI / 2, tier <= 0 ? [key('ttLight', '#9AA3A8')] : [], 'ceramic');
    fitModel(b, 'plate', cx + 0.25, top, cz - 0.13, 0.02);
    fitModel(b, 'sandwich', cx + 0.25, top + 0.018, cz - 0.13, 0.06, 0.4, [], 'matte');
    if (tier >= 1) fitModel(b, 'mug_stack', cx + 0.19, top, cz + 0.17, 0.17, Math.PI / 2);
  } else {
    const grand = tier >= 3;
    if (grand) fitModel(b, 'thermos', cx, top, cz, 0.32, Math.PI / 2, [key('ttBlue', PALETTE.brass)], 'varnish');
    else fitModel(b, 'teapot', cx, top, cz, 0.22, Math.PI / 2);
    if (grand) {
      fitModel(b, 'cake_stand', cx + 0.26, top, cz - 0.05, 0.2);
      fitModel(b, 'cookie_jar', cx - 0.08, top, cz + 0.22, 0.17);
    } else {
      fitModel(b, 'plate', cx + 0.25, top, cz - 0.13, 0.02);
      fitModel(b, 'sandwich', cx + 0.25, top + 0.018, cz - 0.13, 0.06, 0.4, [], 'matte');
    }
    for (const dz of [0.09, 0.23]) fitModel(b, 'mug', cx + 0.17, top, cz + dz, 0.08, Math.PI / 2);
    fitModel(b, 'bowl', cx + 0.31, top, cz + 0.16, 0.05);
    if (!grand) fitModel(b, 'milk', cx + 0.08, top, cz + 0.26, 0.12, Math.PI / 2);
  }
}

export function buildLobbyRack(b: GeoBuilder, r: Rect, tier: number, level: number): void {
  const y = FLOOR_Y;
  const end = level >= 1 ? r.z1 : RACK_SHORT_Z1;
  const frame = rect(r.x0, r.z0, r.x1, end);
  const grand = level >= 2;
  const metal = grand || tier >= 2 ? PALETTE.brass : PALETTE.iron;
  const board = grand ? PALETTE.walnut : tier <= 0 ? '#A98D6F' : PALETTE.oak;
  b.object('prop:rack');
  for (const top of [0.3, 0.72]) b.slab(frame, y + top - 0.03, y + top, board, 0, 0.02, FLAT);
  // Posts at the corners, and a middle pair once the rack is long enough to sag without them.
  const postsZ = level >= 1 ? [frame.z0 + 0.05, (frame.z0 + frame.z1) / 2, frame.z1 - 0.05] : [frame.z0 + 0.05, frame.z1 - 0.05];
  for (const px of [frame.x0 + 0.05, frame.x1 - 0.05]) for (const pz of postsZ) b.box(px, y + 0.42, pz, 0.045, 0.84, 0.045, metal, 0, { shade: 0.85 });
  if (grand) {
    // A brass rail along the front (the aisle side) and a small brass plate at its head.
    b.box(frame.x0 + 0.05, y + 0.84, (frame.z0 + frame.z1) / 2, 0.035, 0.035, frame.z1 - frame.z0 - 0.06, PALETTE.brass, 0, { shade: 0.9 });
    b.box(frame.x0 + 0.05, y + 0.56, frame.z0 + 0.12, 0.02, 0.1, 0.16, PALETTE.brass, 0, FLAT);
  }
  b.endObject();
  if (level >= 1) return;
  // The old trunk in the rest of the rack's place: battered leather on two straps, its brass corners dulled.
  const z0 = RACK_SHORT_Z1 + 0.12;
  const z1 = r.z1 - 0.06;
  if (z1 - z0 < 0.3) return;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (z0 + z1) / 2;
  const w = Math.min(0.46, r.x1 - r.x0 - 0.1);
  const d = z1 - z0;
  b.object('prop:rackTrunk');
  b.rounded(cx, y + 0.21, cz, w, 0.42, d, 0.04, '#6E4A32', { shade: 0.85 });
  for (const sz of [cz - d * 0.28, cz + d * 0.28]) b.box(cx, y + 0.215, sz, w + 0.012, 0.43, 0.04, '#3E2C22', 0, FLAT);
  b.box(cx, y + 0.425, cz, w * 0.5, 0.02, 0.06, '#A88A52', 0, FLAT);
  b.endObject();
}

/**
 * Session 49: the KayKit furniture (CC0) in place of the code-built beds, sofas and armchairs (one switch, so the old
 * pieces come back if it is turned off).
 */
const MODEL_FURNITURE = true;

/**
 * A KayKit seat (couch or armchair) fitted to a prop's footprint: its back to the wall it faces away from (our props
 * face 'right' with the back at x0, 'left' with it at x1), `height` tall, the upholstery and the cushions recoloured.
 */
export function buildProp(b: GeoBuilder, lamps: GeoBuilder, prop: PropDef, theme: CarriageTheme = CARRIAGE_THEMES.lobby, tier = 1, propCarriage = '', roomIndex?: number): void {
  const r = prop.rect;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const y = FLOOR_Y;
  const wood = tier <= 0 ? '#9C8570' : PALETTE.walnut;
  // The Riviera revamp: the coast furnishes its carriages from the tropical kit (world/TropicalProps.ts).
  if (TROPICAL && buildTropicalProp(b, lamps, prop, theme, tier, propCarriage)) return;
  switch (prop.kind) {
    case 'bed': {
      if (prop.variant === 'bunk') {
        buildProp(b, lamps, { ...prop, variant: undefined }, theme, Math.min(tier, 3));
        buildBunk(b, r, theme, tier);
        break;
      }
      if (tier <= 0) {
        // An iron cot: thin frame on legs, a thin mattress, a grey wool blanket, one flat pillow.
        for (const px of [r.x0 + 0.04, r.x1 - 0.04]) for (const pz of [r.z0 + 0.04, r.z1 - 0.04]) b.box(px, y + 0.14, pz, 0.04, 0.28, 0.04, PALETTE.iron, 0, FLAT);
        b.slab(r, y + 0.26, y + 0.3, PALETTE.iron, 0, 0, FLAT);
        // Session 51: a stained, sagging ticking mattress and a yellowed pillow (it was clean and white).
        b.slab(r, y + 0.3, y + BED_TOP - 0.02, '#A89A7E', 0, 0.04, { shade: 0.92, detail: 'wool' });
        b.cylinder(cx + w * 0.18, y + BED_TOP - 0.018, r.z0 + d * 0.4, Math.min(0.14, w * 0.22), Math.min(0.14, w * 0.22), 0.003, '#9C8B6E', 12, 'y', { shade: 1 });
        b.rounded(cx, y + BED_TOP + 0.02, r.z0 + 0.25, w - 0.3, 0.06, 0.26, 0.05, '#C4B48C', { shade: 0.9 });
        // Session 66 (de-slop T09: "a flat pale-grey mattress… no blanket, pillow shape or fabric folds"): a faded russet
        // wool blanket with soft edges and a turned-down fold at the head end (it was a grey box on a grey mattress).
        // Owner (after De-Slop B: "far too clean"): a moth-eaten, grimy army-surplus blanket, its fold a touch paler.
        // Owner (4 Dec: "too stiff"): soft wool, rumpled, every edge rounded.
        b.add(softSlab(w - 0.06, 0.05, d * 0.64, { radius: 0.022, puff: 0.006, wrinkle: 0.012, seed: roomIndex ?? 0 }), '#6C6152', cx, y + BED_TOP, r.z0 + d * 0.64, 0, 0, 0, { shade: 0.95, surface: 'fabric', detail: 'wool' });
        b.add(softSlab(w - 0.08, 0.028, 0.09, { radius: 0.013, wrinkle: 0.004, seed: 7 }), '#827563', cx, y + BED_TOP + 0.03, r.z0 + d * 0.34, 0, 0, 0, { shade: 0.95, surface: 'fabric', detail: 'wool' });
        b.box(cx, y + 0.5, r.z0 + 0.02, w, 0.04, 0.04, PALETTE.iron, 0, FLAT);
        for (const px of [r.x0 + 0.04, r.x1 - 0.04]) b.box(px, y + 0.38, r.z0 + 0.02, 0.04, 0.3, 0.04, PALETTE.iron, 0, FLAT);
        break;
      }
      if (tier >= 4) {
        buildGrandBed(b, r, theme, tier);
        break;
      }
      if (MODEL_FURNITURE) {
        // Session 49–51: a bed model (Quaternius House since session 51, CC0) fitted to the berth, its mattress where people lie (BED_TOP), its headboard at
        // the room's back wall, the blanket in the class's colour and the frame in our wood.
        const id = w > 1.25 ? 'bed_double' : 'bed_single';
        const e = modelEntry(id);
        // A hair inside the berth, so the frame never shares a face with the wall or its trim.
        const sx = (w - 0.06) / (e.max[0] - e.min[0]);
        const sz = (d - 0.06) / (e.max[2] - e.min[2]);
        const sy = (BED_TOP + 0.031) / e.top;
        b.model(id, cx, y, cz, e.tall > 0 ? Math.PI : 0, sx, sy, sz, {
          recolor: [
            // Session 50–51: a blanket deep enough to read against the floor, the turned-down top in the class's
            // lighter colour, and a dark frame round it (Quaternius's bed since session 51).
            key('blanket', roomBedding(theme.deep, roomIndex ?? 0)),
            key('cushion', roomBedding(theme.blanket, roomIndex ?? 0)),
            key('wood', tier >= 3 ? PALETTE.walnutDark : tier === 2 ? PALETTE.walnut : '#3E3A38'),
          ],
          surface: 'fabric',
        });
        if (tier >= 3) b.box(cx, y + BED_TOP + 0.04, r.z1 - 0.1, w - 0.02, 0.012, 0.05, PALETTE.gold, 0, FLAT);
        break;
      }
      b.slab(r, y, y + 0.24, wood, 0, 0, { shade: 0.75 });
      b.rounded(cx, y + 0.31, cz + 0.02, w - 0.06, BED_TOP - 0.24, d - 0.08, 0.06, PALETTE.mattress, { shade: 0.92 });
      const pillows = tier >= 2 ? [-1, 1] : [0];
      for (const side of pillows) b.rounded(cx + side * (w / 4 - 0.02), y + BED_TOP + 0.03, r.z0 + 0.27, tier >= 2 ? w / 2 - 0.1 : w - 0.3, 0.08, 0.26, 0.06, PALETTE.pillow, { shade: 0.9 });
      const cover = tier >= 3 ? theme.deep : theme.blanket;
      b.rounded(cx, y + BED_TOP - 0.005, r.z0 + d * 0.63, w - 0.02, 0.07, d * 0.68, 0.04, cover, { shade: 0.9 });
      b.box(cx, y + BED_TOP + 0.03, r.z0 + d * 0.3, w - 0.02, 0.012, 0.1, PALETTE.linen, 0, FLAT);
      if (tier >= 3) b.box(cx, y + BED_TOP + 0.031, r.z1 - 0.1, w - 0.02, 0.012, 0.05, PALETTE.gold, 0, FLAT);
      // Headboard: low and plain at tier 1, taller with a rounded rail from tier 2.
      const hb = tier >= 2 ? 0.62 : 0.4;
      b.box(cx, y + hb / 2 + 0.2, r.z0 + 0.04, w, hb, 0.08, wood, 0, { shade: 0.82 });
      if (tier >= 2) b.cylinder(cx, y + hb + 0.2, r.z0 + 0.04, 0.05, 0.05, w - 0.02, PALETTE.walnutDark, 10, 'x', FLAT);
      break;
    }
    case 'desk': {
      if (tier <= 0) {
        // A plain trestle table with a tin bell and a ledger.
        b.slab(r, y + 0.78, y + 0.84, '#A98D6F', 0, 0, FLAT);
        for (const pz of [r.z0 + 0.1, r.z1 - 0.1]) b.box(cx, y + 0.39, pz, w - 0.12, 0.78, 0.06, '#8E7560', 0, { shade: 0.8 });
        deskThings(b, cx, y + 0.84, r.z0, cz, 0);
        break;
      }
      b.slab(r, y, y + 0.88, wood, 0, 0, { shade: 0.7 });
      b.box(r.x1 + 0.006, y + 0.46, cz, 0.012, 0.56, d - 0.24, tier >= 2 ? theme.wallLow : PALETTE.oakMid, 0, { shade: 0.9 });
      b.slab(r, y + 0.88, y + 0.92, PALETTE.walnutDark, 0, -0.03, FLAT);
      if (tier >= 2) b.slab(r, y + 0.921, y + 0.925, '#5F8A6E', 0, 0.06, FLAT);
      deskThings(b, cx, y + (tier >= 2 ? 0.925 : 0.92), r.z0, cz, tier);
      if (tier >= 3) {
        b.cylinder(cx - 0.1, y + 1.02, r.z1 - 0.25, 0.015, 0.05, 0.14, PALETTE.brass, 8);
        lamps.cylinder(cx - 0.1, y + 1.1, r.z1 - 0.25, 0.06, 0.08, 0.07, '#6E9C80', 12, 'y', { shade: 0.9 });
      }
      break;
    }
    case 'urn': {
      if (tier <= 0) {
        // A dented kettle on a crate.
        b.box(cx, y + 0.3, cz, w * 0.8, 0.6, d * 0.8, '#A98D6F', 0, { pattern: PATTERN.stripesZ, color2: '#9C8264', scale: 0.12, shade: 0.8 });
        counterThings(b, cx, y + 0.6, cz, 0);
        break;
      }
      b.slab(r, y, y + 0.72, wood, 0, 0, { shade: 0.7 });
      // Session 28 (owner: "the coffee table in the reception should have newspaper visible so it makes sense when
      // passengers request newspaper"): the morning papers wait on the counter beside the urn, where they are picked up.
      counterThings(b, cx, y + 0.72, cz, tier);
      break;
    }
    case 'linen': {
      if (tier <= 0) {
        b.box(cx, y + 0.3, cz, w, 0.6, d, '#A98D6F', 0, { pattern: PATTERN.stripesZ, color2: '#9C8264', scale: 0.14, shade: 0.8 });
        for (let i = 0; i < 3; i++) b.rounded(cx + (i - 1) * w * 0.3, y + 0.66, cz, w * 0.26, 0.1, d - 0.12, 0.03, i === 1 ? '#EFEAE0' : PALETTE.greyWool, { shade: 0.9 });
        break;
      }
      b.slab(r, y, y + 0.9, wood, 0, 0, { shade: 0.7 });
      const half = w / 2;
      // Session 69 (de-slop T13: "the linen on the cabinet reads as blank slabs"): folded linen, layer on layer in
      // close shades with a fold line down each, a little askew, and each pile tied with a ribbon (the linen icon).
      for (const [pile, px, pw, pd, colors] of [
        [0, r.x0 + half * 0.5, half - 0.12, d - 0.14, [theme.blanket, shadeHex(theme.blanket, 10), theme.blanket, shadeHex(theme.blanket, -8)]],
        [1, r.x0 + half * 1.5, half - 0.16, d - 0.18, [PALETTE.pillow, '#F3EEE4', PALETTE.pillow, '#E9E2D4']],
      ] as const) {
        const layer = LINEN_LAYER;
        let top = y + 0.9;
        for (let i = 0; i < colors.length; i++) {
          const dx = ((i * 7 + pile * 3) % 5 - 2) * 0.006;
          b.rounded(px + dx, top + layer / 2, cz, pw - (i % 2) * 0.012, layer - 0.004, pd - (i % 2) * 0.01, 0.025, colors[i], { shade: 0.9, pattern: PATTERN.stripesX, color2: shadeHex(colors[i], -14), scale: pw / 2 });
          top += layer;
        }
        b.box(px, (y + 0.9 + top) / 2 + 0.003, cz, LINEN_RIBBON, top - y - 0.9 + 0.01, pd + 0.008, pile === 0 ? PALETTE.brass : theme.deep, 0, { shade: 1 });
      }
      break;
    }
    case 'rack':
    case 'luggageRack': {
      const metal = tier >= 2 ? PALETTE.brass : PALETTE.iron;
      for (const level of [0.3, 0.72]) b.slab(r, y + level - 0.03, y + level, tier <= 0 ? '#A98D6F' : PALETTE.oak, 0, 0.02, FLAT);
      for (const px of [r.x0 + 0.05, r.x1 - 0.05]) for (const pz of [r.z0 + 0.05, r.z1 - 0.05]) b.box(px, y + 0.42, pz, 0.045, 0.84, 0.045, metal, 0, { shade: 0.85 });
      break;
    }
    case 'bin':
      b.cylinder(cx, y + 0.26, cz, Math.min(w, d) * 0.44, Math.min(w, d) * 0.38, 0.52, tier <= 0 ? PALETTE.iron : theme.wallLow, 14, 'y', { shade: 0.75 });
      b.cylinder(cx, y + 0.53, cz, Math.min(w, d) * 0.46, Math.min(w, d) * 0.46, 0.03, tier >= 2 ? PALETTE.brass : PALETTE.chrome, 14, 'y', FLAT);
      break;
    case 'plant': {
      // Pot and leaves stay inside the plant's own footprint, so nothing reaches into a wall.
      const half = Math.min(w, d) / 2;
      if (MODEL_FURNITURE && tier >= 1) {
        // Session 51: Tiny Treats' house plants (a snake plant, a trailing pothos, then a monstera), fitted inside.
        const id = tier >= 3 ? 'plant_monstera' : tier === 2 ? 'plant_pothos' : 'plant_snake';
        const e = modelEntry(id);
        const sc = Math.min((half * 2) / Math.max(e.max[0] - e.min[0], e.max[2] - e.min[2]), 0.8 / (e.max[1] - e.min[1]));
        b.model(id, cx, y, cz, 0, sc, sc, sc, { surface: 'foliage', shade: 0.85 });
        break;
      }
      b.cylinder(cx, y + 0.2, cz, half * 0.72, half * 0.55, 0.4, PALETTE.coral, 12, 'y', { shade: 0.78 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        b.add(new THREE.SphereGeometry(half * 0.55, 8, 6).scale(0.3, 0.08, 1), i % 2 ? PALETTE.treeGreen : PALETTE.cypress, cx + Math.sin(a) * half * 0.4, y + 0.62, cz + Math.cos(a) * half * 0.4, 0.5, a, 0, { shade: 0.85 });
      }
      break;
    }
    case 'bureau':
      buildBureau(b, lamps, r, tier, prop.facing === 'rear');
      break;
    case 'washShelf': {
      // An open stand against the wall: side panels and three boards, the stock sits on the top two.
      const wood2 = tier <= 0 ? '#A99A86' : wood;
      const side = WASH_SHELF.side;
      for (const sx of [r.x0 + side / 2, r.x1 - side / 2]) b.box(sx, y + WASH_SHELF.height / 2, cz, side, WASH_SHELF.height, d, wood2, 0, { shade: 0.8 });
      const board = rect(r.x0 + side, r.z0, r.x1 - side, r.z1);
      for (const top of [0.07, WASH_SHELF.middle, WASH_SHELF.top]) b.slab(board, y + top - 0.03, y + top, wood2, 0, 0, FLAT);
      break;
    }
    case 'toilet':
      if (MODEL_FURNITURE && tier >= 1) {
        // Session 51: Quaternius's toilet, its cistern against the wall (+x), at a real height.
        const e = modelEntry('toilet');
        const sc = Math.min(0.78 / (e.max[1] - e.min[1]), (d * 0.8) / (e.max[0] - e.min[0]), w / (e.max[2] - e.min[2]));
        b.model('toilet', cx, y, cz, e.tall < 0 ? -Math.PI / 2 : Math.PI / 2, sc, sc, sc, { recolor: [key('linen', PALETTE.porcelain)], surface: 'ceramic' });
        break;
      }
      b.rounded(cx + 0.14, y + 0.6, cz, 0.16, 0.28, d * 0.72, 0.05, '#C9C0AC', { shade: 0.92 });
      b.cylinder(cx - 0.06, y + 0.2, cz, 0.2, 0.15, 0.4, '#C4BBA8', 16, 'y', { shade: 0.78 });
      b.cylinder(cx - 0.06, y + 0.41, cz, 0.21, 0.21, 0.03, tier <= 0 ? '#B9B4AC' : PALETTE.walnut, 16, 'y', FLAT);
      break;
    case 'sink':
      if (MODEL_FURNITURE && tier >= 1) {
        // Session 51: Tiny Treats' vanity, a basin with taps in a cabinet: white, then the room's colour, then with
        // brass taps (fixture:tap is the vanity's own).
        b.object('fixture:tap');
        const e = modelEntry('vanity');
        const sc = Math.min(0.86 / (e.max[1] - e.min[1]), d / (e.max[0] - e.min[0]), w / (e.max[2] - e.min[2]));
        b.model('vanity', cx, y, cz, e.tall < 0 ? -Math.PI / 2 : Math.PI / 2, sc, sc, sc, {
          recolor: [key('ttBlue', tier >= 2 ? theme.wallLow : '#E7E2D8'), key('cover', tier >= 3 ? PALETTE.brass : PALETTE.chrome), key('ttLight', PALETTE.porcelain)],
          surface: 'ceramic',
        });
        break;
      }
      b.cylinder(cx, y + 0.34, cz, 0.07, 0.11, 0.68, '#C4BBA8', 12, 'y', { shade: 0.78 });
      b.rounded(cx - 0.02, y + 0.72, cz, w, 0.09, d * 0.85, 0.08, '#CFC6B3', { shade: 0.92 });
      b.rounded(cx - 0.02, y + 0.77, cz, w * 0.64, 0.02, d * 0.54, 0.06, '#B4DCEA', FLAT);
      b.object('fixture:tap');
      b.cylinder(r.x1 - 0.1, y + 0.82, cz, 0.016, 0.016, 0.08, tier >= 3 ? PALETTE.brass : PALETTE.chrome, 6);
      break;
    case 'cubicle': {
      // Session 53 (owner: "toilets much smaller and covered, so it actually looks like that"): a toilet cubicle in
      // the corner by the outer wall. Panels on chrome feet (a gap at the floor, a rail along the top), the door open
      // into the cubicle with its vacant sign, a roll holder on the outer wall. Plywood in the run-down carriage, then
      // white laminate, the room's colour, and walnut with brass.
      const panel = tier <= 0 ? '#A99A86' : tier === 1 ? '#ECE7DD' : tier === 2 ? shadeHex(theme.wallLow, 18) : PALETTE.walnut;
      const metal = tier <= 0 ? PALETTE.iron : tier >= 3 ? PALETTE.brass : PALETTE.chrome;
      const metalStyle: PartStyle = { shade: 1, surface: tier >= 3 ? 'brass' : 'steel' };
      const t = CUBICLE.thick;
      // Zero clipping: the panels stand a little in from the cubicle's own line (guests walking to the basin and the
      // door pass along that line, their arms 1.7 cm over it).
      const x0 = r.x0 + CUBICLE.inset;
      const y0 = y + CUBICLE.gap;
      const y1 = y + CUBICLE.height;
      const doorZ0 = r.z0 + CUBICLE.stub;
      const doorZ1 = r.z1 - CUBICLE.post;
      const sideX = x0 + t / 2;
      const frontZ = r.z1 - t / 2;
      const style: PartStyle = { shade: 0.9, surface: tier >= 3 ? 'varnish' : 'matte' };
      // The side panel by the front wall, the post by the door, and the front panel to the outer wall.
      // Zero clipping: no stub of panel before the door (guests coming in past the front wall brushed it); the door
      // hangs on the corner itself.
      if (CUBICLE.stub >= 0.05) b.box(sideX, (y0 + y1) / 2, (r.z0 + doorZ0) / 2, t, y1 - y0, doorZ0 - r.z0, panel, 0, style);
      b.box(sideX, (y0 + y1) / 2, (doorZ1 + r.z1 - t) / 2, t, y1 - y0, r.z1 - t - doorZ1, panel, 0, style);
      b.box((x0 + r.x1 - 0.004) / 2, (y0 + y1) / 2, frontZ, r.x1 - 0.004 - x0, y1 - y0, t, panel, 0, style);
      // The top rail and the feet.
      if (CUBICLE.stub >= 0.05) b.box(sideX, y1 + 0.012, (r.z0 + doorZ0) / 2, t + 0.012, 0.024, doorZ0 - r.z0, metal, 0, metalStyle);
      b.box((x0 + r.x1 - 0.004) / 2, y1 + 0.012, frontZ, r.x1 - 0.004 - x0, 0.024, t + 0.012, metal, 0, metalStyle);
      const feet: [number, number][] = [[sideX, doorZ1 + 0.02], [x0 + 0.1, frontZ], [r.x1 - 0.12, frontZ]];
      if (CUBICLE.stub >= 0.05) feet.push([sideX, r.z0 + 0.12]);
      for (const [fx, fz] of feet) {
        b.cylinder(fx, y + CUBICLE.gap / 2, fz, 0.016, 0.022, CUBICLE.gap, metal, 8, 'y', metalStyle);
      }
      // The door, open into the cubicle (hinged on the stub), with its handle and the green vacant sign.
      const leaf = doorZ1 - doorZ0 - 0.02;
      const open = CUBICLE.open;
      const hx = x0 + t;
      b.box(hx + Math.sin(open) * leaf / 2, (y0 + y1) / 2, doorZ0 + Math.cos(open) * leaf / 2, leaf, y1 - y0 - 0.01, t * 0.8, panel, open - Math.PI / 2, style);
      const tipX = hx + Math.sin(open) * (leaf - 0.06);
      const tipZ = doorZ0 + Math.cos(open) * (leaf - 0.06);
      b.cylinder(tipX, y + 0.5, tipZ + 0.03, 0.022, 0.022, 0.03, '#5DBB63', 10, 'z', FLAT);
      b.box(tipX, y + 0.43, tipZ + 0.025, 0.07, 0.016, 0.02, metal, 0, metalStyle);
      // The roll holder by the loo, on the outer wall.
      b.box(r.x1 - 0.03, y + 0.42, r.z0 + 0.95, 0.04, 0.02, 0.16, metal, 0, metalStyle);
      b.cylinder(r.x1 - 0.08, y + 0.38, r.z0 + 0.95, 0.055, 0.055, 0.1, '#FBF8F2', 12, 'z', FLAT);
      break;
    }
    case 'shower': {
      // Session 53 (owner: "replace the last room with a shower area"): a tiled tray in the corner by the outer wall,
      // a tiled panel behind it, the riser and its rain head, a mixer, a corner shelf of bottles, and the curtain on a
      // rail between two posts, drawn back into the corners so the shower stays in view.
      const tile = tier <= 0 ? '#C9C2B4' : tier === 1 ? '#F1F0EC' : tier === 2 ? shadeHex(theme.wallLow, 22) : '#EDE6DA';
      const tile2 = tier <= 0 ? '#B3AB9B' : tier === 1 ? '#D8DEE2' : tier === 2 ? shadeHex(theme.wallLow, 8) : PALETTE.porcelain;
      const metal = tier <= 0 ? PALETTE.iron : tier >= 3 ? PALETTE.brass : PALETTE.chrome;
      const metalStyle: PartStyle = { shade: 1, surface: tier >= 3 ? 'brass' : 'steel' };
      const curtain = tier <= 0 ? '#B9C3C0' : tier === 1 ? '#FBF8F2' : tier === 2 ? theme.blanket : theme.deep;
      const top = y + SHOWER.rail;
      // The tray and its drain.
      // Zero clipping: a low walk-in tray (a showering guest's feet stood 6 cm into the old one).
      b.rounded(cx, y + SHOWER_TRAY / 2, cz, w - 0.02, SHOWER_TRAY, d - 0.02, 0.004, tile2, { shade: 0.95, surface: 'ceramic' });
      b.rounded(cx, y + SHOWER_TRAY + 0.003, cz, w - 0.12, 0.006, d - 0.12, 0.002, tile, { shade: 1, surface: 'ceramic' });
      b.cylinder(cx + 0.1, y + SHOWER_TRAY + 0.008, cz, 0.05, 0.05, 0.004, metal, 12, 'y', metalStyle);
      // The tiled panel on the outer wall (small square tiles in two tones).
      b.box(r.x1 - 0.008, y + SHOWER_TRAY + (SHOWER.rail - SHOWER_TRAY) / 2, cz, 0.012, SHOWER.rail - SHOWER_TRAY, d - 0.02, tile, 0, { shade: 0.95, surface: 'ceramic', pattern: PATTERN.checker, color2: tile2, scale: 0.09 });
      // The riser, the rain head on its arm, and the mixer.
      // Zero clipping: the riser in the back corner, away from where a guest stands to shower (mid-tray, the rain head
      // was at their head's height right beside it).
      const rz = r.z1 - SHOWER_RISER_BACK;
      b.cylinder(r.x1 - 0.04, y + SHOWER_TRAY + (SHOWER.rail - SHOWER_TRAY - 0.04) / 2, rz, 0.014, 0.014, SHOWER.rail - SHOWER_TRAY - 0.04, metal, 8, 'y', metalStyle);
      // Zero clipping: the rain head on a short arm, close to the wall (it hung over the showering guest's head).
      b.cylinder(r.x1 - 0.04 - 0.05, top - 0.04, rz, 0.012, 0.012, 0.1, metal, 8, 'x', metalStyle);
      b.cylinder(r.x1 - SHOWER_HEAD_OUT, top - 0.06, rz, 0.075, 0.075, 0.025, metal, 16, 'y', metalStyle);
      b.cylinder(r.x1 - SHOWER_HEAD_OUT, top - 0.075, rz, 0.062, 0.062, 0.006, '#9FB4C2', 16, 'y', FLAT);
      b.cylinder(r.x1 - 0.03, y + 0.52, rz, 0.05, 0.05, 0.03, metal, 12, 'x', metalStyle);
      b.box(r.x1 - 0.06, y + 0.52, rz, 0.05, 0.016, 0.016, metal, 0, metalStyle);
      // The corner shelf with a bottle of shampoo and one of gel.
      b.box(r.x1 - 0.08, y + SHOWER.shelf - 0.01, r.z0 + 0.14, 0.14, 0.02, 0.26, tile2, 0, { shade: 0.9, surface: 'ceramic' });
      b.cylinder(r.x1 - 0.08, y + SHOWER.shelf + 0.07, r.z0 + 0.07, 0.025, 0.025, 0.14, '#7FB7A4', 10, 'y', { shade: 0.95, surface: 'ceramic' });
      b.cylinder(r.x1 - 0.08, y + SHOWER.shelf + 0.055, r.z0 + 0.13, 0.022, 0.022, 0.11, '#F2B6A0', 10, 'y', { shade: 0.95, surface: 'ceramic' });
      // The rail between two posts (the open corner and the front wall's), and on to the outer wall.
      const px = r.x0 + 0.02;
      const pzFront = r.z0 + 0.03;
      const pzOpen = r.z1 - 0.02;
      // Zero clipping: one post by the front wall and a stub of rail over its gathered curtain (a rail right along the
      // room side, on a second post, was at a guest's head height as they stepped in).
      b.cylinder(px, y + SHOWER_TRAY + (SHOWER.rail - SHOWER_TRAY) / 2, pzFront, 0.014, 0.014, SHOWER.rail - SHOWER_TRAY, metal, 8, 'y', metalStyle);
      b.cylinder(px, top, pzFront + SHOWER_STUB / 2, 0.012, 0.012, SHOWER_STUB, metal, 8, 'z', metalStyle);
      // Zero clipping: across the open side only as far as the gathered curtain (a rail at 1 m right across it was at
      // a guest's head height as they stepped in).
      b.cylinder(r.x1 - SHOWER_STUB / 2 - 0.002, top, pzOpen, 0.012, 0.012, SHOWER_STUB, metal, 8, 'x', metalStyle);
      // The curtain, gathered in soft folds at the outer wall and by the front post.
      const folds = (x0: number, x1: number, z0: number, z1: number, along: 'x' | 'z'): void => {
        const n = 4;
        for (let i = 0; i < n; i++) {
          const f = (i + 0.5) / n;
          const fx = along === 'x' ? x0 + (x1 - x0) * f : x0;
          const fz = along === 'z' ? z0 + (z1 - z0) * f : z0;
          // Each fold a hair shorter than the last, so overlapping folds never share a top face (flicker).
          const h = SHOWER.rail - 0.24 - i * 0.006;
          b.cylinder(fx, y + 0.2 + h / 2, fz, 0.032, 0.04, h, i % 2 ? curtain : shadeHex(curtain, -10), 8, 'y', { shade: 0.92, surface: 'fabric' });
        }
        for (let i = 0; i < n; i++) {
          const f = (i + 0.5) / n;
          b.cylinder(along === 'x' ? x0 + (x1 - x0) * f : x0, top - 0.015, along === 'z' ? z0 + (z1 - z0) * f : z0, 0.02, 0.02, 0.012, metal, 8, 'y', metalStyle);
        }
      };
      // Zero clipping: gathered tight into the corner (bunched wider, it stood where guests step in).
      folds(r.x1 - 0.17, r.x1 - 0.05, pzOpen, pzOpen, 'x');
      folds(px, px, pzFront + 0.05, pzFront + 0.25, 'z');
      break;
    }
    case 'bathtub': {
      if (MODEL_FURNITURE && tier >= 1) {
        // Session 51: Tiny Treats' bath (rolled rim, a tap, water and bubbles), its side in the room's colour.
        const e = modelEntry('bath');
        const along = d > w;
        const sc = Math.min(0.62 / (e.max[1] - e.min[1]), (along ? w : d) / (e.max[0] - e.min[0]), (along ? d : w) / (e.max[2] - e.min[2]));
        b.model('bath', cx, y, cz, along ? 0 : Math.PI / 2, sc, sc, sc, {
          recolor: [key('ttLight', tier >= 2 ? shadeHex(theme.wallLow, 10) : PALETTE.porcelain), key('ttTeal', '#9FD3E6')],
          surface: 'ceramic',
        });
        break;
      }
      // Run down (the models take over from the Repair): a chipped, stained tub with a rust streak under the tap.
      b.rounded(cx, y + 0.28, cz, w, 0.4, d, 0.2, '#BDB4A2', { shade: 0.8 });
      b.rounded(cx, y + 0.49, cz, w - 0.02, 0.03, d - 0.02, 0.19, '#CFC6B3', FLAT);
      b.box(cx, y + 0.3, r.z0 + 0.004, 0.06, 0.32, 0.008, '#8A5A3A', 0, FLAT);
      b.rounded(cx, y + 0.51, cz, w - 0.14, 0.02, d - 0.14, 0.14, '#A9D6E8', FLAT);
      for (const fx of [r.x0 + 0.15, r.x1 - 0.15]) for (const fz of [r.z0 + 0.15, r.z1 - 0.15]) b.sphere(fx, y + 0.05, fz, 0.05, tier >= 3 ? PALETTE.brass : PALETTE.iron, 0);
      break;
    }
    case 'shelfTowel':
    case 'shelfRoll': {
      // A stepped stand, so the camera sees every towel and roll on it: low step by the aisle, high by the wall.
      const wallSide = prop.kind === 'shelfTowel' ? -1 : 1;
      const mid = cx;
      const low = wallSide < 0 ? rect(mid, r.z0, r.x1, r.z1) : rect(r.x0, r.z0, mid, r.z1);
      const high = wallSide < 0 ? rect(r.x0, r.z0, mid, r.z1) : rect(mid, r.z0, r.x1, r.z1);
      b.slab(low, y, y + SHELF_LOW, wood, 0, 0.02, { shade: 0.8 });
      b.slab(high, y, y + SHELF_HIGH, wood, 0, 0.02, { shade: 0.8 });
      // The oak tops sit a clear centimetre proud of the stand (a shared top face flickered).
      b.slab(low, y + SHELF_LOW - 0.03, y + SHELF_LOW + SHELF_TOP, PALETTE.oak, 0, 0.03, FLAT);
      b.slab(high, y + SHELF_HIGH - 0.03, y + SHELF_HIGH + SHELF_TOP, PALETTE.oak, 0, 0.03, FLAT);
      for (const pz of [r.z0 + 0.03, r.z1 - 0.03]) b.box(cx, y + SHELF_HIGH / 2 + 0.05, pz, w, SHELF_HIGH + 0.1, 0.05, wood, 0, { shade: 0.85 });
      break;
    }
    case 'crateBay':
      b.box(cx, y + 0.25, r.z0 + 0.5, w * 0.7, 0.5, 0.7, PALETTE.oak, 0, { shade: 0.82 });
      b.box(cx, y + 0.72, r.z0 + 0.5, w * 0.6, 0.44, 0.6, '#D8BD95', 0, { shade: 0.82 });
      b.box(cx, y + 0.25, r.z1 - 0.6, w * 0.7, 0.5, 0.7, PALETTE.oak, 0, { shade: 0.82 });
      break;
    case 'bench':
      b.slab(r, y + 0.1, y + 0.36, wood, 0, 0.05, { shade: 0.75 });
      if (tier >= 2) b.rounded(cx, y + 0.4, cz, w - 0.1, 0.08, d - 0.16, 0.04, theme.deep, { shade: 0.9 });
      b.box(r.x0 + 0.1, y + 0.62, cz, 0.08, 0.44, d - 0.1, wood, 0, { shade: 0.85 });
      break;
    case 'lamp':
      if (MODEL_FURNITURE && tier >= 1) {
        // Session 51: Quaternius's standing lamp (a slim stem, a drum shade), a warm bulb under the shade.
        const e = modelEntry('lamp_floor');
        const sc = 1.6 / (e.max[1] - e.min[1]);
        b.model('lamp_floor', cx, y, cz, 0, sc, sc, sc, { recolor: [key('metal', PALETTE.brass), key('cover', PALETTE.lampShade)], surface: 'brass' });
        lamps.sphere(cx, y + 1.42, cz, 0.05, '#FFD9A0', 1, 1, FLAT);
        break;
      }
      b.cylinder(cx, y + 0.8, cz, 0.03, 0.05, 1.6, PALETTE.brass, 6);
      lamps.cylinder(cx, y + 1.6, cz, 0.12, 0.2, 0.22, PALETTE.lampShade, 12);
      break;
    case 'closet': {
      // The washroom car's own linen closet: a stepped stand stacked with towels (front half) and loo rolls
      // (back half), open to the camera, so the car works from day one without the stores.
      const wallX = prop.facing === 'right' ? r.x0 : r.x1;
      const out = prop.facing === 'right' ? 1 : -1;
      const mid = wallX + out * (w / 2);
      const low = out > 0 ? rect(mid, r.z0, r.x1, r.z1) : rect(r.x0, r.z0, mid, r.z1);
      const high = out > 0 ? rect(r.x0, r.z0, mid, r.z1) : rect(mid, r.z0, r.x1, r.z1);
      const body = tier <= 0 ? '#9C8570' : wood;
      b.slab(low, y, y + SHELF_LOW, body, 0, 0.02, { shade: 0.8 });
      b.slab(high, y, y + SHELF_HIGH, body, 0, 0.02, { shade: 0.8 });
      b.slab(low, y + SHELF_LOW - 0.03, y + SHELF_LOW + SHELF_TOP, PALETTE.oak, 0, 0.03, FLAT);
      b.slab(high, y + SHELF_HIGH - 0.03, y + SHELF_HIGH + SHELF_TOP, PALETTE.oak, 0, 0.03, FLAT);
      const towel = tier <= 0 ? '#D8CFC2' : PALETTE.towel;
      const split = r.z0 + d * 0.5;
      for (const [step, top] of [[low, SHELF_LOW], [high, SHELF_HIGH]] as [Rect, number][]) {
        const sx = (step.x0 + step.x1) / 2;
        for (let z = r.z0 + 0.22; z < split - 0.1; z += 0.26) b.add(softSlab(step.x1 - step.x0 - 0.12, 0.09, 0.2, { radius: 0.035, puff: 0.006, wrinkle: 0.004, seed: z * 7 }), towel, sx, y + top + SHELF_TOP + 0.05, z, 0, 0, 0, { shade: 0.9, surface: 'fabric', detail: 'wool' });
        for (let z = split + 0.18; z < r.z1 - 0.12; z += 0.22) b.cylinder(sx, y + top + SHELF_TOP + 0.07, z, 0.075, 0.075, 0.13, PALETTE.rollPaper, 10, 'y', { shade: 0.92 });
      }
      for (const pz of [r.z0 + 0.03, split, r.z1 - 0.03]) b.box(cx, y + SHELF_HIGH / 2 + 0.05, pz, w, SHELF_HIGH + 0.1, 0.05, body, 0, { shade: 0.85 });
      break;
    }
    case 'laundry': {
      // Top-loading washing machines against the wall (their drums spin: see CarriageView.spinners).
      const count = Math.max(1, Math.floor(d / 0.78));
      const size = Math.min(w - 0.06, 0.62);
      const shellColour = tier <= 0 ? '#D9D2C2' : tier >= 3 ? '#F4EEE2' : '#EDEAE4';
      for (let i = 0; i < count; i++) {
        const mz = r.z0 + (d / count) * (i + 0.5);
        const mx = r.x1 - size / 2 - 0.03;
        b.rounded(mx, y + 0.42, mz, size, 0.84, size, 0.06, shellColour, { shade: 0.8 });
        b.cylinder(mx, y + 0.845, mz, size * 0.36, size * 0.36, 0.012, tier <= 0 ? '#8E969C' : PALETTE.chrome, 20, 'y', FLAT);
        b.box(mx, y + 0.86, mz - size / 2 + 0.045, size - 0.1, 0.02, 0.05, tier >= 2 ? PALETTE.brass : '#7F8A92', 0, FLAT);
      }
      // A basket of towels waiting to go in.
      if (w > 0.7) b.rounded(r.x0 + 0.22, y + 0.16, r.z1 - 0.25, 0.34, 0.32, 0.34, 0.08, tier <= 0 ? '#B79B73' : '#C9A77A', { shade: 0.8 });
      break;
    }
    case 'table': {
      b.cylinder(cx, y + 0.34, cz, 0.04, 0.12, 0.68, tier <= 0 ? PALETTE.iron : PALETTE.walnut, 10);
      b.cylinder(cx, y + 0.7, cz, Math.min(w, d) / 2, Math.min(w, d) / 2, 0.04, tier <= 0 ? '#A98D6F' : PALETTE.oak, 20, 'y', FLAT);
      b.sphere(cx - 0.06, y + 0.8, cz - 0.08, 0.09, tier >= 2 ? PALETTE.brass : PALETTE.porcelain, 1, 0.85);
      for (const [dx, dz] of [[0.14, 0.12], [-0.12, 0.16]]) b.cylinder(cx + dx, y + 0.76, cz + dz, 0.04, 0.032, 0.07, PALETTE.porcelain, 10);
      if (tier >= 4) {
        // A suite's lounge light: a little brass lamp with a silk shade, on the table.
        const lx = cx + 0.13;
        const lz = cz - 0.12;
        b.cylinder(lx, y + 0.735, lz, 0.035, 0.04, 0.03, PALETTE.brass, 10, 'y', { surface: 'brass' });
        b.cylinder(lx, y + 0.8, lz, 0.009, 0.009, 0.11, PALETTE.brass, 6, 'y', { surface: 'brass' });
        lamps.cylinder(lx, y + 0.88, lz, 0.04, 0.065, 0.07, '#F6E6BD', 12, 'y', { shade: 0.9 });
      }
      break;
    }
    case 'sofa': {
      const cushion = tier <= 0 ? '#8E8577' : theme.deep;
      if (MODEL_FURNITURE) {
        seatModel(b, 'couch', r, prop.facing, FLOOR_Y, 0.82, cushion, tier >= 2 ? PALETTE.pillow : cushion, wood);
        break;
      }
      b.slab(r, y + 0.08, y + 0.3, tier <= 0 ? '#7B6A58' : wood, 0, 0.02, { shade: 0.75 });
      b.rounded(cx + (prop.facing === 'right' ? 0.05 : -0.05), y + 0.36, cz, w - 0.16, 0.12, d - 0.2, 0.05, cushion, { shade: 0.9 });
      const backX = prop.facing === 'right' ? r.x0 + 0.09 : r.x1 - 0.09;
      b.rounded(backX, y + 0.58, cz, 0.16, 0.5, d - 0.04, 0.06, cushion, { shade: 0.85 });
      for (const az of [r.z0 + 0.08, r.z1 - 0.08]) b.rounded(cx, y + 0.44, az, w - 0.08, 0.3, 0.14, 0.05, cushion, { shade: 0.85 });
      if (tier >= 2) for (const pz of [cz - d * 0.22, cz + d * 0.22]) b.rounded(cx + (prop.facing === 'right' ? 0.05 : -0.05), y + 0.48, pz, 0.12, 0.18, 0.3, 0.05, PALETTE.pillow, { shade: 0.9 });
      break;
    }
    case 'armchair': {
      // A Business Class wingback: buttoned leather in the carriage's colour on turned walnut feet.
      const cover = theme.deep;
      if (MODEL_FURNITURE) {
        seatModel(b, 'armchair', r, prop.facing, FLOOR_Y, 0.86, cover, PALETTE.pillow, PALETTE.walnutDark);
        break;
      }
      const back = prop.facing === 'right' ? r.x0 + 0.1 : r.x1 - 0.1;
      const seat = prop.facing === 'right' ? 0.05 : -0.05;
      for (const fx of [r.x0 + 0.1, r.x1 - 0.1]) for (const fz of [r.z0 + 0.1, r.z1 - 0.1]) b.cylinder(fx, y + 0.06, fz, 0.025, 0.018, 0.12, PALETTE.walnutDark, 8, 'y', { surface: 'varnish' });
      b.rounded(cx, y + 0.22, cz, w - 0.06, 0.2, d - 0.06, 0.05, cover, { shade: 0.8, surface: 'leather' });
      b.rounded(cx + seat, y + 0.37, cz, w - 0.26, 0.1, d - 0.26, 0.05, shadeHex(cover, 1.12), { shade: 0.95, surface: 'leather' });
      b.rounded(back, y + 0.62, cz, 0.18, 0.62, d - 0.04, 0.07, cover, { shade: 0.85, surface: 'leather' });
      // Wings and arms.
      for (const az of [r.z0 + 0.08, r.z1 - 0.08]) {
        b.rounded(cx, y + 0.44, az, w - 0.08, 0.26, 0.15, 0.06, cover, { shade: 0.85, surface: 'leather' });
        b.rounded(back + (prop.facing === 'right' ? 0.08 : -0.08), y + 0.78, az, 0.16, 0.3, 0.12, 0.05, cover, { shade: 0.85, surface: 'leather' });
      }
      for (let i = 0; i < 3; i++) b.sphere(back + (prop.facing === 'right' ? 0.092 : -0.092), y + 0.56 + (i % 2) * 0.14, cz - 0.16 + i * 0.16, 0.014, PALETTE.brass, 0, 1, { shade: 1, surface: 'brass' });
      b.rounded(cx + seat, y + 0.47, cz, 0.12, 0.16, 0.26, 0.05, PALETTE.pillow, { shade: 0.9, surface: 'fabric' });
      break;
    }
    case 'grandPiano': {
      // Black lacquer, a gold harp and strings under the open case, keys toward the room (−z), a velvet stool.
      const black = '#17151B';
      const lacquer = { shade: 0.9, surface: 'varnish' as const };
      const kz = r.z0 + 0.42;
      const stoolZ = r.z0 + 0.17;
      const x0 = r.x0 + 0.02;
      const width = w - 0.04;
      // The case: one smooth outline (a straight spine on the wall side, the bentside curving in to a round
      // tail), the lid closed, a gold band just under it.
      const len = r.z1 - 0.04 - kz;
      b.add(grandPianoGeometry(width + 0.03, len + 0.03, 0.03), PALETTE.gold, x0 - 0.015, y + 0.905, kz - 0.015, 0, 0, 0, { shade: 1, surface: 'brass' });
      b.add(grandPianoGeometry(width, len, 0.3), black, x0, y + 0.95, kz, 0, 0, 0, lacquer);
      // Keyboard and its cheeks.
      b.box(x0 + width / 2, y + 0.72, kz - 0.09, width, 0.1, 0.18, black, 0, lacquer);
      b.box(x0 + width / 2, y + 0.776, kz - 0.1, width - 0.14, 0.012, 0.13, '#F7F4EC', 0, FLAT);
      for (let k = 0; k < 9; k++) b.box(x0 + 0.1 + k * ((width - 0.2) / 8), y + 0.786, kz - 0.07, 0.03, 0.01, 0.07, '#1A1A1A', 0, FLAT);
      b.box(x0 + width / 2, y + 0.86, kz + 0.02, width - 0.14, 0.12, 0.02, black, 0, lacquer);
      b.box(x0 + width / 2, y + 0.9, kz + 0.035, 0.3, 0.14, 0.01, '#F4EEDC', 0, FLAT);
      // Three legs with gold castors.
      for (const [lx, lz] of [[x0 + 0.08, kz], [x0 + width - 0.08, kz], [x0 + width * 0.3, r.z1 - 0.2]] as [number, number][]) {
        b.cylinder(lx, y + 0.33, lz, 0.035, 0.028, 0.6, black, 8, 'y', lacquer);
        b.sphere(lx, y + 0.025, lz, 0.028, PALETTE.gold, 0, 1, { shade: 1, surface: 'brass' });
      }
      b.cylinder(x0 + width * 0.45, y + 0.45, kz + 0.25, 0.02, 0.02, 0.5, black, 6, 'y', lacquer);
      // The stool.
      b.rounded(x0 + width / 2, y + 0.46, stoolZ, 0.5, 0.08, 0.28, 0.04, theme.deep, { shade: 0.9, surface: 'velvet' });
      for (const dx of [-0.2, 0.2]) for (const dz of [-0.1, 0.1]) b.cylinder(x0 + width / 2 + dx, y + 0.21, stoolZ + dz, 0.018, 0.014, 0.42, PALETTE.gold, 6, 'y', { surface: 'brass' });
      // A candelabra on the case.
      b.cylinder(x0 + 0.14, y + 0.975, kz + 0.2, 0.04, 0.05, 0.04, PALETTE.gold, 8, 'y', { surface: 'brass' });
      for (const dz of [0.12, 0.2, 0.28]) {
        b.cylinder(x0 + 0.14, y + 1.035, kz + dz, 0.012, 0.012, 0.08, PALETTE.gold, 6, 'y', { surface: 'brass' });
        lamps.cylinder(x0 + 0.14, y + 1.115, kz + dz, 0.011, 0.011, 0.08, '#FFF1D0', 6);
      }
      break;
    }
    case 'wardrobe': {
      // The Royal armoire (fix list 5.1: a low one, so nothing tall rises over the cut-away walls): walnut with gilt
      // mouldings, a mirror in each door, a gilt crest on top.
      const face = prop.facing === 'right' ? r.x1 : r.x0;
      const out = prop.facing === 'right' ? 1 : -1;
      b.box(cx, y + 0.04, cz, w, 0.08, d, PALETTE.walnutDark, 0, { shade: 0.8, surface: 'varnish' });
      b.box(cx - out * 0.01, y + 0.46, cz, w - 0.02, 0.76, d - 0.04, PALETTE.walnut, 0, { shade: 0.82, surface: 'varnish' });
      b.box(cx, y + 0.88, cz, w + 0.04, 0.06, d + 0.04, PALETTE.walnutDark, 0, { shade: 0.9, surface: 'varnish' });
      b.box(cx, y + 0.93, cz, w * 0.5, 0.04, d * 0.5, PALETTE.gold, 0, { shade: 1, surface: 'brass' });
      for (const side of [-1, 1]) {
        const dz = cz + side * d * 0.245;
        b.box(face - out * 0.012, y + 0.47, dz, 0.012, 0.64, d * 0.44, PALETTE.gold, 0, { shade: 1, surface: 'brass' });
        b.box(face - out * 0.003, y + 0.49, dz, 0.012, 0.44, d * 0.34, '#C9D6E2', 0, { shade: 1, surface: 'glass' });
        b.sphere(face + out * 0.012, y + 0.46, cz + side * 0.04, 0.018, PALETTE.gold, 0, 1, { shade: 1, surface: 'brass' });
      }
      break;
    }
    case 'dining': {
      // The Royal Suite's dinner for two: a round table under a white cloth, gilt chairs, a candle and roses.
      const radius = Math.min(w, d) * 0.32;
      b.cylinder(cx, y + 0.36, cz, 0.05, 0.16, 0.72, PALETTE.walnutDark, 12, 'y', { surface: 'varnish' });
      b.cylinder(cx, y + 0.74, cz, radius, radius, 0.03, PALETTE.walnut, 24, 'y', { surface: 'varnish' });
      b.cylinder(cx, y + 0.66, cz, radius + 0.03, radius + 0.06, 0.15, '#F7F3EA', 24, 'y', { shade: 0.95, surface: 'fabric' });
      b.cylinder(cx, y + 0.757, cz, radius + 0.03, radius + 0.03, 0.006, '#F7F3EA', 24, 'y', FLAT);
      for (const side of [-1, 1]) {
        // Place settings: a gold-rimmed plate, a glass.
        const pz = cz + side * radius * 0.55;
        b.cylinder(cx, y + 0.764, pz, 0.085, 0.085, 0.008, '#FBF8F2', 16, 'y', { surface: 'ceramic' });
        b.cylinder(cx, y + 0.769, pz, 0.06, 0.06, 0.004, PALETTE.gold, 16, 'y', { shade: 1, surface: 'brass' });
        b.cylinder(cx + 0.11, y + 0.81, pz - side * 0.06, 0.022, 0.016, 0.09, '#E8EEF2', 8, 'y', { surface: 'glass' });
        // The chair, set back from the table.
        const chz = cz + side * (radius + 0.2);
        b.rounded(cx, y + 0.42, chz, 0.38, 0.06, 0.34, 0.03, theme.deep, { shade: 0.9, surface: 'velvet' });
        for (const fx of [cx - 0.15, cx + 0.15]) for (const fz of [chz - 0.13, chz + 0.13]) b.cylinder(fx, y + 0.2, fz, 0.016, 0.014, 0.4, PALETTE.gold, 6, 'y', { surface: 'brass' });
        const backZ = chz + side * 0.15;
        b.rounded(cx, y + 0.68, backZ, 0.36, 0.46, 0.05, 0.05, PALETTE.gold, { shade: 1, surface: 'brass' });
        b.rounded(cx, y + 0.68, backZ - side * 0.03, 0.28, 0.36, 0.03, 0.05, theme.deep, { shade: 0.9, surface: 'velvet' });
      }
      // A gilt candelabra (the suite's light: there is no ceiling to hang a chandelier from).
      b.cylinder(cx - 0.08, y + 0.8, cz, 0.03, 0.045, 0.08, PALETTE.gold, 8, 'y', { surface: 'brass' });
      b.cylinder(cx - 0.08, y + 0.88, cz, 0.008, 0.008, 0.1, PALETTE.gold, 6, 'y', { surface: 'brass' });
      b.box(cx - 0.08, y + 0.925, cz, 0.016, 0.012, 0.13, PALETTE.gold, 0, { shade: 1, surface: 'brass' });
      for (const dz of [-0.06, 0, 0.06]) {
        b.cylinder(cx - 0.08, y + 0.94, cz + dz, 0.014, 0.01, 0.016, PALETTE.gold, 6, 'y', { surface: 'brass' });
        lamps.cylinder(cx - 0.08, y + 0.99 + (dz === 0 ? 0.02 : 0), cz + dz, 0.009, 0.009, 0.08, '#FFF1D0', 6);
      }
      b.cylinder(cx + 0.06, y + 0.82, cz, 0.025, 0.035, 0.12, '#E8EEF2', 8, 'y', { surface: 'glass' });
      for (let i = 0; i < 3; i++) b.sphere(cx + 0.06 + (i - 1) * 0.03, y + 0.9 + (i % 2) * 0.02, cz + (i - 1) * 0.015, 0.025, '#C0485C', 1, 0.9);
      break;
    }
    default:
      // The venue carriages' furniture (session 20).
      buildVenueProp(b, lamps, prop, theme, tier);
      break;
  }
}



/**
 * The lid over a locked room (session 22): a slate hip-roofed cover from wall to wall, a cream band round its top
 * and a brass padlock on it. The sides slope more gently than the camera looks down, so the lid never hides any
 * of the corridor the walls do not already hide.
 */
function buildCover(room: Rect): THREE.Group {
  const x0 = room.x0 - 0.07;
  const x1 = room.x1;
  const z0 = room.z0 - 0.06;
  const z1 = room.z1 + 0.06;
  const yb = FLOOR_Y + COVER_BASE;
  const yt = FLOOR_Y + COVER_TOP;
  const inset = Math.min(COVER_INSET, (x1 - x0) / 2 - 0.1, (z1 - z0) / 2 - 0.1);
  const tx0 = x0 + inset;
  const tx1 = x1 - inset;
  const tz0 = z0 + inset;
  const tz1 = z1 - inset;
  // Four sloped sides and the top, as flat-shaded triangles.
  const quads: number[][][] = [
    [[x0, yb, z0], [x0, yb, z1], [tx0, yt, tz1], [tx0, yt, tz0]],
    [[x1, yb, z1], [x1, yb, z0], [tx1, yt, tz0], [tx1, yt, tz1]],
    [[x1, yb, z0], [x0, yb, z0], [tx0, yt, tz0], [tx1, yt, tz0]],
    [[x0, yb, z1], [x1, yb, z1], [tx1, yt, tz1], [tx0, yt, tz1]],
    [[tx0, yt, tz0], [tx0, yt, tz1], [tx1, yt, tz1], [tx1, yt, tz0]],
  ];
  const cx = (tx0 + tx1) / 2;
  const cz = (tz0 + tz1) / 2;
  // Built round the lid's centre, so the reveal can lift and tilt it from there.
  const positions: number[] = [];
  for (const [a, b2, c, d] of quads) for (const v of [a, b2, c, a, c, d]) positions.push(v[0] - cx, v[1] - yt, v[2] - cz);
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  shell.computeVertexNormals();
  const b = new GeoBuilder();
  b.object('cover');
  b.add(shell, '#5E6B78', 0, 0, 0, 0, 0, 0, { pattern: PATTERN.stripesX, color2: '#56626E', scale: 0.12, shade: 0.92 });
  // A cream band round the top's edge, standing proud of it.
  b.box(0, 0.008, tz0 + 0.02 - cz, tx1 - tx0, 0.016, 0.04, '#EFE6D2', 0, FLAT);
  b.box(0, 0.008, tz1 - 0.02 - cz, tx1 - tx0, 0.016, 0.04, '#EFE6D2', 0, FLAT);
  const group = new THREE.Group();
  group.position.set(cx, yt, cz);
  group.userData.room = true;
  const lid = new THREE.Mesh(b.build(), MATERIALS.solid);
  lid.receiveShadow = true;
  group.add(lid);
  // The padlock standing on the top (session 23: its own pieces, so the reveal can spring it open): a brass body
  // and a shackle that swings up on one leg.
  const lock = new THREE.Group();
  lock.name = 'padlock';
  const body = new GeoBuilder();
  body.object('cover:padlock');
  body.rounded(0, 0.13, 0, 0.1, 0.24, 0.28, 0.04, PALETTE.brass, { shade: 1, surface: 'brass' });
  body.box(0.052, 0.12, 0, 0.004, 0.06, 0.03, PALETTE.ink, 0, FLAT);
  lock.add(new THREE.Mesh(body.build(), MATERIALS.solid));
  const shackle = new GeoBuilder();
  shackle.object('cover:shackle');
  // Hinged on its back leg (z −0.09): the arch reaches over to the front leg at z +0.09.
  shackle.add(new THREE.TorusGeometry(0.09, 0.024, 6, 16, Math.PI), PALETTE.brass, 0, 0, 0.09, 0, Math.PI / 2, 0, { shade: 1, surface: 'brass' });
  const arm = new THREE.Mesh(shackle.build(), MATERIALS.solid);
  arm.name = 'shackle';
  arm.position.set(0, 0.25, -0.09);
  lock.add(arm);
  group.add(lock);
  return group;
}

/**
 * The roof over the opening's covered carriage (session 22): two slate slopes from eaves just above the walls'
 * cornice to a cream ridge, closed at both ends, a little wider than the carriage.
 */
/** Rope ties across the canvas, along the carriage (session 23). */
const TARP_TIES = [1.6, 4.9, 8.2, 11.5, 14.8];
/** The canvas's cross-section, from the lake side's hem over the ridge to the platform side's hem. */
export function tarpProfile(): { x: number; y: number }[] {
  const ye = FLOOR_Y + EXTERIOR_WALL_HEIGHT + 0.06;
  const hw = HALF_WIDTH;
  const half = [
    { x: -hw - 0.14, y: ye - 0.46 },
    { x: -hw - 0.13, y: ye - 0.2 },
    { x: -hw - 0.08, y: ye - 0.02 },
    { x: -hw + 0.12, y: ye + 0.1 },
    { x: -hw + 0.7, y: ye + 0.24 },
    { x: -1.15, y: ye + 0.34 },
    { x: 0, y: ye + 0.42 },
  ];
  return [...half, ...half.slice(0, -1).reverse().map((p) => ({ x: -p.x, y: p.y }))];
}

/**
 * The covered carriage (session 23, owner: "the reveal of the train… an animation that actually feels nice"): a
 * weathered canvas sheet thrown over the open-topped carriage, sagging between rope ties, its hems hanging over the
 * windows and flaps down over both ends. `deformTarp` billows it, snaps the ropes and slides it off for the reveal.
 * Each vertex keeps its rest position and where it lies on the sheet, so the animation is one pass over them.
 */
/** How far over the roof the gathered canvas rides (m), and how far toward the lake it is pulled off. */
const TARP_CLEAR = 0.22;
const TARP_PULL = 9;

export function buildCarriageRoof(): THREE.Mesh {
  const profile = tarpProfile();
  // Resample the profile evenly, so the sheet's folds are even across it.
  const lengths = [0];
  for (let i = 1; i < profile.length; i++) lengths.push(lengths[i - 1] + Math.hypot(profile[i].x - profile[i - 1].x, profile[i].y - profile[i - 1].y));
  const total = lengths[lengths.length - 1];
  const across = 28;
  const pts: { x: number; y: number; u: number }[] = [];
  for (let i = 0; i <= across; i++) {
    const at = (i / across) * total;
    let k = 1;
    while (k < lengths.length - 1 && lengths[k] < at) k++;
    const t = (at - lengths[k - 1]) / Math.max(1e-6, lengths[k] - lengths[k - 1]);
    pts.push({ x: profile[k - 1].x + (profile[k].x - profile[k - 1].x) * t, y: profile[k - 1].y + (profile[k].y - profile[k - 1].y) * t, u: i / across });
  }
  const ye = FLOOR_Y + EXTERIOR_WALL_HEIGHT + 0.06;
  const z0 = -0.16;
  const z1 = CARRIAGE_LENGTH + 0.16;
  const rows = 54;
  // The sheet's rest shape: it sags between the ties on top and crinkles a little everywhere.
  const rest = (p: { x: number; y: number }, z: number): [number, number, number] => {
    const top = Math.min(1, Math.max(0, (p.y - ye + 0.05) / 0.45));
    let tie = Infinity;
    for (const t of TARP_TIES) tie = Math.min(tie, Math.abs(z - t));
    const sag = 0.07 * top * Math.min(1, tie / 1.65) ** 2;
    const crinkle = 0.012 * Math.sin(z * 4.3 + p.x * 3.1) + 0.008 * Math.sin(z * 9.1 - p.x * 5.3);
    // Hems flare out a touch where they hang (no flat sheet edge).
    const hang = 1 - top;
    return [p.x + Math.sign(p.x) * hang * 0.03 * Math.sin(z * 2.2), p.y - sag + crinkle, z];
  };
  const positions: number[] = [];
  const params: number[] = [];
  const push = (p: { x: number; y: number; u: number }, z: number): void => {
    positions.push(...rest(p, z));
    params.push(p.u, (z - z0) / (z1 - z0));
  };
  for (let r = 0; r < rows; r++) {
    const za = z0 + ((z1 - z0) * r) / rows;
    const zb = z0 + ((z1 - z0) * (r + 1)) / rows;
    for (let i = 0; i < across; i++) {
      const a = pts[i];
      const c = pts[i + 1];
      // Wound to face up and out (the camera looks down on it).
      push(a, zb); push(c, za); push(a, za);
      push(a, zb); push(c, zb); push(c, za);
    }
  }
  // End flaps: the sheet hangs down over each end, from its edge to the hem.
  for (const [z, dir] of [[z0, -1], [z1, 1]] as const) {
    for (let i = 0; i < across; i++) {
      const a = pts[i];
      const c = pts[i + 1];
      const lowA = { x: a.x * 0.98, y: ye - 0.46, u: a.u };
      const lowC = { x: c.x * 0.98, y: ye - 0.46, u: c.u };
      const quad = dir > 0 ? [a, lowA, lowC, a, lowC, c] : [a, c, lowC, a, lowC, lowA];
      for (const p of quad) {
        positions.push(p.x, p.y, z + dir * 0.012);
        params.push(p.u, dir > 0 ? 1 : 0);
      }
    }
  }
  const cloth = new THREE.BufferGeometry();
  cloth.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  cloth.computeVertexNormals();
  const b = new GeoBuilder();
  b.object('roof');
  b.add(cloth, '#B5A486', 0, 0, 0, 0, 0, 0, { pattern: PATTERN.stripesZ, color2: '#A69576', scale: 0.55, shade: 0.94, surface: 'fabric' });
  const clothVerts = positions.length / 3;
  // The rope ties: a dark band over the sheet at each tie, from hem to hem.
  for (const tz of TARP_TIES) {
    const band: number[] = [];
    for (let i = 0; i < across; i++) {
      const a = rest(pts[i], tz);
      const c = rest(pts[i + 1], tz);
      const lift = 0.016;
      band.push(a[0], a[1] + lift, tz - 0.035, a[0], a[1] + lift, tz + 0.035, c[0], c[1] + lift, tz + 0.035);
      band.push(a[0], a[1] + lift, tz - 0.035, c[0], c[1] + lift, tz + 0.035, c[0], c[1] + lift, tz - 0.035);
    }
    const rope = new THREE.BufferGeometry();
    rope.setAttribute('position', new THREE.Float32BufferAttribute(band, 3));
    rope.computeVertexNormals();
    b.add(rope, '#6B5236', 0, 0, 0, 0, 0, 0, { shade: 1 });
  }
  const mesh = new THREE.Mesh(b.build(), MATERIALS.solid);
  mesh.receiveShadow = true;
  const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  mesh.userData.tarp = {
    rest: Float32Array.from(pos.array as Float32Array),
    params: Float32Array.from(params),
    clothVerts,
    ropeVerts: (pos.count - clothVerts) / TARP_TIES.length,
  };
  return mesh;
}

/**
 * The canvas coming off (0..1 over the reveal's opening seconds): it billows in waves along the carriage, its rope
 * ties snap one by one (`ropesGone` of them, front to back), then it slides off toward the lake, lifting as it
 * goes, and drops away. Rope `i` is gone once `ropesGone > i`.
 */
export function deformTarp(mesh: THREE.Mesh, progress: number, ropesGone: number): void {
  const tarp = mesh.userData.tarp as { rest: Float32Array; params: Float32Array; clothVerts: number; ropeVerts: number } | undefined;
  if (!tarp) return;
  const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const out = pos.array as Float32Array;
  const p = Math.min(1, Math.max(0, progress));
  const smooth = (u: number): number => { const c = Math.min(1, Math.max(0, u)); return c * c * (3 - 2 * c); };
  // Owner (after De-Slop B: "the cover release… glitchy and clips… cleaner"): it never passes through the carriage.
  // It billows while the ropes snap, then its hems gather up onto the roof (nothing of it left below the roof line),
  // then the whole sheet slides off toward the lake, lifting at its middle, and only what is already past the
  // carriage's side drapes down; last it drops to the verge outside, and is taken away.
  const billow = Math.min(1, p / 0.3) * (1 - smooth((p - 0.3) / 0.15));
  const gather = smooth((p - 0.3) / 0.22);
  const slide = smooth((p - 0.5) / 0.42);
  const drop = smooth((p - 0.9) / 0.1);
  const roofTop = FLOOR_Y + EXTERIOR_WALL_HEIGHT + TARP_CLEAR;
  for (let v = 0; v < tarp.clothVerts; v++) {
    const u = tarp.params[v * 2];
    const along = tarp.params[v * 2 + 1];
    let x = tarp.rest[v * 3];
    let y = tarp.rest[v * 3 + 1];
    let z = tarp.rest[v * 3 + 2];
    const wave = Math.sin(along * 14 - p * 22) * 0.5 + 0.5;
    const middle = Math.sin(u * Math.PI);
    y += billow * (0.1 + 0.22 * wave) * middle;
    // Gathered: the hanging sides and end flaps drawn up to the roof, the sheet pulled in a little.
    y += Math.max(0, roofTop - y) * gather;
    x *= 1 - 0.14 * gather;
    z = z + (CARRIAGE_LENGTH / 2 - z) * 0.03 * gather;
    // Pulled off toward the lake, the side being pulled leading.
    x -= slide * slide * TARP_PULL * (1 + (1 - u) * 0.25);
    y += Math.sin(slide * Math.PI) * 0.45 * middle;
    const past = Math.max(0, -HALF_WIDTH - 0.2 - x);
    y -= past * 0.7 * slide + drop * 2.2;
    z += slide * 0.2 * Math.sin(u * Math.PI * 2 + along * 3);
    out[v * 3] = x;
    out[v * 3 + 1] = y;
    out[v * 3 + 2] = z;
  }
  // Ropes follow the sheet until they snap, then they are gone.
  for (let v = tarp.clothVerts; v < pos.count; v++) {
    const tie = Math.floor((v - tarp.clothVerts) / tarp.ropeVerts);
    if (tie < ropesGone) {
      out[v * 3 + 1] = -50;
      continue;
    }
    out[v * 3] = tarp.rest[v * 3];
    out[v * 3 + 1] = tarp.rest[v * 3 + 1] + billow * 0.04;
    out[v * 3 + 2] = tarp.rest[v * 3 + 2];
  }
  pos.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}

/** Where each rope tie crosses the carriage (local z), for the little puffs as they snap. */
export const TARP_TIE_Z: readonly number[] = TARP_TIES;

/** Frees every mesh's geometry under an object (the shared materials stay). */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
}

/**
 * First Class and the Royal Suite beds. First: a tall buttoned velvet headboard, a red velvet throw with a gold
 * edge, plump pillows and a bolster. Royal: the same bed as a four-poster, turned walnut posts with gold finials
 * and a burgundy valance round the top (open above, so the sleeper stays in view).
 */
function buildGrandBed(b: GeoBuilder, r: Rect, theme: CarriageTheme, tier: number): void {
  const y = FLOOR_Y;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const frame = tier >= 5 ? '#4A2A22' : PALETTE.walnutDark;
  b.slab(r, y, y + 0.24, frame, 0, 0, { shade: 0.75, surface: 'varnish' });
  b.slab(rect(r.x0 + 0.01, r.z0 + 0.01, r.x1 - 0.01, r.z1 - 0.01), y + 0.2, y + 0.23, PALETTE.gold, 0, 0.0, { shade: 1, surface: 'brass' });
  b.rounded(cx, y + 0.31, cz + 0.02, w - 0.06, BED_TOP - 0.24, d - 0.08, 0.06, PALETTE.mattress, { shade: 0.92, surface: 'fabric' });
  for (const side of [-1, 1]) b.rounded(cx + side * (w / 4 - 0.02), y + BED_TOP + 0.035, r.z0 + 0.27, w / 2 - 0.1, 0.1, 0.26, 0.07, PALETTE.pillow, { shade: 0.9, surface: 'fabric' });
  b.cylinder(cx, y + BED_TOP + 0.05, r.z0 + 0.46, 0.055, 0.055, w - 0.24, theme.deep, 12, 'x', { shade: 0.9, surface: 'velvet' });
  // Owner (4 Dec: "too stiff"): a soft velvet coverlet, every edge rounded, a gentle puff and folds, the sheet turned
  // down over it in a soft roll; the gold band woven into its foot (it was a strip of brass laid on top).
  b.add(softSlab(w - 0.02, 0.07, d * 0.68, { radius: 0.032, puff: 0.012, wrinkle: 0.009, seed: tier }), theme.blanket, cx, y + BED_TOP - 0.005, r.z0 + d * 0.63, 0, 0, 0, { shade: 0.9, surface: 'velvet' })
    .blendLast(PALETTE.gold, (_x, py, pz) => (pz > r.z1 - 0.125 && pz < r.z1 - 0.075 && py > y + BED_TOP + 0.01 ? 1 : 0));
  b.add(softSlab(w - 0.02, 0.022, 0.1, { radius: 0.01, wrinkle: 0.003, seed: tier + 9 }), PALETTE.linen, cx, y + BED_TOP + 0.033, r.z0 + d * 0.3, 0, 0, 0, { shade: 1, surface: 'fabric' });
  // Headboard: buttoned velvet in a gilt frame.
  b.box(cx, y + 0.55, r.z0 + 0.04, w, 0.7, 0.08, frame, 0, { shade: 0.82, surface: 'varnish' });
  b.rounded(cx, y + 0.6, r.z0 + 0.095, w - 0.14, 0.5, 0.03, 0.08, theme.deep, { shade: 0.9, surface: 'velvet' });
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) b.sphere(cx - 0.25 + i * 0.25, y + 0.5 + j * 0.2, r.z0 + 0.114, 0.015, PALETTE.gold, 0, 1, { shade: 1, surface: 'brass' });
  b.cylinder(cx, y + 0.92, r.z0 + 0.04, 0.035, 0.035, w - 0.02, PALETTE.gold, 10, 'x', { shade: 1, surface: 'brass' });
  if (tier < 5) return;
  // The four-poster (fix list 5.1: a lighter, lower canopy, so it no longer rises over the cut-away walls).
  const top = y + 1.02;
  const posts: [number, number][] = [[r.x0 + 0.04, r.z0 + 0.04], [r.x1 - 0.04, r.z0 + 0.04], [r.x0 + 0.04, r.z1 - 0.04], [r.x1 - 0.04, r.z1 - 0.04]];
  for (const [px, pz] of posts) {
    b.cylinder(px, (y + 0.24 + top) / 2, pz, 0.028, 0.034, top - y - 0.24, frame, 8, 'y', { shade: 0.85, surface: 'varnish' });
    b.sphere(px, top + 0.05, pz, 0.045, PALETTE.gold, 1, 1.2, { shade: 1, surface: 'brass' });
  }
  const rail = (x0: number, z0: number, x1: number, z1: number): void => {
    const along = Math.abs(z1 - z0) > Math.abs(x1 - x0);
    b.box((x0 + x1) / 2, top - 0.02, (z0 + z1) / 2, along ? 0.04 : Math.abs(x1 - x0) - 0.06, 0.04, along ? Math.abs(z1 - z0) - 0.06 : 0.04, frame, 0, { shade: 1, surface: 'varnish' });
    // The valance hangs just inside the rail: burgundy with a gold fringe.
    const inset = 0.025;
    if (along) {
      const vx = x0 + (x0 < cx ? inset : -inset);
      b.box(vx, top - 0.09, (z0 + z1) / 2, 0.012, 0.1, Math.abs(z1 - z0) - 0.1, theme.deep, 0, { shade: 0.9, surface: 'velvet' });
      b.box(vx, top - 0.148, (z0 + z1) / 2, 0.022, 0.016, Math.abs(z1 - z0) - 0.1, PALETTE.gold, 0, { shade: 1, surface: 'brass' });
    } else {
      const vz = z0 + (z0 < cz ? inset : -inset);
      b.box((x0 + x1) / 2, top - 0.09, vz, Math.abs(x1 - x0) - 0.1, 0.1, 0.012, theme.deep, 0, { shade: 0.9, surface: 'velvet' });
      b.box((x0 + x1) / 2, top - 0.148, vz, Math.abs(x1 - x0) - 0.1, 0.016, 0.022, PALETTE.gold, 0, { shade: 1, surface: 'brass' });
    }
  };
  rail(r.x0 + 0.04, r.z0 + 0.04, r.x0 + 0.04, r.z1 - 0.04);
  rail(r.x1 - 0.04, r.z0 + 0.04, r.x1 - 0.04, r.z1 - 0.04);
  rail(r.x0 + 0.04, r.z1 - 0.04, r.x1 - 0.04, r.z1 - 0.04);
}

/**
 * A piece against a wall, described across (out from the wall, toward the room) and along it, then turned to
 * stand on a side wall (`rear` false: out is +x) or the front wall (`rear` true: out is +z).
 */
class WallPiece {
  /** Out from the wall: from `o0` (at the wall) to `face` (the front of the piece). */
  readonly o0: number;
  readonly face: number;
  readonly a0: number;
  readonly a1: number;
  readonly oc: number;
  readonly ac: number;
  /** Depth (out from the wall) and width (along it). */
  readonly w: number;
  readonly d: number;

  constructor(r: Rect, private readonly rear: boolean) {
    this.o0 = rear ? r.z0 : r.x0;
    this.face = rear ? r.z1 : r.x1;
    this.a0 = rear ? r.x0 : r.z0;
    this.a1 = rear ? r.x1 : r.z1;
    this.oc = (this.o0 + this.face) / 2;
    this.ac = (this.a0 + this.a1) / 2;
    this.w = this.face - this.o0;
    this.d = this.a1 - this.a0;
  }

  box(g: GeoBuilder, o: number, y: number, a: number, so: number, h: number, sa: number, color: string, style?: PartStyle): void {
    if (this.rear) g.box(a, y, o, sa, h, so, color, 0, style);
    else g.box(o, y, a, so, h, sa, color, 0, style);
  }

  sphere(g: GeoBuilder, o: number, y: number, a: number, radius: number, color: string, detail = 0, squash = 1, style?: PartStyle): void {
    if (this.rear) g.sphere(a, y, o, radius, color, detail, squash, style);
    else g.sphere(o, y, a, radius, color, detail, squash, style);
  }

  upright(g: GeoBuilder, o: number, y: number, a: number, rTop: number, rBottom: number, h: number, color: string, segments: number, style?: PartStyle): void {
    if (this.rear) g.cylinder(a, y, o, rTop, rBottom, h, color, segments, 'y', style);
    else g.cylinder(o, y, a, rTop, rBottom, h, color, segments, 'y', style);
  }
}

/**
 * The lobby's corner piece, class by class: crates, a cupboard, a bookcase, a bureau, a piano, a gilded
 * piano. Session 15 (owner: "remove the cupboard from the corridor"): it stands on the front wall now
 * (`rear`), out of the way to the cabins.
 */
function buildBureau(b: GeoBuilder, lamps: GeoBuilder, r: Rect, tier: number, rear = false): void {
  const y = FLOOR_Y;
  const p = new WallPiece(r, rear);
  const { oc, ac, w, d, face, a0, a1 } = p;
  if (tier <= 0) {
    // A crate and a battered trunk side by side, waiting to be unpacked (the trunk's iron band stands proud).
    const crate = Math.min(0.42, d * 0.4);
    p.box(b, oc, y + 0.22, a0 + 0.02 + crate / 2, w - 0.02, 0.44, crate, '#A98D6F', { pattern: rear ? PATTERN.stripesX : PATTERN.stripesZ, color2: '#9C8264', scale: 0.12, shade: 0.8, surface: 'wood' });
    const trunk0 = a0 + crate + 0.06;
    p.box(b, oc, y + 0.18, (trunk0 + a1 - 0.02) / 2, w - 0.04, 0.36, a1 - 0.02 - trunk0, '#7C5A45', { shade: 0.8, surface: 'leather' });
    p.box(b, oc, y + 0.37, (trunk0 + a1 - 0.02) / 2, w - 0.02, 0.03, a1 - trunk0, PALETTE.iron, FLAT);
    return;
  }
  if (tier === 1) {
    p.box(b, oc, y + 0.5, ac, w, 1.0, d - 0.1, PALETTE.oakMid, { shade: 0.8, surface: 'wood' });
    p.box(b, face + 0.006, y + 0.5, ac, 0.012, 0.9, 0.01, '#A08868', FLAT);
    for (const da of [-0.12, 0.12]) p.sphere(b, face + 0.02, y + 0.55, ac + da, 0.02, PALETTE.iron, 0);
    return;
  }
  if (tier === 2) {
    // A bookcase, full of colour.
    p.box(b, oc, y + 0.55, ac, w, 1.1, d - 0.1, PALETTE.walnut, { shade: 0.8, surface: 'varnish' });
    const spines = ['#C0485C', '#5E7FA0', '#E5B452', '#6E9C86', '#8E6A8C', '#E08A6E'];
    for (let shelf = 0; shelf < 3; shelf++) {
      let a = a0 + 0.12;
      let k = shelf * 2;
      while (a < a1 - 0.16) {
        const bw = 0.05 + ((k * 7) % 4) * 0.012;
        p.box(b, face - 0.03, y + 0.22 + shelf * 0.32, a + bw / 2, 0.04, 0.24, bw, spines[k % spines.length], FLAT);
        a += bw + 0.008;
        k++;
      }
    }
    return;
  }
  if (tier === 3) {
    // A bureau with drawers and a green-shaded banker's lamp.
    p.box(b, oc, y + 0.4, ac, w, 0.8, d - 0.1, PALETTE.walnut, { shade: 0.8, surface: 'varnish' });
    for (let i = 0; i < 3; i++) {
      p.box(b, face + 0.006, y + 0.16 + i * 0.22, ac, 0.012, 0.18, d - 0.3, PALETTE.walnutDark, FLAT);
      p.sphere(b, face + 0.02, y + 0.16 + i * 0.22, ac, 0.018, PALETTE.brass, 0, 1, { shade: 1, surface: 'brass' });
    }
    p.box(b, oc, y + 0.815, ac, w + 0.02, 0.03, d - 0.08, '#3E5F4E', { shade: 1, surface: 'leather' });
    p.upright(b, oc, y + 0.9, a0 + 0.3, 0.014, 0.05, 0.14, PALETTE.brass, 8, { surface: 'brass' });
    p.upright(lamps, oc, y + 1.0, a0 + 0.3, 0.07, 0.1, 0.06, '#3F8A5E', 12, { shade: 0.9 });
    return;
  }
  buildPiano(b, lamps, r, tier, rear);
}

/** An upright piano: black lacquer (ivory and gold in the Royal Suite), its keys toward the room. */
function buildPiano(b: GeoBuilder, lamps: GeoBuilder, r: Rect, tier: number, rear = false): void {
  const y = FLOOR_Y;
  const p = new WallPiece(r, rear);
  const { oc, ac, w, d, face, a0 } = p;
  const body = tier >= 5 ? '#F2EDE4' : '#1C1A20';
  const trim = PALETTE.gold;
  p.box(b, oc, y + 0.62, ac, w, 1.24, d - 0.1, body, { shade: 0.85, surface: 'varnish' });
  // The keyboard stands only 10 cm proud of the case: nothing to walk round.
  p.box(b, face + 0.05, y + 0.72, ac, 0.1, 0.06, d - 0.14, body, { shade: 1, surface: 'varnish' });
  p.box(b, face + 0.065, y + 0.755, ac, 0.06, 0.012, d - 0.2, '#F7F4EC', FLAT);
  for (let i = 0; i < 7; i++) p.box(b, face + 0.06, y + 0.768, a0 + 0.2 + i * ((d - 0.4) / 6), 0.04, 0.012, 0.03, '#1A1A1A', FLAT);
  p.box(b, face + 0.006, y + 1.1, ac, 0.012, 0.03, d - 0.12, trim, { shade: 1, surface: 'brass' });
  p.box(b, face + 0.006, y + 0.35, ac, 0.012, 0.03, d - 0.12, trim, { shade: 1, surface: 'brass' });
  // Music stand, and candles (a candelabra in the Royal Suite).
  p.box(b, face - 0.03, y + 0.95, ac, 0.02, 0.2, 0.36, '#F4EEDC', FLAT);
  const candles = tier >= 5 ? [-0.3, -0.15, 0.15, 0.3] : [-0.3, 0.3];
  for (const da of candles) {
    p.upright(b, oc, y + 1.3, ac + da, 0.02, 0.03, 0.08, trim, 8, { surface: 'brass' });
    p.upright(lamps, oc, y + 1.39, ac + da, 0.014, 0.014, 0.1, '#FFF1D0', 8);
  }
}

/**
 * What a cabin's class adds, placed where it can never touch the cleaning pad, the mess or the tip pile: a
 * writing desk with a reading lamp on the corridor wall past the door (Business and up), and at the foot of the
 * bed a stool with a hurricane lantern (Basic), a luggage bench (Comfort), a minibar (Business), a velvet ottoman
 * and champagne on ice (First) or a slipper bath (Royal).
 */
/**
 * De-Slop B4 ("rooms that each feel lived in"): each room's own fixed set, chosen by its index (data, never game
 * randomness): a shade of the class's bedding, a rag rug or none on the repaired boards, and something by the bed
 * (a book, an alarm clock, a folded paper, a tin mug). Nothing stands in a walkway: the rug is flat, the bedside
 * thing sits on the stool or nightstand.
 */
const ROOM_SETS: readonly { shade: number; rug: string | null; bedside: BedsideThing }[] = [
  { shade: 0, rug: '#B5553F', bedside: 'book' },
  { shade: 24, rug: null, bedside: 'clock' },
  { shade: -18, rug: '#4F7A8C', bedside: 'paper' },
  { shade: 8, rug: null, bedside: 'mug' },
  { shade: -6, rug: '#8C7A3E', bedside: 'book' },
  { shade: 30, rug: null, bedside: 'clock' },
];
type BedsideThing = 'book' | 'clock' | 'paper' | 'mug';
const roomSet = (index: number): (typeof ROOM_SETS)[number] => ROOM_SETS[((index % ROOM_SETS.length) + ROOM_SETS.length) % ROOM_SETS.length];

/** A small thing set down beside the bed at (x, top, z): stands on whatever surface is there. */
function bedsideThing(b: GeoBuilder, kind: BedsideThing, x: number, top: number, z: number): void {
  b.object(`room:${kind}`);
  if (kind === 'book') {
    b.box(x, top + 0.012, z, 0.11, 0.024, 0.08, '#7A2E2A', 0, { shade: 0.95, surface: 'fabric' });
    b.box(x + 0.005, top + 0.034, z - 0.004, 0.1, 0.02, 0.072, '#2F5A6E', 0, { shade: 0.95, surface: 'fabric' });
  } else if (kind === 'clock') {
    b.cylinder(x, top + 0.045, z, 0.042, 0.042, 0.03, PALETTE.brass, 14, 'x', { surface: 'brass' });
    b.cylinder(x + 0.016, top + 0.045, z, 0.034, 0.034, 0.004, '#FBF6EA', 14, 'x', FLAT);
    for (const dz of [-0.026, 0.026]) b.sphere(x, top + 0.094, z + dz, 0.014, PALETTE.brass, 0);
    for (const dz of [-0.024, 0.024]) b.box(x, top + 0.008, z + dz, 0.02, 0.016, 0.01, PALETTE.iron, 0, FLAT);
  } else if (kind === 'paper') {
    // A folded paper: two leaves, the top one a little turned (the masthead's grey on its edge).
    b.box(x, top + 0.006, z, 0.13, 0.012, 0.09, '#EFE9DA', 0, FLAT);
    b.add(new THREE.BoxGeometry(0.12, 0.01, 0.085), '#D9D3C4', x + 0.01, top + 0.017, z - 0.006, 0, 0.18, 0, FLAT);
  } else {
    b.cylinder(x, top + 0.035, z, 0.03, 0.028, 0.07, '#E7E3DA', 12, 'y', { shade: 0.95 });
    b.cylinder(x, top + 0.0705, z, 0.024, 0.024, 0.002, '#6B4A2E', 12, 'y', FLAT);
    b.add(new THREE.TorusGeometry(0.018, 0.006, 6, 10, Math.PI).rotateZ(-Math.PI / 2), '#E7E3DA', x, top + 0.04, z + 0.03, 0, Math.PI / 2, 0, { shade: 0.95 });
  }
  b.endObject();
}

/** The room's shade of the class's bedding (De-Slop B4): no two rooms side by side look stamped out. */
export function roomBedding(color: string, index: number): string {
  return shadeHex(color, roomSet(index).shade);
}

/** The rag rug's thickness over the floor. */
const RAG_RUG_TOP = 0.012;
/** The rag rug beside the bed in every other repaired Basic room (De-Slop B4), or null; with its 8 mm overhang. */
function ragRug(cabin: CabinLayout, tier: number): Rect | null {
  if (tier !== 1 || !roomSet(cabin.index).rug || cabin.style !== 'berth') return null;
  const bed = cabin.bed;
  const rx1 = bed.x0 - 0.12;
  const rx0 = Math.max(PARTITION_X1 + 0.14, rx1 - 0.62);
  const rz0 = bed.z0 + 0.38;
  const rz1 = Math.min(bed.z1 - 0.06, rz0 + 0.9);
  return rx1 - rx0 > 0.3 && rz1 - rz0 > 0.4 ? rect(rx0 - 0.008, rz0 - 0.008, rx1 + 0.008, rz1 + 0.008) : null;
}

function buildClassDressing(b: GeoBuilder, lamps: GeoBuilder, cabin: CabinLayout, tier: number, theme: CarriageTheme): void {
  const y = FLOOR_Y;
  const room = cabin.room;
  const bed = cabin.bed;
  const set = roomSet(cabin.index);
  // A rag rug beside the bed on the repaired boards, in every other room (the fitted carpets of Comfort and up
  // already dress the floor; the run-down tier has none).
  const rug = ragRug(cabin, tier);
  if (rug && set.rug) {
    b.object('room:rug');
    b.slab(rug, y, y + RAG_RUG_TOP, set.rug, 0, 0, { pattern: PATTERN.stripesX, color2: shadeHex(set.rug, 34), scale: 0.09, shade: 0.95, surface: 'fabric', detail: 'wool' });
    b.endObject();
  }
  // Session 17: no hanging lights. The roof is cut away, so a lamp on a wire hung from nothing above the walls
  // (and threw a dark disc onto the floor). Each class's light stands on its furniture instead: a lantern on the
  // stool, a reading lamp on the desk, a lamp on the lounge table, a candelabra on the dinner table.

  // Business and up: a writing desk on the corridor wall, past the door, with a reading lamp (never longer
  // than a desk, however long the suite).
  if (tier >= 3) {
    const z0 = cabin.door[1] + 0.06;
    const z1 = Math.min(room.z1 - 0.05, z0 + 0.95);
    if (z1 - z0 > 0.3) {
      const x0 = PARTITION_X1 + 0.005;
      const x1 = x0 + 0.26;
      const zc = (z0 + z1) / 2;
      b.object('class:desk');
      lamps.object('class:desk~glow');
      b.box((x0 + x1) / 2, y + 0.7, zc, x1 - x0, 0.04, z1 - z0, tier >= 4 ? PALETTE.walnutDark : PALETTE.walnut, 0, { shade: 1, surface: 'varnish' });
      b.box(x0 + 0.02, y + 0.6, zc, 0.03, 0.16, z1 - z0 - 0.1, tier >= 4 ? PALETTE.gold : PALETTE.walnutDark, 0, { shade: 0.9, surface: tier >= 4 ? 'brass' : 'varnish' });
      b.box((x0 + x1) / 2 + 0.02, y + 0.726, zc - 0.05, 0.14, 0.012, 0.18, '#F1EAD8', 0, FLAT);
      b.cylinder(x0 + 0.1, y + 0.78, z1 - 0.1, 0.012, 0.035, 0.12, PALETTE.brass, 8, 'y', { surface: 'brass' });
      lamps.cylinder(x0 + 0.1, y + 0.87, z1 - 0.1, 0.045, 0.07, 0.06, tier >= 4 ? '#F6E6BD' : '#3F8A5E', 12, 'y', { shade: 0.9 });
      b.endObject();
      lamps.endObject();
    }
  }

  // At the foot of the bed (in a suite, just there: the lounge is further on).
  const fz0 = bed.z1 + 0.05;
  const fz1 = Math.min(room.z1 - 0.04, fz0 + 0.62);
  if (fz1 - fz0 < 0.3) return;
  const fzc = (fz0 + fz1) / 2;
  const fd = fz1 - fz0;
  if (tier <= 1) {
    b.object('class:stool');
    lamps.object('class:stool~glow');
    const sx = bed.x0 + 0.35;
    b.cylinder(sx, y + 0.4, fzc, 0.16, 0.16, 0.04, tier <= 0 ? '#9C8570' : PALETTE.oakMid, 12, 'y', { surface: 'wood' });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      b.cylinder(sx + Math.cos(a) * 0.1, y + 0.2, fzc + Math.sin(a) * 0.1, 0.015, 0.015, 0.4, tier <= 0 ? '#8E7560' : PALETTE.walnut, 6, 'y', { surface: 'wood' });
    }
    // The berth's light: a hurricane lantern on the stool (iron, then brass once repaired), its glass lit.
    const metal = tier <= 0 ? PALETTE.iron : PALETTE.brass;
    const lx = sx - 0.04;
    b.cylinder(lx, y + 0.435, fzc, 0.05, 0.055, 0.03, metal, 10, 'y', { surface: tier <= 0 ? 'matte' : 'brass' });
    lamps.cylinder(lx, y + 0.5, fzc, 0.032, 0.04, 0.1, PALETTE.lampShade, 10, 'y', { shade: 0.95 });
    b.cylinder(lx, y + 0.565, fzc, 0.045, 0.03, 0.03, metal, 10, 'y', { surface: tier <= 0 ? 'matte' : 'brass' });
    b.cylinder(lx, y + 0.6, fzc, 0.006, 0.006, 0.05, metal, 4);
    b.endObject();
    lamps.endObject();
    // De-Slop B4: the room's own thing on the stool beside the lantern (a repaired room is someone's).
    if (tier >= 1) bedsideThing(b, set.bedside, sx + 0.075, y + 0.42, fzc + 0.02);
    return;
  }
  if (tier === 2) {
    // A luggage bench: oak slats on brass legs, with a little case in the carriage's colour.
    const lx0 = bed.x0 + 0.1;
    const lx1 = Math.min(bed.x1 - 0.1, lx0 + 0.8);
    const ld = Math.min(fd, 0.34);
    b.object('class:bench');
    b.box((lx0 + lx1) / 2, y + 0.38, fzc, lx1 - lx0, 0.04, ld, PALETTE.oakMid, 0, { shade: 0.9, surface: 'varnish' });
    for (const lx of [lx0 + 0.05, lx1 - 0.05]) for (const dz of [-ld / 2 + 0.05, ld / 2 - 0.05]) b.cylinder(lx, y + 0.18, fzc + dz, 0.016, 0.016, 0.36, PALETTE.brass, 6, 'y', { surface: 'brass' });
    const cx = lx0 + 0.3;
    b.rounded(cx, y + 0.511, fzc, 0.44, 0.22, ld - 0.08, 0.04, theme.deep, { shade: 0.9, surface: 'leather' });
    b.box(cx, y + 0.635, fzc, 0.12, 0.025, 0.03, PALETTE.brass, 0, { shade: 1, surface: 'brass' });
    // Session 38: Comfort keeps the berths' rooms, so its light is a little lamp with a fabric shade on the bench.
    if (lx1 - lx0 > 0.68) {
      const lampX = lx1 - 0.1;
      lamps.object('class:bench~glow');
      b.cylinder(lampX, y + 0.41, fzc, 0.045, 0.055, 0.02, PALETTE.brass, 10, 'y', { surface: 'brass' });
      b.cylinder(lampX, y + 0.5, fzc, 0.01, 0.01, 0.17, PALETTE.brass, 6, 'y', { surface: 'brass' });
      lamps.cylinder(lampX, y + 0.62, fzc, 0.05, 0.08, 0.1, '#F3E3C2', 12, 'y', { shade: 0.95 });
      lamps.endObject();
    }
    b.endObject();
    return;
  }
  if (tier === 3) {
    // A minibar: a little walnut fridge with a bottle and glasses on top.
    const mx0 = bed.x0 + 0.12;
    const mx1 = mx0 + 0.44;
    b.object('class:minibar');
    b.box((mx0 + mx1) / 2, y + 0.25, fzc, mx1 - mx0, 0.5, Math.min(fd, 0.42), PALETTE.walnut, 0, { shade: 0.8, surface: 'varnish' });
    b.box((mx0 + mx1) / 2, y + 0.25, fzc - Math.min(fd, 0.42) / 2 - 0.006, mx1 - mx0 - 0.08, 0.36, 0.012, '#B8C4CF', 0, { shade: 1, surface: 'steel' });
    b.cylinder(mx0 + 0.12, y + 0.6, fzc, 0.035, 0.035, 0.2, '#3E5F4E', 10, 'y', { surface: 'glass' });
    for (const dx of [0.24, 0.32]) b.cylinder(mx0 + dx, y + 0.54, fzc, 0.02, 0.018, 0.08, '#E8EEF2', 8, 'y', { surface: 'glass' });
    b.endObject();
    return;
  }
  if (tier === 4) {
    // A velvet ottoman and champagne on ice.
    b.object('class:ottoman');
    b.rounded(bed.x0 + 0.38, y + 0.2, fzc, 0.52, 0.4, Math.min(fd, 0.36), 0.08, theme.blanket, { shade: 0.85, surface: 'velvet' });
    for (const dx of [-0.2, 0.2]) b.sphere(bed.x0 + 0.38 + dx, y + 0.03, fzc, 0.03, PALETTE.gold, 0, 1, { shade: 1, surface: 'brass' });
    b.object('class:champagne');
    const bx = bed.x1 - 0.2;
    b.cylinder(bx, y + 0.3, fzc, 0.04, 0.06, 0.6, PALETTE.gold, 10, 'y', { surface: 'brass' });
    b.cylinder(bx, y + 0.66, fzc, 0.11, 0.09, 0.16, PALETTE.chrome, 14, 'y', { shade: 0.9, surface: 'steel' });
    b.cylinder(bx, y + 0.78, fzc + 0.01, 0.04, 0.04, 0.2, '#1F4A34', 10, 'y', { surface: 'glass' });
    b.cylinder(bx, y + 0.9, fzc + 0.01, 0.018, 0.026, 0.05, PALETTE.gold, 8, 'y', { surface: 'brass' });
    b.endObject();
    return;
  }
  // The Royal Suite's private bath (fix list 5.1): a slipper tub on gold claw feet lengthwise along the window wall,
  // a step past the bed's foot, a gold tap at its end and a folded towel on its rim.
  const tub = royalBathRect(bed);
  if (tub.z1 > room.z1 - 0.04) return;
  b.object('class:bath');
  const tcx = (tub.x0 + tub.x1) / 2;
  const tcz = (tub.z0 + tub.z1) / 2;
  const tw = tub.x1 - tub.x0 - 0.04;
  const tl = tub.z1 - tub.z0 - 0.04;
  b.rounded(tcx, y + 0.3, tcz, tw, 0.4, tl, 0.2, '#F7F4EE', { shade: 0.85, surface: 'ceramic' });
  b.rounded(tcx, y + 0.505, tcz, tw - 0.02, 0.03, tl - 0.02, 0.19, PALETTE.gold, { shade: 1, surface: 'brass' });
  b.rounded(tcx, y + 0.525, tcz, tw - 0.14, 0.02, tl - 0.14, 0.14, '#BFE0EC', { shade: 1, surface: 'glass' });
  for (const dx of [-tw / 2 + 0.1, tw / 2 - 0.1]) for (const dz of [-tl / 2 + 0.12, tl / 2 - 0.12]) b.sphere(tcx + dx, y + 0.05, tcz + dz, 0.045, PALETTE.gold, 0, 1, { shade: 1, surface: 'brass' });
  b.cylinder(tcx, y + 0.62, tub.z1 - 0.1, 0.016, 0.016, 0.2, PALETTE.gold, 6, 'y', { surface: 'brass' });
  b.box(tcx, y + 0.53, tub.z0 + 0.2, 0.16, 0.05, 0.24, theme.blanket, 0, { shade: 0.95, surface: 'fabric' });
  b.endObject();
}

/**
 * A grand piano's case seen from above: x 0..w across (the spine at 0), z 0..l from the keyboard to the
 * tail, top at y 0 and `h` deep below it. A fresh geometry each call (GeoBuilder.add bakes it in place).
 */
function grandPianoGeometry(w: number, l: number, h: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0, l * 0.9);
  shape.quadraticCurveTo(0, l, w * 0.18, l);
  shape.bezierCurveTo(w * 0.42, l, w * 0.48, l * 0.72, w * 0.62, l * 0.55);
  shape.bezierCurveTo(w * 0.78, l * 0.38, w, l * 0.38, w, l * 0.22);
  shape.lineTo(w, 0);
  shape.lineTo(0, 0);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 14 });
  // Shape (u, v) → floor (x, z); the extrusion runs downward from y 0.
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

/** The upper bunk's mattress top (Phase 1): low enough that the camera still sees the room's floor past it. */
export const BUNK_TOP = 0.94;
/** How far back from the head of the bed the upper bunk starts. */
export const BUNK_FRONT_GAP = 0.5;

/**
 * Phase 1, the Family Sleeper: an upper bunk over the bed (the child's), on four posts with a guard rail along the
 * room side and a ladder at the foot. Iron at tier 0, then the room's wood; the blanket in the carriage's warm colours.
 */
function buildBunk(b: GeoBuilder, r: Rect, theme: CarriageTheme, tier: number): void {
  const y = FLOOR_Y;
  const frame = tier <= 0 ? PALETTE.iron : tier >= 3 ? PALETTE.walnutDark : PALETTE.walnut;
  const w = r.x1 - r.x0;
  const cx = (r.x0 + r.x1) / 2;
  const inset = 0.05;
  const top = y + BUNK_TOP;
  // The child's bunk is shorter than the bed under it and stands over its foot end, so the floor in front of the
  // room (the nook's pads, the doorway) stays in the camera's view.
  r = { ...r, z0: r.z0 + BUNK_FRONT_GAP };
  // Posts at the four corners, from the floor to just above the rail.
  for (const px of [r.x0 + inset, r.x1 - inset]) for (const pz of [r.z0 + inset, r.z1 - inset]) b.box(px, (y + top + 0.12) / 2, pz, 0.05, top + 0.12 - y, 0.05, frame, 0, FLAT);
  // The upper frame, its mattress, a blanket and a small pillow at the head.
  b.slab({ x0: r.x0 + inset, z0: r.z0 + inset, x1: r.x1 - inset, z1: r.z1 - inset }, top - 0.12, top - 0.07, frame, 0, 0, FLAT);
  b.slab({ x0: r.x0 + 0.08, z0: r.z0 + 0.08, x1: r.x1 - 0.08, z1: r.z1 - 0.08 }, top - 0.07, top - 0.01, tier <= 0 ? '#BFB49C' : PALETTE.mattress, 0, 0.03, { shade: 0.92 });
  const blanket = tier <= 0 ? PALETTE.greyWool : theme.blanket;
  b.add(softSlab(w - 0.14, 0.03, (r.z1 - r.z0) * 0.62, { radius: 0.014, puff: 0.006, wrinkle: 0.006, seed: tier + 3 }), blanket, cx, top + 0.005, r.z0 + (r.z1 - r.z0) * 0.62, 0, 0, 0, { shade: 0.95, surface: 'fabric', detail: 'wool' });
  b.rounded(cx, top + 0.04, r.z0 + 0.24, w - 0.34, 0.06, 0.22, 0.04, tier <= 0 ? '#D3C8B0' : '#FBF6EC', { shade: 0.95 });
  // A guard rail on the room side (toward the corridor), leaving the foot open for the ladder.
  b.box(r.x0 + inset, top + 0.09, r.z0 + (r.z1 - r.z0) * 0.4, 0.035, 0.035, (r.z1 - r.z0) * 0.68, frame, 0, FLAT);
  // The ladder at the foot: two rails and three rungs.
  const lz = r.z1 - inset;
  for (const lx of [r.x0 + 0.12, r.x0 + 0.38]) b.box(lx, (y + top) / 2, lz + 0.02, 0.03, top - y, 0.03, frame, 0, FLAT);
  for (let i = 1; i <= 3; i++) b.box(r.x0 + 0.25, y + (top - y) * (i / 4), lz + 0.02, 0.28, 0.025, 0.03, frame, 0, FLAT);
  // The painted band on the foot, its top just under the frame's (level with it, the two flickered in the classic look).
  if (tier >= 2) b.box(cx, top - 0.105, r.z1 - inset, w - 0.1, 0.05, 0.02, theme.deep, 0, FLAT);
}

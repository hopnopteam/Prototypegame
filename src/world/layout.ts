import { CUTAWAY_FRONT, CUTAWAY_SIDE, FIRST_PERSON, FPS } from '../config/cameraStyle';
import { ACTIVE_ROUTE, routeItem, type RouteLayout } from '../config/routes';
import { rect, type CarriageType, type ItemKind, type Rect, type Vec2, type VenueKind } from '../core/types';

/**
 * Carriage floor plans as pure data: rooms, doorways, furniture footprints, walls, nav nodes and anchors.
 * The renderer, collision, pathfinding and gameplay all read these, so what you see is what you walk.
 * Local coordinates: x across the carriage (+x = platform side), z along it (0 = front end).
 */

/**
 * Session 20 (owner: "no single train is this wide… the train feeling so wide just feels off"): carriages are
 * 18 m long and 5 m wide (were 14 m by 6.4 m). About the same floor to walk on, in a train's proportions.
 */
/** Session 64: where a small room's tips lie, from its front wall and beside the bed (in the camera's view). */
const TIP_FROM_FRONT = 0.42;
/** …and clear of the room's own pad (a short room brings the two together: the tips then go nearer the bed). */
const TIP_HEART_CLEAR = 0.66;
const TIP_BESIDE_BED = 0.62;
export const CARRIAGE_LENGTH = 18;
export const GANGWAY_LENGTH = 1.2;
export const CARRIAGE_PITCH = CARRIAGE_LENGTH + GANGWAY_LENGTH;
/**
 * Half the carriage's width. Session 14 (owner: "a bit wider so there's more breathing area"): 5.4 m across
 * (was 4.4). Session 19: 6.4 m. Session 20: 5 m, the length doing the work (see CARRIAGE_LENGTH).
 */
export const HALF_WIDTH = 2.5;
export const WALL = 0.16;
export const INNER = HALF_WIDTH - WALL;
/**
 * How far each outer wall has moved since the floor plans were drawn (at 5.4 m; inward now): furniture that
 * stands against an outer wall moves with it (`out`), so it keeps its size.
 */
const GROW = HALF_WIDTH - 2.7;
/** An x drawn against an outer wall, moved out with that wall (left of the middle moves left, right moves right). */
const out = (x: number): number => (x < 0 ? x - GROW : x + GROW);
/**
 * Corridor runs along the left; rooms sit to the right of this partition. Session 15 (owner: "make more room
 * to walk around"): 1.62 m (was 1.44), so two people pass without either stopping. Session 20: 1.6 m, rooms
 * 2.94 m deep and longer along the train.
 */
export const PARTITION_X0 = -0.74;
export const PARTITION_X1 = -0.6;
/**
 * How far into the corridor a guest's shoes stand from their cabin's partition (metres). The partition is as tall as
 * the outer walls, so the floor just behind it is out of the camera's sight: past 0.6 m the pair is in full view
 * (owner: "I am not able to see shoes at all"; tests/visibility.test.ts).
 */
export const SHOE_FROM_PARTITION = 0.68;
/**
 * Room doorways: wide and in the middle of the room's wall, so you walk straight in onto the room's work spot
 * without threading a needle (bi-parting doors slide into the wall on both sides as you come).
 */
export const ROOM_DOOR_WIDTH = 1.4;
/** A doorway centred on a room's corridor wall. */
const centredDoor = (z0: number, z1: number): [number, number] => [(z0 + z1) / 2 - ROOM_DOOR_WIDTH / 2, (z0 + z1) / 2 + ROOM_DOOR_WIDTH / 2];
/** The first-person build (config/cameraStyle.ts) raises every wall to a room's height under a ceiling. */
export const EXTERIOR_WALL_HEIGHT = FIRST_PERSON ? FPS.wallHeight : 1.1;
/**
 * Walls between rooms (owner: "the walls of the rooms higher… objects in the room are exceeding the wall… like My
 * Perfect Hotel, walls correctly proportioned"): as tall as the outer walls, so beds, wardrobes and the four-poster
 * stand inside their room instead of over a fence. Session 15 had cut them to knee height so the floor behind each
 * stayed in view; the jobs and prices now float over the furniture as badges and markers drawn over the walls, so a
 * strip of floor behind a wall can go out of sight. Only the rear end wall, which faces the camera, stays a sill.
 */
export const INTERIOR_WALL_HEIGHT = EXTERIOR_WALL_HEIGHT;
/**
 * Room doors (session 16): two hinged leaves per doorway that swing into the room (the partition beside a
 * doorway is too short for sliding leaves to clear it). A hinge sits `hingeInset` inside its door post, the
 * leaves meet with `meetGap` between them, an open door swings `swing` radians, a leaf is `thickness` thick.
 * `tests/doors.test.ts` sweeps every leaf through its swing in every floor plan.
 */
export const ROOM_DOOR = { hingeInset: 0.04, meetGap: 0.01, swing: Math.PI * 0.49, thickness: 0.035 };
/**
 * The rear end wall faces the camera (it looks down the train from the back): cut down to a low sill so the
 * end of every carriage, where its improvement and staff tiles stand, is in full view.
 */
export const CUTAWAY_WALL_HEIGHT = FIRST_PERSON ? FPS.wallHeight : 0.36;
/**
 * Walls along the train between the corridor and the rooms: as tall as the rest, except in the side-view camera build
 * (session 59b), where the camera looks across them and they are cut to waist height so the corridor stays in view.
 */
export const PARTITION_HEIGHT = CUTAWAY_SIDE ? 0.5 : INTERIOR_WALL_HEIGHT;
export const GANGWAY_HALF = 0.7;
export const DOOR_Z0 = 0.8;
export const DOOR_Z1 = 2.2;
export const LOCOMOTIVE_LENGTH = 10;
/** Where a café table's serve pad stands, across the aisle from the centre line (the tables are at ±1.3). */
const CAFE_SERVE_X = 0.62;
export const REAR_DECK_LENGTH = 2.4;
/**
 * Depth of the rear vestibule; everything else in a carriage ends before it. Deep enough (session 15, was
 * 1.3 m) for the improvement and staff tiles either side of the gangway to stand clear of every wall.
 */
export const REAR_VESTIBULE = 1.5;
/** Where the rear vestibule's tiles stand: either side of the gangway, in full view (see tests/visibility). */
export const REAR_TILE_Z = CARRIAGE_LENGTH - 0.95;
export const REAR_TILE_X = 1.35;
export const INTERIOR_END = CARRIAGE_LENGTH - REAR_VESTIBULE - 0.06;
export const PLATFORM_X0 = HALF_WIDTH + 0.25;
/**
 * Session 55 (owner: "the station has to be bigger… organised"): 7.6 m across (was 6.5; any wider and the back lane
 * leaves the portrait camera's view), in four lanes from the train out (the edge
 * with the queues, the work lane, a clear walkway, the back lane against the railing): world/platformLayout.ts.
 */
export const PLATFORM_WIDTH = 7.6;

/** Session 53: the Family Sleeper's lounge (the second entrance, with its own check-in desk), its desk and line. */
export const BATHROOM_FRONT = 5.3;
/** Session 53: the washroom car's short lounge, its two toilet rooms, the shower room, the cubicle and the tray. */
/** Owner (1 Dec): the washrooms at a comfortable size (× their natural length) behind the washroom lounge. */
export const WASHROOM_ROOM_SCALE = 1.15;
/** The lounge's basins along the outer wall (their middles) and its second bench (from, to). */
export const LOUNGE_BASINS = [3.7, 4.75, 5.8];
export const LOUNGE_BENCH: [number, number] = [4.3, 5.9];
export const TOILET_LENGTH = 2.3;
export const SHOWER_LENGTH = 2.8;
export const CUBICLE_X0 = 0.95;
export const CUBICLE_DEPTH = 1.1;
export const SHOWER_X0 = 1.35;
export const SIDE_DESK = { x0: 0.85, z0: 2.4, x1: 1.55, z1: 3.7 };
export const SIDE_QUEUE_SLOTS: Vec2[] = [{ x: 2.0, z: 3.05 }, { x: 2.0, z: 2.35 }];
/** The Family Sleeper's desk line past its two places: the lounge's corner on the lake side, off every walkway (G1). */
export const SIDE_QUEUE_OVERFLOW: Vec2[] = [{ x: -1.05, z: 1.75 }, { x: -1.6, z: 1.8 }, { x: -1.05, z: 2.3 }, { x: -1.6, z: 2.35 }];

/** The lobby queue: slot 0 at the desk, a row across the lobby, then back along a second row. */
export const QUEUE_SLOTS: Vec2[] = [
  { x: -0.3, z: 3.0 }, { x: 0.42, z: 3.0 }, { x: 1.14, z: 3.0 },
  { x: 1.14, z: 3.8 }, { x: 0.42, z: 3.8 }, { x: -0.3, z: 3.8 },
];

export type PropKind =
  | 'bed' | 'desk' | 'urn' | 'linen' | 'rack' | 'bin' | 'toilet' | 'sink' | 'bathtub' | 'cubicle' | 'shower'
  | 'shelfTowel' | 'shelfRoll' | 'crateBay' | 'bench' | 'luggageRack' | 'plant' | 'lamp' | 'washShelf'
  | 'closet' | 'laundry' | 'table' | 'sofa' | 'bureau' | 'armchair' | 'wardrobe' | 'grandPiano' | 'dining'
  // Session 20: the venue carriages' furniture.
  | 'counter' | 'espresso' | 'pastryCase' | 'cafeTable' | 'chair' | 'range' | 'pass' | 'diningTable' | 'bar'
  | 'stool' | 'domeSeat' | 'basket' | 'rope'
  // What menu and station tiles add to a venue (shown once bought; see VenueLayout.extras).
  | 'pastries' | 'beans' | 'wineRack' | 'aquarium' | 'bottles' | 'telescope'
  // Session 21: the cinema car, and the venues' furnishings by refit tier (config: each venue's builder below).
  | 'screen' | 'cinemaSeat' | 'projector' | 'concession' | 'popcornMachine' | 'candyCart' | 'speakers' | 'premiere'
  | 'planter' | 'crates' | 'sideboard' | 'banquette' | 'loungeChair' | 'sideTable' | 'wallBoard' | 'coatStand'
  | 'trolley' | 'reels' | 'cornerSofa'
  // Fix list 4.7: the back room at the end of a venue or the stores car (a pantry, a scullery, a cellar, a store).
  | 'backroom'
  // Fix list 4.8: the bar lounge's jukebox.
  | 'jukebox'
  // Phase 4, the Riviera's new carriages: the Kids' Play Car (a puppet theatre, the gelato freezer, play corners and
  // poufs for the parents), the Spa Car (massage tables, the robe rack, a little fountain) and the Pool Car (the pool,
  // loungers, the skimmer's rack, the towel cart, the lifeguard's chair).
  | 'puppetTheatre' | 'freezer' | 'play' | 'pouf' | 'massageTable' | 'robeRack' | 'fountain' | 'pool' | 'lounger' | 'skimmer'
  // The Riviera, second pass: the Beach Lounge's dressing, the Spa's and the Smoothie Bar's (variant says which).
  | 'beachDecor' | 'spaDecor' | 'barDecor'
  | 'towelCart' | 'lifeguardChair'
  // The menu and station tiles' pieces on the coast (world/UpgradeProps.ts): the play car's sundae cart and the puppet
  // theatre's show dressing, the spa's hot-stone warmers, the pool's cabanas.
  | 'sundaeCart' | 'puppetDressing' | 'stoneWarmer' | 'cabana';

export interface PropDef {
  kind: PropKind;
  rect: Rect;
  /** Which way the prop faces, for props that have a front. */
  facing?: 'left' | 'right' | 'front' | 'rear';
  /** Which venue a shared piece of furniture belongs to (a café sideboard holds cups, a bar's decanters). */
  variant?: string;
}

export interface WallBox extends Rect {
  height: number;
  kind: 'exterior' | 'interior';
}

export interface Connector {
  rect: Rect;
  /** Direction of travel through the connector; it is only narrowed across this axis. */
  axis: 'x' | 'z';
  /** Platform doors only open during station stops. */
  door?: boolean;
  /** Session 22: the doorway into this room (`cabin:2`, `bath:1`): shut, and walled off, while the room is locked. */
  room?: string;
}

/**
 * How a room is furnished, by class: a Basic berth (a narrow cot in a short room), a Comfort cabin, a Business
 * cabin (a double bed and an armchair), a First Class suite (a grand bed and a lounge), the Royal Suite (a
 * four-poster, a lounge, a piano and a dining table: the whole carriage).
 */
export type RoomStyle = 'berth' | 'cabin' | 'business' | 'first' | 'royal';

export interface CabinLayout {
  index: number;
  style: RoomStyle;
  room: Rect;
  doorZ: number;
  /** The doorway in the partition (z range); a sliding door fills it when nobody is near. */
  door: [number, number];
  bed: Rect;
  spots: Vec2[];
  center: Vec2;
  bedPose: Vec2;
  tipPile: Vec2;
  /** Session 64: where the tips lay before they moved into view (the run-down floor keeps its damage clear of it). */
  oldTip?: Vec2;
  corridorNode: string;
  node: string;
}

export interface BathroomLayout {
  index: number;
  room: Rect;
  doorZ: number;
  door: [number, number];
  restock: Vec2;
  useSpot: Vec2;
  node: string;
  useNode: string;
}

export interface DoorLayout {
  z0: number;
  z1: number;
  inside: Vec2;
  outside: Vec2;
  insideNode: string;
  outsideNode: string;
}

export interface NavNodeDef {
  id: string;
  x: number;
  z: number;
}

export interface NavEdgeDef {
  a: string;
  b: string;
  door?: boolean;
}

/**
 * A place a visiting guest sits in a venue carriage (session 20): a chair at a café or dining table, a bar stool,
 * a lounge armchair, a dome seat. `group` is the table, stool or row it opens with (one unlock tile each).
 */
export interface VenueSeatLayout {
  index: number;
  group: number;
  /** Where the guest sits (their root) and which way they face. */
  sit: Vec2;
  facing: number;
  /** Where the server stands to serve or clear (null at the café: guests carry their own cup). */
  serve: Vec2 | null;
  /** The nav node beside the seat: guests walk there, then sit. */
  node: string;
  /** The seat's height (a bar stool is taller than a chair). */
  top: number;
  /** Phase 4: lying down there (a spa's massage table), not sitting. */
  lie?: boolean;
  /** Phase 4, the Kids' Play Car: where the family's child plays while the parent sits. */
  play?: Vec2;
  /** Phase 4, the Pool Car: the lounger the swimmer climbs out onto (they swim at `sit`, then wait for a towel here). */
  rest?: Vec2;
  /** The Riviera, second pass: stretched out on a sun lounger (the Beach Lounge), not sat upright. */
  lounge?: boolean;
}

export interface VenueGroupLayout {
  index: number;
  /** Where its unlock tile stands while it is closed. */
  tile: Vec2;
  /** The furniture it opens (for the view: shown once open). */
  props: number[];
  /** Dining: the table's own takings pile. */
  cash: Vec2 | null;
}

export interface VenueLayout {
  kind: VenueKind;
  seats: VenueSeatLayout[];
  groups: VenueGroupLayout[];
  /** Where each item is made: the espresso machine, the pastry case, the range, the bar, the blanket basket. */
  stations: { item: ItemKind; pad: Vec2 }[];
  /** Café: the serve pad and the queue in front of it; dome: the usher pad and the rope queue. */
  counter: { pad: Vec2; queue: Vec2[]; facing: number } | null;
  /** Dining: where the chef leaves finished plates for the waiter. */
  pass: Vec2 | null;
  /** The venue's takings pile (café counter, bar, dome); dining tables keep their own. */
  cash: Vec2 | null;
  /** Groups open from the start (the rest open a tile at a time). */
  openGroups: number;
  /** Where the party meter hangs (bar) or the view is announced (dome), above the floor. */
  sign: Vec2 | null;
  /**
   * What a menu or station tile adds, by its unlock key (the pastries in the case, a second machine, the grand
   * piano): props that show (and block the way) only once bought.
   */
  extras: { key: string; props: number[] }[];
  /** The cinema: where the film is started (the projector's pad); the Kids' Play Car: where the puppet show starts. */
  projector: Vec2 | null;
  /** Phase 4, the Pool Car: the skimmer's pad, where the leaves are fished off the water. */
  skim: Vec2 | null;
  /** Phase 4, the Pool Car: the water's rect (the view draws it, animated). */
  water: Rect | null;
  /** The Riviera, second pass: the Beach Lounge's shallow lagoon (drawn at the sand's level, animated). */
  lagoon?: Rect | null;
  /** Rugs, runners and carpets this refit lays (Floors.ts draws them). */
  carpets: VenueCarpet[];
}

/** A venue's floor covering (session 21): each refit tier lays its own. */
/**
 * Fix list 5.4–5.5: the café's floors are tiles (cream and sage, then cream and mocha marble) and the dining car's
 * a claret carpet with a tiled kitchen, so the two never look alike.
 */
export type CarpetStyle = 'jute' | 'runner' | 'persian' | 'theatre' | 'checker' | 'kitchen' | 'wine' | 'claret' | 'terracotta' | 'forest' | 'moss' | 'tobacco' | 'dove'
  // Phase 4: the Kids' Play Car's soft play mat, the spa's pale stone, the pool deck's teak.
  | 'playmat' | 'stone' | 'deck' | 'deckPale'
  // The Riviera, second pass: the play car's sand floor, its boardwalk and soft foam tiles (and the beach's own sand).
  | 'sandfloor' | 'boardwalk' | 'foam' | 'foamCool';

export interface VenueCarpet {
  rect: Rect;
  style: CarpetStyle;
}

/**
 * Props that are not there yet in a venue: the tables, stools and rows still to buy, and the extras not
 * bought. They neither show nor block the way (their tile sits where they will stand).
 */
export function closedVenueProps(layout: CarriageLayout, open: readonly boolean[], keys: ReadonlySet<string>): Set<number> {
  const out = new Set<number>();
  const venue = layout.venue;
  if (!venue) return out;
  for (const g of venue.groups) if (!open[g.index]) for (const i of g.props) out.add(i);
  for (const e of venue.extras) if (!keys.has(e.key)) for (const i of e.props) out.add(i);
  return out;
}

/** The middle of what an extra adds (where its arrival sparkles), in carriage coordinates. */
export function extraCentre(layout: CarriageLayout, key: string): Vec2 | null {
  const e = layout.venue?.extras.find((x) => x.key === key);
  const p = e ? layout.props[e.props[0]] : undefined;
  return p ? { x: (p.rect.x0 + p.rect.x1) / 2, z: (p.rect.z0 + p.rect.z1) / 2 } : null;
}

export interface CarriageLayout {
  type: CarriageType;
  /**
   * Height of the side windows above the floor (bottom, top). Session 21: the venue carriages set theirs above the
   * table tops, like a real dining car (a table in front of a low window read as standing in it).
   */
  windowBand: [number, number];
  /** The venue carriages' tables, seats and stations (null in every other carriage). */
  venue: VenueLayout | null;
  length: number;
  rooms: Rect[];
  connectors: Connector[];
  blocked: Rect[];
  walls: WallBox[];
  props: PropDef[];
  cabins: CabinLayout[];
  bathrooms: BathroomLayout[];
  anchors: Record<string, Vec2>;
  queue: Vec2[];
  /** Where a desk's line waits past its places (third guest on), when the floor by the door is not open (G1). */
  queueOverflow?: Vec2[];
  /** The first-person build: the wall over each doorway, from the door's head to the ceiling (drawing only). */
  lintels?: WallBox[];
  nodes: NavNodeDef[];
  edges: NavEdgeDef[];
  doors: DoorLayout[];
  frontNode: string | null;
  rearNode: string;
}

class LayoutBuilder {
  readonly layout: CarriageLayout;

  constructor(type: CarriageType) {
    this.layout = {
      type, windowBand: [...DEFAULT_WINDOW_BAND], venue: null, length: CARRIAGE_LENGTH, rooms: [], connectors: [], blocked: [], walls: [], props: [],
      cabins: [], bathrooms: [], anchors: {}, queue: [], nodes: [], edges: [], doors: [], frontNode: null, rearNode: 'vest_rear',
    };
  }

  room(x0: number, z0: number, x1: number, z1: number): void {
    this.layout.rooms.push(rect(x0, z0, x1, z1));
  }

  connector(x0: number, z0: number, x1: number, z1: number, axis: 'x' | 'z', door = false, room?: string): void {
    this.layout.connectors.push(room ? { rect: rect(x0, z0, x1, z1), axis, door, room } : { rect: rect(x0, z0, x1, z1), axis, door });
  }

  prop(kind: PropKind, x0: number, z0: number, x1: number, z1: number, facing?: PropDef['facing'], blocks = true, variant?: string): number {
    const r = rect(x0, z0, x1, z1);
    this.layout.props.push(variant ? { kind, rect: r, facing, variant } : { kind, rect: r, facing });
    if (blocks) this.layout.blocked.push(r);
    return this.layout.props.length - 1;
  }

  wall(x0: number, z0: number, x1: number, z1: number, kind: WallBox['kind'] = 'interior', height = kind === 'exterior' ? EXTERIOR_WALL_HEIGHT : INTERIOR_WALL_HEIGHT): void {
    if (CUTAWAY_SIDE && z1 - z0 >= x1 - x0) {
      // The side view (session 59b): the platform-side wall faces the camera, the partitions along the train run
      // across its view; both are cut down so the rooms and the corridor read like a dollhouse with its front open.
      if (kind === 'exterior' && x0 > 0) height = Math.min(height, CUTAWAY_WALL_HEIGHT);
      else if (kind === 'interior') height = Math.min(height, PARTITION_HEIGHT);
    }
    this.layout.walls.push({ ...rect(x0, z0, x1, z1), height, kind });
  }

  /** The first-person build: closes the wall over a doorway (a wide opening stays open to the ceiling). */
  private lintel(x0: number, z0: number, x1: number, z1: number, kind: WallBox['kind']): void {
    if (x1 - x0 <= 0.05 || z1 - z0 <= 0.05 || Math.max(x1 - x0, z1 - z0) > 2.4) return;
    (this.layout.lintels ??= []).push({ ...rect(x0, z0, x1, z1), height: FPS.wallHeight, kind });
  }

  /** A wall along z from z0 to z1 at [x0,x1], leaving the given gaps open. */
  wallAlongZ(x0: number, x1: number, z0: number, z1: number, gaps: [number, number][], kind: WallBox['kind']): void {
    if (FIRST_PERSON) for (const [g0, g1] of gaps) this.lintel(x0, Math.max(z0, g0), x1, Math.min(z1, g1), kind);
    let cursor = z0;
    for (const [g0, g1] of [...gaps].sort((a, b) => a[0] - b[0])) {
      if (g0 > cursor) this.wall(x0, cursor, x1, g0, kind);
      cursor = Math.max(cursor, g1);
    }
    if (cursor < z1) this.wall(x0, cursor, x1, z1, kind);
  }

  /** A wall across x from x0 to x1 at [z0,z1], leaving the given gaps open. */
  wallAlongX(z0: number, z1: number, x0: number, x1: number, gaps: [number, number][], kind: WallBox['kind'], height?: number): void {
    if (FIRST_PERSON && (height === undefined || height >= FPS.wallHeight)) for (const [g0, g1] of gaps) this.lintel(Math.max(x0, g0), z0, Math.min(x1, g1), z1, kind);
    let cursor = x0;
    for (const [g0, g1] of [...gaps].sort((a, b) => a[0] - b[0])) {
      if (g0 > cursor) this.wall(cursor, z0, g0, z1, kind, height);
      cursor = Math.max(cursor, g1);
    }
    if (cursor < x1) this.wall(cursor, z0, x1, z1, kind, height);
  }

  node(id: string, x: number, z: number): string {
    this.layout.nodes.push({ id, x, z });
    return id;
  }

  edge(a: string, b: string, door = false): void {
    this.layout.edges.push({ a, b, door });
  }

  chain(...ids: string[]): void {
    for (let i = 1; i < ids.length; i++) this.edge(ids[i - 1], ids[i]);
  }

  anchor(name: string, x: number, z: number): void {
    this.layout.anchors[name] = { x, z };
  }

  /** Shell: exterior walls, end walls with gangway gaps, and platform doors. */
  shell(options: { frontGangway: boolean; doors: boolean }): void {
    const L = CARRIAGE_LENGTH;
    const doorGaps: [number, number][] = options.doors ? [[DOOR_Z0, DOOR_Z1]] : [];
    this.wallAlongZ(-HALF_WIDTH, -INNER, 0, L, [], 'exterior');
    this.wallAlongZ(INNER, HALF_WIDTH, 0, L, doorGaps, 'exterior');
    // End walls run between the side walls: the corners belong to the side walls alone (overlapping shells
    // would put two coplanar faces at every corner, which flicker).
    // Session 59: cut down too where the camera looks from the locomotive's end (the Showcase and MPH builds).
    this.wallAlongX(0, WALL, -INNER, INNER, options.frontGangway ? [[-GANGWAY_HALF, GANGWAY_HALF]] : [], 'exterior', CUTAWAY_FRONT ? CUTAWAY_WALL_HEIGHT : EXTERIOR_WALL_HEIGHT);
    this.wallAlongX(L - WALL, L, -INNER, INNER, [[-GANGWAY_HALF, GANGWAY_HALF]], 'exterior', CUTAWAY_WALL_HEIGHT);

    if (options.doors) {
      const doorZ = (DOOR_Z0 + DOOR_Z1) / 2;
      const inside = this.node('door_in', INNER - 0.9, doorZ);
      const outside = this.node('door_out', PLATFORM_X0 + 0.9, doorZ);
      this.edge(inside, outside, true);
      this.connector(INNER - 0.5, DOOR_Z0, PLATFORM_X0 + 0.6, DOOR_Z1, 'x', true);
      this.layout.doors.push({
        z0: DOOR_Z0, z1: DOOR_Z1,
        inside: { x: INNER - 0.9, z: doorZ }, outside: { x: PLATFORM_X0 + 0.9, z: doorZ },
        insideNode: inside, outsideNode: outside,
      });
    }
  }

  /** Front and rear vestibules with the gangway connectors. */
  vestibules(frontDepth: number): void {
    const L = CARRIAGE_LENGTH;
    if (frontDepth > 0) {
      this.room(-INNER, WALL, INNER, frontDepth);
      this.layout.frontNode = this.node('vest_front', 0, Math.max(WALL + 0.4, frontDepth * 0.5));
    }
    this.room(-INNER, L - REAR_VESTIBULE, INNER, L - WALL);
    this.node('vest_rear', 0, L - 0.6);
    // Rear gangway toward the next carriage (or the rear deck on the last carriage).
    this.connector(-GANGWAY_HALF, L - 0.8, GANGWAY_HALF, L + GANGWAY_LENGTH + 0.8, 'z');
  }

  /**
   * Rooms on the right of a corridor, between z0 and z1, furnished in a class's style. The corridor stays on
   * the left whatever the class (it is the way through the train); fewer, longer rooms as the class rises.
   */
  rooms(z0: number, z1: number, count: number, corridorEntryNode: string, style: RoomStyle): void {
    const len = (z1 - z0) / count;
    const partitionGaps: [number, number][] = [];
    this.connector(-INNER, z0 - 0.5, PARTITION_X0, z1 + 0.55, 'z');
    let previousCorridor = corridorEntryNode;

    for (let c = 0; c < count; c++) {
      const cz0 = z0 + c * len;
      const cz1 = cz0 + len;
      const [doorZ0, doorZ1] = centredDoor(cz0, cz1);
      const doorZ = (doorZ0 + doorZ1) / 2;
      partitionGaps.push([doorZ0, doorZ1]);

      // Divider wall at the front of each room (the last room also gets one at its rear).
      this.wall(PARTITION_X1, cz0 - 0.06, INNER, cz0 + 0.06);
      if (c === count - 1) this.wall(PARTITION_X1, cz1 - 0.06, INNER, cz1 + 0.06);

      const room = rect(PARTITION_X1, cz0 + 0.06, INNER, cz1 - 0.06);
      this.room(room.x0, room.z0, room.x1, room.z1);
      this.connector(PARTITION_X0 - 0.45, doorZ0, PARTITION_X1 + 0.45, doorZ1, 'x', false, `cabin:${c}`);

      // The bed against the outer wall: wider and grander with each class.
      const bedWidth = { berth: 0.92, cabin: 1.05, business: 1.35, first: 1.45, royal: 1.62 }[style];
      const bedLength = style === 'berth' ? Math.min(1.72, len - 0.22) : style === 'cabin' ? Math.min(1.85, len - 0.4) : 1.95;
      const bedStart = style === 'royal' && len > 6 ? cz0 + 0.45 : cz0 + (style === 'berth' ? 0.1 : 0.18);
      const bed = rect(INNER - bedWidth, bedStart, INNER, bedStart + bedLength);
      this.prop('bed', bed.x0, bed.z0, bed.x1, bed.z1, 'front');

      // What each class keeps at the foot of the bed (a bench, a minibar, an ottoman: drawn by the carriage view)
      // is solid too, so nobody walks through it. Fix list 5.1: the Royal slipper bath stands lengthwise along the
      // window wall a step past the bed's foot (it used to lie crosswise against the four-poster's posts).
      const royalBath = style === 'royal' ? royalBathRect(bed) : null;
      const footZ0 = bed.z1 + 0.05;
      const footZ1 = royalBath ? royalBath.z1 : Math.min(cz1 - 0.04, footZ0 + 0.62);
      if (royalBath) this.layout.blocked.push(royalBath);
      else if (footZ1 - footZ0 >= 0.3) this.layout.blocked.push(rect(bed.x0 + 0.06, footZ0, INNER, footZ1));

      // The bigger rooms get a lounge beyond the bed (kept off the walk from the door to the room's heart).
      // (Not in the Honeymoon Suites, which keep their rooms at every refit: an armchair there rose to a locked room's lid.)
      if (style === 'business' && len > 3.2 && this.layout.type !== 'honeymoon') this.prop('armchair', INNER - 0.72, cz1 - 0.92, INNER - 0.04, cz1 - 0.2, 'left');
      if ((style === 'first' || style === 'royal') && len > 5) {
        // The sofa starts clear of whatever stands at the foot of the bed (the Royal slipper bath).
        const sofa = rect(INNER - 0.62, Math.max(cz1 - 2.5, footZ1 + (royalBath ? 0.3 : 0.1)), INNER - 0.04, cz1 - 0.95);
        const table = rect(INNER - 1.38, cz1 - 2.05, INNER - 0.86, cz1 - 1.4);
        this.prop('sofa', sofa.x0, sofa.z0, sofa.x1, sofa.z1, 'left');
        this.prop('table', table.x0, table.z0, table.x1, table.z1);
      }
      if (style === 'royal' && len > 9) {
        // The grand suite, front to back (fix list 5.1: rebuilt so nothing stands in another's way and nothing
        // tall rises over the cut-away walls): the four-poster and the slipper bath along the windows, a low
        // armoire past the bath, the doorway kept clear, the dinner table for two beyond it, and the lounge with
        // the grand piano in the far corner.
        const armoireZ0 = (royalBath ? royalBath.z1 : footZ1) + 0.3;
        if (armoireZ0 + 1.1 < doorZ0 - 0.2) this.prop('wardrobe', INNER - 0.5, armoireZ0, INNER - 0.04, armoireZ0 + 1.1, 'left');
        const dcx = (PARTITION_X1 + INNER) / 2 + 0.3;
        const dz = Math.max(doorZ1 + 0.75, cz0 + len * 0.64);
        const dining = rect(dcx - 0.5, dz - 0.55, dcx + 0.5, dz + 0.55);
        this.prop('dining', dining.x0, dining.z0, dining.x1, dining.z1);
        // A grand piano in the far corner, its keys (and the stool) toward the room.
        this.prop('grandPiano', PARTITION_X1 + 0.04, cz1 - 2.0, PARTITION_X1 + 1.0, cz1 - 0.1, 'front');
      } else if (style === 'royal' && len > 6.5) {
        // Session 40: the two-suite Royal carriage keeps the grand piano, in the far corner by the corridor wall,
        // clear of the doorway and the lounge.
        this.prop('grandPiano', PARTITION_X1 + 0.04, cz1 - 1.72, PARTITION_X1 + 0.98, cz1 - 0.1, 'front');
      }

      const corridorNode = this.node(`corr_${c}`, (-INNER + PARTITION_X0) / 2, doorZ);
      const cabinNode = this.node(`cabin_${c}`, PARTITION_X1 + 0.92, doorZ + 0.1);
      this.chain(previousCorridor, corridorNode);
      this.edge(corridorNode, cabinNode);
      previousCorridor = corridorNode;
      if (len > 4) {
        // A suite is long: a waypoint in the lane beside the foot of the bed, so a walk from the door to the
        // bedside (or the tips left by its head) goes round the bed, not through the wall.
        const laneX = (PARTITION_X1 + 0.06 + bed.x0) / 2;
        this.edge(cabinNode, this.node(`bed_${c}`, laneX, bed.z1 + 0.14));
      }

      // The walk-in beside the bed: one spot in its middle is where you clean, deliver and build. In a long
      // suite it is just inside the door, where the walk from the corridor ends.
      const openX0 = PARTITION_X1 + 0.32;
      const openX1 = bed.x0 - 0.42;
      // Nearer the room's front wall than its back one: the camera looks over the back wall (the next room's
      // front), and the pad must stay clear of the strip of floor that wall hides (tests/visibility).
      const heartZ = len > 4 ? doorZ : cz0 + len * 0.45;
      const heart = { x: Math.min((openX0 + openX1) / 2, PARTITION_X1 + 1.1), z: heartZ };
      // Tips: by the head of the bed, near the room's front wall, where the camera sees the floor over the walls
      // (session 64, owner: "because of the walls, I cannot see cash given by customers"; they used to lie in the far
      // corner, behind the back wall). In a suite, a little further along the bed (the heart is at the door).
      const tipZ = len > 4 ? bed.z0 + 0.62 : cz0 + TIP_FROM_FRONT;
      this.layout.cabins.push({
        index: c,
        style,
        room,
        doorZ,
        door: [doorZ0, doorZ1],
        bed,
        spots: [{ ...heart }],
        center: { ...heart },
        bedPose: { x: (bed.x0 + bed.x1) / 2, z: (bed.z0 + bed.z1) / 2 },
        tipPile: { x: len > 4 ? bed.x0 - 0.36 : tipX(heart, tipZ, openX0, openX1, bed.x0), z: tipZ },
        oldTip: len > 4 ? undefined : { x: Math.max(openX0 + 0.1, Math.min(openX1, bed.x0 - 0.42)), z: style === 'berth' ? cz1 - 0.38 : cz1 - 0.42 },
        corridorNode,
        node: cabinNode,
      });
    }

    this.wallAlongZ(PARTITION_X0, PARTITION_X1, z0, z1, partitionGaps, 'interior');
    // Corner waypoint: the corridor only meets the vestibule at its end, so paths must turn here.
    this.node('corr_end', (-INNER + PARTITION_X0) / 2, CARRIAGE_LENGTH - REAR_VESTIBULE + 0.35);
    this.chain(previousCorridor, 'corr_end', 'vest_rear');
  }
}

/** Session 64: a small room's tips beside the bed, nearer it when the room's pad would be too close. */
function tipX(heart: Vec2, z: number, x0: number, x1: number, bedX0: number): number {
  const x = Math.max(x0 + 0.1, Math.min(x1, bedX0 - TIP_BESIDE_BED));
  return Math.hypot(x - heart.x, z - heart.z) < TIP_HEART_CLEAR ? x1 : x;
}

/** Rooms per passenger carriage and their style, by class (refit tier 0–1 Basic … 5 Royal Suite). */
// Session 38 (owner: "in Comfort Class, don't upgrade the space. KEEP all the rooms… just upgrade the overall interior"):
// Comfort keeps the Basic plan (its look comes from the tier's finish and furnishings); Business and up rebuild.
// Session 40 (owner: "Business Class: retain the exact room size… only the bed style may change"; "Royal Suite: limited
// to two units, not excessively large, with more luxurious interiors"): Business keeps the Basic rooms, refurnished; a
// sleeper holds two Royal Suites (the lobby car, with its reception, one).
const LOBBY_ROOMS: [number, RoomStyle][] = [[3, 'berth'], [3, 'berth'], [3, 'berth'], [3, 'berth'], [2, 'first'], [1, 'royal']];
const SLEEPER_ROOMS: [number, RoomStyle][] = [[6, 'berth'], [6, 'berth'], [6, 'berth'], [6, 'berth'], [2, 'first'], [2, 'royal']];

/**
 * Phase 4: the floor plans' knobs on the active route (the Riviera's four cabanas, three showers, ten diner tables).
 * Tests turn them with `setLayoutOptions` to check another route's plans.
 */
let OPTIONS: RouteLayout = ACTIVE_ROUTE.layout ?? {};
export function setLayoutOptions(options: RouteLayout): void {
  OPTIONS = options;
  cache.clear();
}
export const layoutOptions = (): RouteLayout => OPTIONS;

/**
 * The tier whose floor plan a passenger carriage uses. On a route that keeps its rooms (the Riviera: owner, "why did
 * only ONE guest arrive?"; its Tiki Paradise had rebuilt each sleeper into two suites, so a full train held four
 * ordinary rooms) every tier keeps the Basic plan; the class still changes the furnishing, the fares and the look.
 */
/** The highest refit tier that keeps the Basic floor plan (session 38: Comfort; session 40: Business too). */
const SHARED_PLAN_TIER = 3;
function keptTier(tier: number): number {
  return OPTIONS.keepRooms ? Math.min(tier, SHARED_PLAN_TIER) : tier;
}

/** Rooms and their style in the lobby car at a refit tier (the route may give its Basic plan more rooms). */
function lobbyRooms(tier: number): [number, RoomStyle] {
  const [count, style] = LOBBY_ROOMS[Math.min(LOBBY_ROOMS.length - 1, Math.max(0, keptTier(tier)))];
  return style === 'berth' && OPTIONS.lobbyRooms ? [OPTIONS.lobbyRooms, style] : [count, style];
}

/** How many rooms a passenger carriage has at a refit tier (the economy and the tiles use this). */
export function roomsAt(type: CarriageType, tier: number): number {
  if (type === 'familySleeper') return FAMILY_ROOMS[0];
  if (type === 'honeymoon') return HONEYMOON_ROOMS[0];
  if (type === 'lobby') return lobbyRooms(tier)[0];
  const table = type === 'sleeper' ? SLEEPER_ROOMS : null;
  if (!table) return 0;
  return table[Math.min(table.length - 1, Math.max(0, keptTier(tier)))][0];
}

/** The lobby rack (session 26): the short rack it starts as ends here; the upgraded rack runs on to `RACK_FULL_Z1`. */
export const RACK_SHORT_Z1 = 7.65;
export const RACK_FULL_Z1 = 8.35;

function buildLobby(tier: number): CarriageLayout {
  const b = new LayoutBuilder('lobby');
  // A generous reception (8.6 m) and the cabins behind it.
  const lobbyEnd = 8.6;
  const cabinsEnd = INTERIOR_END;
  b.shell({ frontGangway: false, doors: true });
  b.vestibules(0);
  b.room(-INNER, WALL, INNER, lobbyEnd);

  // Front counter along the end wall: the tea urn and the linen cupboard, pads centred in front. The
  // reception desk stands on the left facing the door with a staff lane behind it; the queue snakes in
  // front of it across open floor; the luggage rack and bin line the right wall toward the cabins.
  // The desk spans the queue's two rows, so the rug in front of it lines up with it end to end; a clear
  // lane runs round the queue on every side (to the door, the counter, the rack and the cabins).
  b.prop('desk', -1.55, 2.55, -0.79, 4.25, 'right');
  b.prop('urn', -INNER, WALL, out(-1.45), 0.66, 'rear');
  b.prop('linen', -0.6, WALL, 0.9, 0.62, 'rear');
  // Session 26: the rack runs on along the wall toward the cabins (its far end holds an old trunk until the Bigger Rack
  // upgrade extends the rack over it: CarriageView.buildRack).
  b.prop('rack', out(1.9), 5.9, INNER, RACK_FULL_Z1, 'left');
  b.prop('bin', out(2.12), 4.9, INNER, 5.3, 'left');
  b.prop('plant', out(2.06), WALL, INNER, 0.55, 'left', false);
  // A slim piece on the front wall, between the linen cupboard and the plant, that grows with the class
  // (crates, a cupboard, a bookcase, a bureau, then a piano). Session 15 (owner: "remove the cupboard from
  // the corridor"): it used to stand where the corridor starts and pinched the way to the cabins.
  b.prop('bureau', 0.98, WALL + 0.012, 1.72, 0.51, 'rear');

  // The staff lane behind the desk runs between it and the outer wall.
  const lane = (-INNER + -1.55) / 2;
  // Session 24: whoever works the desk stands at its end nearest the camera (behind it they were half hidden by it),
  // and its takings stack up just past that end.
  b.anchor('deskService', lane, 4.75);
  b.anchor('deskCash', -1.1, 5.1);
  b.anchor('startCash', -1.75, 5.55);
  b.anchor('playerSpawn', 0.0, 5.25);
  b.anchor('urn', out(-2.0), 1.12);
  b.anchor('linen', 0.15, 1.12);
  b.anchor('blanket', 0.15, 1.12);
  b.anchor('pillow', 0.15, 1.12);
  // Session 24: a step out from the rack, clear of its hidden band as the camera sees it.
  b.anchor('rack', 0.72, 6.75);
  // Session 24: a step toward the desk, out of the rack's hidden band as the camera sees it.
  b.anchor('bin', out(1.66), 4.72);
  // The rack's upgrade tiles wait beside it, toward the cabins.
  b.anchor('tile_rack', 0.62, 7.98);
  // Session 37: the conductor's shoes (walking speed), between the waiting line and the rack.
  b.anchor('tile_shoes', 0.85, 5.65);
  b.anchor('home_attendant', -0.55, 6.95);
  b.anchor('tile_up_attendant', -0.55, 6.95);
  // The porter's post is at the carriage's back door, out of the busy lobby.
  b.anchor('home_porter', -REAR_TILE_X, REAR_TILE_Z);
  // Between jobs the porter waits behind the desk, like a receptionist, not in the gangway everyone uses.
  b.anchor('idle_porter', lane, 2.15);
  b.anchor('tile_up_porter', -REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_refurb', REAR_TILE_X, REAR_TILE_Z);
  b.anchor('stackItems', 0.9, 1.3);

  // One tidy snake from the desk, each place painted on the floor (drawn by CarriageView).
  b.layout.queue = QUEUE_SLOTS.map((p) => ({ ...p }));

  const doorIn = 'door_in';
  b.node('lobby_front', 0.3, 1.6);
  b.node('lobby_fl', lane, 1.6);
  b.node('desk', lane, 3.4);
  // Clear of the desk and of the back corner's piece, so the walk from the desk to the cabins is never pinched (final
  // audit: in the desk's own lane, so the link from the desk runs straight past it, not across its corner).
  b.node('lobby_rl', lane, 4.95);
  b.node('lobby_rear', 0.4, 4.95);
  b.node('rack', out(1.3), 6.75);
  b.node('corr_in', (-INNER + PARTITION_X0) / 2, lobbyEnd - 0.1);
  // The desk is reached from behind (lobby_rl), so guests never walk through the staff side.
  b.chain(doorIn, 'lobby_front', 'lobby_fl');
  b.chain('desk', 'lobby_rl', 'corr_in');
  b.chain('lobby_front', 'lobby_rear', 'rack');
  b.edge('lobby_rl', 'lobby_rear');

  const [count, style] = lobbyRooms(tier);
  b.rooms(lobbyEnd, cabinsEnd, count, 'corr_in', style);
  return b.layout;
}

function buildSleeper(tier: number, type: 'sleeper' | 'familySleeper' | 'honeymoon' = 'sleeper'): CarriageLayout {
  const b = new LayoutBuilder(type);
  // Deep enough that the linen pad in the nook stands clear of the first room's wall (in full view).
  const family = type === 'familySleeper';
  // Session 53 (owner: "remove the second check-in desk and place it in the second sleeper instead, remove a room"):
  // the Family Sleeper opens with a lounge, a door onto the platform and a small check-in desk past it.
  const front = family ? BATHROOM_FRONT : 2.1;
  b.shell({ frontGangway: true, doors: family });
  b.vestibules(front);
  // A small service nook in the front vestibule: supplies sit next to the cabins that need them.
  // The service nook either side of the gangway: tea on the left, linen on the right.
  b.prop('urn', -INNER, WALL, out(-1.45), 0.66, 'rear');
  // The linen cupboard stands in from the outer wall, so its pad is clear of the strip that wall hides.
  b.prop('linen', out(0.82), WALL, out(2.02), 0.62, 'rear');
  b.anchor('urn', out(-2.0), 1.12);
  b.anchor('linen', out(1.42), 1.12);
  b.anchor('blanket', out(1.42), 1.12);
  b.anchor('pillow', out(1.42), 1.12);
  b.anchor('home_attendant', REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_up_attendant', REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_refurb', -REAR_TILE_X, REAR_TILE_Z);
  b.node('corr_in', (-INNER + PARTITION_X0) / 2, front - 0.1);
  b.node('nook', 0, 1.05);
  b.chain('vest_front', 'nook', 'corr_in');
  const [count, style] = family ? FAMILY_ROOMS : type === 'honeymoon' ? HONEYMOON_ROOMS : SLEEPER_ROOMS[Math.min(SLEEPER_ROOMS.length - 1, Math.max(0, keptTier(tier)))];
  if (family) {
    // The desk faces the platform wall: the line waits between it and that wall (in from the door, clear of everyone
    // walking through the carriage), and whoever serves works it from its camera end.
    b.prop('desk', SIDE_DESK.x0, SIDE_DESK.z0, SIDE_DESK.x1, SIDE_DESK.z1, 'right');
    b.prop('plant', -INNER, 3.6, out(-2.14), 4.0, 'right', false);
    const serve = { x: (SIDE_DESK.x0 + SIDE_DESK.x1) / 2, z: SIDE_DESK.z1 + 0.42 };
    b.anchor('deskService', serve.x, serve.z);
    b.anchor('deskCash', SIDE_DESK.x0 - 0.45, serve.z);
    b.anchor('idle_porter', SIDE_DESK.x0 - 0.45, SIDE_DESK.z0 + 0.6);
    b.anchor('home_porter', -1.6, 2.7);
    b.anchor('tile_up_porter', -1.6, 2.7);
    b.layout.queue = SIDE_QUEUE_SLOTS.map((p) => ({ ...p }));
    // Zero clipping, G1 (owner-approved): the door's loose group stood inside this desk, so the line's overflow waits in
    // the lounge's open corner across the vestibule, each spot in a straight line from the door clear of the desk.
    b.layout.queueOverflow = SIDE_QUEUE_OVERFLOW.map((p) => ({ ...p }));
    b.node('lounge', -1.05, 3.4);
    b.node('desk', serve.x, serve.z);
    b.node('desk_aisle', SIDE_DESK.x0 - 0.5, serve.z);
    // Final audit: in from the door round the desk's end (a straight line to the vestibule cut across the desk).
    b.node('door_way', 0.3, 1.6);
    b.chain('door_in', 'door_way', 'vest_front');
    b.chain('nook', 'lounge', 'corr_in');
    b.chain('lounge', 'desk_aisle', 'desk');
  }
  b.rooms(front, INTERIOR_END, count, 'corr_in', style);
  // Phase 1: the Family Sleeper's beds are bunks (a parent below, the child above), drawn by the carriage view.
  if (type === 'familySleeper') for (const prop of b.layout.props) if (prop.kind === 'bed') prop.variant = 'bunk';
  return b.layout;
}

/** Phase 1, the Family Sleeper: cabins of bunk beds at every refit (its refits refurnish, they never rebuild); five since
 * session 53, when its lounge took the second check-in desk. */
const FAMILY_ROOMS: [number, RoomStyle] = [5, 'berth'];
const buildFamilySleeper = (tier: number): CarriageLayout => buildSleeper(tier, 'familySleeper');
/**
 * Phase 4, the Riviera's Honeymoon Suites: four rooms for couples (a double bed and an armchair at every refit, which
 * refurnish and never rebuild: Repair, Cosy, Luxury, like the Family Sleeper).
 */
const HONEYMOON_ROOMS: [number, RoomStyle] = [4, 'business'];
const buildHoneymoon = (tier: number): CarriageLayout => buildSleeper(tier, 'honeymoon');

function buildBathroom(): CarriageLayout {
  const b = new LayoutBuilder('bathroom');
  // Session 30 (owner: "the bathroom carriage is big for no reason… empty spaces"): a short lounge up front, then the
  // washrooms, and a linen store walled off at the back, full of shelves (the carriage keeps its length).
  // Session 53 (owner: "the washroom car needs 3 bathrooms, better planned… the last room is useless, replace it with a
  // shower… toilets and showers are different, toilets much smaller and covered"): two small toilet rooms, each a
  // cubicle round the loo with a basin outside it, then a shower room. The check-in desk moved to the Family Sleeper.
  // Phase 4: a route may choose the rooms (the Riviera's Washroom & Showers: three showers).
  // Owner (after Grand Departure A: "why does the Washroom car have such huge empty waste space? a room where you
  // cannot do anything. Just replace it with another washroom"): the walled-off linen store at the back is gone; a
  // second shower and a third toilet take its 5.4 m at their own sizes, and the rooms are evened out to end at the
  // rear vestibule, so every metre is a room you use. The lounge's closet still holds the towels and rolls.
  // Owner (1 Dec: "so many bathrooms in one carriage, do we even need those many… think of a clever solution"): three
  // washrooms at a comfortable size at the back, and the front half a washroom lounge: guests waiting for a free room
  // freshen up at a row of basins under mirrors or wait on a bench, so the queue is a scene, not a crowd in a corridor,
  // and the closet with the towel sets stands right by the door.
  const kinds = OPTIONS.washrooms ?? ['toilet', 'toilet', 'shower'];
  const natural = kinds.map((k) => (k === 'shower' ? SHOWER_LENGTH : TOILET_LENGTH));
  const lengths = natural.map((l) => l * WASHROOM_ROOM_SCALE);
  const front = BACK_ROOM_Z1 - lengths.reduce((sum, l) => sum + l, 0);
  const end = BACK_ROOM_Z1;
  b.shell({ frontGangway: true, doors: false });
  b.vestibules(front);
  b.connector(-INNER, front - 0.5, PARTITION_X0, INTERIOR_END + 0.55, 'z');
  b.node('corr_in', (-INNER + PARTITION_X0) / 2, front);

  b.prop('closet', -INNER, 1.0, out(-1.8), 2.9, 'right');
  b.prop('plant', -INNER, 3.25, out(-2.14), 3.65, 'right', false);
  // The lounge's other side: a bench to wait on, under the windows.
  b.prop('bench', out(1.95), 1.1, INNER, 2.5, 'left');
  b.anchor('closet', out(-1.36), 1.95);
  b.anchor('towel', out(-1.36), 1.95);
  b.anchor('roll', out(-1.36), 1.95);
  b.node('lounge', -0.4, 2.0);
  // The vanity: basins under mirrors along the outer wall, where waiting guests freshen up; a second bench opposite.
  const mid = b.node('lounge_mid', -0.2, (3.2 + front) / 2);
  LOUNGE_BASINS.forEach((z, i) => {
    b.prop('sink', INNER - 0.5, z - 0.3, INNER, z + 0.3, 'left');
    b.anchor(`wait_${i}`, INNER - 0.95, z);
    b.chain(mid, b.node(`wait_${i}`, INNER - 0.95, z));
  });
  b.prop('bench', -INNER, LOUNGE_BENCH[0], out(-1.95), LOUNGE_BENCH[1], 'right');
  b.anchor(`wait_${LOUNGE_BASINS.length}`, out(-1.95) + 0.5, (LOUNGE_BENCH[0] + LOUNGE_BENCH[1]) / 2);
  b.chain(mid, b.node(`wait_${LOUNGE_BASINS.length}`, out(-1.95) + 0.5, (LOUNGE_BENCH[0] + LOUNGE_BENCH[1]) / 2));
  b.prop('plant', INNER - 0.45, front - 0.75, INNER, front - 0.3, 'left', false);
  b.chain('vest_front', 'lounge', mid, 'corr_in');

  const gaps: [number, number][] = [];
  let previous = 'corr_in';
  let z0 = front;
  lengths.forEach((length, index) => {
    const z1 = z0 + length;
    const shower = kinds[index] === 'shower';
    b.wall(PARTITION_X1, z0 - 0.06, INNER, z0 + 0.06);
    if (index === lengths.length - 1) b.wall(PARTITION_X1, z1 - 0.06, INNER, z1 + 0.06);
    const [doorZ0, doorZ1] = centredDoor(z0, z1);
    const doorZ = (doorZ0 + doorZ1) / 2;
    gaps.push([doorZ0, doorZ1]);
    b.room(PARTITION_X1, z0 + 0.06, INNER, z1 - 0.06);
    b.connector(PARTITION_X0 - 0.45, doorZ0, PARTITION_X1 + 0.45, doorZ1, 'x', false, `bath:${index}`);
    // The room's own towels and rolls, on an open stand against the front wall (clear of the door's swing).
    b.prop('washShelf', PARTITION_X1 + 0.08, z0 + 0.08, PARTITION_X1 + 0.68, z0 + 0.3, 'rear');
    let use: Vec2;
    if (!shower) {
      // The cubicle in the corner by the outer wall, its door open onto the room; the loo inside, the basin outside.
      b.prop('cubicle', CUBICLE_X0, z0 + 0.06, INNER, z0 + CUBICLE_DEPTH, 'left', false);
      b.prop('toilet', INNER - 0.62, z0 + 0.3, INNER, z0 + 0.95, 'left');
      b.prop('sink', INNER - 0.5, z1 - 0.76, INNER, z1 - 0.16, 'left');
      use = { x: CUBICLE_X0 + 0.4, z: z0 + 0.62 };
    } else {
      // The shower: a tiled tray in the corner by the outer wall with its curtain drawn back, a bench to change on.
      b.prop('shower', SHOWER_X0, z0 + 0.08, INNER, z0 + 1.12, 'left', false);
      b.prop('sink', INNER - 0.5, z1 - 0.82, INNER, z1 - 0.22, 'left');
      use = { x: (SHOWER_X0 + INNER) / 2, z: z0 + 0.6 };
    }
    const corridorNode = b.node(`corr_${index}`, (-INNER + PARTITION_X0) / 2, doorZ);
    const node = b.node(`bath_${index}`, PARTITION_X1 + 0.92, doorZ + 0.1);
    const useNode = b.node(`bath_use_${index}`, use.x, use.z);
    b.chain(previous, corridorNode, node, useNode);
    previous = corridorNode;
    b.layout.bathrooms.push({
      index,
      room: rect(PARTITION_X1, z0 + 0.06, INNER, z1 - 0.06),
      doorZ,
      door: [doorZ0, doorZ1],
      // The restock pad stands in the room, clear of the cubicle, the shower and the basin.
      restock: { x: PARTITION_X1 + 0.75, z: z0 + 1.25 },
      useSpot: use,
      node,
      useNode,
    });
    z0 = z1;
  });
  b.wallAlongZ(PARTITION_X0, PARTITION_X1, front, end, gaps, 'interior');
  b.node('corr_end', (-INNER + PARTITION_X0) / 2, CARRIAGE_LENGTH - REAR_VESTIBULE + 0.35);
  b.chain(previous, 'corr_end', 'vest_rear');
  b.anchor('tile_refurb', REAR_TILE_X, REAR_TILE_Z);
  return b.layout;
}

function buildSupply(): CarriageLayout {
  const b = new LayoutBuilder('supply');
  // Stores up front (towels, rolls, the crate bay for the platform vendor's deliveries), then the staff
  // room at the back where the runner takes a break between rounds.
  const front = 2.5;
  b.shell({ frontGangway: true, doors: true });
  b.vestibules(front);
  // The aisle overlaps both vestibules so the collision margin never opens a gap between them.
  b.room(out(-1.85), front - 0.9, out(1.85), CARRIAGE_LENGTH - 0.45);
  b.prop('shelfTowel', -INNER, 3.2, out(-1.85), 6.4, 'right');
  b.prop('shelfRoll', out(1.85), 3.2, INNER, 6.4, 'left');
  b.prop('crateBay', out(1.85), 7.6, INNER, 9.6, 'left');
  b.prop('sofa', -INNER, 11.4, out(-1.95), 13.6, 'right');
  b.prop('table', out(-1.75), 11.95, out(-1.15), 13.05);
  b.prop('laundry', out(1.95), 11.6, INNER, 13.2, 'left');
  b.anchor('shelf_towel', out(-1.2), 4.8);
  b.anchor('shelf_roll', out(1.2), 4.8);
  // Session 24: a step out from the crate bay, clear of its hidden band as the camera sees it.
  b.anchor('crateDrop', 0.5, 8.6);
  b.anchor('home_runner', 0.1, 12.5);
  b.anchor('tile_up_runner', 0.1, 12.5);
  b.anchor('bin', out(-1.2), 15.4);
  b.anchor('tile_refurb', REAR_TILE_X, REAR_TILE_Z);
  // Fix list 4.7: the storeroom at the back (spare linen in bales, boxes of soap, a ladder, a workbench).
  backRoom(b, 'stores', 'right', 0.5, 14.0);
  b.node('aisle_front', 0, front + 0.2);
  b.node('aisle_mid', 0, 8.6);
  b.node('aisle_rear', 0.1, 14.6);
  b.chain('door_in', 'vest_front', 'aisle_front', 'aisle_mid', 'aisle_rear', 'vest_rear');
  return b.layout;
}

function buildLuggage(): CarriageLayout {
  const b = new LayoutBuilder('luggage');
  const front = 2.5;
  b.shell({ frontGangway: true, doors: true });
  b.vestibules(front);
  b.room(out(-1.75), front - 0.9, out(1.75), CARRIAGE_LENGTH - 0.45);
  b.prop('luggageRack', -INNER, 3.2, out(-1.75), 15.9, 'right');
  b.prop('luggageRack', out(1.75), 4.4, INNER, 15.9, 'left');
  b.anchor('rack', 0, 8.8);
  b.anchor('home_porter', 0.8, 3.4);
  b.anchor('tile_up_porter', 0.8, 3.4);
  b.anchor('tile_refurb', REAR_TILE_X, REAR_TILE_Z);
  b.node('aisle_front', 0, front + 0.3);
  b.node('rack', 0, 8.8);
  b.node('aisle_rear', 0, 15.0);
  b.chain('door_in', 'vest_front', 'aisle_front', 'rack', 'aisle_rear', 'vest_rear');
  return b.layout;
}


/** Fix list 5.1: where the Royal Suite's slipper bath stands, lengthwise along the window wall past the bed's foot. */
export function royalBathRect(bed: Rect): Rect {
  return rect(INNER - 0.64, bed.z1 + 0.3, INNER - 0.04, bed.z1 + 1.6);
}

/** Side windows: the usual band, and the venue carriages' band above the table tops (session 21). */
export const DEFAULT_WINDOW_BAND: readonly [number, number] = FIRST_PERSON ? [0.5, 1.24] : [0.44, 0.94];
export const VENUE_WINDOW_BAND: readonly [number, number] = FIRST_PERSON ? [0.79, 1.28] : [0.79, 1.03];

/** Facing angles (as CharacterView takes them): toward +z, −z, +x, −x. */
const FACE = { rear: 0, front: Math.PI, right: Math.PI / 2, left: -Math.PI / 2 };

/** A venue's open floor: one room from the front vestibule to the rear one, and the spine of its walkway. */
function venueShell(b: LayoutBuilder, front: number): void {
  b.layout.windowBand = [...VENUE_WINDOW_BAND];
  b.shell({ frontGangway: true, doors: false });
  b.vestibules(front);
  // Overlapping the front vestibule well, so the walkable floor runs on without a seam.
  b.room(-INNER, front - 0.8, INNER, CARRIAGE_LENGTH - REAR_VESTIBULE + 0.8);
  b.node('corr_end', 0, CARRIAGE_LENGTH - REAR_VESTIBULE + 0.35);
}

/**
 * Fix list 4.7 (owner: "new carriages feel empty… make them more compact and fill them"; the owner chose to keep the
 * carriages' length and wall off a back room): a staff-only room at the back of the carriage on one side, behind
 * knee-high walls with an open doorway onto the aisle, full of what that carriage runs on (`variant`: a pantry, a
 * scullery, a cellar, a store). Nobody walks in; the walkway past it to the next carriage stays clear.
 */
const BACK_ROOM_Z1 = CARRIAGE_LENGTH - REAR_VESTIBULE;
const BACK_ROOM_WALL = 0.08;
function backRoom(b: LayoutBuilder, variant: string, side: 'left' | 'right', inner: number, z0: number): void {
  const z1 = BACK_ROOM_Z1;
  const x0 = side === 'right' ? inner : -INNER;
  const x1 = side === 'right' ? INNER : inner;
  const wallX = side === 'right' ? x0 : x1;
  const w = BACK_ROOM_WALL;
  // The doorway onto the aisle, toward the front of the room.
  const door: [number, number] = [z0 + 0.25, Math.min(z1 - 0.3, z0 + 1.05)];
  b.wallAlongZ(wallX - w / 2, wallX + w / 2, z0, z1, [door], 'interior');
  b.wallAlongX(z0 - w / 2, z0 + w / 2, x0, x1, [], 'interior');
  b.wallAlongX(z1 - w / 2, z1 + w / 2, x0, x1, [], 'interior');
  // The room's contents fill it (and keep everyone out), inside its walls.
  const ix0 = side === 'right' ? x0 + w : x0;
  const ix1 = side === 'right' ? x1 : x1 - w;
  b.prop('backroom', ix0, z0 + w, ix1, z1 - w, side === 'right' ? 'left' : 'right', true, variant);
}

function newVenue(kind: VenueKind): VenueLayout {
  return { kind, seats: [], groups: [], stations: [], counter: null, pass: null, cash: null, openGroups: 1, sign: null, extras: [], projector: null, skim: null, water: null, lagoon: null, carpets: [] };
}

/**
 * Session 21 (owner: "the interiors… should have levels of upgrades… make it more filled, alive and intentional"):
 * every venue has a floor plan per refit tier. Its tables, seats, pads and tiles never move; what changes is how it
 * is furnished: run-down (crates and makeshift furniture), repaired (plain and tidy), cosy (the venue's colours, rugs,
 * plants, a sideboard that serves the room) and luxurious (each venue's own grand look). Every piece has a job where
 * it stands: coats by the door, cups by the counter, spare chairs stacked out of the way, plants between tables.
 */
const NEAR = INNER - 0.02;
const LAKE = -INNER + 0.02;

/** The café car: the counter along the right with the espresso machine and the pastry case on it; the queue
 * lines up along its front, the serve pad between them. Round tables for two at the back. */
/** Where the café's work pads stand (x): out of the counter's hidden band as the camera sees it (session 24). */
const CAFE_PAD_X = 0.4;

function buildCafe(tier: number): CarriageLayout {
  const b = new LayoutBuilder('cafe');
  const v = newVenue('cafe');
  b.layout.venue = v;
  const front = 2.0;
  venueShell(b, front);
  b.prop('counter', 1.42, 2.5, INNER, 7.2, 'left');
  b.prop('espresso', 1.62, 2.72, 2.24, 3.42, 'left', false);
  b.prop('pastryCase', 1.56, 5.75, 2.26, 6.95, 'left', false);
  v.extras.push(
    // The owner (after the final audit): "they are added… but aren't noticed when bought". The pastries stood inside
    // the display cases, where nobody saw them; they are on the counter in the gap before the cases now (a tiered
    // stand and a layer cake), and the second machine is a grand domed lever machine with its grinder, not a copy.
    { key: 'menu_pastry', props: [b.prop('pastries', 1.52, 4.98, 2.0, 5.68, 'left', false)] },
    { key: 'station_machine', props: [b.prop('espresso', 1.62, 3.62, 2.24, 4.3, 'left', false, 'second')] },
  );
  // Session 24 (owner: "in the café car they are misaligned and partly hidden"): the camera looks over the counter
  // from the platform side, so a pad right against it was half hidden behind it. The pads stand a step out from the
  // counter on one line, evenly spaced, the queue a step further into the room.
  v.stations.push({ item: 'latte', pad: { x: CAFE_PAD_X, z: 3.05 } }, { item: 'pastry', pad: { x: CAFE_PAD_X, z: 6.35 } });
  v.counter = { pad: { x: CAFE_PAD_X, z: 4.7 }, queue: [{ x: -0.55, z: 4.7 }, { x: -0.55, z: 5.5 }, { x: -0.55, z: 6.3 }, { x: -0.55, z: 7.1 }], facing: FACE.right };
  v.cash = { x: 1.05, z: 5.55 };
  const rows = [9.2, 11.6, 14.0];
  let group = 0;
  b.node('cafe_front', 0, front + 0.4);
  b.node('counter', -0.55, 4.7);
  b.node('aisle_mid', -0.4, 7.9);
  b.chain('vest_front', 'cafe_front', 'counter', 'aisle_mid');
  let previous = 'aisle_mid';
  for (const z of rows) {
    const aisle = b.node(`aisle_${group}`, 0, z);
    b.edge(previous, aisle);
    previous = aisle;
    for (const side of [-1, 1]) {
      const x = side * 1.3;
      const table = b.prop('cafeTable', x - 0.36, z - 0.36, x + 0.36, z + 0.36);
      const c0 = b.prop('chair', x - 0.22, z - 0.98, x + 0.22, z - 0.56, 'rear', true, 'cafe');
      const c1 = b.prop('chair', x - 0.22, z + 0.56, x + 0.22, z + 0.98, 'front', true, 'cafe');
      const node = b.node(`table_${group}`, side * 0.5, z);
      b.edge(aisle, node);
      v.groups.push({ index: group, tile: { x, z }, props: [table, c0, c1], cash: null });
      // Session 51b (owner: "deliver it to the customer… when they sit… at the table"): one serve pad per table, on its
      // aisle side, where the coffee is handed over.
      const serve = { x: side * CAFE_SERVE_X, z };
      v.seats.push({ index: v.seats.length, group, sit: { x, z: z - 0.76 }, facing: FACE.rear, serve, node, top: 0.4 });
      v.seats.push({ index: v.seats.length, group, sit: { x, z: z + 0.76 }, facing: FACE.front, serve, node, top: 0.4 });
      group++;
    }
  }
  b.chain(previous, 'corr_end', 'vest_rear');
  // Phase 1 (owner: "Café 6 seats, +1 unlock"): every table is bought, the first one too.
  v.openGroups = 0;
  b.anchor('home_barista', -1.35, 3.3);
  b.anchor('tile_up_barista', -REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_refurb', REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_menu', -1.35, 5.7);
  b.anchor('tile_station', -1.35, 7.5);

  // The furnishings. The menu on the front wall, cups and sugar on the lake-side dresser beside the queue, coats by
  // the door, plants between the tables, the cake trolley at the back.
  b.prop('wallBoard', -1.42, WALL, -0.78, WALL + 0.05, 'rear', false, 'cafe');
  if (tier <= 0) {
    // A pop-up: sacks of beans and crates of cups where the dresser will go, a bucket of something green.
    b.prop('crates', LAKE, 0.24, -1.55, 0.98, 'right', true, 'cafe');
    b.prop('crates', LAKE, 4.5, -1.92, 5.3, 'right', true, 'cafe');
    b.prop('planter', LAKE, 15.3, -1.92, 15.72, 'right', true, 'cafe');
  } else {
    b.prop('coatStand', LAKE, 0.28, -1.9, 0.7);
    b.prop('sideboard', LAKE, 4.4, -1.92, 6.8, 'right', true, 'cafe');
    for (const z of [7.55, 10.4, 12.8]) b.prop('planter', LAKE, z - 0.2, -1.92, z + 0.2, 'right', true, 'cafe');
  }
  // Fix list 4.7: the pantry at the back (beans, milk, cakes in their tins, a little fridge).
  backRoom(b, 'pantry', 'right', 0.5, 15.25);
  if (layoutOptions().beachLounge && tier >= 1) {
    // The Riviera's Smoothie Bar (owner, with a reference image): its sign on the front wall over the bar, a back bar
    // of bottles and coconuts against the wall behind the counter, a chalk menu by the dresser, and from Bamboo a
    // little stream down the aisle between the tables.
    b.prop('barDecor', 1.5, WALL, 2.3, WALL + 0.1, 'left', false, 'sign');
    b.prop('barDecor', INNER - 0.16, 4.35, INNER - 0.02, 5.6, 'left', false, 'backbar');
    b.prop('barDecor', LAKE, 3.55, -1.95, 4.25, 'right', true, 'menu');
    if (tier >= 2) b.prop('barDecor', -0.26, 8.4, 0.26, 15.0, 'left', false, 'stream');
  }
  if (tier >= 2) {
    b.prop('planter', 1.88, 0.26, NEAR, 0.7, 'left', true, 'low');
    b.prop('trolley', LAKE, 15.15, -1.72, 16.2, 'right', true, 'cafe');
  }
  // Each refit lays a new floor (a jute runner on the boards, then a mat across the room). Session 36 (owner: "mats…
  // good-quality materials rather than patterns… old-money vibes"): the tiles became plain wool mats on the polished
  // boards, a terracotta trellis carpet in a sage border, then a forest-green one with a gold trellis (session 39).
  if (tier === 1) v.carpets.push({ rect: rect(-0.55, 8.1, 0.55, 16.3), style: 'jute' });
  if (tier >= 2) v.carpets.push({ rect: rect(-INNER + 0.3, 0.45, INNER - 0.3, 14.8), style: tier >= 3 ? 'forest' : 'terracotta' });
  return b.layout;
}

/**
 * The dining car: the kitchen up front (the range on the right, the pass across from it where the chef leaves
 * plates), then window tables for two down both sides with the aisle between them.
 */
function buildDining(tier: number): CarriageLayout {
  const b = new LayoutBuilder('dining');
  const v = newVenue('dining');
  b.layout.venue = v;
  const front = 2.0;
  venueShell(b, front);
  b.prop('range', 1.5, 0.4, INNER, 3.2, 'left');
  // Fix list 5.4 (owner: "the dining car's placement is glitched"): the pass stood on its own in the middle of the
  // floor; now it is the counter that closes the galley, running from the end of the range across the car, the way
  // into the kitchen left open on the lake side.
  b.prop('pass', 0.55, 3.3, INNER, 3.78, 'rear');
  // Session 53 (owner: "separate the kitchen from the dining area"): a knee-high wall runs on from the pass across
  // the lake side, so the galley is its own room; the way through is the doorway between them.
  b.wallAlongX(3.54 - BACK_ROOM_WALL / 2, 3.54 + BACK_ROOM_WALL / 2, -INNER, -0.62, [], 'interior');
  // Session 24: a step out from the range, where the camera sees the whole pad over it.
  v.stations.push({ item: 'meal', pad: { x: 0.48, z: 1.85 } });
  v.pass = { x: 1.25, z: 4.42 };
  v.extras.push(
    // On the lake side, where the camera sees them whole: a second range and the lobster tank.
    { key: 'station_range', props: [b.prop('range', -INNER, 1.95, -1.62, 3.45, 'right', true, 'pro')] },
    { key: 'menu_lobster', props: [b.prop('aquarium', -INNER, 0.15, -1.75, 0.85, 'right')] },
  );
  b.node('kitchen', -0.3, 2.3);
  b.node('stove', 0.55, 1.9);
  b.node('pass', 0.2, 4.75);
  b.chain('vest_front', 'kitchen', 'pass');
  b.edge('kitchen', 'stove');
  // Phase 4: a route may seat more (the Riviera's Seafood Diner: five rows, ten tables), the last row where it always was.
  const rowCount = OPTIONS.diningRows ?? 4;
  const step = rowCount > 4 ? 2.06 : 2.6;
  const last = rowCount > 4 ? 13.99 : 14.2;
  const rows = Array.from({ length: rowCount }, (_, i) => last - (rowCount - 1 - i) * step);
  let group = 0;
  let previous = 'pass';
  for (const z of rows) {
    const aisle = b.node(`aisle_${group}`, 0, z);
    b.edge(previous, aisle);
    previous = aisle;
    for (const side of [-1, 1]) {
      // Session 21: the table stands a hand's width off the wall, under the window (not across it).
      const wall = side * (INNER - 0.05);
      const inner = side * 1.58;
      const x0 = Math.min(wall, inner);
      const x1 = Math.max(wall, inner);
      const table = b.prop('diningTable', x0, z - 0.45, x1, z + 0.45);
      const c0 = b.prop('chair', x0 + 0.12, z - 1.0, x1 - 0.12, z - 0.56, 'rear', true, 'dining');
      const c1 = b.prop('chair', x0 + 0.12, z + 0.56, x1 - 0.12, z + 1.0, 'front', true, 'dining');
      const node = b.node(`table_${group}`, side * 0.52, z);
      b.edge(aisle, node);
      const mid = (wall + inner) / 2;
      // The tile reaches under the table a little, kept clear of the camera-side wall (which hides the floor by it).
      // The last table on the right leaves its tip on the near side (the scullery is behind it, fix list 4.7).
      // Phase 4: with five rows the row before it already leaves its tip there, so this one goes past its own chair.
      const last = z === rows[rows.length - 1] && side > 0;
      const cashZ = last ? (rowCount > 4 ? z + 0.8 : z - 1.05) : z + 1.05;
      v.groups.push({ index: group, tile: { x: side * 1.3, z }, props: [table, c0, c1], cash: { x: side * 1.0, z: cashZ } });
      v.seats.push({ index: v.seats.length, group, sit: { x: mid, z: z - 0.8 }, facing: FACE.rear, serve: { x: side * 1.0, z }, node, top: 0.4 });
      group++;
    }
  }
  b.chain(previous, 'corr_end', 'vest_rear');
  // Phase 1 (owner: "Dining 8 seats, +2"): all eight tables are bought.
  v.openGroups = 0;
  b.anchor('home_chef', -0.2, 2.9);
  b.anchor('home_waiter', -1.45, rowCount > 4 ? 4.2 : 4.6);
  b.anchor('tile_up_chef', -REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_up_waiter', -1.2, 15.75);
  b.anchor('tile_refurb', REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_menu', -1.45, 1.4);
  b.anchor('tile_station', -1.3, 2.45);

  // The furnishings: the dresser of plates and glasses at the back where the waiter lays up, plants in the gaps
  // between the tables, coats at the back by the gangway, and a runner down the aisle once it is cosy.
  // Plants between the tables (with five rows the chairs leave no room between them).
  const gaps = rowCount > 4 ? [] : rows.slice(0, -1).map((z, i) => (z + rows[i + 1]) / 2);
  if (tier <= 0) {
    b.prop('crates', LAKE, 15.3, -1.9, 16.35, 'right', true, 'dining');
    if (gaps[1] !== undefined) b.prop('planter', LAKE, gaps[1] - 0.2, -1.94, gaps[1] + 0.2, 'right', true, 'dining');
  } else {
    b.prop('sideboard', LAKE, 15.3, -1.9, 16.38, 'right', true, 'dining');
    for (const z of gaps) b.prop('planter', LAKE, z - 0.2, -1.94, z + 0.2, 'right', true, 'dining');
  }
  // Fix list 4.7: the scullery at the back (the sink, racks of plates, crates of greens, pans on the wall).
  backRoom(b, 'scullery', 'right', 0.5, 15.4);
  if (tier >= 2) for (const z of gaps) b.prop('planter', 1.94, z - 0.2, NEAR, z + 0.2, 'left', true, 'low');
  // Fix list 5.4: an evening restaurant. The galley is tiled; the dining room has a wine runner, then a claret carpet
  // wall to wall, with a Persian runner down the aisle at Luxury.
  if (tier >= 1) v.carpets.push({ rect: rect(-INNER + 0.05, 0.05, INNER - 0.05, 3.5), style: 'kitchen' });
  if (tier === 1) v.carpets.push({ rect: rect(-0.6, 4.2, 0.6, 16.3), style: 'wine' });
  if (tier >= 2) v.carpets.push({ rect: rect(-INNER + 0.05, 3.85, INNER - 0.05, 15.35), style: 'claret' });
  if (tier >= 3) v.carpets.push({ rect: rect(-0.7, 4.3, 0.7, 15.2), style: 'persian' });
  return b.layout;
}

/**
 * The bar lounge: the bar along the lake side with its stools and the mixing station at its end; tub chairs round
 * side tables down the right, a banquette at the back on the left, and the corner where the grand piano goes.
 */
function buildBar(tier: number): CarriageLayout {
  const b = new LayoutBuilder('bar');
  const v = newVenue('bar');
  b.layout.venue = v;
  const front = 2.0;
  venueShell(b, front);
  b.prop('bar', -INNER, 2.5, -1.5, 8.4, 'right');
  v.stations.push({ item: 'cocktail', pad: { x: -1.0, z: 1.85 } });
  v.cash = { x: -0.3, z: 9.15 };
  v.sign = { x: -1.9, z: 5.4 };
  v.extras.push(
    { key: 'station_piano', props: [b.prop('grandPiano', -INNER, 9.7, -1.3, 11.9)] },
    // The cocktail list: a lit riser of bottles on the back-bar and a cocktail station at the bar's mixing end.
    { key: 'menu_cocktails', props: [b.prop('bottles', -INNER, 3.0, -2.0, 7.9, 'right', false), b.prop('bottles', -1.95, 2.55, -1.55, 2.98, 'right', false, 'tray')] },
    { key: 'station_jukebox', props: [b.prop('jukebox', LAKE, 12.02, -1.9, 12.78, 'right')] },
  );
  b.node('bar_front', 0.3, 2.3);
  b.node('bar_aisle', 0.6, 5.4);
  b.chain('vest_front', 'bar_front', 'bar_aisle');
  let group = 0;
  for (const z of [3.1, 4.3, 5.5, 6.7, 7.9]) {
    const stool = b.prop('stool', -1.28, z - 0.2, -0.88, z + 0.2);
    const node = b.node(`stool_${group}`, 0.25, z);
    b.edge('bar_aisle', node);
    v.groups.push({ index: group, tile: { x: -0.62, z }, props: [stool], cash: null });
    v.seats.push({ index: v.seats.length, group, sit: { x: -1.08, z }, facing: FACE.left, serve: { x: -0.32, z }, node, top: 0.62 });
    group++;
  }
  // The lounge: tub chairs on the right round side tables, a banquette on the left by the piano's corner.
  b.node('lounge', 0, 10.2);
  b.edge('bar_aisle', 'lounge');
  let previous = 'lounge';
  // Fix list 4.8: the lounge drawn in closer (the chairs were spread to the back wall), the cellar behind it.
  for (const z of [10.6, 12.45, 14.3]) {
    const node = b.node(`lounge_${group}`, 0.15, z);
    b.edge(previous, node);
    previous = node;
    const chair = b.prop('loungeChair', 1.62, z - 0.36, 2.3, z + 0.36, 'left', true, 'bar');
    const table = b.prop('sideTable', 0.98, z - 0.3, 1.42, z + 0.3, undefined, true, 'bar');
    v.groups.push({ index: group, tile: { x: 1.25, z: z - 0.95 }, props: [chair, table], cash: null });
    v.seats.push({ index: v.seats.length, group, sit: { x: 1.92, z }, facing: FACE.left, serve: { x: 0.45, z: z - 0.62 }, node, top: 0.4 });
    group++;
  }
  for (const [z0, z1] of [[12.92, 14.28], [14.52, 15.88]]) {
    const z = (z0 + z1) / 2;
    const seat = b.prop('banquette', LAKE, z0, -1.66, z1, 'right', true, 'bar');
    const node = b.node(`lounge_${group}`, -0.5, z);
    b.edge(z < 14.4 ? 'lounge_6' : 'lounge_7', node);
    v.groups.push({ index: group, tile: { x: -1.2, z }, props: [seat], cash: null });
    v.seats.push({ index: v.seats.length, group, sit: { x: -1.92, z }, facing: FACE.right, serve: { x: -0.9, z: z - 0.62 }, node, top: 0.4 });
    group++;
  }
  b.chain(previous, 'corr_end', 'vest_rear');
  v.openGroups = 2;
  b.anchor('home_bartender', 0.9, 1.6);
  b.anchor('tile_up_bartender', -REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_refurb', REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_menu', 1.3, 3.6);
  b.anchor('tile_station', -1.5, 10.8);
  b.anchor('tile_station_jukebox', -1.15, 12.4);

  // The furnishings: coats by the door, the ice and glasses on the service sideboard opposite the bar, a plant at
  // the bar's end and in the back corner, the drinks trolley by the lounge; from the Luxury refit, the plaid carpet.
  b.prop('wallBoard', -2.2, WALL, -1.1, WALL + 0.05, 'rear', false, 'bar');
  if (tier <= 0) {
    b.prop('crates', 1.6, 5.0, NEAR, 6.4, 'left', true, 'bar');
    b.prop('crates', LAKE, 8.62, -1.86, 9.36, 'right', true, 'bar');
  } else {
    b.prop('coatStand', 1.9, 0.3, NEAR, 0.72);
    b.prop('sideboard', 1.9, 5.0, NEAR, 7.4, 'left', true, 'bar');
    b.prop('planter', LAKE, 8.7, -1.92, 9.28, 'right', true, 'bar');
  }
  backRoom(b, 'cellar', 'right', 0.5, 14.95);
  if (tier >= 2) b.prop('trolley', 1.82, 8.2, NEAR, 9.25, 'left', true, 'bar');
  // Session 36: plain wool mats, no figure (a moss mat in tobacco, then deep chocolate in cognac with a gold line).
  if (tier === 2) v.carpets.push({ rect: rect(0.55, 9.85, INNER - 0.1, 16.25), style: 'moss' });
  if (tier >= 3) v.carpets.push({ rect: rect(-INNER + 0.3, 2.4, INNER - 0.3, 14.6), style: 'tobacco' });
  return b.layout;
}

/**
 * The observation dome: a glass roof over rows of plush seats facing the lake; guests wait at the rope up front
 * to be shown in. The blanket basket stands at the back.
 */
function buildDome(tier: number): CarriageLayout {
  if (layoutOptions().beachLounge) return buildBeachLounge(tier);
  const b = new LayoutBuilder('dome');
  const v = newVenue('dome');
  b.layout.venue = v;
  const front = 2.0;
  venueShell(b, front);
  b.prop('rope', 0.35, 3.62, INNER - 0.05, 3.78, 'rear');
  v.counter = { pad: { x: -0.22, z: 3.3 }, queue: [{ x: -1.0, z: 3.3 }, { x: -1.6, z: 2.6 }, { x: -1.6, z: 1.8 }, { x: -1.0, z: 1.2 }], facing: FACE.right };
  b.prop('basket', 1.58, 15.3, 2.28, 15.9, 'left');
  v.stations.push({ item: 'blanket', pad: { x: 1.15, z: 14.6 } });
  v.cash = { x: -0.25, z: 14.8 };
  v.sign = { x: 0.8, z: 9.0 };
  b.node('dome_front', 0.3, 2.4);
  b.node('rope', -0.9, 4.2);
  b.chain('vest_front', 'dome_front', 'rope');
  let previous = 'rope';
  let group = 0;
  for (const z of [5.0, 6.7, 8.4, 10.1, 11.8, 13.5]) {
    const node = b.node(`row_${group}`, -0.6, z);
    b.edge(previous, node);
    previous = node;
    const s0 = b.prop('domeSeat', 0.32, z - 0.3, 0.92, z + 0.3, 'left');
    const s1 = b.prop('domeSeat', 1.32, z - 0.3, 1.92, z + 0.3, 'left');
    v.groups.push({ index: group, tile: { x: 1.12, z }, props: [s0, s1], cash: null });
    v.seats.push({ index: v.seats.length, group, sit: { x: 0.62, z }, facing: FACE.left, serve: { x: -0.24, z }, node, top: 0.4 });
    v.seats.push({ index: v.seats.length, group, sit: { x: 1.62, z }, facing: FACE.left, serve: { x: -0.24, z }, node, top: 0.4 });
    group++;
  }
  b.node('basket', 0.4, 14.9);
  b.edge(previous, 'basket');
  b.chain('basket', 'corr_end', 'vest_rear');
  v.openGroups = 1;
  b.anchor('home_host', 0.5, 2.5);
  b.anchor('tile_up_host', -REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_refurb', REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_menu', -1.5, 7.6);

  // The furnishings: the route map on the front wall and the guidebooks and binoculars on the dresser below it, a
  // lamp on a side table between the telescopes, plants at the back; a runner, then a plain powder-blue mat, under the rows.
  b.prop('wallBoard', 1.0, WALL, 2.1, WALL + 0.05, 'rear', false, 'dome');
  if (tier <= 0) {
    b.prop('crates', 1.5, 0.3, NEAR, 1.3, 'left', true, 'dome');
  } else {
    b.prop('sideboard', 1.88, 0.3, NEAR, 1.9, 'left', true, 'dome');
    b.prop('sideTable', LAKE, 10.5, -1.9, 10.98, undefined, true, 'dome');
  }
  // Fix list 4.7: the store at the back (blankets folded on shelves, the guidebooks, binoculars in their cases).
  backRoom(b, 'store', 'left', -0.5, 15.0);
  if (tier >= 2) {
    b.prop('sideTable', LAKE, 3.98, -1.9, 4.44, undefined, true, 'dome');
    b.prop('planter', LAKE, 13.9, -1.92, 14.35, 'right', true, 'dome');
  }
  if (tier === 1) v.carpets.push({ rect: rect(-1.75, 4.3, -0.95, 14.1), style: 'jute' });
  if (tier === 2) {
    // A rug under the seats and a runner along the windows, where guests stand to look out.
    v.carpets.push({ rect: rect(0.12, 4.3, 2.18, 14.1), style: 'runner' });
    v.carpets.push({ rect: rect(-1.8, 4.3, -0.95, 14.1), style: 'runner' });
  }
  // Session 36 (owner: "too dark… lighter… fewer patterns"): a powder-blue mat in ivory and gold, plain.
  if (tier >= 3) v.carpets.push({ rect: rect(-INNER + 0.1, 4.15, INNER - 0.1, 14.3), style: 'dove' });
  return b.layout;
}

/**
 * The Riviera's Beach Lounge (owner, 26 Nov, with a reference image: "basically where there's a lot of sand and it's
 * basically a beach… simulate an entire beach and how people would feel… no chairs… a better full glass window"):
 * the dome's mechanic on a beach. Guests wait at the rope and are shown to a sun lounger (two to a row, heads to the
 * platform wall, looking out at the sea through tall glass), where they stretch out and every scenic view pays them.
 * Along the lake side a shallow lagoon with rocks round it, a volleyball net, surfboards by the door and, from Bamboo,
 * a thatched tiki bar at the back; striped towels on the sand, umbrellas over every other row, string lights along the
 * windows. The rope, the usher's pad, the blanket basket and every seat's serve spot are where the dome has them.
 */
function buildBeachLounge(tier: number): CarriageLayout {
  const b = new LayoutBuilder('dome');
  const v = newVenue('dome');
  b.layout.venue = v;
  const front = 2.0;
  venueShell(b, front);
  // Tall glass, sill to roof line, on both sides.
  b.layout.windowBand = [0.16, 1.06];
  b.prop('rope', 0.35, 3.62, INNER - 0.05, 3.78, 'rear');
  v.counter = { pad: { x: -0.22, z: 3.3 }, queue: [{ x: -1.0, z: 3.3 }, { x: -1.6, z: 2.6 }, { x: -1.6, z: 1.8 }, { x: -1.0, z: 1.2 }], facing: FACE.right };
  b.prop('basket', 1.58, 15.3, 2.28, 15.9, 'left');
  v.stations.push({ item: 'blanket', pad: { x: 1.15, z: 14.6 } });
  v.cash = { x: -0.25, z: 14.8 };
  v.sign = { x: 0.8, z: 9.0 };
  b.node('dome_front', 0.3, 2.4);
  b.node('rope', -0.9, 4.2);
  b.chain('vest_front', 'dome_front', 'rope');
  let previous = 'rope';
  let group = 0;
  for (const z of [5.0, 6.7, 8.4, 10.1, 11.8, 13.5]) {
    const node = b.node(`row_${group}`, -0.6, z);
    b.edge(previous, node);
    previous = node;
    const l0 = b.prop('lounger', 0.3, z - 0.68, 1.98, z - 0.1, 'left');
    const l1 = b.prop('lounger', 0.3, z + 0.1, 1.98, z + 0.68, 'left');
    v.groups.push({ index: group, tile: { x: 1.12, z }, props: [l0, l1], cash: null });
    for (const dz of [-0.39, 0.39]) {
      v.seats.push({ index: v.seats.length, group, sit: { x: 1.08, z: z + dz }, facing: FACE.left, serve: { x: -0.24, z }, node, top: 0.3, lounge: true });
    }
    // An umbrella over every other row, its pole by the wall between the two loungers.
    if (tier >= 1 && group % 2 === 1) b.prop('beachDecor', 2.0, z - 0.08, 2.24, z + 0.08, 'left', false, 'umbrella');
    group++;
  }
  b.node('basket', 0.4, 14.9);
  b.edge(previous, 'basket');
  b.chain('basket', 'corr_end', 'vest_rear');
  v.openGroups = 1;
  b.anchor('home_host', 0.5, 2.5);
  b.anchor('tile_up_host', -REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_refurb', REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_menu', -0.8, 10.45);
  b.prop('wallBoard', 1.0, WALL, 2.1, WALL + 0.05, 'rear', false, 'dome');
  if (tier <= 0) b.prop('crates', 1.5, 0.3, NEAR, 1.3, 'left', true, 'dome');
  else b.prop('sideboard', 1.88, 0.3, NEAR, 1.9, 'left', true, 'dome');
  backRoom(b, 'store', 'left', -0.5, 15.0);
  if (tier >= 1) {
    // The lagoon along the lake side: shallow water inside a ring of rocks.
    const lagoon = rect(-INNER + 0.06, 5.3, -1.25, 10.2);
    b.prop('beachDecor', lagoon.x0, lagoon.z0, lagoon.x1, lagoon.z1, 'right', true, 'lagoon');
    v.lagoon = rect(lagoon.x0 + 0.12, lagoon.z0 + 0.14, lagoon.x1 - 0.14, lagoon.z1 - 0.14);
    b.prop('beachDecor', -2.2, 10.75, -1.32, 13.0, 'right', true, 'net');
    b.prop('beachDecor', -2.25, 3.95, -1.9, 4.75, 'right', true, 'surfboards');
    // Towels on the sand by the water, string lights along the windows.
    b.prop('beachDecor', -1.18, 5.7, -0.7, 6.6, 'right', false, 'towel');
    b.prop('beachDecor', -1.18, 8.2, -0.7, 9.1, 'right', false, 'towelB');
    b.prop('beachDecor', LAKE, 4.3, LAKE + 0.04, 14.5, 'right', false, 'lights');
  }
  if (tier >= 2) b.prop('beachDecor', -2.25, 13.35, -1.15, 14.75, 'right', true, 'tikibar');
  return b.layout;
}

/**
 * The cinema car (session 21, owner: "add a small movie theatre"): the box office and popcorn counter by the door,
 * two straight rows of seats facing the screen on the lake side, the projector square to it at the back. Guests take
 * a seat and wait; start the film at the projector and every seat watching pays its ticket when it ends. Popcorn on
 * the way.
 */
function buildCinema(tier: number): CarriageLayout {
  const b = new LayoutBuilder('cinema');
  const v = newVenue('cinema');
  b.layout.venue = v;
  const front = 2.0;
  venueShell(b, front);
  b.prop('concession', 1.42, 2.3, INNER, 4.9, 'left');
  b.prop('popcornMachine', 1.62, 2.5, 2.24, 3.3, 'left', false);
  // Session 24: at the counter's end nearest the camera, where nothing stands between them (a pad against its
  // side was half hidden behind it).
  v.stations.push({ item: 'popcorn', pad: { x: 1.0, z: 5.45 } });
  v.cash = { x: 0.98, z: 4.35 };
  b.prop('screen', -INNER, 6.8, -1.98, 12.8, 'right');
  // Fix list 5.6 (owner: "align the seats and the projector"): the projector stands at the back of the house, on the
  // far side of the aisle, square to the middle of the screen, so its beam runs straight across over the seats.
  const screenMid = 9.8;
  // Phase 1: in the back aisle in the gap between the third and fourth pairs.
  v.projector = { x: 1.2, z: screenMid + 1.8 };
  b.prop('projector', 1.6, screenMid - 0.5, NEAR, screenMid + 0.5, 'left');
  v.extras.push(
    { key: 'menu_snacks', props: [b.prop('candyCart', LAKE, 2.3, -1.72, 3.4, 'right')] },
    { key: 'menu_premiere', props: [b.prop('premiere', -0.45, 0.3, 0.45, 5.5, 'rear', false), b.prop('speakers', LAKE, 4.25, -1.94, 4.75, 'right', true, 'spot')] },
    { key: 'station_sound', props: [b.prop('speakers', LAKE, 6.12, -2.0, 6.68, 'right'), b.prop('speakers', LAKE, 12.92, -2.0, 13.48, 'right')] },
  );
  b.node('cin_front', 0.3, front + 0.4);
  b.node('foyer', 0.3, 5.0);
  // Final audit: the cross-walk runs just clear of the first pair of seats (it grazed their corner by 1.5 cm).
  b.node('cross_f', 1.1, 6.05);
  b.node('strip_f', -0.4, 6.05);
  b.chain('vest_front', 'cin_front', 'foyer', 'cross_f');
  b.edge('cross_f', 'strip_f');
  // Two straight rows facing the screen (fix list 5.6: they were staggered), each pair of seats behind its partner in
  // the front row and the three pairs centred on the screen.
  let group = 0;
  let stripPrev = 'strip_f';
  let walkPrev = 'cross_f';
  // Both rows are served from the gap between them (an usher walks along it); the back row's guests come in along the
  // back aisle, past the projector.
  const gapX = -0.52;
  const seat = (row: 'a' | 'b', c: number): void => {
    const x0 = row === 'a' ? -1.8 : 0.0;
    const x1 = x0 + 0.7;
    const sitX = (x0 + x1) / 2 + 0.03;
    const node = b.node(`row${row}_${group}`, row === 'a' ? gapX : 1.05, c);
    if (row === 'a') {
      b.edge(stripPrev, node);
      stripPrev = node;
    } else {
      b.edge(walkPrev, node);
      walkPrev = node;
    }
    const props = [b.prop('cinemaSeat', x0, c - 0.66, x1, c - 0.06, 'left'), b.prop('cinemaSeat', x0, c + 0.06, x1, c + 0.66, 'left')];
    // From the Cosy refit a little table at the end of each pair holds the popcorn.
    if (tier >= 2) props.push(b.prop('sideTable', x0 + 0.18, c + 0.7, x0 + 0.52, c + 1.0, undefined, true, 'cinema'));
    v.groups.push({ index: group, tile: { x: row === 'a' ? -1.45 : 0.4, z: c }, props, cash: null });
    const serve = { x: gapX, z: c + (row === 'a' ? -0.45 : 0.45) };
    for (const dz of [-0.36, 0.36]) v.seats.push({ index: v.seats.length, group, sit: { x: sitX, z: c + dz }, facing: FACE.left, serve, node, top: 0.42 });
    group++;
  };
  // Front row first, then the back row, so each row's nodes chain along its own walkway.
  // Phase 1, the finale (owner: "Cinema 8 seats, +4"): four pairs in each row, centred on the screen, every one bought.
  const pairs = [screenMid - 2.7, screenMid - 0.9, screenMid + 0.9, screenMid + 2.7];
  for (const c of pairs) seat('a', c);
  const backRow: string[] = [];
  for (const c of pairs) {
    seat('b', c);
    backRow.push(walkPrev);
  }
  b.node('cross_r', -0.4, 13.8);
  b.edge(stripPrev, 'cross_r');
  // The projector's pad sits in the back aisle beside it, between the middle and last pairs.
  b.node('booth', v.projector.x, v.projector.z);
  b.edge(backRow[2], 'booth');
  b.edge('booth', backRow[3]);
  // Final audit (found by the pacing simulator: a conductor sent this way walked into the furniture, turned back and
  // was sent again, for ever): from the last pair down its own aisle, then across behind the seats to the corridor's
  // end, clear of the back row and of the back room's corner (a straight line cut through both).
  b.node('back_r', 1.05, 14.6);
  b.node('back_c', 0.0, 14.8);
  b.chain(walkPrev, 'back_r', 'back_c', 'corr_end', 'vest_rear');
  b.edge('cross_r', 'corr_end');
  v.openGroups = 0;
  b.anchor('home_projectionist', 0.05, 15.7);
  b.anchor('tile_up_projectionist', -REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_refurb', REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_menu', -1.3, 2.9);
  b.anchor('tile_station', -1.3, 14.15);

  // The furnishings: posters on the front wall, film reels and a bench in the back corner (then the corner sofa of a
  // home cinema, then a velvet chaise), a coat stand by the door; carpets from the Cosy refit.
  b.prop('wallBoard', -2.24, WALL, -1.0, WALL + 0.05, 'rear', false, 'cinema');
  b.prop('wallBoard', 1.0, WALL, 2.24, WALL + 0.05, 'rear', false, 'cinema');
  if (tier <= 0) {
    b.prop('reels', LAKE, 14.7, -1.4, 16.3, 'right');
    b.prop('crates', LAKE, 5.05, -1.9, 5.65, 'right', true, 'cinema');
  } else {
    b.prop('planter', LAKE, 5.1, -1.92, 5.56, 'right', true, 'cinema');
    b.prop('coatStand', LAKE, 0.3, -1.9, 0.72);
    if (tier === 1) b.prop('reels', LAKE, 15.1, -1.6, 16.3, 'right');
    else b.prop('cornerSofa', LAKE, 15.0, -0.95, 16.35, 'right', true, 'cinema');
  }
  // Fix list 4.7: the film store at the back (cans of film on the shelves, a rewind bench, posters rolled up).
  backRoom(b, 'filmstore', 'right', 0.5, 15.25);
  if (tier === 2) v.carpets.push({ rect: rect(-1.9, 6.5, 0.9, 13.3), style: 'persian' });
  if (tier >= 3) {
    v.carpets.push({ rect: rect(-INNER + 0.1, 2.15, INNER - 0.1, 15.15), style: 'theatre' });
    v.carpets.push({ rect: rect(-INNER + 0.1, 15.15, 0.4, 16.35), style: 'theatre' });
  }
  return b.layout;
}


/**
 * Phase 4, the Kids' Play Car (the Riviera): the gelato freezer up front on the platform side, the puppet theatre
 * across from it, then play corners down both sides, each a toy to play with and a pouf beside it for the parent.
 * A family's child plays while the parent sits; children waiting for the show get louder (the noise carries into the
 * cabins next door), and the puppet show quietens them and pays a ticket a child. Gelato for anyone who asks.
 */
const KIDS_CORNERS = [6.2, 9.2, 12.2];
/** Each corner's play piece, front to back, lake side first (the tall ones on the lake side). */
const KIDS_VARIANTS = ['tower', 'ballpit', 'ship', 'sandpit', 'swings', 'riders'];
function buildKids(tier: number): CarriageLayout {
  const b = new LayoutBuilder('kids');
  const v = newVenue('kids');
  b.layout.venue = v;
  const front = 2.0;
  venueShell(b, front);
  b.prop('freezer', 1.52, 2.3, INNER, 3.9, 'left');
  v.stations.push({ item: 'icecream', pad: { x: 0.86, z: 3.1 } });
  b.prop('puppetTheatre', -INNER, 2.3, -1.5, 4.5, 'right');
  // The show starts from the theatre's side nearest the camera (the theatre itself hides the floor in front of it).
  v.projector = { x: -0.9, z: 5.0 };
  v.sign = { x: -1.9, z: 3.4 };
  b.node('kids_front', 0.2, front + 0.45);
  b.node('show', v.projector.x, v.projector.z);
  b.node('aisle_f', 0.1, 5.0);
  b.chain('vest_front', 'kids_front', 'aisle_f');
  b.edge('aisle_f', 'show');
  b.node('freezer', 0.62, 3.1);
  b.edge('kids_front', 'freezer');
  let group = 0;
  let previous = 'aisle_f';
  for (const c of KIDS_CORNERS) {
    const aisle = b.node(`aisle_${group}`, 0, c + 0.95);
    b.edge(previous, aisle);
    previous = aisle;
    for (const side of [-1, 1]) {
      // The toy against the wall (each corner its own: a ball pit, a slide, a rocking horse, blocks, a play kitchen,
      // a toy railway), the parent's pouf on its aisle side at the rear, where the camera sees the child at play.
      const wx0 = side < 0 ? -INNER : 1.3;
      const wx1 = side < 0 ? -1.3 : INNER;
      // The Riviera, second pass (owner, with a reference image): each corner its own big play piece, the tall ones on
      // the lake side where they hide nothing from the camera: a climbing tower and slide, a ball pit, a pirate ship, a
      // sandpit, swings, spring riders. Each corner runs 2 m along the wall (it was 1.25).
      const variant = KIDS_VARIANTS[group];
      const toy = b.prop('play', wx0, c - 1.45, wx1, c + 0.55, side < 0 ? 'right' : 'left', true, variant);
      const px = side * 1.0;
      const pouf = b.prop('pouf', px - 0.2, c + 0.78, px + 0.2, c + 1.18, undefined, true);
      const node = b.node(`corner_${group}`, side * 0.48, c + 0.95);
      b.edge(aisle, node);
      v.groups.push({ index: group, tile: { x: side * 1.55, z: c + 1.05 }, props: [toy, pouf], cash: null });
      v.seats.push({
        index: v.seats.length, group, sit: { x: px, z: c + 0.98 }, facing: side < 0 ? FACE.left : FACE.right,
        serve: { x: side * 0.42, z: c + 0.98 }, node, top: 0.36,
        // The child plays at the foot of the slide, on the ship's far side, in the pit, at the swings.
        play: variant === 'tower' ? { x: side * 1.62, z: c - 1.15 } : variant === 'ship' ? { x: side * 1.45, z: c + 0.25 } : { x: side * 1.55, z: c - 0.05 },
      });
      group++;
    }
  }
  b.chain(previous, 'corr_end', 'vest_rear');
  v.openGroups = 0;
  b.anchor('home_entertainer', -0.55, 15.55);
  b.anchor('tile_up_entertainer', -REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_refurb', REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_menu', 0.6, 4.55);
  // The menu's pieces (world/UpgradeProps.ts): a sundae cart in the front corner by the freezer, and the puppet
  // theatre dressed for a show.
  v.extras.push(
    { key: 'menu_sundaes', props: [b.prop('sundaeCart', 1.34, 0.45, INNER - 0.04, 1.55, 'left', true)] },
    { key: 'menu_puppets', props: [b.prop('puppetDressing', -INNER, 2.3, -1.5, 4.5, 'right', false)] },
  );
  // The furnishings: crayons and a chalkboard on the front wall, a toy box, cushions; a soft play mat from the Repair,
  // a bright alphabet carpet from the Makeover.
  b.prop('wallBoard', 1.0, WALL, 2.1, WALL + 0.05, 'rear', false, 'kids');
  if (tier <= 0) b.prop('crates', LAKE, 14.0, -1.85, 14.9, 'right', true, 'kids');
  else b.prop('planter', LAKE, 14.2, -1.92, 14.62, 'right', true, 'kids');
  backRoom(b, 'toystore', 'right', 0.5, 15.0);
  // A jute runner once repaired, then a soft play mat wall to wall.
  if (tier === 1) v.carpets.push({ rect: rect(-0.62, 5.6, 0.62, 13.9), style: 'jute' });
  if (tier >= 2 && layoutOptions().keepRooms) {
    // The Riviera's play beach: warm sand wall to wall, a boardwalk down the middle, soft foam tiles under the low
    // corners (all of them at Tiki Paradise).
    v.carpets.push({ rect: rect(-INNER + 0.08, 0.3, INNER - 0.08, 14.85), style: 'sandfloor' });
    v.carpets.push({ rect: rect(-0.58, 2.4, 0.58, 14.4), style: 'boardwalk' });
    KIDS_CORNERS.forEach((c, row) => {
      for (const side of [-1, 1]) {
        const variant = KIDS_VARIANTS[row * 2 + (side < 0 ? 0 : 1)];
        if (tier < 3 && variant !== 'ballpit' && variant !== 'riders') continue;
        const x0 = side < 0 ? -INNER + 0.12 : 1.25;
        const x1 = side < 0 ? -1.25 : INNER - 0.12;
        v.carpets.push({ rect: rect(x0, c - 1.4, x1, c + 0.5), style: (row + (side < 0 ? 0 : 1)) % 2 ? 'foamCool' : 'foam' });
      }
    });
  } else if (tier >= 2) v.carpets.push({ rect: rect(-INNER + 0.08, 0.3, INNER - 0.08, 14.85), style: 'playmat' });
  return b.layout;
}

/**
 * Phase 4, the Spa Car (the Riviera): the robe rack up front, then massage tables lengthwise down both sides with the
 * aisle between them. A guest takes a robe, lies down and waits; three seconds' massage at the table, and they pay;
 * when they go, the table wants fresh towels before the next. The Masseur does all of it once hired.
 */
const SPA_TABLES = [6.1, 9.6, 13.1];
function buildSpa(tier: number): CarriageLayout {
  const b = new LayoutBuilder('spa');
  const v = newVenue('spa');
  b.layout.venue = v;
  const front = 2.0;
  venueShell(b, front);
  b.prop('robeRack', 1.62, 2.3, INNER, 3.95, 'left');
  v.stations.push({ item: 'robe', pad: { x: 0.92, z: 3.1 } });
  b.prop('fountain', -INNER, 2.4, -1.62, 3.6, 'right');
  b.node('spa_front', 0.2, front + 0.45);
  b.node('aisle_f', 0, 4.6);
  b.chain('vest_front', 'spa_front', 'aisle_f');
  let group = 0;
  let previous = 'aisle_f';
  for (const c of SPA_TABLES) {
    const aisle = b.node(`aisle_${group}`, 0, c);
    b.edge(previous, aisle);
    previous = aisle;
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? -2.16 : 1.36;
      const x1 = side < 0 ? -1.36 : 2.16;
      const table = b.prop('massageTable', x0, c - 1.0, x1, c + 1.0, side < 0 ? 'right' : 'left', true);
      const node = b.node(`table_${group}`, side * 0.4, c + 0.3);
      b.edge(aisle, node);
      // Whoever massages stands at the table's side, on the aisle, a little past its middle (toward the camera).
      v.groups.push({ index: group, tile: { x: side * 1.3, z: c }, props: [table], cash: null });
      v.seats.push({ index: v.seats.length, group, sit: { x: (x0 + x1) / 2, z: c }, facing: FACE.rear, serve: { x: side * 0.92, z: c + 0.3 }, node, top: 0.62, lie: true });
      group++;
    }
  }
  b.chain(previous, 'corr_end', 'vest_rear');
  v.openGroups = 0;
  b.anchor('home_masseur', 0.55, 15.55);
  b.anchor('tile_up_masseur', -REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_refurb', REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_menu', 1.45, 14.95);
  // Hot Stones (world/UpgradeProps.ts): a stone warmer at the head of every massage table, against the wall.
  v.extras.push({
    key: 'menu_stones',
    props: SPA_TABLES.flatMap((c) => [-1, 1].map((side) => b.prop('stoneWarmer', side < 0 ? -2.12 : 1.5, c - 1.44, side < 0 ? -1.5 : 2.12, c - 1.1, side < 0 ? 'right' : 'left', true))),
  });
  // The owner (26 Nov): "on entry walls… disfigured, wrongly put boards". The board hung across the gangway door;
  // it sits on the solid wall beside it now (the gangway is ±GANGWAY_HALF).
  b.prop('wallBoard', -2.2, WALL, -1.1, WALL + 0.05, 'rear', false, 'spa');
  // The owner: "the spa area is way too empty in all the stages… lighten up the mood". The front corners dressed by
  // tier (a zen corner by the fountain, a towel shelf by the robes), stepping stones and string lights from Bamboo.
  if (tier >= 1) {
    b.prop('spaDecor', -INNER, 0.32, -1.3, 2.2, 'right', true, 'zen');
    b.prop('spaDecor', 1.3, 0.32, INNER, 2.1, 'left', true, 'shelf');
  }
  if (tier >= 2) {
    b.prop('spaDecor', -0.34, 4.7, 0.34, 14.4, 'right', false, 'path');
    b.prop('spaDecor', LAKE, 4.8, LAKE + 0.06, 14.4, 'right', false, 'lights');
  }
  // Plants and candles between the tables (from the Repair); stones and bamboo at Luxury.
  for (const z of [7.85, 11.35]) {
    if (tier >= 1) b.prop('planter', LAKE, z - 0.2, -1.94, z + 0.2, 'right', true, 'spa');
    if (tier >= 2) b.prop('planter', 1.94, z - 0.2, NEAR, z + 0.2, 'left', true, 'low');
  }
  backRoom(b, 'spastore', 'left', -0.5, 15.0);
  // A jute runner once repaired, then pale stone wall to wall.
  if (tier === 1) v.carpets.push({ rect: rect(-0.7, 4.9, 0.7, 14.6), style: 'jute' });
  // Session 69 (the spa reference): pale oiled deck boards at Tiki Luxury, still light.
  if (tier >= 2) v.carpets.push({ rect: rect(-INNER + 0.08, 0.3, INNER - 0.08, 14.85), style: tier >= 3 ? 'deckPale' : 'stone' });
  return b.layout;
}

/**
 * Phase 4, the Pool Car (the Riviera's finale): a pool along the lake side under the windows, loungers crosswise
 * down the platform side, the towel cart up front, the skimmer's net at the pool's far end. A guest swims, climbs out
 * onto their lounger and waits for a towel (they pay as it is handed over). The leaves blown in settle on the water;
 * past a point nobody wants to swim until it is skimmed. The Lifeguard skims and hands out towels.
 */
const POOL = { x0: -2.24, x1: 0.32, z0: 4.3, z1: 12.9 };
const LOUNGERS = [5.0, 6.45, 7.9, 9.35, 10.8, 12.25];
function buildPool(tier: number): CarriageLayout {
  const b = new LayoutBuilder('pool');
  const v = newVenue('pool');
  b.layout.venue = v;
  const front = 2.0;
  venueShell(b, front);
  b.prop('towelCart', 1.62, 2.3, INNER, 3.55, 'left');
  v.stations.push({ item: 'towel', pad: { x: 0.95, z: 2.95 } });
  b.prop('pool', POOL.x0, POOL.z0, POOL.x1, POOL.z1, 'right');
  v.water = rect(POOL.x0 + 0.14, POOL.z0 + 0.14, POOL.x1 - 0.14, POOL.z1 - 0.14);
  b.prop('skimmer', -2.24, 13.25, -1.7, 13.85, 'right');
  v.skim = { x: -1.05, z: 13.6 };
  v.sign = { x: -1.0, z: 8.6 };
  b.node('pool_front', 0.2, front + 0.45);
  b.node('deck_f', 0.72, 4.2);
  b.chain('vest_front', 'pool_front', 'deck_f');
  let group = 0;
  let previous = 'deck_f';
  for (const c of LOUNGERS) {
    const node = b.node(`deck_${group}`, 0.72, c);
    b.edge(previous, node);
    previous = node;
    // Crosswise, its head to the wall; the swimmer's place in the water across the deck from it.
    const lounger = b.prop('lounger', 1.12, c - 0.32, INNER - 0.04, c + 0.32, 'left', true);
    v.groups.push({ index: group, tile: { x: 1.3, z: c }, props: [lounger], cash: null });
    v.seats.push({
      index: v.seats.length, group, sit: { x: -0.95 + (group % 2 ? -0.45 : 0.2), z: c }, facing: group % 2 ? FACE.rear : FACE.front,
      serve: { x: 0.72, z: c + 0.36 }, node, top: 0.1, rest: { x: 1.78, z: c },
    });
    group++;
  }
  b.node('skim', v.skim.x, v.skim.z);
  b.node('deck_r', 0.72, 13.6);
  b.chain(previous, 'deck_r', 'skim');
  b.chain('deck_r', 'corr_end', 'vest_rear');
  v.openGroups = 0;
  b.anchor('home_lifeguard', 0.55, 15.55);
  b.anchor('tile_up_lifeguard', -REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_refurb', REAR_TILE_X, REAR_TILE_Z);
  b.anchor('tile_menu', 1.55, 14.65);
  // Cabanas (world/UpgradeProps.ts): a striped hood over the head of every lounger, against the wall.
  v.extras.push({ key: 'menu_cabanas', props: LOUNGERS.map((c) => b.prop('cabana', INNER - 0.56, c - 0.38, INNER - 0.01, c + 0.38, 'left', false)) });
  b.prop('lifeguardChair', 1.72, 13.2, NEAR, 13.95, 'left', true);
  b.prop('wallBoard', -2.2, WALL, -1.1, WALL + 0.05, 'rear', false, 'pool');
  backRoom(b, 'poolstore', 'left', -0.5, 14.95);
  // A jute runner along the deck once repaired, then teak decking wall to wall round the pool.
  if (tier === 1) v.carpets.push({ rect: rect(0.42, 4.25, 1.05, 13.95), style: 'jute' });
  if (tier >= 2) {
    // Round the pool, never under it (its basin has its own tiled floor).
    v.carpets.push({ rect: rect(-INNER + 0.08, 0.3, INNER - 0.08, POOL.z0 - 0.02), style: 'deck' });
    v.carpets.push({ rect: rect(POOL.x1 + 0.02, POOL.z0 - 0.02, INNER - 0.08, POOL.z1 + 0.02), style: 'deck' });
    v.carpets.push({ rect: rect(-INNER + 0.08, POOL.z1 + 0.02, INNER - 0.08, 14.8), style: 'deck' });
  }
  return b.layout;
}

const BUILDERS: Record<CarriageType, (tier: number) => CarriageLayout> = {
  lobby: buildLobby,
  sleeper: buildSleeper,
  familySleeper: buildFamilySleeper,
  bathroom: buildBathroom,
  supply: buildSupply,
  luggage: buildLuggage,
  cafe: buildCafe,
  dining: buildDining,
  bar: buildBar,
  dome: buildDome,
  cinema: buildCinema,
  kids: buildKids,
  spa: buildSpa,
  pool: buildPool,
  honeymoon: buildHoneymoon,
};

const VENUE_TYPES: ReadonlySet<CarriageType> = new Set<CarriageType>(['cafe', 'dining', 'bar', 'dome', 'cinema', 'kids', 'spa', 'pool']);
/** The venue carriages (session 20; the cinema since session 21). */
export const isVenueType = (type: CarriageType): boolean => VENUE_TYPES.has(type);

const cache = new Map<string, CarriageLayout>();

/** Which floor plan a carriage uses at a refit tier: passenger carriages change plan with their class. */

export function layoutKey(type: CarriageType, tier = 0): string {
  // Session 21: a venue's furnishings change with every refit (its tables, seats and pads stay where they are).
  if (isVenueType(type)) return `${type}:${Math.min(3, Math.max(0, tier))}`;
  if (type === 'familySleeper' || type === 'honeymoon') return `${type}:0`;
  if (type !== 'lobby' && type !== 'sleeper') return type;
  const t = keptTier(Math.min(5, Math.max(0, tier)));
  return `${type}:${t <= SHARED_PLAN_TIER ? 0 : t}`;
}

/** The floor plan of a carriage type (passenger carriages: at a refit tier, which sets their class). */
export function getLayout(type: CarriageType, tier = 0): CarriageLayout {
  const key = layoutKey(type, tier);
  let layout = cache.get(key);
  if (!layout) {
    layout = BUILDERS[type](tier);
    // Phase 4: what the route serves in place of an item (the Riviera's café blends smoothies at the espresso machine).
    if (layout.venue) for (const s of layout.venue.stations) s.item = routeItem(s.item);
    cache.set(key, layout);
  }
  return layout;
}

export const carriageOriginZ = (index: number): number => index * CARRIAGE_PITCH;

export const trainRearZ = (carriageCount: number): number => carriageOriginZ(carriageCount - 1) + CARRIAGE_LENGTH;

/** Rear deck behind the last carriage, where the coupling tile sits. */
export function rearDeck(carriageCount: number): { room: Rect; tile: Vec2 } {
  const z = trainRearZ(carriageCount) + GANGWAY_LENGTH;
  return { room: rect(-1.3, z, 1.3, z + REAR_DECK_LENGTH), tile: { x: 0, z: z + REAR_DECK_LENGTH / 2 } };
}

/** Station platform walkable area (world coordinates, platform stopped). */
export function platformRoom(carriageCount: number): Rect {
  return rect(PLATFORM_X0, -LOCOMOTIVE_LENGTH, PLATFORM_X0 + PLATFORM_WIDTH, trainRearZ(carriageCount) + 3);
}

/** Walk-over zone radii (metres), shared by gameplay and the placement test so they cannot drift apart. */
/**
 * Session 26 (owner, after My Perfect Hotel: "a logo above the thing, and when you reach that place it does the
 * thing"): the furniture a pad serves, with the height of its top. A pad's floating icon hangs over the nearest of
 * these beside it (the espresso machine, the urn, the desk, a washroom's shelf), not over the floor.
 */
export const SERVICE_PROP_HEIGHT: Partial<Record<PropKind, number>> = {
  desk: 0.9, urn: 1.2, linen: 1.7, rack: 0.95, bin: 0.6, washShelf: 0.9, shelfTowel: 0.65, shelfRoll: 0.65, crateBay: 0.95,
  luggageRack: 0.95, closet: 1.8, laundry: 1.0, counter: 0.95, espresso: 1.4, pastryCase: 1.3, pastries: 1.1, beans: 1.2,
  range: 0.95, pass: 1.0, bar: 1.05, basket: 0.6, rope: 0.9, projector: 1.05, concession: 0.95, popcornMachine: 1.5,
  freezer: 1.0, puppetTheatre: 1.6, robeRack: 1.5, towelCart: 1.0, skimmer: 1.3,
};

export const ZONE_RADIUS = {
  desk: 0.45,
  source: 0.5,
  rack: 0.6,
  bin: 0.42,
  request: 0.62,
  spot: 0.36,
  restock: 0.6,
  crate: 0.6,
  tile: 0.6,
  coupleTile: 0.8,
  /** A venue's serve pads: beside a table, a stool or a dome row; the café counter and the dome's rope. */
  serve: 0.42,
} as const;
/** Unlock tiles are squares this wide on the floor. */
/** Unlock tiles: a metre square (session 15, was 1.2 m: the big plates would not fit clear of the walls). */
export const TILE_SIZE = 1.0;
export const COUPLE_TILE_SIZE = 1.6;
/**
 * A covered (locked) room's lid (session 22): its edges just above the room's walls, rising a little to a flat top
 * inset from them (with full-height walls, a low dome is enough to read as a lid over the room).
 */
export const COVER_BASE = INTERIOR_WALL_HEIGHT + 0.015;
export const COVER_TOP = INTERIOR_WALL_HEIGHT + 0.09;
export const COVER_INSET = 0.38;

/**
 * A locked room's price tile (session 22): in the corridor at its door, hugging the partition (the room itself is
 * shut and covered until it is bought). Walking past never spends: tiles wait for a short dwell.
 */
const DOOR_TILE_OUT = 0.32;
export function doorTileSpot(door: [number, number]): Vec2 {
  // Out in the corridor a little (the room's wall, as tall as the outer walls, hides the strip of floor along it).
  return { x: PARTITION_X0 - TILE_SIZE / 2 - DOOR_TILE_OUT, z: (door[0] + door[1]) / 2 };
}

/** A washroom's tip pile sits this far from its restock point. */
export const BATH_PILE_OFFSET: Vec2 = { x: -0.35, z: 0.55 };

/** Station upgrade tiles on the platform (world coordinates while the train is in), beside the lobby. */
export const STATION_TILE_POS: Record<'exterior' | 'marketing', Vec2> = {
  exterior: { x: PLATFORM_X0 + 2.4, z: 7.0 },
  marketing: { x: PLATFORM_X0 + 2.4, z: 9.2 },
};

export type FootprintKind = 'zone' | 'tile' | 'pile' | 'home';

/**
 * Everything the player walks over in a carriage, in local coordinates: zones, unlock tiles, cash piles
 * and staff homes. `group` marks things that never exist at the same time (a cabin's tile and its
 * request zone), so they may share a spot.
 */
export interface Footprint {
  id: string;
  kind: FootprintKind;
  x: number;
  z: number;
  /** Circle radius, or half the side for tiles. */
  r: number;
  group?: string;
  /** Props that stand where this tile is once it is bought (a venue's table, the piano): it may lie under them. */
  replaces?: number[];
}

export function footprints(layout: CarriageLayout): Footprint[] {
  const out: Footprint[] = [];
  const a = layout.anchors;
  const zone = (id: string, p: Vec2 | undefined, r: number, group?: string): void => {
    if (p) out.push({ id, kind: 'zone', x: p.x, z: p.z, r, group });
  };
  const tile = (id: string, p: Vec2 | undefined, group?: string, replaces?: number[]): void => {
    if (p) out.push({ id, kind: 'tile', x: p.x, z: p.z, r: TILE_SIZE / 2, group, replaces });
  };
  const pile = (id: string, p: Vec2 | undefined): void => {
    if (p) out.push({ id, kind: 'pile', x: p.x, z: p.z, r: 0.28 });
  };
  zone('desk', a.deskService, ZONE_RADIUS.desk);
  pile('deskCash', a.deskCash);
  pile('startCash', a.startCash);
  zone('urn', a.urn, ZONE_RADIUS.source);
  zone('linen', a.linen, ZONE_RADIUS.source);
  zone('rack', a.rack, ZONE_RADIUS.rack);
  zone('bin', a.bin, ZONE_RADIUS.bin);
  zone('closet', a.closet, ZONE_RADIUS.source);
  zone('shelf_towel', a.shelf_towel, ZONE_RADIUS.source);
  zone('shelf_roll', a.shelf_roll, ZONE_RADIUS.source);
  zone('crateDrop', a.crateDrop, ZONE_RADIUS.crate);
  tile('tile_refurb', a.tile_refurb);
  for (const role of ['attendant', 'porter', 'runner', 'barista', 'chef', 'waiter', 'bartender', 'host', 'entertainer', 'masseur', 'lifeguard']) {
    // A staff member's hire tile sits on their home, then the training tile does: never together.
    tile(`tile_up_${role}`, a[`tile_up_${role}`], `staff_${role}`);
    tile(`hire_${role}`, a[`home_${role}`], `staff_${role}`);
  }
  for (const cabin of layout.cabins) {
    zone(`request_${cabin.index}`, cabin.center, ZONE_RADIUS.request, `cabin_${cabin.index}`);
    tile(`cabin_tile_${cabin.index}`, doorTileSpot(cabin.door), `cabin_${cabin.index}`);
    cabin.spots.forEach((s, i) => zone(`spot_${cabin.index}_${i}`, s, ZONE_RADIUS.spot, `cabin_${cabin.index}`));
    pile(`tips_${cabin.index}`, cabin.tipPile);
  }
  const venue = layout.venue;
  if (venue) {
    venue.stations.forEach((s, i) => zone(`station_${i}`, s.pad, ZONE_RADIUS.source));
    if (venue.counter) {
      zone('counter', venue.counter.pad, ZONE_RADIUS.serve);
      venue.counter.queue.forEach((q, i) => out.push({ id: `queue_${i}`, kind: 'home', x: q.x, z: q.z, r: 0.26 }));
    }
    if (venue.pass) zone('pass', venue.pass, ZONE_RADIUS.source);
    if (venue.projector) zone('projector', venue.projector, ZONE_RADIUS.source);
    if (venue.skim) zone('skim', venue.skim, ZONE_RADIUS.source);
    pile('venueCash', venue.cash ?? undefined);
    const extras = (prefix: string): number[] => venue.extras.filter((e) => e.key.startsWith(prefix)).flatMap((e) => e.props);
    tile('tile_menu', a.tile_menu, undefined, extras('menu_'));
    tile('tile_station', a.tile_station, undefined, extras('station_'));
    for (const g of venue.groups) {
      tile(`group_tile_${g.index}`, g.tile, `group_${g.index}`, g.props);
      if (g.cash) pile(`group_cash_${g.index}`, g.cash);
    }
    // Serve pads are shared by the seats round one table (one pad per table side).
    const pads = new Map<string, { p: Vec2; group: number }>();
    for (const seat of venue.seats) if (seat.serve) pads.set(`${seat.serve.x.toFixed(2)},${seat.serve.z.toFixed(2)}`, { p: seat.serve, group: seat.group });
    for (const [key, pad] of pads) zone(`serve_${key}`, pad.p, ZONE_RADIUS.serve, `group_${pad.group}`);
  }
  for (const bath of layout.bathrooms) {
    zone(`restock_${bath.index}`, bath.restock, ZONE_RADIUS.restock, `bath_${bath.index}`);
    tile(`bath_tile_${bath.index}`, doorTileSpot(bath.door), `bath_${bath.index}`);
    pile(`bath_tips_${bath.index}`, { x: bath.restock.x + BATH_PILE_OFFSET.x, z: bath.restock.z + BATH_PILE_OFFSET.z });
  }
  return out;
}

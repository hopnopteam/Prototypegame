import { platformObstacles } from '../world/platformLayout';
import type { CarriageType, Rect, Vec2 } from '../core/types';
import {
  carriageOriginZ,
  getLayout,
  PLATFORM_X0,
  platformRoom,
  rearDeck,
  SERVICE_PROP_HEIGHT,
  trainRearZ,
  type CarriageLayout,
} from '../world/layout';
import { NavGraph } from './NavGraph';
import { Walkable, type PlacedLayout } from './Walkable';

export interface PlacedCarriage extends PlacedLayout {
  index: number;
  type: CarriageType;
}

/** The platform's walkway (session 23: outside the ticket stand's lane, so staff never cut through the queue). */
const PLATFORM_SPINE_X = PLATFORM_X0 + 4.5;
/** How far from its pad a piece of furniture still counts as what the pad serves (metres), and how far in from its edge the icon hangs. */
const SERVICE_REACH = 0.9;
const SERVICE_INSET = 0.2;
/** The ticket stand, the luggage barrow, the bench and the newsstand (session 23). */
const PLATFORM_BLOCKED = platformObstacles();
/** Phase 2: the platform's walking grid: spacing, clearance round what stands there, and the stretch it covers (z). */
const PLATFORM_GRID_STEP = 0.9;
const PLATFORM_GRID_MARGIN = 0.3;
const PLATFORM_GRID_Z: [number, number] = [-16, 30];

/** Whether the segment a→b crosses the rectangle (Liang–Barsky clipping). */
function segmentHitsRect(ax: number, az: number, bx: number, bz: number, x0: number, z0: number, x1: number, z1: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dz = bz - az;
  const p = [-dx, dx, -dz, dz];
  const q = [ax - x0, x1 - ax, az - z0, z1 - az];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return true;
}
const PLATFORM_SPINE_STEP = 4;

/**
 * The train as one navigable place: carriages placed end to end, the rear deck, and (at stations) the
 * platform. Owns the nav graph for guests/staff and the walkable areas for everyone.
 */
export class TrainMap {
  readonly nav = new NavGraph();
  readonly walk: Walkable;
  /** The conductor's own floor: the same rooms, walls kept further off (the conductor is drawn larger; Walkable). */
  readonly playerWalk: Walkable;
  carriages: PlacedCarriage[] = [];
  private doorsOpen = false;
  /** Session 22: the opening's covered carriage: its platform doors stay shut until it is opened. */
  private sealed = false;
  private rearDeckEnabled = true;
  /** What is not there yet in each carriage (a venue's tables and extras still to buy): it does not block. */
  closedProps: (index: number) => ReadonlySet<number> | undefined = () => undefined;
  /** Rooms still locked in a carriage (session 22): their doorways are shut until bought. */
  lockedRooms: (index: number) => ReadonlySet<string> | undefined = () => undefined;

  constructor(radius: number, playerWallRadius = radius, npcWallRadius = radius) {
    this.walk = new Walkable(radius, npcWallRadius);
    this.playerWalk = new Walkable(radius, playerWallRadius);
  }

  /**
   * The piece of furniture a pad at (x, z) serves (session 26): the nearest service prop within `reach` metres, as the
   * point over it nearest the pad and its height, or null (a pad in the middle of a room, or on the platform).
   */
  serviceAnchor(x: number, z: number, reach = SERVICE_REACH): { x: number; z: number; height: number } | null {
    let best: { x: number; z: number; height: number } | null = null;
    let bestD = reach;
    for (const c of this.carriages) {
      const closed = this.closedProps(c.index);
      c.layout.props.forEach((p, i) => {
        const height = SERVICE_PROP_HEIGHT[p.kind];
        if (height === undefined || closed?.has(i)) return;
        const r = p.rect;
        const z0 = r.z0 + c.originZ;
        const z1 = r.z1 + c.originZ;
        const d = Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(z0 - z, 0, z - z1));
        if (d >= bestD) return;
        bestD = d;
        // Over the object, a little in from the edge nearest the pad.
        const inX = Math.min(SERVICE_INSET, (r.x1 - r.x0) / 2);
        const inZ = Math.min(SERVICE_INSET, (z1 - z0) / 2);
        best = { x: Math.min(r.x1 - inX, Math.max(r.x0 + inX, x)), z: Math.min(z1 - inZ, Math.max(z0 + inZ, z)), height };
      });
    }
    return best;
  }

  /** `tiers` picks each passenger carriage's floor plan (its class); service cars have one plan. */
  rebuild(types: CarriageType[], doorsOpen = this.doorsOpen, rearDeckEnabled = this.rearDeckEnabled, tiers: readonly number[] = []): void {
    this.doorsOpen = doorsOpen;
    this.rearDeckEnabled = rearDeckEnabled;
    this.carriages = types.map((type, index) => ({ index, type, layout: getLayout(type, tiers[index] ?? 0), originZ: carriageOriginZ(index) }));
    this.buildNav();
    this.buildWalkable();
  }

  setDoorsOpen(open: boolean): void {
    if (open === this.doorsOpen) return;
    this.doorsOpen = open;
    this.nav.setDoorsOpen(open);
    this.buildWalkable();
  }

  get areDoorsOpen(): boolean {
    return this.doorsOpen;
  }

  get count(): number {
    return this.carriages.length;
  }

  get rearZ(): number {
    return trainRearZ(this.carriages.length);
  }

  layoutOf(index: number): CarriageLayout {
    return this.carriages[index].layout;
  }

  nodeId(carriage: number, local: string): string {
    return `c${carriage}:${local}`;
  }

  /** World position of a named anchor in a carriage. */
  anchor(carriage: number, name: string): Vec2 {
    const placed = this.carriages[carriage];
    const a = placed?.layout.anchors[name];
    if (!placed || !a) throw new Error(`Carriage ${carriage} has no anchor "${name}"`);
    return { x: a.x, z: a.z + placed.originZ };
  }

  hasAnchor(carriage: number, name: string): boolean {
    return !!this.carriages[carriage]?.layout.anchors[name];
  }

  toWorld(carriage: number, local: Vec2): Vec2 {
    return { x: local.x, z: local.z + this.carriages[carriage].originZ };
  }

  rearDeck(): { room: Rect; tile: Vec2 } {
    return rearDeck(this.carriages.length);
  }

  platformRoom(): Rect {
    return platformRoom(this.carriages.length);
  }

  /** Every platform door, as world positions and nav node ids. */
  doors(): { carriage: number; inside: Vec2; outside: Vec2; insideNode: string; outsideNode: string }[] {
    const out: { carriage: number; inside: Vec2; outside: Vec2; insideNode: string; outsideNode: string }[] = [];
    for (const c of this.carriages) {
      for (const door of c.layout.doors) {
        out.push({
          carriage: c.index,
          inside: { x: door.inside.x, z: door.inside.z + c.originZ },
          outside: { x: door.outside.x, z: door.outside.z + c.originZ },
          insideNode: this.nodeId(c.index, door.insideNode),
          outsideNode: this.nodeId(c.index, door.outsideNode),
        });
      }
    }
    return out;
  }

  /** Path between world positions, snapping each end to the nearest suitable node. */
  pathBetweenNodes(from: string, to: string): Vec2[] | null {
    return this.nav.findPath(from, to);
  }

  nearestNode(x: number, z: number): string | null {
    // Platform nodes are only valid while the doors are open.
    return this.nav.nearest(x, z, (id) => this.doorsOpen || !id.startsWith('p:'));
  }

  private buildNav(): void {
    const nav = this.nav;
    nav.clear();
    for (const c of this.carriages) {
      for (const node of c.layout.nodes) nav.addNode(this.nodeId(c.index, node.id), node.x, node.z + c.originZ);
      for (const edge of c.layout.edges) nav.addEdge(this.nodeId(c.index, edge.a), this.nodeId(c.index, edge.b), edge.door);
    }
    for (let i = 1; i < this.carriages.length; i++) {
      const front = this.carriages[i].layout.frontNode;
      if (front) nav.addEdge(this.nodeId(i - 1, this.carriages[i - 1].layout.rearNode), this.nodeId(i, front));
    }

    // Rear deck, so the coupling moment can be staged and staff can reach it.
    const deck = this.rearDeck();
    nav.addNode('deck', deck.tile.x, deck.tile.z);
    const last = this.carriages[this.carriages.length - 1];
    if (last) nav.addEdge(this.nodeId(last.index, last.layout.rearNode), 'deck');

    // Platform spine: a line of nodes along the platform, joined to every door.
    const room = this.platformRoom();
    const spine: string[] = [];
    for (let z = room.z0 + 2, k = 0; z <= room.z1 - 1; z += PLATFORM_SPINE_STEP, k++) {
      const id = `p:spine_${k}`;
      nav.addNode(id, PLATFORM_SPINE_X, z);
      if (spine.length > 0) nav.addEdge(spine[spine.length - 1], id, true);
      spine.push(id);
    }
    this.buildPlatformGrid(spine);
    for (const door of this.doors()) {
      let best = spine[0];
      let bestD = Infinity;
      for (const id of spine) {
        const p = nav.position(id);
        const d = Math.abs(p.z - door.outside.z);
        if (d < bestD) {
          bestD = d;
          best = id;
        }
      }
      nav.addEdge(door.outsideNode, best, true);
    }
    nav.setDoorsOpen(this.doorsOpen);
  }

  /** The opening's covered carriage seals its doors (session 22); opening it lets everyone through. */
  setSealed(sealed: boolean): void {
    if (sealed === this.sealed) return;
    this.sealed = sealed;
    this.buildWalkable();
  }

  /** Phase 2: the station upgrades standing on the platform (benches, a kiosk, a trolley) block the way there. */
  private platformExtras: readonly Rect[] = [];

  setPlatformExtras(rects: readonly Rect[]): void {
    this.platformExtras = rects;
    this.buildWalkable();
    this.buildNav();
  }

  /**
   * Phase 2 (owner: "the elements you can walk through… don't do that anymore"): a walking grid over the busy part of
   * the platform, round everything standing on it, so whoever walks there by the nav (staff, quick travel, the
   * autopilot) goes round the benches, the kiosk and the stand instead of into them. Joined to the spine.
   */
  private buildPlatformGrid(spine: string[]): void {
    const nav = this.nav;
    const blocked = [...PLATFORM_BLOCKED, ...this.platformExtras];
    const margin = PLATFORM_GRID_MARGIN;
    const inside = (x: number, z: number): boolean => blocked.some((b) => x > b.x0 - margin && x < b.x1 + margin && z > b.z0 - margin && z < b.z1 + margin);
    const clear = (ax: number, az: number, bx: number, bz: number): boolean => blocked.every((b) => !segmentHitsRect(ax, az, bx, bz, b.x0 - margin, b.z0 - margin, b.x1 + margin, b.z1 + margin));
    const room = this.platformRoom();
    const ids = new Map<string, { id: string; x: number; z: number }>();
    const step = PLATFORM_GRID_STEP;
    const cols = Math.floor((room.x1 - room.x0 - 0.8) / step);
    const z0 = Math.max(room.z0 + 1, PLATFORM_GRID_Z[0]);
    const z1 = Math.min(room.z1 - 1, PLATFORM_GRID_Z[1]);
    for (let i = 0; i <= cols; i++) {
      for (let k = 0; z0 + k * step <= z1; k++) {
        const x = room.x0 + 0.5 + i * step;
        const z = z0 + k * step;
        if (inside(x, z)) continue;
        const id = `p:g_${i}_${k}`;
        nav.addNode(id, x, z);
        ids.set(`${i},${k}`, { id, x, z });
      }
    }
    for (const [key, n] of ids) {
      const [i, k] = key.split(',').map(Number);
      for (const [di, dk] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        const m = ids.get(`${i + di},${k + dk}`);
        if (m && clear(n.x, n.z, m.x, m.z)) nav.addEdge(n.id, m.id, true);
      }
    }
    // Each spine node in the grid's stretch joins the nearest grid node it can reach in a straight line.
    for (const sid of spine) {
      const p = nav.position(sid);
      if (p.z < z0 - step || p.z > z1 + step) continue;
      let best: string | null = null;
      let bestD = Infinity;
      for (const n of ids.values()) {
        const d = Math.hypot(n.x - p.x, n.z - p.z);
        if (d < bestD && clear(p.x, p.z, n.x, n.z)) {
          bestD = d;
          best = n.id;
        }
      }
      if (best && bestD < step * 1.6) nav.addEdge(sid, best, true);
    }
  }

  /** Something bought appeared (or the walls moved): the walkable floor is worked out again. */
  refreshWalkable(): void {
    this.buildWalkable();
  }

  private buildWalkable(): void {
    for (const c of this.carriages) {
      c.closed = this.closedProps(c.index);
      c.locked = this.lockedRooms(c.index);
    }
    const options = {
      doorsOpen: this.doorsOpen,
      doorsSealed: this.sealed,
      platform: this.doorsOpen ? this.platformRoom() : null,
      platformBlocked: this.platformExtras.length ? [...PLATFORM_BLOCKED, ...this.platformExtras] : PLATFORM_BLOCKED,
      rearDeck: this.rearDeckEnabled ? this.rearDeck().room : null,
    };
    this.walk.rebuild(this.carriages, options);
    this.playerWalk.rebuild(this.carriages, options);
  }
}

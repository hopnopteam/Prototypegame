import * as THREE from 'three';
import { easeInQuad, easeOutQuad } from '../core/math';
import { GeoBuilder } from './geo';
import { MATERIALS } from './materials';
import { PALETTE } from './palette';
import { ECONOMY } from '../config/economy';

/** Session 42: piles hold more bills (MPH-style blocks), so the pool is larger; only used slots are drawn. */
const CAPACITY = 1600;
const BILLS = ECONOMY.money.bills;
const BILLS_PER_LAYER = BILLS.perLayer;
const LAYER_HEIGHT = 0.052;
/** A stack's footprint (two bills across, three rows deep, each bill's own size round its middle), probed for solids. */
/**
 * Points over a stack's whole footprint, at most 12 cm apart (a corner-and-middle sample let a 28 cm nightstand stand
 * between its points).
 */
function footprint(hx: number, hz: number): [number, number][] {
  const out: [number, number][] = [];
  const nx = Math.ceil((2 * hx) / 0.12), nz = Math.ceil((2 * hz) / 0.12);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) out.push([-hx + (2 * hx * i) / nx, -hz + (2 * hz * j) / nz]);
  return out;
}
const PILE_PROBES = footprint(0.37, 0.31);
const PILE_PROBE_Y = 0.04;
/** Zero clipping: a cramped room's stack, two bills by two to a layer. */
const COMPACT_PER_LAYER = 4;
/** Where nothing wider fits (a cabana mostly bed): one bill wide, two deep, at most this many layers drawn. */
const NARROW_PER_LAYER = 2;
const NARROW_MAX_LAYERS = 12;
const NARROW_PROBES = footprint(0.18, 0.21);
const COMPACT_PROBES = footprint(0.37, 0.21);
const PILE_SEARCH_STEP = 0.08;
const PILE_SEARCH_MAX = 0.64;
/** A compact stack may go further to find room (anywhere clear in a small cabin, never through its walls). */
const COMPACT_SEARCH_MAX = 1.2;
export const MAX_BILLS_PER_PILE = BILLS.maxPerPile;
const DRAIN_MAX_INTERVAL = 0.05;
/** A bill streamed into a tile: one smooth ease from the conductor's hands, a gentle arc, a slight sway. */
const STREAM_SECONDS = 0.42;
const STREAM_ARC = 0.55;
const STREAM_SWIRL = 0.12;

interface Pile {
  x: number;
  y: number;
  z: number;
  indices: number[];
  /** 1 → 0 after a bill lands: the stack squashes and springs back. */
  bounce: number;
  /** Zero clipping: where the stack is drawn, off its spot, so it never stands in furniture (visual only). */
  ox: number;
  oz: number;
  /** The solids' version the stack was fitted round (a nightstand bought beside a waiting tip refits it). */
  fit: number;
  /** Bills to a layer: 6 (three rows of two), 4 in a cramped room, 2 (one wide) where nothing wider fits. */
  per: number;
}

interface Drain {
  pile: Pile;
  target: () => THREE.Vector3;
  timer: number;
  interval: number;
  /** Called as each bill reaches the collector; the drain is finished when every bill has arrived. */
  arrive: () => void;
}

interface Flight {
  index: number;
  from: THREE.Vector3;
  to: () => THREE.Vector3;
  t: number;
  duration: number;
  delay: number;
  arc: number;
  spin: number;
  /** Sideways swing, so a stream of bills spirals instead of flying in a straight line. */
  swirl: number;
  /** One smooth ease from hand to target (a stream into a tile), not the scoop's hang at the top of the arc. */
  smooth?: boolean;
  /** Pile this bill is landing on (counted as pending there until it lands). */
  pileId?: string;
  onArrive?: () => void;
}

const dummy = new THREE.Object3D();
const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
const tmp = new THREE.Vector3();

/**
 * Physical cash: bills stacked in piles where money was earned, and bills flying in arcs to the player or into
 * a tile. All bills are one InstancedMesh. Bills are purely visual: the wallet changes immediately and the
 * HUD counter rolls up, so a dropped frame can never lose money.
 */
export class CashView {
  readonly mesh: THREE.InstancedMesh;
  /** Which instance slots hold a bill. Slots are handed out lowest-first so `mesh.count` stays small. */
  private readonly used = new Uint8Array(CAPACITY);
  private high = 0;
  private readonly piles = new Map<string, Pile>();
  private readonly flights: Flight[] = [];
  private readonly drains: Drain[] = [];

  /** Bills on show and the instance pool's size (the live performance overlay). */
  stats(): { bills: number; capacity: number } {
    let bills = 0;
    for (let i = 0; i < this.high; i++) bills += this.used[i];
    return { bills, capacity: CAPACITY };
  }

  constructor() {
    // A banded bundle of notes: darker edge, paper band, a round emblem that reads at thumb size.
    const geometry = new GeoBuilder()
      .box(0, 0, 0, 0.36, 0.045, 0.19, PALETTE.cashEdge, 0, { shade: 1 })
      .box(0, 0.003, 0, 0.34, 0.045, 0.17, PALETTE.cash, 0, { shade: 1 })
      .box(0, 0.024, 0, 0.09, 0.006, 0.195, PALETTE.cashBand, 0, { shade: 1 })
      .build();
    this.mesh = new THREE.InstancedMesh(geometry, MATERIALS.solid, CAPACITY);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    for (let i = 0; i < CAPACITY; i++) this.mesh.setMatrixAt(i, hidden);
    this.mesh.count = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  createPile(id: string, x: number, y: number, z: number): void {
    if (!this.piles.has(id)) this.piles.set(id, { x, y, z, indices: [], bounce: 0, ox: 0, oz: 0, fit: -1, per: BILLS_PER_LAYER });
  }

  movePile(id: string, x: number, y: number, z: number): void {
    const pile = this.piles.get(id);
    if (!pile) return;
    pile.x = x;
    pile.y = y;
    pile.z = z;
    this.fitPile(pile);
    this.layoutPile(pile);
  }

  pileCount(id: string): number {
    return this.piles.get(id)?.indices.length ?? 0;
  }

  /** Sets how many bills a pile shows (capped). Extra bills appear instantly. */
  setPileCount(id: string, count: number): void {
    const pile = this.piles.get(id);
    if (!pile) return;
    const target = Math.min(MAX_BILLS_PER_PILE, Math.max(0, Math.floor(count)));
    while (pile.indices.length < target) {
      const index = this.allocate();
      if (index < 0) break;
      pile.indices.push(index);
    }
    while (pile.indices.length > target) this.release(pile.indices.pop()!);
    this.layoutPile(pile);
  }

  /** Bills fly from a point and land on the pile, growing it. */
  /** Zero clipping: what is solid (`SolidField`), so a bill is never drawn inside it. */
  solids: { topAt(x: number, y: number, z: number): number; readonly version?: number } | null = null;

  /** Zero clipping: piles under something (the fruit kiosk's till under its umbrella) take their bills on a low arc. */
  readonly pileArc = new Map<string, number>();

  flyToPile(id: string, from: THREE.Vector3, count: number, onArrive?: () => void): void {
    const pile = this.piles.get(id);
    if (!pile) return;
    const arc = this.pileArc.get(id) ?? 1.2;
    for (let n = 0; n < count; n++) {
      const slot = pile.indices.length + this.pendingFor(id);
      if (slot >= MAX_BILLS_PER_PILE) break;
      const landing = this.slotPosition(pile, slot, new THREE.Vector3());
      this.launch(from.clone(), () => landing, n * 0.05, 0.4, arc, () => {
        pile.bounce = 1;
        this.setPileCount(id, pile.indices.length + 1);
        onArrive?.();
      }, id);
    }
  }

  /**
   * The pile streams into a (moving) target one bill at a time, from the top of the stack, spiralling in.
   * `onBill` fires as each bill arrives, `onDone` after the last. Returns the number of bills.
   */
  vacuum(id: string, target: () => THREE.Vector3, onBill?: (index: number, total: number) => void, onDone?: () => void): number {
    const pile = this.piles.get(id);
    if (!pile) {
      onDone?.();
      return 0;
    }
    const inFlight = this.flights.filter((f) => f.pileId === id);
    const total = pile.indices.length + inFlight.length;
    if (total === 0) {
      onDone?.();
      return 0;
    }
    let arrived = 0;
    const arrive = (): void => {
      onBill?.(arrived, total);
      arrived++;
      if (arrived === total) onDone?.();
    };
    // Bills still on their way to this pile change course to the collector.
    for (const f of inFlight) {
      this.pendingByPile.set(id, Math.max(0, this.pendingFor(id) - 1));
      f.pileId = undefined;
      f.to = target;
      f.onArrive = arrive;
    }
    if (pile.indices.length > 0) {
      // A bigger pile takes a little longer to drain, so it reads as a gush of money (session 42).
      const n = pile.indices.length;
      const seconds = Math.min(BILLS.drainMax, BILLS.drainBase + BILLS.drainPerBill * n);
      this.drains.push({ pile, target, timer: 0, interval: Math.min(DRAIN_MAX_INTERVAL, seconds / n), arrive });
    }
    return total;
  }

  /** Bills fly between two moving points (player → tile). */
  stream(from: () => THREE.Vector3, to: () => THREE.Vector3, count: number, spacing: number, onArrive?: () => void): void {
    for (let n = 0; n < count; n++) {
      this.streamSide = -this.streamSide;
      this.launch(from().clone(), to, n * spacing, STREAM_SECONDS, STREAM_ARC, onArrive, undefined, this.streamSide * STREAM_SWIRL);
      this.flights[this.flights.length - 1].smooth = true;
    }
  }

  removePile(id: string): void {
    const pile = this.piles.get(id);
    if (!pile) return;
    for (const index of pile.indices) this.release(index);
    this.piles.delete(id);
  }

  update(dt: number): void {
    let dirty = false;
    for (let i = this.drains.length - 1; i >= 0; i--) {
      const d = this.drains[i];
      d.timer -= dt;
      while (d.timer <= 0 && d.pile.indices.length > 0) {
        d.timer += d.interval;
        const index = d.pile.indices.pop()!;
        const from = this.slotPosition(d.pile, d.pile.indices.length, new THREE.Vector3());
        this.release(index);
        const side = d.pile.indices.length % 2 ? 1 : -1;
        this.launch(from, d.target, 0, 0.3, 0.75, d.arrive, undefined, side * (0.25 + Math.random() * 0.25));
      }
      if (d.pile.indices.length === 0) this.drains.splice(i, 1);
    }
    const version = this.solids?.version ?? 0;
    for (const pile of this.piles.values()) {
      if (pile.indices.length > 0 && pile.fit !== version) {
        // Still clear where it is: keep it (a refit searches; most changes are elsewhere on the train).
        if (this.stillClear(pile)) pile.fit = version;
        else {
          this.fitPile(pile);
          this.layoutPile(pile);
          dirty = true;
        }
      }
      if (pile.bounce <= 0) continue;
      pile.bounce = Math.max(0, pile.bounce - dt * 5);
      this.layoutPile(pile);
      dirty = true;
    }
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i];
      if (f.delay > 0) {
        f.delay -= dt;
        continue;
      }
      f.t += dt / f.duration;
      const to = f.to();
      const t = Math.min(1, f.t);
      const k = f.smooth ? t * t * (3 - 2 * t) : t < 0.5 ? easeOutQuad(t * 2) * 0.5 : 0.5 + easeInQuad((t - 0.5) * 2) * 0.5;
      tmp.lerpVectors(f.from, to, k);
      tmp.y += Math.sin(t * Math.PI) * f.arc;
      tmp.x += Math.sin(t * Math.PI) * f.swirl;
      dummy.position.copy(tmp);
      dummy.rotation.set(t * f.spin, t * f.spin * 1.7, 0);
      let s = t > 0.85 ? 1 - (t - 0.85) / 0.15 * 0.6 : 1;
      // Zero clipping: a bill passing through a wall or a piece of furniture is not drawn there (it is a few
      // centimetres across and out again within a frame or two; nothing is drawn inside a solid thing).
      if (this.solids && t > 0.02 && t < 0.98 && !Number.isNaN(this.solids.topAt(tmp.x, tmp.y, tmp.z))) s = 0;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(f.index, dummy.matrix);
      dirty = true;
      if (t >= 1) {
        this.flights.splice(i, 1);
        this.release(f.index);
        if (f.pileId) this.pendingByPile.set(f.pileId, Math.max(0, this.pendingFor(f.pileId) - 1));
        f.onArrive?.();
      }
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }

  get flying(): number {
    return this.flights.length;
  }

  private pendingByPile = new Map<string, number>();
  /** Bills streamed into a tile swing left and right in turn, a ribbon of money rather than a line. */
  private streamSide = 1;

  private pendingFor(id: string): number {
    return this.pendingByPile.get(id) ?? 0;
  }

  private launch(from: THREE.Vector3, to: () => THREE.Vector3, delay: number, duration: number, arc: number, onArrive?: () => void, pileId?: string, swirl = 0): void {
    const index = this.allocate();
    if (index < 0) {
      onArrive?.();
      return;
    }
    if (pileId) this.pendingByPile.set(pileId, this.pendingFor(pileId) + 1);
    this.mesh.setMatrixAt(index, hidden);
    this.flights.push({ index, from, to, t: 0, duration, delay, arc, spin: (Math.random() - 0.5) * 8, swirl, pileId, onArrive });
  }

  /** Lowest free slot, or -1 when every bill is in use. Only slots below `high` are drawn. */
  private allocate(): number {
    for (let i = 0; i < CAPACITY; i++) {
      if (this.used[i]) continue;
      this.used[i] = 1;
      if (i + 1 > this.high) {
        this.high = i + 1;
        this.mesh.count = this.high;
      }
      return i;
    }
    return -1;
  }

  private release(index: number): void {
    this.mesh.setMatrixAt(index, hidden);
    this.used[index] = 0;
    while (this.high > 0 && !this.used[this.high - 1]) this.high--;
    this.mesh.count = this.high;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private slotPosition(pile: Pile, slot: number, out: THREE.Vector3): THREE.Vector3 {
    if (slot === 0) this.fitPile(pile);
    const per = pile.per;
    const layer = Math.min(Math.floor(slot / per), per === NARROW_PER_LAYER ? NARROW_MAX_LAYERS - 1 : Infinity);
    const inLayer = slot % per;
    const col = per === NARROW_PER_LAYER ? 0.5 : inLayer % 2;
    const row = per === NARROW_PER_LAYER ? inLayer : Math.floor(inLayer / 2);
    const rowZ = per === BILLS_PER_LAYER ? (row - 1) * 0.21 : (row - 0.5) * 0.21;
    return out.set(pile.x + pile.ox + (col - 0.5) * 0.38, pile.y + 0.025 + layer * LAYER_HEIGHT, pile.z + pile.oz + rowZ);
  }

  /**
   * Zero clipping (a tip beside a bed stood in the nightstand): the stack is drawn at the nearest spot round its own
   * where its whole footprint is clear of furniture and walls. Only where it is drawn moves; the pile's spot (what play
   * reads) is unchanged. Worked out as the first bill lands, so the stack never jumps while it grows.
   */
  private stillClear(pile: Pile): boolean {
    const solids = this.solids;
    if (!solids) return true;
    const probes = pile.per === BILLS_PER_LAYER ? PILE_PROBES : pile.per === COMPACT_PER_LAYER ? COMPACT_PROBES : NARROW_PROBES;
    const y = pile.y + PILE_PROBE_Y;
    for (const [dx, dz] of probes) if (!Number.isNaN(solids.topAt(pile.x + pile.ox + dx, y, pile.z + pile.oz + dz))) return false;
    return true;
  }

  private fitPile(pile: Pile): void {
    pile.ox = 0;
    pile.oz = 0;
    pile.per = BILLS_PER_LAYER;
    const solids = this.solids;
    pile.fit = solids?.version ?? 0;
    if (!solids) return;
    const y = pile.y + PILE_PROBE_Y;
    const clear = (ox: number, oz: number, probes: readonly (readonly [number, number])[]): boolean => {
      for (const [dx, dz] of probes) if (!Number.isNaN(solids.topAt(pile.x + ox + dx, y, pile.z + oz + dz))) return false;
      return true;
    };
    // The full footprint where it fits; in a cramped room (a cabana) the stack two rows deep and taller instead.
    for (const [probes, per] of [[PILE_PROBES, BILLS_PER_LAYER], [COMPACT_PROBES, COMPACT_PER_LAYER], [NARROW_PROBES, NARROW_PER_LAYER]] as const) {
      pile.per = per;
      if (clear(0, 0, probes)) return;
      for (let r = PILE_SEARCH_STEP; r <= (per === BILLS_PER_LAYER ? PILE_SEARCH_MAX : COMPACT_SEARCH_MAX) + 1e-6; r += PILE_SEARCH_STEP) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          const ox = Math.cos(a) * r, oz = Math.sin(a) * r;
          if (clear(ox, oz, probes)) { pile.ox = ox; pile.oz = oz; return; }
        }
      }
    }
    pile.per = BILLS_PER_LAYER;
  }

  private layoutPile(pile: Pile): void {
    // Squash and stretch: the stack dips as a bill lands on it, then springs up.
    const b = pile.bounce;
    const squash = b > 0 ? 1 - Math.sin(b * Math.PI) * 0.22 : 1;
    for (let slot = 0; slot < pile.indices.length; slot++) {
      this.slotPosition(pile, slot, tmp);
      tmp.y = pile.y + (tmp.y - pile.y) * squash;
      dummy.position.copy(tmp);
      dummy.rotation.set(0, (slot % 3) * 0.05 - 0.05, 0);
      const spread = 1 + (1 - squash) * 0.5;
      // A narrow stack stops growing at its cap: the bills over it are kept (and fly when collected), not drawn.
      const shown = pile.per !== NARROW_PER_LAYER || slot < NARROW_PER_LAYER * NARROW_MAX_LAYERS;
      if (shown) dummy.scale.set(spread, squash, spread);
      else dummy.scale.set(0, 0, 0);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(pile.indices[slot], dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

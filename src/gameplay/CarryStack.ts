import { FIRST_PERSON } from '../config/cameraStyle';
import * as THREE from 'three';
import { easeInOutCubic } from '../core/math';
import type { Tweens } from '../core/Tween';
import type { ItemKind } from '../core/types';
import { createItemMesh, createTrayMesh, ITEM_HEIGHT, ON_TRAY, TRAY_TOP } from '../world/ItemMeshes';
import { BAG_DEPTH, BAG_HANDLE_IN, BAG_SCALE } from '../world/CharacterView';
import { FLOOR_Y } from '../world/CarriageView';

const tmp = new THREE.Vector3();
/** A surfboard under the arm is drawn at this size. */
const BOARD_SCALE = 0.72;
/** A picked-up item's curve into the stack (metres, in the stack's frame): out to the side, up, and ahead of the chest. */
const FLY_AROUND = 0.5;
const FLY_LIFT = 0.45;
const FLY_AHEAD = 0.25;
/** How far over the tallest thing on its way a flying item's arc passes (metres). */
const ARC_CLEAR = 0.12;
const flyTmp = new THREE.Vector3();
/**
 * Zero clipping: the supplies box tossed from the cart onto the shoulder arcs at least this high over the floor at its
 * peak, over the top of a carriage's 1.1 m walls when it is caught through a doorway.
 */
const SUPPLY_TOSS_TOP = 1.32;
/** The suitcase model's handle top, above its base (ItemMeshes 'luggage'). */
const BAG_HANDLE_TOP = 0.32;
/** Bags held in the hands, at most: two in each (owner: "I liked before how he had two bags in each hand"). */
const BAGS_IN_HANDS = 4;
/** What a tall stack keeps between itself and the face (m). */
const FACE_GAP = 0.035;
/**
 * The tray's top that things stand on (m, in the stack's frame: the tray model is 0.5 × 0.36 with a rim). Owner (30 Nov:
 * "picking up multiple things such as a newspaper, coffee etc is getting clipped"): food and drink used to stand on
 * one another in a tower that reached the face; now they stand side by side on the tray in a grid, each made small
 * enough for its cell, and only a seventh thing starts a second layer.
 */
const TRAY_USE_W = 0.36;
const TRAY_USE_D = 0.3;
/** The grid sits this far toward the tray's front edge, away from the arms that hold it. */
const TRAY_FORWARD = 0.035;
/** The grids tried for the things on the tray (columns × rows); the one keeping everything largest wins. */
const TRAY_GRIDS: readonly [number, number][] = [[1, 1], [2, 1], [1, 2], [2, 2], [3, 1], [1, 3], [3, 2], [2, 3]];
/** Things on one layer of the tray, at most (more start a layer on top). */
const TRAY_LAYER = 6;
/** An item may be this much larger than its cell (a handle or a saucer's edge over the next one is fine). */
const CELL_SLACK = 1.08;
/** The smallest an item is drawn on the tray. */
const TRAY_MIN_SCALE = 0.55;

/**
 * The supplies box (owner, 30 Nov: "the storage restock pickup and the stuff being lifted is still getting clipped with
 * the player"): it rode on the right shoulder, into the big head. Now it is the bottom of the stack in front, held by
 * both hands at its sides, and anything else carried (the tray included) rides on top of it. Its size there.
 */
const SUPPLY_SCALE = 0.62;
/** The supplies box sits this far further out in front than a stack would. */
const SUPPLY_FORWARD = 0.05;
/** The crate model's height (ItemMeshes 'crate'). */
const CRATE_HEIGHT = 0.44;

/** An item's footprint and height (its model's own box). */
function boxOf(mesh: THREE.Mesh): THREE.Box3 {
  const g = mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  return g.boundingBox!;
}

/**
 * The figure carrying the stack (CharacterView): its hands (bags hang from them) and where its face is (a tall stack
 * in front is kept clear of it).
 */
export interface CarryHolder {
  readonly handAnchors: readonly THREE.Object3D[];
  readonly stackAnchor: THREE.Object3D;
  readonly faceFront: number;
  readonly faceLow: number;
  /** Session 69: the luggage trolley's deck (a porter's), where bags ride once there are more than two. */
  readonly trolleyAnchor?: THREE.Object3D;
}

/**
 * Where a carried thing rides: the stack in front, a hand (0 left, 1 right, slot 0 inner, 1 outer), under the arm, or
 * on the trolley (a porter's: two bags along the deck, then a layer above).
 */
type Place = { at: 'front' | 'board' } | { at: 'hand'; hand: number; slot: number; of: number } | { at: 'trolley'; slot: number };

/** Session 69, the porter's trolley: from this many bags they go on it; their size there; the deck's top and its two places. */
export const TROLLEY_FROM = 3;
const TROLLEY_BAG = 0.8;
const TROLLEY_DECK_TOP = 0.165;
const TROLLEY_SLOT_Z = [0.47, 0.77];
const TROLLEY_LAYER = 0.235;

/**
 * The visible pile of items an actor carries (player and staff share it). Items fly into the stack from a
 * source and out of it into a target, so every pickup and delivery is visible.
 */
export class CarryStack {
  readonly items: ItemKind[] = [];
  private readonly meshes: THREE.Mesh[] = [];
  private wobble = 0;
  /** Session 56: the serving tray under the stack whenever food or drink is on it. */
  private tray: THREE.Mesh | null = null;
  private trayBase = 0;
  /** Where each item is (parallel to `items`). */
  private places: Place[] = [];
  /** The right hand holding something else (the supply box on the shoulder): bags only in the left then. */
  private rightBusy = false;
  /** The supplies box at the bottom of the stack (null when not carried). */
  private supplyMesh: THREE.Mesh | null = null;
  private supplyFlying = false;
  /** How far the stack in front is moved out to clear the face (m). */
  private frontDz = 0;

  constructor(
    private readonly anchor: THREE.Object3D,
    private readonly scene: THREE.Scene,
    private readonly tweens: Tweens,
    public capacity: number,
    /** Character pass 2: surfboards ride here (under the arm), not on the stack in front. */
    private readonly boardAnchor: THREE.Object3D | null = null,
    /** The figure carrying it, for bags in the hands and a face to keep a tall stack clear of. */
    private readonly holder: CarryHolder | null = null,
  ) {}

  /** The right hand is busy (the box on the shoulder): bags move out of it, or into it once it is free again. */
  setRightBusy(busy: boolean): void {
    if (busy === this.rightBusy) return;
    this.rightBusy = busy;
    this.relayout();
  }

  /**
   * Picks up (from `from`, a world position, flying in) or puts down the supplies box. Putting it down returns where it
   * was in the world, for its flight to the cupboard.
   */
  setSupply(on: boolean, from?: THREE.Vector3): THREE.Vector3 | null {
    if (on === !!this.supplyMesh) return null;
    if (on) {
      const mesh = createItemMesh('crate');
      this.supplyMesh = mesh;
      this.anchor.add(mesh);
      this.relayout();
      const rz = this.frontDz;
      mesh.rotation.set(0, 0, 0);
      if (from) {
        CarryStack.fresh(this.anchor);
        const start = this.anchor.worldToLocal(tmp.copy(from));
        const sx = start.x;
        const sy = start.y;
        const sz = start.z;
        const side = sx >= 0 ? 1 : -1;
        // The curve's peak (a quadratic's middle is a quarter start, half control, a quarter end) clears the walls.
        const top = SUPPLY_TOSS_TOP + FLOOR_Y - this.anchor.getWorldPosition(tmp).y;
        const lift = Math.max(Math.max(sy, 0) + FLY_LIFT, 2 * top - sy / 2);
        this.tweens.run(0.3, (t) => {
          const u = 1 - t;
          const cx = sz < 0 ? side * FLY_AROUND : sx / 2;
          const cy = lift;
          const cz = Math.max(sz, rz) + FLY_AHEAD;
          mesh.position.set(u * u * sx + 2 * u * t * cx, u * u * sy + 2 * u * t * cy, u * u * sz + 2 * u * t * cz + t * t * this.frontDz);
          mesh.scale.setScalar(SUPPLY_SCALE * (0.6 + 0.4 * t));
        }, { ease: easeInOutCubic, owner: mesh, complete: () => { this.supplyFlying = false; } });
        this.supplyFlying = true;
      } else {
        mesh.position.set(0, 0, rz);
        mesh.scale.setScalar(SUPPLY_SCALE);
      }
      this.wobble = 1;
      return null;
    }
    const mesh = this.supplyMesh!;
    this.supplyMesh = null;
    this.supplyFlying = false;
    this.tweens.kill(mesh);
    const at = mesh.getWorldPosition(new THREE.Vector3());
    mesh.removeFromParent();
    this.relayout();
    this.wobble = 0.6;
    return at;
  }

  /** Carrying the supplies box. */
  get supply(): boolean {
    return !!this.supplyMesh;
  }

  /** Bags in the left and the right hand. */
  handBags(hand: number): number {
    let n = 0;
    for (const p of this.places) if (p.at === 'hand' && p.hand === hand) n++;
    return n;
  }

  /** How far a tall stack sits out in front to clear the face (the arms reach for it). */
  get reach(): number {
    return this.frontDz;
  }

  /**
   * Where everything goes: suitcases in the hands while they are all that is carried (one in each hand, then a second
   * in each, the second hanging outside the first), anything else (and a fifth bag) on the stack in front, a surfboard
   * under the arm.
   */
  /** Session 69: this carrier pushes a luggage trolley (a porter): three bags or more ride on it. */
  trolley = false;

  /** Bags on the trolley now (it is drawn while there are any). */
  get onTrolley(): boolean {
    return this.places.some((p) => p.at === 'trolley');
  }

  private plan(): Place[] {
    const loose = this.items.filter((k) => !(k === 'surfboard' && this.boardAnchor));
    if (this.trolley && this.holder?.trolleyAnchor && loose.length >= TROLLEY_FROM && loose.every((k) => k === 'luggage')) {
      let slot = 0;
      return this.items.map((k) => (k === 'surfboard' && this.boardAnchor ? { at: 'board' } : { at: 'trolley', slot: slot++ }) as Place);
    }
    // Both hands hold the supplies box: nothing goes in them meanwhile.
    const hands = this.holder && !this.supplyMesh ? (this.rightBusy ? 1 : 2) : 0;
    const inHands = !FIRST_PERSON && loose.length > 0 && loose.length <= hands * 2 && loose.length <= BAGS_IN_HANDS && loose.every((k) => k === 'luggage');
    const perHand = [0, 0];
    if (inHands) for (let n = 0; n < loose.length; n++) perHand[hands === 1 ? 0 : n % 2]++;
    const used = [0, 0];
    return this.items.map((k) => {
      if (k === 'surfboard' && this.boardAnchor) return { at: 'board' } as Place;
      if (!inHands) return { at: 'front' } as Place;
      // Left, right, left, right (one hand only while the right holds the box).
      const hand = hands === 1 ? 0 : used[0] <= used[1] ? 0 : 1;
      const slot = used[hand]++;
      return { at: 'hand', hand, slot, of: perHand[hand] } as Place;
    });
  }

  private anchorOf(place: Place): THREE.Object3D {
    if (place.at === 'hand' && this.holder) return this.holder.handAnchors[place.hand];
    if (place.at === 'board' && this.boardAnchor) return this.boardAnchor;
    if (place.at === 'trolley' && this.holder?.trolleyAnchor) return this.holder.trolleyAnchor;
    return this.anchor;
  }

  /** The item's resting spot on its anchor (position, the turn about the vertical, its size). */
  private restOf(index: number): { x: number; y: number; z: number; rotY: number; scale: number } {
    const place = this.places[index];
    if (place.at === 'hand') {
      // Hanging by the handle under the mitten, turned to run along the body; a second bag in the hand beside the
      // first on the outside, the hand between the two handles.
      const side = place.hand === 0 ? -1 : 1;
      const x = place.of === 2 ? side * (place.slot === 0 ? -BAG_DEPTH / 2 : BAG_DEPTH / 2) : 0;
      return { x, y: -BAG_HANDLE_TOP * BAG_SCALE - BAG_HANDLE_IN, z: 0, rotY: Math.PI / 2, scale: BAG_SCALE };
    }
    if (place.at === 'board') return { x: this.boardX(index), y: 0, z: 0, rotY: 0, scale: BOARD_SCALE };
    if (place.at === 'trolley') {
      return { x: 0, y: TROLLEY_DECK_TOP + Math.floor(place.slot / 2) * TROLLEY_LAYER, z: TROLLEY_SLOT_Z[place.slot % 2], rotY: 0, scale: TROLLEY_BAG };
    }
    const f = this.front[index];
    return f ? { x: f.x, y: f.y, z: f.z + this.frontDz, rotY: 0, scale: f.scale } : { x: 0, y: 0, z: this.frontDz, rotY: 0, scale: 1 };
  }

  /** Where each thing in front rests before the stack is moved out for the face (x, y, z and its size). */
  private front: ({ x: number; y: number; z: number; scale: number } | null)[] = [];

  /**
   * Lays out what is carried in front: food and drink side by side on the tray (a grid chosen so everything stays as
   * large as it can, a second layer only past six), anything else stacked on top of it (or on its own, with no tray).
   */
  private layoutFront(): void {
    this.front.length = this.meshes.length;
    this.front.fill(null);
    const onTray: number[] = [];
    const stacked: number[] = [];
    for (let i = 0; i < this.meshes.length; i++) {
      if (this.places[i]?.at !== 'front') continue;
      if (this.trayBase > 0 && ON_TRAY.has(this.items[i])) onTray.push(i);
      else stacked.push(i);
    }
    let y = this.supplyTop() + this.trayBase;
    if (onTray.length > 0) {
      const perLayer = Math.min(onTray.length, TRAY_LAYER);
      // The grid keeping the smallest item largest (ties to the fewer cells, in the order tried).
      let best: [number, number] = [1, 1];
      let bestScale = -1;
      for (const [cols, rows] of TRAY_GRIDS) {
        if (cols * rows < perLayer) continue;
        let low = 1;
        for (const i of onTray) low = Math.min(low, this.cellScale(i, cols, rows));
        if (low > bestScale + 1e-6) { bestScale = low; best = [cols, rows]; }
      }
      const [cols, rows] = best;
      const cellW = TRAY_USE_W / cols;
      const cellD = TRAY_USE_D / rows;
      for (let start = 0; start < onTray.length; start += TRAY_LAYER) {
        let top = 0;
        const layer = onTray.slice(start, start + TRAY_LAYER);
        layer.forEach((i, n) => {
          const b = boxOf(this.meshes[i]);
          const scale = this.cellScale(i, cols, rows);
          const col = n % cols;
          // Row 0 nearest the carrier; a short last row is centred.
          const row = Math.floor(n / cols);
          const inRow = Math.min(cols, layer.length - row * cols);
          const cx = (col - (inRow - 1) / 2) * cellW;
          const rowsUsed = Math.ceil(layer.length / cols);
          const cz = (row - (rowsUsed - 1) / 2) * cellD + TRAY_FORWARD;
          this.front[i] = { x: cx - ((b.min.x + b.max.x) / 2) * scale, y, z: cz - ((b.min.z + b.max.z) / 2) * scale, scale };
          top = Math.max(top, b.max.y * scale);
        });
        y += top;
      }
    }
    for (const i of stacked) {
      this.front[i] = { x: 0, y, z: 0, scale: 1 };
      y += ITEM_HEIGHT[this.items[i]] ?? 0.2;
    }
  }

  /** The top of the supplies box (what the rest of the stack stands on), 0 without it. */
  private supplyTop(): number {
    return this.supplyMesh ? CRATE_HEIGHT * SUPPLY_SCALE : 0;
  }

  /** How large an item may be drawn in a cell of this grid on the tray. */
  private cellScale(index: number, cols: number, rows: number): number {
    const b = boxOf(this.meshes[index]);
    const w = (b.max.x - b.min.x) / (CELL_SLACK * TRAY_USE_W / cols);
    const d = (b.max.z - b.min.z) / (CELL_SLACK * TRAY_USE_D / rows);
    return Math.max(TRAY_MIN_SCALE, Math.min(1, 1 / Math.max(w, d, 1e-6)));
  }


  /** Carrying a surfboard under the arm. */
  get board(): boolean {
    return !!this.boardAnchor && this.items.includes('surfboard');
  }

  /** How many things are on the stack in front (boards under the arm and bags in the hands left out). */
  get stacked(): number {
    let n = this.supplyMesh ? 1 : 0;
    for (const p of this.places) if (p.at === 'front') n++;
    return n;
  }

  /**
   * Half the width of the widest thing carried in front, the tray included (metres, in the stack's own frame): the
   * carrier's hands take the load by its sides there (CharacterView.setGrip).
   */
  get gripHalf(): number {
    let half = 0;
    const measure = (mesh: THREE.Mesh): void => {
      const g = mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      const b = g.boundingBox!;
      half = Math.max(half, Math.max(-b.min.x, b.max.x) * mesh.scale.x);
    };
    for (let i = 0; i < this.meshes.length; i++) {
      if (this.places[i]?.at !== 'front') continue;
      const f = this.front[i];
      if (!f) { measure(this.meshes[i]); continue; }
      const b = boxOf(this.meshes[i]);
      half = Math.max(half, Math.abs(f.x + b.min.x * f.scale), Math.abs(f.x + b.max.x * f.scale));
    }
    if (this.tray && this.tray.visible) measure(this.tray);
    if (this.supplyMesh) half = Math.max(half, Math.max(-boxOf(this.supplyMesh).min.x, boxOf(this.supplyMesh).max.x) * SUPPLY_SCALE);
    return half;
  }

  get count(): number {
    return this.items.length;
  }

  get isFull(): boolean {
    return this.items.length >= this.capacity;
  }

  get isEmpty(): boolean {
    return this.items.length === 0;
  }

  has(kind: ItemKind): boolean {
    return this.items.includes(kind);
  }

  countOf(kind: ItemKind): number {
    let n = 0;
    for (const item of this.items) if (item === kind) n++;
    return n;
  }

  /**
   * Adds an item; if `from` is given, it flies there from that world position, its arc clearing `over` (the world
   * height of the tallest thing between, when there is one).
   */
  add(kind: ItemKind, from?: THREE.Vector3, over = NaN): boolean {
    if (this.isFull) return false;
    this.items.push(kind);
    const mesh = createItemMesh(kind);
    this.meshes.push(mesh);
    this.places.push({ at: 'front' });
    this.updateTray();
    // Where everything goes now (a fifth bag moves the four in the hands onto the stack); the others move there.
    this.relayout(mesh);
    const index = this.meshes.length - 1;
    const anchor = this.anchorOf(this.places[index]);
    anchor.add(mesh);
    const rest = this.restOf(index);
    mesh.position.set(rest.x, rest.y, rest.z);
    mesh.rotation.set(0, rest.rotY, 0);
    mesh.scale.setScalar(rest.scale);
    this.placeBoard(mesh, index);
    // The arc's highest point clears whatever stands between (in the anchor's space; it only turns about y).
    if (from) CarryStack.fresh(anchor);
    const overY = Number.isFinite(over) && from ? anchor.worldToLocal(tmp.set(from.x, over, from.z)).y + ARC_CLEAR : -Infinity;
    if (from) CarryStack.fresh(anchor);
    if (from && this.places[index].at === 'hand') {
      // Into the hand: up from where it was taken and down onto the hand from above, never through the body.
      const start = anchor.worldToLocal(tmp.copy(from));
      const sx = start.x;
      const sy = start.y;
      const sz = start.z;
      mesh.position.set(sx, sy, sz);
      this.tweens.run(0.3, (t) => {
        const r = this.restOf(this.meshes.indexOf(mesh));
        const u = 1 - t;
        // A quadratic arc peaks at half its control height above the ends: the control point is set to clear `over`.
        const cy = Math.max(Math.max(sy, r.y) + 0.35, 2 * overY - (sy + r.y) / 2);
        mesh.position.set(u * u * sx + 2 * u * t * r.x + t * t * r.x, u * u * sy + 2 * u * t * cy + t * t * r.y, u * u * sz + 2 * u * t * r.z + t * t * r.z);
        if (t < 0.9) this.keepOut(mesh, kind);
        mesh.scale.setScalar(r.scale * (0.7 + 0.3 * t));
      }, { ease: easeInOutCubic, owner: mesh });
    } else if (from) {
      // Start at the source in anchor space, then arc into the slot.
      const start = anchor.worldToLocal(tmp.copy(from));
      const sx = start.x;
      const sy = start.y;
      const sz = start.z;
      mesh.position.set(sx, sy, sz);
      mesh.scale.setScalar(0.6);
      // Owner ("picks up things in a glitched manner… zero clipping"): the item comes round the carrier, never through
      // them: a curve through a point out to the side it comes from, in front of the chest and over the stack.
      const side = sx >= 0 ? 1 : -1;
      this.tweens.run(0.28, (t) => {
        const r = this.restOf(this.meshes.indexOf(mesh));
        const target = r.y;
        const cx = sz < 0 ? side * FLY_AROUND : (sx + r.x) / 2;
        const cy = Math.max(Math.max(sy, target) + FLY_LIFT, 2 * overY - (sy + target) / 2);
        const cz = Math.max(sz, r.z) + FLY_AHEAD;
        const u = 1 - t;
        mesh.position.set(u * u * sx + 2 * u * t * cx + t * t * r.x, u * u * sy + 2 * u * t * cy + t * t * target, u * u * sz + 2 * u * t * cz + t * t * r.z);
        if (t < 0.9) this.keepOut(mesh, kind);
        mesh.scale.setScalar((0.6 + 0.4 * t) * r.scale);
      }, { ease: easeInOutCubic, owner: mesh });
    }
    this.wobble = 1;
    return true;
  }

  /** Removes one item of this kind; if `to` is given, it flies there. Returns false if none carried. */
  remove(kind: ItemKind, to?: () => THREE.Vector3, onArrive?: () => void): boolean {
    let index = -1;
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (this.items[i] === kind) {
        index = i;
        break;
      }
    }
    if (index < 0) return false;
    this.items.splice(index, 1);
    this.places.splice(index, 1);
    const [mesh] = this.meshes.splice(index, 1);
    this.updateTray();
    this.tweens.kill(mesh);
    this.relayout();
    if (to) {
      CarryStack.fresh(mesh);
      const start = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
      mesh.removeFromParent();
      this.scene.add(mesh);
      mesh.position.copy(start);
      this.tweens.run(0.3, (t) => {
        const end = to();
        mesh.position.lerpVectors(start, end, t);
        mesh.position.y += Math.sin(t * Math.PI) * 0.6;
        if (t < 0.9) this.keepOut(mesh);
        mesh.scale.setScalar(1 - t * 0.5);
      }, {
        ease: easeInOutCubic,
        complete: () => {
          this.scene.remove(mesh);
          onArrive?.();
        },
      });
    } else {
      mesh.removeFromParent();
      onArrive?.();
    }
    this.wobble = 0.6;
    return true;
  }

  /** Throws everything away (bin). */
  clear(to?: THREE.Vector3): number {
    const n = this.items.length;
    while (this.items.length > 0) {
      const kind = this.items[this.items.length - 1];
      this.remove(kind, to ? () => to : undefined);
    }
    return n;
  }

  update(dt: number, moving: boolean, time: number): void {
    this.wobble = Math.max(0, this.wobble - dt * 3);
    const sway = (moving ? 0.05 : 0.015) + this.wobble * 0.06;
    for (let i = 0; i < this.meshes.length; i++) {
      const mesh = this.meshes[i];
      const place = this.places[i];
      if (place.at === 'hand') {
        // A bag swings a little on its handle as the carrier walks.
        mesh.rotation.x = Math.sin(time * 5.5 + place.hand * 2.1 + place.slot) * (moving ? 0.06 : 0.015) + this.wobble * 0.05;
        continue;
      }
      const board = place.at === 'board';
      mesh.rotation.z = (board ? Math.PI / 2 : 0) + Math.sin(time * 6 + i * 0.7) * sway * (board ? 0.3 : i / Math.max(1, this.meshes.length));
    }
  }

  /** Shows the tray while anything on the stack is food or drink, and lifts the stack onto it. */
  private updateTray(): void {
    const wanted = this.items.some((k) => ON_TRAY.has(k));
    if (wanted && !this.tray) {
      this.tray = createTrayMesh();
      this.anchor.add(this.tray);
    }
    if (this.tray) {
      this.tray.visible = wanted;
      this.tray.position.set(0, this.supplyTop() - 0.01, 0);
    }
    this.trayBase = wanted ? TRAY_TOP - 0.01 : 0;
  }

  /**
   * Owner ("when he picks up more like stack, they clip into his face"): how far the stack must sit out in front for
   * everything in it at the face's height to stand clear of the face (and a cap's peak), measured from the meshes.
   */
  private faceClearance(): number {
    if (!this.holder) return 0;
    const low = this.holder.faceLow - this.anchor.position.y;
    const front = this.holder.faceFront + FACE_GAP - this.anchor.position.z;
    // The supplies box always sits a little forward, its back corners clear of the arms that hold it.
    let dz = this.supplyMesh ? SUPPLY_FORWARD : 0;
    if (this.supplyMesh) {
      const b = boxOf(this.supplyMesh);
      if (b.max.y * SUPPLY_SCALE >= low) dz = Math.max(dz, front - b.min.z * SUPPLY_SCALE + 0.01);
    }
    for (let i = 0; i < this.meshes.length; i++) {
      if (this.places[i].at !== 'front') continue;
      const f = this.front[i];
      if (!f) continue;
      const b = boxOf(this.meshes[i]);
      if (f.y + b.max.y * f.scale < low) continue;
      // Its back edge (and a little for the sway).
      dz = Math.max(dz, front - (f.z + b.min.z * f.scale) + 0.01);
    }
    return dz;
  }

  /** A board under the arm stands on its edge, each further one a little further out. */
  private boardX(index: number): number {
    if (this.items[index] !== 'surfboard' || !this.boardAnchor) return 0;
    let n = 0;
    for (let i = 0; i < index; i++) if (this.items[i] === 'surfboard') n++;
    return -n * 0.07;
  }

  private placeBoard(mesh: THREE.Mesh, index: number): void {
    if (this.items[index] !== 'surfboard' || !this.boardAnchor) return;
    // At a toy figure's scale (a full-size board stood taller than the conductor), its nose lifted a touch.
    mesh.rotation.set(-0.12, 0, Math.PI / 2);
    mesh.scale.setScalar(BOARD_SCALE);
    mesh.position.x = this.boardX(index);
  }

  /** Puts everything where the plan wants it, moving anything whose place changed (it keeps where it is on screen). */
  private relayout(fresh?: THREE.Mesh): void {
    this.places = this.plan();
    this.layoutFront();
    this.frontDz = this.faceClearance();
    if (this.tray) this.tray.position.set(0, this.supplyTop() - 0.01, this.frontDz);
    if (this.supplyMesh && !this.supplyFlying) {
      this.supplyMesh.position.set(0, 0, this.frontDz);
      this.supplyMesh.scale.setScalar(SUPPLY_SCALE);
    }
    for (let i = 0; i < this.meshes.length; i++) {
      const mesh = this.meshes[i];
      if (mesh === fresh) continue;
      const anchor = this.anchorOf(this.places[i]);
      // Moving from a hand to the stack (or back) goes round the body, out to the side and ahead, never through it.
      const around = mesh.parent !== anchor && mesh.parent !== null;
      if (mesh.parent !== anchor) {
        this.tweens.kill(mesh);
        if (mesh.parent) anchor.attach(mesh); else anchor.add(mesh);
      }
      const r = this.restOf(i);
      const p0 = mesh.position.clone();
      const s0 = mesh.scale.x;
      const q0 = mesh.quaternion.clone();
      const q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r.rotY, this.places[i].at === 'board' ? Math.PI / 2 : 0));
      if (this.places[i].at === 'board') q1.setFromEuler(new THREE.Euler(-0.12, 0, Math.PI / 2));
      // Round the body: straight out to the side first (clear of the arms), then up and ahead, then down into place.
      const side = p0.x + r.x >= 0 ? 1 : -1;
      const out = side * Math.max(Math.abs(p0.x), Math.abs(r.x)) + side * FLY_AROUND;
      const c1 = around ? [out, p0.y, p0.z] : [p0.x, p0.y, p0.z];
      const c2 = around ? [out, Math.max(p0.y, r.y) + FLY_LIFT, Math.max(p0.z, r.z) + FLY_AHEAD] : [r.x, r.y, r.z];
      this.tweens.run(around ? 0.36 : 0.18, (t) => {
        const u = 1 - t;
        const a0 = u * u * u, a1 = 3 * u * u * t, a2 = 3 * u * t * t, a3 = t * t * t;
        mesh.position.set(a0 * p0.x + a1 * c1[0] + a2 * c2[0] + a3 * r.x, a0 * p0.y + a1 * c1[1] + a2 * c2[1] + a3 * r.y, a0 * p0.z + a1 * c1[2] + a2 * c2[2] + a3 * r.z);
        mesh.scale.setScalar(s0 + (r.scale - s0) * t);
        mesh.quaternion.slerpQuaternions(q0, q1, t);
      }, { owner: mesh, ease: easeInOutCubic });
    }
  }

  /** Every solid of the train and the platform (set by the game): a flying item is kept out of them. */
  static solids: { topAt(x: number, y: number, z: number): number } | null = null;

  /**
   * Zero clipping (drawing only): an item on its way into or out of the hands never passes through anything; inside
   * a solid it is lifted onto its top (a cup from the urn swung through the tall linen cupboard beside it).
   */
  private keepOut(mesh: THREE.Object3D, kind?: ItemKind): void {
    const solids = CarryStack.solids;
    if (!solids || !mesh.parent) return;
    CarryStack.fresh(mesh);
    const p = flyTmp.setFromMatrixPosition(mesh.matrixWorld);
    const top = solids.topAt(p.x, p.y, p.z);
    if (!Number.isFinite(top)) return;
    p.y = top + (kind ? ITEM_HEIGHT[kind] * 0.5 : 0.08) + 0.02;
    mesh.position.copy(mesh.parent.worldToLocal(p));
  }

  /**
   * The world matrices from the scene down to `o`, composed now. A character's root is composed once a frame by the
   * batch (`matrixWorldAutoUpdate` off), so between frames (and in lockstep runs, between samples) it lags: an item
   * taken while walking started its flight from where its carrier had been.
   */
  private static fresh(o: THREE.Object3D): void {
    const chain: THREE.Object3D[] = [];
    for (let n: THREE.Object3D | null = o; n; n = n.parent) chain.push(n);
    for (let i = chain.length - 1; i >= 0; i--) {
      const n = chain[i];
      if (n.matrixAutoUpdate) n.updateMatrix();
      if (n.parent) n.matrixWorld.multiplyMatrices(n.parent.matrixWorld, n.matrix);
      else n.matrixWorld.copy(n.matrix);
    }
  }
}

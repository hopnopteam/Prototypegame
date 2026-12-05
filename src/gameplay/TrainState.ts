import { LINEN_ITEMS, SERVICE_ITEMS } from './Demand';
import { iconFor } from '../config/itemIcons';
import * as THREE from 'three';
import { CARRIAGE_CATALOGUE, CARRIAGE_ICON, MAX_CARRIAGES, type ArchetypeId, type BedMess, type ComfortKey, type MessPiece, type UnlockDef } from '../config/content';
import { buildUnlocks, nextCarriage } from '../sim/unlockPlan';
import { TeaserView } from '../world/TeaserView';
import { CLASSES, classFare, classOfTier, classStartingAt, isPassengerType, maxTier, type ClassDef, type ClassId } from '../config/classes';
import { ClassChips } from '../world/ClassChips';
import { easeInOutCubic, easeOutBack, easeOutCubic, linear } from '../core/math';
import { bagPlaces, isBag, type CarriageType, type ItemKind, type Rect, type Vec2 } from '../core/types';
import { CarriageView, FLOOR_Y, type RoomDoor } from '../world/CarriageView';
import { BATH_PILE_OFFSET, CARRIAGE_LENGTH, CARRIAGE_PITCH, GANGWAY_LENGTH, LOCOMOTIVE_LENGTH, REAR_DECK_LENGTH, carriageOriginZ, doorTileSpot, getLayout, HALF_WIDTH, layoutKey, PARTITION_X0, SHOE_FROM_PARTITION, ZONE_RADIUS, SERVICE_PROP_HEIGHT, type BathroomLayout, type CabinLayout, type CarriageLayout } from '../world/layout';
import { VISUALS } from '../config/visuals';
import { shoesGeometry } from '../world/Shoes';
import { ExteriorView } from '../world/ExteriorView';
import { DEFAULT_TRAIN_NAME } from '../config/press';
import { LocomotiveView } from '../world/LocomotiveView';
import { buildRearDeck } from '../world/RearDeck';
import { NEW_LOOK } from '../config/look';
import { clipSide, MATERIALS, swapMaterials } from '../world/materials';
import { trainLightInput } from '../world/trainLight';
import { TIER_NAMES } from '../world/palette';
import type { Actor } from './Actor';
import type { Guest } from './Guests';
import { sourceActive, sourceStay, type SourceSpec } from './Pickup';
import type { World } from './World';
import type { IconName } from '../ui/icons';
import { Zone } from './Zones';

/** Shoes are drawn a little larger than life so they read at phone size (like the rooms' mess, 1.35×). */
const SHOE_SCALE = 1.75;

export class Cabin {
  readonly id: string;
  unlocked = false;
  /** Occupant, or the guest walking to it after check-in. */
  guest: Guest | null = null;
  /** One flag per cleaning spot (a cabin has one: the heart of its walk-in). */
  readonly dirty: boolean[];
  readonly center: Vec2;
  readonly spots: Vec2[];
  readonly bedPose: Vec2;
  /** Where a sleeper's root goes so their head lands on the pillow (CharacterView sleep pose). */
  readonly sleepPose: Vec2;
  /** Where a new guest stands by the bed, and where they sit on its edge to read before lying down. */
  readonly bedSide: Vec2;
  readonly sitPose: Vec2;
  readonly tipPile: Vec2;
  readonly node: string;
  readonly pileId: string;
  requestZone: Zone | null = null;
  spotZones: Zone[] = [];
  /** Staff member walking here to clean it. */
  cleaner: Actor | null = null;
  /** Untidy last frame (so the room's arrival animation plays once, as the guest leaves). */
  wasDirty = false;
  /** What the last guest left behind (chosen as they get off; null: a default mess). */
  messPlan: { pieces: MessPiece[]; bed: BedMess; seed: number } | null = null;
  /** The night shift (session 24): the guest's shoes outside the door, waiting to be polished or polished. */
  shoes: 'none' | 'dirty' | 'shined' = 'none';
  shoeZone: Zone | null = null;
  /** Fix list 4.6: snack boxes in the room's minibar (only counts once the carriage has Minibars). */
  snacks = 0;
  /** Phase 4, the Honeymoon Suites: a do-not-disturb sign is on the door (the guide and the staff keep out). */
  dnd = false;
  shoeMesh: THREE.Mesh | null = null;
  /** The pad by the door (corridor side) and where the shoes stand. */
  readonly shoePad: Vec2;
  readonly shoeSpot: Vec2;
  /** The room's floor in world coordinates: standing anywhere in it counts for its jobs (session 27). */
  readonly room: { x0: number; x1: number; z0: number; z1: number };
  constructor(readonly carriage: number, readonly layout: CabinLayout, originZ: number) {
    this.id = `c${carriage}_${layout.index}`;
    this.room = { x0: layout.room.x0, x1: layout.room.x1, z0: layout.room.z0 + originZ, z1: layout.room.z1 + originZ };
    const w = (p: Vec2): Vec2 => ({ x: p.x, z: p.z + originZ });
    this.center = w(layout.center);
    this.spots = layout.spots.map(w);
    this.dirty = layout.spots.map(() => false);
    this.bedPose = w(layout.bedPose);
    this.sleepPose = { x: this.bedPose.x, z: layout.bed.z0 + originZ + PILLOW_Z + SLEEPER_HEAD };
    this.bedSide = { x: layout.bed.x0 - 0.24, z: this.bedPose.z };
    this.sitPose = { x: layout.bed.x0 + 0.12, z: this.bedPose.z };
    this.tipPile = w(layout.tipPile);
    this.node = `c${carriage}:${layout.node}`;
    this.pileId = `cabin:${this.id}`;
    this.shoePad = w(doorTileSpot(layout.door));
    // A step out from the knee-high partition, so the camera sees them over it.
    this.shoeSpot = { x: PARTITION_X0 - SHOE_FROM_PARTITION, z: (layout.door[0] + layout.door[1]) / 2 + originZ };
  }

  get index(): number {
    return this.layout.index;
  }

  get isDirty(): boolean {
    return this.dirty.some(Boolean);
  }

  /**
   * Nobody is staying in the room any more: empty, or its guest has got up to leave at their stop. A used room can be
   * tidied from then on (owner: "as soon as the guest leaves we should be able to clean, not when the next customer
   * asks for the room"); it is free for the next guest only once they are off the train (`isFree`).
   */
  get vacated(): boolean {
    const g = this.guest;
    return !g || g.state === 'alighting' || g.state === 'leaving' || g.state === 'gone';
  }

  get isFree(): boolean {
    return this.unlocked && !this.guest && !this.isDirty;
  }
}

export class Bathroom {
  readonly id: string;
  unlocked = false;
  occupant: Guest | null = null;
  readonly waiting: Guest[] = [];
  readonly restock: Vec2;
  readonly useSpot: Vec2;
  readonly node: string;
  readonly useNode: string;
  readonly pileId: string;
  restocker: Actor | null = null;

  /** The washroom's floor in world coordinates (session 27: restocked from anywhere in it). */
  readonly room: { x0: number; x1: number; z0: number; z1: number };

  constructor(readonly carriage: number, readonly layout: BathroomLayout, originZ: number, public towels: number, public rolls: number) {
    this.id = `c${carriage}_b${layout.index}`;
    this.room = { x0: layout.room.x0, x1: layout.room.x1, z0: layout.room.z0 + originZ, z1: layout.room.z1 + originZ };
    this.restock = { x: layout.restock.x, z: layout.restock.z + originZ };
    this.useSpot = { x: layout.useSpot.x, z: layout.useSpot.z + originZ };
    this.node = `c${carriage}:${layout.node}`;
    this.useNode = `c${carriage}:${layout.useNode}`;
    this.pileId = `bath:${this.id}`;
  }

  get stocked(): boolean {
    return this.towels > 0 && this.rolls > 0;
  }

  /** Uses left before the shelf is bare (towels and rolls are used and refilled together, owner 1 Dec). */
  get uses(): number {
    return Math.min(this.towels, this.rolls);
  }
}

const tmp = new THREE.Vector3();
/** Pillow centre from the head of the bed, and the sleeper's head from their root (CharacterView). */
const PILLOW_Z = 0.27;
/**
 * Zero clipping: the tallest guests (×1.06) lying with their head on the pillow reached 5 cm into the wall at the bed's
 * head; they lie 6 cm further down the bed (only where the figure is drawn; nothing in play reads it). Not more: on the
 * Riviera's shorter cabana beds the tallest guests' feet then reached the wall at the foot (1.10 left 1.6 cm in).
 */
const SLEEPER_HEAD = 1.08;
/**
 * Room doors swing open when someone comes this close to the doorway (metres), early enough to be wide open
 * before they get there even at a stride, and stay open until everyone is a little further off (`ROOM_DOOR_KEEP`)
 * so they never flap at the edge. Rates are per second: a quick swing open, a gentler one shut.
 */
// De-Slop B7: they open earlier, so they are fully open before anyone reaches them.
const ROOM_DOOR_REACH = 2.8;
const ROOM_DOOR_KEEP = 3.2;
/** The approach to a doorway reaches this far past its posts along the corridor. */
const ROOM_DOOR_SIDE = 0.5;
/** Walking within this angle of straight at the doorway counts as heading in (cosine): passing by does not. */
const ROOM_DOOR_HEADING = 0.55;
/** Standing this close to the lobby cat for this long brings a heart, at most once in this many seconds. */
const CAT_HEART_RADIUS = 1.4;
const CAT_HEART_AFTER = 1.2;
const CAT_HEART_GAP = 30;
const ROOM_DOOR_OPEN_RATE = 6;
const ROOM_DOOR_CLOSE_RATE = 2.2;
/** A cabin's mess clears away in this many visible steps while it is tidied. */
const CLEAN_STEPS = 7;
/** A room's lamp light at lights out (share of full), and how quickly the lights and blinds change. */
const NIGHT_LIGHT = 0.15;
/** The opening's Open carriage tile, and the dimmer key for its carriage's lights (session 22). */
/** The room the tutorial opens with the carriage ("Cabin 2"). */
const TUTORIAL_ROOM = 'c0.cabin_1';
const OPEN_CARRIAGE = 'c0.open';
const CARRIAGE_LIGHT = 'carriage:0';
const NIGHT_FADE = 2.5;
/** Whether a point is on a room's floor (its walls' inner faces, world coordinates). */
function inRoom(room: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number): boolean {
  return x > room.x0 && x < room.x1 && z > room.z0 && z < room.z1;
}

/** Where the conductor steps to (metres ahead of the old rear) while a new carriage rolls in. */
const COUPLING_STEP_BACK = 0.8;
/** How long the refurbishment wipe takes to sweep the carriage (seconds). */
const MAKEOVER_SECONDS = 1.4;
const MAKEOVER_BAND_GEOMETRY = new THREE.BoxGeometry(HALF_WIDTH * 2 + 0.3, 1.5, 0.12);
const MAKEOVER_BAND_MATERIAL = new THREE.MeshBasicMaterial({ color: '#FFF1C4', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });


/**
 * The train: carriages and their views, cabins, bathrooms, supplies and luggage storage, every fixture's
 * walk-over zone, and the coupling moment when a new carriage rolls in (the signature progress beat, §6).
 */
/** Phase 1: the gap between the rear deck and the waiting carriage, and how far back a new one rolls in from. */
const TEASER_GAP = 0.6;
/** The coupling's beats (owner, 1 Dec: smooth, never abrupt): the unwrap, the platform folding, the roll, the bump, the unfold. */
const COUPLE_UNWRAP = 0.6;
const COUPLE_FOLD = 0.4;
const COUPLE_ROLL = 2.2;
const COUPLE_BUMP = 0.55;
const COUPLE_BUMP_DEPTH = 0.09;
const COUPLE_UNFOLD = 0.5;
const TEASER_ROLL = 30;

/** Session 56: the train-upgrade moment's camera glide (seconds on the train, zoom out, when it arrives). */
const DRESS_UP_SECONDS = 2.6;
const DRESS_UP_ZOOM = 1.35;
const DRESS_UP_ARRIVE = 0.7;

export class TrainState {
  readonly group = new THREE.Group();
  readonly loco = new LocomotiveView();
  /** Window boxes, lamps, lining, nameboards and the red carpet (station workshop upgrades). */
  readonly exterior = new ExteriorView();
  readonly views: CarriageView[] = [];
  readonly cabins: Cabin[] = [];
  readonly bathrooms: Bathroom[] = [];
  types: CarriageType[] = [];
  /** Refit tier per carriage: service cars 0 second-hand … 3 luxurious; passenger carriages 0 … 5 Royal Suite. */
  tiers: number[] = [];
  /** Comforts bought per carriage. */
  private comfortCounts: number[] = [];
  /** Fix list 4.6: carriages whose rooms have a minibar. */
  private readonly minibars: boolean[] = [];
  /** Places taken on the racks: the bags of guests still here (Guests.bagsStored; owner, 1 Dec). */
  get luggageStored(): number {
    return this.w.guests?.bagsStored() ?? 0;
  }
  coupling = false;
  /** A coupling was paid for but its carriage never joined (the app closed in that moment): it joins on the next frame. */
  private pendingChoice = false;
  private doorTarget = 0;
  private doorAmount = 0;
  private smokeTimer = 0;
  private jolt = 0;
  /** The open observation deck behind a finished train: the end of the line, furnished to stand and watch from. */
  private readonly deck: THREE.Group;
  /**
   * Session 64 (owner: "not the patio (that's for the end of the train)"): while more carriages are to come, the platform
   * behind the last carriage is a plain coupling platform where the coupling tile sits, its back open to the waiting
   * carriage and its coupling chain hooked on to it; the furnished patio arrives with the last carriage.
   */
  private readonly bridge: THREE.Group;
  /** The class chip over every passenger carriage. */
  private readonly chips = new ClassChips();
  /** Phase 1: the next carriage, hitched behind the deck under its tarp (a sliver in view, never walkable). */
  private readonly teaser = new TeaserView();

  constructor(private readonly w: World) {
    this.group.add(this.loco.group);
    this.group.add(this.exterior.group);
    this.group.add(this.chips.group);
    this.deck = buildRearDeck(true);
    this.bridge = buildRearDeck(false, TEASER_GAP);
    this.bridge.visible = false;
    this.group.add(this.deck, this.bridge);
    this.group.add(this.teaser.group);
  }

  /** Where the waiting carriage stands: behind the rear deck, a coupling's gap back. */
  private teaserZ(): number {
    return this.w.map.rearZ + GANGWAY_LENGTH + REAR_DECK_LENGTH + TEASER_GAP;
  }

  /** Session 64: the next carriage is waiting behind the train (the camera may look past the end at it). */
  get teaserWaiting(): boolean {
    return this.teaser.group.visible;
  }

  /** Session 64: the next coupling is on offer and paid for or affordable (the teaser quickens). */
  private couplingReady(): boolean {
    const w = this.w;
    if (this.coupling || !this.teaser.group.visible) return false;
    const def = w.unlocks.defs.find((d) => d.kind === 'couple' && d.carriage === this.types.length);
    return !!def && w.unlocks.isAvailable(def.id) && w.wallet.get('cash') >= w.unlocks.remaining(def.id);
  }

  /** The next carriage waits behind the train while there is one to come (Phase 1). */
  private placeTeaser(): void {
    this.teaser.group.visible = MAX_CARRIAGES > this.types.length && !this.coupling;
    this.teaser.group.position.z = this.teaserZ();
  }

  /** Builds the train from the save: one carriage plus every coupling already bought. */
  init(): void {
    if (this.w.data.press.trainName) this.loco.setName(this.w.data.press.trainName);
    this.w.events.on('train.named', ({ name }) => {
      this.loco.setName(name);
      this.rebuildExterior(true);
    });
    document.fonts?.ready.then(() => this.loco.refreshName()).catch(() => undefined);
    // The pennants of every rival beaten fly from the engine (session 18).
    const pennants = (): void => this.loco.setPennants(this.w.press.pennants.map((r) => ({ livery: r.livery, trim: r.trim })));
    pennants();
    this.w.events.on('rival.overtaken', pennants);
    for (const type of this.w.data.route.carriages) this.addCarriage(type, false);
    // A coupling was paid for but its carriage never joined (the app closed in that moment): it joins now.
    this.pendingChoice = this.w.unlocks.isUnlocked(`couple_${this.count}`);
    this.rebuildMap();
    this.rebuildExterior();
    // Session 22, the station start: a new game's first carriage stands covered at Millbrook, its doors shut,
    // until the first ticket pays to open it.
    const open = this.w.unlocks.get(OPEN_CARRIAGE);
    if (open && !this.w.unlocks.isUnlocked(OPEN_CARRIAGE)) {
      this.covered = true;
      this.views[0]?.setCarriageCovered(true);
      this.views[0]?.setAllBlinds(1);
      this.w.map.setSealed(true);
    }
  }

  /** The opening's first carriage is still covered (session 22). */
  covered = false;

  /**
   * The first ticket opens the covered carriage (session 23: the big reveal): the canvas comes off, the lights come
   * on, the blinds roll up, the beds drop in, and only then do the doors open and the travellers walk in.
   */
  private openCarriage(animate: boolean): void {
    const w = this.w;
    if (!this.covered) return;
    this.covered = false;
    const view = this.views[0];
    if (!view) return;
    const open = (): void => {
      w.map.setSealed(false);
      if (w.journey.doorsOpen) this.setDoors(true);
      w.events.emit('carriage.opened', {});
      // What comes next shows once the doors are open (nothing new appears during the reveal).
      w.tweens.delay(0.6, () => w.tiles.refresh());
    };
    if (!animate) {
      view.setCarriageCovered(false);
      view.setAllBlinds(0);
      open();
      return;
    }
    // Session 32: the first-passengers tutorial opens with two made-up rooms (the second traveller's room comes with
    // the carriage, so no upgrade tile shows until the tutorial is over).
    if (w.coach?.tutorial) {
      const second = w.unlocks.defs.find((d) => d.id === TUTORIAL_ROOM);
      if (second && !w.unlocks.isUnlocked(second.id)) {
        w.unlocks.forceComplete(second.id);
        this.applyUnlock(second, false);
      }
    }
    const tarp = view.takeCarriageCover();
    const beds = this.cabins.filter((c) => c.carriage === 0 && c.unlocked).map((c) => view.cabinBeds[c.index]);
    w.reveal.carriage({ view, tarp, originZ: carriageOriginZ(0), furniture: beds, key: CARRIAGE_LIGHT, done: open });
  }

  /** Re-dresses the outside of the train from the exterior upgrades bought so far. */
  /**
   * Rebuilds the train's outside dressing. `spread`: a carriage per frame over the next few frames (after a
   * coupling, so it never lands in the same frame as the new carriage), the old dressing showing meanwhile.
   */
  rebuildExterior(spread = false): void {
    const has = (key: string): boolean => this.w.unlocks.isUnlocked(`st.${key}`);
    const name = this.w.data.press.trainName ?? DEFAULT_TRAIN_NAME;
    const state = { windowboxes: has('windowboxes'), lamps: has('lamps'), lining: has('lining'), nameboards: has('nameboards'), redcarpet: has('redcarpet') };
    const bg = this.w.background;
    bg.cancel('exterior');
    // Each carriage's letterboard in its own paint (fix list 5.7).
    const paints = this.paints().map((p) => p.body);
    if (spread) bg.add('exterior', this.exterior.buildSteps(this.types, state, name, paints));
    else this.exterior.build(this.types, state, name, paints);
  }

  /** Display name: the catalogue name, numbered when the train has more than one of a kind. */
  carriageName(index: number): string {
    const type = this.types[index] ?? this.w.data.route.carriages[index];
    if (!type) return 'Carriage';
    const name = CARRIAGE_CATALOGUE[type].name;
    const nth = this.w.data.route.carriages.slice(0, index + 1).filter((t) => t === type).length;
    return nth > 1 ? `${name} ${'I'.repeat(nth)}` : name;
  }

  /**
   * A coupling has been paid for: the next carriage of the designed order joins (session 29, partner: "the next
   * carriage is a surprise… they don't know which one arrives until it couples on"). It rolls in under a tarp, couples
   * with a clunk, and the cover comes off (`rollIn`). The unlock chain grows the new carriage's tiles.
   */
  requestCoupling(onDone?: () => void): void {
    const w = this.w;
    if (this.coupling) return;
    const type = nextCarriage(w.data.route.carriages);
    if (!type) return;
    this.pendingChoice = false;
    w.data.route.carriages.push(type);
    w.unlocks.setDefs(buildUnlocks(w.data.route.carriages));
    w.save.markDirty();
    w.analytics.log('carriage_joined', { type, slot: this.count });
    this.coupleNext(type, onDone);
  }

  /** A carriage is joining (rolling in, or being unveiled) or being rebuilt for a refit. */
  get growing(): boolean {
    return this.coupling || this.pendingChoice || this.refitting.size > 0;
  }

  get count(): number {
    return this.types.length;
  }

  get rearZ(): number {
    return this.w.map.rearZ;
  }

  indexOfType(type: CarriageType): number | null {
    const i = this.types.indexOf(type);
    return i >= 0 ? i : null;
  }

  /** How many of the lobby rack's upgrades are bought (session 26: 0 short, 1 long, 2 grand brass). */
  get rackLevel(): number {
    const u = this.w.unlocks;
    return u.isUnlocked('c0.rack_2') ? 2 : u.isUnlocked('c0.rack_1') ? 1 : 0;
  }

  /** Bags the lobby rack holds at its level. */
  get lobbyRackCapacity(): number {
    const f = this.w.econ.facilities;
    let capacity = f.lobbyRackCapacity;
    for (let i = 0; i < this.rackLevel; i++) capacity += f.rackUpgradeCapacity[i] ?? 0;
    return capacity;
  }

  get luggageCapacity(): number {
    let capacity = this.lobbyRackCapacity;
    // A Luggage Car coupled before session 26 keeps its racks.
    if (this.indexOfType('luggage') !== null) capacity += this.w.econ.facilities.luggageCarCapacity;
    // Phase 4: the coast's Surfboard Rack.
    capacity += this.w.stationPerks().rackPlaces;
    return capacity;
  }

  /** The cabin or washroom (world rect) the point is inside, if any: the camera frames it. */
  /** Phase 4: a room with a do-not-disturb sign on its door at this point (world), if any. */
  dndAt(x: number, z: number): Cabin | null {
    for (const cabin of this.cabins) if (cabin.dnd && inRoom(cabin.room, x, z)) return cabin;
    return null;
  }

  /** Phase 4: shows or takes down a room's do-not-disturb hanger on its door. */
  setDnd(cabin: Cabin, on: boolean): void {
    cabin.dnd = on;
    this.views[cabin.carriage]?.setDndSign(cabin.layout.index, on);
  }

  roomAt(p: Vec2): { x0: number; z0: number; x1: number; z1: number } | null {
    for (const list of [this.cabins, this.bathrooms] as (Cabin | Bathroom)[][]) {
      for (const room of list) {
        const r = room.layout.room;
        const oz = carriageOriginZ(room.carriage);
        if (p.x > r.x0 && p.x < r.x1 && p.z > r.z0 + oz && p.z < r.z1 + oz) return { x0: r.x0, z0: r.z0 + oz, x1: r.x1, z1: r.z1 + oz };
      }
    }
    return null;
  }

  /**
   * Nearest place to pick up towels or rolls: the washroom car's closet (always stocked) or the stores'
   * shelves while they hold stock.
   */
  supplySource(kind: 'towel' | 'roll', from: Vec2): Vec2 | null {
    const map = this.w.map;
    const options: Vec2[] = [];
    const bath = this.indexOfType('bathroom');
    if (bath !== null && map.hasAnchor(bath, 'closet')) options.push(map.anchor(bath, 'closet'));
    const supply = this.indexOfType('supply');
    const stock = kind === 'towel' ? this.supplyTowel : this.supplyRoll;
    if (supply !== null && stock > 0) options.push(map.anchor(supply, kind === 'towel' ? 'shelf_towel' : 'shelf_roll'));
    let best: Vec2 | null = null;
    for (const o of options) if (!best || Math.abs(o.z - from.z) < Math.abs(best.z - from.z)) best = o;
    return best;
  }

  /** Towels or rolls can be had somewhere on the train right now. */
  hasSupply(kind: 'towel' | 'roll'): boolean {
    return this.indexOfType('bathroom') !== null || (kind === 'towel' ? this.supplyTowel : this.supplyRoll) > 0;
  }

  get supplyTowel(): number {
    return this.w.data.facilities.supplyTowel;
  }

  get supplyRoll(): number {
    return this.w.data.facilities.supplyRoll;
  }

  hasSupplyCar(): boolean {
    return this.indexOfType('supply') !== null;
  }

  /** A passenger carriage's class (from its refit tier); service cars have none. */
  classOf(carriage: number): ClassDef | null {
    const type = this.types[carriage];
    return type !== undefined && isPassengerType(type) ? classOfTier(this.tiers[carriage] ?? 0) : null;
  }

  /** The class a cabin sells (its carriage's). */
  cabinClass(cabin: Cabin): ClassId {
    return this.classOf(cabin.carriage)?.id ?? 'basic';
  }

  /** Classes the train sells right now, with how many open cabins each has (for who turns up on the platform). */
  classCapacity(): Map<ClassId, number> {
    const out = new Map<ClassId, number>();
    for (const cabin of this.cabins) if (cabin.unlocked) out.set(this.cabinClass(cabin), (out.get(this.cabinClass(cabin)) ?? 0) + 1);
    return out;
  }

  /** Each carriage's outside paint, front to back: its class livery, or the train's for service cars. */
  paints(): { body: string; trim: string }[] {
    const livery = this.w.currentLivery();
    return this.types.map((_, i) => {
      const c = this.classOf(i);
      return c ? { body: c.livery.body, trim: c.livery.trim } : { body: livery.body, trim: livery.trim };
    });
  }

  /** The best class on the train (what the next upgrade builds on). */
  bestClass(): ClassDef {
    let best = CLASSES[0];
    this.types.forEach((_, i) => {
      const c = this.classOf(i);
      if (c && c.tier > best.tier) best = c;
    });
    return best;
  }

  /** The class sets the fare (Basic ×1 … Royal ×15; a repaired Basic carriage ×1.25). */
  fareMultiplier(cabin: Cabin): number {
    return classFare(this.tiers[cabin.carriage] ?? 0);
  }

  bathTipMultiplier(bath: Bathroom): number {
    return 1 + (this.tiers[bath.carriage] ?? 0) * this.w.econ.refurb.bathTipBonusPerTier + (this.comfortCounts[bath.carriage] ?? 0) * this.w.econ.comfort.bathTipBonus;
  }

  /** A smart supply and luggage car lift every tip on the train. */
  trainTipBonus(): number {
    let tiers = 0;
    this.types.forEach((type, i) => {
      if (type === 'supply' || type === 'luggage') tiers += this.tiers[i] ?? 0;
    });
    return tiers * this.w.econ.refurb.trainTipBonusPerTier;
  }

  tierOf(carriage: number): number {
    return this.tiers[carriage] ?? 0;
  }

  /**
   * The best free cabin for a new guest of this class (any class if none given): the lowest carriage first. Phase 1:
   * a family takes a Family Sleeper cabin first and everyone else any other first (`party`: whose room it is for, null
   * for anyone's; Phase 4: a honeymoon couple a Honeymoon Suite;
   * left out, any room). Either takes the other kind when it is all that is free.
   */
  freeCabin(cls?: ClassId, party?: ArchetypeId | null): Cabin | null {
    let fallback: Cabin | null = null;
    for (const cabin of this.cabins) {
      if (!cabin.isFree || (cls && this.cabinClass(cabin) !== cls)) continue;
      if (party === undefined || this.partyOf(cabin) === party) return cabin;
      fallback ??= cabin;
    }
    return fallback;
  }

  /**
   * Phase 4: whose room this is (a Family Sleeper cabin is a family's, a Honeymoon Suite a honeymoon couple's: their
   * carriage's `party`), or null for anyone.
   */
  partyOf(cabin: Cabin): ArchetypeId | null {
    return CARRIAGE_CATALOGUE[this.types[cabin.carriage]]?.party ?? null;
  }

  /** A Family Sleeper cabin (Phase 1: its bunks are for a parent and a child). */
  isFamilyRoom(cabin: Cabin): boolean {
    return this.partyOf(cabin) === 'family';
  }

  /** Free rooms of a class kept for a party (a family, a honeymoon couple), by whose they are. */
  freePartyRooms(cls: ClassId): Map<ArchetypeId, number> {
    const out = new Map<ArchetypeId, number>();
    for (const cabin of this.cabins) {
      const party = this.partyOf(cabin);
      if (party && cabin.isFree && this.cabinClass(cabin) === cls) out.set(party, (out.get(party) ?? 0) + 1);
    }
    return out;
  }

  /**
   * The room a guest of this class is handed at the desk (session 38): a free one of their class; or, when the train
   * no longer has a single open room of their class (a refit moved the only Basic carriage up to Comfort while they
   * waited), a free one of the nearest class above, on the house. Without this they stood at the desk for good.
   */
  roomFor(cls: ClassId, anyClass = false, party: ArchetypeId | null = null): Cabin | null {
    const own = this.freeCabin(cls, party);
    if (own || (this.openCabinCount(cls) > 0 && !anyClass)) return own;
    const from = CLASSES.findIndex((c) => c.id === cls);
    for (let i = from + 1; i < CLASSES.length; i++) {
      const up = this.freeCabin(CLASSES[i].id, party);
      if (up) return up;
    }
    for (let i = from - 1; i >= 0; i--) {
      const down = this.freeCabin(CLASSES[i].id, party);
      if (down) return down;
    }
    return null;
  }

  /** Open cabins (of one class, or all). */
  openCabinCount(cls?: ClassId): number {
    let n = 0;
    for (const cabin of this.cabins) if (cabin.unlocked && (!cls || this.cabinClass(cabin) === cls)) n++;
    return n;
  }

  setDoors(open: boolean): void {
    this.doorTarget = open ? 1 : 0;
    this.w.audio.play('door');
  }

  /** Something new on the outside: a ripple of sparkle along the platform side of every carriage. */
  /**
   * Session 56 (owner: "whenever you purchase a train upgrade, it shows up on the train. The camera moves and it
   * shows up on the train"): the camera glides from the Train Works to the side of the carriage nearest the
   * conductor, and a wave of sparkles runs along the new dressing from there to both ends.
   */
  private dressUpMoment(): void {
    const w = this.w;
    w.audio.play('sparkle');
    const n = this.views.length;
    let near = 0;
    for (let i = 0; i < n; i++) {
      const cz = carriageOriginZ(i) + CARRIAGE_LENGTH / 2;
      if (Math.abs(cz - w.player.pos.z) < Math.abs(carriageOriginZ(near) + CARRIAGE_LENGTH / 2 - w.player.pos.z)) near = i;
    }
    const focusZ = carriageOriginZ(near) + CARRIAGE_LENGTH / 2;
    w.stage.rig.focusOn(new THREE.Vector3(HALF_WIDTH + 0.4, 0, focusZ), DRESS_UP_SECONDS, DRESS_UP_ZOOM);
    w.tweens.run(0.01, () => undefined, {
      delay: DRESS_UP_ARRIVE,
      complete: () => {
        w.audio.play('chime');
        w.stage.rig.shake(0.1, 0.25);
        w.particles.emit('star', HALF_WIDTH + 0.3, FLOOR_Y + 1.6, focusZ, 14, 0.9);
      },
    });
    for (let i = 0; i < n; i++) {
      const cz = carriageOriginZ(i) + CARRIAGE_LENGTH / 2;
      w.tweens.run(0.01, () => undefined, {
        delay: DRESS_UP_ARRIVE + Math.abs(i - near) * 0.15,
        complete: () => {
          for (const dz of [-6, -2, 2, 6]) w.particles.emit('sparkle', HALF_WIDTH + 0.2, FLOOR_Y + 1.0, cz + dz, 6, 0.8);
        },
      });
    }
  }

  /** Applies a completed unlock tile to the train. */
  applyUnlock(def: UnlockDef, animate: boolean): void {
    switch (def.kind) {
      case 'cabin': {
        const cabin = this.cabins.find((c) => c.carriage === def.carriage && c.index === def.cabin);
        if (cabin) this.unlockCabin(cabin, animate);
        break;
      }
      case 'bathroom': {
        const bath = this.bathrooms.find((b) => b.carriage === def.carriage && b.layout.index === def.bathroom);
        if (bath) this.unlockBathroom(bath, animate);
        break;
      }
      case 'refurb':
        this.refurbish(def.carriage, def.tier ?? 1, animate);
        break;
      case 'open':
        this.openCarriage(animate);
        break;
      case 'exterior':
        // Final build: spread over the next frames (it froze a cheap phone for a third of a second); the camera's
        // glide to the train takes longer than the build.
        this.rebuildExterior(animate);
        if (animate) this.dressUpMoment();
        break;
      case 'comfort':
        this.furnish(def.carriage, animate, def.comfort);
        break;
      // The venue carriages (session 20): a table, stool or row; a menu or a station.
      case 'seat':
        if (def.group !== undefined) this.w.venues.openGroup(def.carriage, def.group, animate);
        break;
      case 'menu':
      case 'station':
        this.w.venues.applyKey(def.carriage, def.id.split('.')[1] ?? def.id, animate);
        break;
      // The lobby rack grows (session 26): longer along the wall, then brass; room for more bags.
      case 'rack': {
        const view = this.views[def.carriage];
        view?.setRackLevel(this.rackLevel);
        view?.setLuggageCount(Math.min(this.lobbyRackCapacity, this.luggageStored));
        if (animate && view) {
          const rack = view.layout.props.find((p) => p.kind === 'rack');
          if (rack) {
            const oz = carriageOriginZ(def.carriage);
            const cx = (rack.rect.x0 + rack.rect.x1) / 2;
            for (let k = 0; k < 6; k++) this.w.particles.emit('sparkle', cx, FLOOR_Y + 0.8, oz + rack.rect.z0 + ((k + 0.5) / 6) * (rack.rect.z1 - rack.rect.z0), 3, 0.25);
            this.w.particles.emit('dust', cx, FLOOR_Y + 0.2, oz + (rack.rect.z0 + rack.rect.z1) / 2, 10, 0.4);
            this.w.audio.play('sparkle', { volume: 0.8 });
          }
        }
        break;
      }
      default:
        break;
    }
  }

  /** Rolls the chosen carriage in from off-screen and couples it with a clunk. */
  coupleNext(type: CarriageType, onDone?: () => void): void {
    const index = this.types.length;
    if (this.coupling) return;
    this.coupling = true;
    // The carriage is built a slice per frame first, then rolls in.
    this.buildView(type, index, this.savedTier(index), true, (view) => this.rollIn(type, index, view, onDone));
  }

  private rollIn(type: CarriageType, index: number, view: CarriageView, onDone?: () => void): void {
    const plan = { type, name: '' };
    const targetZ = carriageOriginZ(index);
    // Phase 1: the carriage that was waiting behind the deck under its tarp is the one that rolls up (from off-screen
    // if there was none in view).
    const waiting = this.teaser.group.visible;
    const startZ = waiting ? this.teaser.group.position.z : targetZ + 48;
    view.group.position.z = startZ;
    // Session 29: it arrives under a tarp, blinds down: what it is stays a surprise until it is unveiled.
    view.setCarriageCovered(true);
    view.setAllBlinds(1);
    // Owner (1 Dec: "the carriage adds in very smoothly… not abruptly detaches and attaches"): when the wrapped present
    // is waiting behind the train, the present itself unwraps and rolls up; the carriage takes its place only at the
    // buffers, under the dust and the jolt of the bump.
    view.group.visible = !waiting;
    this.group.add(view.group);
    this.syncCarriageView(view, index, plan.type);
    const w = this.w;
    // The observation deck rides in on the back of the new carriage (it never sits where the carriage will
    // stop), and the conductor steps off it into the last carriage so nothing rolls through them.
    const deckStays = MAX_CARRIAGES > index + 1;
    w.particles.emit('dust', 0, FLOOR_Y + 0.3, w.map.rearZ + GANGWAY_LENGTH + 1, 14, 0.8);
    // The deck is lifted out of the way while the waiting carriage rolls up through its place, and set down again
    // behind it once it has coupled.
    const rear = deckStays ? this.bridge : this.deck;
    (deckStays ? this.deck : this.bridge).visible = false;
    if (waiting && rear.visible) {
      // The coupling platform folds away gently (it stands where the carriage will stop), then waits behind it.
      w.tweens.run(COUPLE_FOLD, (t) => rear.scale.set(1, Math.max(0.01, 1 - t), 1), {
        ease: easeInOutCubic,
        complete: () => {
          rear.visible = false;
          rear.scale.set(1, 1, 1);
          rear.position.z = targetZ + CARRIAGE_LENGTH;
        },
      });
    } else {
      rear.visible = (deckStays || NEW_LOOK) && !waiting;
      rear.position.z = startZ + CARRIAGE_LENGTH;
    }
    const p = w.player.pos;
    if (p.z > w.map.rearZ - 0.2) {
      p.x = 0;
      p.z = w.map.rearZ - COUPLING_STEP_BACK;
      w.player.view.bounce(1);
    }
    w.stage.rig.focusOn(new THREE.Vector3(0, 0, targetZ + 2), 3.6, 1.3);
    w.audio.play('door', { pitch: 0.7 });
    if (waiting) {
      // The ribbon lifts off and the medallion bursts, with a little shower of sparkles from the bow.
      const bow = this.teaser.group.position;
      w.particles.emit('sparkle', 0, FLOOR_Y + 2.6, bow.z + 0.6, 18, 0.6);
      w.particles.emit('confetti', 0, FLOOR_Y + 2.8, bow.z + 0.6, 24, 0.8);
      w.audio.play('sparkle', { volume: 0.8 });
      w.tweens.run(COUPLE_UNWRAP, (t) => this.teaser.unwrap(t), { ease: linear });
    }
    // It rolls up easing in and out (it used to set off at full speed and stop dead), the present or the carriage.
    const mover = waiting ? this.teaser.group : view.group;
    w.tweens.run(COUPLE_ROLL, (t) => {
      mover.position.z = startZ + (targetZ - startZ) * t;
      // The hidden carriage rides with the present, so it takes its place without a jump.
      if (waiting) view.group.position.z = mover.position.z;
      else rear.position.z = view.group.position.z + CARRIAGE_LENGTH;
      // The static moon shadow follows the carriage in.
      CarriageView.shadowEpoch++;
    }, {
      ease: easeInOutCubic,
      delay: waiting ? COUPLE_UNWRAP : 0.5,
      complete: () => {
        view.group.position.z = targetZ;
        view.group.visible = true;
        this.group.remove(view.group);
        // Already in place at full size (owner, 1 Dec): no pop-in, which shrank it to a fifth and grew it back.
        this.addCarriage(plan.type, false, view);
        this.rebuildMap();
        // The next carriage stays out of sight until this one has been unveiled.
        this.teaser.group.visible = false;
        this.teaser.wrap();
        // The buffers take the bump: the carriage presses in a hand's width and springs back, the train jolts.
        w.tweens.run(COUPLE_BUMP, (t) => {
          view.group.position.z = targetZ - COUPLE_BUMP_DEPTH * Math.sin(t * Math.PI * 2) * Math.exp(-4 * t);
        }, { ease: linear, complete: () => (view.group.position.z = targetZ) });
        if (deckStays || NEW_LOOK) {
          // The platform behind it unfolds after the bump.
          rear.position.z = targetZ + CARRIAGE_LENGTH;
          rear.scale.set(1, 0.01, 1);
          rear.visible = true;
          w.tweens.run(COUPLE_UNFOLD, (t) => rear.scale.set(1, 0.01 + 0.99 * t, 1), { ease: easeOutBack, delay: COUPLE_BUMP * 0.5, complete: () => rear.scale.set(1, 1, 1) });
        }
        this.rebuildExterior(true);
        w.audio.play('clunk');
        w.haptics.heavy();
        w.stage.rig.shake(0.35, 0.45);
        this.jolt = 1;
        const cz = targetZ - 0.6;
        w.particles.emit('dust', 0, FLOOR_Y + 0.3, cz, 28, 1.2);
        // A beat of suspense (the covered carriage settles on its springs), then the cover comes off.
        const unveil = w.econ.reveal.coupled;
        w.tweens.run(unveil.suspenseSeconds, (t) => {
          view.group.position.y = Math.sin(t * Math.PI * unveil.wobbles) * unveil.wobble * (1 - t);
        }, {
          complete: () => {
            view.group.position.y = 0;
            w.reveal.carriage({
              view,
              tarp: view.takeCarriageCover(),
              originZ: targetZ,
              furniture: [],
              key: `couple:${index}`,
              done: () => {
                w.particles.emit('confetti', 0, FLOOR_Y + 2.5, targetZ + 2, 60, 1.5);
                w.ui.celebrate(this.carriageName(index), null, CARRIAGE_ICON[plan.type]);
                w.events.emit('carriage.coupled', { index, type: plan.type });
                this.coupling = false;
                this.hitchNext();
                onDone?.();
              },
            });
          },
        });
      },
    });
  }

  /** Phase 1, the Broken state: when each carriage's lamp flickers next, and the flicker playing (its start time). */
  private readonly flickerNext: number[] = [];
  private readonly flickerAt: number[] = [];
  private moteClock = 0;

  /**
   * A Broken carriage's (tier 0) lamp flickers now and then, and dust hangs in the air where the conductor stands
   * (visual only: no game randomness is used).
   */
  private updateBroken(dt: number): void {
    const w = this.w;
    const cfg = VISUALS.broken;
    const now = w.time;
    for (let i = 0; i < this.types.length; i++) {
      const key = `flicker:${i}`;
      const broken = (this.tiers[i] ?? 0) <= 0 && !(i === 0 && this.covered) && !w.reveal?.busy;
      if (!broken) {
        w.stage?.dimmer.set(key, 0, 0, 0, 0, 1);
        continue;
      }
      if (this.flickerNext[i] === undefined) this.flickerNext[i] = now + cfg.flickerEvery[0] + Math.random() * (cfg.flickerEvery[1] - cfg.flickerEvery[0]);
      if (now >= this.flickerNext[i]) {
        this.flickerAt[i] = now;
        this.flickerNext[i] = now + cfg.flickerEvery[0] + Math.random() * (cfg.flickerEvery[1] - cfg.flickerEvery[0]);
      }
      let level = 1;
      const t = now - (this.flickerAt[i] ?? -99);
      const [a, b, c] = cfg.flickerPattern;
      if (cfg.flicker && t >= 0 && (t < a || (t >= a + b && t < a + b + c))) level = cfg.flickerDip;
      const oz = carriageOriginZ(i);
      w.stage?.dimmer.set(key, -HALF_WIDTH, oz, HALF_WIDTH, oz + CARRIAGE_LENGTH, level);
    }
    // Dust motes round the conductor while they stand in a Broken carriage.
    const p = w.player?.pos;
    if (!p) return;
    const here = Math.floor(p.z / CARRIAGE_PITCH);
    if (here < 0 || here >= this.types.length || (this.tiers[here] ?? 0) > 0 || (here === 0 && this.covered)) return;
    this.moteClock += dt * cfg.motesPerSecond;
    while (this.moteClock >= 1) {
      this.moteClock -= 1;
      w.particles.emit('mote', p.x + (Math.random() - 0.5) * 2.4, FLOOR_Y + 0.6 + Math.random() * 0.9, p.z + (Math.random() - 0.5) * 3, 1, 0.1);
    }
  }

  /** Phase 1: the next carriage rolls up behind the deck under its tarp, after a coupling (a soft clunk). */
  private hitchNext(): void {
    const w = this.w;
    if (MAX_CARRIAGES <= this.types.length) return;
    const z = this.teaserZ();
    const g = this.teaser.group;
    this.teaser.wrap();
    g.visible = true;
    g.position.z = z + TEASER_ROLL;
    w.tweens.run(2.0, (t) => {
      g.position.z = z + TEASER_ROLL * (1 - t);
      CarriageView.shadowEpoch++;
    }, { ease: easeOutCubic, delay: 1.2, complete: () => (g.position.z = z) });
  }

  update(dt: number): void {
    const w = this.w;
    if (this.pendingChoice && dt > 0) this.requestCoupling(() => w.tiles.refresh());
    this.updateBroken(dt);
    const speed = w.journey.speed;
    this.loco.update(dt, speed);
    this.loco.setNight(w.stage.lighting.night);

    CarriageView.stepScreens(dt);
    for (const view of this.views) view.animate(dt);
    this.teaser.update(dt, this.couplingReady(), w.particles);
    this.tidyShoes();
    this.publishLamps();
    this.publishShadows();
    // Class badges arrive with the classes themselves (the Comfort refit comes after the first coupling).
    const badges = this.w.flow.allows('classChips') || this.views.some((v) => v.tier >= 2);
    this.chips.sync(this.views.map((v) => (badges ? v.cls : null)), (i) => this.views[i]?.group.position.z ?? carriageOriginZ(i), dt, this.w.stage.rig.zoomNow);

    // Doors slide open at stations.
    if (this.doorAmount !== this.doorTarget) {
      this.doorAmount += Math.sign(this.doorTarget - this.doorAmount) * dt * 2.2;
      this.doorAmount = Math.min(1, Math.max(0, this.doorAmount));
      for (const view of this.views) view.setDoorOpen(this.doorAmount);
      this.exterior.setCarpet(this.doorAmount);
    }

    // Chimney smoke streams back with speed; gentle steam at stops.
    this.smokeTimer -= dt;
    if (this.smokeTimer <= 0) {
      const c = this.loco.chimneyTop;
      if (speed > 0.5) {
        w.particles.emit('smoke', c.x, c.y, c.z, 1, 0.1, { x: 0, y: 0.4, z: speed * 0.55 });
        this.smokeTimer = 0.12 + 0.4 * (1 - speed / w.econ.journey.cruiseSpeed);
      } else {
        w.particles.emit('steam', c.x, c.y - 0.2, c.z, 1, 0.1);
        this.smokeTimer = 0.9;
      }
    }

    // A small jolt through the whole train when a carriage couples.
    if (this.jolt > 0) {
      this.jolt = Math.max(0, this.jolt - dt * 2.5);
      const offset = Math.sin(this.jolt * Math.PI * 3) * 0.12 * this.jolt;
      this.views.forEach((v, i) => (v.group.position.z = carriageOriginZ(i) + offset));
    }

    if (w.player) {
      this.updateRoomDoors(dt);
      this.updateCat(dt);
    }

    // Keep visuals in sync with state (cheap: a handful of visibility flags).
    for (const cabin of this.cabins) {
      const view = this.views[cabin.carriage];
      if (!view) continue;
      if (cabin.messPlan) view.setMess(cabin.index, cabin.messPlan.pieces, cabin.messPlan.bed, cabin.messPlan.seed);
      view.setDirt(cabin.index, cabin.dirty);
      // The guest has just gone: the room turns untidy over a moment (session 23), not all at once.
      const dirtyNow = cabin.isDirty;
      if (dirtyNow && !cabin.wasDirty) view.playMessArrival(cabin.index);
      cabin.wasDirty = dirtyNow;
      for (let i = 0; i < cabin.spotZones.length; i++) if (cabin.dirty[i]) view.setDirtFade(cabin.index, i, cabin.spotZones[i].progress, this.onMessPop);
      // Lights out (session 22): the room dims and the blinds come down while its guest sleeps.
      const night = cabin.guest?.state === 'resting' ? 1 : 0;
      const level = this.nightLevel.get(cabin.id) ?? 0;
      const next = level + (night - level) * Math.min(1, dt * NIGHT_FADE);
      const settled = Math.abs(night - next) < 0.01 ? night : next;
      if (settled !== level) {
        this.nightLevel.set(cabin.id, settled);
        view.setBlind(cabin.index, Math.round(settled * 20) / 20);
      }
      // A covered room is dark; an open one lit, dimmed while its guest sleeps (the reveal flickers it on itself).
      if (!w.reveal?.lighting.has(cabin.id)) {
        const r = cabin.layout.room;
        const originZ = carriageOriginZ(cabin.carriage);
        w.stage?.dimmer.set(cabin.id, r.x0, r.z0 + originZ, r.x1, r.z1 + originZ, cabin.unlocked ? 1 - settled * (1 - NIGHT_LIGHT) : 0);
      }
    }
    // The covered carriage is dark inside; once opened its blinds go up.
    if (!w.reveal?.lighting.has(CARRIAGE_LIGHT)) {
      const oz = carriageOriginZ(0);
      w.stage?.dimmer.set(CARRIAGE_LIGHT, -HALF_WIDTH, oz, HALF_WIDTH, oz + CARRIAGE_LENGTH, this.covered ? 0 : 1);
    }
    for (const bath of this.bathrooms) {
      if (w.reveal?.lighting.has(bath.id)) continue;
      const r = bath.layout.room;
      const originZ = carriageOriginZ(bath.carriage);
      w.stage?.dimmer.set(bath.id, r.x0, r.z0 + originZ, r.x1, r.z1 + originZ, bath.unlocked ? 1 : 0);
    }
    for (const bath of this.bathrooms) this.views[bath.carriage]?.setBathroomStock(bath.layout.index, bath.towels, bath.rolls);
    const supply = this.indexOfType('supply');
    if (supply !== null) this.views[supply].setShelfStock(Math.ceil(this.supplyTowel / 1), Math.ceil(this.supplyRoll / 1));
    const lobbyCap = this.lobbyRackCapacity;
    this.views[0]?.setRackLevel(this.rackLevel);
    this.views[0]?.setLuggageCount(Math.min(lobbyCap, this.luggageStored));
    const luggage = this.indexOfType('luggage');
    if (luggage !== null) this.views[luggage].setLuggageCount(Math.max(0, this.luggageStored - lobbyCap));
  }

  private addCarriage(type: CarriageType, animate: boolean, existingView?: CarriageView): void {
    const index = this.types.length;
    const tier = existingView?.tier ?? this.savedTier(index);
    const view = existingView ?? new CarriageView(getLayout(type, tier), index, tier);
    view.group.position.z = carriageOriginZ(index);
    this.group.add(view.group);
    this.views.push(view);
    this.types.push(type);
    this.tiers[index] = view.tier;
    const layout = view.layout;
    const originZ = carriageOriginZ(index);

    for (const cl of layout.cabins) {
      const cabin = new Cabin(index, cl, originZ);
      cabin.unlocked = this.cabinOpen(type, index, cl.index, view.tier);
      view.setCabinLocked(cl.index, !cabin.unlocked);
      this.cabins.push(cabin);
      this.createCabinZones(cabin);
    }

    const facilities = this.w.data.facilities;
    for (const bl of layout.bathrooms) {
      const saved = facilities.bathrooms[bl.index];
      const bath = new Bathroom(index, bl, originZ, saved?.towel ?? this.w.econ.facilities.bathroomTowelMax, saved?.roll ?? this.w.econ.facilities.bathroomRollMax);
      bath.unlocked = bl.index === 0 || this.roomUnlocked('bathroom', index, bl.index);
      view.setBathroomLocked(bl.index, !bath.unlocked);
      this.bathrooms.push(bath);
      this.createBathroomZones(bath);
    }

    if (type === 'supply') {
      if (facilities.supplyTowel < 0) facilities.supplyTowel = this.w.econ.facilities.supplyShelfStart;
      if (facilities.supplyRoll < 0) facilities.supplyRoll = this.w.econ.facilities.supplyShelfStart;
    }
    this.createFixtureZones(index, type);
    this.setComfortCounts(index, this.comfortsOf(index), false);
    view.setComforts(this.comfortsOf(index));
    // A venue gets its seats, pads and takings (session 20).
    this.w.venues.addCarriage(index, type, view.tier);
    if (animate) this.popIn(view.group);
  }

  /**
   * The comforts that lift a carriage's tips (lamps, flowers; soaps, rails) and whether its rooms have a minibar
   * (fix list 4.6: the minibar pays in snack sales instead). A minibar just bought arrives stocked.
   */
  private setComfortCounts(index: number, keys: readonly ComfortKey[], fresh: boolean): void {
    this.comfortCounts[index] = keys.filter((k) => k !== 'minibar').length;
    const had = this.minibars[index] === true;
    this.minibars[index] = keys.includes('minibar');
    if (this.minibars[index] && (fresh || !had)) for (const c of this.cabins) if (c.carriage === index) c.snacks = this.w.econ.minibar.stock;
  }

  /** Fix list 4.6: whether this room has a minibar, and how many snack boxes it is short of. */
  hasMinibar(cabin: Cabin): boolean {
    return this.minibars[cabin.carriage] === true && cabin.unlocked;
  }

  minibarShort(cabin: Cabin): number {
    return this.hasMinibar(cabin) ? Math.max(0, this.w.econ.minibar.stock - cabin.snacks) : 0;
  }

  /** Phase 2, the Restock Helper: every minibar filled at once; returns the boxes put in. */
  fillMinibars(): number {
    let n = 0;
    for (const c of this.cabins) {
      const short = this.minibarShort(c);
      if (short <= 0) continue;
      c.snacks += short;
      n += short;
    }
    return n;
  }

  /** Snack boxes the minibars are short of, train-wide (what the player and the attendant restock). */
  snackShort(): number {
    let n = 0;
    for (const c of this.cabins) n += this.minibarShort(c);
    return n;
  }

  /** The room whose minibar is emptiest, nearest a point (for the guide and the attendant). */
  minibarToRestock(near: Vec2, carriage: number | null = null): Cabin | null {
    let best: Cabin | null = null;
    let bestScore = Infinity;
    for (const c of this.cabins) {
      const short = this.minibarShort(c);
      if (short <= 0 || (carriage !== null && c.carriage !== carriage)) continue;
      const score = Math.hypot(c.center.x - near.x, c.center.z - near.z) - short * 4;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  /**
   * A guest buys a snack from their room's minibar (fix list 4.6): the price, by their class, into the room's cash,
   * a little float, and the box is gone (restocked from the service counter).
   */
  sellSnack(cabin: Cabin, guest: Guest): boolean {
    const w = this.w;
    if (!this.hasMinibar(cabin) || cabin.snacks <= 0) return false;
    cabin.snacks--;
    const price = Math.max(1, Math.round(w.econ.minibar.price * (CLASSES.find((c) => c.id === guest.cls)?.tip ?? 1) * w.tipMultiplier()));
    w.cash.add(cabin.pileId, price, this.tmpShoe.set(cabin.center.x, FLOOR_Y + 0.6, cabin.center.z));
    w.ui.floatText(`+${price}`, cabin.center.x, FLOOR_Y + 1.9, cabin.center.z, 'cash');
    w.audio.play('coin', { volume: 0.5 });
    w.events.emit('minibar.sold', { price });
    return true;
  }

  /** Restocking: a snack box from the carrier into the room's minibar, at its drop pad. */
  private restockStay(cabin: Cabin, zone: Zone, actor: Actor, dt: number): boolean {
    const w = this.w;
    if (this.minibarShort(cabin) <= 0 || !actor.stack.has('snack')) return false;
    zone.timer += dt * actor.workMultiplier;
    if (zone.timer < w.econ.zones.dropIntervalSeconds) return true;
    zone.timer = 0;
    actor.stack.remove('snack', () => this.tmpShoe.set(cabin.center.x, FLOOR_Y + 0.5, cabin.center.z), () => {
      cabin.snacks = Math.min(w.econ.minibar.stock, cabin.snacks + 1);
      w.particles.emit('sparkle', cabin.center.x, FLOOR_Y + 0.5, cabin.center.z, 4, 0.2);
    });
    w.audio.play('drop');
    return true;
  }

  /**
   * A comfort arrives in every room of the carriage at once: only the new thing pops in, room by room from the one
   * nearest the conductor, each with a sparkle, and the camera rests on the nearest room for a moment with a chime
   * (owner, after the final audit: comforts were "added to every room but aren't noticed when bought").
   */
  private furnish(index: number, animate: boolean, fresh?: ComfortKey): void {
    const view = this.views[index];
    if (!view) return;
    const keys = this.comfortsOf(index);
    this.setComfortCounts(index, keys, true);
    const rooms = view.setComforts(keys, animate ? fresh : undefined);
    if (!animate) return;
    const w = this.w;
    const originZ = carriageOriginZ(index);
    const shown = rooms.filter((r) => r.visible);
    const dist = (g: THREE.Group): number => Math.abs(originZ + g.position.z - w.player.pos.z) + Math.abs(g.position.x - w.player.pos.x) * 0.5;
    shown.sort((a, b) => dist(a) - dist(b));
    w.audio.play('pop');
    const near = shown[0];
    if (near) w.reveal.focusUpgrade({ x: near.position.x + 0.3, z: originZ + near.position.z + 0.4 });
    shown.forEach((room, i) => {
      room.scale.setScalar(0.01);
      w.tweens.run(0.4, (t) => room.scale.setScalar(Math.max(0.01, t)), {
        ease: easeOutBack,
        delay: 0.15 + i * 0.12,
        complete: () => {
          room.scale.setScalar(1);
          w.particles.emit('sparkle', room.position.x, FLOOR_Y + 0.8, originZ + room.position.z, 12, 0.45);
        },
      });
    });
  }

  private syncCarriageView(view: CarriageView, index: number, type: CarriageType): void {
    const layout = view.layout;
    for (const cl of layout.cabins) view.setCabinLocked(cl.index, !this.cabinOpen(type, index, cl.index, view.tier));
    for (const bl of layout.bathrooms) view.setBathroomLocked(bl.index, bl.index !== 0 && !this.roomUnlocked('bathroom', index, bl.index));
    view.setComforts(this.comfortsOf(index));
    // A venue rolls in with the tables it comes with.
    if (layout.venue) for (const g of layout.venue.groups) view.setVenueGroupOpen(g.index, g.index < layout.venue.openGroups);
  }

  /**
   * Whether a room is open: the lobby's first berth always is; Basic berths open one tile at a time; from
   * Comfort up, a class refit rebuilds the carriage with every room open.
   */
  private cabinOpen(type: CarriageType, carriage: number, room: number, tier: number): boolean {
    if (tier >= 2) return true;
    if (type === 'lobby' && room === 0) return true;
    return this.roomUnlocked('cabin', carriage, room);
  }

  /** Whether the tile that opens this cabin or washroom has been bought (restoring a save). */
  private roomUnlocked(kind: 'cabin' | 'bathroom', carriage: number, room: number): boolean {
    const u = this.w.unlocks;
    return u.defs.some((d) => d.kind === kind && d.carriage === carriage && (kind === 'cabin' ? d.cabin : d.bathroom) === room && u.isUnlocked(d.id));
  }

  /** The comforts bought for a carriage (lamps, flowers, radios; soaps, towel rails). */
  comfortsOf(carriage: number): ComfortKey[] {
    const u = this.w.unlocks;
    const out: ComfortKey[] = [];
    for (const d of u.defs) if (d.kind === 'comfort' && d.carriage === carriage && d.comfort && u.isUnlocked(d.id)) out.push(d.comfort);
    return out;
  }

  /** Tips left in a cabin: its class (Royal guests tip like royalty) and the comforts bought for it. */
  cabinTipMultiplier(cabin: Cabin): number {
    const cls = this.classOf(cabin.carriage);
    return (cls?.tip ?? 1) * (1 + (this.comfortCounts[cabin.carriage] ?? 0) * this.w.econ.comfort.cabinTipBonus);
  }

  /** The views the light map was last baked from; re-baked when a carriage is added or rebuilt. */
  private readonly litViews: CarriageView[] = [];

  /** Re-bakes the train's light (lamps, window spill, contact shading) when any carriage changed. */
  /** The static moon shadow (phone tiers) spans the train and is redrawn whenever a caster on it changed. */
  private publishShadows(): void {
    const lighting = this.w.stage.lighting;
    lighting.setTrainSpan(-GANGWAY_LENGTH - LOCOMOTIVE_LENGTH, this.w.map.rearZ + REAR_DECK_LENGTH);
    if (CarriageView.shadowEpoch === this.shadowEpoch) return;
    this.shadowEpoch = CarriageView.shadowEpoch;
    lighting.invalidateShadows();
  }

  private shadowEpoch = -1;

  private publishLamps(): void {
    let changed = this.litViews.length !== this.views.length;
    for (let i = 0; i < this.views.length && !changed; i++) if (this.litViews[i] !== this.views[i]) changed = true;
    if (!changed) return;
    this.litViews.length = 0;
    this.litViews.push(...this.views);
    this.w.stage.lightMap.setTrain(trainLightInput(this.views.map((view, i) => ({ layout: view.layout, originZ: carriageOriginZ(i), tier: view.tier, lamps: view.lampAnchors(carriageOriginZ(i)) }))));
    // The rooms' lights-out map covers the whole train (session 22).
    const last = this.views.length - 1;
    this.w.stage.dimmer.setSpan(-HALF_WIDTH - 0.3, HALF_WIDTH + 0.3, carriageOriginZ(0) - 0.5, carriageOriginZ(last) + CARRIAGE_LENGTH + 0.5);
  }

  private savedTier(index: number): number {
    let tier = 0;
    for (const u of this.w.unlocks.defs) if (u.kind === 'refurb' && u.carriage === index && this.w.unlocks.isUnlocked(u.id)) tier = Math.max(tier, u.tier ?? 1);
    // Phase 1: a refit this carriage's kind no longer sells (Business, folded into First Class) still counts.
    const prefix = `c${index}.refurb_`;
    for (const id of this.w.data.route.unlocked) if (id.startsWith(prefix)) tier = Math.max(tier, Number(id.slice(prefix.length)) || 0);
    const type = this.types[index] ?? this.w.data.route.carriages[index];
    return type ? Math.min(tier, maxTier(type)) : tier;
  }

  /**
   * The makeover: the carriage is rebuilt at its new tier (walls, floors, furniture, lamps) while
   * everything living in it (beds, dirt, stock, luggage) carries over. The glow-up is the reward you see.
   */
  refurbish(index: number, tier: number, animate: boolean): void {
    const old = this.views[index];
    const type = this.types[index];
    if (!old || type === undefined || tier <= old.tier) return;
    // One rebuild per carriage at a time; a further refit waits for it (only fast-forwarding can ask for one).
    if (this.refitting.has(index)) {
      this.refitQueue.set(index, Math.max(tier, this.refitQueue.get(index) ?? 0));
      return;
    }
    // During play the new carriage is built a slice per frame (session 16: built at once it stalled the frame
    // the refit was bought, long enough on a phone to break up the sound), and the makeover starts when it is
    // ready, a few frames later. Loading a save builds at once.
    this.refitting.add(index);
    this.buildView(type, index, tier, animate, (view) => {
      this.refitting.delete(index);
      this.finishRefurbish(index, type, tier, view, animate);
      // Nothing new appeared while it was rebuilt (`growing`): what is next shows now.
      if (animate) this.w.tiles.refresh();
      const next = this.refitQueue.get(index);
      if (next !== undefined) {
        this.refitQueue.delete(index);
        this.refurbish(index, next, animate);
      }
    });
  }

  /** Carriages being rebuilt for a refit, and a further refit asked for meanwhile. */
  private readonly refitting = new Set<number>();
  private readonly refitQueue = new Map<number, number>();
  private buildSerial = 0;

  /**
   * A carriage view for this type and tier: built a slice per frame through the background queue (during
   * play: a whole carriage at once costs several frames' time on a phone), or at once (loading, previews).
   */
  private buildView(type: CarriageType, index: number, tier: number, sliced: boolean, ready: (view: CarriageView) => void): void {
    if (!sliced) {
      ready(new CarriageView(getLayout(type, tier), index, tier));
      return;
    }
    const view = new CarriageView(getLayout(type, tier), index, tier, true);
    const steps = function* (): Generator<void, void, void> {
      yield* view.buildSteps();
      ready(view);
    };
    this.w.background.add(`carriage:${index}:${++this.buildSerial}`, steps());
  }

  private finishRefurbish(index: number, type: CarriageType, tier: number, view: CarriageView, animate: boolean): void {
    const old = this.views[index];
    // A new class can mean a new floor plan: fewer, bigger, grander rooms.
    const relayout = layoutKey(type, old.tier) !== layoutKey(type, tier);
    view.group.position.copy(old.group.position);
    if (!relayout) for (const cabin of this.cabins) if (cabin.carriage === index) view.setCabinLocked(cabin.index, !cabin.unlocked);
    for (const bath of this.bathrooms) if (bath.carriage === index) view.setBathroomLocked(bath.layout.index, !bath.unlocked);
    view.setComforts(this.comfortsOf(index));
    view.setDoorOpen(this.doorAmount);
    this.group.add(view.group);
    this.views[index] = view;
    this.tiers[index] = tier;
    // A venue's tables, plates and extras on the rebuilt carriage, and its prices at the new tier.
    this.w.venues.syncView(index);
    if (relayout) {
      // A passenger class's rooms are rebuilt; a venue's refit only refurnishes it (session 21: its tables and pads
      // stay put), so the map walks round the new furniture and nobody's errand is interrupted.
      if (isPassengerType(type)) this.relayoutCabins(index, view);
      this.rebuildMap();
      if (isPassengerType(type)) this.retireBerthTiles();
    }
    // Refresh stock visibility this frame rather than next.
    this.update(0);
    // A new class repaints the carriage, its letterboard too (fix list 5.7).
    if (this.w.unlocks.isUnlocked('st.nameboards')) this.rebuildExterior(true);
    if (!animate) {
      this.group.remove(old.group);
      old.dispose();
      return;
    }
    const w = this.w;
    const originZ = carriageOriginZ(index);
    w.stage.rig.focusOn(new THREE.Vector3(0, 0, originZ + 7), 2.6, 1.0);
    // One cue per refit (session 29: the soft reveal chime for every refit, a new class included).
    w.audio.play('reveal');
    w.haptics.success();
    this.makeoverWipe(old, view, originZ, () => {
      w.stage.rig.shake(0.15, 0.3);
      w.stage.rig.punch(0.06);
      w.particles.emit('confetti', 0, FLOOR_Y + 2.2, originZ + 7, 40, 1.8);
      const cls = isPassengerType(type) ? classStartingAt(tier) : null;
      if (cls) {
        // A new class: its name and emblem, and a shimmer along the fresh paint outside.
        // What the class is worth, in one line: the payoff of the refit you just watched.
        w.ui.celebrate(cls.name, `Fares ×${cls.fare}`, cls.icon);
        for (let k = 0; k < 5; k++) w.particles.emit('sparkle', HALF_WIDTH + 0.15, FLOOR_Y + 0.9, originZ + 1.5 + k * 2.6, 8, 0.6);
        w.audio.play('sparkle');
      } else w.ui.celebrate(TIER_NAMES[tier] ?? this.carriageName(index), null, 'paint');
    });
    w.events.emit('carriage.refurbished', { index, type, tier });
    if (isPassengerType(type) && classStartingAt(tier)) w.events.emit('carriage.classUp', { index, cls: classOfTier(tier).id });
  }

  /**
   * From Comfort up a passenger carriage has its own floor plan with every room open, so its Basic berth
   * tiles are done with: they are settled (no stars, nothing more to buy) and anything put into one comes back.
   * Also settles them for saves from before class floor plans.
   */
  retireBerthTiles(): void {
    const u = this.w.unlocks;
    for (const d of u.defs) {
      if (d.kind !== 'cabin' || u.isUnlocked(d.id)) continue;
      // Only a refit that rebuilt the rooms settles their tiles (session 38: Comfort keeps the Basic plan and its tiles).
      const type = this.types[d.carriage];
      if (!type || layoutKey(type, this.tiers[d.carriage] ?? 0) === layoutKey(type, 0)) continue;
      const paid = u.paid(d.id);
      u.forceComplete(d.id);
      if (paid > 0) this.w.wallet.add('cash', paid, 'refund:berth');
    }
  }

  /**
   * The carriage was rebuilt to a new class's floor plan: its rooms are replaced (all open, freshly made up),
   * uncollected tips move to the new rooms, staff re-plan, and every guest aboard is shown to a room: theirs
   * in the new plan, another free one on the train, or (no room anywhere) they are sent on their way with a
   * thank-you, nothing lost.
   */
  private relayoutCabins(index: number, view: CarriageView): void {
    const w = this.w;
    const old = this.cabins.filter((c) => c.carriage === index);
    let at = this.cabins.findIndex((c) => c.carriage >= index);
    if (at < 0) at = this.cabins.length;
    let cash = 0;
    for (const c of old) {
      w.zones.remove(c.requestZone);
      for (const z of c.spotZones) w.zones.remove(z);
      w.zones.remove(c.shoeZone);
      if (c.shoeMesh) w.scene.remove(c.shoeMesh);
      cash += w.cash.valueOf(c.pileId);
      w.cash.remove(c.pileId);
    }
    const originZ = carriageOriginZ(index);
    const fresh = view.layout.cabins.map((cl) => {
      const cabin = new Cabin(index, cl, originZ);
      cabin.unlocked = true;
      view.setCabinLocked(cl.index, false);
      return cabin;
    });
    this.cabins.splice(at, old.length, ...fresh);
    for (const cabin of fresh) this.createCabinZones(cabin);
    if (cash > 0 && fresh[0]) w.cash.add(fresh[0].pileId, cash);
    for (const m of w.staff.members) m.abort();
    w.guests.rehome(old, fresh);
  }

  /**
   * The makeover: a line of sparkle sweeps from the front of the carriage to the back, the refurbished
   * carriage appearing behind it and the old one still ahead of it, then a flourish.
   */
  /** Makeover wipes running right now (each uses its own pair of clipping planes). */
  private readonly wipeSlots = new Set<number>();

  private makeoverWipe(old: CarriageView, view: CarriageView, originZ: number, done: () => void): void {
    const w = this.w;
    // The paint changes with the class, so the wipe repaints the outside too.
    let slot = 0;
    while (this.wipeSlots.has(slot)) slot++;
    this.wipeSlots.add(slot);
    const newSide = clipSide('front', [view.liveryBody, view.liveryTrim], slot);
    const oldSide = clipSide('back', [old.liveryBody, old.liveryTrim], slot);
    const front = newSide.plane;
    const back = oldSide.plane;
    front.constant = originZ;
    back.constant = -originZ;
    swapMaterials(view.group, newSide.map);
    swapMaterials(old.group, oldSide.map);
    const z0 = originZ - 0.6;
    const z1 = originZ + CARRIAGE_LENGTH + 0.6;
    let sparkle = 0;
    // A band of warm light rides the cut, like fresh paint catching the sun.
    const band = new THREE.Mesh(MAKEOVER_BAND_GEOMETRY, MAKEOVER_BAND_MATERIAL);
    band.position.set(0, FLOOR_Y + 0.7, z0);
    this.group.add(band);
    const finish = (): void => {
      this.group.remove(band);
      swapMaterials(view.group, newSide.map, true);
      this.group.remove(old.group);
      old.dispose();
      this.wipeSlots.delete(slot);
      done();
    };
    w.tweens.run(MAKEOVER_SECONDS, (t) => {
      const cut = z0 + (z1 - z0) * t;
      front.constant = cut;
      back.constant = -cut;
      band.position.z = cut;
      sparkle -= 1;
      if (sparkle <= 0) {
        sparkle = 2;
        w.particles.emit('sparkle', -1.4 + Math.random() * 2.8, FLOOR_Y + 0.4 + Math.random() * 0.8, cut, 3, 0.5);
      }
    }, { delay: 0.35, complete: finish });
  }

  /**
   * The lobby cat breathes, swishes its tail and watches the conductor; linger beside it and it shows a
   * heart now and then (session 18).
   */
  private updateCat(dt: number): void {
    const w = this.w;
    this.catHeartIn = Math.max(0, this.catHeartIn - dt);
    for (const view of this.views) {
      const cat = view.cat;
      if (!cat) continue;
      const g = cat.group;
      const dx = w.player.pos.x - g.position.x;
      const dz = w.player.pos.z - (view.group.position.z + g.position.z);
      const watching = cat.update(dt, dx, dz);
      this.catNear = watching && dx * dx + dz * dz < CAT_HEART_RADIUS * CAT_HEART_RADIUS ? this.catNear + dt : 0;
      if (this.catNear > CAT_HEART_AFTER && this.catHeartIn <= 0) {
        this.catHeartIn = CAT_HEART_GAP;
        w.particles.emit('heart', g.position.x, g.position.y + 0.35, view.group.position.z + g.position.z, 1, 0.05);
      }
    }
  }

  private catNear = 0;
  private catHeartIn = 0;

  /** Room doors slide open for anyone walking up to them, and close behind. Locked rooms stay shut. */
  private updateRoomDoors(dt: number): void {
    const w = this.w;
    // The conductor's heading, once a frame (read by every door).
    const v = w.player.velocity;
    const speed = Math.hypot(v.x, v.z);
    this.playerHeading.x = speed > 0.3 ? v.x / speed : 0;
    this.playerHeading.z = speed > 0.3 ? v.z / speed : 0;
    for (let i = 0; i < this.views.length; i++) {
      const view = this.views[i];
      const originZ = view.group.position.z;
      for (const door of view.roomDoors) {
        const want = door.locked ? 0 : this.someoneAtDoor(door, originZ, door.open > 0) ? 1 : 0;
        if (door.open === want) continue;
        const rate = want > door.open ? ROOM_DOOR_OPEN_RATE : ROOM_DOOR_CLOSE_RATE;
        const next = want > door.open ? Math.min(1, door.open + dt * rate) : Math.max(0, door.open - dt * rate);
        if (door.open === 0 && want === 1 && dt > 0) w.audio.play('door', { volume: 0.25, pitch: 1.4 });
        view.setRoomDoor(door, next);
      }
    }
  }

  /**
   * Someone is coming through: in the doorway or the room just inside it, or walking at the doorway from the
   * corridor (walking past along the corridor does not open every door). An open door stays open while anyone
   * is still close, so it never shuts on them.
   */
  private readonly playerHeading = { x: 0, z: 0 };

  private someoneAtDoor(door: RoomDoor, originZ: number, open: boolean): boolean {
    const w = this.w;
    const doorZ = door.z + originZ;
    const halfZ = door.width / 2 + ROOM_DOOR_SIDE + (open ? 0.3 : 0);
    const reach = open ? ROOM_DOOR_KEEP : ROOM_DOOR_REACH;
    const at = (p: Vec2, dirX: number, dirZ: number): boolean => {
      // Rooms are on the +x side of the partition.
      const x = p.x - door.x;
      const z = p.z - doorZ;
      if (Math.abs(z) > halfZ || Math.abs(x) > reach) return false;
      if (open || x > -0.1) return true;
      if (dirX === 0 && dirZ === 0) return x > -0.5 && Math.abs(z) < door.width / 2;
      const len = Math.hypot(x, z) || 1;
      return (-x * dirX - z * dirZ) / len > ROOM_DOOR_HEADING;
    };
    if (at(w.player.pos, this.playerHeading.x, this.playerHeading.z)) return true;
    const mover = (pos: Vec2, m: { facing: number; speedNow: number }): boolean =>
      m.speedNow > 0 ? at(pos, Math.sin(m.facing), Math.cos(m.facing)) : at(pos, 0, 0);
    for (const m of w.staff.members) if (mover(m.pos, m.mover)) return true;
    for (const g of w.guests.list) if (!g.inCabin && mover(g.pos, g.mover)) return true;
    return false;
  }

  rebuildMap(): void {
    const w = this.w;
    const moreToCome = MAX_CARRIAGES > this.types.length;
    w.map.rebuild(this.types, w.journey.doorsOpen, moreToCome, this.tiers);
    // Visual overhaul: on a finished train the deck stays as its open end (not walkable: the map has no deck).
    // Session 64: until then it is the coupling platform.
    if (!this.coupling) {
      this.bridge.visible = moreToCome;
      this.deck.visible = !moreToCome && NEW_LOOK;
    }
    this.bridge.position.z = this.deck.position.z = w.map.rearZ;
    if (!this.coupling) this.placeTeaser();
    CarriageView.shadowEpoch++;
    w.station?.onTrainChanged();
    // Anyone left where a wall now stands is gently moved onto the floor.
    if (w.player) {
      const p = w.map.playerWalk.nearestWalkable(w.player.pos.x, w.player.pos.z);
      w.player.pos.x = p.x;
      w.player.pos.z = p.z;
    }
  }

  /** A room bought (session 22): its doorway opens, and (in play) the reveal lifts its lid and turns its lights on. */
  private unlockCabin(cabin: Cabin, animate: boolean): void {
    cabin.unlocked = true;
    const view = this.views[cabin.carriage];
    const lid = animate ? view.takeCover(`cabin:${cabin.index}`) : null;
    view.setCabinLocked(cabin.index, false);
    this.w.map.refreshWalkable();
    if (animate) this.w.reveal.play({ key: cabin.id, room: this.worldRoom(cabin.carriage, cabin.layout.room), center: cabin.center, lid, furniture: [view.cabinBeds[cabin.index]], kind: 'cabin' });
  }

  private unlockBathroom(bath: Bathroom, animate: boolean): void {
    bath.unlocked = true;
    const view = this.views[bath.carriage];
    const lid = animate ? view.takeCover(`bath:${bath.layout.index}`) : null;
    view.setBathroomLocked(bath.layout.index, false);
    this.w.map.refreshWalkable();
    if (animate) this.w.reveal.play({ key: bath.id, room: this.worldRoom(bath.carriage, bath.layout.room), center: bath.restock, lid, furniture: [view.bathroomFixtures[bath.layout.index]], kind: 'bathroom' });
  }

  private worldRoom(carriage: number, r: Rect): Rect {
    const oz = carriageOriginZ(carriage);
    return { x0: r.x0, z0: r.z0 + oz, x1: r.x1, z1: r.z1 + oz };
  }

  /** Rooms still locked in a carriage (`cabin:2`, `bath:1`): their doorways stay shut (TrainMap). */
  lockedRooms(index: number): ReadonlySet<string> | undefined {
    let locked: Set<string> | undefined;
    for (const c of this.cabins) if (c.carriage === index && !c.unlocked) (locked ??= new Set()).add(`cabin:${c.index}`);
    for (const b of this.bathrooms) if (b.carriage === index && !b.unlocked) (locked ??= new Set()).add(`bath:${b.layout.index}`);
    return locked;
  }

  /** Things pop into existence with a scale bounce (§ juice). */
  popIn(object: THREE.Object3D, from = 0.2): void {
    object.scale.setScalar(from);
    this.w.tweens.run(0.5, (t) => object.scale.setScalar(from + (1 - from) * t), { ease: easeOutBack });
  }

  /** Each bit of mess going: a puff, a pop, a glint. */
  private readonly onMessPop = (x: number, y: number, z: number): void => {
    const w = this.w;
    w.audio.play('pop', { volume: 0.5, pitch: 1.1 + Math.random() * 0.3 });
    w.particles.emit('dust', x, y - 0.15, z, 6, 0.25);
    w.particles.emit('sparkle', x, y, z, 3, 0.2);
  };

  private createCabinZones(cabin: Cabin): void {
    const w = this.w;
    w.cash.create(cabin.pileId, cabin.tipPile.x, cabin.tipPile.z, cabin.room);
    cabin.requestZone = w.zones.add(new Zone({
      id: `req:${cabin.id}`,
      kind: 'drop',
      x: cabin.center.x,
      z: cabin.center.z,
      radius: ZONE_RADIUS.request,
      icon: null,
      // Walk in with it (session 27): anywhere in their room hands it over.
      area: (x, z) => inRoom(cabin.room, x, z),
      // A guest's request, or (fix list 4.6) a minibar short of snacks while someone brings a box.
      active: () => w.guests.requestFor(cabin) !== null || (this.minibarShort(cabin) > 0 && (w.player.stack.has('snack') || w.staff.anyCarrying('snack'))),
      stay: (zone, actor, dt) => w.guests.deliverStay(cabin, zone, actor, dt) || this.restockStay(cabin, zone, actor, dt),
    }));
    cabin.spotZones = cabin.spots.map((spot, i) => w.zones.add(new Zone({
      id: `spot:${cabin.id}:${i}`,
      kind: 'work',
      x: spot.x,
      z: spot.z,
      radius: ZONE_RADIUS.spot,
      // Session 27 (owner: "you clean a room simply by standing close to it"): anywhere in the room tidies it, under
      // the broom badge over the bed (session 23: one visit, the session 22 bedding swap was too much to follow).
      icon: 'broom',
      area: (x, z) => inRoom(cabin.room, x, z),
      active: () => cabin.unlocked && cabin.dirty[i] && cabin.vacated,
      // Session 30 (owner: "the tidy sign sometimes disappears and is confusing, should hover always when needs
      // cleaning"): the broom shows over every room waiting to be tidied, whoever is near.
      stay: (zone, actor, dt) => this.cleanStay(cabin, i, zone, actor, dt),
    })));
    cabin.shoeZone = w.zones.add(new Zone({
      id: `shoes:${cabin.id}`,
      kind: 'work',
      x: cabin.shoePad.x,
      z: cabin.shoePad.z,
      radius: ZONE_RADIUS.spot,
      icon: 'shoe',
      active: () => cabin.shoes === 'dirty' && !!cabin.guest,
      stay: (zone, actor, dt) => this.shineStay(cabin, zone, actor, dt),
    }));
  }

  // ─── The night shift (session 24) ───────────────────────────────────────────

  /** Lights out: the guest's shoes go out by the door, scuffed from the day. */
  leaveShoes(cabin: Cabin): void {
    if (cabin.shoes !== 'none') return;
    cabin.shoes = 'dirty';
    this.showShoes(cabin, false);
  }

  /**
   * Morning (or their stop, if they slept through to it): the guest takes their shoes in. Polished ones earn a
   * tip in the room; scuffed ones are simply taken in, nothing lost.
   */
  takeShoes(cabin: Cabin, guest: Guest): void {
    const w = this.w;
    const shined = cabin.shoes === 'shined';
    cabin.shoes = 'none';
    if (cabin.shoeMesh) cabin.shoeMesh.visible = false;
    if (!shined) return;
    const night = w.econ.night;
    const tip = Math.max(1, Math.round(night.shineTip * (CLASSES.find((c) => c.id === guest.cls)?.tip ?? 1) * w.tipMultiplier()));
    w.cash.add(cabin.pileId, tip, this.tmpShoe.set(cabin.shoeSpot.x, FLOOR_Y + 0.4, cabin.shoeSpot.z));
    guest.view.showMood('love', 'shoe');
    w.ui.floatText(`+${tip}`, cabin.center.x, FLOOR_Y + 1.9, cabin.center.z, 'cash');
  }

  /**
   * Shoes go with their guest (fix list 3.2: polishing jobs were left by doors after the guest had gone). Taken in
   * without a tip: whoever was in the room is no longer aboard. The paths that move a guest (`rehome`) or take them
   * off (`Guests.destroy`) call this straight away; the check each frame is the safety net for any other.
   */
  clearShoes(cabin: Cabin): void {
    if (cabin.shoes === 'none') return;
    cabin.shoes = 'none';
    if (cabin.shoeMesh) cabin.shoeMesh.visible = false;
    if (cabin.shoeZone) cabin.shoeZone.progress = 0;
  }

  private tidyShoes(): void {
    for (const c of this.cabins) {
      if (c.shoes === 'none' || (c.guest && c.guest.cabin === c)) continue;
      // Counted for the smoke run: every path that takes a guest away should have taken their shoes in already.
      this.audit.orphanShoes++;
      this.clearShoes(c);
    }
  }

  /** A pair of shoes waiting to be polished, nearest a point (for the guide and the attendant). */
  shoesToShine(near: Vec2, carriage: number | null = null): Cabin | null {
    let best: Cabin | null = null;
    let bestD = Infinity;
    for (const c of this.cabins) {
      if (c.shoes !== 'dirty' || !c.guest || (carriage !== null && c.carriage !== carriage)) continue;
      const d = Math.hypot(c.shoePad.x - near.x, c.shoePad.z - near.z);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  private readonly tmpShoe = new THREE.Vector3();

  private showShoes(cabin: Cabin, shined: boolean): void {
    if (!cabin.shoeMesh) {
      const mesh = new THREE.Mesh(shoesGeometry(false), MATERIALS.solid);
      mesh.castShadow = false;
      mesh.position.set(cabin.shoeSpot.x, FLOOR_Y, cabin.shoeSpot.z);
      // Toes toward the corridor, as left by the door.
      mesh.rotation.y = -Math.PI / 2;
      mesh.scale.setScalar(SHOE_SCALE);
      this.w.scene.add(mesh);
      cabin.shoeMesh = mesh;
    }
    cabin.shoeMesh.geometry = shoesGeometry(shined);
    cabin.shoeMesh.visible = true;
  }

  /** Polishing: a brisk rub with both hands, a few sparkles, then they gleam. */
  private shineStay(cabin: Cabin, zone: Zone, actor: Actor, dt: number): boolean {
    const w = this.w;
    if (cabin.shoes !== 'dirty') return false;
    zone.progress += (dt / w.econ.night.shineSeconds) * actor.workMultiplier;
    actor.view.act('wash');
    if (zone.progress < 1) return true;
    zone.progress = 0;
    cabin.shoes = 'shined';
    this.showShoes(cabin, true);
    w.particles.emit('sparkle', cabin.shoeSpot.x, FLOOR_Y + 0.25, cabin.shoeSpot.z, 8, 0.25);
    w.audio.play('sparkle', { volume: 0.5, pitch: 1.2 });
    if (cabin.shoeMesh) {
      const mesh = cabin.shoeMesh;
      w.tweens.run(0.35, (t) => mesh.scale.setScalar(SHOE_SCALE * (1 + 0.25 * Math.sin(t * Math.PI))));
    }
    w.events.emit('shoes.shined', { x: cabin.shoePad.x, z: cabin.shoePad.z, byPlayer: actor.isPlayer });
    return true;
  }

  /**
   * Tidying the room: out comes the broom, a side-to-side sweep, brush sounds, a little dust at the feet. Each
   * piece of mess is cleared in turn (onMessPop) and the bed is made last.
   */
  private cleanStay(cabin: Cabin, i: number, zone: Zone, actor: Actor, dt: number): boolean {
    const w = this.w;
    const before = zone.progress;
    zone.progress += (dt / w.econ.zones.cleanCabinSeconds) * actor.workMultiplier;
    actor.view.act('sweep');
    if (zone.progress < 1) {
      if (Math.floor(zone.progress * CLEAN_STEPS) > Math.floor(before * CLEAN_STEPS)) {
        w.particles.emit('dust', actor.pos.x, FLOOR_Y + 0.1, actor.pos.z + 0.3, 3, 0.2);
      }
      return true;
    }
    zone.progress = 0;
    cabin.dirty[i] = false;
    w.events.emit('spot.cleaned', { x: cabin.spots[i].x, z: cabin.spots[i].z, byPlayer: actor.isPlayer });
    if (!cabin.isDirty) this.finishTurnaround(cabin, actor);
    return true;
  }

  /** The room is ready for its next guest: bed made, floor clear, and a ring of sparkle round the whole room. */
  private finishTurnaround(cabin: Cabin, actor: Actor): void {
    const w = this.w;
    cabin.cleaner = null;
    this.audit.turnarounds++;
    const room = cabin.layout.room;
    const originZ = carriageOriginZ(cabin.carriage);
    // The full sparkle, the tick and the stars flying up are for the player's own tidy (staff tidy quietly, with a
    // little sparkle: session 26, a train of attendants used to fill the screen with ticks and stars).
    const mine = actor.isPlayer;
    // Session 29: one soft "done" (the staff's quieter), not a sparkle and a ding on top of each other.
    w.audio.play('done', { volume: mine ? 1 : 0.5 });
    for (let k = 0; k < (mine ? 10 : 4); k++) {
      const a = (k / (mine ? 10 : 4)) * Math.PI * 2;
      w.particles.emit('sparkle', (room.x0 + room.x1) / 2 + Math.cos(a) * 0.9, FLOOR_Y + 0.5, originZ + (room.z0 + room.z1) / 2 + Math.sin(a) * 0.8, 2, 0.25);
    }
    if (mine) w.particles.emit('star', cabin.center.x, FLOOR_Y + 0.8, cabin.center.z, 8, 0.4);
    const bed = this.views[cabin.carriage]?.cabinBeds[cabin.index];
    if (bed) {
      bed.scale.set(1, 0.85, 1);
      w.tweens.run(0.45, (t) => bed.scale.set(1, 0.85 + 0.15 * t, 1), { ease: easeOutBack });
    }
    if (mine) w.ui.floatIcon('check', cabin.center.x, FLOOR_Y + 1.6, cabin.center.z, 'info');
    w.addStars(w.econ.stars.cabinCleaned * (this.classOf(cabin.carriage)?.stars ?? 1), 'clean', mine ? cabin.center : undefined);
    if (actor.isPlayer) w.setFlag('firstCabinCleaned');
    w.events.emit('cabin.cleaned', { byPlayer: actor.isPlayer, x: cabin.center.x, z: cabin.center.z });
  }

  /** The trip audit's share (session 22; the smoke run reads it): rooms turned around. */
  readonly audit = { turnarounds: 0, orphanShoes: 0 };
  /** Each room's lights-out amount (0 lit, 1 asleep), easing as guests go to sleep and wake. */
  private readonly nightLevel = new Map<string, number>();

  private createBathroomZones(bath: Bathroom): void {
    const w = this.w;
    const max = w.econ.facilities;
    w.cash.create(bath.pileId, bath.restock.x + BATH_PILE_OFFSET.x, bath.restock.z + BATH_PILE_OFFSET.z);
    w.zones.add(new Zone({
      id: `restock:${bath.id}`,
      kind: 'drop',
      x: bath.restock.x,
      z: bath.restock.z,
      radius: ZONE_RADIUS.restock,
      icon: 'towel',
      // Session 27: walk in with the towels; anywhere in the washroom stocks its shelf.
      area: (x, z) => inRoom(bath.room, x, z),
      // Owner (1 Dec: "the bathroom restocking… I have no idea how many times I need to restock it… make it simpler"):
      // one fresh towel set fills a washroom's shelf (towels and rolls) at once, and the sign shows only on a washroom
      // running low (`bathroomRestockThreshold` uses left), never on one merely a use short.
      active: () => bath.unlocked && bath.uses <= max.bathroomRestockThreshold,
      stay: (zone, actor, dt) => {
        if (!actor.stack.has('towel') || bath.uses >= max.bathroomTowelMax) return false;
        zone.timer += dt * actor.workMultiplier;
        if (zone.timer < w.econ.zones.dropIntervalSeconds) return true;
        zone.timer = 0;
        actor.stack.remove('towel', () => tmp.set(bath.restock.x + 1.2, FLOOR_Y + 0.8, bath.restock.z));
        bath.towels = max.bathroomTowelMax;
        bath.rolls = max.bathroomRollMax;
        w.particles.emit('sparkle', bath.restock.x + 1.2, FLOOR_Y + 1, bath.restock.z, 8, 0.3);
        w.audio.play('done');
        this.persistBathrooms();
        w.events.emit('bathroom.restocked', { byPlayer: actor.isPlayer });
        w.events.emit('item.dropped', { item: 'towel', byPlayer: actor.isPlayer });
        return true;
      },
    }));
  }

  persistBathrooms(): void {
    const list = this.w.data.facilities.bathrooms;
    for (const bath of this.bathrooms) list[bath.layout.index] = { towel: bath.towels, roll: bath.rolls };
    this.w.save.markDirty();
  }

  private createFixtureZones(index: number, type: CarriageType): void {
    const w = this.w;
    const map = w.map;
    const layout = getLayout(type, this.tiers[index] ?? 0);
    const originZ = carriageOriginZ(index);
    const at = (name: string): Vec2 => ({ x: layout.anchors[name].x, z: layout.anchors[name].z + originZ });
    void map;

    if (type === 'lobby') {
      const desk = at('deskService');
      w.zones.add(new Zone({
        id: 'desk',
        kind: 'work',
        x: desk.x,
        z: desk.z,
        radius: ZONE_RADIUS.desk,
        icon: 'key',
        // Session 38 (owner: "the check-in prompt is still placed weirdly… it should be in the middle of the desk, with a
        // bigger area where it registers"): the key hangs over the middle of the desk, and anywhere round the desk counts.
        badgeAt: deskBadge(layout, originZ),
        area: (x, z) => inDeskArea(layout, originZ, x, z),
        active: () => w.guests.hasGuestAtDesk(),
        stay: (zone, actor, dt) => w.guests.deskStay(zone, actor, dt),
      }));
      const deskCash = at('deskCash');
      w.cash.create('desk', deskCash.x, deskCash.z);
      // The urn is the service counter (tea; coffee for Business, champagne for First and Royal); the linen
      // cupboard has blankets, pillows and fresh towels for Comfort-class guests.
      this.sourceZone('src:tea', at('urn'), SERVICE_ITEMS, undefined, undefined, 'tea');
      this.sourceZone('src:linen', at('linen'), LINEN_ITEMS);
      this.luggageDropZone('rack:lobby', at('rack'));
      this.binZone('bin:lobby', at('bin'));
    }

    if (type === 'supply') {
      const facilities = w.data.facilities;
      const max = w.econ.facilities.supplyShelfMax;
      this.sourceZone('src:towel', at('shelf_towel'), ['towel'], () => facilities.supplyTowel, (delta) => {
        facilities.supplyTowel = Math.min(max, facilities.supplyTowel + delta);
        w.save.markDirty();
      });
      this.sourceZone('src:roll', at('shelf_roll'), ['roll'], () => facilities.supplyRoll, (delta) => {
        facilities.supplyRoll = Math.min(max, facilities.supplyRoll + delta);
        w.save.markDirty();
      });
      const crate = at('crateDrop');
      w.zones.add(new Zone({
        id: 'crateDrop',
        kind: 'drop',
        x: crate.x,
        z: crate.z,
        radius: ZONE_RADIUS.crate,
        icon: 'crate',
        active: () => w.player.stack.has('crate') || w.staff.anyCarrying('crate'),
        stay: (zone, actor, dt) => {
          if (!actor.stack.has('crate')) return false;
          zone.timer += dt * actor.workMultiplier;
          if (zone.timer < w.econ.zones.dropIntervalSeconds * 2) return true;
          zone.timer = 0;
          actor.stack.remove('crate', () => tmp.set(crate.x + 1, FLOOR_Y + 0.5, crate.z));
          const max = w.econ.facilities.supplyShelfMax;
          facilities.supplyTowel = Math.min(max, facilities.supplyTowel + w.econ.facilities.crateRefill);
          facilities.supplyRoll = Math.min(max, facilities.supplyRoll + w.econ.facilities.crateRefill);
          w.save.markDirty();
          w.audio.play('pop');
          w.particles.emit('sparkle', crate.x + 0.8, FLOOR_Y + 0.8, crate.z, 12, 0.5);
          w.events.emit('crate.delivered', {});
          return true;
        },
      }));
      this.binZone('bin:supply', at('bin'));
    }

    // Every passenger carriage past the lobby with a counter and a cupboard in its plan (Phase 4: the Honeymoon Suites
    // too; their counter had no zone, so the guide sent the conductor there to put something back, for ever).
    if (type !== 'lobby' && isPassengerType(type)) {
      if (layout.anchors.urn) this.sourceZone(`src:tea:${index}`, at('urn'), SERVICE_ITEMS, undefined, undefined, 'tea');
      if (layout.anchors.linen) this.sourceZone(`src:linen:${index}`, at('linen'), LINEN_ITEMS);
    }

    // The washroom car keeps its own towels and rolls: it works the day it couples on.
    if (type === 'bathroom') {
      this.sourceZone(`src:closet:${index}`, at('closet'), ['towel', 'roll']);
    }

    // Session 40: a second entrance's check-in desk, worked like the lobby's (the Family Sleeper's since session 53).
    if (type !== 'lobby') {
      if (layout.anchors.deskService) {
        const desk = at('deskService');
        w.zones.add(new Zone({
          id: `desk:${index}`,
          kind: 'work',
          x: desk.x,
          z: desk.z,
          radius: ZONE_RADIUS.desk,
          icon: 'key',
          badgeAt: deskBadge(layout, originZ),
          area: (x, z) => inDeskArea(layout, originZ, x, z),
          active: () => { const d = w.guests.deskIn(index); return !!d && w.guests.hasGuestAtDesk(d); },
          stay: (zone, actor, dt) => { const d = w.guests.deskIn(index); return !!d && w.guests.deskStay(zone, actor, dt, d); },
        }));
        const cash = at('deskCash');
        w.cash.create(`desk:${index}`, cash.x, cash.z);
      }
    }

    if (type === 'luggage') this.luggageDropZone('rack:luggage', at('rack'));
  }

  /**
   * A supply source: it only hands out what someone is waiting for (see Demand), after a short dwell, and
   * takes back anything nobody needs any more. One station can hold several items (the linen cupboard has
   * blankets and pillows): it gives whichever is wanted. Unlimited sources (tea urn, linen) pass no stock.
   */
  private sourceZone(id: string, p: Vec2, items: ItemKind[], stock?: () => number, adjust?: (delta: number) => void, icon?: IconName): void {
    const w = this.w;
    const point = new THREE.Vector3(p.x, FLOOR_Y + 1.0, p.z);
    const specs: SourceSpec[] = items.map((item) => ({
      kind: item,
      point: () => point,
      stock: stock ?? (() => Infinity),
      take: () => adjust?.(-1),
      giveBack: () => adjust?.(1),
      interval: w.econ.zones.pickupIntervalSeconds,
    }));
    const pick = (actor: Actor): SourceSpec => {
      const d = w.demand;
      return specs.find((s) => s.giveBack && d.surplus(actor, s.kind) > 0) ?? specs.find((s) => d.wants(actor, s.kind)) ?? specs[0];
    };
    w.zones.add(new Zone({
      id,
      x: p.x,
      z: p.z,
      radius: ZONE_RADIUS.source,
      icon: icon ?? (items.length > 1 ? 'linen' : iconFor(items[0])),
      // Session 32: the badge shows what is wanted from here right now (a blanket, the paper, a coffee), never a
      // fixed picture of the counter, so it matches the guest's bubble and what the player then carries.
      iconFor: () => {
        const wanted = specs.find((s) => w.demand.playerWants(s.kind) > 0) ?? specs.find((s) => w.demand.wants(w.player, s.kind));
        return wanted ? iconFor(wanted.kind) : icon ?? (items.length > 1 ? 'linen' : iconFor(items[0]));
      },
      kind: 'pickup',
      active: () => specs.some((s) => sourceActive(w, s)),
      highlight: () => specs.some((s) => w.demand.playerWants(s.kind) > 0 && s.stock() > 0),
      stay: (zone, actor, dt) => sourceStay(w, zone, actor, dt, pick(actor)),
    }));
  }

  private luggageDropZone(id: string, p: Vec2): void {
    const w = this.w;
    w.zones.add(new Zone({
      id,
      x: p.x,
      z: p.z,
      radius: ZONE_RADIUS.rack,
      icon: 'luggage',
      kind: 'drop',
      active: () => this.luggageStored < this.luggageCapacity && (w.player.stack.has('luggage') || w.player.stack.has('surfboard') || w.staff.anyCarrying('luggage') || w.staff.anyCarrying('surfboard')),
      stay: (zone, actor, dt) => {
        // Phase 4: a surfboard takes two places on the rack (a suitcase first when only one is left).
        const room = this.luggageCapacity - this.luggageStored;
        const bag: ItemKind | null = actor.stack.has('surfboard') && room >= 2 ? 'surfboard' : actor.stack.has('luggage') && room >= 1 ? 'luggage' : null;
        if (!bag) return false;
        zone.timer += dt * actor.workMultiplier;
        if (zone.timer < w.econ.zones.dropIntervalSeconds) return true;
        zone.timer = 0;
        actor.stack.remove(bag, () => tmp.set(p.x + 0.6, FLOOR_Y + 0.9, p.z));
        w.guests.storeBag(bagPlaces(bag));
        w.audio.play('drop', { pitch: 0.8 });
        w.events.emit('luggage.loaded', { byPlayer: actor.isPlayer });
        return true;
      },
    }));
  }

  /** The bin takes surplus only (never what a guest is waiting for), and only after a deliberate pause. */
  private binZone(id: string, p: Vec2): void {
    const w = this.w;
    const target = new THREE.Vector3(p.x, FLOOR_Y + 0.5, p.z);
    const binnable = (actor: Actor): ItemKind | null => {
      // Bags go to the rack, never in the bin.
      for (const kind of actor.stack.items) if (!isBag(kind) && w.demand.surplus(actor, kind) > 0) return kind;
      return null;
    };
    w.zones.add(new Zone({
      id,
      x: p.x,
      z: p.z,
      radius: ZONE_RADIUS.bin,
      icon: 'bin',
      kind: 'drop',
      active: () => binnable(w.player) !== null || w.staff.members.some((m) => binnable(m) !== null),
      // Its badge is for the conductor (staff find the bin on their own).
      showIcon: () => binnable(w.player) !== null,
      stay: (zone, actor, dt) => {
        const kind = binnable(actor);
        if (!kind) return false;
        if (zone.timer < w.econ.zones.binDwellSeconds) {
          zone.timer += dt;
          zone.progress = Math.min(1, zone.timer / w.econ.zones.binDwellSeconds);
          return true;
        }
        zone.repeat -= dt;
        if (zone.repeat > 0) return true;
        zone.repeat = w.econ.zones.pickupIntervalSeconds;
        actor.stack.remove(kind, () => target);
        w.audio.play('drop', { pitch: 0.8 });
        return true;
      },
    }));
  }

  get allCabinsDirtyOrFull(): boolean {
    return this.cabins.every((c) => !c.unlocked || !c.isFree);
  }

  /** World position of a named anchor, e.g. a staff home. */
  anchor(carriage: number, name: string): Vec2 {
    return this.w.map.anchor(carriage, name);
  }
}

/** How far round the reception desk standing counts as at it (metres, session 38). */
const DESK_AREA_MARGIN = 0.75;

function deskRect(layout: CarriageLayout): { x0: number; z0: number; x1: number; z1: number } | null {
  const desk = layout.props.find((p) => p.kind === 'desk');
  return desk ? desk.rect : null;
}

/** The middle of the reception desk's top, in world coordinates. */
function deskBadge(layout: CarriageLayout, originZ: number): { x: number; z: number; height: number } | undefined {
  const r = deskRect(layout);
  if (!r) return undefined;
  return { x: (r.x0 + r.x1) / 2, z: originZ + (r.z0 + r.z1) / 2, height: SERVICE_PROP_HEIGHT.desk ?? 0.9 };
}

function inDeskArea(layout: CarriageLayout, originZ: number, x: number, z: number): boolean {
  const r = deskRect(layout);
  if (!r) return false;
  const lz = z - originZ;
  return x >= r.x0 - DESK_AREA_MARGIN && x <= r.x1 + DESK_AREA_MARGIN && lz >= r.z0 - DESK_AREA_MARGIN && lz <= r.z1 + DESK_AREA_MARGIN;
}

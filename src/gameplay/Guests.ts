import { iconFor } from '../config/itemIcons';
import * as THREE from 'three';
import { VENUES } from '../config/venues';
import { ARCHETYPES, CARRIAGE_CATALOGUE, COMMON_MESS, FAMILY_REQUESTS, HONEYMOON_REQUESTS, ROUTE_ARCHETYPES, type ArchetypeDef, type ArchetypeId, type MessPiece } from '../config/content';
import { CLASS_BY_ID, isDwellNeed, type ClassId, type ServiceNeed } from '../config/classes';
import { CROWD, IDLES, type IdleAction } from '../config/crowd';
import { PRAISE } from '../config/chatter';
import { log } from '../core/log';
import type { Vec2 } from '../core/types';
import { freshWish, nextTripPhase, rideProgress, type TripPhase } from '../sim/trip';
import { BED_TOP, FLOOR_Y } from '../world/CarriageView';
import { CharacterPool, GUEST_POOL_WARM } from '../world/CharacterPool';
import { CharacterView, warmLookSteps, type CharacterLook } from '../world/CharacterView';
import { BED_MESS } from '../world/Mess';
import { CARRIAGE_PITCH, carriageOriginZ, HALF_WIDTH, LOUNGE_BASINS } from '../world/layout';
import { gateQueueSpot, PLATFORM, QUEUE_SPOTS, queueSpot, waitingSpot } from '../world/platformLayout';
import { Mover, type Actor } from './Actor';
import type { Bathroom, Cabin } from './TrainState';
import type { World } from './World';
import type { FloatKind } from './UiApi';
import type { Zone } from './Zones';
import type { Outing } from './Venues';
import type { VenueKind } from '../core/types';
import { guestReview, ratingEffect } from '../sim/stationResult';
import { guestLook, routeLook } from './guestLook';

/** Phase 4: the archetypes whose rooms are their own (a family's cabin, a honeymoon couple's suite). */
const PARTY_ARCHETYPES: ReadonlySet<ArchetypeId> = new Set(Object.values(CARRIAGE_CATALOGUE).map((c) => c.party).filter((p): p is ArchetypeId => !!p));

/** How near the conductor comes before a guest greets them, how long the wave lasts, and how often one guest does it. */
const ACK_DISTANCE = 1.5;
const ACK_WAVE_SECONDS = 0.9;
const ACK_GAP_SECONDS = 18;

export type GuestState =
  | 'platform' | 'boarding' | 'queue' | 'toCabin' | 'settling' | 'resting' | 'requesting'
  | 'toBathroom' | 'waitingBathroom' | 'inBathroom' | 'returning' | 'alighting' | 'leaving' | 'gone'
  // Session 20: an outing to a venue carriage (walking there, in its queue, seated waiting, eating or watching).
  | 'toVenue' | 'venueQueue' | 'seated' | 'consuming'
  // Session 40, day riders (no cabin): walking in or to a place to wait, and waiting there for the next outing.
  | 'strolling' | 'lounging';

/** Where guests set down on the platform as the doors close stand, a step apart (metres from the first). */
/** Session 38b: hearts a second over a passenger enjoying what was just brought. */
const HAPPY_HEARTS_PER_SECOND = 1.5;
const TELEPORT_SPREAD: readonly [number, number][] = [[0, 0], [0.55, 0.35], [0.55, -0.4], [1.1, 0], [0, 0.7], [0, -0.75], [1.1, 0.7], [1.1, -0.75]];

/** Guest states on an outing to a venue (the venue runs them). */
const OUTING_STATES: ReadonlySet<GuestState> = new Set<GuestState>(['toVenue', 'venueQueue', 'seated', 'consuming']);
/**
 * Session 27: where a guest may be when their stop comes and the doors open, and drop it to get off (a venue's queue
 * or table, a washroom or the way to one, walking back to their room). In their room the states below handle it.
 */
const LEAVES_FOR_STOP: ReadonlySet<GuestState> = new Set<GuestState>([...OUTING_STATES, 'toBathroom', 'waitingBathroom', 'inBathroom', 'returning', 'strolling', 'lounging']);

export type GuestRequest = ServiceNeed | 'bathroom';

/** Owner (1 Dec: "not many people using the washroom"): a visit long enough to be seen (2.6 s before). */
const BATHROOM_USE_SECONDS = 5.5;
const BATHROOM_EMPTY_WAIT = 6;
/** A seated guest's root sits this far above the floor so they rest on the mattress (hips 0.24 m up). */
const SIT_ROOT = BED_TOP - 0.24;
/** A guest back from the washroom or a venue sits a moment before anything else. */
const RETURN_SETTLE_SECONDS = 0.8;
/** Waking up: a stretch on the edge of the bed before the morning's request. */
const WAKE_SECONDS = 1.2;
/** How each part of a guest's trip is named in the debug log (the design's words). */
const TRIP_LOG: Record<TripPhase | 'boarding' | 'arrival', string> = {
  boarding: 'boarding', evening: 'settling in', night: 'lights out', morning: 'wake-up', arrival: 'arrival',
};

let nextId = 1;
/**
 * Session 40 (owner: "characters become permanently stuck… add recovery mechanisms so characters can resume"): states
 * that are a walk somewhere. A guest standing still in one of these for `LOST_WALK_SECONDS` lost their arrival (an
 * interrupted walk, a path that failed): they are put where they were going and carry on from there.
 */
const WALKING_STATES: ReadonlySet<GuestState> = new Set<GuestState>(['boarding', 'toCabin', 'returning', 'toBathroom', 'alighting', 'toVenue', 'strolling']);
const LOST_WALK_SECONDS = 4;
/** A routine wash is skipped (a venue instead) once the least busy washroom has this many using or waiting. */
const ROUTINE_WASH_QUEUE = 2;
/** With a Kids' Play Car aboard: how much a family weighs in a class it does not normally book (a family archetype's own weight times this). */
const FAMILY_ANY_CLASS = 0.8;
/** With a free corner in the play car: the share of day riders who come as a family. */
const DAY_RIDER_FAMILY = 0.35;

/** Longest a missed traveller stomps toward the station house before slipping away (fix list 4.1). */
const STORM_OFF_SECONDS = 7;
/** Phase 2: the second gate's clerk sells a little slower than the conductor at the stand. */
const GATE_SALE_SLOWER = 1.3;

/** Session 40: a check-in desk (the lobby's, and the washroom car's on a longer train) and the line in front of it. */
export interface Desk {
  carriage: number;
  readonly queue: Guest[];
}

export class Guest {
  readonly id = nextId++;
  readonly view: CharacterView;
  readonly child: CharacterView | null;
  readonly pos: Vec2;
  readonly mover: Mover;
  state: GuestState = 'platform';
  stateTime = 0;
  /** Seconds since this guest last walked (session 40: a walk that ended without arriving is picked up again). */
  stillFor = 0;
  /** Game time they joined the desk's line (session 40: kept waiting long, they take any free room). */
  queuedAt = 0;
  /**
   * Session 40, a day rider (owner: "the train feels empty… populate cafés and dining areas"): rides one leg for the
   * venues, with no cabin. Walks in from the station house, goes from venue to venue (and perhaps the washroom),
   * waits standing between outings and gets off at the next stop. `outside` until through the door.
   */
  dayRider = false;
  outside = false;
  /** Session 40: the check-in desk whose line they are in (the lobby's, or the second entrance's on a long train). */
  desk: Desk | null = null;
  loungeUntil = 0;
  onPlatform = false;
  /** Missed the train and storming off the platform (fix list 4.1): stomps until the walk is over, then goes. */
  storming = false;
  cabin: Cabin | null = null;
  bathroom: Bathroom | null = null;
  queueSlot = -1;
  arrivedInQueue = false;
  request: GuestRequest | null = null;
  /** Game time the current request was made (fast service earns a bigger tip). */
  requestAt = 0;
  /** The request (by its time) they last got cross about (session 33), so the angry face shows once per request. */
  crossAt = -1;
  /** The current request has waited too long (a soft cue: the bubble turns red). */
  slow = false;
  /** Already grumbled about an empty washroom this visit. */
  complained = false;
  /**
   * Services this guest asked for and never got this trip (session 27): a venue they gave up on, an order or a
   * request still open when they got off. Each takes `guests.unmetTipCut` off the tip they leave.
   */
  unmet = 0;
  /** Seconds to sit on the bed edge (reading) before anything else. */
  settleFor = 0;
  destinationStop = Infinity;
  /**
   * Session 22, one trip and one sleep: the stop they boarded at, which part of the night it is for them
   * (evening, night, morning: never back), whether this part's request and outing have happened, seconds
   * until the request, what they have asked for (never the same thing twice), and counts for the trip audit.
   */
  boardStop = 0;
  trip: TripPhase = 'evening';
  phaseRequested = false;
  /**
   * Session 36, the routine: outings taken this part of the night, whether an outing comes before the next extra
   * request, tries left when every seat was taken, and the venues already visited this ride (the next one prefers a
   * new one, so every guest tours the train).
   */
  phaseOutings = 0;
  outingNext = false;
  outingTries = 0;
  readonly visited = new Set<VenueKind>();
  wishIn = 0;
  readonly asked = new Set<ServiceNeed>();
  sleptFor = 0;
  sleeps = 0;
  washes = 0;
  /** When an awake guest with nothing to do does something of their own (owner, 1 Dec: never "act dead"). 0: not set. */
  freeAt = 0;
  /** Small extra requests made in free time this ride. */
  freeAsks = 0;
  /** The conductor came by and was greeted (until they walk off again); the next greeting not before `ackNext`. */
  acked = false;
  /** Waiting for a washroom: the lounge spot they took (a basin or the bench; -1 none). */
  washSpot = -1;
  ackNext = 0;
  /** This guest's own bedtime and waking (the trip's shares, moved a little per guest). */
  readonly rules = { eveningEnd: 0.4, morningStart: 0.64, minSleepSeconds: 4 };
  happyTime = 0;
  hasLuggage = false;
  /**
   * Places their bag takes on the rack (0: not on it; a surfboard 2). Owner (1 Dec: "the space for baggage runs out
   * after a while… our porter is just holding the bags for no reason"): the rack's count is the sum of its owners'
   * bags, so a bag leaves the rack with its owner (or with a traveller who never boarded), never by guesswork.
   */
  bagStored = 0;
  readonly childPos: Vec2;
  /** The class on their ticket: they board only a carriage of this class. */
  cls: ClassId;
  /** Royal, in the morning: the rest of the butler's list (asked for one after another, paid as one generous tip). */
  pending: ServiceNeed[] = [];
  /** On an outing to a venue carriage (session 20): where, which seat, seated yet, paid yet. */
  outing: Outing | null = null;
  /**
   * Session 22: paid their fare at the ticket booth. Their room ready, they walk straight to it; not yet, they wait
   * (on the platform while the opening's carriage is covered, else in the lobby's waiting line) and walk to it by
   * themselves once it is made up.
   */
  paid = false;
  /** Session 24: booked a table at the desk for the evening; their evening outing goes to a venue. */
  booked = false;
  /** Session 24, a night owl: stays up later and asks for a nightcap (`owlWish` until they have; `owlNow` while choosing). */
  owlWish = false;
  owlNow = false;
  /** Session 30: more requests still to come this part of the night (from the class's `extra` list), and choosing one. */
  again = 0;
  againNow = false;
  /**
   * Session 23, the ticket queue: where on the platform they are headed (`q0` the window, `q3` fourth in line,
   * `w1` the second place by the bench, `d` by the door with a ticket), whether they have got there, and the
   * order they arrived in (the queue keeps it).
   */
  spot: string | null = null;
  atSpot = false;
  order = 0;
  /** Just came out of the station house: walks in along the walkway first. */
  late = false;
  /**
   * Phase 2, on the platform: a bed of their class waits for them this stop (`eligible`, they must be aboard before
   * the bell), and a tidy room is free for them now (`ready`, else a broom over them while a room is made up). Game
   * time they began waiting, and `grumpy` once kept waiting past the station's patience: they board, but leave no tip.
   */
  eligible = false;
  /** Phase 3, the stop watchdog: this traveller waits for the next train (never counted as missed). */
  deferred = false;
  ready = false;
  platformSince = 0;
  grumpy = false;
  /** Phase 2: requests brought late this trip (each takes half a star off their review). */
  lateServed = 0;
  /** Phase 2: buys their ticket at the second gate (decided once they can buy; null until then). */
  gate: boolean | null = null;
  /** Phase 2's special stops: tips × this for their ride (Festival Day, the Harvest Fair), the VIP, the critic. */
  tipBoost = 1;
  /** Phase 4: heard the Kids' Play Car through the wall this ride (their tip is smaller once). */
  noiseHeard = false;
  /** Phase 4: boarded with a surfboard for a bag (a surfer, or anyone on the day of the Surf Contest). */
  boardBag = false;
  /** Phase 4, the Heatwave: boarded thirsty (their first request is a cold lemonade, wanted fast). */
  thirsty = false;
  /** Phase 4, the Honeymoon Suites: when their do-not-disturb sign comes down (0: not up), and whether it was hung. */
  dndUntil = 0;
  dndDone = false;
  vip = false;
  /** Gems v2: the VIP beat's VIP (a crown over them; a big tip if served well). */
  vipBeat = false;
  critic = false;
  criticTrip = false;
  /** Session 23: what they do while standing about, for how much longer, and when the next one comes. */
  idleAct: IdleAction = 'watch';
  idleLeft = 0;
  idleIn = 1 + Math.random() * 3;

  constructor(readonly archetype: ArchetypeDef, x: number, z: number, speed: number, variant: number, views: CharacterPool) {
    this.cls = archetype.cls;
    this.pos = { x, z };
    this.childPos = { x, z: z + 0.6 };
    this.mover = new Mover(this.pos, speed);
    const look = passengerLook(archetype, variant);
    const [short, tall] = CROWD.height;
    this.view = views.take(look, short + (tall - short) * Math.random());
    // The one who walks with them: a family's child, or (Phase 4) a honeymoon couple's other half, in a linen suit.
    const companion = companionLook(archetype);
    this.child = companion ? views.take(companion, archetype.accessory === 'child' ? 0.62 : 1.02) : null;
  }

  get inCabin(): boolean {
    return this.state === 'settling' || this.state === 'resting' || this.state === 'requesting';
  }

  get aboard(): boolean {
    return this.state !== 'platform' && this.state !== 'leaving' && this.state !== 'gone';
  }
}

/** A passenger's look: their type's colours and figure, varied by look number, in the route's dress (session 23). */
export function passengerLook(archetype: ArchetypeDef, variant: number): CharacterLook {
  const base: CharacterLook = {
    ...archetype.colors,
    ...archetype.figure,
    // Phase 4: a honeymoon bride carries a flower; her partner walks with her (the companion below).
    accessory: archetype.accessory === 'child' ? 'none' : archetype.accessory === 'partner' ? 'flower' : archetype.accessory,
    hat: archetype.hat ?? 'none',
    hatColor: archetype.hatColor,
  };
  return routeLook(guestLook(base, archetype, variant), archetype, variant);
}

/** Who walks with them: a family's child, or (Phase 4) a honeymoon couple's other half, in a linen suit. */
export function companionLook(archetype: ArchetypeDef): CharacterLook | null {
  if (archetype.accessory === 'child') return { body: '#F2C94C', accent: '#E26D8C', skin: archetype.colors.skin, hair: archetype.colors.hair, hat: 'none', outfit: 'dress', pants: '#E26D8C', hairStyle: 'bob', shoe: '#D64B6A' };
  if (archetype.accessory === 'partner') return { body: '#E9E1CF', accent: '#E8849A', skin: '#D49A6E', hair: '#2F2520', hat: 'none', outfit: 'jacket', pants: '#E2D7C1', hairStyle: 'side', shoe: '#7A5A3E', accessory: 'flower' };
  return null;
}

/**
 * Final audit (B03): every look this route's passengers can wear, built ahead of time one piece a frame, so a day
 * rider or a traveller arriving mid-stop never builds a figure on the spot.
 */
export function* warmPassengerLooks(): Generator<void, void> {
  for (const routeArchetype of ROUTE_ARCHETYPES) {
    if (routeArchetype.weight <= 0) continue;
    // The route's list holds copies (with its own weights); a guest is made from the original, whose place in
    // ARCHETYPES picks the look's skin and hair.
    const archetype = ARCHETYPES.find((x) => x.id === routeArchetype.id) ?? routeArchetype;
    for (let v = 0; v < CROWD.variants; v++) yield* warmLookSteps(passengerLook(archetype, v));
    const companion = companionLook(archetype);
    if (companion) yield* warmLookSteps(companion);
  }
}

/**
 * Guests: spawning (platform and the FTUE queue), the desk queue, check-in, requests, bathroom visits and
 * alighting. Everyone gets off at their stop (session 27); what they asked for and never got makes their tip smaller
 * and they leave with a frown. Nothing the player owns is ever taken.
 */
/** Zero clipping: how far a seated diner is drawn back from their table, and how far behind them their back reaches. */
const SEAT_BACK = 0.2;
/** Two guests sat back to back are drawn at least this far apart (metres), when seats lie within `SEAT_PAIR_SIDE` across. */
const SEAT_PAIR_GAP = 0.62;
const SEAT_PAIR_SIDE = 0.45;
/** Zero clipping: how far a child's body and arms reach from their middle. */
const CHILD_ROOM = 0.2;
/** Zero clipping: where a swimmer resting on a pool lounger lies from, past the lounger's middle (their feet). */
const POOL_REST_IN = 0.3;
const SEAT_BEHIND = 0.3;
/** A seated head's height over the seat. */
const SEAT_HEAD = 0.55;
/** How far either side of a seated head is checked for something tall. */
const SEAT_HEAD_SIDE = 0.2;

export class Guests {
  readonly list: Guest[] = [];
  /** Session 32: every guest's character comes from this pool and goes back to it. */
  readonly views = new CharacterPool(GUEST_POOL_WARM);
  /** Session 40: every check-in desk on the train, the lobby's first. */
  readonly desks: Desk[] = [{ carriage: 0, queue: [] }];
  private readonly tmp = new THREE.Vector3();
  private alightStagger = 0;
  private readonly bedsLeft = new Map<ClassId, number>();
  /**
   * The trip audit (session 22; the smoke run reads it): guests whose trip began, any who slept twice, any request
   * repeated or out of its part of the night or class.
   */
  readonly audit = { trips: 0, sleeps: 0, sleptTwice: 0, repeats: 0, misplaced: 0, requests: 0, overstayed: 0, unhappy: 0 };
  /** Arrival order on the platform (the queue keeps it). */
  private arrivals = 0;
  /** Guests created so far: their look variant turns over with it (no game randomness). */
  private looks = 0;

  constructor(private readonly w: World) {}

  /** The lobby desk's line (the first desk's). */
  get queue(): Guest[] {
    return this.desks[0].queue;
  }

  /** Session 40: a desk for every carriage whose floor plan has one (the second entrance joins with its carriage). */
  private syncDesks(): void {
    const map = this.w.map;
    const count = this.w.train.count;
    for (let i = 1; i < count; i++) {
      if (this.desks.some((d) => d.carriage === i)) continue;
      if (map.layoutOf(i)?.queue.length) this.desks.push({ carriage: i, queue: [] });
    }
  }

  /** The desk nearest the room a guest will get (the lobby's when no room is ready yet, or on a tie). */
  private deskFor(guest: Guest): Desk {
    if (this.desks.length === 1) return this.desks[0];
    const room = this.roomForGuest(guest) ?? this.w.train.freeCabin(guest.cls);
    if (!room) return this.desks[0];
    let best = this.desks[0];
    for (const d of this.desks) if (Math.abs(d.carriage - room.carriage) < Math.abs(best.carriage - room.carriage)) best = d;
    return best;
  }

  private deskDoor(desk: Desk): { inside: Vec2; outside: Vec2; insideNode: string; outsideNode: string } {
    const doors = this.w.map.doors();
    return doors.find((d) => d.carriage === desk.carriage) ?? doors[0];
  }

  private joinDesk(guest: Guest, desk: Desk): void {
    guest.desk = desk;
    guest.queuedAt = this.w.time;
    guest.queueSlot = desk.queue.length;
    guest.arrivedInQueue = false;
    desk.queue.push(guest);
  }

  /** From the lobby door along the platform to another desk's door (the platform's walkway, never through the train). */
  private platformTo(desk: Desk): Vec2[] {
    if (desk.carriage === 0) return [];
    const map = this.w.map;
    const from = map.doors()[0];
    const to = this.deskDoor(desk);
    return map.nav.findPath(from.outsideNode, to.outsideNode) ?? [];
  }

  /** Guests already aboard when a session starts (boarded at the previous station). */
  spawnStartingQueue(count: number): void {
    const slots = this.queueSlots(this.desks[0]);
    for (let i = 0; i < count; i++) {
      const guest = this.create(this.pickArchetype('basic', i === 0 ? 'backpacker' : i === 1 ? 'student' : undefined), slots[i].x, slots[i].z);
      guest.state = 'queue';
      guest.queueSlot = i;
      guest.arrivedInQueue = true;
      guest.desk = this.desks[0];
      guest.mover.facing = this.queueFacing(i, this.desks[0]);
      this.queue.push(guest);
    }
  }

  /**
   * Guests waiting on the platform, in platform-local coordinates, one class per spot (Station decides: the
   * classes the train sells, and now and then one it does not yet).
   */
  spawnPlatformGuests(spots: Vec2[], classes: ClassId[], archetypes: string[] = []): Guest[] {
    const created: Guest[] = [];
    spots.forEach((spot, i) => {
      const cls = classes[i] ?? 'basic';
      const guest = this.create(this.pickArchetype(cls, archetypes[i]), spot.x, spot.z);
      guest.cls = cls;
      guest.state = 'platform';
      guest.onPlatform = true;
      guest.order = this.arrivals++;
      guest.mover.facing = -Math.PI / 2 + (this.w.rng.next() - 0.5) * 0.8;
      // Bags join the flow from the second station (config: flow); they wait on the luggage barrow.
      guest.hasLuggage = this.w.flow.allows('luggage') && this.w.rng.chance(this.w.econ.guests.luggageChance);
      guest.boardBag = !!guest.archetype.surfboard;
      created.push(guest);
    });
    // Everyone straight to their place: the queue at the ticket stand, or the bench if there is no bed for them.
    this.arrangePlatform(true);
    return created;
  }

  /**
   * A traveller who arrives during the stop (session 23: the platform comes alive): out of the station house
   * doors, in through the gate and along the walkway to the end of the queue (or the bench). They carry their own
   * small bag.
   */
  spawnLatecomer(cls: ClassId, archetype?: string): Guest {
    const door = PLATFORM.houseDoor;
    const guest = this.create(this.pickArchetype(cls, archetype), door.x, door.z);
    guest.cls = cls;
    guest.state = 'platform';
    guest.onPlatform = true;
    guest.order = this.arrivals++;
    guest.late = true;
    guest.platformSince = this.w.time;
    guest.mover.facing = -Math.PI / 2;
    this.arrangePlatform(false);
    return guest;
  }

  /**
   * Session 40: a day rider walks out of the station house and aboard by themselves (a pass, no ticket at the stand,
   * no key at the desk), straight on to a venue.
   */
  spawnDayRider(cls: ClassId): Guest {
    const w = this.w;
    const start = PLATFORM.houseDoor;
    // Owner (25 Nov): some day riders are families out for the day, bound for the play car while it has a free corner.
    const play = w.venues.list.find((v) => VENUES[v.kind].families && v.freeSeat());
    const families = ROUTE_ARCHETYPES.filter((a) => a.accessory === 'child' && a.weight > 0);
    const family = play && families.length && w.rng.chance(DAY_RIDER_FAMILY) ? w.rng.pick(families).id : undefined;
    const guest = this.create(this.pickArchetype(cls, family), start.x, start.z);
    guest.cls = cls;
    guest.dayRider = true;
    guest.outside = true;
    guest.onPlatform = true;
    guest.paid = true;
    guest.boardStop = w.journey.stopSerial;
    guest.destinationStop = w.journey.stopSerial + 1;
    this.setState(guest, 'strolling');
    // In through the door nearest the venues (the second entrance on a long train), along the platform's walkway.
    const doors = w.map.doors();
    const venueZ = w.venues.list.length ? carriageOriginZ(w.rng.pick(w.venues.list).carriage) : 0;
    let door = doors[0];
    for (const d of doors) if (Math.abs(d.inside.z - venueZ) < Math.abs(door.inside.z - venueZ)) door = d;
    const walkway = [PLATFORM.entrance, ...[...PLATFORM.concourse].reverse()];
    const along = door !== doors[0] ? w.map.nav.findPath(doors[0].outsideNode, door.outsideNode) ?? [] : [];
    guest.mover.go([...walkway, doors[0].outside, ...along, door.outside, door.inside], () => this.stepAboard(guest));
    return guest;
  }

  /** Day riders aboard now (session 40). */
  dayRiders(): number {
    let n = 0;
    for (const g of this.list) if (g.dayRider && g.aboard) n++;
    return n;
  }

  private stepAboard(guest: Guest): void {
    guest.outside = false;
    guest.onPlatform = false;
    this.nextOuting(guest);
  }

  /**
   * A day rider between outings: off to a venue with a free seat (or now and then the washroom), else to a quiet spot
   * in a venue carriage to wait a few seconds and try again.
   */
  private nextOuting(guest: Guest): void {
    const w = this.w;
    const rules = w.econ.dayRiders;
    if (this.stopHasCome(guest)) return this.dayRiderOff(guest);
    guest.view.showBubble(null);
    const when = this.progressOf(guest) < 0.5 ? 'evening' : 'morning';
    const bathroomOpen = w.train.bathrooms.some((b) => b.unlocked);
    if (bathroomOpen && guest.washes < 1 && guest.visited.size > 0 && this.bathLoad() < ROUTINE_WASH_QUEUE && w.rng.chance(rules.washChance)) {
      this.startWash(guest);
      return;
    }
    // Owner (1 Dec: "until we click All aboard… they just stand there"): day riders board at stations, and the venues
    // used to be closed to them until the train moved, so they stood about for the whole stop. Now they go straight in.
    if (w.venues.tryOuting(guest, when)) return;
    const spot = this.loungeSpot(guest);
    this.setState(guest, 'strolling');
    const from = w.map.nearestNode(guest.pos.x, guest.pos.z);
    const path = from && spot ? w.map.nav.findPath(from, spot) : null;
    const end = (): void => {
      this.setState(guest, 'lounging');
      guest.loungeUntil = w.time + w.rng.range(rules.loungeSeconds[0], rules.loungeSeconds[1]);
    };
    if (path && path.length) guest.mover.go(path, end);
    else end();
  }

  /** A nav node to stand at in a venue carriage (the one they are in if it is a venue), a little apart from others. */
  private loungeSpot(guest: Guest): string | null {
    const w = this.w;
    const venues = w.venues.list;
    if (venues.length === 0) return null;
    const here = Math.floor(guest.pos.z / CARRIAGE_PITCH);
    const venue = venues.find((v) => v.carriage === here) ?? w.rng.pick(venues);
    const prefix = `c${venue.carriage}:`;
    const nodes: string[] = [];
    for (const id of w.map.nav.ids()) if (id.startsWith(prefix) && !id.includes('door')) nodes.push(id);
    return nodes.length ? w.rng.pick(nodes) : null;
  }

  /** A day rider's stop: off from wherever they are, through the door and away along the walkway. */
  private dayRiderOff(guest: Guest): void {
    const w = this.w;
    this.setState(guest, 'alighting');
    this.review(guest);
    if (guest.unmet > 0) {
      this.audit.unhappy++;
      guest.view.showMood('angry');
      w.feedback.onUnhappyAlight(guest);
    } else {
      guest.view.act('wave', 1.2);
      guest.view.showBubble(null);
    }
    const from = w.map.nearestNode(guest.pos.x, guest.pos.z);
    guest.mover.go(this.exitRoute(guest, from), () => this.finishAlighting(guest, false));
  }

  /**
   * Off the train (session 40): out through the nearest door (the second entrance on a long train), then along the
   * platform's walkway, clear of the ticket queue, to the station house.
   */
  private exitRoute(guest: Guest, from: string | null): Vec2[] {
    const map = this.w.map;
    const doors = map.doors();
    let door = doors[0];
    for (const d of doors) if (Math.abs(d.inside.z - guest.pos.z) < Math.abs(door.inside.z - guest.pos.z)) door = d;
    const inside = from ? map.nav.findPath(from, door.outsideNode) : null;
    const along = door !== doors[0] ? map.nav.findPath(door.outsideNode, doors[0].outsideNode) ?? [] : [];
    return [...(inside ?? [door.inside, door.outside]), ...along, ...PLATFORM.concourse, PLATFORM.entrance, PLATFORM.houseDoor];
  }

  /** Session 29: the station bell rings and everyone waiting on the platform looks up (visual only). */
  lookUp(): void {
    for (const g of this.list) if (g.onPlatform) g.view.act('look', 0.9);
  }

  /**
   * Where everyone on the platform stands (session 23): travellers with a bed this stop queue at the ticket stand
   * in the order they arrived, the rest wait by the bench with a "no room" sign; when a bed opens they walk over and
   * join the queue's end, and the queue moves up as each ticket is sold. `snap` puts them there at once.
   */
  arrangePlatform(snap: boolean): void {
    const w = this.w;
    const j = w.journey;
    const serial = j.phase === 'stationStop' ? j.stopSerial : j.stopSerial + 1;
    const prologue = w.station.prologue;
    const waiting = this.list.filter((g) => g.state === 'platform' && !g.paid);
    waiting.sort((a, b) => a.order - b.order);
    this.bedsLeft.clear();
    this.readyLeft.clear();
    this.possibleLeft.clear();
    // Phase 2: a traveller buys their ticket only once a tidy room of their class is free (rooms the guests getting
    // off here leave behind are made up first); until then a broom over them says what they are waiting for.
    const tidyFirst = j.heldStops && !prologue && j.phase === 'stationStop';
    // Phase 3 (owner: "no stop should run past ~3 minutes"): after `boardInsideAfterSeconds` of a stop, travellers
    // whose room is still being made up buy their ticket anyway and wait at the desk inside for their key, so a big
    // wave of guests getting off never holds the bell by tidying alone.
    const boardInside = tidyFirst && j.stopTime >= w.econ.station.boardInsideAfterSeconds;
    for (const guest of waiting) {
      let eligible = prologue;
      if (!prologue && !guest.deferred) {
        if (!this.bedsLeft.has(guest.cls)) this.bedsLeft.set(guest.cls, this.bedsFree(serial, guest.cls));
        const beds = this.bedsLeft.get(guest.cls) ?? 0;
        eligible = beds > 0;
        if (eligible) this.bedsLeft.set(guest.cls, beds - 1);
        // A safety net for held stops (Phase 3): only a room that can be made up this stop holds the train, never
        // one whose guest rides on, whatever the count above says, so a stop can never wait for ever.
        if (eligible && tidyFirst) {
          if (!this.possibleLeft.has(guest.cls)) this.possibleLeft.set(guest.cls, this.roomsThisStop(serial, guest.cls));
          const possible = this.possibleLeft.get(guest.cls) ?? 0;
          eligible = possible > 0;
          if (eligible) this.possibleLeft.set(guest.cls, possible - 1);
        }
      }
      let ready = eligible;
      if (eligible && tidyFirst && !boardInside) {
        if (!this.readyLeft.has(guest.cls)) this.readyLeft.set(guest.cls, this.readyRooms(guest.cls));
        const rooms = this.readyLeft.get(guest.cls) ?? 0;
        ready = rooms > 0;
        if (ready) this.readyLeft.set(guest.cls, rooms - 1);
      }
      guest.eligible = eligible;
      guest.ready = ready;
    }
    // The queue: those who can buy now first (in the order they came), then those waiting for a tidy room; anyone
    // with no bed this time waits by the bench.
    const order = [...waiting.filter((g) => g.ready), ...waiting.filter((g) => g.eligible && !g.ready), ...waiting.filter((g) => !g.eligible)];
    let q = 0;
    let k = 0;
    // Phase 2, the second gate: travellers whose room is toward the back buy their ticket at its window instead (its
    // clerk sells them), and board through the second entrance.
    const gate = w.station.gateOpen();
    let g = 0;
    if (gate) this.syncDesks();
    for (const guest of order) {
      // Decided once, the moment they can buy (so nobody walks back and forth as rooms come free).
      if (gate && guest.ready && guest.gate === null) guest.gate = this.deskFor(guest) !== this.desks[0];
      if (gate && guest.ready && guest.gate) {
        if (guest.grumpy) guest.view.showMood('angry', 'ticket');
        else guest.view.showBubble('ticket', guest.cls, 1.85);
        const key = `g${g++}`;
        if (key !== guest.spot) this.sendToSpot(guest, key, snap);
        continue;
      }
      // A ticket in their class's colour, a broom (a room is being made up), or a "no room" sign: not this time.
      if (guest.grumpy && guest.eligible) guest.view.showMood('angry', guest.ready ? 'ticket' : 'broom');
      else if (guest.ready) guest.view.showBubble('ticket', guest.cls, 1.85);
      else if (guest.eligible) guest.view.showMood('wait', 'broom');
      else guest.view.showMood('wait', 'noroom');
      const key = guest.eligible && q < QUEUE_SPOTS ? `q${q++}` : `w${k++}`;
      if (key !== guest.spot) this.sendToSpot(guest, key, snap);
    }
  }

  /** Phase 2: tidy, empty rooms of a class not yet promised to a guest who has bought a ticket and has no key yet. */
  private readyRooms(cls: ClassId): number {
    let rooms = 0;
    for (const c of this.w.train.cabins) if (c.isFree && this.w.train.cabinClass(c) === cls) rooms++;
    for (const g of this.list) if (g.paid && !g.dayRider && !g.cabin && g.cls === cls && g.state !== 'leaving' && g.state !== 'gone') rooms--;
    return Math.max(0, rooms);
  }
  private readonly readyLeft = new Map<ClassId, number>();
  private readonly possibleLeft = new Map<ClassId, number>();

  /**
   * Rooms of a class that can take a traveller before this stop ends: empty ones (tidy or not) and ones whose guest
   * gets off here, less those already sold to a ticketed traveller still on their way to them.
   */
  private roomsThisStop(serial: number, cls: ClassId): number {
    const train = this.w.train;
    let rooms = 0;
    for (const c of train.cabins) {
      if (!c.unlocked || train.cabinClass(c) !== cls) continue;
      if (!c.guest || c.guest.destinationStop <= serial) rooms++;
    }
    for (const g of this.list) if (g.paid && !g.dayRider && !g.cabin && g.cls === cls && g.state !== 'leaving' && g.state !== 'gone') rooms--;
    return Math.max(0, rooms);
  }

  /**
   * Phase 2: travellers the train is waiting for before the bell: anyone with a bed this stop not yet sold a
   * ticket, and anyone with a ticket still outside on the platform.
   */
  waitingCount(): number {
    let n = 0;
    for (const g of this.list) {
      if (g.state === 'platform' && (g.paid || g.eligible)) n++;
      else if (g.state === 'boarding' && g.pos.x > HALF_WIDTH - 0.2) n++;
    }
    return n;
  }

  /** Phase 2, the second gate's clerk: sells the ticket of whoever is at its window, one every so often. */
  private gateTimer = 0;
  private gateSales(dt: number): void {
    const w = this.w;
    if (!w.station.gateOpen()) return;
    const guest = this.list.find((g) => g.state === 'platform' && !g.paid && g.ready && g.spot === 'g0' && g.atSpot);
    if (!guest) {
      this.gateTimer = 0;
      return;
    }
    this.gateTimer += dt;
    if (this.gateTimer < w.econ.zones.boardIntervalSeconds * GATE_SALE_SLOWER * (w.stationPerks().fastTickets ? 0.5 : 1)) return;
    this.gateTimer = 0;
    const room = w.train.freeCabin(guest.cls) ?? w.train.cabins.find((c) => w.train.cabinClass(c) === guest.cls) ?? w.train.cabins[0];
    if (!room) return;
    this.sellTicket(guest, room, false, true);
    w.station.view.clerkStamp();
    guest.paid = true;
    guest.spot = null;
    this.boardPaid(guest);
    this.arrangePlatform(false);
  }

  /** Phase 2: a traveller with a bed is waiting on the platform for a room to be made up. */
  waitingForRoom(): boolean {
    return this.list.some((g) => g.state === 'platform' && !g.paid && g.eligible && !g.ready);
  }

  /** Someone with a ticket or a pass still walking in along the platform (the doors wait for them). */
  walkingIn(): boolean {
    for (const g of this.list) {
      if ((g.state === 'boarding' || (g.dayRider && g.outside)) && g.pos.x > HALF_WIDTH - 0.2) return true;
    }
    return false;
  }

  /**
   * Phase 2, patience: a traveller with a bed kept waiting on the platform past the station's patience turns grumpy
   * (a cross face, a grumble). They still board, but leave no tip at their stop.
   */
  private platformPatience(): void {
    const w = this.w;
    const j = w.journey;
    if (!j.heldStops || j.phase !== 'stationStop' || w.station.prologue || w.coach?.tutorial) return;
    // Session 55: the Waiting Benches let travellers wait longer before they turn grumpy.
    const limit = w.econ.station.patienceSeconds * w.stationPerks().patience;
    for (const g of this.list) {
      if (g.state !== 'platform' || g.paid || !g.eligible || g.grumpy) continue;
      if (w.time - g.platformSince < limit) continue;
      g.grumpy = true;
      w.station.grumpyThisStop++;
      g.view.act('stomp', 0.6);
      w.audio.play('grumble', { volume: 0.5 });
      w.ui.floatIcon('angry', g.pos.x, FLOOR_Y + 2.3, g.pos.z + w.station.platformOffset, 'miss');
    }
  }

  private spotPosition(key: string): Vec2 {
    const i = Number(key.slice(1));
    if (key[0] === 'g') return gateQueueSpot(i, this.w.station.gateZ() ?? 0);
    return key[0] === 'q' ? queueSpot(i) : waitingSpot(i);
  }

  /** Each place in the queue faces the one ahead of it (the window faces the counter); the bench faces the train. */
  private spotFacing(key: string): number {
    if (key[0] === 'w') return -Math.PI / 2 + (Number(key.slice(1)) % 3 - 1) * 0.35;
    if (key[0] === 'g') return Number(key.slice(1)) === 0 ? Math.PI / 2 : 0;
    const i = Number(key.slice(1));
    if (i === 0) return Math.PI / 2;
    const here = queueSpot(i);
    const ahead = queueSpot(i - 1);
    return Math.atan2(ahead.x - here.x, ahead.z - here.z);
  }

  private sendToSpot(guest: Guest, key: string, snap: boolean): void {
    const target = this.spotPosition(key);
    guest.spot = key;
    guest.atSpot = false;
    const arrive = (): void => {
      guest.atSpot = true;
      guest.stateTime = 0;
      guest.mover.facing = this.spotFacing(key);
    };
    if (snap) {
      guest.mover.stop();
      guest.pos.x = target.x;
      guest.pos.z = target.z;
      arrive();
      return;
    }
    // Out of the station house they come along the walkway first, then over to their place.
    const route = guest.late ? [PLATFORM.entrance, PLATFORM.concourse[2], target] : [target];
    guest.late = false;
    guest.mover.go(route, arrive);
  }

  platformGuests(): Guest[] {
    return this.list.filter((g) => g.state === 'platform');
  }

  /**
   * Beds not spoken for at this stop: open cabins minus everyone aboard who is not getting off here. Only
   * that many can board; the rest wait for the next train (the clearest sign you need more cabins).
   */
  bedsFree(stopSerial = this.w.journey.stopSerial, cls?: ClassId): number {
    return Math.max(0, this.w.train.openCabinCount(cls) - this.stayingPast(stopSerial, cls));
  }

  /** The traveller at the ticket stand's window, if they have reached it (and the platform is alongside). */
  private atWindow(): Guest | null {
    if (this.w.journey.phase !== 'stationStop') return null;
    return this.list.find((g) => g.state === 'platform' && !g.paid && g.ready && g.spot === 'q0' && g.atSpot) ?? null;
  }

  /**
   * Someone stands at the ticket window ready to pay (session 32: the stand's ring fills only then; it used to fill
   * while the first traveller was still walking up, fail, and start again, a ring going round and round).
   */
  windowReady(): boolean {
    return this.atWindow() !== null;
  }

  /** Someone is queueing for a ticket (the window's pad lights up as they step up to it). */
  canBoard(): boolean {
    if (this.w.journey.phase !== 'stationStop') return false;
    return this.list.some((g) => g.state === 'platform' && !g.paid && g.ready && g.spot === 'q0');
  }

  /** Someone on the platform has a bed of their class this stop (they are in the ticket queue). */
  hasBoarder(): boolean {
    return this.list.some((g) => g.state === 'platform' && !g.paid && g.ready && g.spot !== null && g.spot[0] === 'q');
  }

  /**
   * The ticket stand (session 22; session 23: a queue at its window): the traveller at the window pays their fare
   * and walks back along the platform to the door and on to their room (in the opening, while the carriage is still
   * covered, they wait by its door with their ticket). The queue moves up behind them.
   */
  boardNext(byPlayer = false): Guest | null {
    const w = this.w;
    const guest = this.atWindow();
    if (!guest) return null;
    // The fare is that of a room of their class (theirs once one is ready).
    const room = w.train.freeCabin(guest.cls) ?? w.train.cabins.find((c) => w.train.cabinClass(c) === guest.cls) ?? w.train.cabins[0];
    if (!room) return null;
    this.sellTicket(guest, room, byPlayer);
    guest.paid = true;
    guest.spot = null;
    this.boardPaid(guest);
    this.arrangePlatform(false);
    return guest;
  }

  /**
   * Session 69: a Millbrook traveller who had bought their ticket before a relaunch comes back holding it: no fare is
   * taken again, they go straight to the door (or aboard once the carriage is open).
   */
  holdTicket(guest: Guest): void {
    guest.paid = true;
    guest.spot = null;
    this.boardPaid(guest);
    this.arrangePlatform(false);
  }

  /**
   * A paid traveller boards: in through the door to the reception desk's line, where they are handed the key to a
   * room of their class (session 24: the ticket stand sells the fare, the desk checks them in). While the opening's
   * carriage is still covered they wait by its door.
   */
  private boardPaid(guest: Guest): void {
    const w = this.w;
    // While the opening's carriage is covered, and while it comes open (the doors open last), they wait by its door.
    if (w.train.covered || w.reveal?.busy) {
      if (guest.spot === 'd') return;
      const waiting = this.list.filter((g) => g.state === 'platform' && g.paid && g.spot === 'd').length;
      const spot = PLATFORM.doorWait[waiting % PLATFORM.doorWait.length];
      guest.spot = 'd';
      guest.atSpot = false;
      guest.mover.go([PLATFORM.toDoor, spot], () => {
        guest.atSpot = true;
        guest.mover.facing = -Math.PI / 2;
      });
      return;
    }
    if (!w.journey.doorsOpen) return;
    this.syncDesks();
    const desk = this.deskFor(guest);
    const door = this.deskDoor(desk);
    const lobbyDoor = w.map.doors()[0];
    guest.onPlatform = false;
    guest.spot = null;
    guest.view.showBubble(null);
    guest.state = 'boarding';
    guest.stateTime = 0;
    this.joinDesk(guest, desk);
    // Session 40: a guest whose room is toward the back walks along the platform to the second entrance (Phase 2: from
    // the second gate it is right there).
    const atGate = desk.carriage !== 0 && Math.abs(guest.pos.z - door.outside.z) < 8;
    const along = desk.carriage === 0 || atGate ? [] : [lobbyDoor.outside, ...this.platformTo(desk)];
    guest.mover.go([...(atGate ? [] : this.toTheDoor(guest)), ...along, door.outside, door.inside, this.slotPosition(guest.queueSlot, desk)], () => this.arriveInQueue(guest));
  }

  /** From the ticket queue's side of the platform, back along the edge toward the door. */
  private toTheDoor(guest: Guest): Vec2[] {
    return guest.pos.z < PLATFORM.toDoor.z - 0.3 ? [PLATFORM.toDoor] : [];
  }

  /**
   * What a traveller's ticket would have cost (session 24: shown on the result card when they miss the train,
   * never taken): a free room of their class if there is one, else their class's own fare.
   */
  estimatedFare(guest: Guest): number {
    const w = this.w;
    const room = w.train.freeCabin(guest.cls);
    const multiplier = room ? w.train.fareMultiplier(room) : CLASS_BY_ID[guest.cls].fare;
    return Math.round(w.econ.money.baseFare * multiplier * guest.archetype.fareMultiplier * w.fareMultiplier());
  }

  /** The fare, paid at the booth: cash on the booth's pile, the bell, a little bounce. */
  private sellTicket(guest: Guest, cabin: Cabin, byPlayer: boolean, direct = false): void {
    const w = this.w;
    const money = w.econ.money;
    const doubled = w.data.monetization.doubleFaresStop !== null && w.data.monetization.doubleFaresStop >= w.journey.stopSerial;
    const special = w.stationEvents.fareScale(guest);
    const fare = Math.round(money.baseFare * w.train.fareMultiplier(cabin) * guest.archetype.fareMultiplier * w.fareMultiplier() * (doubled ? 2 : 1) * special);
    // The second gate's clerk banks the fare straight away (Phase 2); the stand's pile up beside it.
    if (direct) w.cash.payDirect(fare, guest.pos.x, guest.pos.z + w.station.platformOffset, 'pile:booth');
    else {
      w.cash.add('booth', fare, this.tmp.set(guest.pos.x, FLOOR_Y + 1, guest.pos.z + w.station.platformOffset));
      w.audio.play('clink');
      w.ui.floatText(`+${fare}`, guest.pos.x, FLOOR_Y + 1.9, guest.pos.z + w.station.platformOffset, 'cash');
    }
    w.haptics.light();
    guest.view.bounce(0.7);
    guest.view.act('wave', 0.8);
    w.events.emit('guest.boarded', { byPlayer });
    w.events.emit('guest.checkedIn', { fare, x: guest.pos.x, z: guest.pos.z, byPlayer });
    w.feedback.onCheckIn(guest);
  }

  /** The guest waiting at a desk (any desk when none is named), if one has reached it. */
  deskGuest(desk?: Desk): Guest | null {
    const d = desk ?? this.desks.find((x) => this.hasGuestAtDesk(x));
    return d && this.hasGuestAtDesk(d) ? d.queue[0] : null;
  }

  /** Someone is at the desk (any desk when none is named) and a clean cabin of their class (or someone else's in the line) is ready. */
  deskReady(desk?: Desk): boolean {
    if (!desk) return this.desks.some((d) => this.deskReady(d));
    if (!this.hasGuestAtDesk(desk)) return false;
    return desk.queue.some((g) => g.arrivedInQueue && g.state === 'queue' && this.roomForGuest(g) !== null);
  }

  /** The desks where someone is ready to be checked in. */
  readyDesks(): Desk[] {
    return this.desks.filter((d) => this.deskReady(d));
  }

  hasGuestAtDesk(desk?: Desk): boolean {
    if (!desk) return this.desks.some((d) => this.hasGuestAtDesk(d));
    const first = desk.queue[0];
    return !!first && first.arrivedInQueue && first.state === 'queue';
  }

  /** The desk in this carriage, if it has one (session 40). */
  deskIn(carriage: number): Desk | null {
    this.syncDesks();
    return this.desks.find((d) => d.carriage === carriage) ?? null;
  }

  /** A room for a guest in the desk's line: their class (or the nearest above), or any free one once they have waited long. */
  private roomForGuest(guest: Guest): Cabin | null {
    return this.w.train.roomFor(guest.cls, this.w.time - guest.queuedAt > this.w.econ.desk.anyRoomAfterSeconds, PARTY_ARCHETYPES.has(guest.archetype.id) ? guest.archetype.id : null);
  }

  /** Desk zone: hand the first guest the key to a clean cabin of their class, if there is one. */
  deskStay(zone: Zone, actor: Actor, dt: number, desk: Desk = this.desks[0]): boolean {
    this.callForward(desk);
    const guest = desk.queue[0];
    if (!guest || !this.hasGuestAtDesk(desk)) return false;
    const cabin = this.roomForGuest(guest);
    if (!cabin) {
      zone.progress = 0;
      return false;
    }
    zone.progress += (dt / this.w.econ.zones.checkInSeconds) * actor.workMultiplier;
    // Whoever is behind the desk stamps the ticket.
    actor.view.act('stamp');
    if (zone.progress < 1) return true;
    zone.progress = 0;
    this.checkIn(guest, cabin, actor);
    return true;
  }

  /**
   * If the guest at the front has no clean cabin of their class yet but someone behind them does, that guest
   * is called forward ("Business class, this way!") so one class never holds up another.
   */
  private callForward(desk: Desk): void {
    const q = desk.queue;
    const head = q[0];
    if (!head || !head.arrivedInQueue || head.state !== 'queue' || this.roomForGuest(head)) return;
    const i = q.findIndex((g) => g.arrivedInQueue && g.state === 'queue' && this.roomForGuest(g) !== null);
    if (i <= 0) return;
    const [next] = q.splice(i, 1);
    q.unshift(next);
    this.reflowQueue(desk);
  }

  requestFor(cabin: Cabin): ServiceNeed | null {
    const guest = cabin.guest;
    if (!guest || guest.state !== 'requesting' || !guest.request || guest.request === 'bathroom') return null;
    return guest.request;
  }

  /** Cabin zone: hand the requested item over (or turn the bed down) for a tip and a star. */
  deliverStay(cabin: Cabin, zone: Zone, actor: Actor, dt: number): boolean {
    const need = this.requestFor(cabin);
    if (!need) return false;
    if (isDwellNeed(need)) {
      // Turning the bed down (folding the cover back, a chocolate on the pillow): a moment at the room, nothing to carry.
      zone.progress += (dt / this.w.econ.classes.turndownSeconds) * actor.workMultiplier;
      actor.view.act('hug');
      if (zone.progress < 1) return true;
      zone.progress = 0;
      const guest = cabin.guest!;
      guest.request = null;
      this.w.audio.play('done');
      this.fulfil(guest, need, actor.isPlayer);
      return true;
    }
    const item = need;
    if (!actor.stack.has(item)) return false;
    zone.timer += dt * actor.workMultiplier;
    if (zone.timer < this.w.econ.zones.dropIntervalSeconds) return true;
    zone.timer = 0;
    const guest = cabin.guest!;
    guest.request = null;
    const head = (): THREE.Vector3 => this.tmp.set(guest.pos.x, FLOOR_Y + 1.0, guest.pos.z);
    actor.stack.remove(item, head, () => this.fulfil(guest, item, actor.isPlayer));
    this.w.audio.play('drop');
    this.w.events.emit('item.dropped', { item, byPlayer: actor.isPlayer });
    return true;
  }

  /** Guests needing something, for staff and the guidance arrow. */
  openRequests(): Guest[] {
    return this.list.filter((g) => g.state === 'requesting' && g.request !== null && g.request !== 'bathroom');
  }

  /** Every guest whose stop this is gets up and heads for the door (staggered so they don't overlap). */
  onStationStop(stopSerial: number): void {
    this.alightStagger = 0;
    for (const g of this.list) if (g.state === 'platform') g.platformSince = this.w.time;
    for (const guest of this.list) {
      if (guest.destinationStop <= stopSerial && guest.cabin && (guest.inCabin || guest.state === 'toCabin')) {
        this.w.tweens.delay(this.alightStagger, () => this.startAlighting(guest));
        this.alightStagger += 0.45;
      }
    }
  }

  /**
   * Phase 3, the stop watchdog (`Station.updateWatchdog`): settles whatever travellers still hold the bell after a long
   * time with no progress. Travellers with no room they can take wait for the next train (not missed); anyone with a
   * ticket, or a day rider, still outside steps aboard as the doors would put them. Returns what was settled.
   */
  watchdogRelease(): string[] {
    const reasons = new Set<string>();
    const door = this.w.map.doors()[0];
    for (const guest of [...this.list]) {
      if (guest.state === 'platform' && !guest.paid && guest.eligible) {
        guest.deferred = true;
        reasons.add('travellers');
      } else if (guest.state === 'platform' && guest.paid) {
        guest.onPlatform = false;
        guest.state = 'boarding';
        this.joinDesk(guest, this.deskFor(guest));
        const inside = this.deskDoor(guest.desk ?? this.desks[0]).inside;
        guest.pos.x = inside.x;
        guest.pos.z = inside.z;
        guest.mover.go([this.slotPosition(guest.queueSlot, guest.desk ?? this.desks[0])], () => this.arriveInQueue(guest));
        reasons.add('boarders');
      } else if (guest.state === 'boarding' && guest.pos.x > HALF_WIDTH - 0.2) {
        const desk = guest.desk ?? this.desks[0];
        const inside = this.deskDoor(desk).inside;
        guest.pos.x = inside.x;
        guest.pos.z = inside.z;
        guest.mover.go([this.slotPosition(guest.queueSlot, desk)], () => this.arriveInQueue(guest));
        reasons.add('boarders');
      } else if (guest.dayRider && guest.outside && guest.state === 'strolling' && door) {
        guest.mover.stop();
        guest.pos.x = door.inside.x;
        guest.pos.z = door.inside.z;
        this.stepAboard(guest);
        reasons.add('dayRiders');
      }
    }
    if (reasons.has('travellers')) this.arrangePlatform(false);
    return [...reasons];
  }

  /** Doors are closing: nobody is left half-way through a door. */
  onDoorsClosing(): void {
    const door = this.w.map.doors()[0];
    this.syncDesks();
    // The audit (session 27): nobody whose stop it was is still aboard, whatever they were doing.
    for (const guest of this.list) {
      if ((guest.cabin || guest.dayRider) && guest.destinationStop <= this.w.journey.stopSerial && guest.state !== 'alighting' && guest.state !== 'leaving' && guest.state !== 'gone') {
        this.audit.overstayed++;
        log.warn('Trip', `guest ${guest.id} (${guest.archetype.id}) still aboard past their stop, ${guest.state}`);
      }
    }
    // Nobody who has paid is left behind: anyone with a ticket still on the platform steps aboard to wait.
    for (const guest of [...this.list]) {
      if (guest.state !== 'platform' || !guest.paid) continue;
      guest.onPlatform = false;
      guest.state = 'boarding';
      this.joinDesk(guest, this.deskFor(guest));
    }
    for (const guest of this.list) {
      if (guest.dayRider && guest.outside && guest.state === 'strolling') {
        // A day rider still on the walkway steps aboard as the doors close (never left on a moving platform).
        guest.mover.stop();
        guest.pos.x = door.inside.x;
        guest.pos.z = door.inside.z;
        this.stepAboard(guest);
      } else if (guest.state === 'boarding') {
        const desk = guest.desk ?? this.desks[0];
        const inside = this.deskDoor(desk).inside;
        guest.pos.x = inside.x;
        guest.pos.z = inside.z;
        guest.mover.go([this.slotPosition(guest.queueSlot, desk)], () => this.arriveInQueue(guest));
      } else if (guest.state === 'alighting') {
        guest.mover.stop();
        this.finishAlighting(guest, true);
      }
    }
  }

  /** The platform has gone: anyone still standing on it waits for the next train. */
  /**
   * Fix list 4.1 (owner: "missed passengers should leave angry… their fare is lost"): a traveller who had a bed but
   * was never sold a ticket goes red in the face and stomps off along the platform to the station house. They never
   * come back for a later train.
   */
  stormOff(guest: Guest, delay: number): void {
    const w = this.w;
    if (guest.state !== 'platform') return;
    guest.paid = false;
    this.setState(guest, 'leaving');
    // Session 32: no angry exits during the first-passengers tutorial (they simply walk home).
    const calm = this.w.coach?.tutorial ?? false;
    guest.storming = !calm;
    guest.view.showMood(calm ? null : 'angry');
    guest.mover.stop();
    w.tweens.delay(delay, () => {
      if (guest.state !== 'leaving') return;
      w.particles.emit('dust', guest.pos.x, FLOOR_Y + 0.2, guest.pos.z + w.station.platformOffset, 6, 0.25);
      guest.mover.go([...PLATFORM.concourse, PLATFORM.entrance, PLATFORM.houseDoor]);
    });
  }

  /** Places taken on the luggage racks: every stored bag belongs to someone still here. */
  bagsStored(): number {
    let n = 0;
    for (const g of this.list) n += g.bagStored;
    return n;
  }

  /**
   * A bag went onto a rack: it is the bag of someone with luggage whose bag is not stored yet, a guest aboard first,
   * then one with a ticket, then anyone waiting on the platform (whose bag leaves with them if they never board).
   */
  storeBag(places: number): void {
    let owner: Guest | null = null;
    let best = 9;
    for (const g of this.list) {
      if (g.bagStored || !g.hasLuggage || g.dayRider || g.state === 'gone' || g.state === 'leaving' || g.state === 'alighting') continue;
      const rank = (g.aboard ? 0 : g.paid ? 1 : 2) + ((g.boardBag ? 2 : 1) === places ? 0 : 3);
      if (rank < best) { best = rank; owner = g; }
    }
    if (owner) owner.bagStored = places;
  }

  removePlatformGuests(): number {
    let removed = 0;
    for (const guest of [...this.list]) {
      if (guest.state === 'platform' || guest.state === 'leaving') {
        this.destroy(guest);
        removed++;
      }
    }
    return removed;
  }

  update(dt: number): void {
    const w = this.w;
    const platformOffset = w.station.platformOffset;
    // Everyone on the platform is in their place: the ticket queue (a ticket in their class's colour) or the
    // bench (a "no room" sign: no bed for them this time). Paid travellers board once the train is open.
    if (this.list.some((g) => g.state === 'platform')) {
      this.arrangePlatform(false);
      this.platformPatience();
      this.gateSales(dt);
    }
    for (const guest of this.list) {
      if (guest.state !== 'platform' || !guest.paid) continue;
      guest.view.showMood('love', 'ticket');
      this.boardPaid(guest);
    }
    const pace = this.walkScale();
    for (const guest of [...this.list]) {
      guest.stateTime += dt;
      guest.mover.speed = this.w.econ.guests.walkSpeed * guest.archetype.speedMultiplier * pace;
      guest.mover.update(dt);
      guest.stillFor = guest.mover.isMoving ? 0 : guest.stillFor + dt;
      if (guest.stillFor > LOST_WALK_SECONDS) this.recoverWalk(guest);
      this.think(guest, dt);
      if (guest.state === 'gone') continue;

      const y = FLOOR_Y;
      const z = guest.pos.z + (guest.onPlatform ? platformOffset : 0);
      guest.view.leans = guest.aboard;
      if (guest.child) guest.child.leans = guest.aboard;
      if (guest.state === 'resting' && guest.cabin) {
        guest.view.setPose('sleep', w.train.views[guest.cabin.carriage]?.blanketColor);
        guest.view.setPosition(guest.cabin.sleepPose.x, y + BED_TOP, guest.cabin.sleepPose.z);
        guest.view.setFacing(0);
      } else if (guest.outing?.seated && (guest.state === 'seated' || guest.state === 'consuming')) {
        // Sat at a venue's table, stool or dome seat.
        const seat = guest.outing.seat;
        const rest = seat.stage === 'towel' ? seat.layout.rest : undefined;
        if (seat.layout.lounge) {
          // The Riviera's Beach Lounge: stretched out on a sun lounger, hands behind the head, looking out to sea.
          guest.view.setPose('lounge');
          guest.view.setPosition(seat.sit.x, y + seat.layout.top, seat.sit.z);
          guest.view.setFacing(seat.layout.facing);
        } else if (seat.layout.lie) {
          // Phase 4, the spa: lying on the massage table under a white towel.
          guest.view.setPose('sleep', '#F8F4EC');
          guest.view.setPosition(seat.sit.x, y + seat.layout.top, seat.sit.z - 0.55);
          guest.view.setFacing(0);
        } else if (rest) {
          // Phase 4, the pool: out of the water, stretched out on their lounger waiting for a towel.
          guest.view.setPose('sleep', '#F2C94C');
          // Zero clipping (drawing only): lying on the lounger itself, feet toward the wall (the figure lies from its
          // feet; drawn from the lounger's middle it lay on the deck with its head over the pool's coping).
          guest.view.setPosition(rest.x + POOL_REST_IN, y + 0.36, guest.pos.z);
          guest.view.setFacing(Math.PI / 2);
        } else if (guest.outing.venue.kind === 'pool') {
          // Phase 4: swimming, up to the shoulders in the water, bobbing.
          guest.view.setPose('sit');
          guest.view.setPosition(seat.sit.x, y - 0.12 + Math.sin(w.time * 2.2 + seat.sit.z) * 0.035, seat.sit.z);
          guest.view.setFacing(seat.layout.facing + Math.sin(w.time * 0.7 + seat.sit.z) * 0.4);
        } else {
          guest.view.setPose('sit');
          // Zero clipping (drawing only): sat back from the table or the bar a little, so hands resting on it stay on
          // its top (they reached into it), never back into a wall behind the seat.
          const f = seat.layout.facing, fx = Math.sin(f), fz = Math.cos(f);
          let back = SEAT_BACK;
          // Clear of walls, and of anything at head height behind (a tall plant; the chair itself is lower).
          const headY = y + seat.layout.top + SEAT_HEAD;
          const clear = (d: number): boolean => {
            if (!w.map.walk.clearOfWalls(seat.sit.x - fx * d, seat.sit.z - fz * d, 0.02)) return false;
            // Behind and to either side of the head (a plant stands beside the chair as often as behind it).
            for (const side of [-SEAT_HEAD_SIDE, 0, SEAT_HEAD_SIDE]) {
              if (!Number.isNaN(w.solids.topAt(seat.sit.x - fx * d + fz * side, headY, seat.sit.z - fz * d - fx * side))) return false;
            }
            return true;
          };
          while (back > 0 && !clear(back + SEAT_BEHIND)) back -= 0.02;
          // Nor back into the guest in the next seat behind (chairs back to back between two tables): each of the
          // two keeps to its half of the gap between them.
          for (const other of seat.venue.seats) {
            if (other === seat) continue;
            const ox = other.sit.x - seat.sit.x, oz = other.sit.z - seat.sit.z;
            const behind = -(ox * fx + oz * fz);
            if (behind <= 0 || Math.abs(ox * fz - oz * fx) > SEAT_PAIR_SIDE) continue;
            back = Math.min(back, (behind - SEAT_PAIR_GAP) / 2);
          }
          back = Math.max(0, back);
          guest.view.setPosition(seat.sit.x - fx * back, y + seat.layout.top - 0.24, seat.sit.z - fz * back);
          guest.view.setFacing(f);
        }
      } else if (guest.state === 'settling' && guest.cabin && !guest.mover.isMoving) {
        guest.view.setPose('sit');
        guest.view.setPosition(guest.cabin.sitPose.x, y + SIT_ROOT, guest.cabin.sitPose.z);
        guest.view.setFacing(-Math.PI / 2);
        // New aboard, they read the paper before turning in; up in the morning, a big stretch.
        if (guest.settleFor > 1) guest.view.act(guest.sleeps > 0 ? 'yawn' : 'read', 0.3);
      } else {
        guest.view.setPose('stand');
        guest.view.setPosition(guest.pos.x, y, z);
        // Zero clipping (drawing only): washing faces the outer wall, where the loo and the shower's riser are (facing
        // the way they walked in, their hands went into the cubicle's side panel or the shower curtain).
        guest.view.setFacing(guest.state === 'inBathroom' ? Math.PI / 2 : guest.mover.facing);
        this.idleAction(guest, dt);
      }
      if (guest.aboard && !guest.mover.isMoving) this.acknowledge(guest);
      guest.view.update(dt, guest.mover.speedNow);

      if (guest.child) {
        const cz = guest.childPos;
        let behindX = guest.pos.x - Math.sin(guest.mover.facing) * 0.55 + 0.25;
        let behindZ = guest.pos.z - Math.cos(guest.mover.facing) * 0.55;
        // Zero clipping (drawing only): a child never stands in a bed, a desk or a wall. Behind the parent if that is
        // clear floor, else beside them, else close behind.
        const walk = w.map.walk;
        // On the platform its own furniture (benches, stalls) counts; aboard the train's floor.
        const pg = w.station.view.group;
        const fits = guest.aboard
          ? (x: number, z: number): boolean => walk.isWalkable(x, z) && walk.clearOfFurniture(x, z, CHILD_ROOM) && walk.clearOfWalls(x, z, CHILD_ROOM)
          : (x: number, z: number): boolean => w.station.view.strollerFree(x - pg.position.x, z + (guest.onPlatform ? platformOffset : 0) - pg.position.z, CHILD_ROOM);
        if (!fits(behindX, behindZ)) {
          const f = guest.mover.facing, fx = Math.sin(f), fz = Math.cos(f);
          for (const [bx, bz] of [[fz * 0.45, -fx * 0.45], [-fz * 0.45, fx * 0.45], [-fx * 0.35, -fz * 0.35], [fz * 0.6, -fx * 0.6], [-fz * 0.6, fx * 0.6], [-fx * 0.7, -fz * 0.7], [fx * 0.5, fz * 0.5], [fx * 0.5 + fz * 0.4, fz * 0.5 - fx * 0.4], [fx * 0.5 - fz * 0.4, fz * 0.5 + fx * 0.4]]) {
            if (fits(guest.pos.x + bx, guest.pos.z + bz)) { behindX = guest.pos.x + bx; behindZ = guest.pos.z + bz; break; }
          }
        }
        const moving = guest.mover.speedNow > 0;
        cz.x += (behindX - cz.x) * Math.min(1, dt * 6);
        cz.z += (behindZ - cz.z) * Math.min(1, dt * 6);
        // Easing toward a new spot never cuts through a bed or a desk on the way: it jumps there instead.
        if (!fits(cz.x, cz.z) && fits(behindX, behindZ)) { cz.x = behindX; cz.z = behindZ; }
        // Session 39: a family's child walks with them, but stays out of view while the parent is sat down (a venue's
        // seat, the bed's edge): there is no seat for a second figure there, and a child left standing behind a chair
        // stood in the aisle or inside the next chair.
        const seated = (guest.outing?.seated && (guest.state === 'seated' || guest.state === 'consuming'))
          || (guest.state === 'settling' && !guest.mover.isMoving);
        // Phase 4, the Kids' Play Car: while the parent sits on the pouf, the child plays at the toy beside them.
        const play = seated && guest.outing?.venue.kind === 'kids' ? guest.outing.seat.layout.play : undefined;
        const visible = guest.state !== 'resting' && guest.state !== 'inBathroom' && (!seated || !!play);
        if (play && guest.outing) {
          cz.x = play.x;
          cz.z = play.z + guest.outing.venue.originZ;
          if (Math.sin(w.time * 3 + cz.z) > 0.95) guest.child.bounce(0.35);
        } else if (!visible) { cz.x = guest.pos.x; cz.z = guest.pos.z; }
        guest.child.root.visible = visible;
        guest.child.setPosition(cz.x, y, cz.z + (guest.onPlatform ? platformOffset : 0));
        guest.child.setFacing(play ? guest.mover.facing + Math.sin(w.time * 1.3) * 1.2 : guest.mover.facing);
        guest.child.update(dt, moving ? guest.mover.speed : 0);
      }
    }
  }

  /**
   * Owner (1 Dec: "they should be acknowledging the world around them"): a guest the conductor comes up to looks up
   * and waves, once each time they come by (and not again for a while). Visual only: no game randomness.
   */
  private acknowledge(guest: Guest): void {
    if (guest.state === 'resting' || guest.state === 'inBathroom' || guest.state === 'requesting' || guest.dndUntil > 0) return;
    const p = this.w.player.pos;
    const d = Math.hypot(p.x - guest.pos.x, p.z - guest.pos.z);
    if (d > ACK_DISTANCE + 1) guest.acked = false;
    if (d > ACK_DISTANCE || guest.acked) return;
    guest.acked = true;
    if (this.w.time < guest.ackNext) return;
    guest.ackNext = this.w.time + ACK_GAP_SECONDS;
    guest.view.act('wave', ACK_WAVE_SECONDS);
  }

  /** Session 40: how much faster everyone walks on a long train (config: `guests.walkScalePerCarriage`). */
  walkScale(): number {
    const g = this.w.econ.guests;
    return Math.min(g.walkScaleMax, 1 + Math.max(0, this.w.train.count - 3) * g.walkScalePerCarriage);
  }

  /**
   * Session 40: a guest whose walk ended without arriving (see `WALKING_STATES`) is set down where they were headed
   * and carries on: in line at the desk, in their room, at the washroom, off the train, or at their venue.
   */
  private recoverWalk(guest: Guest): void {
    const w = this.w;
    const snap = (p: Vec2): void => { guest.pos.x = p.x; guest.pos.z = p.z; };
    const desk = guest.desk ?? this.desks[0];
    if (guest.state === 'queue' && !guest.arrivedInQueue && guest.queueSlot >= 0) {
      snap(this.slotPosition(guest.queueSlot, desk));
      this.arriveInQueue(guest);
    } else if (!WALKING_STATES.has(guest.state)) {
      return;
    } else if (guest.state === 'boarding') {
      if (!w.journey.doorsOpen && guest.pos.x > w.map.doors()[0].inside.x + 0.5) return;
      snap(this.slotPosition(Math.max(0, guest.queueSlot), desk));
      this.arriveInQueue(guest);
    } else if (guest.state === 'toCabin' || guest.state === 'returning') {
      if (!guest.cabin) return this.destroy(guest);
      snap(guest.cabin.bedSide);
      if (guest.state === 'toCabin') this.arriveAtRoom(guest);
      else {
        this.setState(guest, 'settling');
        guest.settleFor = RETURN_SETTLE_SECONDS;
      }
    } else if (guest.state === 'toBathroom') {
      const bath = guest.bathroom;
      if (!bath) return this.returnToCabin(guest);
      snap(bath.restock);
      if (bath.occupant && bath.occupant !== guest) this.setState(guest, 'waitingBathroom');
      else this.enterBathroom(guest, bath);
    } else if (guest.state === 'alighting') {
      this.finishAlighting(guest, true);
    } else if (guest.state === 'toVenue') {
      w.venues.recoverWalk(guest);
    } else if (guest.state === 'strolling') {
      if (guest.outside) {
        const door = w.map.doors()[0];
        snap(door.inside);
        this.stepAboard(guest);
      } else {
        this.setState(guest, 'lounging');
        guest.loungeUntil = w.time + 1;
      }
    }
    guest.stillFor = 0;
    log.warn('Guests', `guest ${guest.id} walk recovered (${guest.state})`);
  }

  /** What someone standing about does: waves at the train coming in, washes at the sink, and otherwise their own idles. */
  private idleAction(guest: Guest, dt: number): void {
    const w = this.w;
    if (guest.mover.isMoving) {
      guest.idleLeft = 0;
      guest.idleIn = Math.max(guest.idleIn, 1.2);
      return;
    }
    switch (guest.state) {
      case 'platform':
        if (w.journey.phase === 'arriving') guest.view.act('wave', 0.3);
        else if (guest.stateTime > 1.5) this.idle(guest, dt);
        break;
      case 'queue':
        if (guest.arrivedInQueue && guest.stateTime > 2) this.idle(guest, dt);
        break;
      case 'venueQueue':
        if (guest.stateTime > 2.5) this.idle(guest, dt);
        break;
      case 'inBathroom':
        guest.view.act('wash', 0.3);
        break;
      case 'waitingBathroom':
        // Freshening up at a basin in the washroom lounge while a room comes free (owner, 1 Dec).
        if (guest.washSpot >= 0 && guest.washSpot < LOUNGE_BASINS.length) guest.view.act('wash', 0.3);
        else if (guest.stateTime > 1.5) this.idle(guest, dt);
        break;
    }
  }

  /**
   * Session 23, a livelier crowd: every few seconds someone waiting does something that suits them (checks the
   * time, looks about, takes a call), and two people standing together now and then chat. Visual only: it uses
   * no game randomness, so the simulation is the same with or without it.
   */
  private idle(guest: Guest, dt: number): void {
    if (guest.idleLeft > 0) {
      guest.idleLeft -= dt;
      guest.view.act(guest.idleAct, 0.3);
      return;
    }
    guest.idleIn -= dt;
    if (guest.idleIn > 0) return;
    const [g0, g1] = CROWD.idleGap;
    const [s0, s1] = CROWD.idleSeconds;
    const seconds = s0 + (s1 - s0) * Math.random();
    const list = IDLES[guest.archetype.id] ?? ['watch', 'look'];
    let act = list[Math.floor(Math.random() * list.length)];
    if (Math.random() < CROWD.chatChance) {
      const near = this.list.find((o) => o !== guest && o.state === guest.state && !o.mover.isMoving && o.idleLeft <= 0
        && Math.hypot(o.pos.x - guest.pos.x, o.pos.z - guest.pos.z) < CROWD.chatDistance);
      if (near) {
        act = 'chat';
        near.idleAct = 'chat';
        near.idleLeft = seconds;
        near.idleIn = g0 + (g1 - g0) * Math.random();
      }
    }
    guest.idleAct = act;
    guest.idleLeft = seconds;
    guest.idleIn = g0 + (g1 - g0) * Math.random();
  }

  private think(guest: Guest, dt: number): void {
    const w = this.w;
    if (LEAVES_FOR_STOP.has(guest.state) && this.stopHasCome(guest)) {
      this.leaveForStop(guest);
      return;
    }
    if (OUTING_STATES.has(guest.state)) {
      w.venues.thinkGuest(guest, dt);
      return;
    }
    switch (guest.state) {
      case 'lounging':
        if (w.time >= guest.loungeUntil) this.nextOuting(guest);
        break;
      case 'queue':
        // Waiting at the desk for a key. De-Slop B1: never two signs for one action: the desk's own badge shows the key,
        // so the guest shows nothing while a room is ready, and the "no room" face while none is.
        if (guest.queueSlot !== 0 || !guest.arrivedInQueue || this.roomForGuest(guest)) guest.view.showBubble(null);
        else guest.view.showMood('wait', 'noroom');
        break;
      case 'settling': {
        // Awake in their room (evening or morning), sitting on the bed. Their stop may have come: off they get.
        if (guest.destinationStop <= w.journey.stopSerial && w.journey.doorsOpen) {
          this.startAlighting(guest);
          break;
        }
        // Phase 4: a do-not-disturb sign holds their evening where it is (lights out waits for it to come down).
        if (this.advanceTrip(guest, guest.stateTime < guest.settleFor || guest.dndUntil > 0)) break;
        if (this.doNotDisturb(guest)) break;
        if (!guest.phaseRequested) {
          // Reading on the bed edge counts toward the request.
          guest.wishIn -= dt;
          if (guest.wishIn <= 0 && this.requestsAllowed()) this.makeRequest(guest);
        } else if (guest.owlWish && guest.trip === 'evening' && this.progressOf(guest) >= guest.rules.eveningEnd - w.econ.trip.owl.later) {
          // A night owl, still up when the others turn in: one more thing before lights out.
          guest.owlWish = false;
          guest.owlNow = true;
          guest.phaseRequested = false;
          guest.wishIn = w.rng.range(...w.econ.trip.requestDelay);
        } else if (guest.stateTime >= guest.settleFor && this.outingDue(guest)) this.maybeOuting(guest);
        else if (guest.again > 0 && guest.trip !== 'night') {
          // Their request seen to, one more thing (session 30): guests keep asking through the evening and morning.
          guest.again--;
          guest.againNow = true;
          guest.phaseRequested = false;
          guest.wishIn = w.rng.range(...w.econ.trip.again.delay);
        } else if (guest.trip !== 'night' && guest.stateTime >= guest.settleFor) {
          // Their evening's or morning's plans done, they never just sit there (owner, 1 Dec): a little while later they
          // go out again, wash, or ask for something, whether the train is moving or waiting at a station.
          if (guest.freeAt === 0) guest.freeAt = w.time + w.rng.range(...w.econ.trip.freeTime.after);
          else if (w.time >= guest.freeAt) {
            guest.freeAt = 0;
            this.freeTime(guest);
          }
        }
        break;
      }
      case 'resting':
        // Asleep: the only lights out of their trip. Their stop may have come while they slept: off they get.
        if (guest.destinationStop <= w.journey.stopSerial && w.journey.doorsOpen) {
          this.startAlighting(guest);
          break;
        }
        guest.view.showBubble('zzz', 'sleep', 1.3);
        guest.sleptFor += dt;
        this.advanceTrip(guest, false);
        break;
      case 'requesting':
        if (guest.destinationStop <= w.journey.stopSerial && w.journey.doorsOpen && guest.happyTime <= 0) {
          this.startAlighting(guest);
        } else if (guest.happyTime > 0) {
          guest.happyTime -= dt;
          // Session 38b (after the ad playable): little hearts drift up while they enjoy it (visual only).
          if (w.econ.switches.moodFaces && Math.random() < dt * HAPPY_HEARTS_PER_SECOND) w.particles.emit('heart', guest.pos.x, FLOOR_Y + 1.85, guest.pos.z, 1, 0.15);
          if (guest.happyTime <= 0) this.afterRequest(guest);
        } else if (guest.request && guest.request !== 'bathroom') {
          const waited = this.patience(guest);
          guest.view.showMood(waited !== 'calm' || guest.slow ? 'angry' : 'wait', iconFor(guest.request));
        }
        break;
      case 'waitingBathroom': {
        const bath = guest.bathroom;
        if (bath && !bath.occupant) this.enterBathroom(guest, bath);
        break;
      }
      case 'inBathroom': {
        const bath = guest.bathroom;
        if (!bath) {
          this.returnToCabin(guest);
          break;
        }
        if (guest.stateTime < BATHROOM_USE_SECONDS) break;
        if (bath.stocked) {
          bath.towels--;
          bath.rolls--;
          w.train.persistBathrooms();
          const tip = Math.max(1, Math.round(w.econ.money.bathroomTip * guest.archetype.tipMultiplier * CLASS_BY_ID[guest.cls].tip * w.tipMultiplier() * w.train.bathTipMultiplier(bath)));
          w.cash.add(bath.pileId, tip, this.tmp.set(guest.pos.x, FLOOR_Y + 1, guest.pos.z));
          w.audio.play('flush');
          w.events.emit('bathroom.used', { tipped: true });
          this.leaveBathroom(guest);
        } else {
          guest.view.showMood('angry', 'towel');
          if (!guest.complained) {
            guest.complained = true;
            w.feedback.onEmptyWashroom(guest, 'towel');
          }
          if (guest.stateTime > BATHROOM_USE_SECONDS + BATHROOM_EMPTY_WAIT) {
            w.events.emit('bathroom.used', { tipped: false });
            this.leaveBathroom(guest);
          }
        }
        break;
      }
      case 'leaving':
        if (guest.storming) {
          guest.view.act('stomp', 0.3);
          if (guest.mover.isMoving && guest.stateTime < STORM_OFF_SECONDS) break;
          guest.storming = false;
          guest.stateTime = 0;
        }
        if (guest.stateTime > 1.6) {
          const s = Math.max(0, 1 - (guest.stateTime - 1.6) * 3);
          guest.view.root.scale.setScalar(s);
          if (s <= 0) this.destroy(guest);
        }
        break;
      default:
        break;
    }
  }

  private requestsAllowed(): boolean {
    const w = this.w;
    if (w.flow.allows('manyRequests')) return true;
    // The opening (config: flow): one thing at a time. The first request waits until the first cabin is built,
    // and a guest asks only when nobody else is waiting for something and nobody stands at the desk.
    return w.data.profile.ftue.first_unlock !== undefined && this.openRequests().length === 0 && !this.deskReady();
  }

  /** How far through their ride a guest is (0 when they board, 1 pulling into their stop). */
  progressOf(guest: Guest): number {
    if (!Number.isFinite(guest.destinationStop)) return 0;
    const j = this.w.journey;
    return rideProgress(guest.boardStop, guest.destinationStop, j.stopSerial, j.travelShare);
  }

  /**
   * Moves a guest on to the next part of their night when it is time (see sim/trip.ts), never back: lights out
   * once nothing is pending, the morning once the night has run. True when they changed.
   */
  /**
   * Phase 4, the Honeymoon Suites: after their evening request a couple may hang the do-not-disturb sign. While it is
   * up they ask for nothing and go nowhere; true while it holds them. Walking into the room (the conductor) brings it
   * down at once (a frown, a smaller tip for the ride); left be, it comes down with a thank-you tip in the room.
   */
  private doNotDisturb(guest: Guest): boolean {
    const w = this.w;
    const cabin = guest.cabin;
    if (!cabin || w.train.partyOf(cabin) !== 'honeymooners') return false;
    const h = w.econ.honeymoon;
    if (guest.dndUntil > 0) {
      const p = w.player.pos;
      const intruded = p.x >= cabin.room.x0 && p.x <= cabin.room.x1 && p.z >= cabin.room.z0 && p.z <= cabin.room.z1;
      if (!intruded && w.time < guest.dndUntil) {
        guest.view.showBubble('dnd', 'plain', 1.1);
        return true;
      }
      guest.dndUntil = 0;
      w.train.setDnd(cabin, false);
      if (intruded) {
        guest.tipBoost *= h.ignoredTip;
        guest.view.showMood('angry', 'dnd');
        guest.view.act('stomp', 0.8);
        w.audio.play('grumble');
        w.feedback.nudge(-0.04);
      } else {
        const tip = Math.round(h.respectTip * CLASS_BY_ID[guest.cls].tip * w.tipMultiplier());
        w.cash.add(cabin.pileId, tip, this.tmp.set(guest.pos.x, FLOOR_Y + 1.1, guest.pos.z));
        guest.view.showMood('love');
        w.particles.emit('heart', guest.pos.x, FLOOR_Y + 1.5, guest.pos.z, 6, 0.3);
        w.audio.play('heart');
      }
      w.events.emit('honeymoon.dnd', { respected: !intruded, carriage: cabin.carriage });
      return false;
    }
    if (!guest.dndDone && guest.trip === 'evening' && guest.phaseRequested && guest.stateTime >= guest.settleFor && !guest.request) {
      guest.dndDone = true;
      if (!w.rng.chance(h.dndChance)) return false;
      guest.dndUntil = w.time + h.dndSeconds;
      w.train.setDnd(cabin, true);
      guest.view.showBubble('dnd', 'plain', 1.1);
      return true;
    }
    return false;
  }

  /** Phase 4: their sign comes down without a verdict (they are getting off). */
  private takeDownDnd(guest: Guest): void {
    if (guest.dndUntil <= 0) return;
    guest.dndUntil = 0;
    if (guest.cabin?.dnd) this.w.train.setDnd(guest.cabin, false);
  }

  private advanceTrip(guest: Guest, busy: boolean): boolean {
    const rules = this.w.econ.trip;
    const progress = this.progressOf(guest);
    const next = nextTripPhase(guest.trip, progress, busy, guest.sleptFor, guest.rules);
    if (next === guest.trip) return false;
    this.logTrip(guest, guest.trip, next, progress);
    guest.trip = next;
    guest.phaseRequested = false;
    guest.phaseOutings = 0;
    guest.outingNext = false;
    guest.outingTries = 0;
    guest.again = this.extraRequests();
    guest.againNow = false;
    guest.request = null;
    guest.pending = [];
    if (next === 'night') {
      // Lights out: they lie down, the room dims and the blind comes down (TrainState shows it).
      guest.sleptFor = 0;
      guest.sleeps++;
      this.audit.sleeps++;
      if (guest.sleeps > 1) this.audit.sleptTwice++;
      this.setState(guest, 'resting');
      guest.view.showBubble(null);
      // The night shift: their shoes go out by the door to be polished.
      if (guest.cabin) this.w.train.leaveShoes(guest.cabin);
    } else {
      // Morning: the lights come up, a stretch on the bed edge, then the morning's request. Their shoes come in
      // (polished ones leave a tip).
      if (guest.cabin) this.w.train.takeShoes(guest.cabin, guest);
      this.maybeSnack(guest);
      this.setState(guest, 'settling');
      guest.settleFor = WAKE_SECONDS;
      guest.wishIn = WAKE_SECONDS + this.w.rng.range(...rules.requestDelay);
      guest.view.showBubble(null);
      guest.view.bounce(0.5);
    }
    return true;
  }

  private logTrip(guest: Guest, from: TripPhase | 'boarding', to: TripPhase | 'arrival', progress: number): void {
    log.info('Trip', `guest ${guest.id} (${guest.archetype.id}, ${guest.cls}): ${TRIP_LOG[from]} → ${TRIP_LOG[to]} at ${Math.round(progress * 100)}% (stop ${this.w.journey.stopSerial}, ride ${guest.boardStop}→${guest.destinationStop})`);
  }

  /**
   * This part of the night's one request: one thing from their class's evening or
   * morning list they have not asked for yet. Royal mornings bring the butler's whole list, one after another.
   */
  /** How many more requests a guest makes after this part's first (session 30, `trip.again`). */
  private extraRequests(): number {
    const again = this.w.econ.trip.again;
    return this.w.rng.chance(again.chance) ? again.count : 0;
  }

  private makeRequest(guest: Guest): void {
    const w = this.w;
    guest.phaseRequested = true;
    guest.pending = [];
    let need: ServiceNeed | null = null;
    if (!need) {
      const cls = CLASS_BY_ID[guest.cls];
      // Phase 1: a family in the Family Sleeper asks from its own lists (the child wants snacks).
      // Phase 4: a honeymoon couple in their suite asks from theirs (champagne, roses, breakfast in bed).
      const party = guest.cabin ? w.train.partyOf(guest.cabin) : null;
      const lists = party === 'family' ? FAMILY_REQUESTS : party === 'honeymooners' ? HONEYMOON_REQUESTS : cls;
      const pool = guest.owlNow ? w.econ.trip.owl.pool : guest.againNow ? lists.extra : guest.trip === 'morning' ? lists.morning : lists.evening;
      guest.owlNow = false;
      guest.againNow = false;
      if (cls.butler && guest.trip === 'morning') {
        const list = (Object.keys(pool) as ServiceNeed[]).filter((k) => !guest.asked.has(k));
        need = list.shift() ?? null;
        guest.pending = list;
      } else need = freshWish(pool, guest.asked, w.rng.next());
      // Phase 4, the Heatwave: whoever boarded in it wants a cold lemonade first.
      if (guest.thirsty && !guest.asked.has('lemonade')) {
        need = 'lemonade';
        guest.thirsty = false;
      } else if (need && !(need in pool)) this.audit.misplaced++;
    }
    if (!need) return;
    for (const n of [need, ...guest.pending]) {
      if (guest.asked.has(n)) this.audit.repeats++;
      guest.asked.add(n);
    }
    this.audit.requests++;
    guest.request = need;
    guest.requestAt = w.time;
    guest.slow = false;
    this.setState(guest, 'requesting');
    guest.happyTime = 0;
    if (guest.cabin) {
      guest.pos.x = guest.cabin.center.x;
      guest.pos.z = guest.cabin.center.z + 0.2;
      guest.mover.facing = -Math.PI / 2;
    }
    guest.view.showMood('wait', iconFor(need));
    guest.view.act('wave', w.econ.guests.waveSeconds);
    w.audio.play('bloop');
  }

  /**
   * After their request, now and then an outing: a venue that suits the time of night with a free seat, or else
   * a wash (at most once a trip). Never during the night.
   */
  private maybeOuting(guest: Guest): void {
    const w = this.w;
    const rules = w.econ.trip;
    const routine = this.routineOn();
    guest.phaseOutings++;
    guest.outingNext = false;
    // A table booked at the desk is kept (session 24): the evening's outing, if a seat is free.
    if (guest.booked && guest.trip === 'evening' && w.venues.tryOuting(guest, 'evening')) {
      guest.booked = false;
      guest.outingTries = 0;
      return;
    }
    if (!w.rng.chance(routine ? rules.routine.chance : rules.outingChance)) return;
    // The washroom is part of the routine (session 40, owner: "washrooms… currently unused"): a wash first thing in
    // the morning, a wash before bed in the evening, whatever the venues have free.
    const bathroomOpen = w.train.bathrooms.some((b) => b.unlocked);
    const washTime = guest.trip === 'morning' ? guest.phaseOutings === 1 : guest.phaseOutings >= rules.routine.outings.evening;
    if (routine && bathroomOpen && washTime && guest.washes < rules.washroomsPerTrip && this.bathLoad() < ROUTINE_WASH_QUEUE && w.rng.chance(rules.routine.wash)) {
      this.startWash(guest);
      return;
    }
    if (guest.trip !== 'night' && w.venues.tryOuting(guest, guest.trip)) {
      guest.outingTries = 0;
      return;
    }
    // Every seat taken (session 36): they wait a little in their room and try again, rather than skip the outing.
    if (routine && guest.trip !== 'night' && guest.outingTries < rules.routine.tries) {
      guest.outingTries++;
      guest.phaseOutings--;
      guest.outingNext = true;
      guest.settleFor = guest.stateTime + rules.routine.retrySeconds;
      return;
    }
    guest.outingTries = 0;
    if (!bathroomOpen || guest.washes >= rules.washroomsPerTrip || !w.rng.chance(rules.washroomChance)) return;
    this.startWash(guest);
  }

  private startWash(guest: Guest): void {
    guest.washes++;
    guest.request = 'bathroom';
    guest.requestAt = this.w.time;
    guest.slow = false;
    this.goToBathroom(guest);
  }

  /** First and Royal: on arriving at the cabin the guest waits by the bed for it to be turned down. */
  private askTurndown(guest: Guest): void {
    const w = this.w;
    guest.request = 'turndown';
    guest.pending = [];
    guest.requestAt = w.time;
    guest.slow = false;
    guest.happyTime = 0;
    this.setState(guest, 'requesting');
    if (guest.cabin) {
      guest.pos.x = guest.cabin.center.x;
      guest.pos.z = guest.cabin.center.z + 0.2;
      guest.mover.facing = -Math.PI / 2;
    }
    guest.view.showMood('wait', 'turndown');
    guest.view.act('wave', w.econ.guests.waveSeconds);
  }

  /**
   * Session 33: how a guest waiting for something feels (`service` in economy.ts). Impatient: the bubble turns red and
   * they check their watch. Late: once, an angry face over them and a grumble. Never during the first-passengers
   * tutorial.
   */
  private patience(guest: Guest): 'calm' | 'impatient' | 'late' | 'noTip' {
    const w = this.w;
    if (w.coach?.tutorial) return 'calm';
    const s = w.econ.service;
    const waited = w.time - guest.requestAt;
    const mood = waited >= s.noTipSeconds ? 'noTip' : waited >= s.lateSeconds ? 'late' : waited >= s.impatientSeconds ? 'impatient' : 'calm';
    if (mood === 'impatient' && guest.view.currentAction === 'none') guest.view.act('watch', 1.2);
    if ((mood === 'late' || mood === 'noTip') && guest.crossAt !== guest.requestAt) {
      guest.crossAt = guest.requestAt;
      w.ui.floatIcon('angry', guest.pos.x, FLOOR_Y + 2.3, guest.pos.z, 'miss');
      w.audio.play('grumble', { volume: 0.5 });
      guest.view.act('stomp', 0.6);
    }
    return mood;
  }

  private fulfil(guest: Guest, item: ServiceNeed, byPlayer: boolean): void {
    const w = this.w;
    if (guest.state !== 'requesting' || !guest.cabin) return;
    const service = w.econ.service;
    const elapsed = w.time - guest.requestAt;
    // Session 33: the faster, the bigger the tip; late halves it, very late pays nothing (not in the tutorial).
    const lenient = w.coach?.tutorial ?? false;
    const late = !lenient && elapsed >= service.lateSeconds;
    const noTip = !lenient && elapsed >= service.noTipSeconds;
    const speed = elapsed <= service.speedySeconds ? service.speedyTipMultiplier : elapsed <= service.quickSeconds ? service.quickTipMultiplier : noTip ? 0 : late ? service.lateTipMultiplier : 1;
    const comfort = guest.cabin ? w.train.cabinTipMultiplier(guest.cabin) : 1;
    const base = item === 'turndown' ? w.econ.classes.turndownTip : w.econ.money.requestTip;
    // Royal: the butler's list pays out with a flourish once everything on it has been brought.
    const listDone = CLASS_BY_ID[guest.cls].butler && guest.pending.length === 0 && item !== 'turndown';
    const butler = listDone ? w.econ.classes.butlerBonus : 1;
    const tip = noTip ? 0 : Math.max(1, Math.round(base * guest.archetype.tipMultiplier * w.tipMultiplier() * comfort * speed * butler * guest.tipBoost));
    if (tip > 0) w.cash.add(guest.cabin.pileId, tip, this.tmp.set(guest.pos.x, FLOOR_Y + 1.1, guest.pos.z));
    // What they say about it (session 33): a word or two over them, so the player sees why the tip was what it was.
    const say = (text: string, kind: FloatKind): void => w.ui.floatText(text, guest.pos.x, FLOOR_Y + 2.6, guest.pos.z, kind);
    if (noTip) {
      guest.lateServed++;
      say('Too slow', 'miss');
      w.ui.floatIcon('angry', guest.pos.x, FLOOR_Y + 2.2, guest.pos.z, 'miss');
      w.audio.play('grumble', { volume: 0.7 });
      guest.view.act('stomp', 0.8);
      w.feedback.onSlowDelivery(guest, true);
    } else if (late) {
      guest.lateServed++;
      say('Finally…', 'miss');
      w.ui.floatIcon('frown', guest.pos.x, FLOOR_Y + 2.2, guest.pos.z, 'miss');
      w.feedback.onSlowDelivery(guest, false);
    } else if (byPlayer) {
      // Session 35: the conductor's own service gets a happy word that fits it (config: PRAISE).
      if (speed >= service.speedyTipMultiplier) {
        // Only the top speed earns the bolt (session 26: one sign, for the fastest service).
        w.ui.floatIcon('bolt', guest.pos.x, FLOOR_Y + 2.3, guest.pos.z, 'star');
        w.feedback.praise(PRAISE.speedy, guest.pos.x, guest.pos.z);
      } else if (speed > 1) {
        w.feedback.praise(PRAISE.item[item] ?? PRAISE.quick, guest.pos.x, guest.pos.z);
      } else {
        w.feedback.praise(PRAISE.onTime, guest.pos.x, guest.pos.z);
      }
    } else if (speed >= service.speedyTipMultiplier) {
      say('Speedy', 'star');
    } else if (speed > 1) {
      say('Thanks', 'info');
    }
    w.addStars(w.econ.stars.requestFulfilled * CLASS_BY_ID[guest.cls].stars, 'request', byPlayer ? guest.pos : undefined);
    if (!late) w.particles.emit('heart', guest.pos.x, FLOOR_Y + 1.6, guest.pos.z, 5, 0.2);
    // Session 29: one small ding for a request served (a little higher for the speediest service).
    w.audio.play('ding', { pitch: byPlayer && speed >= service.speedyTipMultiplier ? 1.12 : 1 });
    guest.view.bounce(1);
    guest.slow = false;
    w.events.emit('request.fulfilled', { item, tip, x: guest.pos.x, z: guest.pos.z, byPlayer, speedy: speed >= service.speedyTipMultiplier });
    w.feedback.onRequestServed(guest, elapsed, byPlayer);
    // The butler's list: the next thing on it straight away.
    const next = guest.pending.shift();
    if (next) {
      guest.request = next;
      guest.requestAt = w.time;
      guest.view.showMood('wait', iconFor(next));
      return;
    }
    if (listDone) {
      w.ui.floatIcon('crown', guest.pos.x, FLOOR_Y + 2.3, guest.pos.z, 'star');
      w.particles.emit('sparkle', guest.pos.x, FLOOR_Y + 1.6, guest.pos.z, 14, 0.4);
    }
    // The turndown leaves a chocolate on the pillow.
    if (item === 'turndown') w.ui.floatIcon('turndown', guest.pos.x, FLOOR_Y + 2.3, guest.pos.z, 'info');
    // Session 38b (after the ad playable): heart eyes and floating hearts when it came in time, a cross face when late.
    guest.view.showMood(late ? 'angry' : 'love');
    if (!late) w.particles.emit('heart', guest.pos.x, FLOOR_Y + 1.6, guest.pos.z, 7, 0.3);
    guest.happyTime = w.econ.guests.enjoySeconds;
    // They enjoy it where you can see it: a sip of the tea, coffee or champagne, the paper read, a hug of the blanket.
    const drink = item === 'tea' || item === 'coffee' || item === 'champagne' || item === 'breakfast' || item === 'sandwich';
    guest.view.act(drink ? 'sip' : item === 'newspaper' ? 'read' : 'hug', w.econ.guests.enjoySeconds);
  }

  /**
   * Session 36, the routine (owner: "every onboarded passenger… explores every single part of the train… so the train
   * feels alive"): once a venue is open, each part of the night (evening, morning) a guest takes up to
   * `trip.routine.outings` outings, one after each request seen to, each to a venue they have not visited yet this
   * ride when one has a seat. Before any venue opens, one outing chance as before (the washroom).
   */
  private routineOn(): boolean {
    return this.w.venues.list.length > 0;
  }

  private outingDue(guest: Guest): boolean {
    if (guest.trip === 'night') return false;
    const limit = this.routineOn() ? this.w.econ.trip.routine.outings[guest.trip] : 1;
    if (guest.phaseOutings >= limit) return false;
    return guest.phaseOutings === 0 || guest.outingNext || guest.again <= 0;
  }

  /** Served: they sit back on the bed (the night comes when it is time, see advanceTrip); an outing may come next. */
  private afterRequest(guest: Guest): void {
    this.setState(guest, 'settling');
    guest.settleFor = 0;
    guest.outingNext = true;
    guest.view.showBubble(null);
  }

  private goToBathroom(guest: Guest): void {
    const bath = this.pickBathroom();
    if (!bath) {
      guest.request = null;
      this.afterRequest(guest);
      return;
    }
    guest.bathroom = bath;
    bath.waiting.push(guest);
    this.setState(guest, 'toBathroom');
    guest.view.showMood('wait', 'bath');
    const from = guest.cabin?.node ?? this.w.map.nearestNode(guest.pos.x, guest.pos.z);
    const path = from ? this.w.map.nav.findPath(from, bath.node) : null;
    guest.mover.go(path ?? [bath.restock], () => {
      if (bath.occupant) this.waitInLounge(guest, bath);
      else this.enterBathroom(guest, bath);
    });
  }

  /**
   * Owner (1 Dec): waiting for a washroom, a guest takes a free spot in the washroom lounge (a basin under a mirror, or
   * the bench) and freshens up there, rather than standing in the corridor; none free, they wait by the door.
   */
  private waitInLounge(guest: Guest, bath: Bathroom): void {
    const map = this.w.map;
    const c = bath.carriage;
    this.setState(guest, 'waitingBathroom');
    const taken = new Set<number>();
    for (const g of this.list) if (g !== guest && g.washSpot >= 0 && g.bathroom?.carriage === c && g.state === 'waitingBathroom') taken.add(g.washSpot);
    for (let i = 0; map.hasAnchor(c, `wait_${i}`); i++) {
      if (taken.has(i)) continue;
      guest.washSpot = i;
      const from = map.nearestNode(guest.pos.x, guest.pos.z);
      const path = from ? map.nav.findPath(from, `c${c}:wait_${i}`) : null;
      guest.mover.go(path ?? [map.anchor(c, `wait_${i}`)], () => {
        // At a basin they face the mirror on the outer wall; on the bench side they face the room.
        guest.mover.facing = i < LOUNGE_BASINS.length ? Math.PI / 2 : -Math.PI / 2;
      });
      return;
    }
  }

  /** How many are using or waiting for the least busy washroom. */
  private bathLoad(): number {
    const bath = this.pickBathroom();
    return bath ? bath.waiting.length + (bath.occupant ? 1 : 0) : Infinity;
  }

  private pickBathroom(): Bathroom | null {
    let best: Bathroom | null = null;
    for (const bath of this.w.train.bathrooms) {
      if (!bath.unlocked) continue;
      if (!best || bath.waiting.length + (bath.occupant ? 1 : 0) < best.waiting.length + (best.occupant ? 1 : 0)) best = bath;
    }
    return best;
  }

  private enterBathroom(guest: Guest, bath: Bathroom): void {
    guest.complained = false;
    bath.occupant = guest;
    const i = bath.waiting.indexOf(guest);
    if (i >= 0) bath.waiting.splice(i, 1);
    // From the lounge (or wherever they waited) along the corridor and in through the door.
    const from = guest.washSpot >= 0 ? this.w.map.nearestNode(guest.pos.x, guest.pos.z) : null;
    const path = from ? this.w.map.nav.findPath(from, bath.useNode) : null;
    guest.washSpot = -1;
    guest.mover.go([...(path ?? []), bath.useSpot], () => {
      this.setState(guest, 'inBathroom');
      guest.view.showBubble(null);
    });
  }

  private leaveBathroom(guest: Guest): void {
    const bath = guest.bathroom;
    if (bath && bath.occupant === guest) bath.occupant = null;
    guest.bathroom = null;
    guest.request = null;
    this.returnToCabin(guest);
  }

  /** The venue moves a guest on their outing from state to state. */
  setOutingState(guest: Guest, state: GuestState): void {
    this.setState(guest, state);
  }

  /** Back from a venue: to bed (or off the train, if their stop has come). */
  returnFromOuting(guest: Guest): void {
    this.returnToCabin(guest);
  }

  private returnToCabin(guest: Guest): void {
    const w = this.w;
    guest.view.showBubble(null);
    if (guest.dayRider) {
      this.nextOuting(guest);
      return;
    }
    if (!guest.cabin) {
      this.destroy(guest);
      return;
    }
    // If their stop came while they were in the bathroom, they alight now. They are out of the washroom
    // first: alighting refuses anyone still in one, which once held them there for the whole stop.
    if (guest.destinationStop <= w.journey.stopSerial && w.journey.doorsOpen) {
      this.setState(guest, 'returning');
      this.startAlighting(guest);
      return;
    }
    this.setState(guest, 'returning');
    const from = w.map.nearestNode(guest.pos.x, guest.pos.z);
    const path = from ? w.map.nav.findPath(from, guest.cabin.node) : null;
    const cabin = guest.cabin;
    guest.mover.go([...(path ?? []), cabin.bedSide], () => {
      this.setState(guest, 'settling');
      guest.settleFor = RETURN_SETTLE_SECONDS;
    });
  }

  /**
   * Check-in (session 24): the fare was paid at the ticket stand, so the desk hands over the cabin key (no second
   * payment) and, now and then, books the guest a table for the evening in a venue: the desk's one extra, a small
   * fee of its own. Then the guest walks to their room.
   */
  private checkIn(guest: Guest, cabin: Cabin, actor: Actor): void {
    const w = this.w;
    const rules = w.econ.desk;
    const desk = guest.desk ?? this.desks[0];
    w.audio.play('ding', { pitch: 1.15 });
    w.haptics.light();
    w.ui.floatIcon('key', guest.pos.x, FLOOR_Y + 1.9, guest.pos.z, 'info');
    guest.view.bounce(0.7);
    actor.view.bounce(0.4);
    const venue = w.venues.bookable();
    const booked = !!venue && w.rng.chance(rules.reserveChance);
    if (venue && booked) {
      const fee = Math.max(1, Math.round(rules.reserveFee * CLASS_BY_ID[guest.cls].tip * w.tipMultiplier()));
      guest.booked = true;
      w.cash.add(desk.carriage === 0 ? 'desk' : `desk:${desk.carriage}`, fee, this.tmp.set(guest.pos.x, FLOOR_Y + 1, guest.pos.z));
      w.ui.floatText(`+${fee}`, guest.pos.x, FLOOR_Y + 2.3, guest.pos.z, 'cash');
      guest.view.showMood('wait', venue);
      guest.view.act('wave', 0.8);
    } else {
      guest.view.showBubble(null);
    }
    const at = desk.queue.indexOf(guest);
    if (at >= 0) desk.queue.splice(at, 1);
    guest.desk = null;
    this.reflowQueue(desk);
    this.assignRoom(guest, cabin);
    const path = w.map.nav.findPath(w.map.nearestNode(guest.pos.x, guest.pos.z) ?? `c${desk.carriage}:desk`, cabin.node);
    guest.mover.go([...(path ?? []), cabin.bedSide], () => this.arriveAtRoom(guest));
    w.events.emit('guest.keyed', { x: guest.pos.x, z: guest.pos.z, byPlayer: actor.isPlayer, booked });
    w.ftue('first_key');
  }

  /** A room is theirs: where they get off, and the start of their night (one trip, one sleep). */
  private assignRoom(guest: Guest, cabin: Cabin): void {
    const w = this.w;
    cabin.guest = guest;
    guest.cabin = cabin;
    guest.queueSlot = -1;
    // The opening is scripted: everyone gets off at the next stop, so cabins turn over on time, every time.
    const early = w.data.route.stopsCompleted < w.econ.guests.earlyStopsOneLeg;
    const legs = early ? 1 : Number(w.rng.weighted(w.econ.guests.rideLegsWeights as unknown as Record<string, number>));
    guest.destinationStop = w.journey.stopSerial + legs;
    // One trip, one sleep: their night starts now.
    guest.boardStop = w.journey.stopSerial;
    guest.trip = 'evening';
    guest.phaseRequested = false;
    guest.phaseOutings = 0;
    guest.outingNext = false;
    guest.outingTries = 0;
    guest.visited.clear();
    guest.again = this.extraRequests();
    guest.againNow = false;
    guest.asked.clear();
    guest.sleeps = 0;
    guest.washes = 0;
    guest.sleptFor = 0;
    const trip = w.econ.trip;
    guest.rules.eveningEnd = trip.eveningEnd + w.rng.range(-trip.jitter, trip.jitter);
    // A night owl stays up a while longer for a nightcap (the morning still comes after their shortest night).
    guest.owlWish = w.rng.chance(trip.owl.chance);
    guest.owlNow = false;
    if (guest.owlWish) guest.rules.eveningEnd += trip.owl.later;
    guest.rules.morningStart = trip.morningStart + w.rng.range(-trip.jitter, trip.jitter);
    guest.rules.minSleepSeconds = trip.minSleepSeconds;
    guest.wishIn = w.econ.guests.settleSeconds + w.rng.range(...trip.requestDelay);
    this.audit.trips++;
    this.logTrip(guest, 'boarding', 'evening', this.progressOf(guest));
    this.setState(guest, 'toCabin');
  }

  /**
   * Fix list 4.6: settling in for the evening or up in the morning, a guest now and then helps themselves from the
   * minibar (a moment later, once they are in the room): a snack paid into the room's cash.
   */
  private maybeSnack(guest: Guest): void {
    const w = this.w;
    const cabin = guest.cabin;
    if (!cabin || !w.train.hasMinibar(cabin) || cabin.snacks <= 0 || !w.rng.chance(w.econ.minibar.buyChance)) return;
    w.tweens.delay(2.5, () => {
      if (guest.cabin === cabin && guest.aboard && w.train.sellSnack(cabin, guest)) guest.view.showMood('love', 'snack');
    });
  }

  /** At their room: First and Royal wait for the turndown; everyone else sits on the bed with the paper a while. */
  private arriveAtRoom(guest: Guest): void {
    this.maybeSnack(guest);
    if (CLASS_BY_ID[guest.cls].turndown) {
      this.askTurndown(guest);
      return;
    }
    this.setState(guest, 'settling');
    guest.settleFor = this.w.econ.guests.settleSeconds;
  }

  /** What this guest leaves behind: a few things only their kind would (a teddy, a map, petals) and an unmade bed. */
  private messFor(guest: Guest): { pieces: MessPiece[]; bed: (typeof BED_MESS)[number]; seed: number } {
    const w = this.w;
    const rules = w.econ.mess;
    const pool = [...guest.archetype.mess];
    const count = Math.min(pool.length, w.rng.int(rules.minPieces, rules.maxPieces));
    const pieces: MessPiece[] = [];
    while (pieces.length < count) pieces.push(pool.splice(Math.floor(w.rng.next() * pool.length), 1)[0]);
    if (w.rng.chance(rules.commonChance)) {
      const extra = w.rng.pick(COMMON_MESS);
      if (!pieces.includes(extra)) pieces[pieces.length - 1] = extra;
    }
    return { pieces, bed: w.rng.pick(BED_MESS), seed: w.rng.int(1, 1e6) };
  }

  private startAlighting(guest: Guest): void {
    const w = this.w;
    if (!guest.cabin || guest.state === 'alighting' || guest.state === 'leaving' || guest.state === 'gone') return;
    if (guest.state === 'toBathroom' || guest.state === 'waitingBathroom' || guest.state === 'inBathroom') return;
    this.takeDownDnd(guest);
    if (!w.journey.doorsOpen) return;
    const cabin = guest.cabin;
    const fromBed = guest.inCabin;
    // Slept right through to their stop: they pick their shoes up on the way out.
    if (cabin.shoes !== 'none') w.train.takeShoes(cabin, guest);
    this.logTrip(guest, guest.trip, 'arrival', this.progressOf(guest));
    // A request still open as they get off (asked long enough ago to mind) is one more thing they never got.
    const g = w.econ.guests;
    if (guest.state === 'requesting' && guest.request && guest.request !== 'bathroom' && guest.happyTime <= 0 && w.time - guest.requestAt >= g.unmetAfterSeconds) {
      guest.unmet++;
    }
    // They leave a tip and a lived-in cabin behind: the bed slept in and something of theirs on the floor. Each
    // service they never got takes a share off the tip, down to nothing (session 27).
    let tip = w.econ.money.alightTip * guest.archetype.tipMultiplier * w.tipMultiplier() * w.train.cabinTipMultiplier(cabin) * guest.tipBoost;
    if (guest.bagStored > 0) {
      // Their own bag comes off the rack with them (Phase 4: a surfer's board, two places).
      guest.bagStored = 0;
      tip += w.econ.money.luggageTip;
    }
    // Session 32: nothing counts against the player during the first-passengers tutorial.
    if (w.coach?.tutorial) guest.unmet = 0;
    // Phase 2: kept waiting too long on the platform, they leave nothing at all.
    const unhappy = guest.unmet > 0 || guest.grumpy;
    tip *= guest.grumpy ? 0 : Math.max(0, 1 - g.unmetTipCut * guest.unmet);
    const tipAmount = unhappy ? Math.round(tip) : Math.max(1, Math.round(tip));
    if (tipAmount > 0) w.cash.add(cabin.pileId, tipAmount, this.tmp.set(guest.pos.x, FLOOR_Y + 1, guest.pos.z));
    cabin.messPlan = this.messFor(guest);
    cabin.dirty.fill(true);
    w.station.recordTip(tipAmount);
    this.review(guest);
    guest.request = null;
    guest.pending = [];
    this.setState(guest, 'alighting');
    if (unhappy) {
      // Off with a frown, all the way to the station house: plain to see, nothing taken from the player.
      this.audit.unhappy++;
      guest.view.showMood('angry');
      guest.view.act('stomp', 0.8);
      w.feedback.onUnhappyAlight(guest);
    } else {
      guest.view.act('wave', 1.2);
      guest.view.showBubble(null);
    }
    // From the bed, or from wherever they are (a washroom, the corridor): a path from the cabin's node would
    // have them walk straight through the walls to reach it.
    const from = fromBed ? cabin.node : (w.map.nearestNode(guest.pos.x, guest.pos.z) ?? cabin.node);
    guest.mover.go(this.exitRoute(guest, from), () => this.finishAlighting(guest, false));
    if (!unhappy) w.feedback.onAlight(guest);
  }

  /**
   * Phase 2, the Train Rating: a guest getting off leaves a review, 1–5 stars, from how they were treated (things
   * asked for and never got, kept waiting on the platform, late deliveries). Never during the tutorial.
   */
  private review(guest: Guest): void {
    const w = this.w;
    if (w.coach?.tutorial) return;
    const stars = guestReview(guest.unmet, guest.grumpy, guest.lateServed, w.econ.rating.review);
    w.addReview(stars);
    w.events.emit('guest.reviewed', { stars, guest: guest.id });
    if (guest.vipBeat) w.gems.vipTip(guest, stars);
  }

  /** Their stop has come and the doors are open. */
  private stopHasCome(guest: Guest): boolean {
    return (guest.cabin !== null || guest.dayRider) && guest.destinationStop <= this.w.journey.stopSerial && this.w.journey.doorsOpen;
  }

  /**
   * Session 27 (owner: "passengers should always be able to offboard"): whatever they are doing (a venue's queue or
   * table, on the way to a washroom or waiting for one), they drop it and get off. A venue order they had waited for
   * counts as a service they never got.
   */
  private leaveForStop(guest: Guest): void {
    if (guest.outing && this.w.venues.abandon(guest)) guest.unmet++;
    const bath = guest.bathroom;
    if (bath) {
      const i = bath.waiting.indexOf(guest);
      if (i >= 0) bath.waiting.splice(i, 1);
      if (bath.occupant === guest) bath.occupant = null;
      guest.bathroom = null;
    }
    if (guest.request === 'bathroom') guest.request = null;
    guest.mover.stop();
    if (guest.dayRider) return this.dayRiderOff(guest);
    // Off the train from wherever they are (alighting is refused to anyone still on a washroom visit).
    this.setState(guest, 'returning');
    this.startAlighting(guest);
  }

  /**
   * A guest gave up on something they wanted (session 27: a venue that kept them waiting too long, a popcorn that
   * never came): one service they never got, a frown over them and a grumble.
   */
  unhappy(guest: Guest): void {
    const w = this.w;
    guest.unmet++;
    w.ui.floatIcon('frown', guest.pos.x, FLOOR_Y + 2.2, guest.pos.z, 'miss');
    w.audio.play('grumble', { volume: 0.6 });
  }

  private finishAlighting(guest: Guest, teleported: boolean): void {
    const w = this.w;
    if (guest.cabin && guest.cabin.guest === guest) guest.cabin.guest = null;
    guest.cabin = null;
    this.setState(guest, 'leaving');
    guest.onPlatform = true;
    if (teleported) {
      // Session 32: each one a step apart (they all used to land on the same point, two people drawn over each
      // other, flickering between the two until they faded; the debug checks caught it).
      const door = w.map.doors()[0];
      const k = this.list.filter((g) => g !== guest && g.state === 'leaving' && g.onPlatform).length % TELEPORT_SPREAD.length;
      guest.pos.x = door.outside.x + 1.5 + TELEPORT_SPREAD[k][0];
      guest.pos.z = door.outside.z - 0.6 + TELEPORT_SPREAD[k][1];
    }
    // Happy, a heart; short of something they asked for, the frown stays up as they go (session 27).
    if (guest.unmet > 0 || guest.grumpy) guest.view.showMood('angry');
    else guest.view.showMood('love');
    w.events.emit('guest.alighted', { tip: 0 });
  }

  private arriveInQueue(guest: Guest): void {
    guest.arrivedInQueue = true;
    guest.state = 'queue';
    guest.stateTime = 0;
    guest.mover.facing = this.queueFacing(guest.queueSlot, guest.desk ?? this.desks[0]);
  }

  /** Everyone in line faces the place ahead of them (the first faces the desk): an orderly queue. */
  private queueFacing(slot: number, desk: Desk): number {
    const here = this.slotPosition(Math.max(0, slot), desk);
    if (slot <= 0) {
      const r = this.w.map.layoutOf(desk.carriage)?.props.find((p) => p.kind === 'desk')?.rect;
      if (!r) return -Math.PI / 2;
      const cz = (r.z0 + r.z1) / 2 + carriageOriginZ(desk.carriage);
      const cx = (r.x0 + r.x1) / 2;
      // Square on to the desk (across the carriage), whichever side it stands.
      return Math.abs(cx - here.x) > Math.abs(cz - here.z) ? (cx < here.x ? -Math.PI / 2 : Math.PI / 2) : Math.atan2(cx - here.x, cz - here.z);
    }
    const ahead = this.slotPosition(slot - 1, desk);
    return Math.atan2(ahead.x - here.x, ahead.z - here.z);
  }

  private reflowQueue(desk: Desk): void {
    desk.queue.forEach((guest, i) => {
      guest.queueSlot = i;
      if (guest.state === 'queue' && guest.arrivedInQueue) {
        guest.arrivedInQueue = false;
        guest.mover.go([this.slotPosition(i, desk)], () => this.arriveInQueue(guest));
      } else if (guest.state === 'boarding' && !guest.mover.isMoving) {
        const door = this.deskDoor(desk);
        const inside = guest.pos.x < door.inside.x + 0.5;
        guest.mover.go(inside ? [this.slotPosition(i, desk)] : [door.outside, door.inside, this.slotPosition(i, desk)], () => this.arriveInQueue(guest));
      }
    });
  }

  /** A desk's places in line, in world coordinates. */
  /** A desk's own overflow places (G1), in world coordinates, or none. */
  private overflowSlots(desk: Desk): Vec2[] {
    const local = this.w.map.layoutOf(desk.carriage)?.queueOverflow ?? [];
    if (desk.carriage === 0) return local;
    const oz = carriageOriginZ(desk.carriage);
    return local.map((p) => ({ x: p.x, z: p.z + oz }));
  }

  private queueSlots(desk: Desk): Vec2[] {
    const local = this.w.map.layoutOf(desk.carriage)?.queue ?? [];
    if (desk.carriage === 0) return local;
    const oz = carriageOriginZ(desk.carriage);
    return local.map((p) => ({ x: p.x, z: p.z + oz }));
  }

  slotPosition(i: number, desk: Desk = this.desks[0]): Vec2 {
    const slots = this.queueSlots(desk);
    if (i < slots.length) return slots[i];
    const extra = this.overflowSlots(desk);
    if (i - slots.length < extra.length) return extra[i - slots.length];
    // Overflow waits in a loose group by the door.
    const door = this.deskDoor(desk);
    return { x: door.inside.x - 0.3 - (i % 2) * 0.5, z: door.inside.z + 0.4 + Math.floor((i - slots.length) / 2) * 0.5 };
  }

  get queueCapacity(): number {
    return this.queueSlots(this.desks[0]).length + 4;
  }

  private setState(guest: Guest, state: GuestState): void {
    guest.state = state;
    guest.stateTime = 0;
    guest.freeAt = 0;
  }

  /**
   * Free time (owner, 1 Dec: "no matter what situation we are in, the NPCs should be active… using things, so it gives
   * the player incentive to actually maintain all of the things"): an awake guest whose plans for this part of the night
   * are done goes to wash, or out to the least busy venue with a seat, or asks for one more small thing (never one they
   * have had). Nothing here waits on the ride's progress, so a long stop is as lively as a leg.
   */
  private freeTime(guest: Guest): void {
    const w = this.w;
    const rules = w.econ.trip.freeTime;
    const bathroomOpen = w.train.bathrooms.some((b) => b.unlocked);
    const roll = w.rng.next();
    if (bathroomOpen && roll < rules.wash && guest.washes < w.econ.trip.washroomsPerTrip + 1 && this.bathLoad() < ROUTINE_WASH_QUEUE) {
      this.startWash(guest);
      return;
    }
    if (guest.trip !== 'night' && w.venues.tryOuting(guest, guest.trip)) return;
    if (roll < rules.wash + rules.ask && guest.freeAsks < rules.maxAsks && this.requestsAllowed()) {
      guest.freeAsks++;
      guest.againNow = true;
      this.makeRequest(guest);
      return;
    }
    // Nothing free right now: they read or stretch on the bed's edge, and try again a little later.
    guest.view.act(w.rng.chance(0.5) ? 'read' : 'yawn', 1.4);
  }

  /** Someone who travels in this class (a VIP boost from the billboards favours the grandest of them). */
  private pickArchetype(cls: ClassId, force?: string): ArchetypeDef {
    if (force) return ARCHETYPES.find((a) => a.id === force) ?? ARCHETYPES[0];
    const weights: Record<string, number> = {};
    // Billboards and the Train Rating (fix list 4.2) both draw the grandest guests.
    const r = this.w.econ.rating.richer;
    const vipBoost = (1 + this.w.stationPerks().vip) * ratingEffect(this.w.trainRating(), r.low, r.high);
    // Phase 4: who travels on this route (`ROUTE_ARCHETYPES`: the Riviera's surfers and sunbathers).
    for (const a of ROUTE_ARCHETYPES) if (a.cls === cls && a.weight > 0) weights[a.id] = a.id === 'vip' || a.id === 'celebrity' ? a.weight * vipBoost : a.weight;
    // Owner (25 Nov: "I never see any kids playing in the play area"): families only travelled Basic and Comfort, and
    // the Kids' Play Car comes late, when most rooms are a grander class, so it had nobody to play in it. Once the
    // train has a play car, families book every class.
    if (this.playCarAboard()) for (const a of ROUTE_ARCHETYPES) if (a.accessory === 'child' && a.weight > 0 && !(a.id in weights)) weights[a.id] = a.weight * FAMILY_ANY_CLASS;
    if (Object.keys(weights).length === 0) for (const a of ARCHETYPES) if (a.cls === cls) weights[a.id] = a.weight;
    const id = this.w.rng.weighted(weights);
    return ARCHETYPES.find((a) => a.id === id) ?? ARCHETYPES[0];
  }

  /** Whether the train has a Kids' Play Car (families then travel in every class, and some day riders bring a child). */
  private playCarAboard(): boolean {
    return !!this.w.venues?.list.some((v) => VENUES[v.kind].families);
  }

  private create(archetype: ArchetypeDef, x: number, z: number): Guest {
    const speed = this.w.econ.guests.walkSpeed * archetype.speedMultiplier;
    const guest = new Guest(archetype, x, z, speed, this.looks++ % CROWD.variants, this.views);
    this.w.scene.add(guest.view.root);
    if (guest.child) this.w.scene.add(guest.child.root);
    this.list.push(guest);
    return guest;
  }

  private destroy(guest: Guest): void {
    this.w.venues?.releaseGuest(guest);
    this.takeDownDnd(guest);
    guest.state = 'gone';
    if (guest.cabin && guest.cabin.guest === guest) {
      this.w.train.clearShoes(guest.cabin);
      guest.cabin.guest = null;
    }
    if (guest.bathroom) {
      if (guest.bathroom.occupant === guest) guest.bathroom.occupant = null;
      const i = guest.bathroom.waiting.indexOf(guest);
      if (i >= 0) guest.bathroom.waiting.splice(i, 1);
    }
    const desk = guest.desk;
    const qi = desk ? desk.queue.indexOf(guest) : -1;
    if (desk && qi >= 0) {
      desk.queue.splice(qi, 1);
      this.reflowQueue(desk);
    }
    guest.desk = null;
    // Session 32: the characters go back to the pool (no geometry or material is made or freed during play).
    this.views.give(guest.view);
    if (guest.child) this.views.give(guest.child);
    const i = this.list.indexOf(guest);
    if (i >= 0) this.list.splice(i, 1);
  }

  /**
   * A carriage was rebuilt to a new floor plan (a class refit): everyone who had a room there gets one in the
   * new plan, then any free room of their class elsewhere, then any free room; anyone left over (a Basic carriage
   * of six berths becoming four cabins, every other room full) is thanked with a generous tip and set down at
   * the next stop off-screen. Guests keep what they were doing; sleepers stay asleep, in their new bed.
   */
  rehome(oldCabins: readonly Cabin[], fresh: readonly Cabin[]): void {
    const w = this.w;
    const moving = this.list.filter((g) => g.cabin && oldCabins.includes(g.cabin));
    // Those already in bed first, so the sleepers are the ones who keep a room in this carriage.
    moving.sort((a, b) => Number(b.inCabin) - Number(a.inCabin));
    for (const guest of moving) {
      const from = guest.cabin as Cabin;
      // Their shoes come in with them (a polished pair still earns its tip).
      if (from.shoes !== 'none') w.train.takeShoes(from, guest);
      if (from.guest === guest) from.guest = null;
      const room = fresh.find((c) => c.isFree) ?? w.train.freeCabin(guest.cls) ?? w.train.cabins.find((c) => c.isFree) ?? null;
      if (!room) {
        // No room anywhere: a thank-you tip where they were, and they slip away.
        const tip = Math.round(w.econ.money.alightTip * 2 * w.train.fareMultiplier(from));
        const pile = fresh[0]?.pileId;
        if (pile) w.cash.add(pile, tip, new THREE.Vector3(guest.pos.x, FLOOR_Y + 1, guest.pos.z));
        w.particles.emit('sparkle', guest.pos.x, FLOOR_Y + 0.8, guest.pos.z, 10, 0.4);
        guest.cabin = null;
        this.destroy(guest);
        continue;
      }
      room.guest = guest;
      guest.cabin = room;
      if (guest.inCabin) {
        guest.pos.x = room.bedSide.x;
        guest.pos.z = room.bedSide.z;
        guest.mover.stop();
      } else if (guest.state === 'toCabin') {
        const path = w.map.nav.findPath(w.map.nearestNode(guest.pos.x, guest.pos.z) ?? room.node, room.node);
        guest.mover.go([...(path ?? []), room.bedSide], () => {
          this.setState(guest, 'settling');
          guest.settleFor = w.econ.guests.settleSeconds;
        });
      }
    }
  }

  /** Guests (of one class, or all) who will still be aboard after this stop (for sizing the platform crowd). */
  stayingPast(stopSerial: number, cls?: ClassId): number {
    let n = 0;
    for (const g of this.list) {
      if (g.dayRider) continue;
      // Phase 3 (found by the pacing simulator): count a guest by the class of the room they hold. A guest handed a
      // room of the class above (none of theirs was free) used to be counted in their own class, so that room read as
      // free: a traveller of its class was told a bed waited and held the stop for ever (the room never freed).
      if (cls && (g.cabin ? this.w.train.cabinClass(g.cabin) : g.cls) !== cls) continue;
      // Deck passengers get off at the first stop: they never hold a bed past it. A traveller with a ticket
      // waiting on the platform has a bed spoken for.
      if ((g.paid && g.state === 'platform') || (g.aboard && (g.cabin === null ? g.state !== 'platform' : g.destinationStop > stopSerial))) n++;
    }
    return n;
  }
}

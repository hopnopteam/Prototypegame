import { iconFor } from '../config/itemIcons';
import * as THREE from 'three';
import { CLASS_BY_ID } from '../config/classes';
import { VENUES, VENUE_MENUS, VENUE_TUNING, type VenueCharge } from '../config/venues';
import { routeItem } from '../config/routes';
import type { CarriageType, ItemKind, StaffRole, Vec2, VenueKind } from '../core/types';
import type { IconName } from '../ui/icons';
import { FLOOR_Y } from '../world/CarriageView';
import { carriageOriginZ, closedVenueProps, extraCentre, getLayout, ZONE_RADIUS, type CarriageLayout, type VenueLayout, type VenueSeatLayout } from '../world/layout';
import type { Actor } from './Actor';
import type { Guest } from './Guests';
import { sourceStay, type SourceSpec } from './Pickup';
import type { StaffMember } from './Staff';
import type { World } from './World';
import { Zone } from './Zones';

/**
 * The venue carriages at play (session 20; config/venues.ts has the design and every number). A guest resting in
 * their cabin now and then takes an outing to a venue with room: they queue at the café counter or the dome's
 * rope, or sit straight down in the dining car and the bar; they are served, pay in the venue, and go back to
 * bed. The player (or the venue's staff) makes what they order at the venue's station, carries it over and
 * hands it to them; the dining car's tables want clearing after each diner; every drink at the bar fills the
 * party meter (Happy Hour lifts tips and fares on the whole train); every scenic view pays the dome's seated
 * guests; the cinema's films pay every seat that watched (session 21). Never a penalty: a guest kept waiting simply
 * waits.
 */

export type SeatState = 'locked' | 'free' | 'reserved' | 'waiting' | 'consuming' | 'dirty';

/** A guest's outing, as their Guest record carries it. */
export interface Outing {
  venue: Venue;
  seat: VenueSeat;
  /** On the seat (the view sits them down). */
  seated: boolean;
  /** Paid already (the dome at the rope as a small ticket; everything else as it is handed over). */
  paid: boolean;
  /** What was handed over (it decides the price: a croissant is not a latte). */
  item?: ItemKind;
  /** Game time they began waiting in the queue, or for a film (0 until then): a venue's patience counts from it. */
  waitSince: number;
}

const tmp = new THREE.Vector3();

/** Phase 4: what the route serves where Route 1 serves a latte, a pastry and a dinner (the Riviera: smoothies, gelato, seafood). */
const LATTE = routeItem('latte');
const PASTRY = routeItem('pastry');
const MEAL = routeItem('meal');
/** Stations that simply hand out what someone asked for (no making): the dome's blankets, the spa's robes, the pool's towels. */
const PLAIN_SOURCE: ReadonlySet<ItemKind> = new Set<ItemKind>(['blanket', 'robe', 'towel']);
/** Venues where a seat wants seeing to after each guest: the dining car's plates, the spa's fresh towels. */
const CLEARS: ReadonlySet<VenueKind> = new Set<VenueKind>(['dining', 'spa']);
/** Venues that pay as the order is handed over (the rest pay as their own thing happens). */
const PAYS_ON_SERVE: ReadonlySet<VenueKind> = new Set<VenueKind>(['dining', 'bar', 'cafe']);

/** Phase 4: a show venue's numbers (the cinema's films, the Kids' Play Car's puppet shows). */
interface ShowTuning { startSeconds: number; length: number; charge: VenueCharge; order: ItemKind; orderChance: number; autoShare: number; autoWait: number; icon: IconName }
function showTuning(kind: VenueKind): ShowTuning {
  if (kind === 'kids') {
    const k = VENUE_TUNING.kids;
    return { startSeconds: k.startSeconds, length: k.showSeconds, charge: 'show', order: 'icecream', orderChance: k.icecreamChance, autoShare: k.autoShare, autoWait: k.autoWait, icon: 'puppet' };
  }
  const c = VENUE_TUNING.cinema;
  return { startSeconds: c.startSeconds, length: c.filmSeconds, charge: 'ticket', order: 'popcorn', orderChance: c.popcornChance, autoShare: c.autoShare, autoWait: c.autoWait, icon: 'film' };
}
const isShow = (kind: VenueKind): boolean => kind === 'cinema' || kind === 'kids';

export class VenueSeat {
  state: SeatState = 'locked';
  guest: Guest | null = null;
  /** What the seated guest is waiting for (null while consuming, or before they order). */
  order: ItemKind | null = null;
  orderAt = 0;
  /** A staff member on their way with it. */
  servedBy: StaffMember | null = null;
  /** Dome: views watched this visit. Cinema: 1 while watching the film that is on (0 waiting for the next). */
  views = 0;
  /**
   * Phase 4: where they are in a two-part visit: the spa's guest in their robe waiting for the massage ('massage'),
   * the pool's swimmer out on their lounger waiting for a towel ('towel'); null otherwise.
   */
  stage: 'massage' | 'towel' | null = null;
  /** Phase 4: someone (the conductor or the masseur) is giving the massage: seconds of it so far. */
  massaged = 0;
  timer = 0;
  readonly sit: Vec2;
  readonly serve: Vec2 | null;
  readonly node: string;

  constructor(readonly venue: Venue, readonly layout: VenueSeatLayout, originZ: number) {
    this.sit = { x: layout.sit.x, z: layout.sit.z + originZ };
    this.serve = layout.serve ? { x: layout.serve.x, z: layout.serve.z + originZ } : null;
    this.node = `c${venue.carriage}:${layout.node}`;
  }

  get group(): number {
    return this.layout.group;
  }
}

export class Venue {
  readonly seats: VenueSeat[] = [];
  /** Per group (table, stool, row): open yet, and (dining) plates left on it. */
  readonly open: boolean[] = [];
  readonly dirty: boolean[] = [];
  /** Who is clearing each dirty table (staff), so two never go. */
  readonly clearing: (StaffMember | null)[] = [];
  /** The café's counter queue, the dome's rope queue: guests in order, each with their seat reserved. */
  readonly queue: Guest[] = [];
  /** The queue's guests who have reached their place in it. */
  readonly arrived = new Set<Guest>();
  /** A staff member serving the queue's head (barista) or ushering (host). */
  queueServer: StaffMember | null = null;
  /** Dining: plates the chef has left on the pass. */
  pass = 0;
  /** Bar: drinks toward the next Happy Hour. */
  party = 0;
  /** Menu, station and refit state from the tiles bought. */
  readonly keys = new Set<string>();
  tier = 0;
  readonly pileId: string;
  /** Cinema: seconds left of the film on now (0: none on), and when the first guest sat down to wait for one. */
  filmLeft = 0;
  waitingSince = 0;
  /** Phase 4, the Kids' Play Car: how loud it is (0–1), whether it is loud now, and since when. */
  noise = 0;
  loud = false;
  loudSince = 0;
  /** Phase 4, the Pool Car: the leaves on the water (0–1). */
  leaves = 0;
  /** How leafy the water was when the skimming began (the leaves come off as the skimmer's ring fills). */
  skimFrom = 0;
  /**
   * Final audit (B01): a skim once begun is wanted until the water is clear. The leaves drop as the ring fills, so a
   * skim half done fell under the warning line and its badge (and the guide's job) vanished mid-skim.
   */
  skimPending = false;

  /** The pool wants skimming: leafy enough to warn, or a skim begun and not yet finished. */
  get wantsSkim(): boolean {
    return this.kind === 'pool' && (this.leaves >= VENUE_TUNING.pool.warnAt || (this.skimPending && this.leaves >= 0.05));
  }

  /**
   * The floor plan in use: a refit swaps it for its own tier's (session 21: the furnishings change, the tables, seats
   * and pads stay where they were, so everything here carries on).
   */
  constructor(readonly w: World, readonly carriage: number, readonly kind: VenueKind, public layout: VenueLayout, public plan: CarriageLayout) {
    const originZ = carriageOriginZ(carriage);
    for (const s of layout.seats) this.seats.push(new VenueSeat(this, s, originZ));
    for (const g of layout.groups) {
      this.open[g.index] = g.index < layout.openGroups;
      this.dirty[g.index] = false;
      this.clearing[g.index] = null;
    }
    this.pileId = `venue:${carriage}`;
  }

  get originZ(): number {
    return carriageOriginZ(this.carriage);
  }

  world(p: Vec2): Vec2 {
    return { x: p.x, z: p.z + this.originZ };
  }

  /** Phase 4: this venue's show numbers (the cinema's films, the play car's puppet shows). */
  get show(): ShowTuning {
    return showTuning(this.kind);
  }

  /** What is on the menu now (the pastry case once bought). */
  products(): ItemKind[] {
    return VENUES[this.kind].products.filter((p) => !p.menu || this.keys.has(p.menu)).map((p) => p.item);
  }

  /** What one of these costs a guest: the menu, the refit, their purse and the train's boosts. */
  priceFor(item: VenueCharge | 'usher', guest: Guest | null): number {
    const w = this.w;
    const def = VENUES[this.kind];
    const t = VENUE_TUNING;
    let base: number;
    if (item === 'scenic') base = t.scenicTip;
    else if (item === 'usher') base = 2;
    else if (item === 'ticket') base = t.cinema.ticket;
    else if (item === 'show') base = t.kids.ticket;
    else if (item === 'massage') base = t.spa.massage;
    else if (item === 'swim') base = t.pool.swim;
    else if (item === 'robe') base = t.spa.robeTip;
    else if (item === 'blanket') base = t.blanketTip;
    else base = def.products.find((p) => p.item === item)?.price ?? 5;
    let menu = 1;
    for (const key of this.keys) {
      const m = VENUE_MENUS[key];
      if (m && item !== 'usher' && m.items.includes(item)) menu *= m.price;
    }
    const tier = def.tierPrice[Math.min(def.tierPrice.length - 1, this.tier)] ?? 1;
    const purse = guest ? (1 + (CLASS_BY_ID[guest.cls].tip - 1) * t.classSpend) * guest.archetype.tipMultiplier : 1;
    return Math.max(1, Math.round(base * menu * tier * purse * w.tipMultiplier()));
  }

  /** Seconds to make one (a second machine or range makes it quicker). */
  makeSeconds(item: ItemKind): number {
    const p = VENUES[this.kind].products.find((x) => x.item === item);
    const base = p?.makeSeconds ?? 0.6;
    const second = this.keys.has('station_machine') || this.keys.has('station_range') ? VENUE_TUNING.secondMachine : 1;
    return base * second;
  }

  /** A free seat in an open group (dining: a cleared table; Phase 4, the pool: nobody swims in a pool full of leaves). */
  freeSeat(): VenueSeat | null {
    if (this.kind === 'pool' && this.leaves >= VENUE_TUNING.pool.closedAt) return null;
    for (const seat of this.seats) if (seat.state === 'free' && this.open[seat.group] && !this.dirty[seat.group]) return seat;
    return null;
  }

  /** Phase 4, the spa: robed guests lying on a table waiting for their massage (none being given it by staff). */
  massageWaiting(): VenueSeat[] {
    return this.seats.filter((s) => s.stage === 'massage' && !s.order && s.guest?.outing?.seated && !s.servedBy);
  }

  /** Where the i-th guest in the queue stands (beyond the painted places they wait in a line behind). */
  queueSpot(i: number): Vec2 {
    const q = this.layout.counter?.queue ?? [];
    const p = q[Math.min(i, q.length - 1)] ?? { x: 0, z: 4 };
    return this.world(p);
  }

  /** The station pad that makes an item, in world space. */
  stationFor(item: ItemKind): Vec2 | null {
    const s = this.layout.stations.find((x) => x.item === item);
    return s ? this.world(s.pad) : null;
  }

  /** Seats waiting for this item that no staff member has taken on. */
  waitingFor(item: ItemKind): VenueSeat[] {
    return this.seats.filter((s) => s.state !== 'locked' && s.order === item && s.guest && !s.servedBy);
  }

  /** Cinema: guests sitting down waiting for the next film (not watching the one on). */
  filmWaiting(): VenueSeat[] {
    return this.seats.filter((s) => s.guest?.outing?.seated && s.views === 0);
  }

  /** Cinema: whether the projectionist should start a film now (a fair house, or the first guest has waited long). */
  filmReady(): boolean {
    if (this.filmLeft > 0) return false;
    const waiting = this.filmWaiting().length;
    if (waiting === 0) return false;
    const open = this.seats.filter((s) => this.open[s.group]).length;
    const c = this.show;
    // Phase 4: a loud play car wants its show now.
    if (this.kind === 'kids' && this.loud) return true;
    return waiting >= Math.max(1, Math.ceil(open * c.autoShare)) || this.w.time - this.waitingSince >= c.autoWait;
  }

  staffCount(role: StaffRole): number {
    return this.w.staff.members.filter((m) => m.role === role && m.carriage === this.carriage && !m.temporary).length;
  }
}

export class Venues {
  readonly list: Venue[] = [];
  /** Seconds of Happy Hour left (the bar's party meter filled up). */
  happyLeft = 0;
  /** Seconds toward the next scenic view (the dome). */
  scenicTimer = 0;

  constructor(private readonly w: World) {}

  byCarriage(index: number): Venue | null {
    return this.list.find((v) => v.carriage === index) ?? null;
  }

  ofKind(kind: VenueKind): Venue | null {
    return this.list.find((v) => v.kind === kind) ?? null;
  }

  /** A carriage joined (or the train was rebuilt from the save): a venue gets its seats, pads and takings pile. */
  addCarriage(index: number, type: CarriageType, tier: number): void {
    const plan = getLayout(type, tier);
    const layout = plan.venue;
    if (!layout) return;
    const venue = new Venue(this.w, index, layout.kind, layout, plan);
    venue.tier = tier;
    this.list.push(venue);
    const u = this.w.unlocks;
    for (const d of u.defs) {
      if (d.carriage !== index || !u.isUnlocked(d.id)) continue;
      if (d.kind === 'seat' && d.group !== undefined) venue.open[d.group] = true;
      if (d.kind === 'menu' || d.kind === 'station') venue.keys.add(d.id.split('.')[1]);
    }
    for (const seat of venue.seats) seat.state = venue.open[seat.group] ? 'free' : 'locked';
    this.createZones(venue);
    this.syncView(index);
    this.w.map.refreshWalkable();
  }

  /** What is not there yet in a carriage (tables and extras still to buy): the map lets people walk there. */
  closedProps(index: number): ReadonlySet<number> | undefined {
    const venue = this.byCarriage(index);
    return venue ? closedVenueProps(venue.plan, venue.open, venue.keys) : undefined;
  }

  /** The carriage's view was rebuilt (a refit): show what is open, dirty and bought. */
  syncView(index: number): void {
    const venue = this.byCarriage(index);
    const view = this.w.train.views[index];
    if (!venue || !view) return;
    venue.tier = view.tier;
    if (view.layout !== venue.plan && view.layout.venue) {
      // The refit's own floor plan (its furnishings; TrainState rebuilds the map round it).
      venue.plan = view.layout;
      venue.layout = view.layout.venue;
    }
    venue.layout.groups.forEach((g) => {
      view.setVenueGroupOpen(g.index, venue.open[g.index]);
      view.setVenueDirty(g.index, venue.dirty[g.index]);
    });
    view.setVenueExtras([...venue.keys]);
  }

  /** A table, stool or row bought: it pops in. */
  openGroup(carriage: number, group: number, animate: boolean): void {
    const venue = this.byCarriage(carriage);
    if (!venue || venue.open[group]) return;
    venue.open[group] = true;
    for (const seat of venue.seats) if (seat.group === group && seat.state === 'locked') seat.state = 'free';
    const view = this.w.train.views[carriage];
    view?.setVenueGroupOpen(group, true);
    this.w.map.refreshWalkable();
    if (animate && view) {
      const g = venue.layout.groups[group];
      const p = venue.world(g.tile);
      // Session 43: the table and its chairs drop into place with a bounce and a puff of dust (they used to blink in).
      const object = view.venueGroupObject(group);
      if (object) this.w.reveal.furniture(object, p);
      else this.w.particles.emit('sparkle', p.x, FLOOR_Y + 0.6, p.z, 14, 0.5);
      this.w.audio.play('pop');
    }
  }

  /** A menu or station tile bought (the pastry case fills, the piano arrives, a second machine). */
  applyKey(carriage: number, key: string, animate: boolean): void {
    const venue = this.byCarriage(carriage);
    if (!venue) return;
    venue.keys.add(key);
    this.w.train.views[carriage]?.setVenueExtras([...venue.keys]);
    this.w.map.refreshWalkable();
    if (animate) {
      const s = extraCentre(venue.plan, key) ?? venue.layout.sign ?? venue.layout.stations[0]?.pad ?? { x: 0, z: 6 };
      const p = venue.world(s);
      this.w.reveal.upgrade(this.w.train.views[carriage]?.venueExtraObject(key), p);
      this.w.audio.play('pop');
    }
  }

  /** Happy Hour's lift to tips and fares on the whole train (1 when it is not on). */
  boost(): number {
    return this.happyLeft > 0 ? VENUE_TUNING.party.boost : 1;
  }

  // ── Outings ────────────────────────────────────────────────────────────────────────────

  /** A resting guest might take an outing to a venue with room: true if they set off. */
  /** An outing to a venue that suits the time of night (`when`) and has a seat; false when none does. */
  /**
   * A venue the desk can book a table in for tonight (session 24): open in the evening with a free seat (the dome
   * only on the move), as its icon for the guest's bubble; null when there is none yet.
   */
  bookable(): IconName | null {
    for (const v of this.list) {
      if (!v.freeSeat() || !VENUES[v.kind].when.includes('evening')) continue;
      return this.venueIcon(v.kind);
    }
    return null;
  }

  tryOuting(guest: Guest, when: 'evening' | 'morning'): boolean {
    const w = this.w;
    if ((!guest.cabin && !guest.dayRider) || this.list.length === 0) return false;
    const j = w.journey;
    const lastStretch = guest.destinationStop <= j.stopSerial + 1 && j.phase !== 'stationStop';
    if (lastStretch && j.secondsToDoors < VENUE_TUNING.lastCall) return false;
    const weights: Record<string, number> = {};
    for (const v of this.list) {
      if (!v.freeSeat() || !VENUES[v.kind].when.includes(when)) continue;
      // Phase 4: the Kids' Play Car is for families with a child.
      if (VENUES[v.kind].families && guest.archetype.accessory !== 'child') continue;
      if (v.kind === 'dome' && v.queue.length >= VENUE_TUNING.cafeQueueMax) continue;
      // The dome is for the ride: nobody goes up to watch a station platform.
      if (v.kind === 'dome' && w.journey.phase !== 'onTheMove') continue;
      if (v.seats.filter((s) => s.state === 'waiting').length + v.queue.length >= VENUE_TUNING.backlog) continue;
      if (lastStretch && j.secondsToDoors < (VENUE_TUNING.lastCallLong[v.kind] ?? 0)) continue;
      // The routine (session 36): a venue they have already visited this ride weighs less, so they tour the train.
      // Owner (1 Dec: "a lot of people jump into the café… not many using the other carriages… balance it"): an emptier
      // venue draws more, so every open venue has people in it rather than one filling up.
      const open = v.seats.filter((s) => s.state !== 'locked').length;
      const taken = v.seats.filter((s) => s.guest).length;
      const empty = open > 0 ? 1 - taken / open : 0;
      weights[String(v.carriage)] = VENUES[v.kind].visitWeight * (guest.visited.has(v.kind) ? w.econ.trip.routine.revisitWeight : 1)
        * (VENUES[v.kind].families ? VENUE_TUNING.kids.familyPull : 1) * (0.25 + 1.5 * empty * empty);
    }
    const keys = Object.keys(weights);
    if (keys.length === 0) return false;
    const venue = this.byCarriage(Number(w.rng.weighted(weights)));
    if (!venue) return false;
    const seat = venue.freeSeat();
    if (!seat) return false;
    seat.state = 'reserved';
    seat.guest = guest;
    seat.order = null;
    seat.views = 0;
    guest.outing = { venue, seat, seated: false, paid: false, waitSince: 0 };
    guest.visited.add(venue.kind);
    guest.request = null;
    w.guests.setOutingState(guest, 'toVenue');
    guest.view.showMood('wait', this.venueIcon(venue.kind));
    // Session 51b: the café no longer queues at the counter; its guests sit and order at the table, like the dining car.
    if (venue.kind === 'dome') {
      venue.queue.push(guest);
      this.walkTo(guest, venue.queueSpot(venue.queue.length - 1), () => this.arriveInQueue(guest));
    } else {
      this.walkToSeat(guest);
    }
    return true;
  }

  venueIcon(kind: VenueKind): IconName {
    switch (kind) {
      case 'cafe': return iconFor(LATTE);
      case 'dining': return iconFor(MEAL);
      case 'bar': return 'cocktail';
      case 'cinema': return 'film';
      case 'kids': return 'puppet';
      case 'spa': return 'lotus';
      case 'pool': return 'pool';
      default: return 'binoculars';
    }
  }

  private walkTo(guest: Guest, spot: Vec2, onArrive: () => void, node?: string): void {
    const map = this.w.map;
    const from = map.nearestNode(guest.pos.x, guest.pos.z);
    const to = node ?? map.nearestNode(spot.x, spot.z);
    const path = from && to ? map.nav.findPath(from, to) : null;
    guest.mover.go([...(path ?? []), spot], onArrive);
  }

  private walkToSeat(guest: Guest): void {
    const outing = guest.outing;
    if (!outing) return;
    const nav = this.w.map.nav;
    const node = nav.has(outing.seat.node) ? outing.seat.node : undefined;
    const nodePos = node ? nav.position(node) : null;
    const approach = nodePos ?? outing.seat.sit;
    this.walkTo(guest, approach, () => this.sitDown(guest), node);
  }

  /** Session 40: a guest's walk to the venue ended short (see Guests.recoverWalk): they take their place anyway. */
  recoverWalk(guest: Guest): void {
    const outing = guest.outing;
    if (!outing) {
      this.w.guests.returnFromOuting(guest);
      return;
    }
    const qi = outing.venue.queue.indexOf(guest);
    if (qi >= 0) {
      const spot = outing.venue.queueSpot(qi);
      guest.pos.x = spot.x;
      guest.pos.z = spot.z;
      this.arriveInQueue(guest);
    } else {
      this.sitDown(guest);
    }
  }

  private arriveInQueue(guest: Guest): void {
    const outing = guest.outing;
    if (!outing) return;
    outing.venue.arrived.add(guest);
    if (outing.waitSince === 0) outing.waitSince = this.w.time;
    this.w.guests.setOutingState(guest, 'venueQueue');
    guest.mover.facing = outing.venue.layout.counter?.facing ?? 0;
    this.showQueueBubble(guest);
  }

  /** Session 38b: calm while they wait, cross once they have waited long (the same time as a room request). */
  private moodOf(guest: Guest): 'wait' | 'angry' {
    const since = this.waitingSince(guest);
    return since !== null && this.w.time - since >= this.w.econ.service.impatientSeconds ? 'angry' : 'wait';
  }

  private showQueueBubble(guest: Guest): void {
    const outing = guest.outing;
    if (!outing) return;
    const head = outing.venue.queue[0] === guest;
    if (outing.venue.kind === 'dome') guest.view.showMood(head ? this.moodOf(guest) : null, 'binoculars');
  }

  /** The queue moved up one: everyone steps forward to their new place. */
  private reflowQueue(venue: Venue): void {
    venue.queue.forEach((g, i) => {
      venue.arrived.delete(g);
      this.walkTo(g, venue.queueSpot(i), () => this.arriveInQueue(g));
    });
  }

  private sitDown(guest: Guest): void {
    const w = this.w;
    const outing = guest.outing;
    if (!outing) return;
    const { venue, seat } = outing;
    guest.pos.x = seat.sit.x;
    guest.pos.z = seat.sit.z;
    outing.seated = true;
    // Final audit (B01): a swimmer is in the water from the moment they arrive. They used to be left 'seated' while
    // their seat was 'consuming', so the swim's clock never ran: nobody climbed out, asked for a towel or paid, and the
    // Lifeguard could only be earned by skimming.
    w.guests.setOutingState(guest, venue.kind === 'dome' || venue.kind === 'pool' ? 'consuming' : 'seated');
    seat.timer = 0;
    if (venue.kind === 'dining' || venue.kind === 'bar' || venue.kind === 'cafe') {
      seat.order = w.rng.pick(venue.products());
      seat.orderAt = w.time;
      seat.state = 'waiting';
      guest.view.showMood('wait', iconFor(seat.order));
      guest.view.act('wave', w.econ.guests.waveSeconds);
      w.audio.play('bloop');
    } else if (isShow(venue.kind)) {
      // Settles in for the next film (the one on, if any, is half over: they wait for the next). Phase 4: the play
      // car's children the same, for the next puppet show.
      seat.state = 'consuming';
      seat.views = 0;
      outing.waitSince = w.time;
      if (venue.filmWaiting().length === 1) venue.waitingSince = w.time;
      guest.view.showMood('wait', venue.show.icon);
    } else if (venue.kind === 'spa') {
      // Phase 4: they lie down and wait for a robe first, then the massage.
      seat.order = 'robe';
      seat.orderAt = w.time;
      seat.state = 'waiting';
      seat.stage = null;
      seat.massaged = 0;
      guest.view.showMood('wait', 'robe');
      w.audio.play('bloop');
    } else if (venue.kind === 'pool') {
      // Phase 4: in for a swim (the towel comes once they climb out onto their lounger).
      seat.state = 'consuming';
      seat.stage = null;
      guest.view.showBubble(null);
    } else {
      seat.state = 'consuming';
      guest.view.showBubble(null);
    }
  }

  /** Every frame for a guest on an outing. */
  thinkGuest(guest: Guest, dt: number): void {
    const outing = guest.outing;
    if (!outing) return;
    const { venue, seat } = outing;
    // Session 27: nobody waits for ever. Kept waiting past the venue's patience, a guest gives up on a popcorn or a
    // blanket and stays, or gives up on the visit and goes back to their room; either way it is a service they
    // never got (a smaller tip when they get off).
    const since = this.waitingSince(guest);
    if (since !== null && this.w.time - since > VENUE_TUNING.patience) {
      if (guest.state === 'consuming' && seat.order) {
        seat.order = null;
        seat.servedBy = null;
        this.w.guests.unhappy(guest);
      } else {
        this.w.guests.unhappy(guest);
        this.abandon(guest);
        this.w.guests.returnFromOuting(guest);
        return;
      }
    }
    if (guest.state === 'venueQueue') {
      this.showQueueBubble(guest);
      return;
    }
    if (guest.state === 'seated') {
      // Waiting to be served: the bubble stays up (Phase 4: the spa's guest in a robe, waiting for the massage).
      if (seat.order) guest.view.showMood(this.moodOf(guest), iconFor(seat.order));
      else if (seat.stage === 'massage') guest.view.showMood(this.moodOf(guest), 'lotus');
      return;
    }
    if (guest.state === 'consuming') {
      seat.timer += dt;
      if (venue.kind === 'dome') {
        // Watching: views come round on their own (update); a blanket asked for shows its bubble.
        guest.view.showMood(seat.order ? this.moodOf(guest) : null, seat.order ? iconFor(seat.order) : null);
        return;
      }
      if (isShow(venue.kind)) {
        // Waiting for the film (a little reel), watching it, or wanting popcorn (Phase 4: a puppet show, and gelato).
        if (seat.order) guest.view.showMood(this.moodOf(guest), iconFor(seat.order));
        else guest.view.showMood(seat.views === 0 ? this.moodOf(guest) : null, venue.show.icon);
        return;
      }
      if (venue.kind === 'pool' && seat.timer >= VENUES.pool.consumeSeconds) {
        // Phase 4: out of the water and onto the lounger, wanting a towel.
        this.climbOut(guest);
        return;
      }
      if (seat.timer >= VENUES[venue.kind].consumeSeconds) this.finish(guest);
    }
  }

  /** Done: pay (if not yet), leave the table as it is (dining: plates to clear), go back to the cabin. */
  private finish(guest: Guest): void {
    const w = this.w;
    const outing = guest.outing;
    if (!outing) return;
    const { venue, seat } = outing;
    if (!outing.paid && venue.kind !== 'dome' && venue.kind !== 'spa' && venue.kind !== 'pool') this.pay(guest);
    // A popcorn asked for and never brought before the film ended: they go back unhappy (session 27).
    if (seat.order) w.guests.unhappy(guest);
    else {
      guest.view.showMood('love');
      w.particles.emit('heart', guest.pos.x, FLOOR_Y + 1.4, guest.pos.z, 4, 0.2);
    }
    this.leave(guest);
  }

  /** What they had is paid for, straight into the wallet. */
  private pay(guest: Guest): number {
    const w = this.w;
    const outing = guest.outing;
    if (!outing || outing.paid) return 0;
    const { venue } = outing;
    const item = outing.item ?? VENUES[venue.kind].products[0]?.item ?? 'latte';
    const amount = venue.priceFor(item, guest);
    // Session 43 (owner: "get paid when customer is sitting on the table and get their order… do it for both
    // dinner, bar, cafe, lounge"): every venue pays straight into the wallet as the order is handed over.
    w.cash.payDirect(amount, guest.pos.x, guest.pos.z, `venue:${venue.kind}`);
    outing.paid = true;
    if (venue.kind === 'bar') this.addParty(venue);
    return amount;
  }

  /**
   * When the guest began waiting for something here that is not theirs yet: their place in the queue, their order
   * at a table, a popcorn or a blanket, or the film to start. Null when they are not waiting (walking there, or
   * already served and enjoying it).
   */
  private waitingSince(guest: Guest): number | null {
    const outing = guest.outing;
    if (!outing) return null;
    const { venue, seat } = outing;
    if (guest.state === 'venueQueue') return outing.waitSince || null;
    if (!outing.seated) return null;
    if (isShow(venue.kind) && seat.views === 0) return outing.waitSince || null;
    if (seat.order) return seat.orderAt;
    // Phase 4: robed and waiting for the massage.
    if (seat.stage === 'massage') return seat.orderAt;
    return null;
  }

  /**
   * Session 27: the guest leaves the venue now, whatever they were doing (their stop has come, or they gave up).
   * Whatever they had is paid for; their place in the queue or their seat is freed (a table they ate at waits to be
   * cleared). True if they were still waiting for something long enough to mind (a smaller tip when they get off).
   */
  abandon(guest: Guest): boolean {
    const w = this.w;
    const outing = guest.outing;
    if (!outing) return false;
    const { venue, seat } = outing;
    const since = this.waitingSince(guest);
    const minded = since !== null && w.time - since >= w.econ.guests.unmetAfterSeconds;
    const served = guest.state === 'consuming';
    if (served && PAYS_ON_SERVE.has(venue.kind)) this.pay(guest);
    const qi = venue.queue.indexOf(guest);
    if (qi >= 0) {
      venue.queue.splice(qi, 1);
      venue.arrived.delete(guest);
      this.reflowQueue(venue);
    }
    if (seat.guest === guest) {
      if ((served || seat.stage === 'towel') && CLEARS.has(venue.kind)) this.releaseSeat(venue, seat);
      else {
        seat.guest = null;
        seat.order = null;
        seat.servedBy = null;
        seat.views = 0;
        seat.stage = null;
        seat.massaged = 0;
        if (seat.state !== 'dirty') seat.state = venue.open[seat.group] ? 'free' : 'locked';
      }
    }
    guest.outing = null;
    // Off the chair and onto the floor beside it.
    const nav = w.map.nav;
    const node = outing.seated && nav.has(seat.node) ? nav.position(seat.node) : null;
    if (node) {
      guest.pos.x = node.x;
      guest.pos.z = node.z;
    }
    guest.view.showBubble(null);
    return minded;
  }

  /** The guest gets up and goes back to bed; their seat frees (a dining table waits to be cleared). */
  private leave(guest: Guest): void {
    const outing = guest.outing;
    if (!outing) return;
    const { venue, seat } = outing;
    this.releaseSeat(venue, seat);
    guest.outing = null;
    // Off the chair and onto the floor beside it.
    const nav = this.w.map.nav;
    const node = nav.has(seat.node) ? nav.position(seat.node) : null;
    if (node) {
      guest.pos.x = node.x;
      guest.pos.z = node.z;
    }
    this.w.guests.returnFromOuting(guest);
  }

  private releaseSeat(venue: Venue, seat: VenueSeat): void {
    seat.guest = null;
    seat.order = null;
    seat.servedBy = null;
    seat.views = 0;
    seat.stage = null;
    seat.massaged = 0;
    if (CLEARS.has(venue.kind)) {
      venue.dirty[seat.group] = true;
      seat.state = 'dirty';
      this.w.train.views[venue.carriage]?.setVenueDirty(seat.group, true);
    } else {
      seat.state = venue.open[seat.group] ? 'free' : 'locked';
    }
  }

  /** A guest is gone (destroyed): nothing of theirs is left reserved. */
  releaseGuest(guest: Guest): void {
    const outing = guest.outing;
    if (!outing) return;
    const { venue, seat } = outing;
    const qi = venue.queue.indexOf(guest);
    if (qi >= 0) {
      venue.queue.splice(qi, 1);
      venue.arrived.delete(guest);
      this.reflowQueue(venue);
    }
    if (seat.guest === guest) {
      seat.guest = null;
      seat.order = null;
      seat.servedBy = null;
      seat.stage = null;
      seat.massaged = 0;
      if (seat.state !== 'dirty') seat.state = venue.open[seat.group] ? 'free' : 'locked';
    }
    guest.outing = null;
  }

  /** Phase 4, the pool: the swim is over; they climb out onto their lounger and wait for a towel. */
  private climbOut(guest: Guest): void {
    const w = this.w;
    const outing = guest.outing;
    if (!outing) return;
    const { seat } = outing;
    const rest = seat.layout.rest;
    if (rest) {
      guest.pos.x = rest.x;
      guest.pos.z = rest.z + outing.venue.originZ;
    }
    seat.state = 'waiting';
    seat.stage = 'towel';
    seat.order = 'towel';
    seat.orderAt = w.time;
    w.guests.setOutingState(guest, 'seated');
    guest.view.showMood('wait', 'towel');
    w.particles.emit('steam', guest.pos.x, FLOOR_Y + 0.6, guest.pos.z, 4, 0.2);
    w.audio.play('bloop');
  }

  // ── Serving ────────────────────────────────────────────────────────────────────────────

  /** The dome's rope: the head of the queue is shown in (a small ticket) and goes to a seat. */
  private serveCounter(venue: Venue, actor: Actor): boolean {
    const w = this.w;
    const guest = venue.queue[0];
    const outing = guest?.outing;
    if (!guest || !outing || !venue.arrived.has(guest)) return false;
    const amount = venue.priceFor('usher', guest);
    w.cash.payDirect(amount, guest.pos.x, guest.pos.z, `venue:${venue.kind}`);
    this.served(venue, guest, 'usher', amount, actor);
    venue.queue.shift();
    venue.arrived.delete(guest);
    if (venue.queueServer && !venue.queueServer.task) venue.queueServer = null;
    guest.view.showBubble(null);
    this.reflowQueue(venue);
    this.walkToSeat(guest);
    w.guests.setOutingState(guest, 'toVenue');
    return true;
  }

  /** At a table, stool or dome row: hand over what someone there is waiting for, or clear the plates. */
  private serveAt(venue: Venue, pad: Vec2, actor: Actor, zone: Zone, dt: number): boolean {
    const w = this.w;
    const seats = venue.seats.filter((s) => s.serve && Math.abs(s.serve.x - pad.x) < 0.05 && Math.abs(s.serve.z - pad.z) < 0.05);
    for (const seat of seats) {
      if (!seat.guest || !seat.order || !actor.stack.has(seat.order)) continue;
      const guest = seat.guest;
      const item = seat.order;
      actor.stack.remove(item, () => tmp.set(seat.sit.x, FLOOR_Y + 0.9, seat.sit.z));
      seat.order = null;
      seat.servedBy = null;
      if (guest.outing) guest.outing.item = item;
      if (item === 'popcorn') {
        // The cinema: popcorn for the film (paid now; they stay for the rest of it).
        const amount = venue.priceFor('popcorn', guest);
        w.cash.payDirect(amount, seat.sit.x, seat.sit.z, `venue:${venue.kind}`);
        this.served(venue, guest, item, amount, actor);
        guest.view.act('sip', 4);
      } else if (item === 'robe') {
        // Phase 4, the spa: robed, they wait for the massage (a small tip for the robe).
        const amount = venue.priceFor('robe', guest);
        w.cash.payDirect(amount, seat.sit.x, seat.sit.z, `venue:${venue.kind}`);
        seat.stage = 'massage';
        seat.orderAt = w.time;
        seat.massaged = 0;
        guest.view.showMood('wait', 'lotus');
        this.served(venue, guest, item, amount, actor);
      } else if (item === 'towel' && venue.kind === 'pool') {
        // Phase 4, the pool: the towel, and the swim is paid as it is handed over.
        const amount = venue.priceFor('swim', guest);
        w.cash.payDirect(amount, seat.sit.x, seat.sit.z, `venue:${venue.kind}`);
        if (guest.outing) guest.outing.paid = true;
        this.served(venue, guest, item, amount, actor);
        guest.view.act('hug', 1.2);
        this.finish(guest);
      } else if (item === 'blanket') {
        // The dome: a blanket for the view (a tip now; they stay for the rest of it).
        const amount = venue.priceFor('blanket', guest);
        w.cash.payDirect(amount, seat.sit.x, seat.sit.z, `venue:${venue.kind}`);
        this.served(venue, guest, item, amount, actor);
        guest.view.act('hug', w.econ.guests.enjoySeconds);
      } else {
        seat.state = 'consuming';
        seat.timer = 0;
        w.guests.setOutingState(guest, 'consuming');
        // Session 38: dinner is paid as it is served, straight into the wallet; session 43: a drink at the bar too.
        const amount = PAYS_ON_SERVE.has(venue.kind) ? this.pay(guest) : 0;
        this.served(venue, guest, item, amount, actor);
        guest.view.act('sip', VENUES[venue.kind].consumeSeconds);
      }
      return true;
    }
    // Phase 4, the spa: the massage, three seconds at the table.
    const robed = seats.find((st) => st.stage === 'massage' && !st.order && st.guest?.outing?.seated && (!st.servedBy || st.servedBy === actor));
    if (venue.kind === 'spa' && robed && robed.guest) {
      const seconds = VENUE_TUNING.spa.massageSeconds;
      robed.massaged += dt * actor.workMultiplier;
      zone.progress = Math.min(1, robed.massaged / seconds);
      actor.view.act('stamp', 0.3);
      if (robed.massaged < seconds) return true;
      zone.progress = 0;
      const guest = robed.guest;
      robed.stage = null;
      robed.massaged = 0;
      robed.state = 'consuming';
      robed.timer = 0;
      w.guests.setOutingState(guest, 'consuming');
      const amount = venue.priceFor('massage', guest);
      w.cash.payDirect(amount, robed.sit.x, robed.sit.z, `venue:${venue.kind}`);
      if (guest.outing) guest.outing.paid = true;
      w.particles.emit('sparkle', robed.sit.x, FLOOR_Y + 1.0, robed.sit.z, 10, 0.3);
      this.served(venue, guest, 'massage', amount, actor);
      w.events.emit('venue.massage', { byPlayer: actor.isPlayer, fee: amount });
      return true;
    }
    // Dining: plates left on the table (Phase 4: the spa's table, fresh towels for the next guest).
    const group = seats[0]?.group;
    if (CLEARS.has(venue.kind) && group !== undefined && venue.dirty[group]) {
      const clearSeconds = venue.kind === 'spa' ? VENUE_TUNING.spa.towelSeconds : VENUE_TUNING.clearSeconds;
      zone.timer += dt * actor.workMultiplier;
      zone.progress = Math.min(1, zone.timer / clearSeconds);
      if (actor.isPlayer || actor.view) actor.view.act('sweep', 0.3);
      if (zone.timer < clearSeconds) return true;
      zone.timer = 0;
      zone.progress = 0;
      venue.dirty[group] = false;
      venue.clearing[group] = null;
      for (const s of venue.seats) if (s.group === group && s.state === 'dirty') s.state = 'free';
      w.train.views[venue.carriage]?.setVenueDirty(group, false);
      w.particles.emit('sparkle', pad.x, FLOOR_Y + 0.8, pad.z, 8, 0.3);
      w.audio.play('pop', { volume: 0.6 });
      // Session 26: stars fly only from what the player did (staff work counts quietly; a screen of flying stars was noise).
      w.addStars(VENUE_TUNING.stars, 'venue', actor.isPlayer ? pad : undefined);
      w.events.emit('venue.cleared', { kind: venue.kind, byPlayer: actor.isPlayer });
      return true;
    }
    return false;
  }

  private served(venue: Venue, guest: Guest, item: ItemKind | 'usher' | 'film' | 'show' | 'massage', amount: number, actor: Actor): void {
    const w = this.w;
    guest.view.bounce(0.8);
    w.particles.emit('heart', guest.pos.x, FLOOR_Y + 1.5, guest.pos.z, 4, 0.2);
    w.audio.play('heart', { volume: 0.7 });
    // A flat star per service (class stars are for the rooms: a royal latte is still one latte).
    w.addStars(VENUE_TUNING.stars, 'venue', actor.isPlayer ? guest.pos : undefined);
    w.events.emit('venue.served', { kind: venue.kind, item, amount, x: guest.pos.x, z: guest.pos.z, byPlayer: actor.isPlayer });
  }

  /** A drink paid for at the bar: the party meter fills, and at the top it is Happy Hour. */
  private addParty(venue: Venue): void {
    const w = this.w;
    const t = VENUE_TUNING.party;
    venue.party += venue.keys.has('station_piano') ? t.piano : 1;
    if (venue.party < t.goal) return;
    venue.party = 0;
    // Fix list 4.8: the jukebox keeps the party going longer.
    const seconds = t.seconds * (venue.keys.has('station_jukebox') ? t.jukebox : 1);
    this.happyLeft = seconds;
    const sign = venue.layout.sign ? venue.world(venue.layout.sign) : { x: 0, z: venue.originZ + 6 };
    w.particles.emit('confetti', sign.x, FLOOR_Y + 1.6, sign.z, 40, 0.8);
    // A party, not a reward jingle (fix list 7.1: it comes round often): a chime and a sparkle.
    w.audio.play('chime');
    w.ui.floatIcon('party', sign.x, FLOOR_Y + 2.2, sign.z, 'star');
    w.events.emit('venue.happyHour', { seconds });
  }

  /** The views from the dome, while the train is moving: every seated guest's "wow" pays. */
  private scenic(venue: Venue): void {
    const w = this.w;
    let total = 0;
    let guests = 0;
    for (const seat of venue.seats) {
      const guest = seat.guest;
      if (!guest || seat.state !== 'consuming' || !guest.outing?.seated) continue;
      const amount = venue.priceFor('scenic', guest);
      w.cash.payDirect(amount, seat.sit.x, seat.sit.z, `venue:${venue.kind}`);
      w.ui.floatIcon('binoculars', seat.sit.x, FLOOR_Y + 1.9, seat.sit.z, 'star');
      w.particles.emit('sparkle', seat.sit.x, FLOOR_Y + 1.4, seat.sit.z, 6, 0.3);
      total += amount;
      guests++;
      seat.views++;
      if (seat.views >= VENUE_TUNING.viewsPerVisit && !seat.order) this.finishDome(guest);
      else if (!seat.order && w.rng.chance(VENUE_TUNING.blanketChance)) {
        seat.order = 'blanket';
        seat.orderAt = w.time;
      }
    }
    if (guests > 0) {
      w.audio.play('sparkle', { pitch: 1.15 });
      w.addStars(VENUE_TUNING.stars * guests, 'venue');
      w.events.emit('venue.scenic', { guests, amount: total });
    }
  }

  private finishDome(guest: Guest): void {
    guest.view.showMood('love');
    this.leave(guest);
  }

  /**
   * The cinema: the film starts for everyone seated (those who come in during it wait for the next). Some of them
   * would like popcorn. False if nobody is there to watch.
   */
  private startFilm(venue: Venue, actor: Actor): boolean {
    const w = this.w;
    const audience = venue.filmWaiting();
    if (audience.length === 0 || venue.filmLeft > 0) return false;
    const c = venue.show;
    venue.filmLeft = c.length;
    for (const seat of audience) {
      seat.views = 1;
      if (!seat.order && w.rng.chance(c.orderChance)) {
        seat.order = c.order;
        seat.orderAt = w.time;
      }
    }
    const p = venue.layout.projector ? venue.world(venue.layout.projector) : { x: 0, z: venue.originZ + 9 };
    w.particles.emit('sparkle', p.x, FLOOR_Y + 1.2, p.z, 10, 0.4);
    w.audio.play('sparkle', { pitch: venue.kind === 'kids' ? 1.2 : 0.85 });
    w.events.emit('venue.served', { kind: venue.kind, item: venue.kind === 'kids' ? 'show' : 'film', amount: 0, x: p.x, z: p.z, byPlayer: actor.isPlayer });
    return true;
  }

  /** The film ends: every seat that watched it pays its ticket and goes back to bed happy. */
  private endFilm(venue: Venue): void {
    const w = this.w;
    venue.filmLeft = 0;
    let total = 0;
    let guests = 0;
    for (const seat of venue.seats) {
      const guest = seat.guest;
      const outing = guest?.outing;
      if (!guest || !outing?.seated || seat.views !== 1) continue;
      const amount = venue.priceFor(venue.show.charge, guest);
      w.cash.payDirect(amount, seat.sit.x, seat.sit.z, `venue:${venue.kind}`);
      w.ui.floatIcon(venue.show.icon, seat.sit.x, FLOOR_Y + 1.9, seat.sit.z, 'star');
      outing.paid = true;
      total += amount;
      guests++;
      this.finish(guest);
    }
    if (venue.filmWaiting().length > 0) venue.waitingSince = w.time;
    if (guests > 0) {
      w.audio.play('heart', { volume: 0.8 });
      w.addStars(VENUE_TUNING.stars * guests, 'venue');
      w.events.emit('venue.film', { guests, amount: total });
    }
  }

  update(dt: number): void {
    const w = this.w;
    if (this.happyLeft > 0) this.happyLeft = Math.max(0, this.happyLeft - dt);
    const dome = this.ofKind('dome');
    if (dome && w.journey.phase === 'onTheMove') {
      this.scenicTimer += dt;
      if (this.scenicTimer >= VENUE_TUNING.scenicEverySeconds) {
        this.scenicTimer = 0;
        this.scenic(dome);
      }
    }
    for (const v of this.list) {
      // The bar's party meter and the dome's next view, on their signs.
      const view = w.train.views[v.carriage];
      if (isShow(v.kind)) {
        if (v.filmLeft > 0) {
          v.filmLeft = Math.max(0, v.filmLeft - dt);
          if (v.filmLeft === 0) this.endFilm(v);
        }
        const share = v.filmLeft > 0 ? 1 - v.filmLeft / v.show.length : -1;
        if (v.kind === 'cinema') view?.setVenueFilm(share);
        else view?.setVenueShow(share);
      }
      if (v.kind === 'kids') this.updateNoise(v, dt);
      if (v.kind === 'pool') this.updateLeaves(v, dt);
      if (!view) continue;
      if (v.kind === 'bar') view.setVenueSign('party', this.happyLeft > 0 ? 1 : v.party / VENUE_TUNING.party.goal, this.happyLeft > 0);
      if (v.kind === 'dome') view.setVenueSign('binoculars', this.scenicTimer / VENUE_TUNING.scenicEverySeconds, false);
      if (v.kind === 'kids') view.setVenueSign('noise', v.noise, v.loud);
      if (v.kind === 'pool') view.setPoolLeaves(v.leaves);
    }
  }

  /**
   * Phase 4, the Kids' Play Car: children waiting for a show get louder; a show quietens them. Loud, the cabins next
   * door hear it (their guests frown and tip less: `nearbyTip`, once a ride); calm again, it is logged with how long it
   * lasted (`venue.noise`).
   */
  private updateNoise(v: Venue, dt: number): void {
    const w = this.w;
    const k = VENUE_TUNING.kids;
    const waiting = v.filmWaiting().length;
    if (v.filmLeft > 0) v.noise = Math.max(0, v.noise - k.quietPerSecond * dt);
    else v.noise = Math.min(1, v.noise + k.noisePerChild * waiting * dt);
    if (!v.loud && v.noise >= k.loud) {
      v.loud = true;
      v.loudSince = w.time;
      w.events.emit('venue.noise', { loud: true, seconds: 0 });
      const sign = v.layout.sign ? v.world(v.layout.sign) : { x: 0, z: v.originZ + 4 };
      w.ui.floatIcon('noise', sign.x, FLOOR_Y + 2.0, sign.z, 'miss');
      w.audio.play('grumble', { volume: 0.5 });
    } else if (v.loud && v.noise <= k.calm) {
      v.loud = false;
      w.events.emit('venue.noise', { loud: false, seconds: w.time - v.loudSince });
    }
    if (!v.loud) return;
    // The guests in the carriages either side, in their rooms, hear it.
    for (const g of w.guests.list) {
      const cabin = g.cabin;
      if (!cabin || g.noiseHeard || Math.abs(cabin.carriage - v.carriage) !== 1 || !g.inCabin) continue;
      g.noiseHeard = true;
      g.tipBoost *= k.nearbyTip;
      g.view.showMood('angry', 'noise');
      w.feedback.nudge(-0.02);
    }
  }

  /** Phase 4, the Pool Car: leaves blow in while the train moves (and more with every swimmer), settling on the water. */
  private updateLeaves(v: Venue, dt: number): void {
    const p = VENUE_TUNING.pool;
    const swimmers = v.seats.filter((st) => st.state === 'consuming').length;
    const moving = this.w.journey.phase === 'onTheMove' ? p.leafRate : p.leafRate * 0.3;
    v.leaves = Math.min(1, v.leaves + (moving + p.leafPerSwimmer * swimmers) * dt);
  }

  /** Phase 4, the pool's skimmer: stand there and the leaves come off the water. */
  private skim(venue: Venue, actor: Actor, zone: Zone, dt: number): boolean {
    const w = this.w;
    if (venue.leaves < 0.05) {
      zone.timer = 0;
      zone.progress = 0;
      return false;
    }
    const seconds = VENUE_TUNING.pool.skimSeconds;
    if (zone.timer === 0) venue.skimFrom = venue.leaves;
    venue.skimPending = true;
    zone.timer += dt * actor.workMultiplier;
    zone.progress = Math.min(1, zone.timer / seconds);
    // The long net over the water, the leaves coming off as the ring fills (they used to vanish all at once).
    actor.view.act('skim', 0.3);
    venue.leaves = Math.max(0.05, venue.skimFrom * (1 - zone.progress));
    // A few leaves lifting off the water as it goes (placed from the timer: no game randomness is used).
    const pond = venue.layout.water;
    const beat = Math.floor(zone.timer * 6);
    if (pond && beat !== Math.floor((zone.timer - dt * actor.workMultiplier) * 6)) {
      const f = (beat * 0.618) % 1;
      const g = (beat * 0.381 + 0.5) % 1;
      const wx = pond.x0 + 0.3 + f * Math.max(0.1, pond.x1 - pond.x0 - 0.6);
      const wz = pond.z0 + 0.3 + g * Math.max(0.1, pond.z1 - pond.z0 - 0.6);
      const p = venue.world({ x: wx, z: wz });
      w.particles.emit('mote', p.x, FLOOR_Y + 0.1, p.z, 2, 0.4);
    }
    if (zone.timer < seconds) return true;
    zone.timer = 0;
    zone.progress = 0;
    venue.leaves = 0;
    venue.skimPending = false;
    const water = venue.layout.water;
    const c = water ? venue.world({ x: (water.x0 + water.x1) / 2, z: (water.z0 + water.z1) / 2 }) : { x: 0, z: venue.originZ + 8 };
    w.particles.emit('sparkle', c.x, FLOOR_Y + 0.3, c.z, 18, 1.2);
    w.audio.play('done');
    w.addStars(VENUE_TUNING.stars, 'venue', actor.isPlayer ? c : undefined);
    w.events.emit('venue.served', { kind: 'pool', item: 'skim', amount: 0, x: c.x, z: c.z, byPlayer: actor.isPlayer });
    w.events.emit('venue.skimmed', { byPlayer: actor.isPlayer });
    return true;
  }

  // ── Demand, guidance, staff ────────────────────────────────────────────────────────────

  /** How many of an item the train's venues are waiting for (not already on their way with staff). */
  need(kind: ItemKind): number {
    let n = 0;
    for (const v of this.list) {
      n += v.waitingFor(kind).length;
    }
    return Math.max(0, n);
  }

  /** Where to take what the player holds: the café counter or the seat waiting for it. */
  deliverPoint(items: readonly ItemKind[], from: Vec2): Vec2 | null {
    let best: Vec2 | null = null;
    let bestD = Infinity;
    for (const v of this.list) {
      for (const seat of v.seats) {
        if (!seat.order || !seat.serve || !items.includes(seat.order) || !seat.guest) continue;
        const d = Math.abs(seat.serve.z - from.z);
        if (d < bestD) {
          bestD = d;
          best = seat.serve;
        }
      }
    }
    return best;
  }

  /** The next venue job for the player (none where a staff member has it in hand). */
  playerJob(from: Vec2, only?: ReadonlySet<string>): { reason: 'fetch' | 'clean' | 'desk'; target: Vec2 } | null {
    const w = this.w;
    let best: { reason: 'fetch' | 'clean' | 'desk'; target: Vec2 } | null = null;
    let bestD = Infinity;
    const offer = (reason: 'fetch' | 'clean' | 'desk', target: Vec2 | null): void => {
      if (!target) return;
      const d = Math.abs(target.z - from.z) + Math.abs(target.x - from.x) * 0.5;
      if (d < bestD) {
        bestD = d;
        best = { reason, target };
      }
    };
    for (const v of this.list) {
      if (only && !only.has(v.kind)) continue;
      if (v.kind === 'cafe' && v.staffCount('barista') === 0) {
        for (const item of v.products()) if (v.waitingFor(item).length > 0 && w.demand.playerWants(item) > 0) offer('fetch', v.stationFor(item));
      }
      if (v.kind === 'dining') {
        if (v.waitingFor(MEAL).length > 0 && v.staffCount('waiter') === 0 && w.demand.playerWants(MEAL) > 0) offer('fetch', v.pass > 0 && v.layout.pass ? v.world(v.layout.pass) : v.stationFor(MEAL));
        if (v.staffCount('waiter') === 0) {
          const dirty = v.seats.find((s) => s.state === 'dirty' && s.serve && !v.clearing[s.group]);
          if (dirty?.serve) offer('clean', dirty.serve);
        }
      }
      if (v.kind === 'bar' && v.staffCount('bartender') === 0 && v.waitingFor('cocktail').length > 0 && w.demand.playerWants('cocktail') > 0) offer('fetch', v.stationFor('cocktail'));
      if (v.kind === 'dome' && v.staffCount('host') === 0) {
        if (v.queue[0] && v.arrived.has(v.queue[0]) && v.layout.counter) offer('desk', v.world(v.layout.counter.pad));
        if (v.waitingFor('blanket').length > 0 && w.demand.playerWants('blanket') > 0) offer('fetch', v.stationFor('blanket'));
      }
      if (isShow(v.kind) && v.staffCount(v.kind === 'kids' ? 'entertainer' : 'projectionist') === 0) {
        const order = v.show.order;
        if (v.filmReady() && v.layout.projector) offer('desk', v.world(v.layout.projector));
        if (v.waitingFor(order).length > 0 && w.demand.playerWants(order) > 0) offer('fetch', v.stationFor(order));
      }
      // Phase 4: the spa (robes, massages, fresh towels) and the pool (towels, the skimmer), until their helpers come.
      if (v.kind === 'spa' && v.staffCount('masseur') === 0) {
        if (v.waitingFor('robe').length > 0 && w.demand.playerWants('robe') > 0) offer('fetch', v.stationFor('robe'));
        const robed = v.massageWaiting()[0];
        if (robed?.serve) offer('desk', robed.serve);
        const dirty = v.seats.find((st) => st.state === 'dirty' && st.serve && !v.clearing[st.group]);
        if (dirty?.serve) offer('clean', dirty.serve);
      }
      if (v.kind === 'pool' && v.staffCount('lifeguard') === 0) {
        if (v.waitingFor('towel').length > 0 && w.demand.playerWants('towel') > 0) offer('fetch', v.stationFor('towel'));
        if (v.wantsSkim && v.layout.skim) offer('clean', v.world(v.layout.skim));
      }
    }
    return best;
  }

  /** A staff member of a venue looks for their next job (null: nothing to do). */
  taskFor(m: StaffMember): VenueTask | null {
    const venue = this.byCarriage(m.carriage);
    if (!venue) return null;
    switch (m.role) {
      case 'barista': return this.baristaTask(venue, m);
      case 'chef': return this.chefTask(venue);
      case 'waiter': return this.waiterTask(venue, m);
      case 'bartender': return this.serveTask(venue, m, 'cocktail');
      case 'host': return this.hostTask(venue, m);
      case 'projectionist': return this.projectionistTask(venue, m);
      case 'entertainer': return this.projectionistTask(venue, m);
      case 'masseur': return this.masseurTask(venue, m);
      case 'lifeguard': return this.lifeguardTask(venue, m);
      default: return null;
    }
  }

  /** The barista brews what a table is waiting for and takes it over (session 51b: served at the table). */
  private baristaTask(venue: Venue, m: StaffMember): VenueTask | null {
    return this.serveTask(venue, m, LATTE) ?? this.serveTask(venue, m, PASTRY);
  }

  /** Phase 4, the masseur: robes to the tables, the massages, then fresh towels on the tables left. */
  private masseurTask(venue: Venue, m: StaffMember): VenueTask | null {
    const robed = venue.massageWaiting()[0];
    if (robed?.serve) {
      robed.servedBy = m;
      return {
        label: 'massage', icon: 'lotus',
        steps: [
          { kind: 'goto', target: robed.serve },
          { kind: 'stand', until: () => robed.stage !== 'massage' || !robed.guest, timeout: VENUE_TUNING.spa.massageSeconds / Math.max(0.3, m.workMultiplier) + 3 },
        ],
        release: () => { if (robed.servedBy === m) robed.servedBy = null; },
      };
    }
    const robe = this.serveTask(venue, m, 'robe');
    if (robe) return robe;
    return this.clearTask(venue, m, 'towel');
  }

  /** Phase 4, the lifeguard: skims a leafy pool, hands out towels. */
  private lifeguardTask(venue: Venue, m: StaffMember): VenueTask | null {
    const skim = venue.layout.skim ? venue.world(venue.layout.skim) : null;
    if (skim && venue.wantsSkim && !venue.queueServer) {
      venue.queueServer = m;
      return {
        label: 'skim', icon: 'net',
        steps: [
          { kind: 'goto', target: skim },
          { kind: 'stand', until: () => venue.leaves < 0.05, timeout: VENUE_TUNING.pool.skimSeconds / Math.max(0.3, m.workMultiplier) + 3 },
        ],
        release: () => { if (venue.queueServer === m) venue.queueServer = null; },
      };
    }
    return this.serveTask(venue, m, 'towel');
  }

  /** A table to see to after its guest (the dining car's plates, the spa's towels). */
  private clearTask(venue: Venue, m: StaffMember, icon: IconName): VenueTask | null {
    const dirty = venue.seats.find((st) => st.state === 'dirty' && st.serve && !venue.clearing[st.group]);
    if (!dirty?.serve) return null;
    const group = dirty.group;
    venue.clearing[group] = m;
    return {
      label: 'clear', icon,
      steps: [
        { kind: 'goto', target: dirty.serve },
        { kind: 'stand', until: () => !venue.dirty[group], timeout: 4 },
      ],
      release: () => { if (venue.clearing[group] === m) venue.clearing[group] = null; },
    };
  }

  private chefTask(venue: Venue): VenueTask | null {
    const stove = venue.stationFor(MEAL);
    if (!stove || this.chefPending(venue) <= 0 || venue.pass >= VENUE_TUNING.passMax) return null;
    return {
      label: 'cook', icon: iconFor(MEAL),
      steps: [
        { kind: 'goto', target: stove },
        { kind: 'stand', until: () => this.chefPending(venue) <= 0 || venue.pass >= VENUE_TUNING.passMax, timeout: 20 },
      ],
      release: () => undefined,
    };
  }

  /** Plates still to cook: diners waiting, less what is on the pass and in someone's hands. */
  chefPending(venue: Venue): number {
    let held = this.w.player.stack.countOf(MEAL);
    for (const s of this.w.staff.members) held += s.stack.countOf(MEAL);
    const waiting = venue.seats.filter((s) => s.order === MEAL && s.guest).length;
    return waiting - venue.pass - held;
  }

  private waiterTask(venue: Venue, m: StaffMember): VenueTask | null {
    const seat = venue.waitingFor(MEAL)[0];
    const chef = venue.staffCount('chef') > 0;
    if (seat && seat.serve && (venue.pass > 0 || m.stack.has(MEAL) || !chef)) {
      const steps: VenueStep[] = [];
      if (!m.stack.has(MEAL)) {
        // Phase 4: the route's dish (seafood on the coast), never the literal 'meal'.
        steps.push({ kind: 'do', fn: () => (m.wantItems = { [MEAL]: 1 }) });
        // Plates from the pass (the chef's), or cooked at the range when there is no chef.
        const from = venue.pass > 0 || chef ? (venue.layout.pass ? venue.world(venue.layout.pass) : null) : venue.stationFor(MEAL);
        // Session 43: the seat is claimed only once the task will run (it was claimed first, and a waiter with nowhere
        // to fetch from left it claimed for ever: nobody else, the conductor included, would serve that table).
        if (!from) return null;
        steps.push({ kind: 'goto', target: from });
        steps.push({ kind: 'stand', until: () => m.stack.has(MEAL) || !seat.guest, timeout: chef ? 6 : venue.makeSeconds(MEAL) / Math.max(0.3, m.workMultiplier) + 3 });
      }
      steps.push({ kind: 'goto', target: seat.serve });
      steps.push({ kind: 'stand', until: () => seat.order !== MEAL || !m.stack.has(MEAL), timeout: 4 });
      seat.servedBy = m;
      return { label: 'serve', icon: iconFor(MEAL), steps, release: () => { if (seat.servedBy === m) seat.servedBy = null; m.wantItems = {}; } };
    }
    const dirty = venue.seats.find((s) => s.state === 'dirty' && s.serve && !venue.clearing[s.group]);
    if (dirty?.serve) {
      const group = dirty.group;
      venue.clearing[group] = m;
      return {
        label: 'clear', icon: 'wipe',
        steps: [
          { kind: 'goto', target: dirty.serve },
          { kind: 'stand', until: () => !venue.dirty[group], timeout: 4 },
        ],
        release: () => { if (venue.clearing[group] === m) venue.clearing[group] = null; },
      };
    }
    return null;
  }

  /** Make it at the venue's station and take it to the seat waiting for it (the bartender, the host's blankets). */
  private serveTask(venue: Venue, m: StaffMember, item: ItemKind): VenueTask | null {
    const seat = venue.waitingFor(item)[0];
    const station = venue.stationFor(item);
    if (!seat || !seat.serve || !station) return null;
    seat.servedBy = m;
    const steps: VenueStep[] = [];
    if (!m.stack.has(item)) {
      steps.push({ kind: 'do', fn: () => (m.wantItems = { [item]: 1 }) });
      steps.push({ kind: 'goto', target: station });
      steps.push({ kind: 'stand', until: () => m.stack.has(item) || !seat.guest, timeout: venue.makeSeconds(item) / Math.max(0.3, m.workMultiplier) + 3 });
    }
    steps.push({ kind: 'goto', target: seat.serve });
    steps.push({ kind: 'stand', until: () => seat.order !== item || !m.stack.has(item), timeout: 4 });
    return { label: 'serve', icon: iconFor(item), steps, release: () => { if (seat.servedBy === m) seat.servedBy = null; m.wantItems = {}; } };
  }

  private hostTask(venue: Venue, m: StaffMember): VenueTask | null {
    const head = venue.queue[0];
    const rope = venue.layout.counter ? venue.world(venue.layout.counter.pad) : null;
    // Owner (1 Dec): the host goes to the rope once the guest is there (on a long train they walk a while); meanwhile
    // there are blankets to bring, rather than standing at the rope doing nothing.
    if (head && rope && !venue.queueServer && venue.arrived.has(head)) {
      venue.queueServer = m;
      return {
        label: 'usher', icon: 'binoculars',
        steps: [
          { kind: 'goto', target: rope },
          { kind: 'stand', until: () => venue.queue.length === 0, timeout: 12 },
        ],
        release: () => { if (venue.queueServer === m) venue.queueServer = null; },
      };
    }
    return this.serveTask(venue, m, 'blanket');
  }

  /** The cinema's projectionist: starts a film when the house is fair (or someone has waited a while), else popcorn. */
  private projectionistTask(venue: Venue, m: StaffMember): VenueTask | null {
    const booth = venue.layout.projector ? venue.world(venue.layout.projector) : null;
    if (booth && venue.filmReady() && !venue.queueServer) {
      venue.queueServer = m;
      return {
        label: 'film', icon: venue.show.icon,
        steps: [
          { kind: 'goto', target: booth },
          { kind: 'stand', until: () => venue.filmLeft > 0 || venue.filmWaiting().length === 0, timeout: 6 },
        ],
        release: () => { if (venue.queueServer === m) venue.queueServer = null; },
      };
    }
    // Phase 4: the entertainer brings the gelato as the projectionist brings popcorn.
    return this.serveTask(venue, m, venue.show.order);
  }

  /** Where a lesson about this venue points (the coach): the station, the counter, the table, the rope. */
  lessonTarget(id: string): Vec2 | null {
    switch (id) {
      case 'venue_cafe': {
        const v = this.ofKind('cafe');
        const seat = v?.seats.find((st) => st.order && st.guest && st.serve);
        const order = seat?.order;
        if (!v || !seat || !order) return null;
        return this.w.player.stack.has(order) ? seat.serve : v.stationFor(order);
      }
      case 'venue_dining': {
        const v = this.ofKind('dining');
        const seat = v?.waitingFor(MEAL)[0];
        if (!v || !seat) return null;
        return this.w.player.stack.has(MEAL) ? seat.serve : v.pass > 0 && v.layout.pass ? v.world(v.layout.pass) : v.stationFor(MEAL);
      }
      // Phase 4: start the puppet show; robe and massage a spa guest; skim the pool or bring a towel.
      case 'venue_kids': {
        const v = this.ofKind('kids');
        return v && v.filmLeft === 0 && v.filmWaiting().length > 0 && v.layout.projector ? v.world(v.layout.projector) : null;
      }
      case 'venue_spa': {
        const v = this.ofKind('spa');
        if (!v) return null;
        const robed = v.massageWaiting()[0];
        if (robed?.serve) return robed.serve;
        const seat = v.waitingFor('robe')[0];
        if (!seat) return null;
        return this.w.player.stack.has('robe') ? seat.serve : v.stationFor('robe');
      }
      case 'venue_pool': {
        const v = this.ofKind('pool');
        if (!v) return null;
        if (v.wantsSkim && v.layout.skim) return v.world(v.layout.skim);
        const seat = v.waitingFor('towel')[0];
        if (!seat) return null;
        return this.w.player.stack.has('towel') ? seat.serve : v.stationFor('towel');
      }
      case 'venue_clear': {
        const v = this.ofKind('dining');
        return v?.seats.find((s) => s.state === 'dirty')?.serve ?? null;
      }
      case 'venue_bar': {
        const v = this.ofKind('bar');
        const seat = v?.waitingFor('cocktail')[0];
        if (!v || !seat) return null;
        return this.w.player.stack.has('cocktail') ? seat.serve : v.stationFor('cocktail');
      }
      case 'venue_dome': {
        const v = this.ofKind('dome');
        return v && v.queue[0] && v.arrived.has(v.queue[0]) && v.layout.counter ? v.world(v.layout.counter.pad) : null;
      }
      case 'venue_cinema': {
        const v = this.ofKind('cinema');
        return v && v.filmLeft === 0 && v.filmWaiting().length > 0 && v.layout.projector ? v.world(v.layout.projector) : null;
      }
      default:
        return null;
    }
  }

  // ── Zones ──────────────────────────────────────────────────────────────────────────────

  private groupPile(venue: Venue, group: number): string {
    return `${venue.pileId}:t${group}`;
  }

  private createZones(venue: Venue): void {
    const w = this.w;
    const layout = venue.layout;
    if (layout.cash) {
      const c = venue.world(layout.cash);
      w.cash.create(venue.pileId, c.x, c.z);
    }
    for (const g of layout.groups) {
      if (!g.cash) continue;
      const c = venue.world(g.cash);
      w.cash.create(this.groupPile(venue, g.index), c.x, c.z);
    }
    // Stations: stand there and it makes one of whatever someone is waiting for (the chef cooks for the pass).
    for (const station of layout.stations) {
      const p = venue.world(station.pad);
      const item = station.item;
      if (PLAIN_SOURCE.has(item)) {
        // The dome's basket: blankets for anyone who wants one (a plain source, no making). Phase 4: the spa's robe
        // rack and the pool's towel cart the same.
        const spec: SourceSpec = { kind: item, point: () => tmp.set(p.x + 0.6, FLOOR_Y + 0.7, p.z + 0.4), stock: () => Infinity, take: () => undefined, giveBack: () => undefined, interval: w.econ.zones.pickupIntervalSeconds };
        const id = item === 'blanket' ? 'basket' : item;
        w.zones.add(new Zone({
          id: `venue:${venue.carriage}:${id}`, x: p.x, z: p.z, radius: ZONE_RADIUS.source, icon: iconFor(item), kind: 'pickup',
          active: () => venue.waitingFor(item).length > 0 && (w.demand.playerWants(item) > 0 || w.staff.members.some((m) => w.demand.wants(m, item)) || w.demand.surplus(w.player, item) > 0),
          highlight: () => venue.waitingFor(item).length > 0 && w.demand.playerWants(item) > 0,
          stay: (zone, actor, dt) => sourceStay(w, zone, actor, dt, spec),
        }));
        continue;
      }
      const menuKey = VENUES[venue.kind].products.find((x) => x.item === item)?.menu;
      w.zones.add(new Zone({
        id: `venue:${venue.carriage}:${item}`, x: p.x, z: p.z, radius: ZONE_RADIUS.source, icon: iconFor(item), kind: 'pickup',
        active: () => (!menuKey || venue.keys.has(menuKey)) && (w.demand.playerWants(item) > 0 || w.staff.members.some((m) => m.carriage === venue.carriage && (w.demand.wants(m, item) || (m.role === 'chef' && item === MEAL)))),
        highlight: () => w.demand.playerWants(item) > 0,
        stay: (zone, actor, dt) => this.makeStay(venue, item, zone, actor, dt, p),
      }));
    }
    if (layout.pass) {
      const p = venue.world(layout.pass);
      const spec: SourceSpec = {
        kind: MEAL,
        point: () => tmp.set(p.x, FLOOR_Y + 1.0, p.z - 0.6),
        stock: () => venue.pass,
        take: () => { venue.pass = Math.max(0, venue.pass - 1); this.w.train.views[venue.carriage]?.setVenuePass(venue.pass); },
        interval: w.econ.zones.pickupIntervalSeconds,
      };
      w.zones.add(new Zone({
        id: `venue:${venue.carriage}:pass`, x: p.x, z: p.z, radius: ZONE_RADIUS.source, icon: iconFor(MEAL), kind: 'pickup',
        active: () => venue.pass > 0,
        highlight: () => venue.pass > 0 && w.demand.playerWants(MEAL) > 0,
        stay: (zone, actor, dt) => sourceStay(w, zone, actor, dt, spec),
      }));
    }
    if (layout.counter && venue.kind !== 'cafe') {
      const p = venue.world(layout.counter.pad);
      w.zones.add(new Zone({
        id: `venue:${venue.carriage}:counter`, x: p.x, z: p.z, radius: ZONE_RADIUS.serve, icon: 'binoculars', kind: 'work',
        active: () => !!venue.queue[0] && venue.arrived.has(venue.queue[0]),
        stay: (zone, actor, dt) => {
          const head = venue.queue[0];
          if (!head || !venue.arrived.has(head)) return false;
          zone.timer += dt * actor.workMultiplier;
          zone.progress = Math.min(1, zone.timer / VENUE_TUNING.usherSeconds);
          if (zone.timer < VENUE_TUNING.usherSeconds) return true;
          zone.timer = 0;
          zone.progress = 0;
          return this.serveCounter(venue, actor);
        },
      }));
    }
    // The cinema's projector: stand there and the film starts for everyone seated.
    if (layout.projector) {
      const p = venue.world(layout.projector);
      w.zones.add(new Zone({
        id: `venue:${venue.carriage}:projector`, x: p.x, z: p.z, radius: ZONE_RADIUS.source, icon: venue.show.icon, kind: 'work',
        active: () => venue.filmLeft === 0 && venue.filmWaiting().length > 0,
        highlight: () => venue.filmReady(),
        stay: (zone, actor, dt) => {
          if (venue.filmLeft > 0 || venue.filmWaiting().length === 0) {
            zone.timer = 0;
            zone.progress = 0;
            return false;
          }
          zone.timer += dt * actor.workMultiplier;
          zone.progress = Math.min(1, zone.timer / venue.show.startSeconds);
          if (zone.timer < venue.show.startSeconds) return true;
          zone.timer = 0;
          zone.progress = 0;
          return this.startFilm(venue, actor);
        },
      }));
    }
    // Phase 4, the pool's skimmer: stand there and the leaves come off the water.
    if (layout.skim) {
      const p = venue.world(layout.skim);
      w.zones.add(new Zone({
        id: `venue:${venue.carriage}:skim`, x: p.x, z: p.z, radius: ZONE_RADIUS.source, icon: 'net', kind: 'work',
        active: () => venue.leaves >= 0.05,
        highlight: () => venue.wantsSkim,
        stay: (zone, actor, dt) => this.skim(venue, actor, zone, dt),
      }));
    }
    // Serve pads: one per table side, stool or dome row.
    const pads = new Map<string, { p: Vec2; group: number }>();
    for (const seat of venue.seats) if (seat.serve) pads.set(`${seat.serve.x.toFixed(2)},${seat.serve.z.toFixed(2)}`, { p: seat.serve, group: seat.group });
    for (const [key, { p, group }] of pads) {
      const at = venue.seats.filter((s) => s.serve && Math.abs(s.serve.x - p.x) < 0.05 && Math.abs(s.serve.z - p.z) < 0.05);
      w.zones.add(new Zone({
        id: `venue:${venue.carriage}:serve:${key}`, x: p.x, z: p.z, radius: ZONE_RADIUS.serve,
        icon: this.padIcon(venue, at, group),
        kind: 'drop',
        active: () => venue.open[group] && (at.some((s) => (!!s.order || s.stage === 'massage') && !!s.guest) || (CLEARS.has(venue.kind) && venue.dirty[group])),
        // Session 40 (owner: "the table cleaning icon… visible from a reasonable distance whenever a table needs
        // cleaning… disappear once cleaned"): a table to clear always shows its badge, with the cleaning icon.
        highlight: () => (CLEARS.has(venue.kind) && venue.dirty[group]) || at.some((s) => !!s.order && w.player.stack.has(s.order)) || at.some((s) => s.stage === 'massage' && !s.order && !!s.guest),
        iconFor: () => this.padIcon(venue, at, group),
        stay: (zone, actor, dt) => this.serveAt(venue, p, actor, zone, dt),
      }));
    }
  }

  /** What a serve pad's badge shows: what is wanted there now, or what that venue hands over. */
  private padIcon(venue: Venue, at: VenueSeat[], group: number): IconName {
    if (CLEARS.has(venue.kind) && venue.dirty[group]) return venue.kind === 'spa' ? 'towel' : 'wipe';
    const ordered = at.find((st) => st.order && st.guest)?.order;
    if (ordered) return iconFor(ordered);
    if (venue.kind === 'spa') return at.some((st) => st.stage === 'massage') ? 'lotus' : 'robe';
    switch (venue.kind) {
      case 'dining': return iconFor(MEAL);
      case 'bar': return 'cocktail';
      case 'cinema': return 'popcorn';
      case 'kids': return 'icecream';
      case 'pool': return 'towel';
      case 'cafe': return iconFor(LATTE);
      default: return 'blanket';
    }
  }

  /** Standing at a station: the ring fills while it is made, then it is yours (the chef's goes on the pass). */
  private makeStay(venue: Venue, item: ItemKind, zone: Zone, actor: Actor, dt: number, p: Vec2): boolean {
    const w = this.w;
    const menuKey = VENUES[venue.kind].products.find((x) => x.item === item)?.menu;
    if (menuKey && !venue.keys.has(menuKey)) return false;
    const chef = (actor as StaffMember).role === 'chef';
    const wants = chef ? this.chefPending(venue) > 0 && venue.pass < VENUE_TUNING.passMax : !actor.stack.isFull && w.demand.wants(actor, item);
    if (!wants) {
      zone.progress = 0;
      zone.timer = 0;
      return false;
    }
    const seconds = venue.makeSeconds(item);
    zone.timer += dt * actor.workMultiplier;
    zone.progress = Math.min(1, zone.timer / seconds);
    actor.view.act('stamp', 0.3);
    if (zone.timer < seconds) return true;
    zone.timer = 0;
    zone.progress = 0;
    if (chef) {
      venue.pass++;
      w.train.views[venue.carriage]?.setVenuePass(venue.pass);
      w.audio.play('pop', { volume: 0.5 });
    } else {
      actor.stack.add(item, tmp.set(p.x + 0.6, FLOOR_Y + 1.0, p.z));
      actor.view.bounce(0.3);
      w.audio.play('pickup', { pitch: 1.1 });
      if (actor.isPlayer) w.haptics.light();
      w.events.emit('item.picked', { item, byPlayer: actor.isPlayer });
    }
    w.particles.emit('steam', p.x + 0.7, FLOOR_Y + 1.1, p.z, 3, 0.1);
    return true;
  }
}

type VenueStep =
  | { kind: 'goto'; target: Vec2; node?: string }
  | { kind: 'stand'; until: () => boolean; timeout: number }
  | { kind: 'do'; fn: () => void };

export interface VenueTask {
  label: string;
  icon: IconName;
  steps: VenueStep[];
  release: () => void;
}

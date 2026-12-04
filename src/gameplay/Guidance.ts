import { VENUE_KINDS } from '../config/venues';
import * as THREE from 'three';
import type { ItemKind, Vec2 } from '../core/types';
import { isDwellNeed } from '../config/classes';
import { sourceAnchorFor } from './Demand';
import { FLOOR_Y } from '../world/CarriageView';
import { guideArrowTexture, makeSprite, TILE_MARKER_ASPECT, TILE_MARKER_WIDTH } from '../world/sprites';
import { markWorldUi, TILE_MARKER_Y } from '../world/ZoneViews';
import { VISUALS } from '../config/visuals';
import { ADD_GLOW, glowTexture } from '../world/materials';
import type { World } from './World';
import { PLATFORM } from '../world/platformLayout';

export type GuidanceReason = 'none' | 'board' | 'luggage' | 'deliver' | 'return' | 'cash' | 'desk' | 'tile' | 'fetch' | 'clean' | 'shine' | 'bell' | 'save' | 'shoo' | 'restock';

export interface PointerState {
  x: number;
  y: number;
  angle: number;
  visible: boolean;
}

/** Screen-edge pointer insets in CSS pixels (top clears the HUD bars, right clears the side buttons). */
/** The edge pointer is for spots off the screen (session 23: not for one merely beside the side buttons). */
const POINTER_INSET = { top: 124, right: 26, left: 26, side: 36 };
const IDLE_BEFORE_HINT = 3;
/**
 * Session 20 (owner: "the amount of arrow pointing… is quite insane and very distracting"): after the first-minute
 * walkthrough the arrow shows only for a lesson about its own spot (once per mechanic) or as a nudge after this
 * many idle seconds. It never points at cash on the floor (in plain sight, and it pulls itself in).
 */
const IDLE_NUDGE = 6;
/** Seconds the arrow takes to grow in or shrink away (it never pops). */
const ARROW_FADE = 0.22;
const REACHED = 0.9;
/** The guide arrow: its size on screen (metres at the target), the height it hangs at and its bounce. */
const ARROW_SIZE = 0.62;
const ARROW_HEIGHT = 1.75;
const ARROW_BOB = 0.28;
/** The bob's speed (radians a second) and how much the arrow squashes at the bottom of it. */
const ARROW_BOB_RATE = 5.2;
const ARROW_SQUASH = 0.12;
/** Over a job's badge the arrow's tip clears the badge's top by this much (metres; session 27). */
const ARROW_OVER_BADGE = 0.55;
/** Final audit (B18): the gap between a tile's marker and the arrow over it (metres, on screen's vertical). */
const MARKER_GAP = 0.08;
/**
 * The first-passengers tutorial's highlight round the job's own badge (session 37 laid a soft gold halo there; session 38,
 * owner: "the golden ring doesn't look nice… make it more refined"): a thin cream ring that ripples out from the badge
 * and fades, once every `period` seconds, like a soft ping. It floats over the furniture like the badge, so it never
 * clips, and is added like the lamp pools, so it can only add light. Sizes in metres across.
 */
const RING_COLOR_HEX = '#FFF4DA';
const TUTORIAL_RING = { from: 0.5, to: 1.2, period: 1.6, strength: 0.75 };
const RING_COLOR = new THREE.Color(RING_COLOR_HEX);

/**
 * A bouncing arrow over the next useful thing and a screen-edge pointer when it is off-screen (the Coach
 * adds one short line saying what to do there). During the first minutes it always shows; later it appears
 * only after a few idle seconds.
 */
export class Guidance {
  private readonly arrow: THREE.Group;
  private target: Vec2 | null = null;
  /** Where the arrow hangs for the target: over the job's badge if the target is a job (session 27). */
  private readonly arrowAt = { x: 0, z: 0, y: ARROW_HEIGHT };
  private squash = 0;
  private readonly ring: THREE.Sprite;
  private readonly ringMaterial: THREE.SpriteMaterial;
  /** The badge the target's job floats (the halo's place), or none. */
  private readonly badgeAt = { x: 0, y: 0, z: 0, on: false };
  /** Whether the arrow is up for the current target (see `shouldShow`), and its eased size. */
  private shown = false;
  private grow = 0;
  private ringGrow = 0;
  private pointed: Vec2 | null = null;
  private pointedTime = 0;
  private thinkTimer = 0;
  private time = 0;
  readonly pointer: PointerState = { x: 0, y: 0, angle: 0, visible: false };
  /** What the player should do at the last picked target (the coach puts it into words). */
  reason: GuidanceReason = 'none';
  private readonly tmp = new THREE.Vector3();
  private readonly screen = { x: 0, y: 0 };
  enabled = true;

  constructor(private readonly w: World) {
    this.arrow = new THREE.Group();
    this.arrow.add(Object.assign(makeSprite(guideArrowTexture(), ARROW_SIZE), { name: 'guide-arrow' }));
    this.arrow.visible = false;
    markWorldUi(this.arrow);
    w.scene.add(this.arrow);
    const texture = glowTexture(128, 128, 64, 64, 0, 64, [[0.8, 0], [0.88, 1], [0.95, 1], [1, 0]]);
    this.ringMaterial = new THREE.SpriteMaterial({ map: texture, color: RING_COLOR_HEX, ...ADD_GLOW, depthTest: false });
    this.ring = new THREE.Sprite(this.ringMaterial);
    this.ring.name = 'guide-ring';
    // Kept in the scene from the start (hidden by its scale) so its shader is compiled with the rest at boot.
    this.ring.scale.setScalar(0.001);
    this.ring.renderOrder = 2;
    markWorldUi(this.ring);
    w.scene.add(this.ring);
  }

  /** Points the arrow at one spot for a few seconds, whatever else is going on (session 32: the first upgrade). */
  pointAt(spot: Vec2, seconds: number): void {
    this.pointed = { x: spot.x, z: spot.z };
    this.pointedTime = seconds;
    this.thinkTimer = 0;
  }

  update(dt: number): void {
    const w = this.w;
    this.time += dt;
    this.thinkTimer -= dt;
    this.pointedTime -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = 0.3;
      const pointed = this.pointedTime > 0 ? this.pointed : null;
      this.target = pointed ?? (this.enabled ? this.pick() : null);
      this.shown = pointed !== null || this.shouldShow();
      if (this.target) this.placeArrow(this.target);
    }
    const target = this.shown ? this.target : null;
    const player = w.player.pos;
    const near = target ? Math.hypot(target.x - player.x, target.z - player.z) < REACHED : true;
    this.grow = Math.max(0, Math.min(1, this.grow + (target && !near ? dt : -dt) / ARROW_FADE));
    this.arrow.visible = this.grow > 0.01;
    if (target) {
      // A soft bounce, its tip just above head height over the spot (or over the job's badge).
      // De-Slop B1: an eased bob (no hard kink at the bottom) with a little squash as it lands and stretch as it lifts.
      const a = this.arrowAt;
      // Final audit (B18): over a tile, above its marker, whose size is fixed on screen: the arrow at its usual height
      // covered the marker's name ("RE?IR").
      if (this.overTile) a.y = this.aboveMarker(a.x, a.z) - FLOOR_Y;
      const phase = this.time * ARROW_BOB_RATE;
      const lift = 0.5 - 0.5 * Math.cos(phase);
      this.arrow.position.set(a.x, FLOOR_Y + a.y + lift * ARROW_BOB, a.z);
      this.squash = (1 - lift) ** 4 * ARROW_SQUASH;
    }
    const g = Math.max(0.001, this.grow * this.grow * (3 - 2 * this.grow));
    this.arrow.scale.set(g * (1 + this.squash), g * (1 - this.squash), g);
    this.updatePointer(target && !near ? target : null);
    // The tutorial's halo stays round the job's badge until the job is done (the arrow folds away once you arrive).
    const b = this.badgeAt;
    const ringOn = target !== null && b.on && (w.coach?.tutorial ?? false);
    this.ringGrow = Math.max(0, Math.min(1, this.ringGrow + (ringOn ? dt : -dt) / ARROW_FADE));
    if (ringOn) this.ring.position.set(b.x, FLOOR_Y + b.y, b.z);
    // One ripple a period: out from the badge's edge, easing as it goes, and gone by the end.
    const t = (this.time % TUTORIAL_RING.period) / TUTORIAL_RING.period;
    const out = 1 - (1 - t) * (1 - t);
    const eased = this.ringGrow * this.ringGrow * (3 - 2 * this.ringGrow);
    this.ring.scale.setScalar(eased > 0.001 ? TUTORIAL_RING.from + (TUTORIAL_RING.to - TUTORIAL_RING.from) * out : 0.001);
    this.ringMaterial.color.copy(RING_COLOR).multiplyScalar(eased * TUTORIAL_RING.strength * (1 - t) * Math.min(1, t * 8));
  }

  /**
   * Session 27: a job has nothing on the floor, only its badge over the thing it is about, so the arrow points at the
   * badge (just above it) rather than at an empty bit of floor beside it.
   */
  private placeArrow(target: Vec2): void {
    const a = this.arrowAt;
    a.x = target.x;
    a.z = target.z;
    a.y = ARROW_HEIGHT;
    this.badgeAt.on = false;
    this.overTile = this.w.tiles.tileAt(target.x, target.z);
    for (const zone of this.w.zones.zones) {
      if (!zone.marker || Math.abs(zone.x - target.x) > 0.05 || Math.abs(zone.z - target.z) > 0.05) continue;
      a.x = zone.ax;
      a.z = zone.az;
      a.y = Math.max(ARROW_HEIGHT, zone.marker.height + ARROW_OVER_BADGE);
      this.badgeAt.x = zone.ax;
      this.badgeAt.z = zone.az;
      this.badgeAt.y = zone.marker.height;
      this.badgeAt.on = true;
      return;
    }
  }

  /** The guide points at an upgrade tile (its arrow then stands above the tile's marker). */
  private overTile = false;
  private readonly view = new THREE.Vector3();

  /**
   * Final audit (B18): the world height just above a tile's marker. The marker keeps one size on screen, so its height
   * in the world grows with the camera's distance; the arrow (a world-sized sprite) is lifted by that, over the tilt.
   */
  private aboveMarker(x: number, z: number): number {
    const camera = this.w.stage.rig.camera;
    const depth = -this.view.set(x, TILE_MARKER_Y, z).applyMatrix4(camera.matrixWorldInverse).z;
    const half = 0.5 * TILE_MARKER_WIDTH * TILE_MARKER_ASPECT * Math.max(0, depth);
    const lift = (half + ARROW_SIZE * 0.5 + MARKER_GAP) / Math.cos((VISUALS.camera.pitchDeg * Math.PI) / 180);
    return Math.max(FLOOR_Y + ARROW_HEIGHT, TILE_MARKER_Y + lift);
  }

  /**
   * Nothing to do right now (session 24's idle measure): no task anywhere, or only saving up for a tile.
   * The overlay and the soak test count these seconds; the design target is almost none after the first minute.
   */
  get idle(): boolean {
    return this.reason === 'none' || this.reason === 'save';
  }

  /** The walkthrough, a first-time lesson about this very spot, or a nudge after a few idle seconds. */
  private shouldShow(): boolean {
    const w = this.w;
    if (!this.target) return false;
    const coach = w.coach;
    if (!coach || !coach.walkthroughDone) return true;
    if (this.reason === 'cash') return false;
    if (coach.teaching(this.target)) return true;
    // Session 79: the stop is done and the bell has waited a while (the HUD's "All aboard" pill shows too).
    if (this.reason === 'bell' && w.station.aboardNudge()) return true;
    return w.player.idleSeconds > IDLE_NUDGE;
  }

  private updatePointer(target: Vec2 | null): void {
    const pointer = this.pointer;
    pointer.visible = false;
    if (!target) return;
    const onScreen = this.w.stage.project(this.tmp.set(target.x, FLOOR_Y + 1, target.z), this.screen);
    const { width, height } = this.w.stage.size;
    // The pointer lives inside the play area: below the HUD bars, left of the side buttons.
    const left = POINTER_INSET.left;
    const right = width - POINTER_INSET.right;
    const top = POINTER_INSET.top;
    const bottom = height - POINTER_INSET.side;
    if (onScreen && this.screen.x > left && this.screen.x < right && this.screen.y > top && this.screen.y < bottom) return;
    const cx = width / 2;
    const cy = (top + bottom) / 2;
    let dx = this.screen.x - cx;
    let dy = this.screen.y - cy;
    if (!onScreen) {
      dx = -dx;
      dy = -dy;
    }
    const angle = Math.atan2(dy, dx);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const rx = cos > 0 ? (right - cx) / cos : cos < 0 ? (left - cx) / cos : Infinity;
    const ry = sin > 0 ? (bottom - cy) / sin : sin < 0 ? (top - cy) / sin : Infinity;
    const r = Math.min(rx, ry);
    pointer.x = cx + cos * r;
    pointer.y = cy + sin * r;
    pointer.angle = angle;
    pointer.visible = true;
  }

  /** Where the guide is pointing now (null when it is not showing): the one focus on screen. */
  get focus(): Vec2 | null {
    return this.shown ? this.target : null;
  }

  /** The most useful next thing for the player to do (also drives the autopilot). */
  /** Venue kinds whose helper (a listed hire) still waits on hand work there (the work metric is the venue kind). */
  private earningVenues(): Set<string> {
    const u = this.w.unlocks;
    const out = new Set<string>();
    for (const d of u.listed()) {
      if (d.kind !== 'hire' || !d.work) continue;
      const short = u.workShort(d);
      // Every venue kind (Phase 4: the play car, the spa and the pool too) names its own hand-work metric.
      if (short && (VENUE_KINDS as readonly string[]).includes(short.metric)) out.add(short.metric);
    }
    return out;
  }

  /** Phase 3, the pacing bot: saving for the next carriage (set by the Autopilot), so it buys nothing cheaper meanwhile. */
  botSaving = false;

  bestTarget(forBot = false): Vec2 | null {
    const target = this.pick(forBot);
    if (target || !forBot) return target;
    // A bot with nothing to do waits by the cheapest tile, like a player saving up.
    // Saving for the next carriage, it waits by that (paying into it as it earns).
    return (this.botSaving ? this.w.tiles.coupling()?.pos : null) ?? this.w.tiles.cheapest()?.pos ?? null;
  }

  private pick(forBot = false): Vec2 | null {
    const target = this.choose(forBot);
    return target;
  }

  private because(reason: GuidanceReason, target: Vec2 | null): Vec2 | null {
    this.reason = target ? reason : 'none';
    return target;
  }

  private choose(forBot: boolean): Vec2 | null {
    const w = this.w;
    const player = w.player;
    const map = w.map;
    const stack = player.stack;

    if (w.journey.doorsOpen) {
      const boarding = w.guests.canBoard() && w.staff.count('porter') === 0;
      // Session 69 (found by the Riviera pacing run: two travellers stood at the window for over two minutes while the
      // conductor held something nobody wanted): the stand sells with anything in hand, so it is pointed at whenever
      // nothing carried is wanted elsewhere, as the bell is.
      if (boarding && (stack.isEmpty || !this.whereNeeded(stack.items))) return this.because('board', w.station.boardingPoint());
      if (!stack.isFull && w.demand.playerWants(w.station.topBag()) > 0 && !stack.has('luggage') && !stack.has('surfboard')) return this.because('luggage', w.station.luggagePoint());
      // Phase 2's special stops: sheep on the platform to shoo before the bell.
      const sheep = w.stationEvents.nearestSheep(player.pos);
      if (sheep && stack.isEmpty && w.guests.waitingCount() === 0) return this.because('shoo', sheep);
      // Phase 2: travellers waiting for a tidy room (a broom over them): make one up first.
      if (stack.isEmpty && w.guests.waitingForRoom()) {
        const room = w.train.cabins.find((c) => c.unlocked && c.isDirty && c.vacated && !c.cleaner);
        if (room) return this.because('clean', room.spots[0] ?? room.center);
      }
      // Session 55: the supply cart, then the lobby's supply cupboard (one trip a stop, done).
      // Session 56: the box is carried in the hand, apart from the tray, so whatever the conductor holds never blocks it.
      if (w.station.cartWanted()) return this.because('restock', PLATFORM.restockPad);
    }
    // Phase 3: the bell has rung and the doors are waiting for the conductor: aboard first (the cash on the floor waits).
    if (w.journey.doorsOpen && w.station.bellRung && w.station.outsideTrain(player.pos)) {
      let door = map.doors()[0];
      for (const d of map.doors()) if (Math.abs(d.inside.z - player.pos.z) < Math.abs(door.inside.z - player.pos.z)) door = d;
      if (door) return this.because('board', door.inside);
    }
    // The box in hand goes to the cupboard, at a stop or after it.
    if (w.station.supplyInHand) return this.because('restock', w.station.cupboardPoint());

    if (!stack.isEmpty) {
      const need = this.whereNeeded(stack.items);
      if (need) return this.because('deliver', need);
      // Only surplus in hand: point at the shelf it goes back to.
      const surplus = w.demand.firstSurplus(player);
      if (surplus) {
        const back = this.returnPoint(surplus);
        if (back) return this.because('return', back);
      }
    }

    const cash = w.wallet.get('cash');
    // A station upgrade you can afford is now or never (it leaves with the platform), while the desk queue and
    // the cash on the floor wait for the train to pull out: that one first.
    const now = forBot && this.botSaving ? null : w.tiles.stationBuy(cash);
    if (now) return this.because('tile', now.pos);
    // Session 33: once the platform is done, "All aboard!" (Phase 2: the only way a stop ends).
    if (w.journey.doorsOpen && w.station.bellReady() && (stack.isEmpty || !this.whereNeeded(stack.items))) {
      // Session 79, Carriage Bells: aboard, the nearest carriage's call button rings it too.
      const at = player.pos;
      const call = !w.station.outsideTrain(at) ? w.station.nearestCallBell(at.x, at.z) : null;
      if (call && Math.hypot(call.x - at.x, call.z - at.z) < Math.hypot(PLATFORM.bellPad.x - at.x, PLATFORM.bellPad.z - at.z)) return this.because('bell', call);
      return this.because('bell', PLATFORM.bellPad);
    }

    // Phase 2, Lost & Found: the hatbox on the platform, then its owner's room.
    const lost = w.stationEvents.lostTarget();
    if (lost) return this.because('deliver', lost);

    // Phase 3, the pacing bot: an upgrade it can afford before more cash off the floor (a player buys on the way past;
    // on a long, busy train there is always a pile somewhere, and the bot never got round to spending).
    if (forBot) {
      // Phase 3: help first, the moment it is earned and affordable (a real player hires as soon as they can).
      const hire = w.tiles.affordableHire(cash);
      if (hire) return this.because('tile', hire.pos);
      const couple = w.tiles.coupling();
      if (couple && w.unlocks.remaining(couple.def.id) <= cash) return this.because('tile', couple.pos);
      const cheap = this.botSaving ? null : w.tiles.cheapest();
      if (cheap && w.unlocks.remaining(cheap.def.id) <= cash) return this.because('tile', cheap.pos);
    }

    // Phase 3, the pacing bot: while a venue's helper is still being earned by hand, that venue's work comes first,
    // before more cash off the floor (a player working toward the hire), so the bar's and the dining car's staff are not left unhired.
    if (forBot) {
      const earning = this.earningVenues();
      if (earning.size) {
        const job = w.venues.playerJob(player.pos, earning);
        if (job) return this.because(job.reason, job.target);
      }
    }

    // Phase 4: never into a honeymoon suite with its do-not-disturb sign up.
    const pile = w.cash.nearestWithCash(player.pos, (p) => !!w.train.dndAt(p.x, p.z));
    if (pile && pile.value >= 1) return this.because('cash', { x: pile.x, z: pile.z });

    if (w.staff.count('porter') === 0) {
      // Session 40: the nearest desk with someone ready (the lobby's, or the second entrance's).
      const desk = w.guests.readyDesks().map((d) => map.anchor(d.carriage, 'deskService')).sort((a, b) => Math.abs(a.z - player.pos.z) - Math.abs(b.z - player.pos.z))[0];
      if (desk) return this.because('desk', desk);
    }

    // Phase 3, the pacing bot: the next carriage first, the moment it is affordable.
    const couple = forBot ? w.tiles.coupling() : null;
    if (couple && w.unlocks.remaining(couple.def.id) <= cash) return this.because('tile', couple.pos);
    const tile = forBot && this.botSaving ? null : w.tiles.cheapest();
    if (tile && w.unlocks.remaining(tile.def.id) <= cash) return this.because('tile', tile.pos);

    const request = w.guests.openRequests().find((g) => !w.staff.isHandled(g));
    // A turndown: straight to the room, nothing to fetch.
    if (request && isDwellNeed(request.request) && request.cabin) return this.because('deliver', request.cabin.center);
    if (request && request.request && request.request !== 'bathroom' && !isDwellNeed(request.request)) {
      const source = this.sourceFor(request.request, request.cabin?.carriage ?? 0);
      if (source) return this.because('fetch', source);
    }

    // The venues' guests waiting for their order, the café queue, the dome's rope, a dining table to clear.
    const job = w.venues.playerJob(player.pos);
    if (job) return this.because(job.reason, job.target);

    // A used room to tidy: its pad.
    const dirty = w.train.cabins.find((c) => c.unlocked && c.isDirty && c.vacated && !c.cleaner);
    if (dirty) return this.because('clean', dirty.spots[0] ?? dirty.center);

    // The night shift: shoes by a sleeping guest's door (the attendant takes their own carriage's).
    const shoes = w.train.shoesToShine(player.pos);
    if (shoes && !w.staff.members.some((m) => m.role === 'attendant' && m.carriage === shoes.carriage && m.level >= w.econ.staff.attendantServesFromLevel)) return this.because('shine', shoes.shoePad);

    // Fix list 4.6: a minibar short of snacks (the attendant restocks its own carriage's).
    if (!stack.isFull && w.demand.playerWants('snack') > 0) {
      const room = w.train.minibarToRestock(player.pos);
      if (room && !w.staff.members.some((m) => m.role === 'attendant' && m.carriage === room.carriage)) {
        const source = this.sourceFor('snack', room.carriage);
        if (source) return this.because('fetch', source);
      }
    }

    if (!stack.isFull) {
      for (const kind of ['towel'] as const) {
        const source = w.demand.playerWants(kind) > 0 ? w.train.supplySource(kind, w.player.pos) : null;
        if (source) return this.because('fetch', source);
      }
    }

    if (tile && (forBot || w.player.idleSeconds > IDLE_BEFORE_HINT * 2)) return this.because('save', tile.pos);
    return this.because('none', null);
  }

  private whereNeeded(items: ItemKind[]): Vec2 | null {
    const w = this.w;
    for (const guest of w.guests.openRequests()) {
      if (guest.request && guest.request !== 'bathroom' && !isDwellNeed(guest.request) && items.includes(guest.request) && guest.cabin) return guest.cabin.center;
    }
    const venue = w.venues.deliverPoint(items, w.player.pos);
    if (venue) return venue;
    if (items.includes('snack')) {
      const room = w.train.minibarToRestock(w.player.pos);
      if (room) return room.center;
    }
    // Phase 3 (found by the pacing simulator): only while the racks have room. A bag in hand with every rack full (the
    // porter filled the last place) used to point at the rack for ever, so the bell was never rung and the stop held.
    if ((items.includes('luggage') || items.includes('surfboard')) && w.train.luggageStored < w.train.luggageCapacity) {
      const luggage = w.train.indexOfType('luggage');
      const lobbyFull = w.train.luggageStored >= w.train.lobbyRackCapacity;
      return luggage !== null && lobbyFull ? w.map.anchor(luggage, 'rack') : w.map.anchor(0, 'rack');
    }
    if (items.includes('crate')) {
      const supply = w.train.indexOfType('supply');
      if (supply !== null) return w.map.anchor(supply, 'crateDrop');
      // Session 55: boxes of supplies go in the lobby's cupboard.
      if (w.station.cupboardNeed() > 0) return w.station.cupboardPoint();
    }
    if (items.includes('towel') || items.includes('roll')) {
      const max = w.econ.facilities;
      const low = w.train.bathrooms.filter((b) => b.unlocked && items.includes('towel') && b.uses <= max.bathroomRestockThreshold);
      const bath = low.sort((a, b) => a.uses - b.uses)[0];
      if (bath) return bath.restock;
    }
    return null;
  }

  private returnPoint(item: ItemKind): Vec2 | null {
    const w = this.w;
    const map = w.map;
    if (item === 'towel' || item === 'roll') return w.train.supplySource(item, w.player.pos);
    // A bag nobody has room for (the rack filled meanwhile) goes back on the platform's barrow while the doors are
    // open; never to the bin, which takes no bags (Phase 3: pointing there held a stop for minutes with the bell ready).
    if (item === 'luggage' || item === 'surfboard') return w.journey.doorsOpen ? w.station.luggagePoint() : null;
    const name = sourceAnchorFor(item);
    if (name === 'urn' || name === 'linen') return this.nearestAnchor(name);
    const supply = w.train.indexOfType('supply');
    if (item === 'crate' && supply !== null) return map.anchor(supply, 'crateDrop');
    return map.hasAnchor(0, 'bin') ? map.anchor(0, 'bin') : null;
  }

  /** The nearest anchor of this name in any carriage (a linen cupboard, a service counter). */
  private nearestAnchor(name: string): Vec2 | null {
    const w = this.w;
    const map = w.map;
    let best: Vec2 | null = null;
    for (let i = 0; i < map.count; i++) {
      if (!map.hasAnchor(i, name)) continue;
      const a = map.anchor(i, name);
      if (!best || Math.abs(a.z - w.player.pos.z) < Math.abs(best.z - w.player.pos.z)) best = a;
    }
    return best;
  }

  private sourceFor(item: ItemKind, carriage: number): Vec2 | null {
    const map = this.w.map;
    const name = sourceAnchorFor(item);
    if (map.hasAnchor(carriage, name)) return map.anchor(carriage, name);
    return map.hasAnchor(0, name) ? map.anchor(0, name) : null;
  }
}

import * as THREE from 'three';
import type { ItemKind, StaffRole, Vec2 } from '../core/types';
import { isDwellNeed, isPassengerType } from '../config/classes';
import { sourceAnchorFor } from './Demand';
import type { IconName } from '../ui/icons';
import { FLOOR_Y } from '../world/CarriageView';
import { CharacterView, EXPERT_STAFF_LOOKS, STAFF_LOOKS } from '../world/CharacterView';
import { Mover, type Actor } from './Actor';
import { CarryStack } from './CarryStack';
import type { Guest } from './Guests';
import type { Bathroom, Cabin } from './TrainState';
import type { World } from './World';

type Step =
  | { kind: 'goto'; target: Vec2; node?: string }
  | { kind: 'stand'; until: () => boolean; timeout: number }
  | { kind: 'do'; fn: () => void };

interface Task {
  label: string;
  icon: IconName;
  steps: Step[];
  /** Releases reservations when the task ends or is abandoned. */
  release: () => void;
}

const ARRIVE_EPSILON = 0.05;
/**
 * Session 40 (owner: "attendants stop performing their assigned tasks… tasks abandoned, interrupted indefinitely or
 * left in an invalid state"): a walk that has not arrived after this long is given up (the task releases what it
 * held and the helper thinks again), and a walk that stopped without arriving carries on to the next step.
 */
const GOTO_TIMEOUT = 35;
const LOST_ARRIVAL_SECONDS = 0.6;
/**
 * Session 42: a walk that gave up in a crowd (the stop's rush through a door) ends where it was blocked. Further than
 * this from its target, the helper tries the walk again, up to `WALK_RETRIES` times, instead of doing the next step in
 * the wrong place (a porter used to stand in the lobby "at" the luggage barrow outside, timing out over and over).
 */
const FAR_ARRIVAL = 1.0;
const WALK_RETRIES = 2;

/** How far ahead of a helper the nose of their luggage trolley and the front of a carried stack reach (metres). */
const TROLLEY_NOSE = 0.85;
const STACK_NOSE = 0.42;
/** Half the width of a luggage trolley and of a carried tray or stack. */
const TROLLEY_HALF = 0.3;
const STACK_HALF = 0.2;
/** How far clear of a wall a load is kept. */
const LOAD_MARGIN = 0.03;
/** How quickly a standing helper turns to clear their load. */
const SHOWN_TURN_RATE = 8;

export class StaffMember implements Actor {
  readonly isPlayer = false;
  readonly pos: Vec2;
  readonly view: CharacterView;
  readonly stack: CarryStack;
  readonly mover: Mover;
  level = 1;
  temporary = false;
  task: Task | null = null;
  private stepIndex = 0;
  private stepTime = 0;
  private idleTime = 0;
  /** Items this staff member is fetching; source zones only hand these out. */
  wantItems: Partial<Record<ItemKind, number>> = {};
  /** Where they wait between jobs: their own idle spot if the floor plan has one (out of the walkways), else home. */
  readonly rest: Vec2;
  /** What was carried last frame (a change plays a pickup or a hand-over). */
  private lastCount = 0;

  /** The way the figure is drawn facing (visual only; `mover.facing` is the gameplay's). */
  private shown = NaN;

  /**
   * Zero clipping (people and carry, visual only): standing still with a trolley or a stack in front of them, a helper
   * is drawn turned to the nearest way their load clears the walls, so a trolley's nose or a tray never sits in a wall.
   * Their position, path and gameplay facing are untouched.
   */
  private shownFacing(dt: number): number {
    const want = this.mover.facing;
    let target = want;
    const reach = this.stack.onTrolley ? TROLLEY_NOSE : this.stack.stacked > 0 ? STACK_NOSE + this.stack.reach : 0;
    if (reach > 0 && !this.mover.isMoving) {
      const walk = this.w.map.walk;
      const half = this.stack.onTrolley ? TROLLEY_HALF : STACK_HALF;
      const clear = (a: number): boolean => {
        // The load's nose and its middle, each across its width, clear of the walls and the furniture.
        const fx = Math.sin(a), fz = Math.cos(a);
        for (const f of [1, 0.6]) {
          for (const side of [-1, 0, 1]) {
            const x = this.pos.x + fx * reach * f + fz * half * side, z = this.pos.z + fz * reach * f - fx * half * side;
            if (!walk.clearOfWalls(x, z, LOAD_MARGIN) || !walk.clearOfFurniture(x, z, LOAD_MARGIN)) return false;
          }
        }
        return true;
      };
      if (!clear(want)) {
        for (let k = 1; k <= 12; k++) {
          const a = want + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12);
          if (clear(a)) { target = a; break; }
        }
      }
    }
    if (Number.isNaN(this.shown) || this.mover.isMoving) this.shown = target;
    else {
      let d = target - this.shown;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.shown += d * Math.min(1, dt * SHOWN_TURN_RATE);
    }
    return this.shown;
  }

  constructor(readonly w: World, readonly role: StaffRole, readonly carriage: number, readonly home: Vec2) {
    this.pos = { x: home.x, z: home.z };
    this.rest = w.map.hasAnchor(carriage, `idle_${role}`) ? w.map.anchor(carriage, `idle_${role}`) : home;
    this.view = new CharacterView(STAFF_LOOKS[role]);
    this.stack = new CarryStack(this.view.stackAnchor, w.scene, w.tweens, this.baseCapacity(), this.view.boardAnchor, this.view);
    // Session 69: a porter wheels the bags on a trolley once there are more than two.
    this.stack.trolley = role === 'porter';
    this.mover = new Mover(this.pos, this.baseSpeed());
    w.scene.add(this.view.root);
  }

  get workMultiplier(): number {
    return this.w.econ.zones.staffWorkMultiplier * (1 + (this.level - 1) * this.w.econ.staff.upgradeSpeedPerLevel);
  }

  wants(kind: ItemKind): boolean {
    return this.stack.countOf(kind) < (this.wantItems[kind] ?? 0);
  }

  baseSpeed(): number {
    return this.w.econ.staff[this.role].speed * (1 + (this.level - 1) * this.w.econ.staff.upgradeSpeedPerLevel) * this.w.guests.walkScale();
  }

  baseCapacity(): number {
    return this.w.econ.staff[this.role].capacity + (this.level - 1) * this.w.econ.staff.upgradeCapacityPerLevel;
  }

  applyLevel(level: number): void {
    // Session 36: a trained helper wears their expert uniform from its level on.
    const expert = EXPERT_STAFF_LOOKS[this.role];
    if (expert && (this.level >= expert.fromLevel) !== (level >= expert.fromLevel)) this.view.setLook(level >= expert.fromLevel ? expert.look : STAFF_LOOKS[this.role]);
    this.level = level;
    this.mover.speed = this.baseSpeed();
    this.stack.capacity = this.baseCapacity();
  }

  assign(task: Task): void {
    this.task = task;
    this.stepIndex = 0;
    this.stepTime = 0;
    this.startStep();
  }

  abort(): void {
    if (this.task) this.task.release();
    this.task = null;
    this.wantItems = {};
    this.mover.stop();
  }

  get isIdle(): boolean {
    return this.task === null;
  }

  update(dt: number): void {
    this.mover.speed = this.baseSpeed();
    this.mover.update(dt);
    if (this.task) {
      const step = this.task.steps[this.stepIndex];
      this.stepTime += dt;
      if (step?.kind === 'stand' && (step.until() || this.stepTime > step.timeout)) this.nextStep();
      else if (step?.kind === 'goto') {
        if (this.stepTime > GOTO_TIMEOUT) this.abort();
        else if (!this.mover.isMoving && this.stepTime > LOST_ARRIVAL_SECONDS) this.nextStep();
      }
      // The step may have finished the task.
      if (this.task) this.view.showBubble(this.task.icon, 'intent', 1.75);
      this.idleTime = 0;
    } else {
      this.idleTime += dt;
      this.view.showBubble(null);
      if (!this.mover.isMoving && Math.hypot(this.pos.x - this.rest.x, this.pos.z - this.rest.z) > 0.2 && this.idleTime > this.w.econ.staff[this.role].homeIdleSeconds) {
        this.walkTo(this.rest);
      }
    }
    this.view.setPosition(this.pos.x, FLOOR_Y, this.pos.z);
    this.view.setFacing(this.shownFacing(dt));
    this.view.setCarrying(this.stack.stacked > 0, this.stack.board);
    if (this.stack.stacked > 0) this.view.setGrip(this.stack.gripHalf);
    this.view.stackCount = this.stack.stacked;
    this.view.setHandBags(this.stack.handBags(0), this.stack.handBags(1));
    this.view.setTrolley(this.stack.onTrolley);
    this.view.stackReach = this.stack.reach;
    if (this.stack.count > this.lastCount) this.view.act('pickup');
    else if (this.stack.count < this.lastCount) this.view.act('place');
    this.lastCount = this.stack.count;
    this.view.update(dt, this.mover.speedNow);
    this.stack.update(dt, this.mover.isMoving, this.w.time);
  }

  private startStep(): void {
    const task = this.task;
    if (!task) return;
    const step = task.steps[this.stepIndex];
    if (!step) {
      task.release();
      this.task = null;
      this.wantItems = {};
      return;
    }
    this.stepTime = 0;
    if (step.kind === 'goto') {
      this.walkRetries = 0;
      this.walkStep(step);
    } else if (step.kind === 'do') {
      step.fn();
      this.nextStep();
    }
  }

  private nextStep(): void {
    this.stepIndex++;
    this.startStep();
  }

  private walkRetries = 0;

  /** Walks a goto step; a walk that ended well short of its target (blocked in a crowd) tries again first. */
  private walkStep(step: Extract<Step, { kind: 'goto' }>): void {
    this.walkTo(step.target, step.node, () => {
      const short = Math.hypot(step.target.x - this.pos.x, step.target.z - this.pos.z) > FAR_ARRIVAL;
      if (short && this.walkRetries < WALK_RETRIES) {
        this.walkRetries++;
        this.walkStep(step);
        return;
      }
      this.nextStep();
    });
  }

  walkTo(target: Vec2, node?: string, onArrive?: () => void): void {
    const map = this.w.map;
    if (Math.hypot(target.x - this.pos.x, target.z - this.pos.z) < ARRIVE_EPSILON) {
      this.mover.stop();
      onArrive?.();
      return;
    }
    const from = map.nearestNode(this.pos.x, this.pos.z);
    const to = node ?? map.nearestNode(target.x, target.z);
    const path = from && to ? map.nav.findPath(from, to) : null;
    this.mover.go([...(path ?? []), target], onArrive);
  }
}

/**
 * Staff automation (§7): Attendants clean cabins and answer requests, Porters board guests, load luggage and
 * run the desk, Supply Runners restock bathrooms and fetch vendor crates. Each picks the most useful job
 * in its own carriage and shows what it is doing with an intent bubble.
 */
export class StaffManager {
  readonly members: StaffMember[] = [];
  private thinkTimer = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly w: World) {}

  /** Restores hired staff from the save. */
  init(): void {
    for (const [key, value] of Object.entries(this.w.data.staff)) {
      const [role, carriage] = key.split('_');
      // A helper whose carriage no longer has a place for them (session 53: the Washroom Car's porter moved to the
      // Family Sleeper with its desk) stays on the books but is not spawned.
      if (Number(carriage) < this.w.train.count && this.w.map.hasAnchor(Number(carriage), `home_${role}`)) this.spawn(role as StaffRole, Number(carriage), value.level, false);
    }
  }

  hire(role: StaffRole, carriage: number): StaffMember {
    const key = `${role}_${carriage}`;
    this.w.data.staff[key] = { level: 1 };
    this.w.save.markDirty();
    const member = this.spawn(role, carriage, 1, true);
    this.w.events.emit('staff.hired', { role, carriage });
    return member;
  }

  upgrade(role: StaffRole, carriage: number): void {
    const key = `${role}_${carriage}`;
    const entry = this.w.data.staff[key];
    if (!entry) return;
    entry.level++;
    this.w.save.markDirty();
    for (const m of this.members) {
      if (m.role === role && m.carriage === carriage && !m.temporary) {
        m.applyLevel(entry.level);
        this.w.particles.emit('star', m.pos.x, FLOOR_Y + 1.2, m.pos.z, 10, 0.3);
      }
    }
  }

  /** Rewarded "temporary porter": works one station stop, then waves goodbye. */
  hireTemporaryPorter(): void {
    const member = this.spawn('porter', 0, 1, true);
    member.temporary = true;
  }

  dismissTemporary(): void {
    for (const m of [...this.members]) {
      if (!m.temporary) continue;
      m.abort();
      this.w.particles.emit('dust', m.pos.x, FLOOR_Y + 0.5, m.pos.z, 12, 0.3);
      this.w.scene.remove(m.view.root);
      this.members.splice(this.members.indexOf(m), 1);
    }
  }

  count(role?: StaffRole): number {
    return this.members.filter((m) => !m.temporary && (!role || m.role === role)).length;
  }

  countsByRole(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const m of this.members) if (!m.temporary) counts[m.role] = (counts[m.role] ?? 0) + 1;
    return counts;
  }

  anyCarrying(kind: ItemKind): boolean {
    return this.members.some((m) => m.stack.has(kind));
  }

  /** Doors closing: nobody is left on the platform, and platform jobs end. */
  onDoorsClosing(): void {
    const door = this.w.map.doors()[0];
    for (const m of this.members) {
      if (m.pos.x > 2.2) {
        m.abort();
        m.pos.x = door.inside.x;
        m.pos.z = door.inside.z;
      }
    }
  }

  update(dt: number): void {
    this.thinkTimer -= dt;
    const think = this.thinkTimer <= 0;
    if (think) this.thinkTimer = 0.25;
    for (const m of this.members) {
      if (think && m.isIdle) {
        const task = this.findTask(m);
        if (task) m.assign(task);
      }
      m.update(dt);
    }
  }

  private spawn(role: StaffRole, carriage: number, level: number, animate: boolean): StaffMember {
    const home = this.w.map.anchor(carriage, `home_${role}`);
    const member = new StaffMember(this.w, role, carriage, home);
    member.applyLevel(level);
    this.members.push(member);
    if (animate) {
      this.w.train.popIn(member.view.root);
      this.w.particles.emit('confetti', home.x, FLOOR_Y + 1.5, home.z, 30, 0.5);
    }
    return member;
  }

  private findTask(m: StaffMember): Task | null {
    switch (m.role) {
      case 'attendant':
        return this.attendantTask(m);
      case 'porter':
        return this.porterTask(m);
      case 'runner':
        return this.runnerTask(m);
      default:
        // The venue carriages' staff (session 20): their jobs live with the venue.
        return this.w.venues.taskFor(m);
    }
  }

  /**
   * Session 40 (owner: "attendants stop performing their tasks… as the train expands"): an attendant looks after their
   * own carriage first, then any passenger carriage that has no attendant of its own, nearest first, so a new sleeper
   * is never left with dirty rooms and unanswered guests because its own attendant has not been hired yet.
   */
  private attendantTask(m: StaffMember): Task | null {
    for (const carriage of this.attendantScope(m)) {
      const task = this.attendantTaskIn(m, carriage);
      if (task) return task;
    }
    return this.returnTask(m);
  }

  private attendantScope(m: StaffMember): number[] {
    const w = this.w;
    const covered = new Set(this.members.filter((o) => o.role === 'attendant' && !o.temporary).map((o) => o.carriage));
    const others: number[] = [];
    for (let i = 0; i < w.train.count; i++) {
      const type = w.train.types[i];
      if (i !== m.carriage && isPassengerType(type) && !covered.has(i)) others.push(i);
    }
    others.sort((a, b) => Math.abs(a - m.carriage) - Math.abs(b - m.carriage));
    return [m.carriage, ...others];
  }

  private attendantTaskIn(m: StaffMember, carriage: number): Task | null {
    const w = this.w;
    const inScope = (c: number): boolean => c === carriage;
    // 1. Answer a request in this carriage, once trained to serve (session 24: until then requests are the conductor's).
    const serves = m.level >= w.econ.staff.attendantServesFromLevel;
    const guest = serves ? w.guests.openRequests().find((g) => g.cabin && inScope(g.cabin.carriage) && !(g as Guest & { reservedBy?: StaffMember }).reservedBy) : undefined;
    if (guest && guest.cabin && isDwellNeed(guest.request)) {
      // Turning a First or Royal bed down: straight to the cabin, a moment at the room.
      const cabin = guest.cabin;
      const need = guest.request;
      const reserved = guest as Guest & { reservedBy?: StaffMember };
      reserved.reservedBy = m;
      return {
        label: need, icon: need,
        steps: [
          { kind: 'goto', target: cabin.center, node: cabin.node },
          { kind: 'stand', until: () => guest.request !== need, timeout: 4 },
        ],
        release: () => { reserved.reservedBy = undefined; },
      };
    }
    if (guest && guest.cabin && guest.request && guest.request !== 'bathroom' && !isDwellNeed(guest.request)) {
      const item = guest.request as ItemKind;
      const cabin = guest.cabin;
      const reserved = guest as Guest & { reservedBy?: StaffMember };
      reserved.reservedBy = m;
      const steps: Step[] = [];
      if (!m.stack.has(item)) {
        const source = this.nearestSource(item, carriage);
        if (!source) {
          reserved.reservedBy = undefined;
          return null;
        }
        steps.push({ kind: 'do', fn: () => (m.wantItems = { [item]: 1 }) });
        steps.push({ kind: 'goto', target: source });
        steps.push({ kind: 'stand', until: () => m.stack.has(item), timeout: 3 });
      }
      steps.push({ kind: 'goto', target: cabin.center, node: cabin.node });
      steps.push({ kind: 'stand', until: () => guest.request !== item || !m.stack.has(item), timeout: 3 });
      steps.push({ kind: 'do', fn: () => this.binLeftovers(m) });
      return { label: 'request', icon: item, steps, release: () => { reserved.reservedBy = undefined; m.wantItems = {}; } };
    }
    // 2. Tidy a used room in this carriage: one visit to its pad.
    const cabin = w.train.cabins.find((c) => inScope(c.carriage) && c.unlocked && c.isDirty && c.vacated && !c.cleaner);
    if (cabin) {
      cabin.cleaner = m;
      const spot = cabin.spots[0] ?? cabin.center;
      const steps: Step[] = [
        { kind: 'goto', target: spot, node: cabin.node },
        { kind: 'stand', until: () => !cabin.isDirty, timeout: 8 },
      ];
      return { label: 'clean', icon: 'broom', steps, release: () => { if (cabin.cleaner === m) cabin.cleaner = null; } };
    }
    // 3. The night shift: a sleeping guest's shoes by their door, once the attendant is trained for it.
    const shoes = serves ? w.train.shoesToShine(m.pos, carriage) : null;
    if (shoes) {
      return {
        label: 'shoes', icon: 'shoe',
        steps: [
          { kind: 'goto', target: shoes.shoePad },
          { kind: 'stand', until: () => shoes.shoes !== 'dirty', timeout: 6 },
        ],
        release: () => undefined,
      };
    }
    // 4. Fix list 4.6: a minibar in this carriage short of snacks: a box from the service counter, into the room.
    const room = w.train.minibarToRestock(m.pos, carriage);
    if (room) {
      const steps: Step[] = [];
      if (!m.stack.has('snack')) {
        const source = this.nearestSource('snack', carriage);
        if (!source) return null;
        steps.push({ kind: 'do', fn: () => (m.wantItems = { snack: 1 }) });
        steps.push({ kind: 'goto', target: source });
        steps.push({ kind: 'stand', until: () => m.stack.has('snack'), timeout: 3 });
      }
      steps.push({ kind: 'goto', target: room.center, node: room.node });
      steps.push({ kind: 'stand', until: () => !m.stack.has('snack') || w.train.minibarShort(room) <= 0, timeout: 3 });
      steps.push({ kind: 'do', fn: () => this.binLeftovers(m) });
      return { label: 'restock', icon: 'snack', steps, release: () => (m.wantItems = {}) };
    }
    return null;
  }

  private porterTask(m: StaffMember): Task | null {
    const w = this.w;
    const station = w.station;
    const luggageCarPorter = w.train.types[m.carriage] === 'luggage';
    if (w.journey.doorsOpen) {
      // Board first: guests waiting is the most visible thing on a platform.
      if (!luggageCarPorter && w.guests.canBoard() && !this.someoneAt('board', m)) {
        const zone = station.boardingPoint();
        return {
          label: 'board', icon: 'ticket',
          steps: [
            { kind: 'goto', target: zone, node: w.map.doors()[0].outsideNode },
            // Session 42: leave once nobody is left to sell to. Travellers with no room never buy, and waiting on them
            // kept the porter at the stand for the whole stop while ticketed guests queued at the desk.
            { kind: 'stand', until: () => !w.guests.hasBoarder() || !w.journey.doorsOpen, timeout: 30 },
          ],
          release: () => this.releaseRole('board', m),
          ...this.claimRole('board', m),
        };
      }
      if (station.luggagePile > 0 && w.train.luggageStored < w.train.luggageCapacity) {
        const pile = station.luggagePoint();
        const rack = this.nearestRack(pile);
        // Only as many bags as the rack has room for (session 42: a full rack left a porter holding one for the ride).
        m.stack.capacity = m.baseCapacity();
        const places = Math.max(1, Math.min(m.stack.capacity, w.train.luggageCapacity - w.train.luggageStored));
        m.wantItems = { luggage: places, surfboard: Math.floor(places / 2) };
        return {
          label: 'luggage', icon: 'luggage',
          steps: [
            { kind: 'goto', target: pile },
            { kind: 'stand', until: () => m.stack.isFull || station.luggagePile === 0 || !w.journey.doorsOpen, timeout: 8 },
            { kind: 'goto', target: rack.pos, node: rack.node },
            { kind: 'stand', until: () => !(m.stack.has('luggage') || m.stack.has('surfboard')) || w.train.luggageStored >= w.train.luggageCapacity, timeout: 6 },
            { kind: 'do', fn: () => this.binLeftovers(m) },
          ],
          release: () => {
            m.wantItems = {};
            m.stack.capacity = m.baseCapacity();
          },
        };
      }
    }
    // The desk (session 24: every ticketed guest is handed their key there), whenever nobody waits at the stand.
    // Session 40: any desk with someone ready (the lobby's, or the second entrance's), the nearest first; each desk is
    // a role of its own, so two porters work two desks.
    const ready = luggageCarPorter ? [] : w.guests.readyDesks().sort((a, b) => Math.abs(a.carriage - m.carriage) - Math.abs(b.carriage - m.carriage));
    for (const desk of ready) {
      const role = desk.carriage === 0 ? 'desk' : `desk:${desk.carriage}`;
      if (this.someoneAt(role, m)) continue;
      const spot = w.map.anchor(desk.carriage, 'deskService');
      return {
        label: 'desk', icon: 'key',
        steps: [
          { kind: 'goto', target: spot, node: `c${desk.carriage}:desk` },
          { kind: 'stand', until: () => !w.guests.deskReady(desk) || (w.journey.doorsOpen && w.guests.canBoard() && !this.someoneAt('board', m)), timeout: 20 },
        ],
        release: () => this.releaseRole(role, m),
        ...this.claimRole(role, m),
      };
    }
    // Luggage still in hand after the doors closed: finish the job indoors (once the rack has room; until then the
    // porter waits at their spot instead of standing at a full rack, session 42).
    if ((m.stack.has('luggage') || m.stack.has('surfboard')) && w.train.luggageStored < w.train.luggageCapacity) {
      const rack = this.nearestRack(m.pos);
      return {
        label: 'luggage', icon: 'luggage',
        steps: [
          { kind: 'goto', target: rack.pos, node: rack.node },
          { kind: 'stand', until: () => !(m.stack.has('luggage') || m.stack.has('surfboard')), timeout: 5 },
          { kind: 'do', fn: () => this.binLeftovers(m) },
        ],
        release: () => undefined,
      };
    }
    return this.returnTask(m);
  }

  private runnerTask(m: StaffMember): Task | null {
    const w = this.w;
    const station = w.station;
    const facilities = w.data.facilities;
    const max = w.econ.facilities;
    // Vendor crates only exist during a stop, so they come first.
    if (w.journey.doorsOpen && station.vendorCrates > 0 && (facilities.supplyTowel < max.supplyShelfMax || facilities.supplyRoll < max.supplyShelfMax)) {
      const vendor = station.vendorPoint();
      const drop = w.map.anchor(m.carriage, 'crateDrop');
      return {
        label: 'crate', icon: 'crate',
        steps: [
          { kind: 'do', fn: () => (m.wantItems = { crate: 1 }) },
          { kind: 'goto', target: vendor },
          { kind: 'stand', until: () => m.stack.has('crate') || station.vendorCrates === 0 || !w.journey.doorsOpen, timeout: 5 },
          { kind: 'goto', target: drop },
          { kind: 'stand', until: () => !m.stack.has('crate'), timeout: 5 },
        ],
        release: () => (m.wantItems = {}),
      };
    }
    const threshold = max.bathroomRestockThreshold;
    const bath = w.train.bathrooms.find((b) => b.unlocked && !b.restocker && b.uses <= threshold);
    // The stores' shelves first; the washroom car's closet (never empty) when they run dry.
    const closet = w.train.indexOfType('bathroom') !== null;
    if (bath && (closet || facilities.supplyTowel > 0 || facilities.supplyRoll > 0)) {
      bath.restocker = m;
      // One towel set fills the shelf (owner, 1 Dec).
      const steps: Step[] = [{ kind: 'do', fn: () => (m.wantItems = { towel: 1 }) }];
      if (!m.stack.has('towel')) {
        const at = w.train.supplySource('towel', m.pos) ?? w.map.anchor(m.carriage, 'shelf_towel');
        steps.push({ kind: 'goto', target: at });
        steps.push({ kind: 'stand', until: () => m.stack.has('towel') || !w.train.hasSupply('towel'), timeout: 4 });
      }
      steps.push({ kind: 'goto', target: bath.restock, node: bath.node });
      steps.push({ kind: 'stand', until: () => !this.canRestock(m, bath), timeout: 5 });
      steps.push({ kind: 'do', fn: () => this.binLeftovers(m) });
      return { label: 'restock', icon: 'towel', steps, release: () => { if (bath.restocker === m) bath.restocker = null; m.wantItems = {}; } };
    }
    return this.returnTask(m);
  }

  private canRestock(m: StaffMember, bath: Bathroom): boolean {
    const max = this.w.econ.facilities;
    return m.stack.has('towel') && bath.uses < max.bathroomTowelMax;
  }

  /** Anything left in hand that nobody needs goes back where it came from (the bin is the last resort). */
  private returnTask(m: StaffMember): Task | null {
    const kind = this.w.demand.firstSurplus(m);
    if (!kind) return null;
    const target = this.returnPoint(kind, m) ?? this.nearestBin(m.pos);
    if (!target) return null;
    return {
      label: 'return', icon: kind,
      steps: [
        { kind: 'goto', target },
        { kind: 'stand', until: () => this.w.demand.surplus(m, kind) === 0, timeout: 3 },
      ],
      release: () => undefined,
    };
  }

  private returnPoint(kind: ItemKind, m: StaffMember): Vec2 | null {
    const map = this.w.map;
    const supply = this.w.train.indexOfType('supply');
    switch (kind) {
      case 'tea':
      case 'coffee':
      case 'champagne':
      case 'blanket':
      case 'pillow':
      case 'newspaper':
      case 'breakfast':
      case 'snack':
      case 'sandwich':
        return this.nearestSource(kind, m.carriage);
      case 'towel':
      case 'roll':
        return this.w.train.supplySource(kind, m.pos);
      case 'crate':
        return supply !== null ? map.anchor(supply, 'crateDrop') : null;
      case 'luggage':
      case 'surfboard':
        return this.nearestRack(m.pos).pos;
      default:
        // Venue dishes are made for someone: left over, they are simply set down (the bin).
        return null;
    }
  }

  private binLeftovers(m: StaffMember): void {
    m.wantItems = {};
  }

  private nearestSource(item: ItemKind, carriage: number): Vec2 | null {
    const map = this.w.map;
    // The urn serves drinks, the paper and breakfast; the linen cupboard blankets, pillows and towels.
    const name = sourceAnchorFor(item);
    const candidates: Vec2[] = [];
    for (let i = 0; i < map.count; i++) if (map.hasAnchor(i, name) && isPassengerType(map.layoutOf(i).type)) candidates.push(map.anchor(i, name));
    if (candidates.length === 0) return null;
    const ref = map.anchor(carriage, `home_attendant`);
    candidates.sort((a, b) => Math.abs(a.z - ref.z) - Math.abs(b.z - ref.z));
    return candidates[0];
  }

  private nearestRack(from: Vec2): { pos: Vec2; node: string } {
    const map = this.w.map;
    const options: { pos: Vec2; node: string }[] = [{ pos: map.anchor(0, 'rack'), node: 'c0:rack' }];
    const luggage = this.w.train.indexOfType('luggage');
    const lobbyFull = this.w.train.luggageStored >= this.w.train.lobbyRackCapacity;
    if (luggage !== null) options.push({ pos: map.anchor(luggage, 'rack'), node: `c${luggage}:rack` });
    if (luggage !== null && lobbyFull) return options[1];
    options.sort((a, b) => Math.abs(a.pos.z - from.z) - Math.abs(b.pos.z - from.z));
    return options[0];
  }

  private nearestBin(from: Vec2): Vec2 | null {
    const map = this.w.map;
    const bins: Vec2[] = [];
    for (let i = 0; i < map.count; i++) if (map.hasAnchor(i, 'bin')) bins.push(map.anchor(i, 'bin'));
    bins.sort((a, b) => Math.abs(a.z - from.z) - Math.abs(b.z - from.z));
    return bins[0] ?? null;
  }

  private readonly roles = new Map<string, StaffMember>();

  private someoneAt(role: string, except: StaffMember): boolean {
    const holder = this.roles.get(role);
    return !!holder && holder !== except && this.members.includes(holder) && !holder.isIdle;
  }

  private claimRole(role: string, m: StaffMember): Record<string, never> {
    this.roles.set(role, m);
    return {};
  }

  private releaseRole(role: string, m: StaffMember): void {
    if (this.roles.get(role) === m) this.roles.delete(role);
  }

  /** Cabin being cleaned or guest being served by staff (for the guidance arrow to skip). */
  isHandled(target: Cabin | Guest): boolean {
    if ('dirty' in target) return !!target.cleaner;
    return !!(target as Guest & { reservedBy?: StaffMember }).reservedBy;
  }

  temp(): THREE.Vector3 {
    return this.tmp;
  }
}

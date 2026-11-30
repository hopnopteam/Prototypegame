import * as THREE from 'three';
import type { Vec2 } from '../core/types';
import { planPath } from './PathPlanner';
import type { World } from './World';

const ARRIVE = 0.22;
const REPATH_SECONDS = 0.6;
/** The average player's work bursts (seconds, min and max) before each breather. */
const IDLE_BURST: [number, number] = [20, 60];
/** The bot saves for the next carriage once it is this many seconds of income away (Phase 3). */
const SAVE_WITHIN = 120;
/** Seconds of earnings in each income sample. */
const INCOME_WINDOW = 30;
/** How often a wandering player changes their mind (seconds). */
const WANDER_STEP = 1.5;

/**
 * The final audit (owner: "build human player profiles on top of the pacing bot"): what makes the bot play like a person.
 * Every field is optional behaviour on top of the bot's choices; with no profile the bot is exactly as before.
 */
export interface HumanProfile {
  /** Seconds before acting on something new to do (min, max). */
  react: [number, number];
  /** Extra seconds the first time a kind of job comes up (hesitating at a new mechanic). */
  hesitate: [number, number];
  /** Extra seconds before reacting to something outside the camera's picture. */
  notice: [number, number];
  /** Extra seconds before noticing an upgrade it can now afford, and the chance it is noticed late at all. */
  noticeTile: [number, number];
  missTile: number;
  /** Chance a walk starts with a short detour, and chance it heads the wrong way first. */
  detour: number;
  wrong: number;
  /** How far the stick wanders off the line (radians). */
  wobble: number;
  /** Seconds after one reaction pause before another can come (a person keeps going through a run of jobs). */
  reactGap: number;
  /** Chance it saves for a coupling within reach rather than buying the cheap thing in view (rolled every 90 s). */
  saveChance: number;
}
/** A new target seen again within this many seconds is not new (guidance can flick between two jobs). */
const SEEN_WITHIN = 12;
/** A target that moves less than this (metres) is still the same thing to do. */
const TARGET_JUMP = 2.5;
/** The next step of what is already in hand: no pause to react (a delivery, putting a spare back, scooping cash). */
const CONTINUING = new Set(['deliver', 'return', 'cash']);

/**
 * Plays the game like an attentive player: asks the guidance system for the most useful target and walks
 * there along the nav graph. Used to measure first-session pacing against the §14 timeline and to catch
 * soft-locks; also handy for recording hands-free footage. Enable with the #autoplay link or dev tools.
 */
export class Autopilot {
  enabled = false;
  private path: Vec2[] = [];
  private target: Vec2 | null = null;
  private repath = 0;
  private stuck = 0;
  private lastPos: Vec2 = { x: 0, z: 0 };
  /**
   * Phase 3, the pacing simulator's profiles: the extra time an average player spends idle or wandering, as a share of
   * the time spent working (0 = the efficient "fast player"; 0.3 = the "average player": 30% more time on top). Work
   * comes in bursts of `IDLE_BURST` seconds, each followed by `idleShare` × that idling: half of it standing still,
   * half wandering in short random pushes. Its own seeded random, so the game's randomness is untouched.
   */
  idleShare = 0;
  private burstLeft = 0;
  private lastBurst = 0;
  private idleLeft = 0;
  private wanderLeft = 0;
  private seed = 0x2f6b1;
  /** Income per second (an average over about a minute), from the wallet going up. */
  incomeRate = 0;
  /**
   * Phase 4d (owner): once the bot starts saving for a coupling it keeps saving until it buys it. With false it
   * re-decides every frame from its recent income (the Phase 3 rule), so a stop's fares can tip it either way, like a
   * distracted player (the pacing simulator's `--save=old`).
   */
  stickySave = true;
  private savingFor: string | null = null;
  private lastCash = -1;
  private earned = 0;
  private window = 0;
  /** The final audit: the human profile (null: the plain bot), and its state. */
  human: HumanProfile | null = null;
  private clock = 0;
  private waitLeft = 0;
  private detourTo: Vec2 | null = null;
  private detourLeft = 0;
  private readonly seenAt = new Map<string, number>();
  private readonly seenReasons = new Set<string>();
  private readonly noticedTiles = new Set<string>();
  private lastPause = -1e9;
  private skipTilesUntil = -1;
  private lastTarget: { reason: string; x: number; z: number } | null = null;
  private saveRollAt = -1;
  private saveRoll = true;
  /** Seconds spent waiting before acting (reaction and noticing) and walking detours: for the audit's report. */
  hesitated = 0;
  /** Where the pauses went (seconds): reacting, a first time, off screen, an upgrade noticed late. */
  readonly pauseBy = { react: 0, first: 0, offScreen: 0, tile: 0 };
  detoured = 0;

  /** A seed of its own for each run (the audit's seeds), so profiles differ between seeds but replay exactly. */
  seedWith(n: number): void {
    this.seed = (0x2f6b1 + Math.imul(n, 0x9e3779b1)) | 0;
  }

  /** Gems v2 pacing runs: take every capped reward ad when it is offered (§8.4). */
  watchAds = false;

  constructor(private readonly w: World, private readonly setStick: (x: number, y: number) => void) {}

  private useGems(): void {
    const g = this.w.gems;
    let best: 'speed' | 'capacity' | 'fareBonus' | null = null;
    let cost = Infinity;
    for (const t of ['fareBonus', 'capacity', 'speed'] as const) {
      const c = g.nextCost(t);
      if (c !== null && c < cost) { cost = c; best = t; }
    }
    if (best && this.w.wallet.get('gems') >= cost) g.buyConductor(best);
    if (!this.watchAds) return;
    const rest = g.payRestOffer();
    if (rest) {
      if (rest.free) g.payRest(rest.id);
      else void g.watchAd('payRest', () => g.payRest(rest.id));
    }
    if (g.starBonus > 0) void g.watchAd('starBonus', () => g.takeStarBonus());
    if (g.mailLeft > 0) void g.watchAd('mailTrain', () => g.takeMail());
    if (!g.vipDue() && this.w.flow.allows('rush')) void g.watchAd('callVip', () => g.callVip());
    const hire = g.earningHire();
    if (hire) void g.watchAd('hireSkip', () => g.skipHire(hire));
  }

  update(dt: number): void {
    if (!this.enabled) return;
    const w = this.w;
    const player = w.player;
    this.repath -= dt;
    this.clock += dt;
    this.trackIncome(dt);
    // Gems v2: a free player spends their gems on the conductor (the cheapest next level first); the ads profile takes
    // every capped reward ad on offer.
    if (w.gems.on) this.useGems();
    // Like a player who follows the Rail Miles hint: spend them as soon as the Conductor sheet unlocks.
    else if (w.progression.level >= w.econ.progression.unlockLevels.conductorUpgrades) {
      for (const key of ['capacity', 'fareBonus'] as const) if (w.buyConductorUpgrade(key)) break;
    }
    if (this.idleShare > 0 && this.idle(dt)) return;
    const target = w.guidance.bestTarget(true);
    if (this.human && this.humanGate(target, dt)) return;
    const changed = !target || !this.target || Math.hypot(target.x - this.target.x, target.z - this.target.z) > 0.3;
    if (changed || this.repath <= 0) {
      this.target = target;
      this.path = target ? this.plan(target) : [];
      this.repath = REPATH_SECONDS;
    }
    if (!this.target) {
      this.setStick(0, 0);
      return;
    }
    // Drop waypoints already reached.
    while (this.path.length > 1 && Math.hypot(this.path[0].x - player.pos.x, this.path[0].z - player.pos.z) < ARRIVE * 1.5) this.path.shift();
    const next = this.path[0] ?? this.target;
    const dx = next.x - player.pos.x;
    const dz = next.z - player.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < ARRIVE && this.path.length <= 1) {
      this.setStick(0, 0);
      return;
    }
    const k = Math.min(1, d / 0.5);
    if (this.human && this.human.wobble > 0) {
      // A hand on a phone: the line wanders a little either side as it walks.
      const a = this.human.wobble * Math.sin(this.clock * 1.3 + (this.seed & 7)) * Math.min(1, d / 1.5);
      const c = Math.cos(a), sn = Math.sin(a);
      this.setStick(((dx * c - dz * sn) / d) * k, ((dx * sn + dz * c) / d) * k);
    } else this.setStick((dx / d) * k, (dz / d) * k);

    // Unstick: if we barely moved while trying, re-plan from scratch.
    const moved = Math.hypot(player.pos.x - this.lastPos.x, player.pos.z - this.lastPos.z);
    this.lastPos = { x: player.pos.x, z: player.pos.z };
    this.stuck = moved < 0.002 ? this.stuck + dt : 0;
    if (this.stuck > 0.8) {
      this.stuck = 0;
      // Someone is standing on the waypoint: if it is close, treat it as reached and carry on.
      if (this.path.length > 1 && d < 0.8) this.path.shift();
      else {
        this.repath = 0;
        this.path = [];
      }
    }
  }

  /**
   * Phase 3 (owner: "real players chase the new carriage, and the bot should too"): keep an average of what the
   * player earns, and while the next coupling is within `SAVE_WITHIN` seconds of that income, save for it instead of
   * spending on cheaper tiles (`Guidance.botSaving`).
   */
  private trackIncome(dt: number): void {
    const w = this.w;
    const cash = w.wallet.get('cash');
    if (this.lastCash >= 0 && cash > this.lastCash) this.earned += cash - this.lastCash;
    this.lastCash = cash;
    this.window += dt;
    if (this.window >= INCOME_WINDOW) {
      const rate = this.earned / this.window;
      this.incomeRate = this.incomeRate === 0 ? rate : this.incomeRate * 0.5 + rate * 0.5;
      this.earned = 0;
      this.window = 0;
    }
    const couple = w.tiles.coupling();
    const left = couple ? w.unlocks.remaining(couple.def.id) - cash : Infinity;
    const within = left > 0 && left <= this.incomeRate * SAVE_WITHIN;
    if (this.human) {
      // A person sometimes buys the cheap thing in view instead of saving: the choice is re-made every 90 s.
      if (this.clock >= this.saveRollAt) {
        this.saveRollAt = this.clock + 90;
        this.saveRoll = this.rand() < this.human.saveChance;
      }
      w.guidance.botSaving = (within && this.saveRoll) || this.clock < this.skipTilesUntil;
      return;
    }
    if (!this.stickySave) {
      w.guidance.botSaving = within;
      return;
    }
    // Saving once started holds while that same coupling is on show and unpaid.
    if (this.savingFor && (!couple || couple.def.id !== this.savingFor || left <= 0)) this.savingFor = null;
    if (!this.savingFor && within && couple) this.savingFor = couple.def.id;
    w.guidance.botSaving = this.savingFor !== null && left > 0;
  }

  /**
   * The human layer: before acting on something new, a pause (reaction, a first-time hesitation, noticing what is off
   * screen or an upgrade now affordable), then perhaps a detour or a few steps the wrong way. True while it holds the
   * bot (the stick is set here).
   */
  private humanGate(target: Vec2 | null, dt: number): boolean {
    const h = this.human!;
    const w = this.w;
    const p = w.player.pos;
    if (this.waitLeft > 0) {
      this.waitLeft -= dt;
      this.hesitated += dt;
      this.setStick(0, 0);
      return true;
    }
    if (this.detourTo) {
      this.detourLeft -= dt;
      this.detoured += dt;
      const dx = this.detourTo.x - p.x;
      const dz = this.detourTo.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.3 || this.detourLeft <= 0) {
        this.detourTo = null;
        this.repath = 0;
      } else {
        this.setStick(dx / d, dz / d);
        return true;
      }
    }
    if (!target) return false;
    const reason = w.guidance.reason;
    // Something new to do: another kind of job, or the same kind somewhere else (a target that walks, like a guest,
    // or a pile that grows, is the same thing); one seen moments ago is not new.
    const prev = this.lastTarget;
    const moved = !prev || prev.reason !== reason || Math.hypot(prev.x - target.x, prev.z - target.z) > TARGET_JUMP;
    this.lastTarget = { reason, x: target.x, z: target.z };
    if (!moved || CONTINUING.has(reason)) return false;
    const firstTime = !this.seenReasons.has(reason);
    if (!firstTime && reason !== 'tile' && this.clock - this.lastPause < h.reactGap) return false;
    const key = `${reason}:${Math.round(target.x / TARGET_JUMP)},${Math.round(target.z / TARGET_JUMP)}`;
    const last = this.seenAt.get(key);
    this.seenAt.set(key, this.clock);
    if (last != null && this.clock - last < SEEN_WITHIN) return false;
    if (this.seenAt.size > 400) for (const [k, t] of this.seenAt) if (this.clock - t > SEEN_WITHIN) this.seenAt.delete(k);
    const span = (r: [number, number]): number => r[0] + this.rand() * (r[1] - r[0]);
    let wait = span(h.react);
    this.pauseBy.react += wait;
    if (!this.seenReasons.has(reason)) {
      this.seenReasons.add(reason);
      const x = span(h.hesitate);
      wait += x;
      this.pauseBy.first += x;
    }
    // An upgrade is noticed once: now and then only after a while (the first time it becomes the thing to do).
    if (reason === 'tile') {
      const tileKey = `${Math.round(target.x * 2)},${Math.round(target.z * 2)}`;
      if (!this.noticedTiles.has(tileKey)) {
        this.noticedTiles.add(tileKey);
        if (this.rand() < h.missTile) {
          // Not spotted yet: it carries on with other jobs and buys nothing cheap meanwhile (it is not standing still).
          const x = span(h.noticeTile);
          this.skipTilesUntil = this.clock + x;
          this.pauseBy.tile += x;
          return false;
        }
      }
    }
    if (this.offScreen(target)) {
      const x = span(h.notice);
      wait += x;
      this.pauseBy.offScreen += x;
    }
    this.waitLeft = wait;
    this.lastPause = this.clock;
    // Then, now and then, a few steps somewhere else first (a detour, or the wrong way).
    const roll = this.rand();
    if (roll < h.wrong + h.detour) {
      const away = Math.atan2(p.z - target.z, p.x - target.x);
      const a = roll < h.wrong ? away + (this.rand() - 0.5) * 0.8 : this.rand() * Math.PI * 2;
      const r = roll < h.wrong ? 2.5 + this.rand() * 2 : 1.2 + this.rand() * 1.8;
      const to = { x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r };
      if (w.map.walk.isWalkable(to.x, to.z)) {
        this.detourTo = to;
        this.detourLeft = 4;
      }
    }
    this.setStick(0, 0);
    return true;
  }

  /** Whether a floor point is outside the camera's picture (the HUD's bands at the top and bottom count as off). */
  private offScreen(at: Vec2): boolean {
    const v = this.probe.set(at.x, 0.6, at.z).project(this.w.stage.rig.camera);
    return v.z >= 1 || Math.abs(v.x) > 0.95 || v.y > 0.82 || v.y < -0.85;
  }
  private readonly probe = new THREE.Vector3();

  /** True while the average player is taking a breather (looking around, wandering); the stick is set here. */
  private idle(dt: number): boolean {
    if (this.idleLeft > 0) {
      this.idleLeft -= dt;
      this.wanderLeft -= dt;
      if (this.wanderLeft <= 0) {
        this.wanderLeft = WANDER_STEP;
        // Half the pushes stand still, half walk a few steps a random way (walls simply stop them).
        if (this.rand() < 0.5) this.setStick(0, 0);
        else {
          const a = this.rand() * Math.PI * 2;
          this.setStick(Math.cos(a) * 0.7, Math.sin(a) * 0.7);
        }
      }
      if (this.idleLeft <= 0) {
        this.repath = 0;
        this.setStick(0, 0);
      }
      return this.idleLeft > 0;
    }
    this.burstLeft -= dt;
    if (this.burstLeft <= 0) {
      // A breather after each burst of work (none before the first), as long as `idleShare` of that burst.
      if (this.lastBurst > 0) this.idleLeft = this.lastBurst * this.idleShare;
      this.lastBurst = IDLE_BURST[0] + this.rand() * (IDLE_BURST[1] - IDLE_BURST[0]);
      this.burstLeft = this.lastBurst;
    }
    return false;
  }

  /** A small seeded random of its own (mulberry32), so the game's random stream is unchanged. */
  private rand(): number {
    let t = (this.seed = (this.seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private plan(target: Vec2): Vec2[] {
    return planPath(this.w, this.w.player.pos, target);
  }
}

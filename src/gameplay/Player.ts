import { SCOOTER_SPEED_BONUS } from '../config/content';
import { approach, dampAngle } from '../core/math';

/** The share of full braking a quick-travel dash plans its stop with (it arrives without overshooting). */
const DASH_BRAKE_SHARE = 0.6;
/** How many pairs of shoes the lobby sells (content.ts `shoes_1`…). */
const SHOE_TILES = 4;
/** How fast a dash takes a turn of its route, as a multiple of walking pace. */
const DASH_CORNER_SPEED = 1.2;
/** How briskly the conductor turns to face the way they walk (session 20: 22, was 14: near on the spot, as in MPH). */
const TURN_SHARPNESS = 22;
/** How quickly the standing conductor is drawn turning to clear a carried stack. */
const SHOWN_TURN = 8;
import type { Vec2 } from '../core/types';
import { FLOOR_Y } from '../world/CarriageView';
import { FIRST_PERSON, FPS } from '../config/cameraStyle';

/** Session 69: pushing this long without moving checks for a sealed pocket of floor. */
const POCKET_CHECK_SECONDS = 1.5;
import { CharacterView, CONDUCTOR_LOOK, type CharacterAction } from '../world/CharacterView';
import type { Actor } from './Actor';
import { CarryStack } from './CarryStack';
import { clearFacing, STACK_HALF, STACK_NOSE } from './loadClear';
import { OUTFITS, type OutfitDef } from '../config/wardrobe';
import { ConductorGear } from '../world/ConductorGear';
import type { Input } from './Input';
import { PathFollower, pocketExit } from './PathPlanner';
import type { World } from './World';

const PLAYER_SCALE = 1.1;
/**
 * Owner, 30 Nov ("add some fun idle animations when the player is standing… when nothing is happening"): standing
 * still with empty hands and no job, the conductor does something now and then, in turn (no game randomness, so the
 * simulation is unchanged): rocks on the heels, checks the time, tips the cap, looks about, a little jig, a stretch.
 */
const IDLE_MOVES: readonly [CharacterAction, number][] = [['heels', 2.6], ['watch', 2.6], ['tipCap', 1.4], ['look', 4.6], ['jig', 2.2], ['yawn', 2.1]];
/** Seconds standing before the first idle move, and the rest between moves (in turn). */
const IDLE_FIRST = 3.5;
/** Below this speed (m/s) a conductor pushing into something is drawn as standing (their load turned clear). */
const PRESSING_SPEED = 0.6;
/** How far (in 15° steps either way) a walking conductor's body may be angled for their load to clear something. */
const WALK_TURN_STEPS = 4;
/** How much room (metres) the conductor needs round them for an idle flourish. */
const IDLE_ROOM = 0.6;
const IDLE_GAPS = [4.5, 6.5, 5.5];

/** The conductor: one finger to walk, everything else happens by walking over things. */
export class Player implements Actor {
  readonly isPlayer = true;
  readonly workMultiplier = 1;
  readonly pos: Vec2;
  /** A touch taller than everyone else, so the eye finds the conductor first. */
  readonly view = new CharacterView(CONDUCTOR_LOOK, PLAYER_SCALE);
  private readonly gear: ConductorGear;
  readonly stack: CarryStack;
  private vx = 0;
  private vz = 0;
  private facing = Math.PI;
  /** The way the conductor is drawn facing (zero clipping; `facing` is the one play keeps). */
  private shownFacing = NaN;
  idleSeconds = 0;
  speedNow = 0;
  /** How long the conductor has pushed without moving (a sealed pocket is checked for after `POCKET_CHECK_SECONDS`). */
  private pushedFor = 0;
  /** Current velocity (m/s), for the camera's lead. */
  get velocity(): { x: number; z: number } {
    return { x: this.vx, z: this.vz };
  }

  /** 0…1: how far into a stride the conductor is (the camera eases out a touch as they pick up pace). */
  strideAmount = 0;
  private strideTime = 0;
  private strideAngle = 0;
  /** Quick travel (tap a carriage on the train map): walks the route at dash speed until you touch the stick. */
  readonly travel: PathFollower;
  private dashTrail = 0;
  private readonly ground = { x: 0, y: 0 };
  /** What was carried last frame (a change plays a pickup or a hand-over). */
  private lastCount = 0;
  /** The idle moves: when the next is due (seconds of standing), which comes next, and the one playing. */
  private idleNext = IDLE_FIRST;
  private idleTurn = 0;
  private idleMove: CharacterAction | null = null;
  private hadSupply = false;

  constructor(private readonly w: World, private readonly input: Input, spawn: Vec2) {
    this.pos = { x: spawn.x, z: spawn.z };
    this.stack = new CarryStack(this.view.stackAnchor, w.scene, w.tweens, this.capacity(), this.view.boardAnchor, this.view);
    this.travel = new PathFollower(w);
    this.gear = new ConductorGear(this.view, CONDUCTOR_LOOK);
    w.scene.add(this.view.root);
  }

  /** The outfit being worn (falls back to the classic navy if the saved one is not available). */
  outfit(): OutfitDef {
    const w = this.w;
    // Skins off (config `switches.skins`): the classic navy, always.
    if (!w.econ.switches.skins) return OUTFITS[0];
    const chosen = OUTFITS.find((o) => o.id === w.data.cosmetics.outfit);
    const available = (o: OutfitDef): boolean => (o.minLevel !== undefined ? w.progression.level >= o.minLevel : w.data.cosmetics.outfits.includes(o.id));
    return chosen && available(chosen) ? chosen : OUTFITS[0];
  }

  travelTo(target: Vec2): void {
    this.travel.go(this.pos, target);
  }

  capacity(): number {
    const w = this.w;
    // The conductor's carry steps (gems), and the carry ×2 boost.
    return Math.round((w.econ.player.baseCarryCapacity + w.gems.effect().carry) * w.gems.carryMul());
  }

  speed(): number {
    const w = this.w;
    // The lobby's shoes (session 37) and the conductor's speed levels (gems).
    let speed = w.econ.player.moveSpeed * (1 + this.shoesLevel() * w.econ.player.shoes.perLevel) * (1 + w.gems.effect().speed + w.gems.uniformBonus('speed')) * (1 + w.data.meta.perks.speedBonus);
    if (w.monetization.scooterOwned) speed *= 1 + SCOOTER_SPEED_BONUS;
    if (Date.now() < w.data.monetization.speedBoostUntil) speed *= w.econ.rewarded.speedBoost.multiplier;
    speed *= w.gems.speedMul();
    // Phase 3: never faster than the cap, so the conductor never overshoots a door or loses the camera.
    return Math.min(speed, this.topSpeed());
  }

  /** Phase 3: the fastest the conductor ever walks (the starting speed × `player.speedCap`). */
  topSpeed(): number {
    return this.w.econ.player.moveSpeed * this.w.econ.player.speedCap;
  }

  /** Pairs of shoes bought in the lobby (tiles `c0.shoes_1`…). */
  shoesLevel(): number {
    let n = 0;
    for (let i = 1; i <= SHOE_TILES; i++) if (this.w.unlocks.isUnlocked(`c0.shoes_${i}`)) n++;
    return n;
  }

  get boosted(): boolean {
    return Date.now() < this.w.data.monetization.speedBoostUntil;
  }

  update(dt: number): void {
    const w = this.w;
    const p = w.econ.player;
    this.stack.capacity = this.capacity();
    let stick = this.input.read();
    // The thumb is read on screen; the autopilot already steers in train coordinates.
    if (!this.input.override) {
      // Shape the thumb: slow and precise near the centre, full speed a little before the rim.
      const throwLength = Math.hypot(stick.x, stick.y);
      if (throwLength > 1e-4) {
        const shaped = Math.pow(Math.min(1, throwLength / p.fullSpeedAt), p.stickCurve);
        stick = w.stage.rig.screenToGround((stick.x / throwLength) * shaped, (stick.y / throwLength) * shaped, this.ground);
      }
    }
    let max = this.speed();
    if (this.travel.active) {
      // Any touch on the stick takes back control.
      if (Math.hypot(stick.x, stick.y) > 0.15) this.travel.stop();
      else {
        const left = this.travel.remaining(this.pos);
        stick = this.travel.steer(this.pos, dt) ?? { x: 0, y: 0 };
        // Quick travel takes at most a second and a half, however long the train has grown.
        max *= Math.min(p.maxDashMultiplier, Math.max(p.dashMultiplier, left / (p.dashMaxSeconds * this.speed())));
        // Ease off in time to stop on the spot instead of overshooting it and stepping back (session 36).
        max = Math.min(max, Math.max(this.speed(), Math.sqrt(2 * p.braking * DASH_BRAKE_SHARE * left)));
        // …and slow into each turn (a gangway, a doorway) so it is taken in one smooth arc, never overshot.
        const turn = this.travel.toTurn(this.pos);
        const corner = this.speed() * DASH_CORNER_SPEED;
        if (turn < Infinity) max = Math.min(max, Math.sqrt(corner * corner + 2 * p.braking * DASH_BRAKE_SHARE * turn));
        this.dashTrail -= dt;
        if (this.dashTrail <= 0 && this.speedNow > 1) {
          this.dashTrail = 0.06;
          if (w.station.outsideTrain(this.pos)) w.particles.emit('scuff', this.pos.x, FLOOR_Y + 0.03, this.pos.z, 1, 0.1);
        }
      }
    }
    // Stride: a steady push the same way builds pace (quick travel has its own).
    const push = Math.hypot(stick.x, stick.y);
    const stride = w.econ.player.stride;
    if (!this.travel.active && push > 0.7) {
      const angle = Math.atan2(stick.x, stick.y);
      const turn = Math.abs(Math.atan2(Math.sin(angle - this.strideAngle), Math.cos(angle - this.strideAngle)));
      if (this.strideTime === 0 || turn > (stride.turnResetDegrees * Math.PI) / 180) {
        this.strideTime = dt;
        this.strideAngle = angle;
      } else {
        this.strideTime += dt;
        this.strideAngle = dampAngle(this.strideAngle, angle, 4, dt);
      }
    } else {
      this.strideTime = 0;
    }
    const ramp = Math.min(1, Math.max(0, (this.strideTime - stride.delaySeconds) / stride.rampSeconds));
    this.strideAmount = ramp * ramp * (3 - 2 * ramp);
    max *= 1 + (stride.multiplier - 1) * this.strideAmount;
    if (!this.travel.active) max = Math.min(max, this.topSpeed());
    if (this.strideAmount > 0.5) {
      this.dashTrail -= dt;
      if (this.dashTrail <= 0 && this.speedNow > 1) {
        this.dashTrail = 0.09;
        if (w.station.outsideTrain(this.pos)) w.particles.emit('scuff', this.pos.x, FLOOR_Y + 0.03, this.pos.z, 1, 0.1);
      }
    }
    // `stick` is now a walking direction in train coordinates (x across, y along the train).
    const tx = stick.x * max;
    const tz = stick.y * max;
    // Firmer when stopping or turning back than when setting off: you stop where you let go.
    const slowing = tx * this.vx + tz * this.vz < 0 || Math.hypot(tx, tz) < Math.hypot(this.vx, this.vz) - 0.05;
    const accel = (slowing ? p.braking : p.acceleration) * dt;
    this.vx = approach(this.vx, tx, accel);
    this.vz = approach(this.vz, tz, accel);
    // Safety net: if the floor ever closed around the conductor (a door shutting on them, a carriage
    // re-laid under them), step onto the nearest open floor instead of being stuck in a wall.
    const walk = w.map.playerWalk;
    if (!walk.isWalkable(this.pos.x, this.pos.z)) {
      const free = walk.nearestWalkable(this.pos.x, this.pos.z);
      this.pos.x = free.x;
      this.pos.z = free.z;
    }
    // Session 69: pushing for a while without moving at all may mean a sealed pocket of floor (furniture all round, no
    // way out); then step onto the nearest open floor that connects, as when a door shuts on the conductor.
    if (Math.hypot(tx, tz) > 0.3 && this.speedNow < 0.02) {
      this.pushedFor += dt;
      if (this.pushedFor > POCKET_CHECK_SECONDS) {
        this.pushedFor = 0;
        const out = pocketExit(w, this.pos);
        if (out) {
          this.pos.x = out.x;
          this.pos.z = out.z;
        }
      }
    } else this.pushedFor = 0;
    const moving = Math.hypot(this.vx, this.vz) > 0.05;
    if (moving) {
      const before = { x: this.pos.x, z: this.pos.z };
      w.map.playerWalk.move(this.pos, this.vx * dt, this.vz * dt, this.travel.active ? 0 : p.doorAssist, this.travel.active ? 1 : p.wallGlide);
      const mx = this.pos.x - before.x;
      const mz = this.pos.z - before.z;
      this.speedNow = Math.hypot(mx, mz) / Math.max(1e-4, dt);
      // Face the way the conductor actually goes (gliding along a wall included), never into the wall.
      if (this.speedNow > 0.4) this.facing = dampAngle(this.facing, Math.atan2(mx, mz), TURN_SHARPNESS, dt);
      else if (Math.hypot(tx, tz) > 0.1) this.facing = dampAngle(this.facing, Math.atan2(tx, tz), TURN_SHARPNESS, dt);
      this.idleSeconds = 0;
    } else {
      this.speedNow = 0;
      this.idleSeconds += dt;
    }
    this.view.setPosition(this.pos.x, FLOOR_Y, this.pos.z);
    // Zero clipping (drawing only): standing still with a stack in front, the conductor is drawn turned so it clears
    // the walls and furniture (a tray over the desk dipped into it). `facing` itself is unchanged.
    const reach = this.stack.stacked > 0 ? STACK_NOSE + this.stack.reach : 0;
    // Pressed up against a counter the stick still says "moving" while the body has stopped: that counts as standing
    // for the drawing (the tray reached into the desk as the conductor walked up to it).
    const pressing = moving && this.speedNow < PRESSING_SPEED;
    const still = !moving || pressing;
    // Walking past a counter with a tray, the body is angled up to 30° away from it so the tray clears it.
    const target = reach > 0 ? clearFacing(w.map.playerWalk, this.pos.x, this.pos.z, this.facing, reach, STACK_HALF, still ? 12 : WALK_TURN_STEPS) : this.facing;
    if (Number.isNaN(this.shownFacing)) this.shownFacing = target;
    else if (!still && reach <= 0) this.shownFacing = target;
    else this.shownFacing = dampAngle(this.shownFacing, target, still ? SHOWN_TURN : TURN_SHARPNESS, dt);
    // First person: the body (hidden) turns with the eyes, so what is carried stays in front of them.
    this.view.setFacing(FIRST_PERSON ? w.stage.rig.heading : this.shownFacing);
    // Character pass 2: what is carried sets the arms, and every item taken or handed over gets its own quick move.
    // The supplies box is the bottom of the stack (CarryStack.setSupply); a relaunch or a reset never leaves it behind.
    if (this.stack.supply && !w.station.supplyInHand) this.stack.setSupply(false);
    this.view.setCarrying(this.stack.stacked > 0, this.stack.board);
    if (this.stack.stacked > 0) this.view.setGrip(this.stack.gripHalf);
    this.view.stackCount = this.stack.stacked;
    this.view.setHandBags(this.stack.handBags(0), this.stack.handBags(1));
    this.view.stackReach = this.stack.reach;
    if (this.stack.count > this.lastCount || (this.stack.supply && !this.hadSupply)) this.view.act('pickup');
    else if (this.stack.count < this.lastCount || (!this.stack.supply && this.hadSupply)) this.view.act('place');
    this.lastCount = this.stack.count;
    this.hadSupply = this.stack.supply;
    this.updateIdleMoves(w);
    // Session 64: the conductor walks until a pair of shoes or a speed level is bought (the pace itself is unchanged).
    this.view.runGait = this.shoesLevel() + w.data.conductor.speed > 0 ? 1 : 0;
    this.view.update(dt, this.speedNow);
    const m = w.data.monetization;
    this.gear.update(dt, {
      outfit: this.outfit(),
      speedLevel: w.data.conductor.speed + this.shoesLevel(),
      capacityLevel: w.data.conductor.capacity,
      charmLevel: w.data.conductor.fareBonus,
      skating: this.boosted,
      scooter: w.monetization.scooterOwned,
      doubled: m.doubleFaresStop !== null && m.doubleFaresStop >= w.journey.stopSerial && m.doubleFaresStop <= w.journey.stopSerial + 1,
      speed: this.speedNow,
      carrying: !this.stack.isEmpty,
    });
    if (FIRST_PERSON) this.view.firstPerson((FPS.eye - FPS.stackBelow) / PLAYER_SCALE, FPS.stackAhead / PLAYER_SCALE);
    this.stack.update(dt, moving, w.time);

    if (this.boosted && moving && Math.random() < dt * 12) {
      w.particles.emit('sparkle', this.pos.x, FLOOR_Y + 0.1, this.pos.z, 1, 0.2);
    }
  }

  /** The idle moves (IDLE_MOVES): only while standing with empty hands and no job; walking off stops one at once. */
  private updateIdleMoves(w: World): void {
    const free = this.stack.isEmpty && !this.stack.supply && !w.zones.playerWorking && !this.travel.active;
    if (this.idleSeconds === 0 || !free) {
      if (this.idleMove && this.view.currentAction === this.idleMove) this.view.act('none', 0);
      this.idleMove = null;
      this.idleNext = this.idleSeconds + IDLE_FIRST;
      return;
    }
    if (this.idleMove && this.view.currentAction !== this.idleMove) this.idleMove = null;
    if (this.idleSeconds < this.idleNext || this.view.currentAction !== 'none') return;
    // Zero clipping: a flourish (a raised hand, a jig) only where there is room for it; beside a wall or a counter
    // the conductor simply stands (a cap tipped by the lobby's window put a hand through the wall).
    const walk = w.map.playerWalk;
    if (!walk.clearOfWalls(this.pos.x, this.pos.z, IDLE_ROOM) || !walk.clearOfFurniture(this.pos.x, this.pos.z, IDLE_ROOM)) return;
    const [move, seconds] = IDLE_MOVES[this.idleTurn % IDLE_MOVES.length];
    this.view.act(move, seconds);
    this.idleMove = move;
    this.idleNext = this.idleSeconds + seconds + IDLE_GAPS[this.idleTurn % IDLE_GAPS.length];
    this.idleTurn++;
  }
}

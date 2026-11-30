/**
 * Gems v2 in play (config/gems.ts, owner's "In-app purchases, part 1"): the income meter every cash price in gems is
 * measured by, the conductor's ten gem levels per track, one boost system (staff ×2, speed, carry ×2, double fares),
 * paying a tile with gems, instant cash, the VIP beat and the reward-ad spots' daily caps. Everything is off unless
 * `GEMS_V2` is (`?gems=1`), so the live game is unchanged until the owner approves the numbers.
 */
import { GEMS_V2, type BoostId, type ConductorTrack } from '../config/gems';
import { FLOOR_Y } from '../world/CarriageView';
import { adAllowed, adCountToday, adUsed, conductorEffect, conductorGemCost, incomeCash, tileGemPrice, type AdCount, type ConductorEffect } from '../sim/gems';
import { dayKey } from '../sim/meta';
import type { Guest } from './Guests';
import type { World } from './World';

/** Seconds of play in each income bucket. */
const BUCKET = 10;
/** Cash that is income: anything but rewards, buys, gifts and refunds (they never count toward a gem price). */
const NOT_INCOME = /^(levelUp|press|objective|login|quest|chest|dev|creative|god|iap|rewarded|gems|instant|mail|offline|lineChest|refund|migration|exchange|vip|rival)/;

export type AdSpotId = 'payRest' | 'mailTrain' | 'callVip' | 'hireSkip' | 'starBonus' | 'offline' | 'levelUp';

const NONE: ConductorEffect = { speed: 0, fares: 0, carry: 0, pickup: 0 };

export class Gems {
  readonly on = GEMS_V2;
  private readonly buckets: number[] = [];
  private bucketAt = 0;
  private current = 0;
  /** Lifetime seconds this session started at (the reward ads' "session at least 40 s old"). */
  private sessionStart = -1;
  /** The mail train (§8): seconds it stays on screen (0: not showing) and active seconds until the next one. */
  mailLeft = 0;
  private mailIn = 0;
  /** Pay the rest: the tile it was last offered for and how long the offer has been up. */
  payRestFor: string | null = null;
  payRestAge = 0;
  /** The stop bonus the result card offers to double (§8: star bonus ×2), and seconds it stays on offer. */
  starBonus = 0;
  starBonusLeft = 0;

  constructor(private readonly w: World) {}

  private get cfg() {
    return this.w.econ.gems;
  }

  private get state() {
    return this.w.data.gems;
  }

  update(dt: number): void {
    const now = this.w.lifetimeSeconds();
    if (this.sessionStart < 0) this.sessionStart = now;
    if (now - this.bucketAt >= BUCKET) {
      this.buckets.push(this.current);
      const keep = Math.ceil(this.cfg.income.windowSeconds / BUCKET);
      while (this.buckets.length > keep) this.buckets.shift();
      this.current = 0;
      this.bucketAt = now;
    }
    if (!this.on) return;
    // The VIP beat counts active play only.
    if (this.w.flow.allows('rush')) this.state.vipClock += dt;
    this.updateMail(dt);
    if (this.starBonusLeft > 0 && (this.starBonusLeft -= dt) <= 0) this.starBonus = 0;
    const offer = this.payRestOffer();
    if (offer?.id !== this.payRestFor) { this.payRestFor = offer?.id ?? null; this.payRestAge = 0; }
    else if (offer) this.payRestAge += dt;
  }

  // ─── Pay the rest and the mail train (§8.2) ───────────────────────────────

  /**
   * Pay the rest: the conductor is standing on a part-paid tile (not a coupling) with at least 40% paid and no more
   * than two minutes of income owed, the session is 40 s old and the day's ads (5, three minutes apart) allow it.
   */
  payRestOffer(): { id: string; owed: number; free: boolean } | null {
    if (!this.on) return null;
    const w = this.w;
    const id = w.tiles.standingOn();
    if (!id) return null;
    const def = w.unlocks.defs.find((d) => d.id === id);
    if (!def || def.kind === 'couple' || !w.unlocks.isAvailable(id)) return null;
    const r = this.cfg.ads.payRestRule;
    const owed = w.unlocks.remaining(id);
    if (owed <= 0 || w.unlocks.paid(id) < def.price * r.minPaidShare) return null;
    if (owed > this.perMinute() * r.maxMinutes) return null;
    if (this.sessionSeconds() < r.sessionSeconds) return null;
    const free = this.state.firstPayRest;
    if (!free && !this.adOk('payRest')) return null;
    return { id, owed, free };
  }

  /** The ad was watched (or the first one is on the house): the tile is finished. */
  payRest(id: string): void {
    this.state.firstPayRest = false;
    this.w.analytics.log('pay_rest', { id, owed: Math.round(this.w.unlocks.remaining(id)) });
    this.w.tiles.finishNow(id);
  }

  private updateMail(dt: number): void {
    const w = this.w;
    if (this.mailLeft > 0) {
      this.mailLeft = Math.max(0, this.mailLeft - dt);
      return;
    }
    if (!w.flow.allows('rush')) return;
    this.mailIn -= dt;
    const r = this.cfg.ads.mailTrainRule;
    if (this.mailIn > 0 || this.sessionSeconds() < r.sessionSeconds || !this.adOk('mailTrain')) return;
    this.mailIn = r.everySeconds;
    this.mailLeft = r.seconds;
    w.events.emit('mail.arrived', { seconds: r.seconds });
  }

  /** A stop's bonus was paid: the result card offers it again for an ad or gems while it shows. */
  offerStarBonus(amount: number, seconds: number): void {
    if (!this.on || amount <= 0) return;
    this.starBonus = Math.round(amount);
    this.starBonusLeft = seconds;
  }

  takeStarBonus(): void {
    const amount = this.starBonus;
    this.starBonus = 0;
    this.starBonusLeft = 0;
    if (amount > 0) this.payCash(amount, 'rewarded:starBonus');
  }

  mailCash(): number {
    return incomeCash(this.perMinute(), this.cfg.ads.mailTrainRule.minutes);
  }

  takeMail(): void {
    this.mailLeft = 0;
    this.payCash(this.mailCash(), 'mail');
  }

  /** Every wallet change (Game's wallet listener). */
  onWallet(kind: string, delta: number, source: string): void {
    if (kind !== 'cash' || delta <= 0 || NOT_INCOME.test(source)) return;
    this.current += delta;
  }

  // ─── The income meter ─────────────────────────────────────────────────────

  /** Fares earned per minute of active play, over the last few minutes (never below `income.minPerMinute`). */
  perMinute(): number {
    const n = this.buckets.length;
    const seconds = n * BUCKET;
    const total = this.buckets.reduce((a, b) => a + b, 0);
    const rate = seconds >= 60 ? (total / seconds) * 60 : 0;
    return Math.max(this.cfg.income.minPerMinute, rate);
  }

  // ─── The conductor ────────────────────────────────────────────────────────

  effect(): ConductorEffect {
    return this.on ? conductorEffect(this.w.data.conductor, this.cfg.conductor) : NONE;
  }

  nextCost(track: ConductorTrack): number | null {
    return conductorGemCost(this.w.data.conductor[track], this.cfg.conductor);
  }

  buyConductor(track: ConductorTrack): boolean {
    const cost = this.nextCost(track);
    if (cost === null || !this.w.wallet.trySpend('gems', cost, `conductor:${track}`)) return false;
    this.levelUp(track);
    return true;
  }

  /** Level 1 of each track, given by play at its route level (§2's fix). */
  grantFree(level: number): void {
    if (!this.on) return;
    for (const [track, at] of Object.entries(this.cfg.conductor.freeAt) as [ConductorTrack, number][]) {
      const flag = `free_conductor_${track}`;
      if (level < at || this.w.data.profile.flags[flag]) continue;
      this.w.data.profile.flags[flag] = true;
      if (this.w.data.conductor[track] === 0) this.levelUp(track);
    }
  }

  private levelUp(track: ConductorTrack): void {
    const w = this.w;
    w.data.conductor[track]++;
    w.save.markDirty();
    w.events.emit('conductor.upgraded', { key: track, level: w.data.conductor[track] });
    w.audio.play('unlock');
    w.particles.emit('star', w.player.pos.x, 1.8, w.player.pos.z, 12, 0.4);
  }

  // ─── Boosts ───────────────────────────────────────────────────────────────

  boostLeft(id: BoostId): number {
    return this.on ? Math.max(0, this.state.boosts[id] - this.w.lifetimeSeconds()) : 0;
  }

  /** Starts (or extends) a boost for `seconds` of active play. */
  startBoost(id: BoostId, seconds: number): void {
    const now = this.w.lifetimeSeconds();
    this.state.boosts[id] = Math.max(now, this.state.boosts[id]) + seconds;
    this.w.save.markDirty();
    this.w.events.emit('boost.started', { id, seconds });
  }

  /** The boost's gem button. */
  buyBoost(id: BoostId): boolean {
    const b = this.cfg.boosts[id];
    if (!this.w.wallet.trySpend('gems', b.gems, `boost:${id}`)) return false;
    this.startBoost(id, b.gemSeconds);
    return true;
  }

  private mul(id: BoostId): number {
    return this.boostLeft(id) > 0 ? this.cfg.boosts[id].multiplier : 1;
  }

  speedMul(): number { return this.mul('speed'); }
  carryMul(): number { return this.mul('carry'); }
  staffMul(): number { return this.mul('staff'); }
  faresMul(): number { return this.mul('fares'); }

  // ─── Cash for gems ────────────────────────────────────────────────────────

  /** Gems to pay what is still owed on a tile now (null when gems cannot pay it: before the third carriage). */
  tilePrice(id: string): number | null {
    const w = this.w;
    if (!this.on || w.train.count < this.cfg.tilePay.fromCarriages || !w.unlocks.isAvailable(id)) return null;
    const def = w.unlocks.defs.find((d) => d.id === id);
    if (!def) return null;
    return tileGemPrice(w.unlocks.remaining(id), this.perMinute(), def.kind === 'couple', this.cfg.tilePay);
  }

  payTile(id: string): boolean {
    const price = this.tilePrice(id);
    if (price === null || !this.w.wallet.trySpend('gems', price, `tile:${id}`)) return false;
    this.w.tiles.finishNow(id);
    return true;
  }

  instantCashAmount(index: number): number {
    return incomeCash(this.perMinute(), this.cfg.instantCash[index].minutes);
  }

  buyCash(index: number): boolean {
    const pack = this.cfg.instantCash[index];
    const amount = this.instantCashAmount(index);
    if (!this.w.wallet.trySpend('gems', pack.gems, `instant:${pack.id}`)) return false;
    this.payCash(amount, `instant:${pack.id}`);
    return true;
  }

  /** Cash straight into the wallet, with the bills flying in over the conductor. */
  payCash(amount: number, source: string): void {
    const p = this.w.player.pos;
    this.w.cash.payDirect(amount, p.x, p.z, source);
  }

  // ─── The VIP beat ─────────────────────────────────────────────────────────

  /** A VIP boards at this stop (every `vip.everySeconds` of active play, or called with gems or an ad). */
  vipDue(): boolean {
    return this.on && (this.state.vipCalled || this.state.vipClock >= this.cfg.vip.everySeconds);
  }

  vipBoarded(): void {
    this.state.vipClock = 0;
    this.state.vipCalled = false;
  }

  callVip(): void {
    this.state.vipCalled = true;
    this.w.save.markDirty();
  }

  /** A VIP getting off: served well (five stars), the big tip; a late delivery, part of it; otherwise nothing. */
  vipTip(guest: Guest, stars: number): void {
    const w = this.w;
    const share = stars >= 5 ? 1 : stars >= 4 ? this.cfg.vip.lateShare : 0;
    w.events.emit('vip.left', { guest: guest.id, share });
    if (share <= 0) return;
    const amount = incomeCash(this.perMinute(), this.cfg.vip.tipMinutes * share);
    w.cash.payDirect(amount, guest.pos.x, guest.pos.z, 'vip');
    w.particles.emit('sparkle', guest.pos.x, FLOOR_Y + 1.6, guest.pos.z, 30, 0.7);
  }

  /** Skip a hire's hand-work count (30 gems or an ad, §3): the tile takes money at once. */
  skipHire(id: string): void {
    this.w.data.profile.flags[`work_skip_${id}`] = true;
    this.w.save.markDirty();
    this.w.tiles.refresh();
  }

  /** The first hire still earning its count (the hire-skip offer). */
  earningHire(): string | null {
    const u = this.w.unlocks;
    for (const d of u.listed()) if (d.kind === 'hire' && u.workShort(d)) return d.id;
    return null;
  }

  /**
   * Watches a reward ad for `spot` and grants on completion (the autopilot is granted at once: the pacing runs).
   * Counts toward the spot's daily cap. False when no ad was watched to the end.
   */
  async watchAd(spot: AdSpotId, grant: () => void): Promise<boolean> {
    const w = this.w;
    if (!this.adOk(spot)) return false;
    w.analytics.log('rewarded_watch', { spot });
    if (w.autopilot.enabled) {
      this.adUse(spot);
      grant();
      return true;
    }
    const result = await w.ads.showRewarded(spot);
    if (result !== 'completed') return false;
    this.adUse(spot);
    grant();
    return true;
  }

  // ─── Reward-ad spots ──────────────────────────────────────────────────────

  private count(spot: AdSpotId): AdCount {
    return (this.state.ads[spot] ??= { day: null, used: 0, last: 0 });
  }

  private today(): string {
    return dayKey(new Date());
  }

  /** Whether the spot may be offered now (its daily cap and its gap between offers). */
  adOk(spot: AdSpotId): boolean {
    const s = this.cfg.ads[spot];
    return this.on && adAllowed(this.count(spot), this.today(), this.w.lifetimeSeconds(), s.perDay, s.gapSeconds);
  }

  /** "3 left today" (null for spots without a cap). */
  adsLeft(spot: AdSpotId): number | null {
    const s = this.cfg.ads[spot];
    return s.perDay > 0 ? Math.max(0, s.perDay - adCountToday(this.count(spot), this.today())) : null;
  }

  adUse(spot: AdSpotId): void {
    adUsed(this.count(spot), this.today(), this.w.lifetimeSeconds());
    this.state.lastRewardAt = Date.now();
    this.w.save.markDirty();
  }

  sessionSeconds(): number {
    return this.sessionStart < 0 ? 0 : this.w.lifetimeSeconds() - this.sessionStart;
  }
}

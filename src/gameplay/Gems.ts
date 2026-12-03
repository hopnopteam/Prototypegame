/**
 * Gems v2 in play (config/gems.ts, owner's "In-app purchases, part 1"): the income meter every cash price in gems is
 * measured by, the conductor's ten gem levels per track, one boost system (staff ×2, speed, carry ×2, double fares),
 * paying a tile with gems, instant cash, the VIP beat and the reward-ad spots' daily caps. Everything is off unless
 * `GEMS_V2` is (`?gems=1`), so the live game is unchanged until the owner approves the numbers.
 */
import type { BoostId, ConductorTrack } from '../config/gems';
import { FLOOR_Y } from '../world/CarriageView';
import { adAllowed, adCountToday, adUsed, conductorEffect, conductorGemCost, incomeCash, type AdCount, type ConductorEffect } from '../sim/gems';
import { dayKey } from '../sim/meta';
import type { Guest } from './Guests';
import type { World } from './World';
import type { AdService } from '../services/ads';
import { STORE_BUILD } from '../config/god';

/** The Debug sheet's "Test reward ads": the 5-second test ad even in the Android app (never in the Play build). */
export const TEST_REWARD_ADS_KEY = 'nightexpress.testRewardAds';
export function testRewardAdsOn(): boolean {
  try {
    return localStorage.getItem(TEST_REWARD_ADS_KEY) === '1';
  } catch {
    return false;
  }
}

/** Seconds of play in each income bucket. */
const BUCKET = 10;
/** Cash that is income: anything but rewards, buys, gifts and refunds (they never count toward a gem price). */
const NOT_INCOME = /^(levelUp|press|objective|login|quest|chest|dev|creative|god|iap|rewarded|gems|instant|mail|offline|lineChest|refund|migration|exchange|vip|rival)/;

export type AdSpotId = 'payRest' | 'mailTrain' | 'callVip' | 'hireSkip' | 'offline' | 'levelUp' | 'boost' | 'eventReroll';


export class Gems {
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

  constructor(private readonly w: World, private readonly testAds: AdService) {}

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
      // A full window is remembered in the save: the next session's prices start from it, not from nothing.
      if (this.buckets.length >= keep) this.state.incomeRate = Math.round(this.measured());
    }
    // The VIP beat counts active play only.
    if (this.w.flow.allows('rush')) this.state.vipClock += dt;
    this.updateMail(dt);
    const offer = this.payRestOffer();
    if (offer?.id !== this.payRestFor) { this.payRestFor = offer?.id ?? null; this.payRestAge = 0; }
    else if (offer) this.payRestAge += dt;
  }

  // ─── Pay the rest and the mail train (§8.2) ───────────────────────────────

  /**
   * Pay the rest: the conductor is standing on a part-paid tile (not a coupling) with at least 40% paid and no more
   * than two minutes of income owed, the session is 40 s old and the day's ads (5, three minutes apart) allow it.
   * Owner (1 Dec: "the only reason why somebody would watch an ad is because they run out of money… at least 40%
   * submitted"): only once the wallet has nothing left to pour in, offering exactly what is still owed.
   */
  payRestOffer(): { id: string; owed: number; free: boolean } | null {
    const w = this.w;
    const id = w.tiles.standingOn();
    if (!id) return null;
    const def = w.unlocks.defs.find((d) => d.id === id);
    if (!def || (def.kind === 'couple' && !this.cfg.ads.payRestRule.couplings) || !w.unlocks.isAvailable(id)) return null;
    const r = this.cfg.ads.payRestRule;
    const owed = w.unlocks.remaining(id);
    if (owed <= 0 || w.unlocks.paid(id) < def.price * r.minPaidShare) return null;
    // Owner (3 Dec): "when even 10% of the tile is put in and the rest isn't available": the wallet cannot cover it.
    if (w.wallet.get('cash') >= Math.max(r.emptyBelow, owed)) return null;
    if (r.maxMinutes > 0 && owed > this.perMinute() * r.maxMinutes) return null;
    if (this.sessionSeconds() < r.sessionSeconds) return null;
    // Owner (3 Dec): "we don't give the first free": every one is an ad (`firstFree` brings the gift back).
    const free = r.firstFree && this.state.firstPayRest;
    if (!free && !this.adOk('payRest')) return null;
    // With gems off the ad is the only way: no ad loaded, no offer (never a bubble with nothing to tap).
    if (!free && !this.on && !this.adReady('payRest')) return null;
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
    if (!w.econ.switches.mailTrain) {
      this.mailLeft = 0;
      return;
    }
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
    // The part of the window not measured yet this session (the meter starts empty on every launch) is filled with
    // the rate remembered from the last full window, so gem prices never jump at the start of a session.
    const window = Math.max(BUCKET, this.cfg.income.windowSeconds);
    const seconds = Math.min(window, this.buckets.length * BUCKET);
    const total = this.buckets.reduce((a, b) => a + b, 0);
    const missing = window - seconds;
    const rate = ((total + ((this.state.incomeRate ?? 0) * missing) / 60) / window) * 60;
    return Math.max(this.cfg.income.minPerMinute, rate);
  }

  /** The meter's own reading over the buckets it holds (Fares a minute). */
  private measured(): number {
    const seconds = this.buckets.length * BUCKET;
    return seconds > 0 ? (this.buckets.reduce((a, b) => a + b, 0) / seconds) * 60 : 0;
  }

  // ─── The conductor ────────────────────────────────────────────────────────

  effect(): ConductorEffect {
    return conductorEffect(this.w.data.conductor, this.cfg.conductor);
  }

  /** Gems off (config `switches.gems`): every price is in Fares. */
  get on(): boolean {
    return this.w.econ.switches.gems;
  }

  /** The next level's price: gems, or Fares with gems switched off (times the route's price multiplier). */
  nextCost(track: ConductorTrack): number | null {
    const level = this.w.data.conductor[track];
    if (this.on) return conductorGemCost(level, this.cfg.conductor);
    const costs = this.cfg.conductor.cashCosts;
    return level >= costs.length ? null : Math.round(costs[level] * this.w.econ.route.priceMultiplier);
  }

  buyConductor(track: ConductorTrack): boolean {
    const cost = this.nextCost(track);
    if (cost === null) return false;
    if (!this.on) {
      if (!this.w.wallet.trySpend('cash', cost, `conductor:${track}`)) {
        this.w.audio.play('tock');
        this.w.ui.toast('Not enough Fares', 'cash');
        return false;
      }
    } else if (!this.spend(cost, `conductor:${track}`, `conductor:${track}`)) return false;
    this.levelUp(track);
    return true;
  }

  /** Level 1 of each track, given by play at its route level (§2's fix). */
  grantFree(level: number): void {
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
    return Math.max(0, this.state.boosts[id] - this.w.lifetimeSeconds());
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
    if (!this.spend(b.gems, `boost:${id}`, `boost:${id}`)) return false;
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

  instantCashAmount(index: number): number {
    return incomeCash(this.perMinute(), this.cfg.instantCash[index].minutes);
  }

  buyCash(index: number): boolean {
    const pack = this.cfg.instantCash[index];
    const amount = this.instantCashAmount(index);
    if (!this.spend(pack.gems, `instant:${pack.id}`, `instant:${pack.id}`)) return false;
    this.payCash(amount, `instant:${pack.id}`);
    return true;
  }

  /** Cash straight into the wallet, with the bills flying in over the conductor. */
  payCash(amount: number, source: string): void {
    const p = this.w.player.pos;
    this.w.cash.payDirect(amount, p.x, p.z, source);
  }

  // ─── Longer night shifts, uniforms, special stops ─────────────────────────

  /** How many hours of offline earnings the night shift covers now (the route's own cap, or the steps bought). */
  offlineHours(): number {
    const level = this.state.offlineLevel;
    const base = this.w.econ.offline.capSeconds / 3600;
    return level > 0 ? Math.max(base, this.cfg.longerOffline[Math.min(level, this.cfg.longerOffline.length) - 1].hours) : base;
  }

  /** The next longer-night-shift step on sale (null once all are bought). */
  nextOfflineStep(): { gems: number; hours: number } | null {
    return this.cfg.longerOffline[this.state.offlineLevel] ?? null;
  }

  buyOfflineStep(): boolean {
    const step = this.nextOfflineStep();
    if (!step || !this.spend(step.gems, 'offline:shift', `offline:shift${this.state.offlineLevel + 1}`)) return false;
    this.state.offlineLevel++;
    this.w.save.markDirty();
    this.w.audio.play('unlock');
    return true;
  }

  /** The uniforms' bonus of a kind, summed over every uniform owned (§3). */
  uniformBonus(kind: 'tips' | 'fares' | 'speed'): number {
    if (!this.w.econ.switches.skins) return 0;
    const owned = this.w.data.cosmetics.outfits;
    let sum = 0;
    for (const u of this.cfg.uniforms) if (u.kind === kind && owned.includes(u.id)) sum += u.amount;
    return sum;
  }

  /** §3: the next stop becomes a special stop (30 gems). The event's title, or null when none suits the train. */
  rerollEvent(): string | null {
    const w = this.w;
    if (w.journey.phase === 'stationStop' || w.station.prologue) return null;
    if (w.stationEvents.nextForced) return w.stationEvents.nextForced;
    if (!this.spend(this.cfg.eventReroll, 'eventReroll', 'gems:eventReroll')) return null;
    const title = w.stationEvents.rerollNext(() => w.rng.next());
    if (!title) {
      // Nothing suits the train yet: the gems go back.
      w.wallet.add('gems', this.cfg.eventReroll, 'refund:eventReroll');
      return null;
    }
    w.analytics.log('rewarded_spot', { spot: 'eventReroll', step: 'PaidGems' });
    return title;
  }

  // ─── The VIP beat ─────────────────────────────────────────────────────────

  /** A VIP boards at this stop (every `vip.everySeconds` of active play, or called with gems or an ad). */
  vipDue(): boolean {
    return (this.state.vipCalled || this.state.vipClock >= this.cfg.vip.everySeconds);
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
    if (!this.adOk(spot)) {
      // Reported once a spot a day: a cap is hit over and over (taps, the autopilot) and each would be an event.
      const key = `${spot}:${this.today()}`;
      if (!this.capReported.has(key)) {
        this.capReported.add(key);
        this.track(spot, 'CapReached');
      }
      return false;
    }
    if (w.autopilot.enabled) {
      this.adUse(spot);
      w.monetization.rewardedWatched();
      this.track(spot, 'Watched');
      grant();
      return true;
    }
    const service = this.adService(spot);
    if (!service || this.adPlaying) {
      this.track(spot, 'NoFill');
      w.ui.toast('No video right now', 'ad');
      return false;
    }
    this.adPlaying = true;
    const result = await service.showRewarded(spot);
    this.adPlaying = false;
    if (result !== 'completed') {
      // §8.3: closed early or failed, one short line and nothing given.
      this.track(spot, result === 'skipped' ? 'ClosedEarly' : 'NoFill');
      w.ui.toast(result === 'skipped' ? 'Ad closed early: no reward' : 'No video right now', 'ad');
      return false;
    }
    this.adUse(spot);
    this.w.monetization.rewardedWatched();
    this.track(spot, 'Watched');
    grant();
    return true;
  }

  /**
   * The watch-or-pay choice every reward screen ends with (§8): `none` takes the plain reward, `ad` watches one (the
   * plain reward if it was closed early), `gems` pays (the not-enough sheet if short, and then nothing more).
   * `grant` gets what was actually paid for.
   */
  reward(spot: AdSpotId, choice: 'none' | 'ad' | 'gems', gems: number, grant: (got: 'none' | 'ad' | 'gems') => void): void {
    const w = this.w;
    if (choice === 'none') {
      this.track(spot, 'Ignored');
      grant('none');
      return;
    }
    if (choice === 'gems') {
      if (this.on && w.wallet.trySpend('gems', gems, `gems:${spot}`)) {
        this.track(spot, 'PaidGems');
        grant('gems');
        return;
      }
      this.notEnough(gems - w.wallet.get('gems'), spot);
      grant('none');
      return;
    }
    void this.watchAd(spot, () => grant('ad')).then((ok) => { if (!ok) grant('none'); });
  }

  /** Pays `cost` gems for `what`, or opens the not-enough sheet (§7: never a silent failure). */
  spend(cost: number, what: string, sink: string): boolean {
    if (!this.on) return false;
    const w = this.w;
    if (w.wallet.trySpend('gems', cost, sink)) {
      w.events.emit('gems.spent', { amount: cost, sink });
      return true;
    }
    this.notEnough(cost - w.wallet.get('gems'), what);
    return false;
  }

  private notEnough(missing: number, what: string): void {
    this.w.analytics.log('gems_not_enough', { for: what, missing: Math.round(missing) });
    this.w.ui.notEnoughGems(missing, what);
  }

  /** An offer of `spot` came on screen (counted once a showing). */
  offered(spot: AdSpotId): void {
    this.track(spot, 'Offered');
  }

  private track(spot: AdSpotId, step: 'Offered' | 'Watched' | 'PaidGems' | 'Ignored' | 'CapReached' | 'NoFill' | 'ClosedEarly'): void {
    // The network the ad came from (`max` in the app, `test` for the 5-second test ad).
    const sdk = this.w.ads.real && !testRewardAdsOn() ? this.w.ads.network : 'test';
    this.w.analytics.log('rewarded_spot', { spot, step, sdk });
  }

  private adPlaying = false;
  private readonly capReported = new Set<string>();

  /**
   * The ad to show for a spot: the real network's when it has one ready. Without a real network (the web build, the
   * preview) the 5-second test ad stands in. In the Android app a spot with no ad loaded has no ad button (the gem
   * button stays): never a test ad in place of a real one, unless the Debug sheet's "Test reward ads" is on.
   */
  adService(spot: AdSpotId): AdService | null {
    const w = this.w;
    if (w.ads.real && w.ads.isRewardedReady(spot)) return w.ads;
    if (!STORE_BUILD && (!w.ads.real || testRewardAdsOn()) && this.testAds.isRewardedReady(spot)) return this.testAds;
    return null;
  }

  /** Whether the ad button can be shown for a spot now (never a button that does nothing, §8). */
  adReady(spot: AdSpotId): boolean {
    return this.adOk(spot) && (this.w.autopilot.enabled || this.adService(spot) !== null);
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
    return adAllowed(this.count(spot), this.today(), this.w.lifetimeSeconds(), s.perDay, s.gapSeconds);
  }

  /** "3 left today" (null for spots without a cap). */
  adsLeft(spot: AdSpotId): number | null {
    const s = this.cfg.ads[spot];
    return s.perDay > 0 ? Math.max(0, s.perDay - adCountToday(this.count(spot), this.today())) : null;
  }

  /** Debug: today's reward-ad counts start again (the caps can be tested without waiting for midnight). */
  resetAdCaps(): void {
    this.state.ads = {};
    this.w.save.markDirty();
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

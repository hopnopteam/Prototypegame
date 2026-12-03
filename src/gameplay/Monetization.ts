import { PRODUCTS, type ProductDef } from '../config/content';
import { FORCED_ADS_ENABLED, MONETIZATION_ENABLED } from '../config/economy';
import type { IconName } from '../ui/icons';
import { EVENTS } from '../services/analytics';
import { log } from '../core/log';
import { AdPolicy, type AdBlocker, type InterstitialVerdict } from '../sim/AdPolicy';
import type { World } from './World';

export type OfferId = 'cashStash' | 'holdTheTrain' | 'speedBoost' | 'doubleFares' | 'tempPorter' | 'supplyDelivery';

const OFFER_PRIORITY: OfferId[] = ['holdTheTrain', 'cashStash', 'tempPorter', 'supplyDelivery', 'doubleFares', 'speedBoost'];

export interface OfferView {
  id: OfferId;
  icon: IconName;
  label: string;
  detail: string;
  gemCost: number;
  /** Earned in play (monetization off): one tap, no ad and no gems. */
  free?: boolean;
}

export interface MonetizationHooks {
  /** Pause gameplay and audio while an ad covers the screen. */
  setAdPlaying(playing: boolean): void;
  /**
   * Owner (3 Dec: "forced ads after every station stop, but make it smooth"): a soft curtain over the game before a
   * forced ad and lifted after it, resolved once its fade is done.
   */
  adCurtain(on: boolean): Promise<void>;
  /** The first thing on screen a forced ad must never interrupt (the opening, the line change, a sheet…), or null. */
  adBlocker(): AdBlocker | null;
  /** Seconds of play in this session, and whether it is the player's first. */
  session(): { seconds: number; first: boolean };
  showFirstClassOffer(discounted: boolean, price: string, onBuy: () => void, onClose: () => void): void;
}

/** Seconds an allowed forced ad waits at the departure for the conductor to finish a job before it is skipped. */
const FORCED_WAIT = 6;
/**
 * Seconds into the departure before a forced ad (owner: "make it smooth"): the doors close, the whistle blows and the
 * train starts to move first, so the ad comes as the stop's last beat instead of cutting it off.
 */
const FORCED_DELAY = 1.4;

/** Offers that wait politely (they are not tied to a moment that is about to pass). */
const SOFT_OFFERS: OfferId[] = ['cashStash', 'speedBoost', 'supplyDelivery'];
/** A soft offer stays at least this long once it shows. */
const OFFER_MIN_SECONDS = 10;
/** After the slot empties, this long before a soft offer fills it again. */
const OFFER_REST_SECONDS = 12;

/**
 * Humane hybrid monetization (§12). Rewarded offers appear at the moment of shortage and can always be paid
 * with gems instead. The single forced ad slot is the Departing phase, and AdPolicy decides whether it fires.
 * Purchases grant account-wide.
 */
/** One departure's forced-ad decision, kept for the debug sheet, the self-test and the measurements. */
export interface ForcedAdRecord {
  /** Lifetime and session seconds at the departure. */
  life: number;
  session: number;
  departure: number;
  /** The journey phase at the decision (`departing`, or `onTheMove` for a catch-up ad). */
  phase: string;
  /** Where it was decided: the departure, or the ride once `ads.maxGapSeconds` passed without one. */
  spot?: 'departure' | 'ride';
  verdict: InterstitialVerdict;
  /** The ad network's answer when one was shown. */
  result?: string;
  /** A shadow decision (no real ad network: the web build and the simulator), never shown. */
  shadow: boolean;
}

export class Monetization {
  offers: OfferView[] = [];
  lastVerdict: InterstitialVerdict | 'none' = 'none';
  /** Every departure's decision this session (the last 100). */
  readonly forcedLog: ForcedAdRecord[] = [];
  private shownThisSession = 0;
  /** The shadow policy's own history (no real ads), so it never writes made-up ads into the save. */
  private readonly shadowHistory = { lastInterstitialAt: null as number | null, lastInterstitialStop: null as number | null };
  private readonly shown = new Set<OfferId>();
  private busy = false;
  private offerCheckTimer = 0;
  /** Seconds of play, for the offer slot's pacing (see `steady`). */
  private offerClock = 0;
  private topSince = 0;
  private slotFreedAt = -Infinity;
  private firstClassPending = false;
  private sessionOffered = false;

  constructor(private readonly w: World, private readonly hooks: MonetizationHooks) {
    // The one forced-ad spot: the departure, after the bell as the train pulls away (the stop's work is done). The
    // rules decide at once; an allowed ad waits only while the conductor is mid-job (a ring filling), at most
    // FORCED_WAIT seconds, and is skipped (`playerBusy`) rather than shown later in the ride.
    w.events.on('journey.phase', ({ phase, previous }) => {
      if (phase === 'departing' && previous === 'stationStop') this.onDeparture();
    });
    w.events.on('station.result', ({ clean, streak }) => {
      // A real stop finished (Millbrook's opening has no result): one more departure for the new player's count.
      this.countDeparture();
      // A station result is a natural break: the only moment (besides session start) for the ticket offer.
      if (this.canOfferFirstClass()) w.tweens.delay(4.5, () => this.offerFirstClass('station_break'));
      if (!this.enabled && clean) this.earnStreakPerks(streak);
    });
    w.events.on('carriage.coupled', () => w.setFlag('firstCarriageCoupled'));
  }

  /** The config switch: off, there are no ads, offers or purchases and their rewards are earned in play. */
  get enabled(): boolean {
    return MONETIZATION_ENABLED;
  }

  /** Forced interstitials: with monetization on, or on their own (FORCED_ADS_ENABLED) with a real ad network. */
  get forcedAds(): boolean {
    return this.enabled || (FORCED_ADS_ENABLED && this.w.ads.real);
  }

  get noForcedAds(): boolean {
    return !this.forcedAds || this.w.iap.isOwned('first_class_ticket');
  }

  /** The Conductor's Scooter: bought (monetization on, for good) or a route level's reward for a while (off). */
  get scooterOwned(): boolean {
    return this.w.iap.isOwned('conductor_scooter') || this.scooterLeft > 0;
  }

  /** Seconds of play left on the earned scooter (session 36: `perks.scooterSeconds`, counted in play, not on the clock). */
  get scooterLeft(): number {
    const w = this.w;
    if (this.enabled) return 0;
    return Math.max(0, w.data.monetization.scooterUntil - w.lifetimeSeconds());
  }

  /** The route level's scooter: on for `perks.scooterSeconds` of play from now. */
  grantScooter(): void {
    const w = this.w;
    w.data.monetization.scooterUntil = w.lifetimeSeconds() + w.econ.perks.scooterSeconds;
    w.events.emit('boost.changed', {});
    w.save.markDirty();
  }

  /** "Hold the train" is a free button once a stop from this route level (monetization off). */
  get holdEarned(): boolean {
    return !this.enabled && this.w.progression.level >= this.w.econ.perks.holdTrainLevel;
  }

  /**
   * Station streaks pay what ads used to (monetization off): roller skates every `skatesStreak` perfect stops in a
   * row, double fares at the next stop every `doubleFaresStreak`.
   */
  private earnStreakPerks(streak: number): void {
    const w = this.w;
    const perks = w.econ.perks;
    if (streak <= 0) return;
    if (streak % perks.skatesStreak === 0) {
      w.data.monetization.speedBoostUntil = Date.now() + w.econ.rewarded.speedBoost.durationSeconds * 1000;
      w.events.emit('boost.changed', {});
      w.tweens.delay(1.2, () => w.ui.toast(`Streak ${streak}`, 'skate'));
      w.analytics.log('perk_earned', { perk: 'skates', streak });
    }
    if (streak % perks.doubleFaresStreak === 0) {
      w.data.monetization.doubleFaresStop = w.journey.stopSerial + 1;
      w.tweens.delay(2.4, () => w.ui.toast('×2 next stop', 'double'));
      w.analytics.log('perk_earned', { perk: 'doubleFares', streak });
    }
    w.save.markDirty();
  }

  update(dt: number): void {
    this.updateForced(dt);
    this.offerClock += dt;
    this.offerCheckTimer -= dt;
    if (this.offerCheckTimer > 0) return;
    this.offerCheckTimer = 0.3;
    const next = this.steady(this.computeOffers());
    // Only the first offer is on screen (one bottom slot), so only it counts as shown.
    for (const offer of next.slice(0, 1)) {
      if (!this.shown.has(offer.id)) {
        this.shown.add(offer.id);
        this.w.analytics.log(offer.free ? 'perk_offered' : EVENTS.rewardedOfferShown, { placement: offer.id });
      }
    }
    for (const id of [...this.shown]) if (next[0]?.id !== id) this.shown.delete(id);
    this.offers = next;
  }

  /**
   * A calm offer slot (session 15): a soft offer (a cash stash, roller skates) stays at least
   * OFFER_MIN_SECONDS once shown, and the slot rests OFFER_REST_SECONDS after one goes before another comes
   * (it used to pop in and out every few seconds as cash rose and fell). Time-bound offers (hold the train,
   * a porter for this stop) come and go with their moment.
   */
  private steady(next: OfferView[]): OfferView[] {
    const top = this.offers[0] ?? null;
    const soft = (o: OfferView | null): boolean => !!o && SOFT_OFFERS.includes(o.id);
    if (top && soft(top) && next[0]?.id !== top.id && this.offerClock - this.topSince < OFFER_MIN_SECONDS) {
      return [top, ...next.filter((o) => o.id !== top.id)];
    }
    if (!top && next[0] && soft(next[0]) && this.offerClock - this.slotFreedAt < OFFER_REST_SECONDS) return [];
    if (next[0]?.id !== top?.id) {
      if (next[0]) this.topSince = this.offerClock;
      else this.slotFreedAt = this.offerClock;
    }
    return next;
  }

  private computeOffers(): OfferView[] {
    const w = this.w;
    if (!this.enabled) return this.earnedOffers();
    const r = w.econ.rewarded;
    const m = w.data.monetization;
    const life = w.lifetimeSeconds();
    if (!w.adPolicy.canOfferRewarded(life) || this.busy) return [];
    // The opening is for learning the loop (config: flow): no offer chip until the first carriage is on.
    if (!w.flow.allows('offers')) return [];
    const out: OfferView[] = [];
    const j = w.journey;

    if (w.tiles.shortOfCash > r.cashStash.shortWaitSeconds && (m.lastCashStashAt === null || life - m.lastCashStashAt > r.cashStash.cooldownSeconds)) {
      out.push({ id: 'cashStash', icon: 'cash', label: `+${this.cashStashAmount()}`, detail: 'Cash stash', gemCost: r.cashStash.gemCost });
    }
    if (!j.heldStops && j.phase === 'stationStop' && !j.holdUsed && j.timeLeft <= w.econ.journey.lastCallSeconds && (w.guests.hasBoarder() || w.station.luggagePile > 0)) {
      out.push({ id: 'holdTheTrain', icon: 'hold', label: `+${w.econ.journey.holdTheTrainSeconds}s`, detail: 'Hold the train', gemCost: r.holdTheTrain.gemCost });
    }
    if (life > r.speedBoost.firstOfferMinutes * 60 && Date.now() > m.speedBoostUntil && (m.lastSpeedOfferAt === null || life - m.lastSpeedOfferAt > r.speedBoost.cooldownSeconds) && j.phase === 'onTheMove') {
      out.push({ id: 'speedBoost', icon: 'skate', label: '3:00', detail: 'Roller skates', gemCost: r.speedBoost.gemCost });
    }
    const toStop = j.distanceToStop;
    const nextStop = j.stopSerial + 1;
    if (j.phase === 'onTheMove' && toStop !== null && toStop < r.doubleFares.offerSecondsBeforeArrival * w.econ.journey.cruiseSpeed && nextStop % r.doubleFares.everyNthStation === 0 && m.doubleFaresStop !== nextStop && w.flag('firstStationDone')) {
      out.push({ id: 'doubleFares', icon: 'double', label: '', detail: 'Double fares at the next stop', gemCost: r.doubleFares.gemCost });
    }
    if ((j.phase === 'arriving' || (j.phase === 'stationStop' && j.time < 6)) && w.staff.count('porter') === 0 && !w.staff.members.some((s) => s.temporary) && w.flag('firstStationDone')) {
      out.push({ id: 'tempPorter', icon: 'person', label: '+1', detail: 'A porter for this stop', gemCost: r.tempPorter.gemCost });
    }
    if (w.train.hasSupplyCar() && w.data.facilities.supplyTowel <= 0 && w.data.facilities.supplyRoll <= 0 && w.train.bathrooms.some((b) => b.unlocked && !b.stocked)) {
      out.push({ id: 'supplyDelivery', icon: 'crate', label: '+', detail: 'Supply delivery', gemCost: r.supplyDelivery.gemCost });
    }
    // One bottom slot: the most time-critical, most relevant offer first.
    out.sort((a, b) => OFFER_PRIORITY.indexOf(a.id) - OFFER_PRIORITY.indexOf(b.id));
    return out;
  }

  /** Monetization off: the slot only ever holds what was earned in play (hold the train, once a stop). */
  private earnedOffers(): OfferView[] {
    const w = this.w;
    const j = w.journey;
    if (!this.holdEarned || j.heldStops || j.phase !== 'stationStop' || j.held || j.holdUsed || j.timeLeft > w.econ.journey.lastCallSeconds) return [];
    // Only travellers who can still board (have a bed) or bags left on the barrow make holding the train worth it (session 42).
    if (!w.guests.hasBoarder() && w.station.luggagePile <= 0) return [];
    return [{ id: 'holdTheTrain', icon: 'hold', label: `+${w.econ.journey.holdTheTrainSeconds}s`, detail: 'Hold the train', gemCost: 0, free: true }];
  }

  cashStashAmount(): number {
    const r = this.w.econ.rewarded.cashStash;
    const target = this.w.tiles.shortTileRemaining || this.w.tiles.cheapest()?.def.price || 0;
    return Math.max(r.minAmount, Math.round(target * r.fractionOfTarget));
  }

  /** Accept an offer by watching a rewarded ad, or by paying gems. */
  async accept(id: OfferId, payWithGems: boolean): Promise<boolean> {
    const offer = this.offers.find((o) => o.id === id);
    if (!offer) return false;
    if (offer.free) {
      this.grant(id);
      this.w.analytics.log('perk_used', { perk: id });
      return true;
    }
    return this.runRewarded(id, payWithGems, offer.gemCost, () => this.grant(id));
  }

  /** Shared path for every rewarded placement (offers, level-up ×2, offline ×2, login ×2). */
  async runRewarded(placement: string, payWithGems: boolean, gemCost: number, grant: () => void): Promise<boolean> {
    const w = this.w;
    if (this.busy || !this.enabled) return false;
    w.analytics.log(EVENTS.rewardedOfferAccepted, { placement, method: payWithGems ? 'gems' : 'ad' });
    if (payWithGems) {
      if (!w.wallet.trySpend('gems', gemCost, `rewarded:${placement}`)) {
        w.ui.toast('Not enough gems', 'gem');
        return false;
      }
      grant();
      w.analytics.log(EVENTS.rewardedOfferCompleted, { placement, method: 'gems' });
      return true;
    }
    this.busy = true;
    this.hooks.setAdPlaying(true);
    const result = await w.ads.showRewarded(placement);
    this.hooks.setAdPlaying(false);
    this.busy = false;
    if (result === 'completed') {
      this.rewardedWatched();
      w.save.markDirty();
      grant();
      w.analytics.log(EVENTS.rewardedOfferCompleted, { placement, method: 'ad' });
      return true;
    }
    if (result === 'notAvailable') w.ui.toast('No video right now. Try gems instead.', 'ad');
    return false;
  }

  private grant(id: OfferId): void {
    const w = this.w;
    const m = w.data.monetization;
    const life = w.lifetimeSeconds();
    switch (id) {
      case 'cashStash': {
        const amount = this.cashStashAmount();
        w.wallet.add('cash', amount, 'rewarded:cashStash');
        w.ui.floatText(`+${amount}`, w.player.pos.x, 2.4, w.player.pos.z, 'cash');
        w.particles.emit('cash', w.player.pos.x, 1.8, w.player.pos.z, 24, 0.4);
        w.audio.play('cash');
        m.lastCashStashAt = life;
        break;
      }
      case 'holdTheTrain':
        if (w.journey.holdTrain()) {
          w.ui.toast(`+${w.econ.journey.holdTheTrainSeconds}s`, 'hold');
          w.audio.play('chime');
        }
        break;
      case 'speedBoost':
        m.speedBoostUntil = Date.now() + w.econ.rewarded.speedBoost.durationSeconds * 1000;
        m.lastSpeedOfferAt = life;
        w.events.emit('boost.changed', {});
        break;
      case 'doubleFares':
        m.doubleFaresStop = w.journey.stopSerial + 1;
        w.ui.toast('×2', 'double');
        break;
      case 'tempPorter':
        w.staff.hireTemporaryPorter();
        w.ui.toast('+1', 'person');
        break;
      case 'supplyDelivery': {
        const max = w.econ.facilities.supplyShelfMax;
        w.data.facilities.supplyTowel = max;
        w.data.facilities.supplyRoll = max;
        w.ui.toast('+', 'crate');
        break;
      }
    }
    w.save.markDirty();
  }

  // ─── The one forced ad slot ─────────────────────────────────────────────────

  /** A new session: its forced-ad count starts again (the `maxPerSession` safety switch). */
  newSession(): void {
    this.shownThisSession = 0;
  }

  /** A reward ad watched to the end (any spot): counted, and the next forced ad waits `ads.afterRewardedSeconds`. */
  rewardedWatched(): void {
    const w = this.w;
    w.adPolicy.recordRewarded(w.lifetimeSeconds());
    w.data.monetization.rewardedCompleted++;
    w.save.markDirty();
  }

  /** Departures from real stops over the player's lifetime (seeded once from the stops already made). */
  get departures(): number {
    const m = this.w.data.monetization;
    if (m.departures < 0) m.departures = this.w.data.route.stopsCompleted;
    return m.departures;
  }

  /** The train pulls out of a real stop (Millbrook's opening is no stop): one more departure, saved. */
  private countDeparture(): void {
    const w = this.w;
    w.data.monetization.departures = this.departures + 1;
    w.save.markDirty();
  }

  /** The decision for this departure: the rules in order (`sim/AdPolicy.ts`), then the blockers, then readiness. */
  private decide(): { verdict: InterstitialVerdict; shadow: boolean } {
    const w = this.w;
    const real = this.forcedAds;
    const session = this.hooks.session();
    const policy = real ? w.adPolicy : null;
    const ctx = {
      departures: this.departures,
      firstSession: session.first,
      sessionSeconds: session.seconds,
      lifetimeSeconds: w.lifetimeSeconds(),
      noForcedAds: real ? this.noForcedAds : false,
      shownThisSession: this.shownThisSession,
      blocker: this.hooks.adBlocker() ?? (w.ads.isShowing || this.busy ? 'adShowing' : null),
      ready: real ? w.ads.isInterstitialReady('departing') : true,
    };
    if (policy) return { verdict: policy.checkInterstitial(ctx), shadow: false };
    // No real ad network (the web build, the simulator): the same rules on a history of their own, so the departure
    // log shows where ads would land without ever showing one or writing one into the save.
    const shadow = new AdPolicy(() => w.econ.ads, {
      lastInterstitialAt: this.shadowHistory.lastInterstitialAt,
      lastInterstitialStop: this.shadowHistory.lastInterstitialStop,
      lastRewardedAt: w.adPolicy.history.lastRewardedAt,
    });
    return { verdict: shadow.checkInterstitial(ctx), shadow: true };
  }

  private record(entry: Omit<ForcedAdRecord, 'life' | 'session' | 'departure' | 'phase'>): ForcedAdRecord {
    const w = this.w;
    const rec: ForcedAdRecord = { life: Math.round(w.lifetimeSeconds()), session: Math.round(this.hooks.session().seconds), departure: this.departures, phase: w.journey.phase, ...entry };
    this.forcedLog.push(rec);
    if (this.forcedLog.length > 100) this.forcedLog.shift();
    return rec;
  }

  /** A departure whose ad the rules allowed, waiting for the conductor to finish the job in hand. */
  private pendingForced: { waited: number } | null = null;

  private onDeparture(): void {
    // Millbrook's departure is the opening: never an ad, and not counted (it has no stop result).
    if (this.departures <= 0) return;
    const { verdict, shadow } = this.decide();
    if (verdict !== 'ok') {
      this.skip(verdict, shadow);
      return;
    }
    this.pendingForced = { waited: 0 };
  }

  /** Called every step: the waiting departure shows its ad once the conductor is between jobs. */
  private updateForced(dt: number): void {
    const pending = this.pendingForced;
    if (!pending) {
      this.updateCatchUp(dt);
      return;
    }
    pending.waited += dt;
    if (pending.waited < FORCED_DELAY) return;
    if (this.w.zones.playerWorking) {
      if (pending.waited > FORCED_WAIT) {
        this.pendingForced = null;
        this.skip('playerBusy', !this.forcedAds);
      }
      return;
    }
    this.pendingForced = null;
    // Checked again: a sheet may have opened or the ad expired while the job finished.
    const { verdict, shadow } = this.decide();
    if (verdict !== 'ok') this.skip(verdict, shadow);
    else void this.show(shadow);
  }

  /** Seconds until the catch-up rule looks again (once a second is plenty). */
  private catchUpIn = 0;

  /**
   * Owner (3 Dec: "we need ads like every 3 minutes or less"): stops are not evenly spaced (a player can linger at one),
   * so when `ads.maxGapSeconds` pass with no forced ad, one plays on the ride at the first moment the conductor is
   * between jobs, behind the same curtain. Every rule still applies (the new player's 5 minutes, the grace, the
   * cooldown, the blockers), and never at a stop, the busiest part of play. A new player's first comes as their
   * 5 minutes end.
   */
  private updateCatchUp(dt: number): void {
    const w = this.w;
    const gap = w.econ.ads.maxGapSeconds;
    if (gap <= 0 || this.busy || w.journey.phase !== 'onTheMove') return;
    this.catchUpIn -= dt;
    if (this.catchUpIn > 0) return;
    this.catchUpIn = 1;
    if (w.zones.playerWorking) return;
    const last = (this.forcedAds ? w.adPolicy.history.lastInterstitialAt : this.shadowHistory.lastInterstitialAt) ?? w.econ.ads.noAdsFirstSeconds - gap;
    if (w.lifetimeSeconds() - last < gap) return;
    const { verdict, shadow } = this.decide();
    if (verdict !== 'ok') return;
    log.info('Ads', `${Math.round(w.lifetimeSeconds() - last)} s since the last forced ad: one on the ride`);
    void this.show(shadow, 'ride');
  }

  private skip(reason: InterstitialVerdict | 'playerBusy', shadow: boolean): void {
    const w = this.w;
    this.lastVerdict = reason === 'playerBusy' ? 'notReady' : reason;
    this.record({ verdict: reason === 'playerBusy' ? 'notReady' : reason, result: reason === 'playerBusy' ? 'playerBusy' : undefined, shadow });
    // Only a build with a real network reports skips (the web build would report every departure as "no network").
    if (!shadow && reason !== 'disabled' && reason !== 'noAds') w.analytics.log('ad_forced_skipped', { reason, departure: this.departures });
    log.info('Ads', `departure ${this.departures}: no forced ad (${reason})`);
  }

  private async show(shadow: boolean, spot: 'departure' | 'ride' = 'departure'): Promise<void> {
    const w = this.w;
    this.lastVerdict = 'ok';
    const minute = Math.floor(this.hooks.session().seconds / 60);
    if (shadow) {
      this.shadowHistory.lastInterstitialAt = w.lifetimeSeconds();
      this.shadowHistory.lastInterstitialStop = w.journey.stopSerial;
      this.shownThisSession++;
      this.record({ verdict: 'ok', result: 'shadow', shadow, spot });
      return;
    }
    w.adPolicy.recordInterstitial(w.lifetimeSeconds(), w.journey.stopSerial);
    w.data.monetization.interstitialsShown++;
    this.shownThisSession++;
    w.save.markDirty();
    this.busy = true;
    // The curtain comes down over the moving train (the sound fades with it), the ad plays, and the curtain lifts
    // on the same moment of the ride: never a hard cut either way.
    this.hooks.setAdPlaying(true);
    await this.hooks.adCurtain(true);
    const result = await w.ads.showInterstitial(spot);
    await this.hooks.adCurtain(false);
    this.hooks.setAdPlaying(false);
    this.busy = false;
    this.record({ verdict: 'ok', result, shadow, spot });
    if (result === 'completed') w.analytics.log(EVENTS.interstitialShown, { placement: spot, session_minute: minute, departure: this.departures });
    else w.analytics.log('ad_forced_failed', { placement: spot, result, sdk: w.ads.network });
  }

  // ─── Purchases ──────────────────────────────────────────────────────────────

  canOfferFirstClass(): boolean {
    const w = this.w;
    return this.enabled && !this.noForcedAds && !this.firstClassPending && w.flag('firstCarriageCoupled') && w.lifetimeSeconds() >= w.econ.offers.firstClassMinLifetimeMinutes * 60;
  }

  /** Session start is the other natural moment for the ticket offer (after the first milestone). */
  offerAtSessionStart(): void {
    if (this.sessionOffered || !this.canOfferFirstClass()) return;
    const m = this.w.data.monetization;
    if (m.lastFirstClassSession === this.w.data.profile.sessionCount) return;
    this.w.tweens.delay(this.w.econ.offers.firstClassSessionCooldownSeconds, () => this.offerFirstClass('session_start'));
  }

  private offerFirstClass(trigger: string): void {
    const w = this.w;
    // Never interrupt a task with an offer.
    if (!this.canOfferFirstClass() || w.zones.playerWorking || !w.player.stack.isEmpty || w.journey.phase === 'stationStop') return;
    const m = w.data.monetization;
    if (m.lastFirstClassSession === w.data.profile.sessionCount && trigger === 'station_break' && m.firstClassOffers > 0) return;
    this.firstClassPending = true;
    this.sessionOffered = true;
    m.firstClassOffers++;
    m.lastFirstClassSession = w.data.profile.sessionCount;
    const discounted = m.firstClassIgnored >= w.econ.offers.firstClassDiscountAfterIgnores;
    const price = w.iap.priceLabel('first_class_ticket', discounted);
    w.analytics.log(EVENTS.iapOfferShown, { product: 'first_class_ticket', trigger, discounted });
    w.save.markDirty();
    this.hooks.showFirstClassOffer(discounted, price, () => {
      this.firstClassPending = false;
      void this.purchase('first_class_ticket', discounted);
    }, () => {
      this.firstClassPending = false;
      m.firstClassIgnored++;
      w.save.markDirty();
    });
  }

  async purchase(productId: string, discounted = false): Promise<boolean> {
    const w = this.w;
    if (!this.enabled) return false;
    const product = PRODUCTS.find((p) => p.id === productId);
    if (!product) return false;
    this.hooks.setAdPlaying(true);
    const result = await w.iap.purchase(productId, discounted);
    this.hooks.setAdPlaying(false);
    if (result !== 'success') {
      if (result === 'alreadyOwned') w.ui.toast('Already yours', 'check');
      else if (result === 'failed') w.ui.toast('Purchase failed. You were not charged.', 'bag');
      return false;
    }
    this.grantProduct(product);
    w.analytics.log(EVENTS.iapOfferPurchased, { product: productId, price: w.iap.priceLabel(productId, discounted) });
    return true;
  }

  private grantProduct(product: ProductDef): void {
    const w = this.w;
    if (product.grants.gems) w.wallet.add('gems', product.grants.gems, `iap:${product.id}`);
    w.audio.play('chest');
    w.particles.emit('confetti', w.player.pos.x, 2.5, w.player.pos.z, 50, 1);
    w.ui.celebrate(product.name, product.kind === 'nonConsumable' ? 'Yours on every route, forever.' : product.description, product.grants.noForcedAds ? 'ticket' : product.grants.scooter ? 'skate' : 'gem');
    w.save.markDirty();
  }
}

/**
 * The forced-ad rules (owner and publisher, "Ads and tracking": an ad after every station stop, except a new player's
 * first two). One spot only: the departure, after the bell as the train pulls away (`break:departure`). Every rule is
 * a number in `ECONOMY.ads` (remote-configurable by its dotted path, `ads.cooldownSeconds`); this module is pure and
 * answers with the first rule that says no, which is logged and sent to analytics as the skip reason.
 */
export interface AdRules {
  /** The kill switch for forced ads (remote: `ads.interstitialsEnabled`). */
  interstitialsEnabled: boolean;
  /** A new player's first this many departures ever never show an ad (counted over the player's lifetime, saved). */
  noAdStopsNewPlayer: number;
  /** A new player's first this many seconds of play ever (lifetime, saved) never show an ad (owner, 3 Dec: 5 minutes). */
  noAdsFirstSeconds: number;
  /** No forced ad in the first this many seconds of the very first session. */
  firstSessionGraceSeconds: number;
  /** No forced ad in the first this many seconds of any later session. */
  sessionGraceSeconds: number;
  /** At least this many seconds between two forced ads. */
  cooldownSeconds: number;
  /** With no forced ad for this long, one plays on the ride (Monetization's catch-up; 0: departures only). */
  maxGapSeconds: number;
  /** A watched reward ad delays the next forced ad by this long. */
  afterRewardedSeconds: number;
  /** At most this many forced ads a session (0: no cap; kept as a safety switch). */
  maxPerSession: number;
  /** Rewarded offers (the old offer chip, monetization on) never before this much lifetime play. */
  rewardedMinLifetimeMinutes: number;
}

/** What stops an ad regardless of the numbers: a moment that must never be interrupted. */
export type AdBlocker = 'opening' | 'transition' | 'screenOpen' | 'purchase' | 'adShowing';

export interface AdContext {
  /** Departures from real stops so far, this one included (Millbrook's opening never counts). */
  departures: number;
  /** The player's first session. */
  firstSession: boolean;
  /** Seconds of play in this session. */
  sessionSeconds: number;
  /** Seconds of play over the player's lifetime (the clock the cooldowns run on). */
  lifetimeSeconds: number;
  /** A No Ads purchase (or the old First Class Ticket): forced ads are off for good. */
  noForcedAds: boolean;
  /** Forced ads shown this session. */
  shownThisSession: number;
  /** The first thing on screen that must not be interrupted, or null. */
  blocker: AdBlocker | null;
  /** An ad is loaded and can show now. */
  ready: boolean;
}

export interface AdHistory {
  /** Lifetime seconds of the last forced ad. */
  lastInterstitialAt: number | null;
  lastInterstitialStop: number | null;
  /** Lifetime seconds of the last watched reward ad. */
  lastRewardedAt: number | null;
}

/** Why a departure showed no ad (`ok`: it shows). The order is the order the rules are checked in. */
export type InterstitialVerdict =
  | 'ok'
  | 'disabled'
  | 'noAds'
  | 'newPlayerStops'
  | 'newPlayerTime'
  | 'grace'
  | 'cooldown'
  | 'afterRewarded'
  | 'sessionCap'
  | AdBlocker
  | 'notReady';

export class AdPolicy {
  constructor(private readonly rules: () => AdRules, readonly history: AdHistory) {}

  /** The first rule that says no, or `ok`. Readiness is checked last, so a skip names the rule that mattered. */
  checkInterstitial(ctx: AdContext): InterstitialVerdict {
    const r = this.rules();
    const h = this.history;
    if (!r.interstitialsEnabled) return 'disabled';
    if (ctx.noForcedAds) return 'noAds';
    if (ctx.departures <= r.noAdStopsNewPlayer) return 'newPlayerStops';
    if (ctx.lifetimeSeconds < r.noAdsFirstSeconds) return 'newPlayerTime';
    if (ctx.sessionSeconds < (ctx.firstSession ? r.firstSessionGraceSeconds : r.sessionGraceSeconds)) return 'grace';
    if (h.lastInterstitialAt !== null && ctx.lifetimeSeconds - h.lastInterstitialAt < r.cooldownSeconds) return 'cooldown';
    if (h.lastRewardedAt !== null && ctx.lifetimeSeconds - h.lastRewardedAt < r.afterRewardedSeconds) return 'afterRewarded';
    if (r.maxPerSession > 0 && ctx.shownThisSession >= r.maxPerSession) return 'sessionCap';
    if (ctx.blocker) return ctx.blocker;
    if (!ctx.ready) return 'notReady';
    return 'ok';
  }

  recordInterstitial(lifetimeSeconds: number, stopSerial: number): void {
    this.history.lastInterstitialAt = lifetimeSeconds;
    this.history.lastInterstitialStop = stopSerial;
  }

  /** A reward ad watched to the end: the next forced ad waits `afterRewardedSeconds`. */
  recordRewarded(lifetimeSeconds: number): void {
    this.history.lastRewardedAt = lifetimeSeconds;
  }

  canOfferRewarded(lifetimeSeconds: number): boolean {
    return lifetimeSeconds >= this.rules().rewardedMinLifetimeMinutes * 60;
  }
}

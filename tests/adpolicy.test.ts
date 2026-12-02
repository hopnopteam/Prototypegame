import { describe, expect, it } from 'vitest';
import { ECONOMY } from '../src/config/economy';
import { AdPolicy, type AdContext, type AdHistory } from '../src/sim/AdPolicy';

const rules = () => ({ ...ECONOMY.ads });

/** A returning player's tenth departure, ten minutes into a session, an ad loaded and nothing on screen. */
const ctx = (overrides: Partial<AdContext> = {}): AdContext => ({
  departures: 10,
  firstSession: false,
  sessionSeconds: 600,
  lifetimeSeconds: 3600,
  noForcedAds: false,
  shownThisSession: 0,
  blocker: null,
  ready: true,
  ...overrides,
});

const fresh = (): AdHistory => ({ lastInterstitialAt: null, lastInterstitialStop: null, lastRewardedAt: null });

describe('AdPolicy (forced ads: one after every stop, except a new player\'s first two)', () => {
  it('shows when every rule allows it', () => {
    expect(new AdPolicy(rules, fresh()).checkInterstitial(ctx())).toBe('ok');
  });

  it('keeps a new player\'s first two departures ever free of ads', () => {
    const p = new AdPolicy(rules, fresh());
    expect(p.checkInterstitial(ctx({ departures: 1 }))).toBe('newPlayerStops');
    expect(p.checkInterstitial(ctx({ departures: 2 }))).toBe('newPlayerStops');
    expect(p.checkInterstitial(ctx({ departures: 3 }))).toBe('ok');
  });

  it('waits 3 minutes into the very first session and 60 s into any later one', () => {
    const p = new AdPolicy(rules, fresh());
    expect(p.checkInterstitial(ctx({ firstSession: true, sessionSeconds: 179 }))).toBe('grace');
    expect(p.checkInterstitial(ctx({ firstSession: true, sessionSeconds: 180 }))).toBe('ok');
    expect(p.checkInterstitial(ctx({ sessionSeconds: 59 }))).toBe('grace');
    expect(p.checkInterstitial(ctx({ sessionSeconds: 60 }))).toBe('ok');
  });

  it('keeps 60 s between two forced ads', () => {
    const p = new AdPolicy(rules, fresh());
    p.recordInterstitial(3600, 9);
    expect(p.checkInterstitial(ctx({ lifetimeSeconds: 3659 }))).toBe('cooldown');
    expect(p.checkInterstitial(ctx({ lifetimeSeconds: 3660 }))).toBe('ok');
  });

  it('lets a watched reward ad delay the next forced ad by 60 s', () => {
    const p = new AdPolicy(rules, fresh());
    p.recordRewarded(3590);
    expect(p.checkInterstitial(ctx({ lifetimeSeconds: 3649 }))).toBe('afterRewarded');
    expect(p.checkInterstitial(ctx({ lifetimeSeconds: 3650 }))).toBe('ok');
  });

  it('has no session cap by default, and one when the safety switch is set', () => {
    expect(new AdPolicy(rules, fresh()).checkInterstitial(ctx({ shownThisSession: 99 }))).toBe('ok');
    const capped = new AdPolicy(() => ({ ...ECONOMY.ads, maxPerSession: 3 }), fresh());
    expect(capped.checkInterstitial(ctx({ shownThisSession: 3 }))).toBe('sessionCap');
  });

  it.each(['opening', 'transition', 'screenOpen', 'purchase', 'adShowing'] as const)('never interrupts %s', (blocker) => {
    expect(new AdPolicy(rules, fresh()).checkInterstitial(ctx({ blocker }))).toBe(blocker);
  });

  it('skips silently when no ad is loaded, naming the rule that mattered first', () => {
    const p = new AdPolicy(rules, fresh());
    expect(p.checkInterstitial(ctx({ ready: false }))).toBe('notReady');
    expect(p.checkInterstitial(ctx({ ready: false, departures: 1 }))).toBe('newPlayerStops');
  });

  it('reads the No Ads flag and the kill switch', () => {
    expect(new AdPolicy(rules, fresh()).checkInterstitial(ctx({ noForcedAds: true }))).toBe('noAds');
    expect(new AdPolicy(() => ({ ...ECONOMY.ads, interstitialsEnabled: false }), fresh()).checkInterstitial(ctx())).toBe('disabled');
  });

  it('takes every number from config, so Remote Config can move it', () => {
    const p = new AdPolicy(() => ({ ...ECONOMY.ads, noAdStopsNewPlayer: 5, cooldownSeconds: 120 }), fresh());
    expect(p.checkInterstitial(ctx({ departures: 5 }))).toBe('newPlayerStops');
    p.recordInterstitial(3500, 9);
    expect(p.checkInterstitial(ctx({ lifetimeSeconds: 3600 }))).toBe('cooldown');
  });

  it('holds rewarded offers back until the first couple of minutes (§14)', () => {
    const p = new AdPolicy(rules, fresh());
    expect(p.canOfferRewarded(60)).toBe(false);
    expect(p.canOfferRewarded(2 * 60)).toBe(true);
  });
});

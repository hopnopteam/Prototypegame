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

  it('keeps a new player\'s first 5 minutes of play free of ads, then shows one after every stop', () => {
    const p = new AdPolicy(rules, fresh());
    expect(p.checkInterstitial(ctx({ departures: 1, firstSession: true, sessionSeconds: 200, lifetimeSeconds: 200 }))).toBe('newPlayerTime');
    expect(p.checkInterstitial(ctx({ departures: 2, firstSession: true, sessionSeconds: 299, lifetimeSeconds: 299 }))).toBe('newPlayerTime');
    expect(p.checkInterstitial(ctx({ departures: 2, firstSession: true, sessionSeconds: 301, lifetimeSeconds: 301 }))).toBe('ok');
  });

  it.each(['opening', 'transition', 'screenOpen', 'purchase', 'adShowing'] as const)('never interrupts %s', (blocker) => {
    expect(new AdPolicy(rules, fresh()).checkInterstitial(ctx({ blocker }))).toBe(blocker);
  });

  it('skips silently when no ad is loaded, naming the rule that mattered first', () => {
    const p = new AdPolicy(rules, fresh());
    expect(p.checkInterstitial(ctx({ ready: false }))).toBe('notReady');
    expect(p.checkInterstitial(ctx({ ready: false, lifetimeSeconds: 100 }))).toBe('newPlayerTime');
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

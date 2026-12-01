/**
 * Gems, the Shop and reward ads (owner's "In-app purchases, part 1"). One scale: 30 gems is one ad's worth, and every
 * gem price and reward is set against it. Every number here is read through `ECONOMY.gems` (so a route's economy and
 * GameAnalytics Remote Configs reach it by dotted path, "gems.conductor.costs.0").
 *
 * Rail Miles are gone (save v9 moves them onto gems).
 */

export type BoostId = 'staff' | 'speed' | 'carry' | 'fares';
export type ConductorTrack = 'speed' | 'fareBonus' | 'capacity';

export interface PackDef {
  id: string;
  name: string;
  gems: number;
  /** The price shown until the store answers (the store's own localized price replaces it). */
  usd: number;
  badge?: 'popular' | 'best';
}

/** The reward-ad spots (§8): what an ad gives, what the gem button costs, and the daily caps (0: no cap). */
export interface AdSpot {
  gems: number;
  /** Ads a day (0: no cap). Caps apply only to spots that skip progress; they reset at local midnight. */
  perDay: number;
  /** Seconds between two offers of this spot (0: none). */
  gapSeconds: number;
}

export const GEMS_ECON = {
  /** One ad's worth, the unit every price is set against. */
  adValue: 30,

  /**
   * The income meter: Fares earned per minute of active play, over the last `windowSeconds` (tips, fares, venues,
   * station bonuses; never gem buys, ads or level rewards). Gem prices of cash are minutes of this.
   */
  income: { windowSeconds: 240, minPerMinute: 20 },

  /**
   * The conductor (§2): three tracks of ten levels bought with gems. Speed +2% a level (+20% at 10; the speed cap
   * stays), fares +3% a level (+30%), carry +1 at levels 1, 4, 7 and 10 and picking things up 6% quicker at each level
   * between. `freeAt`: the route level at which level 1 of each track is given (the fix for the free player, §2).
   */
  conductor: {
    costs: [50, 60, 80, 100, 120, 140, 170, 200, 225, 250],
    speedPerLevel: 0.02,
    faresPerLevel: 0.03,
    carryAt: [1, 4, 7, 10],
    pickupPerLevel: 0.06,
    freeAt: { capacity: 2, fareBonus: 3, speed: 4 } as Record<ConductorTrack, number>,
  },

  /** One boost system (§3, §8): what an ad gives, the gem price and what the gems buy. */
  boosts: {
    staff: { adSeconds: 180, gems: 60, gemSeconds: 600, multiplier: 2 },
    speed: { adSeconds: 240, gems: 30, gemSeconds: 240, multiplier: 1.2 },
    carry: { adSeconds: 300, gems: 30, gemSeconds: 300, multiplier: 2 },
    fares: { adSeconds: 240, gems: 30, gemSeconds: 240, multiplier: 2 },
  } as Record<BoostId, { adSeconds: number; gems: number; gemSeconds: number; multiplier: number }>,

  /** Instant cash (§3): gems for so many minutes of income (bigger buys a little cheaper per minute). */
  instantCash: [
    { id: 'small', gems: 50, minutes: 3 },
    { id: 'medium', gems: 200, minutes: 15 },
    { id: 'large', gems: 500, minutes: 45 },
  ],

  /**
   * Paying a tile with gems (§3): from the third carriage, the cash still owed as minutes of income × `perMinute`,
   * rounded up to 5, at least `min`; a tile owing more than `dearMinutes` of income costs `dearMultiplier` times that,
   * a refit `refitMultiplier` times (at least `refitMin`) and a coupling `couplingMultiplier` times (at least
   * `couplingMin`), so new carriages and the big refits stay clearly dear in gems.
   */
  tilePay: { fromCarriages: 3, perMinute: 15, round: 5, min: 10, dearMinutes: 20, dearMultiplier: 1.5, refitMultiplier: 3, refitMin: 60, couplingMultiplier: 4, couplingMin: 200 },

  hireSkip: 30,
  callVip: 30,
  eventReroll: 30,
  offlineDouble: 30,
  /** Longer offline earnings (§3): the cap in hours each step raises it to, bought in turn. */
  longerOffline: [
    { gems: 250, hours: 3 },
    { gems: 300, hours: 4 },
    { gems: 400, hours: 6 },
  ],

  /** The VIP beat (§4): every `everySeconds` of active play a VIP boards at the next stop; served well, they tip. */
  vip: { everySeconds: 300, tipMinutes: 1.5, lateShare: 0.5 },

  /** Free gems (§5). Everything not listed here pays no gems (and no Rail Miles: they are gone). */
  sources: {
    levelUp: 5,
    levelUpAd: 10,
    /** The level-up's gem button: pay `pay`, get `get` gems back with the level cash doubled. */
    levelUpGems: { pay: 30, get: 20 },
    perfectStop: 1,
    criticGreat: 2,
    /** Each daily quest. */
    quest: 2,
    /** The seven days of the login calendar. */
    login: [3, 3, 5, 3, 3, 5, 10],
  },

  /** Reward-ad spots (§8). */
  ads: {
    testAdSeconds: 5,
    /** The stop's card offers its bonus again (×2) for this long. */
    starBonusSeconds: 8,
    payRest: { gems: 30, perDay: 5, gapSeconds: 180 } as AdSpot,
    mailTrain: { gems: 30, perDay: 3, gapSeconds: 0 } as AdSpot,
    callVip: { gems: 30, perDay: 3, gapSeconds: 0 } as AdSpot,
    hireSkip: { gems: 30, perDay: 2, gapSeconds: 0 } as AdSpot,
    starBonus: { gems: 30, perDay: 0, gapSeconds: 0 } as AdSpot,
    offline: { gems: 30, perDay: 0, gapSeconds: 0 } as AdSpot,
    levelUp: { gems: 30, perDay: 0, gapSeconds: 0 } as AdSpot,
    /** The boosts' ad (no cap: the player still has to play, §8.1). */
    boost: { gems: 30, perDay: 0, gapSeconds: 0 } as AdSpot,
    /** The special stop is gems only (no ad); listed so its analytics share the spots' names. */
    eventReroll: { gems: 30, perDay: 0, gapSeconds: 0 } as AdSpot,
    /** Pay the rest (§8.2): shown only while all of these hold. */
    payRestRule: { minPaidShare: 0.4, maxMinutes: 2, sessionSeconds: 40, ringSeconds: 30 },
    /** The mail train (§8.2): cash for `minutes` of income, on screen `seconds`, never in a session's first 40 s. */
    mailTrainRule: { minutes: 2, seconds: 30, sessionSeconds: 40, everySeconds: 420 },
  },

  /** Confirm a gem spend only at this price or more (§7). */
  confirmFrom: 100,

  /** Gem packs (§6): Google Play product id `gems_<gems>`. */
  packs: [
    { id: 'gems_200', name: 'Handful', gems: 200, usd: 1.99 },
    { id: 'gems_600', name: 'Pile', gems: 600, usd: 4.99 },
    { id: 'gems_950', name: 'Stash', gems: 950, usd: 6.99 },
    { id: 'gems_1400', name: 'Bag', gems: 1400, usd: 9.99, badge: 'popular' },
    { id: 'gems_3200', name: 'Sack', gems: 3200, usd: 19.99 },
    { id: 'gems_5500', name: 'Crate', gems: 5500, usd: 29.99 },
    // 9,500, not the brief's 9,000: at 9,000 the Chest gave fewer gems a dollar (180) than the Crate (183).
    { id: 'gems_9500', name: 'Chest', gems: 9500, usd: 49.99 },
    { id: 'gems_20000', name: 'Vault', gems: 20000, usd: 99.99, badge: 'best' },
  ] as PackDef[],

  /**
   * Uniforms (§3): the wardrobe's gem outfits (config/wardrobe.ts, by id), each a small bonus for as long as it is
   * owned (worn or not): tips or fares a share more, or a brisker walk (still under the speed cap).
   */
  uniforms: [
    { id: 'forest', gems: 150, kind: 'tips', amount: 0.05, words: 'Tips +5%' },
    { id: 'plum', gems: 200, kind: 'speed', amount: 0.05, words: 'Walk 5% faster' },
    { id: 'jubilee', gems: 300, kind: 'fares', amount: 0.05, words: 'Fares +5%' },
    { id: 'stationmaster', gems: 400, kind: 'tips', amount: 0.1, words: 'Tips +10%' },
    { id: 'royal', gems: 500, kind: 'fares', amount: 0.1, words: 'Fares +10%' },
  ] as { id: string; gems: number; kind: 'tips' | 'fares' | 'speed'; amount: number; words: string }[],
  /** The Paint Shop's liveries (§3), in gems (were 120–180). */
  liveries: [300, 300, 400, 500],

  /**
   * Saves from before gems v2 (§1): gems ×`gemRate`; conductor levels become new levels of at least the same effect;
   * unspent Rail Miles first buy the old levels they could have (cheapest first), any left pay `mileGems` gems each.
   */
  migration: { gemRate: 3, mileGems: 5 },
};

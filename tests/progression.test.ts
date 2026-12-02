import { ACTIVE_ROUTE } from '../src/config/routes';
import { describe, expect, it } from 'vitest';
import { ECONOMY } from '../src/config/economy';
import { DEFAULT_TRAIN, MAX_CARRIAGES, STATION_UPGRADES } from '../src/config/content';
import type { CarriageType } from '../src/core/types';
import { buildUnlocks, legacyCarriages, migrateLegacyId, nextCarriage, stationPerks } from '../src/sim/unlockPlan';
import { Progression } from '../src/sim/Progression';
import { UnlockChain } from '../src/sim/UnlockChain';
import { Wallet } from '../src/sim/Wallet';

describe('Wallet', () => {
  it('adds, spends and reports every change with its source', () => {
    const changes: [string, number, string][] = [];
    const wallet = new Wallet({ cash: 0, gems: 0 }, (kind, _amount, delta, source) => changes.push([kind, delta, source]));
    wallet.add('cash', 20, 'fare');
    expect(wallet.trySpend('cash', 30, 'tile')).toBe(false);
    expect(wallet.trySpend('cash', 5, 'tile')).toBe(true);
    expect(wallet.take('cash', 100, 'tile')).toBe(15);
    expect(wallet.get('cash')).toBe(0);
    expect(changes).toEqual([
      ['cash', 20, 'fare'],
      ['cash', -5, 'tile'],
      ['cash', -15, 'tile'],
    ]);
  });

  it('ignores non-positive additions', () => {
    const wallet = new Wallet({ cash: 0, gems: 0 });
    wallet.add('gems', -5, 'x');
    wallet.add('gems', Number.NaN, 'x');
    expect(wallet.get('gems')).toBe(0);
  });
});

describe('Progression', () => {
  it('levels up at the thresholds and caps at the route max', () => {
    const p = new Progression(ECONOMY.progression, { stars: 0, level: 1 });
    const toLevel2 = ECONOMY.progression.levelThresholds[1];
    expect(p.addStars(toLevel2 - 1)).toEqual([]);
    expect(p.addStars(1)).toEqual([2]);
    expect(p.addStars(10_000)).toEqual([3, 4, 5, 6, 7, 8]);
    expect(p.isMaxLevel).toBe(true);
    expect(p.levelProgress().fraction).toBe(1);
  });

  it('reports progress within the level', () => {
    const p = new Progression(ECONOMY.progression, { stars: 0, level: 1 });
    p.addStars(22);
    const progress = p.levelProgress();
    expect(progress.current).toBe(22);
    expect(progress.needed).toBe(ECONOMY.progression.levelThresholds[1]);
  });

  it('gates features by level (§9)', () => {
    const p = new Progression(ECONOMY.progression, { stars: 0, level: 1 });
    expect(p.isFeatureUnlocked('conductorUpgrades')).toBe(false);
    p.addStars(90);
    expect(p.isFeatureUnlocked('conductorUpgrades')).toBe(true);
  });
});

const UNLOCKS = buildUnlocks(DEFAULT_TRAIN);

describe('UnlockChain', () => {
  const makeChain = (flags: Record<string, boolean> = {}) => new UnlockChain(UNLOCKS, { unlocked: [], partial: {} }, () => flags);

  it('shows only the first tile at the start (session 22: Open carriage, then the second cabin)', () => {
    expect(makeChain().available().map((d) => d.id)).toEqual(['c0.open']);
  });

  it('takes payment in instalments and completes once', () => {
    const chain = new UnlockChain(UNLOCKS, { unlocked: ['c0.open'], partial: {} }, () => ({}));
    expect(chain.pay('c0.cabin_1', 4)).toBe(4);
    expect(chain.complete('c0.cabin_1')).toBe(false);
    expect(chain.pay('c0.cabin_1', 100)).toBe(chain.get('c0.cabin_1')!.price - 4);
    expect(chain.complete('c0.cabin_1')).toBe(true);
    expect(chain.complete('c0.cabin_1')).toBe(false);
    expect(chain.available().map((d) => d.id)).not.toContain('c0.cabin_1');
  });

  it('shows earned help counting, and takes money only once the hand work is done (session 29)', () => {
    const work: Record<string, number> = {};
    const chain = new UnlockChain(UNLOCKS, { unlocked: ['c0.open', 'c0.cabin_1', 'c0.cabin_2', 'c0.refurb_1', 'couple_1'], partial: {} }, () => ({}), () => work);
    const def = chain.get('c0.hire_attendant')!;
    expect(chain.isListed(def.id)).toBe(true);
    expect(chain.isAvailable(def.id)).toBe(false);
    expect(chain.pay(def.id, 10)).toBe(0);
    const need = def.work!;
    work.rooms = need.rooms!;
    work.requests = 3;
    expect(chain.workShort(def)).toEqual({ metric: 'requests', done: 3, need: need.requests });
    work.requests = need.requests!;
    expect(chain.workShort(def)).toBeNull();
    expect(chain.isAvailable(def.id)).toBe(true);
  });

  it('every requirement refers to a real unlock and every chosen train has no dead ends', () => {
    const trains: CarriageType[][] = [
      [...DEFAULT_TRAIN],
      ['lobby', 'sleeper', 'bathroom', 'sleeper', 'supply'],
      ['lobby', 'luggage', 'sleeper', 'bathroom', 'supply'],
    ];
    for (const train of trains) {
      const defs = buildUnlocks(train);
      const ids = new Set(defs.map((u) => u.id));
      for (const def of defs) for (const r of def.requires) expect(ids.has(r), `${train.join(',')}: ${def.id} needs ${r}`).toBe(true);
      // Every milestone reached: the first cabin cleaned by hand and every route level (class upgrades wait for theirs).
      const flags: Record<string, boolean> = { firstCabinCleaned: true };
      for (let level = 1; level <= 8; level++) flags[`level_${level}`] = true;
      // ...and all the hand work every helper asks for.
      const chain = new UnlockChain(defs, { unlocked: [], partial: {} }, () => flags, () => new Proxy({}, { get: () => 1e6 }));
      let guard = 0;
      while (chain.available().length > 0 && guard++ < 200) {
        for (const def of chain.available()) chain.forceComplete(def.id);
      }
      expect(defs.every((u) => chain.isUnlocked(u.id)), train.join(',')).toBe(true);
    }
  });

  it('points at the cheapest available tile', () => {
    const chain = new UnlockChain(UNLOCKS, { unlocked: ['c0.open', 'c0.cabin_1', 'c0.cabin_2', 'c0.hire_attendant'], partial: {} }, () => ({}));
    expect(chain.cheapestAvailable()?.id).toBe('c0.refurb_1');
  });

  it('keeps completed tiles when the chain grows with a new carriage', () => {
    const state = { unlocked: ['c0.cabin_1'], partial: {} };
    const chain = new UnlockChain(buildUnlocks(['lobby']), state, () => ({}));
    chain.setDefs(buildUnlocks(['lobby', 'sleeper']));
    expect(chain.isUnlocked('c0.cabin_1')).toBe(true);
    expect(chain.get('c1.cabin_0')?.label).toBe('Cabin 4');
  });

  it('refurbishes every carriage one tier at a time, and says what each tile does', () => {
    for (const def of UNLOCKS) expect(def.effect.length, def.id).toBeGreaterThan(0);
    for (const def of UNLOCKS.filter((u) => u.kind === 'refurb')) {
      const tier = def.tier ?? 0;
      expect(tier, def.id).toBeGreaterThanOrEqual(1);
      // Each refit needs the one before it on its carriage (Phase 1: a folded tier may be skipped, e.g. Comfort → First).
      const before = UNLOCKS.filter((u) => u.kind === 'refurb' && u.carriage === def.carriage && (u.tier ?? 0) < tier).sort((a, b) => (b.tier ?? 0) - (a.tier ?? 0))[0];
      if (before) expect(def.requires, def.id).toContain(before.id);
      expect(def.id).toBe(`c${def.carriage}.refurb_${tier}`);
    }
  });
});

describe('carriage choice', () => {

  it('brings each carriage in the designed order, a surprise (session 29)', () => {
    const train: CarriageType[] = ['lobby'];
    for (let next = nextCarriage(train); next; next = nextCarriage(train)) train.push(next);
    expect(train).toEqual(DEFAULT_TRAIN);
    expect(MAX_CARRIAGES).toBe(DEFAULT_TRAIN.length);
    // Session 37: the Café Car first, then the Sleeper.
    expect(nextCarriage(['lobby'])).toBe('cafe');
    expect(nextCarriage(['lobby', 'cafe'])).toBe('sleeper');
  });

  it('gives an older train that chose differently what it still lacks', () => {
    // A session 26 train took the café second: the washroom car comes next, then (Phase 1) the bar.
    expect(nextCarriage(['lobby', 'sleeper', 'cafe'])).toBe('bathroom');
    expect(nextCarriage(['lobby', 'sleeper', 'cafe', 'bathroom'])).toBe('bar');
    // A session 29–36 train took the sleeper first: the café comes next.
    expect(nextCarriage(['lobby', 'sleeper'])).toBe('cafe');
    // A train with a retired Luggage Car keeps it; the order fills in round it until the train is full.
    expect(nextCarriage(['lobby', 'luggage', 'sleeper', 'cafe'])).toBe('bathroom');
    expect(nextCarriage([...DEFAULT_TRAIN])).toBeNull();
  });

  it('maps pre-choice save ids onto carriage slots', () => {
    expect(migrateLegacyId('cabin_0_1')).toBe('c0.cabin_1');
    expect(migrateLegacyId('hire_attendant_0')).toBe('c0.hire_attendant');
    expect(migrateLegacyId('refurb_4_2')).toBe('c4.refurb_2');
    expect(migrateLegacyId('up_runner_2')).toBe('c2.up_runner');
    expect(migrateLegacyId('couple_3')).toBe('couple_3');
    expect(legacyCarriages(['couple_1', 'couple_2'])).toEqual(['lobby', 'bathroom', 'supply']);
  });

  it('offers the route\'s station upgrades in its order, each reachable once the train has grown', () => {
    const defs = buildUnlocks([...DEFAULT_TRAIN]);
    const ids = new Set(defs.map((d) => d.id));
    const station = defs.filter((d) => d.kind === 'exterior' || d.kind === 'marketing' || d.kind === 'platform');
    expect(station.map((d) => d.id)).toEqual(ACTIVE_ROUTE.station.upgrades.map((key) => `st.${key}`));
    for (const key of ACTIVE_ROUTE.station.upgrades) expect(STATION_UPGRADES.some((u) => u.key === key)).toBe(true);
    for (const d of station) {
      expect(d.carriage).toBe(-1);
      for (const r of d.requires) expect(ids.has(r)).toBe(true);
    }
  });

  it('adds up the bonuses of the station upgrades bought', () => {
    expect(stationPerks(() => false)).toEqual({ tips: 0, fares: 0, passengers: 0, vip: 0, stationBonus: 0, fastTickets: false, patience: 1, helper: false, kiosk: false, secondDoor: false, rackPlaces: 0, callBells: false });
    expect(stationPerks((id) => id === 'st.benches').patience).toBe(2);
    expect(stationPerks((id) => id === 'st.callbells').callBells).toBe(true);
    expect(stationPerks((id) => id === 'st.booth').fastTickets).toBe(true);
    const all = stationPerks(() => true);
    expect(all.passengers).toBe(STATION_UPGRADES.reduce((sum, u) => sum + (u.bonus.passengers ?? 0), 0));
    expect(all.tips).toBeCloseTo(0.1);
    const posters = stationPerks((id) => id === 'st.posters');
    expect(posters.passengers).toBe(1);
    expect(posters.tips).toBe(0);
  });
});

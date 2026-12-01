import { describe, expect, it } from 'vitest';
import { GEMS_ECON } from '../src/config/gems';
import { adAllowed, adCountToday, adUsed, conductorEffect, conductorGemCost, moveToGems, newLevelFor, OLD_CONDUCTOR, smallestCovering, tileGemPrice } from '../src/sim/gems';

const c = GEMS_ECON.conductor;

describe('gems v2', () => {
  it('conductor: +20% speed, +30% fares and +4 carry at level 10; 4,185 gems for all three tracks', () => {
    const e = conductorEffect({ speed: 10, capacity: 10, fareBonus: 10 }, c);
    expect(e.speed).toBeCloseTo(0.2);
    expect(e.fares).toBeCloseTo(0.3);
    expect(e.carry).toBe(4);
    let total = 0;
    for (let l = 0; conductorGemCost(l, c) !== null; l++) total += conductorGemCost(l, c)!;
    expect(total * 3).toBe(4185);
    expect(conductorEffect({ speed: 0, capacity: 2, fareBonus: 0 }, c)).toMatchObject({ carry: 1, pickup: c.pickupPerLevel });
  });

  it('old levels become new levels of at least the same effect', () => {
    for (let l = 0; l <= 3; l++) {
      expect(newLevelFor('speed', l, c) * c.speedPerLevel).toBeGreaterThanOrEqual(l * OLD_CONDUCTOR.speed - 1e-9);
      expect(newLevelFor('fareBonus', l, c) * c.faresPerLevel).toBeGreaterThanOrEqual(l * OLD_CONDUCTOR.fares - 1e-9);
      expect(conductorEffect({ speed: 0, fareBonus: 0, capacity: newLevelFor('capacity', l, c) }, c).carry).toBeGreaterThanOrEqual(l);
    }
  });

  it('unspent Rail Miles buy the old levels first; the rest are gems', () => {
    const m = moveToGems(100, 40, { speed: 0, capacity: 1, fareBonus: 0 }, c, GEMS_ECON.migration);
    // 40 miles: carry 2 (6), fares 1 (3), speed 1 (3), fares 2 (6), speed 2 (6), carry 3 (10) = 34, 6 left.
    expect(m.bought).toBe(6);
    expect(m.leftMiles).toBe(6);
    expect(m.gems).toBe(100 * GEMS_ECON.migration.gemRate + 6 * GEMS_ECON.migration.mileGems);
    expect(m.levels.capacity).toBe(newLevelFor('capacity', 3, c));
  });

  it('tile prices: minutes of income, rounded to 5, at least 10, couplings dearer', () => {
    const t = GEMS_ECON.tilePay;
    expect(tileGemPrice(100, 100, 'other', t)).toBe(15);
    expect(tileGemPrice(5, 100, 'other', t)).toBe(10);
    expect(tileGemPrice(1000, 100, 'couple', t)).toBe(600);
  });

  it('daily caps reset at midnight, never by moving the clock back, and keep their gap', () => {
    const a = { day: null as string | null, used: 0, last: 0 };
    for (let i = 0; i < 5; i++) { expect(adAllowed(a, '2026-12-01', 1000 + i * 200, 5, 180)).toBe(true); adUsed(a, '2026-12-01', 1000 + i * 200); }
    expect(adAllowed(a, '2026-12-01', 5000, 5, 180)).toBe(false);
    expect(adAllowed(a, '2026-11-30', 5000, 5, 180)).toBe(false);
    expect(adCountToday(a, '2026-12-02')).toBe(0);
    expect(adAllowed(a, '2026-12-02', 2000, 5, 180)).toBe(true);
    expect(adAllowed(a, '2026-12-02', 1900, 5, 180)).toBe(false);
  });

  it('the not-enough sheet offers the smallest pack that covers', () => {
    expect(smallestCovering(GEMS_ECON.packs, 250).id).toBe('gems_600');
    expect(smallestCovering(GEMS_ECON.packs, 50_000).id).toBe('gems_20000');
  });
});

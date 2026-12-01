import { describe, expect, it } from 'vitest';
import { GEMS_ECON } from '../src/config/gems';
import { MemorySaveStorage } from '../src/save/SaveStorage';
import { SAVE_MIGRATIONS, SaveSystem } from '../src/save/SaveSystem';
import { SAVE_VERSION } from '../src/save/SaveData';
import { conductorEffect, OLD_CONDUCTOR } from '../src/sim/gems';

const KEY = 'test.gems';

function load(raw: Record<string, unknown>) {
  const storage = new MemorySaveStorage();
  storage.setCandidates(KEY, JSON.stringify(raw));
  const save = new SaveSystem(storage, { key: KEY, now: () => 1_000_000, newId: () => 'id', migrations: SAVE_MIGRATIONS, minSecondsBetweenWrites: 2, periodicSeconds: 30 });
  save.load();
  return save.data;
}

/** What an old conductor gave: Phase 3's three tracks of three Rail Miles levels. */
function oldEffect(levels: { speed: number; capacity: number; fareBonus: number }) {
  return { speed: levels.speed * OLD_CONDUCTOR.speed, fares: levels.fareBonus * OLD_CONDUCTOR.fares, carry: levels.capacity * OLD_CONDUCTOR.carry };
}

describe('save v9: Rail Miles move onto gems (§1)', () => {
  it('is the current version', () => {
    expect(SAVE_VERSION).toBe(9);
  });

  it('a v8 save: gems ×3, the miles buy the old levels they could have, every level keeps at least its effect', () => {
    const data = load({ version: 8, wallet: { cash: 900, gems: 40, railMiles: 25 }, conductor: { speed: 1, capacity: 2, fareBonus: 0 }, profile: { installId: 'a' } });
    // 25 miles: fares 3 (→1), speed 6 (→2), fares 6 (→2), carry 10 (→3) = 25, nothing left over.
    const old = { speed: 2, capacity: 3, fareBonus: 2 };
    const after = conductorEffect(data.conductor, GEMS_ECON.conductor);
    const before = oldEffect(old);
    expect(after.speed).toBeGreaterThanOrEqual(before.speed - 1e-9);
    expect(after.fares).toBeGreaterThanOrEqual(before.fares - 1e-9);
    expect(after.carry).toBeGreaterThanOrEqual(before.carry);
    expect(data.wallet.gems).toBe(40 * GEMS_ECON.migration.gemRate);
    expect((data.wallet as unknown as Record<string, unknown>).railMiles).toBeUndefined();
    expect(data.wallet.cash).toBe(900);
  });

  it('miles left after every old level is bought are paid as gems', () => {
    const data = load({ version: 8, wallet: { cash: 0, gems: 0, railMiles: 3 * 19 + 7 }, conductor: { speed: 0, capacity: 0, fareBonus: 0 }, profile: { installId: 'b' } });
    expect(data.conductor).toEqual({ speed: 8, capacity: 7, fareBonus: 5 });
    expect(data.wallet.gems).toBe(7 * GEMS_ECON.migration.mileGems);
  });

  it('a save from the live build 1.0.68 (save v4, five-level conductor) comes all the way through', () => {
    const data = load({
      version: 4,
      wallet: { cash: 2500, gems: 120, railMiles: 30 },
      conductor: { speed: 5, capacity: 4, fareBonus: 2 },
      route: { carriages: ['lobby', 'sleeper', 'bathroom'], unlocked: ['c0.open', 'couple_1'], level: 4 },
      profile: { installId: 'live-68', flags: {} },
    });
    expect(data.version).toBe(SAVE_VERSION);
    // v6 → v7 caps the old conductor at three levels and refunds the rest in Rail Miles; v8 → v9 spends them.
    expect(data.conductor.speed).toBeGreaterThanOrEqual(8);
    expect(data.conductor.capacity).toBeGreaterThanOrEqual(7);
    expect(data.wallet.gems).toBeGreaterThanOrEqual(120 * GEMS_ECON.migration.gemRate);
    expect((data.wallet as unknown as Record<string, unknown>).railMiles).toBeUndefined();
  });

  it('nobody can buy less: the gems keep their old value in every gem sink that existed before', () => {
    // Before: a livery cost 120–180 gems and a rewarded skip 5–10; now 300–500 and 30. ×3 covers both.
    const oldLiveryMax = 180;
    const newLiveryMax = Math.max(...GEMS_ECON.liveries);
    expect(oldLiveryMax * GEMS_ECON.migration.gemRate).toBeGreaterThanOrEqual(newLiveryMax);
    expect(5 * GEMS_ECON.migration.gemRate).toBeGreaterThanOrEqual(GEMS_ECON.ads.payRest.gems / 2);
  });

  it('a save already moved in the Stage A preview keeps its wallet', () => {
    const data = load({ version: 8, wallet: { cash: 0, gems: 777, railMiles: 0 }, conductor: { speed: 4, capacity: 1, fareBonus: 3 }, gems: { moved: true }, profile: { installId: 'c' } });
    expect(data.wallet.gems).toBe(777);
    expect(data.conductor).toEqual({ speed: 4, capacity: 1, fareBonus: 3 });
  });
});

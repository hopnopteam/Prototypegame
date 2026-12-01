/**
 * Gems v2, the pure parts (config/gems.ts): the conductor's levels and effects, gem prices of cash, reward-ad caps and
 * the move of an older save onto gems. Unit-tested; no world, no DOM.
 */
import type { ConductorTrack } from '../config/gems';

export interface ConductorLevels {
  speed: number;
  capacity: number;
  fareBonus: number;
}

export interface ConductorConfig {
  costs: readonly number[];
  speedPerLevel: number;
  faresPerLevel: number;
  carryAt: readonly number[];
  pickupPerLevel: number;
}

export interface ConductorEffect {
  /** Fraction added to walking speed (0.2 = +20%). */
  speed: number;
  /** Fraction added to every fare. */
  fares: number;
  /** Items added to what the conductor carries. */
  carry: number;
  /** Fraction taken off the pick-up dwell (the carry track's levels between carry steps). */
  pickup: number;
}

export function conductorEffect(levels: ConductorLevels, c: ConductorConfig): ConductorEffect {
  const cap = levels.capacity;
  const carry = c.carryAt.filter((at) => at <= cap).length;
  return {
    speed: levels.speed * c.speedPerLevel,
    fares: levels.fareBonus * c.faresPerLevel,
    carry,
    pickup: Math.min(0.6, (cap - carry) * c.pickupPerLevel),
  };
}

/** Gems for the next level of a track (null at the top). */
export function conductorGemCost(level: number, c: ConductorConfig): number | null {
  return level >= c.costs.length ? null : c.costs[level];
}

/** In plain words, what the next level of a track does (the Conductor page). */
export function nextLevelWords(track: ConductorTrack, level: number, c: ConductorConfig): string {
  if (level >= c.costs.length) return 'Top level';
  const next = level + 1;
  if (track === 'speed') return `Walk ${Math.round(next * c.speedPerLevel * 100)}% faster`;
  if (track === 'fareBonus') return `Fares +${Math.round(next * c.faresPerLevel * 100)}%`;
  return c.carryAt.includes(next) ? `Carry ${c.carryAt.filter((a) => a <= next).length} more` : 'Pick up quicker';
}

export interface TilePayConfig {
  perMinute: number;
  round: number;
  min: number;
  dearMinutes: number;
  dearMultiplier: number;
  refitMultiplier: number;
  refitMin: number;
  couplingMultiplier: number;
  couplingMin: number;
}

export type TileGemKind = 'couple' | 'refit' | 'other';

/**
 * Gems to pay the cash still owed on a tile: minutes of income × `perMinute`, rounded up to `round`, at least `min`
 * (so a two-minute wait is one ad's worth, 30). A tile owing more than `dearMinutes` costs `dearMultiplier` times
 * that; a refit `refitMultiplier` times (at least `refitMin`) and a coupling `couplingMultiplier` times (at least
 * `couplingMin`): new carriages and the big refits are earned, and clearly dear in gems (§3).
 */
export function tileGemPrice(owed: number, incomePerMinute: number, kind: TileGemKind, cfg: TilePayConfig): number {
  if (!(owed > 0)) return 0;
  const minutes = owed / Math.max(1, incomePerMinute);
  const x = kind === 'couple' ? cfg.couplingMultiplier : kind === 'refit' ? cfg.refitMultiplier : minutes > cfg.dearMinutes ? cfg.dearMultiplier : 1;
  const floor = kind === 'couple' ? cfg.couplingMin : kind === 'refit' ? cfg.refitMin : cfg.min;
  const raw = minutes * cfg.perMinute * x;
  return Math.max(floor, Math.ceil(raw / cfg.round) * cfg.round);
}

/** Cash for `minutes` of income, rounded to 5. */
export function incomeCash(incomePerMinute: number, minutes: number): number {
  return Math.max(5, Math.round((incomePerMinute * minutes) / 5) * 5);
}

/** A capped reward-ad spot's count for the day. Resets at local midnight; a clock moved back never resets it. */
export interface AdCount {
  day: string | null;
  used: number;
  /** Lifetime seconds of the last one (the gap between offers). */
  last: number;
}

export function adCountToday(c: AdCount, today: string): number {
  return c.day !== null && today <= c.day ? c.used : 0;
}

export function adAllowed(c: AdCount, today: string, now: number, perDay: number, gapSeconds: number): boolean {
  if (perDay > 0 && adCountToday(c, today) >= perDay) return false;
  return !(gapSeconds > 0 && c.last > 0 && now - c.last < gapSeconds);
}

export function adUsed(c: AdCount, today: string, now: number): void {
  if (c.day === null || today > c.day) { c.day = today; c.used = 0; }
  c.used++;
  c.last = now;
}

/** The smallest gem pack that covers `need` gems (the not-enough sheet), or the biggest when none does. */
export function smallestCovering<T extends { gems: number }>(packs: readonly T[], need: number): T {
  const sorted = [...packs].sort((a, b) => a.gems - b.gems);
  return sorted.find((p) => p.gems >= need) ?? sorted[sorted.length - 1];
}

// ─── The move onto gems (§1) ────────────────────────────────────────────────────────────────────────────────────────

/** Phase 3's Rail Miles conductor: three tracks of three levels at 3, 6 and 10 miles, +5% speed, +1 carry, +5% fares. */
export const OLD_CONDUCTOR = { costs: [3, 6, 10], speed: 0.05, fares: 0.05, carry: 1, maxLevel: 3 };

/** The new level with at least the effect of an old one (speed and fares round up; carry to the step that holds it). */
export function newLevelFor(track: ConductorTrack, oldLevel: number, c: ConductorConfig): number {
  const n = Math.max(0, Math.min(OLD_CONDUCTOR.maxLevel, Math.floor(oldLevel)));
  if (n === 0) return 0;
  if (track === 'speed') return Math.min(c.costs.length, Math.ceil((n * OLD_CONDUCTOR.speed) / c.speedPerLevel - 1e-9));
  if (track === 'fareBonus') return Math.min(c.costs.length, Math.ceil((n * OLD_CONDUCTOR.fares) / c.faresPerLevel - 1e-9));
  return c.carryAt[Math.min(c.carryAt.length, n * OLD_CONDUCTOR.carry) - 1] ?? c.costs.length;
}

export interface GemsMove {
  gems: number;
  levels: ConductorLevels;
  /** Old levels the unspent Rail Miles bought on the way. */
  bought: number;
  /** Rail Miles left over after that, paid as gems. */
  leftMiles: number;
}

/**
 * Moves a save's wallet and conductor onto gems: gems × `gemRate`; unspent Rail Miles first buy the old levels they
 * could have (the cheapest next level first, ties carry → fares → speed), then each old level becomes the new level of
 * at least the same effect, and the miles still left pay `mileGems` gems each. Nobody can buy less than before.
 */
export function moveToGems(gems: number, railMiles: number, old: ConductorLevels, c: ConductorConfig, rate: { gemRate: number; mileGems: number }): GemsMove {
  const levels = { ...old };
  let miles = Math.max(0, Math.floor(railMiles));
  let bought = 0;
  const order: ConductorTrack[] = ['capacity', 'fareBonus', 'speed'];
  for (;;) {
    let best: ConductorTrack | null = null;
    for (const t of order) {
      const l = levels[t];
      if (l >= OLD_CONDUCTOR.maxLevel) continue;
      if (best === null || OLD_CONDUCTOR.costs[l] < OLD_CONDUCTOR.costs[levels[best]]) best = t;
    }
    if (best === null || OLD_CONDUCTOR.costs[levels[best]] > miles) break;
    miles -= OLD_CONDUCTOR.costs[levels[best]];
    levels[best]++;
    bought++;
  }
  return {
    gems: Math.max(0, Math.floor(gems)) * rate.gemRate + miles * rate.mileGems,
    levels: {
      speed: newLevelFor('speed', levels.speed, c),
      capacity: newLevelFor('capacity', levels.capacity, c),
      fareBonus: newLevelFor('fareBonus', levels.fareBonus, c),
    },
    bought,
    leftMiles: miles,
  };
}

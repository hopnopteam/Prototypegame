/**
 * The delivery rule for real-money purchases (gems v2, §6), pure and unit-tested: a pack is delivered once per
 * purchase token, never while its payment is pending, and a token already delivered is only consumed again.
 */

export interface PackRef {
  id: string;
  gems: number;
  usd: number;
}

export type PurchaseAction = 'deliver' | 'consume' | 'wait';

export function packFor<T extends PackRef>(packs: readonly T[], id: string): T | null {
  return packs.find((p) => p.id === id) ?? null;
}

/**
 * What to do with a purchase the store reports: `wait` (pending, or a product we do not sell: left for the store),
 * `consume` (already delivered: only tell the store again), or `deliver` (new and paid).
 */
export function purchaseAction(delivered: readonly string[], p: { id: string; token: string; state: 'purchased' | 'pending' }, packs: readonly PackRef[]): PurchaseAction {
  if (delivered.includes(p.token)) return 'consume';
  if (p.state !== 'purchased' || !packFor(packs, p.id)) return 'wait';
  return 'deliver';
}

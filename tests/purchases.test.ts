import { describe, expect, it } from 'vitest';
import { GEMS_ECON } from '../src/config/gems';
import { purchaseAction } from '../src/sim/purchases';
import { TestStore, type OwnedPurchase, type PurchaseOutcome } from '../src/services/billing';
import { smallestCovering, tileGemPrice } from '../src/sim/gems';

const PACKS = GEMS_ECON.packs;

describe('real-money packs are delivered exactly once (§6)', () => {
  it('a new paid purchase is delivered', () => {
    expect(purchaseAction([], { id: 'gems_600', token: 't1', state: 'purchased' }, PACKS)).toBe('deliver');
  });

  it('a pending payment waits; once paid it is delivered', () => {
    expect(purchaseAction([], { id: 'gems_600', token: 't2', state: 'pending' }, PACKS)).toBe('wait');
    expect(purchaseAction([], { id: 'gems_600', token: 't2', state: 'purchased' }, PACKS)).toBe('deliver');
  });

  it('a token already delivered is only consumed again (a relaunch before the consume went through)', () => {
    expect(purchaseAction(['t3'], { id: 'gems_600', token: 't3', state: 'purchased' }, PACKS)).toBe('consume');
  });

  it('a product we do not sell is left with the store', () => {
    expect(purchaseAction([], { id: 'gems_7', token: 't4', state: 'purchased' }, PACKS)).toBe('wait');
  });

  it('the same purchase reported three times gives gems once', () => {
    const delivered: string[] = [];
    let gems = 0;
    const p = { id: 'gems_1400', token: 'dup', state: 'purchased' as const };
    for (let i = 0; i < 3; i++) {
      if (purchaseAction(delivered, p, PACKS) === 'deliver') {
        gems += 1400;
        delivered.push(p.token);
      }
    }
    expect(gems).toBe(1400);
  });
});

describe('the test store', () => {
  const prices = Object.fromEntries(PACKS.map((p) => [p.id, p.usd]));
  const store = (answer: PurchaseOutcome) => new TestStore({ testPurchase: async () => answer }, prices);

  it('prices every pack', async () => {
    const list = await store('purchased').products(PACKS.map((p) => p.id));
    expect(list).toHaveLength(PACKS.length);
    expect(list[0].price).toBe('$1.99');
  });

  it('reports a bought pack through onPurchase and holds it until consumed', async () => {
    const s = store('purchased');
    const seen: OwnedPurchase[] = [];
    s.onPurchase((p) => seen.push(p));
    expect(await s.buy('gems_200')).toBe('purchased');
    expect(seen).toHaveLength(1);
    expect(await s.restore()).toBe(1);
    await s.consume(seen[0].token);
    expect(await s.restore()).toBe(0);
  });

  it('cancelled, failed and offline give nothing', async () => {
    for (const o of ['cancelled', 'failed', 'offline'] as const) {
      const s = store(o);
      const seen: OwnedPurchase[] = [];
      s.onPurchase((p) => seen.push(p));
      expect(await s.buy('gems_200')).toBe(o);
      expect(seen).toHaveLength(0);
    }
  });
});

describe('gem prices', () => {
  it('a 2-minute wait costs about one ad (30 gems); couplings and dear tiles cost more', () => {
    const tp = GEMS_ECON.tilePay;
    expect(tileGemPrice(200, 100, 'other', tp)).toBe(30);
    expect(tileGemPrice(5, 100, 'other', tp)).toBe(tp.min);
    // A coupling is hundreds of gems however quickly it would be earned; a refit three times a tile's price.
    expect(tileGemPrice(200, 100, 'couple', tp)).toBe(tp.couplingMin);
    expect(tileGemPrice(500, 100, 'couple', tp)).toBe(300);
    expect(tileGemPrice(300, 100, 'refit', tp)).toBe(135);
    expect(tileGemPrice(100 * 40, 100, 'other', tp)).toBeGreaterThanOrEqual(900);
  });

  it('the not-enough sheet offers the smallest pack that covers the shortfall', () => {
    expect(smallestCovering(PACKS, 45).id).toBe('gems_200');
    expect(smallestCovering(PACKS, 650).id).toBe('gems_950');
    expect(smallestCovering(PACKS, 50_000).id).toBe('gems_20000');
  });

  it('each bigger pack gives more gems per dollar', () => {
    for (let i = 1; i < PACKS.length; i++) expect(PACKS[i].gems / PACKS[i].usd).toBeGreaterThan(PACKS[i - 1].gems / PACKS[i - 1].usd);
  });
});

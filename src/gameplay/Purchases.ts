/**
 * Gem packs for real money (gems v2, §6): prices from the store, the purchase flow, and delivery exactly once.
 *
 * Exactly once: every purchase the store reports (now, after a pending payment clears, at the next launch, or from
 * "Restore purchases") goes through `purchaseAction`. A token already in the save's delivered list is only consumed
 * again; a new one is delivered (gems into the wallet), its token written to the save at once, and only then consumed.
 * Killed between the two, the next launch finds the purchase still held by the store, sees the token as delivered and
 * just consumes it. A pending purchase is never delivered until the store says it is paid.
 *
 * Not verifiable without a server: that a purchase token is genuine (Play's receipts are signed for the developer's
 * key and checked by the Play Developer API, which needs a service account and a backend). The game trusts the store
 * on the device; see NATIVE.md for the recommendation.
 */
import { packFor, purchaseAction } from '../sim/purchases';
import type { BillingStore, OwnedPurchase, PurchaseOutcome, StoreProduct } from '../services/billing';
import type { World } from './World';

/** Delivered purchase tokens kept in the save (the store forgets a token once it is consumed). */
const DELIVERED_KEPT = 200;

export class Purchases {
  private readonly prices = new Map<string, StoreProduct>();
  private pendingNoted = new Set<string>();
  /** Whether the store has answered with its prices yet. */
  loaded = false;
  /** A purchase is in progress (the store's sheet is up): no forced ad. */
  buying = false;

  constructor(private readonly w: World, readonly store: BillingStore) {
    store.onPurchase((p) => this.handle(p));
  }

  /** At start-up: the store's prices, and anything it still holds for us (paid while away, never consumed). */
  init(): void {
    void this.refresh();
    void this.store.restore();
  }

  async refresh(): Promise<void> {
    const ids = this.w.econ.gems.packs.map((p) => p.id);
    const list = await this.store.products(ids);
    for (const p of list) this.prices.set(p.id, p);
    this.loaded = true;
  }

  /** The store's own price for a pack ("…" while it has not answered, null when the store cannot sell it). */
  price(id: string): string | null {
    const p = this.prices.get(id);
    if (p) return p.price;
    return this.loaded ? null : '…';
  }

  get available(): boolean {
    return this.store.kind !== 'none';
  }

  async buy(id: string, from: string): Promise<PurchaseOutcome> {
    const w = this.w;
    w.analytics.log('shop_pack_tapped', { id, from });
    this.buying = true;
    let outcome: PurchaseOutcome;
    try {
      outcome = await this.store.buy(id);
    } finally {
      this.buying = false;
    }
    w.analytics.log('iap_outcome', { id, outcome });
    if (outcome === 'pending') this.notePending(id);
    else if (outcome === 'failed') w.ui.toast('Purchase failed: nothing was charged', 'gem');
    else if (outcome === 'offline') w.ui.toast('No connection to the store', 'gem');
    return outcome;
  }

  /** "Restore purchases" (Settings): anything the store still holds is delivered (or consumed) now. */
  async restore(): Promise<number> {
    return this.store.restore();
  }

  private notePending(id: string): void {
    if (this.pendingNoted.has(id)) return;
    this.pendingNoted.add(id);
    this.w.ui.toast('Payment pending: your gems arrive once it clears', 'gem');
  }

  private handle(p: OwnedPurchase): void {
    const w = this.w;
    const state = w.data.gems;
    const action = purchaseAction(state.delivered, p, w.econ.gems.packs);
    if (action === 'wait') {
      this.notePending(p.id);
      return;
    }
    if (action === 'deliver') {
      const pack = packFor(w.econ.gems.packs, p.id);
      if (!pack) return;
      w.wallet.add('gems', pack.gems, `iap:${pack.id}`);
      state.delivered.push(p.token);
      if (state.delivered.length > DELIVERED_KEPT) state.delivered.splice(0, state.delivered.length - DELIVERED_KEPT);
      // Written before the store is told, so a purchase is never consumed without its gems saved.
      w.save.saveNow();
      const priced = this.prices.get(p.id);
      w.analytics.log('iap_purchase', { product: pack.id, gems: pack.gems, currency: priced?.currency ?? 'USD', cents: priced ? Math.round(priced.micros / 10_000) : Math.round(pack.usd * 100), store: this.store.kind });
      w.events.emit('gems.bought', { id: pack.id, gems: pack.gems });
      this.pendingNoted.delete(p.id);
    }
    void this.store.consume(p.token);
  }
}

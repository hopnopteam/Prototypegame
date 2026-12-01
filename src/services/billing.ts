import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { log } from '../core/log';

/**
 * Real-money purchases (gems v2, §6), behind one interface: Google Play Billing in the Play build
 * (android/…/PlayBillingPlugin.java), a test store everywhere else (the web build, the Artifact, the test and preview
 * APKs), and none at all when neither applies. A store only reports what happened; the game delivers each purchase
 * exactly once (gameplay/Purchases.ts).
 */

/** A pack as the store prices it: in the player's own currency, never a hard-coded price. */
export interface StoreProduct {
  id: string;
  /** Formatted by the store, e.g. "₹ 899.00" or "Rp 1.599.000". */
  price: string;
  /** The price in millionths of `currency` (for the business event). */
  micros: number;
  currency: string;
}

/** A purchase the store holds for us: bought (deliver it), or pending (the payment has not cleared yet). */
export interface OwnedPurchase {
  id: string;
  token: string;
  orderId?: string;
  state: 'purchased' | 'pending';
}

export type PurchaseOutcome = 'purchased' | 'pending' | 'cancelled' | 'failed' | 'offline';

export interface BillingStore {
  readonly kind: 'play' | 'test' | 'none';
  /** Prices for these ids; an empty list when the store cannot answer (no network, unavailable). */
  products(ids: string[]): Promise<StoreProduct[]>;
  /** Opens the store's purchase flow; the purchase itself also arrives through `onPurchase`. */
  buy(id: string): Promise<PurchaseOutcome>;
  /** Every purchase the store holds, bought now or earlier (a payment that cleared later, one never consumed). */
  onPurchase(handler: (p: OwnedPurchase) => void): void;
  /** Tells the store a purchase was delivered, so it can be bought again. */
  consume(token: string): Promise<boolean>;
  /** Asks the store for every purchase it still holds (each arrives through `onPurchase`). */
  restore(): Promise<number>;
}

// ─── Google Play ────────────────────────────────────────────────────────────────────────────────────────────────────

interface PlayBillingNative {
  connect(): Promise<{ ready: boolean }>;
  products(options: { ids: string[] }): Promise<{ products: { id: string; price: string; micros: number; currency: string }[] }>;
  purchase(options: { id: string }): Promise<{ launched: boolean; code: number }>;
  consume(options: { token: string }): Promise<{ ok: boolean }>;
  queryPurchases(): Promise<{ count: number }>;
  addListener(event: 'purchase', handler: (p: OwnedPurchase) => void): Promise<PluginListenerHandle>;
  addListener(event: 'purchaseResult', handler: (r: { id: string | null; result: string; code: number }) => void): Promise<PluginListenerHandle>;
}

const PlayBilling = registerPlugin<PlayBillingNative>('PlayBilling');

export function playBillingAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('PlayBilling');
}

export class PlayStore implements BillingStore {
  readonly kind = 'play';
  private handlers: ((p: OwnedPurchase) => void)[] = [];
  /** The purchase flow waiting for its outcome, by product id. */
  private waiting = new Map<string, (o: PurchaseOutcome) => void>();

  constructor() {
    void PlayBilling.addListener('purchase', (p) => {
      for (const h of this.handlers) h(p);
      this.settle(p.id, p.state === 'pending' ? 'pending' : 'purchased');
    });
    void PlayBilling.addListener('purchaseResult', (r) => {
      const outcome: PurchaseOutcome = r.result === 'cancelled' ? 'cancelled' : r.result === 'offline' ? 'offline' : r.result === 'alreadyOwned' ? 'pending' : 'failed';
      if (r.id) this.settle(r.id, outcome);
      else for (const id of [...this.waiting.keys()]) this.settle(id, outcome);
    });
  }

  private settle(id: string, outcome: PurchaseOutcome): void {
    const resolve = this.waiting.get(id);
    if (!resolve) return;
    this.waiting.delete(id);
    resolve(outcome);
  }

  async products(ids: string[]): Promise<StoreProduct[]> {
    try {
      await PlayBilling.connect();
      return (await PlayBilling.products({ ids })).products;
    } catch (error) {
      log.warn('Billing', 'products failed', error);
      return [];
    }
  }

  async buy(id: string): Promise<PurchaseOutcome> {
    try {
      const outcome = new Promise<PurchaseOutcome>((resolve) => this.waiting.set(id, resolve));
      const { launched } = await PlayBilling.purchase({ id });
      if (!launched) {
        this.waiting.delete(id);
        return 'failed';
      }
      return await outcome;
    } catch (error) {
      this.waiting.delete(id);
      log.warn('Billing', `purchase ${id} failed`, error);
      return 'offline';
    }
  }

  onPurchase(handler: (p: OwnedPurchase) => void): void {
    this.handlers.push(handler);
  }

  async consume(token: string): Promise<boolean> {
    try {
      return (await PlayBilling.consume({ token })).ok;
    } catch {
      return false;
    }
  }

  async restore(): Promise<number> {
    try {
      return (await PlayBilling.queryPurchases()).count;
    } catch {
      return 0;
    }
  }
}

// ─── The test store ─────────────────────────────────────────────────────────────────────────────────────────────────

/** How the test store's purchase sheet answers (the tester picks, so every outcome can be tried). */
export interface TestStorePresenter {
  testPurchase(id: string, price: string): Promise<PurchaseOutcome>;
}

const TEST_PENDING_KEY = 'nightexpress.teststore.pending';
/** A test "pending" payment clears this long after it was made, if the game is running (or at the next launch). */
const TEST_PENDING_SECONDS = 8;

/**
 * The test store (§6): the same flow with fake purchases, for the web, the Artifact and the test builds. Prices are
 * the config's US prices, labelled as such. A pending purchase is kept in localStorage and clears after a few seconds
 * or at the next launch, which tests "a purchase that finishes after the app was closed".
 */
export class TestStore implements BillingStore {
  readonly kind = 'test';
  private handlers: ((p: OwnedPurchase) => void)[] = [];
  private held: OwnedPurchase[] = [];
  private serial = 0;

  constructor(private readonly presenter: TestStorePresenter, private readonly prices: Record<string, number>) {
    for (const p of this.readPending()) {
      // Cleared while the app was closed.
      this.held.push({ ...p, state: 'purchased' });
    }
    this.writePending([]);
  }

  async products(ids: string[]): Promise<StoreProduct[]> {
    return ids.filter((id) => this.prices[id] !== undefined).map((id) => ({ id, price: `$${this.prices[id].toFixed(2)}`, micros: Math.round(this.prices[id] * 1e6), currency: 'USD' }));
  }

  async buy(id: string): Promise<PurchaseOutcome> {
    const price = `$${(this.prices[id] ?? 0).toFixed(2)}`;
    const outcome = await this.presenter.testPurchase(id, price);
    if (outcome !== 'purchased' && outcome !== 'pending') return outcome;
    const p: OwnedPurchase = { id, token: `test-${Date.now()}-${++this.serial}`, orderId: `TEST.${this.serial}`, state: outcome };
    if (outcome === 'pending') {
      this.writePending([...this.readPending(), p]);
      this.emit(p);
      window.setTimeout(() => {
        const still = this.readPending();
        if (!still.some((q) => q.token === p.token)) return;
        this.writePending(still.filter((q) => q.token !== p.token));
        this.held.push({ ...p, state: 'purchased' });
        this.emit({ ...p, state: 'purchased' });
      }, TEST_PENDING_SECONDS * 1000);
      return 'pending';
    }
    this.held.push(p);
    this.emit(p);
    return 'purchased';
  }

  onPurchase(handler: (p: OwnedPurchase) => void): void {
    this.handlers.push(handler);
  }

  async consume(token: string): Promise<boolean> {
    this.held = this.held.filter((p) => p.token !== token);
    return true;
  }

  async restore(): Promise<number> {
    const held = [...this.held];
    for (const p of held) this.emit(p);
    return held.length;
  }

  private emit(p: OwnedPurchase): void {
    for (const h of this.handlers) h(p);
  }

  private readPending(): OwnedPurchase[] {
    try {
      const raw = localStorage.getItem(TEST_PENDING_KEY);
      const list = raw ? (JSON.parse(raw) as OwnedPurchase[]) : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  private writePending(list: OwnedPurchase[]): void {
    try {
      localStorage.setItem(TEST_PENDING_KEY, JSON.stringify(list));
    } catch {
      // Private mode: a pending test purchase simply clears in this session only.
    }
  }
}

/** No store (the test store switched off in a build without Play Billing): packs say so instead of failing. */
export class NoStore implements BillingStore {
  readonly kind = 'none';
  async products(): Promise<StoreProduct[]> { return []; }
  async buy(): Promise<PurchaseOutcome> { return 'offline'; }
  onPurchase(): void { /* nothing is ever bought */ }
  async consume(): Promise<boolean> { return false; }
  async restore(): Promise<number> { return 0; }
}

const TEST_STORE_KEY = 'nightexpress.teststore';

/** The Debug sheet's switch: whether a build without Play Billing uses the test store (on unless switched off). */
export function testStoreOn(): boolean {
  try {
    return localStorage.getItem(TEST_STORE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setTestStore(on: boolean): void {
  try {
    localStorage.setItem(TEST_STORE_KEY, on ? 'on' : 'off');
  } catch {
    // The choice lasts this session only.
  }
}

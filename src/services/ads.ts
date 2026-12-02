import { log } from '../core/log';

export type AdResult = 'completed' | 'skipped' | 'notAvailable' | 'failed';

/** One paid impression as the ad network reports it (MAX's revenue callback): revenue in USD. */
export interface AdImpression {
  network: string;
  revenue: number;
  format: string;
  placement: string;
  adUnit?: string;
  precision?: string;
}

/**
 * Raw ad playback. It only shows ads; it never decides when. Every "when" rule (Departing only, not before
 * minute 10, spacing, never mid-task) lives in AdPolicy, and gameplay must go through AdPolicy.
 */
export interface AdService {
  /** A real ad network (MAX in the Android app), or the mock with `?ads=mock`; forced ads only ever use a real one. */
  readonly real: boolean;
  /** The network's name for analytics (`max`; `test` for the mock, never sent from a real build). */
  readonly network: string;
  readonly isShowing: boolean;
  /** Called with every paid impression (the game sends it to GameAnalytics). */
  onImpression: ((impression: AdImpression) => void) | null;
  isRewardedReady(placement: string): boolean;
  isInterstitialReady(placement: string): boolean;
  showRewarded(placement: string): Promise<AdResult>;
  showInterstitial(placement: string): Promise<AdResult>;
}

/** Draws the fake ad. Implemented by the UI so the service stays free of DOM code. */
export interface MockAdPresenter {
  present(kind: 'rewarded' | 'interstitial', placement: string, seconds: number): Promise<'completed' | 'skipped'>;
}

export class MockAdService implements AdService {
  simulateNoFill = false;
  /** The mock stands in for a real network only when asked to (`?ads=mock`), for testing the forced-ad flow. */
  readonly real = typeof location !== 'undefined' && new URLSearchParams(location.search).get('ads') === 'mock';
  readonly network = 'test';
  onImpression: ((impression: AdImpression) => void) | null = null;
  private showing = false;

  constructor(
    private readonly presenter: MockAdPresenter,
    private readonly rewardedSeconds: number,
    private readonly interstitialSeconds: number,
  ) {}

  get isShowing(): boolean {
    return this.showing;
  }

  isRewardedReady(): boolean {
    return !this.showing && !this.simulateNoFill;
  }

  isInterstitialReady(): boolean {
    return !this.showing && !this.simulateNoFill;
  }

  showRewarded(placement: string): Promise<AdResult> {
    return this.show('rewarded', placement, this.rewardedSeconds);
  }

  showInterstitial(placement: string): Promise<AdResult> {
    return this.show('interstitial', placement, this.interstitialSeconds);
  }

  private async show(kind: 'rewarded' | 'interstitial', placement: string, seconds: number): Promise<AdResult> {
    if (this.showing) {
      log.warn('Ads', `"${placement}" requested while another ad is showing.`);
      return 'failed';
    }
    if (this.simulateNoFill) return 'notAvailable';
    this.showing = true;
    try {
      // The test ad reports an impression like a real one (no revenue), so the analytics path can be checked anywhere.
      this.onImpression?.({ network: 'test', revenue: 0, format: kind, placement, precision: 'test' });
      const outcome = await this.presenter.present(kind, placement, seconds);
      return outcome;
    } catch (error) {
      log.error('Ads', `Mock ad "${placement}" failed`, error);
      return 'failed';
    } finally {
      this.showing = false;
    }
  }
}

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { log } from '../core/log';
import type { AdImpression, AdResult, AdService } from './ads';

/**
 * AppLovin MAX through the app's own native plugin (android/…/MaxAdsPlugin.java). Session 46: the forced
 * interstitial. "Ads and tracking": rewarded ads, the consent form, the MAX debugger, and the revenue of every
 * impression, which the plugin sends to Adjust itself and to the game here (the game sends it to GameAnalytics).
 * Readiness arrives as events from the plugin, because the game asks synchronously (the rules have already decided).
 */
export interface MaxStatus {
  configured: boolean;
  initialized: boolean;
  ready: boolean;
  rewardedReady?: boolean;
  interstitialUnit?: boolean;
  rewardedUnit?: boolean;
  consentFlow?: boolean;
  geography?: string;
  testMode?: boolean;
  testDevices?: number;
  sdkVersion?: string;
  consentSet?: boolean;
  consent?: boolean;
  debugGdpr?: boolean;
}

type ShowResult = Promise<{ result: 'completed' | 'skipped' | 'failed' | 'notAvailable' }>;

interface MaxAdsNative {
  status(): Promise<MaxStatus>;
  showInterstitial(options: { placement: string }): ShowResult;
  showRewarded(options: { placement: string }): ShowResult;
  showPrivacy(): Promise<{ shown: boolean; error?: string }>;
  showDebugger(): Promise<void>;
  setDebugConsentRegion(options: { on: boolean }): Promise<void>;
  addListener(event: 'interstitialReady' | 'rewardedReady', handler: (data: { ready: boolean }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'adRevenue', handler: (data: AdImpression) => void): Promise<PluginListenerHandle>;
}

const MaxAds = registerPlugin<MaxAdsNative>('MaxAds');

/** True in the Android app, where the plugin is built in; the web build and iOS keep the mock. */
export function maxAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('MaxAds');
}

export class MaxAdService implements AdService {
  /** Real ads: forced ads may show them (Monetization.forcedAds) and reward spots use them. */
  readonly real = true;
  readonly network = 'max';
  private interstitialReady = false;
  private rewardedReady = false;
  private showing = false;
  /** The last status the plugin reported (the Debug sheet). */
  status: MaxStatus | null = null;
  onImpression: ((impression: AdImpression) => void) | null = null;

  constructor() {
    void MaxAds.addListener('interstitialReady', ({ ready }) => {
      this.interstitialReady = ready;
    });
    void MaxAds.addListener('rewardedReady', ({ ready }) => {
      this.rewardedReady = ready;
    });
    void MaxAds.addListener('adRevenue', (impression) => {
      try {
        this.onImpression?.(impression);
      } catch (error) {
        log.warn('Ads', 'Impression not recorded', error);
      }
    });
    void this.refreshStatus().then((s) => {
      if (s) log.info('Ads', `MAX ${s.configured ? (s.initialized ? 'initialised' : 'starting') : 'not configured (no ad unit)'}`);
    });
  }

  async refreshStatus(): Promise<MaxStatus | null> {
    try {
      const s = await MaxAds.status();
      this.status = s;
      this.interstitialReady = this.interstitialReady || s.ready;
      this.rewardedReady = this.rewardedReady || !!s.rewardedReady;
      return s;
    } catch (error) {
      log.warn('Ads', 'MAX status failed', error);
      return null;
    }
  }

  get isShowing(): boolean {
    return this.showing;
  }

  isRewardedReady(): boolean {
    return this.rewardedReady && !this.showing;
  }

  isInterstitialReady(): boolean {
    return this.interstitialReady && !this.showing;
  }

  showRewarded(placement: string): Promise<AdResult> {
    this.rewardedReady = false;
    return this.show(() => MaxAds.showRewarded({ placement }), placement);
  }

  showInterstitial(placement: string): Promise<AdResult> {
    this.interstitialReady = false;
    return this.show(() => MaxAds.showInterstitial({ placement }), placement);
  }

  private async show(call: () => ShowResult, placement: string): Promise<AdResult> {
    if (this.showing) return 'failed';
    this.showing = true;
    try {
      const { result } = await call();
      return result;
    } catch (error) {
      log.warn('Ads', `MAX ad "${placement}" failed`, error);
      return 'failed';
    } finally {
      this.showing = false;
    }
  }

  /** Settings → Privacy: the consent form again, where the region has one. False when there is none to show. */
  async showPrivacy(): Promise<boolean> {
    try {
      const { shown } = await MaxAds.showPrivacy();
      return shown;
    } catch {
      return false;
    }
  }

  showDebugger(): void {
    void MaxAds.showDebugger().catch(() => undefined);
  }

  setDebugConsentRegion(on: boolean): void {
    void MaxAds.setDebugConsentRegion({ on }).catch(() => undefined);
  }
}

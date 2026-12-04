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
  /** The game's own consent card is in use (no AdMob id for Google's form). */
  ownConsent?: boolean;
  /** Its answer: 'granted', 'denied', or '' (never asked). */
  choice?: string;
  waitingForConsent?: boolean;
}

/** What the plugin says about consent at start-up. */
export interface ConsentState {
  /** none: no ads in this build; ump: MAX's own flow with Google's form; own: the game's card. */
  mode: 'none' | 'ump' | 'own';
  /** The card must ask now: MAX waits for the answer. */
  needed: boolean;
  /** The player looks to be where the GDPR applies (EEA, UK, Switzerland). */
  region: boolean;
  choice: string;
}

type ShowResult = Promise<{ result: 'completed' | 'skipped' | 'failed' | 'notAvailable' }>;

interface MaxAdsNative {
  status(): Promise<MaxStatus>;
  showInterstitial(options: { placement: string }): ShowResult;
  showRewarded(options: { placement: string }): ShowResult;
  showPrivacy(): Promise<{ shown: boolean; error?: string }>;
  consentState(): Promise<ConsentState>;
  setConsent(options: { granted: boolean }): Promise<void>;
  openUrl(options: { url: string }): Promise<{ opened: boolean }>;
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

  /** Start-up: what the consent card has to do (null when the plugin cannot say: the card is not shown). */
  async consentState(): Promise<ConsentState | null> {
    try {
      return await MaxAds.consentState();
    } catch (error) {
      log.warn('Ads', 'Consent state unknown', error);
      return null;
    }
  }

  /** The player's answer on the card: MAX starts with it (if it was waiting) and Adjust's sharing follows it. */
  async setConsent(granted: boolean): Promise<void> {
    try {
      await MaxAds.setConsent({ granted });
    } catch (error) {
      log.warn('Ads', 'Consent not stored', error);
    }
    void this.refreshStatus();
  }

  /** A web page in the phone's browser (the app's web view opens no windows of its own). */
  async openUrl(url: string): Promise<boolean> {
    try {
      return (await MaxAds.openUrl({ url })).opened;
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

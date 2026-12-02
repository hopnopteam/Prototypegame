package com.hopnop.nightexpress;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.adjust.sdk.Adjust;
import com.adjust.sdk.AdjustAdRevenue;
import com.applovin.mediation.MaxAd;
import com.applovin.mediation.MaxAdFormat;
import com.applovin.mediation.MaxAdListener;
import com.applovin.mediation.MaxAdRevenueListener;
import com.applovin.mediation.MaxError;
import com.applovin.mediation.MaxReward;
import com.applovin.mediation.MaxRewardedAdListener;
import com.applovin.mediation.ads.MaxInterstitialAd;
import com.applovin.mediation.ads.MaxRewardedAd;
import com.applovin.sdk.AppLovinMediationProvider;
import com.applovin.sdk.AppLovinPrivacySettings;
import com.applovin.sdk.AppLovinSdk;
import com.applovin.sdk.AppLovinSdkConfiguration;
import com.applovin.sdk.AppLovinSdkInitializationConfiguration;
import com.applovin.sdk.AppLovinSdkSettings;
import com.applovin.sdk.AppLovinTermsAndPrivacyPolicyFlowSettings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;

/**
 * AppLovin MAX for the game. Session 46: the forced interstitial. "Ads and tracking": rewarded ads, consent, the
 * revenue of every impression to the game (GameAnalytics) as well as to Adjust, test devices and the MAX debugger.
 *
 * The game decides when (AdPolicy for forced ads, the reward spots' caps for rewarded); this only loads and shows.
 * Ads load as soon as MAX is ready (behind the loading screen) and the next one right after one closes (while the
 * game is still paused), so a load never lands in the middle of play; a failed load retries after 2, 4, 8 … 64 s.
 *
 * Everything comes from the build (android/app/build.gradle): the SDK key, the interstitial and rewarded ad units,
 * the test devices, the privacy policy and the AdMob app id the consent flow needs. With no SDK key, or in the god
 * and preview builds, nothing starts and the game has no ads.
 *
 * Consent: MAX's own Terms and Privacy Policy flow, which runs Google's UMP form in the regions that need it (the
 * EEA, the UK, Switzerland and the others Google lists) once, before the first ad request; refusals still get ads,
 * non-personalised. It is on only when the privacy policy URL and the AdMob app id are both set.
 *
 * JavaScript side: src/services/maxAds.ts. Events: "interstitialReady" { ready }, "rewardedReady" { ready },
 * "adRevenue" { network, revenue, format, placement, adUnit, precision }. Methods: status(), showInterstitial,
 * showRewarded ({ placement } → { result: completed | skipped | failed | notAvailable }), showPrivacy(),
 * showDebugger(), setDebugConsentRegion({ on }).
 */
@CapacitorPlugin(name = "MaxAds")
public class MaxAdsPlugin extends Plugin {
    private static final String TAG = "NightExpressAds";
    /** Retry a failed load after 2, 4, 8 … seconds, at most this long. */
    private static final long MAX_RETRY_MS = 64_000;
    /** Some networks report the reward a moment after the ad closes: wait this long before calling it closed early. */
    private static final long REWARD_GRACE_MS = 500;
    private static final String PREFS = "nightexpress.ads";
    private static final String PREF_DEBUG_GDPR = "debugGdpr";

    private final Handler main = new Handler(Looper.getMainLooper());
    private MaxInterstitialAd interstitial;
    private MaxRewardedAd rewarded;
    private boolean initialized = false;
    private int interstitialRetry = 0;
    private int rewardedRetry = 0;
    /** The game's pending show calls, answered when the ad closes or fails to display. */
    private PluginCall interstitialCall;
    private PluginCall rewardedCall;
    private boolean rewardEarned = false;
    private String geography = "unknown";
    private boolean testMode = false;

    private static boolean configured() {
        return BuildConfig.MAX_ENABLED && !BuildConfig.MAX_SDK_KEY.isEmpty()
            && (!BuildConfig.MAX_INTERSTITIAL_ID.isEmpty() || !BuildConfig.MAX_REWARDED_ID.isEmpty());
    }

    private static boolean consentConfigured() {
        return !BuildConfig.PRIVACY_POLICY_URL.isEmpty() && !BuildConfig.ADMOB_APP_ID.isEmpty();
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    @Override
    public void load() {
        if (!configured()) {
            Log.i(TAG, "MAX off in this build (no SDK key or ad unit)");
            return;
        }
        try {
            AppLovinSdk sdk = AppLovinSdk.getInstance(getContext());
            AppLovinSdkSettings settings = sdk.getSettings();
            settings.setVerboseLogging(BuildConfig.MAX_VERBOSE);
            settings.setCreativeDebuggerEnabled(false);
            if (consentConfigured()) {
                AppLovinTermsAndPrivacyPolicyFlowSettings flow = settings.getTermsAndPrivacyPolicyFlowSettings();
                flow.setEnabled(true);
                flow.setPrivacyPolicyUri(Uri.parse(BuildConfig.PRIVACY_POLICY_URL));
                if (!BuildConfig.TERMS_URL.isEmpty()) flow.setTermsOfServiceUri(Uri.parse(BuildConfig.TERMS_URL));
                // Test builds only: the Debug sheet can pretend the phone is in the EU, to see the form from anywhere.
                if (!BuildConfig.STORE && prefs().getBoolean(PREF_DEBUG_GDPR, false)) {
                    flow.setDebugUserGeography(AppLovinSdkConfiguration.ConsentFlowUserGeography.GDPR);
                }
            }
            List<String> units = new ArrayList<>();
            if (!BuildConfig.MAX_INTERSTITIAL_ID.isEmpty()) units.add(BuildConfig.MAX_INTERSTITIAL_ID);
            if (!BuildConfig.MAX_REWARDED_ID.isEmpty()) units.add(BuildConfig.MAX_REWARDED_ID);
            AppLovinSdkInitializationConfiguration.Builder builder = AppLovinSdkInitializationConfiguration
                .builder(BuildConfig.MAX_SDK_KEY)
                .setMediationProvider(AppLovinMediationProvider.MAX)
                .setAdUnitIds(units);
            List<String> devices = testDevices();
            if (!devices.isEmpty()) builder.setTestDeviceAdvertisingIds(devices);
            sdk.initialize(builder.build(), sdkConfig -> main.post(() -> onSdkReady(sdkConfig)));
        } catch (Throwable error) {
            Log.e(TAG, "MAX did not start", error);
        }
    }

    /** The phones that see test ads (BuildConfig.MAX_TEST_DEVICES, advertising ids separated by commas). */
    private static List<String> testDevices() {
        List<String> out = new ArrayList<>();
        for (String id : BuildConfig.MAX_TEST_DEVICES.split(",")) {
            String trimmed = id.trim();
            if (!trimmed.isEmpty()) out.add(trimmed);
        }
        return out;
    }

    private void onSdkReady(AppLovinSdkConfiguration config) {
        if (initialized) return;
        initialized = true;
        try {
            AppLovinSdkConfiguration.ConsentFlowUserGeography geo = config.getConsentFlowUserGeography();
            geography = geo == AppLovinSdkConfiguration.ConsentFlowUserGeography.GDPR ? "gdpr"
                : geo == AppLovinSdkConfiguration.ConsentFlowUserGeography.OTHER ? "other" : "unknown";
            testMode = config.isTestModeEnabled();
        } catch (Throwable ignored) {
            // Older SDKs: geography stays unknown.
        }
        Log.i(TAG, "MAX initialised, SDK " + AppLovinSdk.VERSION + ", region " + geography + (testMode ? ", test mode" : ""));
        if (!BuildConfig.MAX_INTERSTITIAL_ID.isEmpty()) {
            interstitial = new MaxInterstitialAd(BuildConfig.MAX_INTERSTITIAL_ID, getContext());
            interstitial.setListener(interstitialListener);
            interstitial.setRevenueListener(revenueListener);
            interstitial.loadAd();
        }
        if (!BuildConfig.MAX_REWARDED_ID.isEmpty()) {
            rewarded = MaxRewardedAd.getInstance(BuildConfig.MAX_REWARDED_ID, getContext());
            rewarded.setListener(rewardedListener);
            rewarded.setRevenueListener(revenueListener);
            rewarded.loadAd();
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("configured", configured());
        result.put("initialized", initialized);
        result.put("ready", interstitial != null && interstitial.isReady());
        result.put("rewardedReady", rewarded != null && rewarded.isReady());
        result.put("interstitialUnit", !BuildConfig.MAX_INTERSTITIAL_ID.isEmpty());
        result.put("rewardedUnit", !BuildConfig.MAX_REWARDED_ID.isEmpty());
        result.put("consentFlow", consentConfigured());
        result.put("geography", geography);
        result.put("testMode", testMode);
        result.put("testDevices", testDevices().size());
        result.put("sdkVersion", AppLovinSdk.VERSION);
        boolean consentSet = false;
        boolean consent = false;
        try {
            consentSet = AppLovinPrivacySettings.isUserConsentSet(getContext());
            consent = AppLovinPrivacySettings.hasUserConsent(getContext());
        } catch (Throwable ignored) {
            // Before MAX starts: unknown.
        }
        result.put("consentSet", consentSet);
        result.put("consent", consent);
        result.put("debugGdpr", prefs().getBoolean(PREF_DEBUG_GDPR, false));
        call.resolve(result);
    }

    @PluginMethod
    public void showInterstitial(PluginCall call) {
        String placement = call.getString("placement", "departure");
        main.post(() -> {
            if (interstitial == null || !interstitial.isReady() || getActivity() == null) {
                answer(call, "notAvailable");
                return;
            }
            if (interstitialCall != null || rewardedCall != null) {
                answer(call, "failed");
                return;
            }
            interstitialCall = call;
            interstitial.showAd(placement, getActivity());
        });
    }

    @PluginMethod
    public void showRewarded(PluginCall call) {
        String placement = call.getString("placement", "reward");
        main.post(() -> {
            if (rewarded == null || !rewarded.isReady() || getActivity() == null) {
                answer(call, "notAvailable");
                return;
            }
            if (interstitialCall != null || rewardedCall != null) {
                answer(call, "failed");
                return;
            }
            rewardedCall = call;
            rewardEarned = false;
            rewarded.showAd(placement, getActivity());
        });
    }

    /** Settings → Privacy: the consent form again, where the region has one (UMP's privacy options). */
    @PluginMethod
    public void showPrivacy(PluginCall call) {
        main.post(() -> {
            JSObject result = new JSObject();
            try {
                AppLovinSdk sdk = AppLovinSdk.getInstance(getContext());
                if (!initialized || !consentConfigured() || !sdk.getCmpService().hasSupportedCmp() || getActivity() == null) {
                    result.put("shown", false);
                    call.resolve(result);
                    return;
                }
                sdk.getCmpService().showCmpForExistingUser(getActivity(), error -> {
                    result.put("shown", error == null);
                    if (error != null) result.put("error", error.getMessage());
                    call.resolve(result);
                });
            } catch (Throwable error) {
                result.put("shown", false);
                result.put("error", String.valueOf(error.getMessage()));
                call.resolve(result);
            }
        });
    }

    /** Debug sheet: MAX's mediation debugger (the phone's advertising id, test mode, each network's status). */
    @PluginMethod
    public void showDebugger(PluginCall call) {
        main.post(() -> {
            try {
                if (configured()) AppLovinSdk.getInstance(getContext()).showMediationDebugger();
            } catch (Throwable error) {
                Log.w(TAG, "Mediation debugger did not open", error);
            }
            call.resolve();
        });
    }

    /** Debug sheet (test builds): pretend the phone is in the EU at the next launch, to see the consent form. */
    @PluginMethod
    public void setDebugConsentRegion(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        prefs().edit().putBoolean(PREF_DEBUG_GDPR, on && !BuildConfig.STORE).apply();
        call.resolve();
    }

    private void answer(PluginCall call, String outcome) {
        JSObject result = new JSObject();
        result.put("result", outcome);
        call.resolve(result);
    }

    private void finishInterstitial(String outcome) {
        PluginCall call = interstitialCall;
        interstitialCall = null;
        if (call != null) answer(call, outcome);
    }

    private void finishRewarded(String outcome) {
        PluginCall call = rewardedCall;
        rewardedCall = null;
        if (call != null) answer(call, outcome);
    }

    private void announce(String event, boolean ready) {
        JSObject data = new JSObject();
        data.put("ready", ready);
        notifyListeners(event, data);
    }

    private long retryDelay(int attempt) {
        return Math.min(MAX_RETRY_MS, (long) Math.pow(2, attempt) * 1000);
    }

    private final MaxAdListener interstitialListener = new MaxAdListener() {
        @Override
        public void onAdLoaded(MaxAd ad) {
            interstitialRetry = 0;
            announce("interstitialReady", true);
        }

        @Override
        public void onAdLoadFailed(String adUnitId, MaxError error) {
            announce("interstitialReady", false);
            interstitialRetry = Math.min(interstitialRetry + 1, 6);
            long delay = retryDelay(interstitialRetry);
            Log.w(TAG, "Interstitial did not load (" + error.getCode() + " " + error.getMessage() + "), retrying in " + delay + " ms");
            main.postDelayed(() -> { if (interstitial != null) interstitial.loadAd(); }, delay);
        }

        @Override
        public void onAdDisplayed(MaxAd ad) {
            announce("interstitialReady", false);
        }

        @Override
        public void onAdHidden(MaxAd ad) {
            finishInterstitial("completed");
            announce("interstitialReady", false);
            if (interstitial != null) interstitial.loadAd();
        }

        @Override
        public void onAdClicked(MaxAd ad) {}

        @Override
        public void onAdDisplayFailed(MaxAd ad, MaxError error) {
            Log.w(TAG, "Interstitial did not display (" + error.getCode() + " " + error.getMessage() + ")");
            finishInterstitial("failed");
            announce("interstitialReady", false);
            if (interstitial != null) interstitial.loadAd();
        }
    };

    private final MaxRewardedAdListener rewardedListener = new MaxRewardedAdListener() {
        @Override
        public void onUserRewarded(MaxAd ad, MaxReward reward) {
            rewardEarned = true;
        }

        @Override
        public void onAdLoaded(MaxAd ad) {
            rewardedRetry = 0;
            announce("rewardedReady", true);
        }

        @Override
        public void onAdLoadFailed(String adUnitId, MaxError error) {
            announce("rewardedReady", false);
            rewardedRetry = Math.min(rewardedRetry + 1, 6);
            long delay = retryDelay(rewardedRetry);
            Log.w(TAG, "Rewarded did not load (" + error.getCode() + " " + error.getMessage() + "), retrying in " + delay + " ms");
            main.postDelayed(() -> { if (rewarded != null) rewarded.loadAd(); }, delay);
        }

        @Override
        public void onAdDisplayed(MaxAd ad) {
            announce("rewardedReady", false);
        }

        @Override
        public void onAdHidden(MaxAd ad) {
            // The reward is given only on the network's reward callback; some report it just after the ad closes.
            main.postDelayed(() -> finishRewarded(rewardEarned ? "completed" : "skipped"), REWARD_GRACE_MS);
            announce("rewardedReady", false);
            if (rewarded != null) rewarded.loadAd();
        }

        @Override
        public void onAdClicked(MaxAd ad) {}

        @Override
        public void onAdDisplayFailed(MaxAd ad, MaxError error) {
            Log.w(TAG, "Rewarded did not display (" + error.getCode() + " " + error.getMessage() + ")");
            finishRewarded("failed");
            announce("rewardedReady", false);
            if (rewarded != null) rewarded.loadAd();
        }
    };

    /**
     * Every paid impression: to Adjust as ad revenue (its MAX source, revenue in USD) and to the game, which sends it
     * to GameAnalytics with the real network, the ad type and the placement.
     */
    private final MaxAdRevenueListener revenueListener = ad -> {
        double value = ad.getRevenue();
        String network = ad.getNetworkName();
        String format = ad.getFormat() == MaxAdFormat.REWARDED ? "rewarded" : ad.getFormat() == MaxAdFormat.INTERSTITIAL ? "interstitial" : String.valueOf(ad.getFormat().getLabel()).toLowerCase();
        try {
            AdjustAdRevenue revenue = new AdjustAdRevenue("applovin_max_sdk");
            revenue.setRevenue(value, "USD");
            revenue.setAdRevenueNetwork(network);
            revenue.setAdRevenueUnit(ad.getAdUnitId());
            revenue.setAdRevenuePlacement(ad.getPlacement());
            Adjust.trackAdRevenue(revenue);
        } catch (Throwable error) {
            Log.e(TAG, "Ad revenue not sent to Adjust", error);
        }
        JSObject data = new JSObject();
        data.put("network", network == null ? "unknown" : network);
        data.put("revenue", value);
        data.put("format", format);
        data.put("placement", ad.getPlacement() == null ? "" : ad.getPlacement());
        data.put("adUnit", ad.getAdUnitId());
        data.put("precision", ad.getRevenuePrecision() == null ? "" : ad.getRevenuePrecision());
        notifyListeners("adRevenue", data, true);
    };
}

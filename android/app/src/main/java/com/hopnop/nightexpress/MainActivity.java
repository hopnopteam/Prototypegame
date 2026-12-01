package com.hopnop.nightexpress;

import android.os.Build;
import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

/**
 * Night Express on Android: the Capacitor web view, full screen and in portrait (see AndroidManifest.xml).
 * The screen stays on while the game is open, the system bars hide (a swipe brings them back for a moment),
 * and the display is asked for 60 Hz: the game paces itself at 60 fps, and a 90/120 Hz panel otherwise
 * spends battery and heat redrawing frames that never change.
 */
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The game's own native plugins are registered before the bridge starts (session 46: MAX interstitials).
        registerPlugin(MaxAdsPlugin.class);
        // Gems v2: Google Play Billing for the gem packs.
        registerPlugin(PlayBillingPlugin.class);
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WindowManager.LayoutParams attributes = getWindow().getAttributes();
        attributes.preferredRefreshRate = 60f;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            attributes.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        getWindow().setAttributes(attributes);
        immersive();
        // Owner (1 Dec: "when we come back to the game it's showing a different screen… big errors"): while the app sits
        // in the background Android may reclaim the web view's renderer for memory. Capacitor leaves that unhandled, and an
        // unhandled lost renderer takes the whole app down with it, so coming back meant a crash and a cold start. Now the
        // activity is rebuilt quietly instead: the game loads again from the save written as it went to the background.
        if (getBridge() != null) {
            getBridge().addWebViewListener(new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                    runOnUiThread(() -> recreate());
                    return true;
                }
            });
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) immersive();
    }

    private void immersive() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.hide(WindowInsetsCompat.Type.systemBars());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
}

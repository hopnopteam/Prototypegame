package com.hopnop.nightexpress;

import android.util.Log;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONException;

/**
 * Google Play Billing for the gem packs (gems v2, §6). Billing Library 7.1.1, one-time consumable products
 * ("gems_200" … "gems_20000", created in the Play Console).
 *
 * This side only talks to Play; the game decides what a purchase is worth and delivers it exactly once
 * (src/gameplay/Purchases.ts keeps every delivered purchase token in the save, then asks for the purchase to be
 * consumed; a purchase consumed before delivery could be lost, one delivered but not consumed is simply consumed
 * at the next launch). Every purchase Play reports, now or later (a pending payment that clears, a purchase made
 * while the app was closed, one never consumed), reaches the game as a "purchase" event.
 *
 * Methods: connect() → { ready }; products({ ids }) → { products: [{ id, price, micros, currency, title }] };
 * purchase({ id }) → { launched } (the outcome comes as an event); consume({ token }) → { ok };
 * queryPurchases() → { count } (each one also as a "purchase" event).
 * Events: "purchase" { id, token, orderId, state: purchased | pending }; "purchaseResult" { id, result:
 * cancelled | failed | offline | alreadyOwned, code }.
 */
@CapacitorPlugin(name = "PlayBilling")
public class PlayBillingPlugin extends Plugin implements PurchasesUpdatedListener {
    private static final String TAG = "NightExpressBilling";

    private BillingClient client;
    private final Map<String, ProductDetails> details = new HashMap<>();
    /** The product the player is buying now (Play's result does not name it when the flow is cancelled). */
    private String buying = null;

    @Override
    public void load() {
        client = BillingClient.newBuilder(getContext())
            .setListener(this)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .build();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        // A payment that cleared while the app was away arrives here.
        if (client != null && client.isReady()) query(null);
    }

    private void withConnection(Runnable then, PluginCall call) {
        if (client.isReady()) {
            then.run();
            return;
        }
        client.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult result) {
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) then.run();
                else if (call != null) call.reject("billing unavailable: " + result.getResponseCode() + " " + result.getDebugMessage());
            }

            @Override
            public void onBillingServiceDisconnected() {
                Log.i(TAG, "billing service disconnected; the next call reconnects");
            }
        });
    }

    @PluginMethod
    public void connect(PluginCall call) {
        withConnection(() -> {
            JSObject out = new JSObject();
            out.put("ready", true);
            call.resolve(out);
        }, call);
    }

    @PluginMethod
    public void products(PluginCall call) {
        JSArray ids = call.getArray("ids");
        List<QueryProductDetailsParams.Product> list = new ArrayList<>();
        try {
            for (int i = 0; i < ids.length(); i++) {
                list.add(QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(ids.getString(i))
                    .setProductType(BillingClient.ProductType.INAPP)
                    .build());
            }
        } catch (JSONException e) {
            call.reject("bad ids");
            return;
        }
        withConnection(() -> client.queryProductDetailsAsync(
            QueryProductDetailsParams.newBuilder().setProductList(list).build(),
            (result, found) -> {
                JSArray out = new JSArray();
                if (found != null) {
                    for (ProductDetails pd : found) {
                        ProductDetails.OneTimePurchaseOfferDetails offer = pd.getOneTimePurchaseOfferDetails();
                        if (offer == null) continue;
                        details.put(pd.getProductId(), pd);
                        JSObject p = new JSObject();
                        p.put("id", pd.getProductId());
                        p.put("price", offer.getFormattedPrice());
                        p.put("micros", offer.getPriceAmountMicros());
                        p.put("currency", offer.getPriceCurrencyCode());
                        p.put("title", pd.getName());
                        out.put(p);
                    }
                }
                JSObject response = new JSObject();
                response.put("products", out);
                response.put("code", result.getResponseCode());
                call.resolve(response);
            }), call);
    }

    @PluginMethod
    public void purchase(PluginCall call) {
        String id = call.getString("id");
        ProductDetails pd = id == null ? null : details.get(id);
        if (pd == null) {
            call.reject("unknown product (ask products() first): " + id);
            return;
        }
        withConnection(() -> getActivity().runOnUiThread(() -> {
            buying = id;
            BillingFlowParams params = BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(Collections.singletonList(
                    BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(pd).build()))
                .build();
            BillingResult result = client.launchBillingFlow(getActivity(), params);
            JSObject out = new JSObject();
            out.put("launched", result.getResponseCode() == BillingClient.BillingResponseCode.OK);
            out.put("code", result.getResponseCode());
            call.resolve(out);
        }), call);
    }

    @PluginMethod
    public void consume(PluginCall call) {
        String token = call.getString("token");
        if (token == null) {
            call.reject("no token");
            return;
        }
        withConnection(() -> client.consumeAsync(
            ConsumeParams.newBuilder().setPurchaseToken(token).build(),
            (result, consumed) -> {
                JSObject out = new JSObject();
                out.put("ok", result.getResponseCode() == BillingClient.BillingResponseCode.OK);
                out.put("code", result.getResponseCode());
                call.resolve(out);
            }), call);
    }

    @PluginMethod
    public void queryPurchases(PluginCall call) {
        withConnection(() -> query(call), call);
    }

    private void query(PluginCall call) {
        client.queryPurchasesAsync(
            QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),
            (result, purchases) -> {
                int count = 0;
                if (purchases != null) for (Purchase p : purchases) { report(p); count++; }
                if (call != null) {
                    JSObject out = new JSObject();
                    out.put("count", count);
                    out.put("code", result.getResponseCode());
                    call.resolve(out);
                }
            });
    }

    /** Every purchase update from Play: bought, pending, cancelled or failed. */
    @Override
    public void onPurchasesUpdated(BillingResult result, List<Purchase> purchases) {
        int code = result.getResponseCode();
        if (code == BillingClient.BillingResponseCode.OK && purchases != null) {
            for (Purchase p : purchases) report(p);
            buying = null;
            return;
        }
        JSObject out = new JSObject();
        out.put("id", buying);
        out.put("code", code);
        String outcome;
        if (code == BillingClient.BillingResponseCode.USER_CANCELED) outcome = "cancelled";
        else if (code == BillingClient.BillingResponseCode.NETWORK_ERROR || code == BillingClient.BillingResponseCode.SERVICE_UNAVAILABLE || code == BillingClient.BillingResponseCode.SERVICE_DISCONNECTED) outcome = "offline";
        else if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) outcome = "alreadyOwned";
        else outcome = "failed";
        out.put("result", outcome);
        notifyListeners("purchaseResult", out);
        buying = null;
        // An earlier purchase never consumed blocks buying the same pack again: hand it over (and consume) now.
        if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) query(null);
    }

    private void report(Purchase p) {
        int state = p.getPurchaseState();
        if (state != Purchase.PurchaseState.PURCHASED && state != Purchase.PurchaseState.PENDING) return;
        for (String id : p.getProducts()) {
            JSObject out = new JSObject();
            out.put("id", id);
            out.put("token", p.getPurchaseToken());
            out.put("orderId", p.getOrderId());
            out.put("state", state == Purchase.PurchaseState.PURCHASED ? "purchased" : "pending");
            notifyListeners("purchase", out, true);
        }
    }
}

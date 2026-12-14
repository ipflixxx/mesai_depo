package com.mesai.app;

import android.app.Activity;
import android.content.ComponentCallbacks2;
import android.content.Context;
import android.content.res.Configuration;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.ResponseInfo;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;

import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "MesaiAds")
public class MesaiAdsPlugin extends Plugin {
    private static final String TAG = "MesaiAds";
    private static final String TEST_UNIT_PREFIX = "ca-app-pub-3940256099942544/";
    private static final long INTERSTITIAL_RETRY_COOLDOWN_MS = 15_000L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final List<PluginCall> pendingInitCalls = new ArrayList<>();

    private boolean isInitialized = false;
    private boolean isInitializing = false;
    private boolean isLoading = false;
    private boolean isShowing = false;
    private boolean isInForeground = false;
    private boolean memoryCallbackRegistered = false;
    private long lastInterstitialFailedAtMs = 0L;

    private InterstitialAd loadedInterstitial = null;
    private PluginCall pendingShowCall = null;
    private String activeAdUnitId = BuildConfig.ADMOB_INTERSTITIAL_AD_UNIT_ID;

    // Adaptive Banner state
    private FrameLayout bannerClipContainer = null;
    private AdView bannerView = null;
    private String activeBannerAdUnitId = BuildConfig.ADMOB_BANNER_AD_UNIT_ID;
    private boolean isBannerLoading = false;
    private boolean isBannerLoaded = false;
    private boolean bannerRequestedVisible = false;
    private boolean pendingBannerLoadAfterInit = false;
    private int loadedBannerWidthDp = 0;
    private int bannerAdWidthPx = 0;
    private int bannerAdHeightPx = 0;
    private float lastBannerHeightCss = 0f;

    private float lastXCss = 0f;
    private float lastYCss = 0f;
    private float lastWidthCss = 320f;
    private float lastViewportWidthCss = 360f;
    private float lastViewportTopSafeCss = 0f;
    private float lastViewportBottomSafeCss = 800f;

    private final ComponentCallbacks2 memoryCallbacks = new ComponentCallbacks2() {
        @Override
        public void onTrimMemory(int level) {
            mainHandler.post(() -> handleMemoryTrim(level));
        }

        @Override
        public void onConfigurationChanged(@NonNull Configuration newConfig) {
            // Bounds updates are handled through JS ResizeObserver / viewport sync
        }

        @Override
        public void onLowMemory() {
            mainHandler.post(() -> handleMemoryTrim(ComponentCallbacks2.TRIM_MEMORY_COMPLETE));
        }
    };

    private void handleMemoryTrim(int level) {
        if (!isInForeground && level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) {
            if (bannerView != null) {
                Log.d(TAG, "Trimming offscreen banner AdView (level=" + level + ")");
                destroyBannerInternal();
            }
        }
        if (level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND
                || level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL) {
            if (!isShowing && loadedInterstitial != null) {
                Log.d(TAG, "Releasing cached interstitial ad under memory pressure (level=" + level + ")");
                loadedInterstitial.setFullScreenContentCallback(null);
                loadedInterstitial = null;
            }
            if (level >= ComponentCallbacks2.TRIM_MEMORY_COMPLETE && !isInForeground) {
                destroyBannerInternal();
            }
        }
    }

    @Override
    public void load() {
        super.load();
        Context appContext = getContext() != null ? getContext().getApplicationContext() : null;
        if (appContext != null && !memoryCallbackRegistered) {
            appContext.registerComponentCallbacks(memoryCallbacks);
            memoryCallbackRegistered = true;
        }
        mainHandler.post(() -> isInForeground = true);
    }

    @Override
    protected void handleOnStart() {
        super.handleOnStart();
        mainHandler.post(() -> {
            isInForeground = true;
            applyBannerBounds();
        });
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        mainHandler.post(() -> {
            isInForeground = true;
            if (bannerView != null) {
                bannerView.resume();
            } else if (bannerRequestedVisible && isInitialized && !isBannerLoading) {
                loadOrShowBannerInternal();
            }
            applyBannerBounds();
            boolean retryCooldownElapsed =
                lastInterstitialFailedAtMs == 0L
                    || (SystemClock.elapsedRealtime() - lastInterstitialFailedAtMs) >= INTERSTITIAL_RETRY_COOLDOWN_MS;
            if (isInitialized && loadedInterstitial == null && !isLoading && !isShowing && retryCooldownElapsed) {
                loadInterstitialInternal(null);
            }
        });
    }

    @Override
    protected void handleOnPause() {
        mainHandler.post(() -> {
            isInForeground = false;
            if (bannerView != null) {
                bannerView.pause();
            }
            applyBannerBounds();
        });
        super.handleOnPause();
    }

    @Override
    protected void handleOnStop() {
        mainHandler.post(() -> {
            isInForeground = false;
            applyBannerBounds();
        });
        super.handleOnStop();
    }

    @Override
    protected void handleOnDestroy() {
        if (memoryCallbackRegistered && getContext() != null) {
            try {
                getContext().getApplicationContext().unregisterComponentCallbacks(memoryCallbacks);
            } catch (Exception ignored) {
                // Keep cleanup safe
            }
            memoryCallbackRegistered = false;
        }
        mainHandler.post(() -> {
            isInForeground = false;
            isLoading = false;
            isShowing = false;
            bannerRequestedVisible = false;
            pendingBannerLoadAfterInit = false;

            destroyBannerInternal();

            if (loadedInterstitial != null) {
                loadedInterstitial.setFullScreenContentCallback(null);
                loadedInterstitial = null;
            }

            if (pendingShowCall != null) {
                JSObject res = new JSObject();
                res.put("shown", false);
                res.put("reason", "activity_destroyed");
                pendingShowCall.resolve(res);
                pendingShowCall = null;
            }

            if (!pendingInitCalls.isEmpty()) {
                JSObject initRes = new JSObject();
                initRes.put("initialized", isInitialized);
                initRes.put("environment", BuildConfig.ADMOB_ENV);
                initRes.put("isTestMode", BuildConfig.ADMOB_IS_TEST_MODE);
                for (PluginCall pending : pendingInitCalls) {
                    pending.resolve(initRes);
                }
                pendingInitCalls.clear();
            }
        });
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getAdConfig(PluginCall call) {
        mainHandler.post(() -> call.resolve(buildStatusPayload()));
    }

    @PluginMethod
    public void openAdInspector(PluginCall call) {
        mainHandler.post(() -> {
            Activity activity = getActivity();
            if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
                JSObject res = new JSObject();
                res.put("opened", false);
                res.put("reason", "activity_unavailable");
                call.resolve(res);
                return;
            }
            ensureSdkInitialized(null);
            Context appContext = getContext() != null
                ? getContext().getApplicationContext()
                : activity.getApplicationContext();
            try {
                MobileAds.openAdInspector(appContext, adInspectorError ->
                    mainHandler.post(() -> {
                        JSObject res = new JSObject();
                        if (adInspectorError != null) {
                            Log.w(
                                TAG,
                                "AdInspector error: code="
                                    + adInspectorError.getCode()
                                    + " msg="
                                    + adInspectorError.getMessage()
                            );
                            res.put("opened", false);
                            res.put("errorCode", adInspectorError.getCode());
                            res.put(
                                "reason",
                                adInspectorError.getMessage() != null
                                    ? adInspectorError.getMessage()
                                    : "ad_inspector_error"
                            );
                        } else {
                            res.put("opened", true);
                        }
                        call.resolve(res);
                    })
                );
            } catch (Exception e) {
                Log.w(TAG, "AdInspector launch exception: " + e.getMessage());
                JSObject res = new JSObject();
                res.put("opened", false);
                res.put("reason", e.getMessage() != null ? e.getMessage() : "ad_inspector_exception");
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void initialize(PluginCall call) {
        final String requestedInterstitialId = call.getString("adUnitId");
        final String requestedBannerId = call.getString("bannerAdUnitId");

        mainHandler.post(() -> {
            activeAdUnitId = resolveSafeInterstitialAdUnitId(requestedInterstitialId);
            activeBannerAdUnitId = resolveSafeBannerAdUnitId(requestedBannerId);

            ensureSdkInitialized(call);
        });
    }

    private void ensureSdkInitialized(PluginCall optionalCall) {
        Context appContext = getContext() != null ? getContext().getApplicationContext() : null;
        if (appContext == null) {
            if (optionalCall != null) {
                JSObject err = new JSObject();
                err.put("initialized", false);
                err.put("error", "context_unavailable");
                optionalCall.resolve(err);
            }
            return;
        }

        if (isInitialized) {
            if (optionalCall != null) {
                JSObject ret = new JSObject();
                ret.put("initialized", true);
                ret.put("environment", BuildConfig.ADMOB_ENV);
                ret.put("isTestMode", BuildConfig.ADMOB_IS_TEST_MODE);
                optionalCall.resolve(ret);
            }
            if (loadedInterstitial == null && !isLoading && !isShowing) {
                loadInterstitialInternal(null);
            }
            if (pendingBannerLoadAfterInit && bannerRequestedVisible) {
                pendingBannerLoadAfterInit = false;
                loadOrShowBannerInternal();
            }
            return;
        }

        if (optionalCall != null) {
            pendingInitCalls.add(optionalCall);
        }
        if (isInitializing) {
            return;
        }

        isInitializing = true;
        Log.d(TAG, "Initializing MobileAds SDK (env=" + BuildConfig.ADMOB_ENV + ", testMode=" + BuildConfig.ADMOB_IS_TEST_MODE + ")");
        try {
            MobileAds.initialize(appContext, initializationStatus ->
                mainHandler.post(() -> {
                    isInitializing = false;
                    isInitialized = true;
                    Log.d(TAG, "MobileAds SDK initialized successfully.");

                    JSObject ret = new JSObject();
                    ret.put("initialized", true);
                    ret.put("environment", BuildConfig.ADMOB_ENV);
                    ret.put("isTestMode", BuildConfig.ADMOB_IS_TEST_MODE);

                    for (PluginCall pending : pendingInitCalls) {
                        pending.resolve(ret);
                    }
                    pendingInitCalls.clear();

                    if (loadedInterstitial == null && !isLoading && !isShowing) {
                        loadInterstitialInternal(null);
                    }
                    if (pendingBannerLoadAfterInit && bannerRequestedVisible) {
                        pendingBannerLoadAfterInit = false;
                        loadOrShowBannerInternal();
                    }
                })
            );
        } catch (Exception e) {
            isInitializing = false;
            isInitialized = false;
            pendingBannerLoadAfterInit = false;
            Log.e(TAG, "MobileAds SDK initialization failed: " + e.getMessage());
            JSObject err = new JSObject();
            err.put("initialized", false);
            err.put("environment", BuildConfig.ADMOB_ENV);
            err.put("isTestMode", BuildConfig.ADMOB_IS_TEST_MODE);
            err.put("error", e.getMessage() != null ? e.getMessage() : "sdk_init_failed");
            for (PluginCall pending : pendingInitCalls) {
                pending.resolve(err);
            }
            pendingInitCalls.clear();
        }
    }

    @PluginMethod
    public void preloadInterstitial(PluginCall call) {
        mainHandler.post(() -> {
            if (!isInitialized) {
                JSObject ret = new JSObject();
                ret.put("loaded", false);
                ret.put("reason", "sdk_not_initialized");
                call.resolve(ret);
                return;
            }

            if (loadedInterstitial != null) {
                JSObject ret = new JSObject();
                ret.put("loaded", true);
                ret.put("alreadyLoaded", true);
                call.resolve(ret);
                return;
            }

            loadInterstitialInternal(call);
        });
    }

    @PluginMethod
    public void showInterstitial(PluginCall call) {
        mainHandler.post(() -> {
            if (isShowing || pendingShowCall != null) {
                JSObject ret = new JSObject();
                ret.put("shown", false);
                ret.put("reason", "already_showing");
                call.resolve(ret);
                return;
            }

            Activity activity = getActivity();
            if (!isInForeground || activity == null || activity.isFinishing() || activity.isDestroyed()) {
                JSObject ret = new JSObject();
                ret.put("shown", false);
                ret.put("reason", "activity_not_foreground");
                call.resolve(ret);
                return;
            }

            if (!isInitialized) {
                JSObject ret = new JSObject();
                ret.put("shown", false);
                ret.put("reason", "sdk_not_initialized");
                call.resolve(ret);
                return;
            }

            if (loadedInterstitial == null) {
                boolean retryCooldownElapsed =
                    lastInterstitialFailedAtMs == 0L
                        || (SystemClock.elapsedRealtime() - lastInterstitialFailedAtMs) >= INTERSTITIAL_RETRY_COOLDOWN_MS;
                if (!isLoading && retryCooldownElapsed) {
                    loadInterstitialInternal(null);
                }
                JSObject ret = new JSObject();
                ret.put("shown", false);
                ret.put("reason", "ad_not_ready");
                call.resolve(ret);
                return;
            }

            final InterstitialAd adToShow = loadedInterstitial;
            loadedInterstitial = null;
            isShowing = true;
            pendingShowCall = call;
            applyBannerBounds();

            adToShow.setFullScreenContentCallback(new FullScreenContentCallback() {
                @Override
                public void onAdShowedFullScreenContent() {
                    mainHandler.post(() -> {
                        isShowing = true;
                        applyBannerBounds();
                    });
                }

                @Override
                public void onAdDismissedFullScreenContent() {
                    mainHandler.post(() -> {
                        isShowing = false;
                        adToShow.setFullScreenContentCallback(null);
                        applyBannerBounds();
                        if (pendingShowCall != null) {
                            JSObject ret = new JSObject();
                            ret.put("shown", true);
                            pendingShowCall.resolve(ret);
                            pendingShowCall = null;
                        }
                        if (isInForeground) {
                            loadInterstitialInternal(null);
                        }
                    });
                }

                @Override
                public void onAdFailedToShowFullScreenContent(@NonNull AdError adError) {
                    mainHandler.post(() -> {
                        isShowing = false;
                        adToShow.setFullScreenContentCallback(null);
                        applyBannerBounds();
                        Log.w(
                            TAG,
                            "Interstitial failed to show: code="
                                + adError.getCode()
                                + " domain="
                                + adError.getDomain()
                                + " message="
                                + adError.getMessage()
                        );
                        if (pendingShowCall != null) {
                            JSObject ret = new JSObject();
                            ret.put("shown", false);
                            ret.put("errorCode", adError.getCode());
                            ret.put("domain", adError.getDomain());
                            ret.put("reason", adError.getMessage());
                            pendingShowCall.resolve(ret);
                            pendingShowCall = null;
                        }
                        if (isInForeground) {
                            loadInterstitialInternal(null);
                        }
                    });
                }
            });

            try {
                adToShow.show(activity);
            } catch (Exception e) {
                isShowing = false;
                adToShow.setFullScreenContentCallback(null);
                applyBannerBounds();
                if (pendingShowCall != null) {
                    JSObject ret = new JSObject();
                    ret.put("shown", false);
                    ret.put("reason", e.getMessage() != null ? e.getMessage() : "show_exception");
                    pendingShowCall.resolve(ret);
                    pendingShowCall = null;
                }
            }
        });
    }

    @PluginMethod
    public void showBanner(PluginCall call) {
        final String requestedUnitId = call.getString("adUnitId");
        final float x = call.getFloat("x", 0f);
        final float y = call.getFloat("y", 0f);
        final float width = call.getFloat("width", 320f);
        final float viewportWidth = call.getFloat("viewportWidth", 360f);
        final float viewportTopSafe = call.getFloat("viewportTopSafe", 0f);
        final float viewportBottomSafe = call.getFloat("viewportBottomSafe", 800f);
        final boolean visible = call.getBoolean("visible", true);

        mainHandler.post(() -> {
            if (requestedUnitId != null && !requestedUnitId.trim().isEmpty()) {
                activeBannerAdUnitId = resolveSafeBannerAdUnitId(requestedUnitId);
            }
            lastXCss = x;
            lastYCss = y;
            lastWidthCss = Math.max(200f, width);
            lastViewportWidthCss = Math.max(200f, viewportWidth);
            lastViewportTopSafeCss = Math.max(0f, viewportTopSafe);
            lastViewportBottomSafeCss = Math.max(lastViewportTopSafeCss, viewportBottomSafe);
            bannerRequestedVisible = visible;

            if (!isInitialized) {
                pendingBannerLoadAfterInit = true;
                ensureSdkInitialized(null);
                JSObject ret = new JSObject();
                ret.put("loaded", false);
                ret.put("heightCss", 0);
                ret.put("loading", true);
                call.resolve(ret);
                return;
            }

            loadOrShowBannerInternal();

            JSObject ret = new JSObject();
            ret.put("loaded", isBannerLoaded);
            ret.put("heightCss", isBannerLoaded ? lastBannerHeightCss : 0);
            ret.put("loading", isBannerLoading);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void updateBannerBounds(PluginCall call) {
        final float x = call.getFloat("x", lastXCss);
        final float y = call.getFloat("y", lastYCss);
        final float width = call.getFloat("width", lastWidthCss);
        final float viewportWidth = call.getFloat("viewportWidth", lastViewportWidthCss);
        final float viewportTopSafe = call.getFloat("viewportTopSafe", lastViewportTopSafeCss);
        final float viewportBottomSafe = call.getFloat("viewportBottomSafe", lastViewportBottomSafeCss);
        final boolean visible = call.getBoolean("visible", bannerRequestedVisible);

        mainHandler.post(() -> {
            lastXCss = x;
            lastYCss = y;
            lastWidthCss = Math.max(200f, width);
            lastViewportWidthCss = Math.max(200f, viewportWidth);
            lastViewportTopSafeCss = Math.max(0f, viewportTopSafe);
            lastViewportBottomSafeCss = Math.max(lastViewportTopSafeCss, viewportBottomSafe);
            bannerRequestedVisible = visible;
            applyBannerBounds();
            call.resolve();
        });
    }

    @PluginMethod
    public void hideBanner(PluginCall call) {
        mainHandler.post(() -> {
            bannerRequestedVisible = false;
            pendingBannerLoadAfterInit = false;
            applyBannerBounds();
            call.resolve();
        });
    }

    private float computeWebViewScale(Activity activity) {
        float fallbackDensity = activity.getResources().getDisplayMetrics().density;
        if (bridge == null || bridge.getWebView() == null) {
            return fallbackDensity;
        }
        int webViewWidth = bridge.getWebView().getWidth();
        if (webViewWidth > 0 && lastViewportWidthCss > 0f) {
            return (float) webViewWidth / lastViewportWidthCss;
        }
        return fallbackDensity;
    }

    private int computeAdaptiveWidthDp(Activity activity, float scale) {
        float density = Math.max(1f, activity.getResources().getDisplayMetrics().density);
        float pxWidth = lastWidthCss * scale;
        int widthDp = Math.round(pxWidth / density);
        return Math.max(280, widthDp);
    }

    private void loadOrShowBannerInternal() {
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            return;
        }
        if (activeBannerAdUnitId == null || activeBannerAdUnitId.trim().isEmpty()) {
            return;
        }

        float scale = computeWebViewScale(activity);
        int targetWidthDp = computeAdaptiveWidthDp(activity, scale);

        if (bannerView != null && Math.abs(targetWidthDp - loadedBannerWidthDp) <= 4) {
            if (isBannerLoaded) {
                applyBannerBounds();
                return;
            }
            if (isBannerLoading) {
                return;
            }
        }

        destroyBannerInternal();

        if (!ensureBannerClipContainer()) {
            return;
        }

        AdSize adSize = AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(activity, targetWidthDp);
        loadedBannerWidthDp = targetWidthDp;
        bannerAdWidthPx = adSize.getWidthInPixels(activity);
        bannerAdHeightPx = adSize.getHeightInPixels(activity);

        AdView adView = new AdView(activity);
        adView.setAdUnitId(activeBannerAdUnitId);
        adView.setAdSize(adSize);
        adView.setVisibility(View.GONE);
        adView.setAdListener(new AdListener() {
            @Override
            public void onAdLoaded() {
                mainHandler.post(() -> {
                    if (bannerView != adView) return;
                    Activity act = getActivity();
                    if (act == null || act.isFinishing() || act.isDestroyed()) return;
                    float currentScale = computeWebViewScale(act);
                    isBannerLoading = false;
                    isBannerLoaded = true;
                    lastBannerHeightCss = bannerAdHeightPx / currentScale;
                    Log.d(
                        TAG,
                        "Banner loaded: unit="
                            + activeBannerAdUnitId
                            + " widthDp="
                            + loadedBannerWidthDp
                            + " heightCss="
                            + lastBannerHeightCss
                    );
                    applyBannerBounds();

                    JSObject event = new JSObject();
                    event.put("loaded", true);
                    event.put("widthDp", loadedBannerWidthDp);
                    event.put("heightCss", lastBannerHeightCss);
                    notifyListeners("bannerAdLoaded", event);
                });
            }

            @Override
            public void onAdFailedToLoad(@NonNull LoadAdError loadAdError) {
                mainHandler.post(() -> {
                    if (bannerView != adView) return;
                    isBannerLoading = false;
                    isBannerLoaded = false;
                    lastBannerHeightCss = 0f;
                    applyBannerBounds();

                    JSObject event = buildLoadAdErrorPayload(loadAdError, activeBannerAdUnitId);
                    Log.w(
                        TAG,
                        "Banner failed to load: code="
                            + loadAdError.getCode()
                            + " category="
                            + classifyAdErrorCode(loadAdError.getCode())
                            + " domain="
                            + loadAdError.getDomain()
                            + " message="
                            + loadAdError.getMessage()
                    );
                    notifyListeners("bannerAdFailed", event);
                });
            }
        });

        bannerView = adView;
        isBannerLoaded = false;
        isBannerLoading = true;
        lastBannerHeightCss = 0f;

        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
            bannerAdWidthPx > 0 ? bannerAdWidthPx : ViewGroup.LayoutParams.WRAP_CONTENT,
            bannerAdHeightPx > 0 ? bannerAdHeightPx : ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.TOP | Gravity.START
        );
        bannerClipContainer.addView(adView, lp);
        bannerClipContainer.setVisibility(View.GONE);

        try {
            Log.d(TAG, "Loading adaptive banner: unit=" + activeBannerAdUnitId + " widthDp=" + targetWidthDp);
            adView.loadAd(new AdRequest.Builder().build());
        } catch (Exception e) {
            isBannerLoading = false;
            isBannerLoaded = false;
            lastBannerHeightCss = 0f;
            applyBannerBounds();
            Log.e(TAG, "Banner load exception: " + e.getMessage());
            JSObject event = new JSObject();
            event.put("loaded", false);
            event.put("errorCode", -1);
            event.put("category", "UNKNOWN");
            event.put("domain", "app.exception");
            event.put("message", e.getMessage() != null ? e.getMessage() : "banner_load_exception");
            event.put("reason", e.getMessage() != null ? e.getMessage() : "banner_load_exception");
            notifyListeners("bannerAdFailed", event);
        }
    }

    private boolean ensureBannerClipContainer() {
        if (bridge == null || bridge.getWebView() == null) {
            return false;
        }
        WebView webView = bridge.getWebView();
        ViewParent parent = webView.getParent();
        if (!(parent instanceof ViewGroup)) {
            return false;
        }
        ViewGroup rootGroup = (ViewGroup) parent;

        if (bannerClipContainer == null) {
            bannerClipContainer = new FrameLayout(webView.getContext());
            bannerClipContainer.setClipChildren(true);
            bannerClipContainer.setClipToPadding(true);
            bannerClipContainer.setClickable(false);
            bannerClipContainer.setFocusable(false);
            bannerClipContainer.setVisibility(View.GONE);
            ViewGroup.MarginLayoutParams rootParams = new ViewGroup.MarginLayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0
            );
            rootGroup.addView(bannerClipContainer, rootParams);
        } else if (bannerClipContainer.getParent() != rootGroup) {
            ViewParent oldParent = bannerClipContainer.getParent();
            if (oldParent instanceof ViewGroup) {
                ((ViewGroup) oldParent).removeView(bannerClipContainer);
            }
            rootGroup.addView(bannerClipContainer);
        }

        return true;
    }

    private void applyBannerBounds() {
        if (bannerClipContainer == null || bannerView == null) {
            return;
        }
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            bannerView.setVisibility(View.GONE);
            bannerClipContainer.setVisibility(View.GONE);
            return;
        }

        if (!isBannerLoaded || !bannerRequestedVisible || !isInForeground || isShowing) {
            bannerView.setVisibility(View.GONE);
            bannerClipContainer.setVisibility(View.GONE);
            return;
        }

        float scale = computeWebViewScale(activity);
        int topSafePx = Math.max(0, Math.round(lastViewportTopSafeCss * scale));
        int bottomSafePx = Math.max(topSafePx, Math.round(lastViewportBottomSafeCss * scale));
        int clipHeightPx = bottomSafePx - topSafePx;

        float bannerBottomCss = lastYCss + lastBannerHeightCss;
        boolean outOfViewport =
            clipHeightPx <= 0 ||
            bannerBottomCss <= lastViewportTopSafeCss ||
            lastYCss >= lastViewportBottomSafeCss;

        if (outOfViewport) {
            bannerView.setVisibility(View.GONE);
            bannerClipContainer.setVisibility(View.GONE);
            return;
        }

        ViewGroup.MarginLayoutParams clipLp =
            (ViewGroup.MarginLayoutParams) bannerClipContainer.getLayoutParams();
        clipLp.width = ViewGroup.LayoutParams.MATCH_PARENT;
        clipLp.height = clipHeightPx;
        clipLp.topMargin = topSafePx;
        clipLp.leftMargin = 0;
        bannerClipContainer.setLayoutParams(clipLp);
        bannerClipContainer.setVisibility(View.VISIBLE);
        bannerClipContainer.bringToFront();

        float slotWidthPx = lastWidthCss * scale;
        int horizontalOffsetPx = Math.max(0, Math.round((slotWidthPx - bannerAdWidthPx) / 2f));
        int leftMarginPx = Math.round(lastXCss * scale) + horizontalOffsetPx;
        int topMarginPx = Math.round((lastYCss - lastViewportTopSafeCss) * scale);

        FrameLayout.LayoutParams bannerLp = (FrameLayout.LayoutParams) bannerView.getLayoutParams();
        bannerLp.width = bannerAdWidthPx;
        bannerLp.height = bannerAdHeightPx;
        bannerLp.leftMargin = leftMarginPx;
        bannerLp.topMargin = topMarginPx;
        bannerLp.gravity = Gravity.TOP | Gravity.START;
        bannerView.setLayoutParams(bannerLp);
        bannerView.setVisibility(View.VISIBLE);
        bannerClipContainer.requestLayout();
        bannerView.requestLayout();
        bannerView.invalidate();
    }

    private void destroyBannerInternal() {
        isBannerLoading = false;
        isBannerLoaded = false;
        lastBannerHeightCss = 0f;
        loadedBannerWidthDp = 0;
        bannerAdWidthPx = 0;
        bannerAdHeightPx = 0;

        if (bannerView != null) {
            try {
                bannerView.setAdListener(null);
                if (bannerView.getParent() instanceof ViewGroup) {
                    ((ViewGroup) bannerView.getParent()).removeView(bannerView);
                }
                bannerView.destroy();
            } catch (Exception ignored) {
                // Keep cleanup safe during teardown
            }
            bannerView = null;
        }
        if (bannerClipContainer != null) {
            bannerClipContainer.setVisibility(View.GONE);
        }
    }

    private void loadInterstitialInternal(PluginCall optionalCall) {
        if (!isInitialized) {
            if (optionalCall != null) {
                JSObject ret = new JSObject();
                ret.put("loaded", false);
                ret.put("reason", "sdk_not_initialized");
                optionalCall.resolve(ret);
            }
            return;
        }

        if (loadedInterstitial != null || isLoading || isShowing) {
            if (optionalCall != null) {
                JSObject ret = new JSObject();
                ret.put("loaded", loadedInterstitial != null);
                ret.put("reason", isLoading ? "already_loading" : "already_ready_or_showing");
                optionalCall.resolve(ret);
            }
            return;
        }

        Context appContext = getContext() != null ? getContext().getApplicationContext() : null;
        if (appContext == null || activeAdUnitId == null || activeAdUnitId.trim().isEmpty()) {
            if (optionalCall != null) {
                JSObject ret = new JSObject();
                ret.put("loaded", false);
                ret.put("reason", "missing_context_or_unit_id");
                optionalCall.resolve(ret);
            }
            return;
        }

        isLoading = true;
        try {
            Log.d(TAG, "Loading interstitial ad: unit=" + activeAdUnitId);
            AdRequest adRequest = new AdRequest.Builder().build();
            InterstitialAd.load(
                appContext,
                activeAdUnitId,
                adRequest,
                new InterstitialAdLoadCallback() {
                    @Override
                    public void onAdLoaded(@NonNull InterstitialAd interstitialAd) {
                        mainHandler.post(() -> {
                            isLoading = false;
                            lastInterstitialFailedAtMs = 0L;
                            loadedInterstitial = interstitialAd;
                            Log.d(TAG, "Interstitial ad loaded: unit=" + activeAdUnitId);
                            if (optionalCall != null) {
                                JSObject ret = new JSObject();
                                ret.put("loaded", true);
                                optionalCall.resolve(ret);
                            }
                        });
                    }

                    @Override
                    public void onAdFailedToLoad(@NonNull LoadAdError loadAdError) {
                        mainHandler.post(() -> {
                            isLoading = false;
                            loadedInterstitial = null;
                            lastInterstitialFailedAtMs = SystemClock.elapsedRealtime();

                            JSObject errorPayload = buildLoadAdErrorPayload(loadAdError, activeAdUnitId);
                            Log.w(
                                TAG,
                                "Interstitial failed to load: code="
                                    + loadAdError.getCode()
                                    + " category="
                                    + classifyAdErrorCode(loadAdError.getCode())
                                    + " domain="
                                    + loadAdError.getDomain()
                                    + " message="
                                    + loadAdError.getMessage()
                            );
                            notifyListeners("interstitialAdFailed", errorPayload);

                            if (optionalCall != null) {
                                optionalCall.resolve(errorPayload);
                            }
                        });
                    }
                }
            );
        } catch (Exception e) {
            isLoading = false;
            loadedInterstitial = null;
            lastInterstitialFailedAtMs = SystemClock.elapsedRealtime();
            Log.e(TAG, "Interstitial load exception: " + e.getMessage());
            JSObject errPayload = new JSObject();
            errPayload.put("loaded", false);
            errPayload.put("errorCode", -1);
            errPayload.put("category", "UNKNOWN");
            errPayload.put("domain", "app.exception");
            errPayload.put("message", e.getMessage() != null ? e.getMessage() : "load_exception");
            errPayload.put("reason", e.getMessage() != null ? e.getMessage() : "load_exception");
            notifyListeners("interstitialAdFailed", errPayload);
            if (optionalCall != null) {
                optionalCall.resolve(errPayload);
            }
        }
    }

    private String classifyAdErrorCode(int errorCode) {
        switch (errorCode) {
            case AdRequest.ERROR_CODE_INTERNAL_ERROR:
                return "INTERNAL_ERROR";
            case AdRequest.ERROR_CODE_INVALID_REQUEST:
                return "INVALID_REQUEST";
            case AdRequest.ERROR_CODE_NETWORK_ERROR:
                return "NETWORK_ERROR";
            case AdRequest.ERROR_CODE_NO_FILL:
            case AdRequest.ERROR_CODE_MEDIATION_NO_FILL:
                return "NO_FILL";
            case AdRequest.ERROR_CODE_APP_ID_MISSING:
                return "APP_ID_MISSING";
            default:
                return "UNKNOWN";
        }
    }

    private JSObject buildLoadAdErrorPayload(@NonNull LoadAdError loadAdError, String adUnitId) {
        JSObject payload = new JSObject();
        int code = loadAdError.getCode();
        String message = loadAdError.getMessage() != null ? loadAdError.getMessage() : "";
        String domain = loadAdError.getDomain() != null ? loadAdError.getDomain() : "";
        ResponseInfo responseInfo = loadAdError.getResponseInfo();
        String responseId = (responseInfo != null && responseInfo.getResponseId() != null)
            ? responseInfo.getResponseId()
            : "";

        payload.put("loaded", false);
        payload.put("errorCode", code);
        payload.put("category", classifyAdErrorCode(code));
        payload.put("domain", domain);
        payload.put("message", message);
        payload.put("responseId", responseId);
        payload.put("adUnitId", adUnitId != null ? adUnitId : "");
        payload.put("reason", message);
        return payload;
    }

    private String resolveSafeInterstitialAdUnitId(String requestedAdUnitId) {
        if (BuildConfig.ADMOB_IS_TEST_MODE) {
            return BuildConfig.ADMOB_INTERSTITIAL_AD_UNIT_ID;
        }
        if (requestedAdUnitId != null) {
            String trimmed = requestedAdUnitId.trim();
            if (trimmed.startsWith("ca-app-pub-") && !trimmed.startsWith(TEST_UNIT_PREFIX)) {
                return trimmed;
            }
        }
        return BuildConfig.ADMOB_INTERSTITIAL_AD_UNIT_ID;
    }

    private String resolveSafeBannerAdUnitId(String requestedBannerId) {
        if (BuildConfig.ADMOB_IS_TEST_MODE) {
            return BuildConfig.ADMOB_BANNER_AD_UNIT_ID;
        }
        if (requestedBannerId != null) {
            String trimmed = requestedBannerId.trim();
            if (trimmed.startsWith("ca-app-pub-") && !trimmed.startsWith(TEST_UNIT_PREFIX)) {
                return trimmed;
            }
        }
        return BuildConfig.ADMOB_BANNER_AD_UNIT_ID;
    }

    private JSObject buildStatusPayload() {
        JSObject ret = new JSObject();
        ret.put("environment", BuildConfig.ADMOB_ENV);
        ret.put("isTestMode", BuildConfig.ADMOB_IS_TEST_MODE);
        ret.put("interstitialAdUnitId", activeAdUnitId);
        ret.put("bannerAdUnitId", activeBannerAdUnitId);
        ret.put("isInitialized", isInitialized);
        ret.put("isAdReady", loadedInterstitial != null);
        ret.put("isBannerLoaded", isBannerLoaded);
        ret.put("isLoading", isLoading);
        ret.put("isShowing", isShowing);
        return ret;
    }
}

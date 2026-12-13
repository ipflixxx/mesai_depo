package com.mesai.app;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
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
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;

import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "MesaiAds")
public class MesaiAdsPlugin extends Plugin {
    private static final String TEST_UNIT_PREFIX = "ca-app-pub-3940256099942544/";

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final List<PluginCall> pendingInitCalls = new ArrayList<>();

    private boolean isInitialized = false;
    private boolean isInitializing = false;
    private boolean isLoading = false;
    private boolean isShowing = false;
    private boolean isInForeground = false;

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

    @Override
    public void load() {
        super.load();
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
            }
            applyBannerBounds();
            if (isInitialized && loadedInterstitial == null && !isLoading && !isShowing) {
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
        try {
            MobileAds.initialize(appContext, initializationStatus ->
                mainHandler.post(() -> {
                    isInitializing = false;
                    isInitialized = true;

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
                if (!isLoading) {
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
                        if (pendingShowCall != null) {
                            JSObject ret = new JSObject();
                            ret.put("shown", false);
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

                    JSObject event = new JSObject();
                    event.put("loaded", false);
                    event.put("reason", loadAdError.getMessage());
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
            adView.loadAd(new AdRequest.Builder().build());
        } catch (Exception e) {
            isBannerLoading = false;
            isBannerLoaded = false;
            lastBannerHeightCss = 0f;
            applyBannerBounds();
            JSObject event = new JSObject();
            event.put("loaded", false);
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
                            loadedInterstitial = interstitialAd;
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
                            if (optionalCall != null) {
                                JSObject ret = new JSObject();
                                ret.put("loaded", false);
                                ret.put("reason", loadAdError.getMessage());
                                optionalCall.resolve(ret);
                            }
                        });
                    }
                }
            );
        } catch (Exception e) {
            isLoading = false;
            loadedInterstitial = null;
            if (optionalCall != null) {
                JSObject ret = new JSObject();
                ret.put("loaded", false);
                ret.put("reason", e.getMessage() != null ? e.getMessage() : "load_exception");
                optionalCall.resolve(ret);
            }
        }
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

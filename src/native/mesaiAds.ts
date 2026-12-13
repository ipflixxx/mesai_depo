import { PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { isNativeAndroidPlatform } from './mesaiUpdater';

export interface NativeAdConfigStatus {
  environment: 'test' | 'production';
  isTestMode: boolean;
  interstitialAdUnitId: string;
  bannerAdUnitId?: string;
  isInitialized: boolean;
  isAdReady: boolean;
  isBannerLoaded?: boolean;
  isLoading: boolean;
  isShowing: boolean;
}

export interface NativeAdInitResult {
  initialized: boolean;
  isTestMode?: boolean;
  environment?: 'test' | 'production';
  error?: string;
}

export interface NativeAdLoadResult {
  loaded: boolean;
  alreadyLoaded?: boolean;
  reason?: string;
}

export interface NativeAdShowResult {
  shown: boolean;
  reason?: string;
}

export interface NativeBannerBoundsPayload {
  adUnitId?: string;
  x: number;
  y: number;
  width: number;
  viewportWidth: number;
  viewportTopSafe: number;
  viewportBottomSafe: number;
  visible: boolean;
}

export interface NativeBannerShowResult {
  loaded: boolean;
  heightCss: number;
  loading?: boolean;
}

export interface NativeBannerLoadedEvent {
  loaded: boolean;
  widthDp: number;
  heightCss: number;
}

export interface NativeBannerFailedEvent {
  loaded: boolean;
  reason?: string;
}

export interface MesaiAdsPlugin {
  getAdConfig(): Promise<NativeAdConfigStatus>;
  initialize(options: { adUnitId?: string; bannerAdUnitId?: string }): Promise<NativeAdInitResult>;
  preloadInterstitial(): Promise<NativeAdLoadResult>;
  showInterstitial(): Promise<NativeAdShowResult>;
  showBanner(options: NativeBannerBoundsPayload): Promise<NativeBannerShowResult>;
  updateBannerBounds(options: Omit<NativeBannerBoundsPayload, 'adUnitId'>): Promise<void>;
  hideBanner(): Promise<void>;
  addListener(
    eventName: 'bannerAdLoaded',
    listenerFunc: (event: NativeBannerLoadedEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'bannerAdFailed',
    listenerFunc: (event: NativeBannerFailedEvent) => void
  ): Promise<PluginListenerHandle>;
}

export const MesaiAds = registerPlugin<MesaiAdsPlugin>('MesaiAds');

export async function getNativeAdConfig(): Promise<NativeAdConfigStatus | null> {
  if (!isNativeAndroidPlatform()) return null;
  try {
    return await MesaiAds.getAdConfig();
  } catch {
    return null;
  }
}

export async function initializeNativeAds(
  interstitialAdUnitId?: string,
  bannerAdUnitId?: string
): Promise<NativeAdInitResult> {
  if (!isNativeAndroidPlatform()) {
    return { initialized: false };
  }
  try {
    return await MesaiAds.initialize({
      ...(interstitialAdUnitId ? { adUnitId: interstitialAdUnitId } : {}),
      ...(bannerAdUnitId ? { bannerAdUnitId } : {}),
    });
  } catch (err) {
    return {
      initialized: false,
      error: err instanceof Error ? err.message : 'AdMob initialization failed',
    };
  }
}

export async function preloadNativeInterstitial(): Promise<NativeAdLoadResult> {
  if (!isNativeAndroidPlatform()) {
    return { loaded: false, reason: 'not_native_android' };
  }
  try {
    return await MesaiAds.preloadInterstitial();
  } catch (err) {
    return {
      loaded: false,
      reason: err instanceof Error ? err.message : 'preload_failed',
    };
  }
}

export async function showNativeInterstitial(): Promise<NativeAdShowResult> {
  if (!isNativeAndroidPlatform()) {
    return { shown: false, reason: 'not_native_android' };
  }
  try {
    return await MesaiAds.showInterstitial();
  } catch (err) {
    return {
      shown: false,
      reason: err instanceof Error ? err.message : 'show_failed',
    };
  }
}

export async function showNativeBanner(
  payload: NativeBannerBoundsPayload
): Promise<NativeBannerShowResult> {
  if (!isNativeAndroidPlatform()) {
    return { loaded: false, heightCss: 0 };
  }
  try {
    return await MesaiAds.showBanner(payload);
  } catch {
    return { loaded: false, heightCss: 0 };
  }
}

export async function updateNativeBannerBounds(
  payload: Omit<NativeBannerBoundsPayload, 'adUnitId'>
): Promise<void> {
  if (!isNativeAndroidPlatform()) return;
  try {
    await MesaiAds.updateBannerBounds(payload);
  } catch {
    // Ignore native bounds update errors
  }
}

export async function hideNativeBanner(): Promise<void> {
  if (!isNativeAndroidPlatform()) return;
  try {
    await MesaiAds.hideBanner();
  } catch {
    // Ignore native hide errors
  }
}

export async function registerNativeBannerListeners(handlers: {
  onLoaded: (event: NativeBannerLoadedEvent) => void;
  onFailed: (event: NativeBannerFailedEvent) => void;
}): Promise<(() => Promise<void>) | null> {
  if (!isNativeAndroidPlatform()) return null;
  try {
    const loadedHandle = await MesaiAds.addListener('bannerAdLoaded', handlers.onLoaded);
    const failedHandle = await MesaiAds.addListener('bannerAdFailed', handlers.onFailed);
    return async () => {
      await Promise.allSettled([loadedHandle.remove(), failedHandle.remove()]);
    };
  } catch {
    return null;
  }
}

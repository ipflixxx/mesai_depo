export type AdEnvironmentMode = 'test' | 'production';

/**
 * Master test-mode switch. False for live production AdMob ads.
 */
export const ADMOB_IS_TEST_MODE = false;

/**
 * Google Mobile Ads official Android test identifiers.
 */
export const GOOGLE_TEST_ADMOB_APP_ID = 'ca-app-pub-3940256099942544~3347511713';
export const GOOGLE_TEST_BANNER_AD_UNIT_ID = 'ca-app-pub-3940256099942544/9214589741';
export const GOOGLE_TEST_INTERSTITIAL_AD_UNIT_ID = 'ca-app-pub-3940256099942544/1033173712';

/**
 * Production AdMob identifiers for MESAİ (com.mesai.app).
 */
export const PRODUCTION_ADMOB_APP_ID = 'ca-app-pub-6163614817121854~5113437207';
export const PRODUCTION_BANNER_AD_UNIT_ID = 'ca-app-pub-6163614817121854/7629148233';
export const PRODUCTION_INTERSTITIAL_AD_UNIT_ID = 'ca-app-pub-6163614817121854/2682714980';

export const ADMOB_PROFILES = {
  test: {
    appId: GOOGLE_TEST_ADMOB_APP_ID,
    bannerAdUnitId: GOOGLE_TEST_BANNER_AD_UNIT_ID,
    interstitialAdUnitId: GOOGLE_TEST_INTERSTITIAL_AD_UNIT_ID,
  },
  production: {
    appId: PRODUCTION_ADMOB_APP_ID,
    bannerAdUnitId: PRODUCTION_BANNER_AD_UNIT_ID,
    interstitialAdUnitId: PRODUCTION_INTERSTITIAL_AD_UNIT_ID,
  },
} as const;

/**
 * Interstitial frequency & global cooldown rules.
 */
export const WORK_ENTRY_INTERSTITIAL_FREQUENCY = 1;
export const PAYROLL_INTERSTITIAL_FREQUENCY = 1;
export const CALCULATOR_INTERSTITIAL_FREQUENCY = 2;
export const INTERSTITIAL_AD_FREQUENCY = WORK_ENTRY_INTERSTITIAL_FREQUENCY;
export const INTERSTITIAL_COOLDOWN_MS = 60_000;

export const AD_COUNTER_STORAGE_KEY = 'mesai_ad_state_v1';

export interface AdMobConfig {
  requestedMode: AdEnvironmentMode;
  effectiveMode: AdEnvironmentMode;
  isTestMode: boolean;
  isProductionConfigured: boolean;
  adsEnabled: boolean;
  appId: string;
  bannerAdUnitId: string;
  interstitialAdUnitId: string;
  productionAppId: string;
  productionBannerAdUnitId: string;
  productionInterstitialAdUnitId: string;
  interstitialFrequency: number;
  payrollInterstitialFrequency: number;
  calculatorInterstitialFrequency: number;
  interstitialCooldownMs: number;
}

const ADMOB_APP_ID_REGEX = /^ca-app-pub-\d{10,20}~\d{6,16}$/;
const ADMOB_UNIT_ID_REGEX = /^ca-app-pub-\d{10,20}\/\d{6,16}$/;
const GOOGLE_TEST_PUBLISHER_PREFIX = 'ca-app-pub-3940256099942544';

function readEnv(): Record<string, string | undefined> {
  try {
    return ((import.meta as unknown as { env?: Record<string, string | undefined> }).env ??
      {}) as Record<string, string | undefined>;
  } catch {
    return {};
  }
}

export function isValidProductionAdMobAppId(value: string): boolean {
  const trimmed = value.trim();
  return (
    ADMOB_APP_ID_REGEX.test(trimmed) && !trimmed.startsWith(GOOGLE_TEST_PUBLISHER_PREFIX)
  );
}

export function isValidProductionAdUnitId(value: string): boolean {
  const trimmed = value.trim();
  return (
    ADMOB_UNIT_ID_REGEX.test(trimmed) && !trimmed.startsWith(GOOGLE_TEST_PUBLISHER_PREFIX)
  );
}

export function resolveAdMobConfig(
  envOverride?: Record<string, string | undefined>,
  forceTestMode: boolean = ADMOB_IS_TEST_MODE
): AdMobConfig {
  const env = envOverride ?? readEnv();
  const envAppId = String(env.VITE_ADMOB_APP_ID || '').trim() || ADMOB_PROFILES.production.appId;
  const envBannerId =
    String(env.VITE_ADMOB_BANNER_AD_UNIT_ID || '').trim() ||
    ADMOB_PROFILES.production.bannerAdUnitId;
  const envInterstitialId =
    String(env.VITE_ADMOB_INTERSTITIAL_AD_UNIT_ID || '').trim() ||
    ADMOB_PROFILES.production.interstitialAdUnitId;

  const isProductionConfigured =
    isValidProductionAdMobAppId(envAppId) &&
    isValidProductionAdUnitId(envBannerId) &&
    isValidProductionAdUnitId(envInterstitialId);

  const requestedEnvMode = String(env.VITE_ADMOB_ENV || '').trim().toLowerCase();
  const requestedMode: AdEnvironmentMode =
    forceTestMode || requestedEnvMode === 'test' ? 'test' : 'production';

  if (forceTestMode || requestedMode === 'test') {
    return {
      requestedMode,
      effectiveMode: 'test',
      isTestMode: true,
      isProductionConfigured,
      adsEnabled: true,
      appId: ADMOB_PROFILES.test.appId,
      bannerAdUnitId: ADMOB_PROFILES.test.bannerAdUnitId,
      interstitialAdUnitId: ADMOB_PROFILES.test.interstitialAdUnitId,
      productionAppId: isProductionConfigured ? envAppId : '',
      productionBannerAdUnitId: isProductionConfigured ? envBannerId : '',
      productionInterstitialAdUnitId: isProductionConfigured ? envInterstitialId : '',
      interstitialFrequency: WORK_ENTRY_INTERSTITIAL_FREQUENCY,
      payrollInterstitialFrequency: PAYROLL_INTERSTITIAL_FREQUENCY,
      calculatorInterstitialFrequency: CALCULATOR_INTERSTITIAL_FREQUENCY,
      interstitialCooldownMs: INTERSTITIAL_COOLDOWN_MS,
    };
  }

  if (isProductionConfigured) {
    return {
      requestedMode: 'production',
      effectiveMode: 'production',
      isTestMode: false,
      isProductionConfigured: true,
      adsEnabled: true,
      appId: envAppId,
      bannerAdUnitId: envBannerId,
      interstitialAdUnitId: envInterstitialId,
      productionAppId: envAppId,
      productionBannerAdUnitId: envBannerId,
      productionInterstitialAdUnitId: envInterstitialId,
      interstitialFrequency: WORK_ENTRY_INTERSTITIAL_FREQUENCY,
      payrollInterstitialFrequency: PAYROLL_INTERSTITIAL_FREQUENCY,
      calculatorInterstitialFrequency: CALCULATOR_INTERSTITIAL_FREQUENCY,
      interstitialCooldownMs: INTERSTITIAL_COOLDOWN_MS,
    };
  }

  return {
    requestedMode: 'production',
    effectiveMode: 'production',
    isTestMode: false,
    isProductionConfigured: false,
    adsEnabled: false,
    appId: '',
    bannerAdUnitId: '',
    interstitialAdUnitId: '',
    productionAppId: '',
    productionBannerAdUnitId: '',
    productionInterstitialAdUnitId: '',
    interstitialFrequency: WORK_ENTRY_INTERSTITIAL_FREQUENCY,
    payrollInterstitialFrequency: PAYROLL_INTERSTITIAL_FREQUENCY,
    calculatorInterstitialFrequency: CALCULATOR_INTERSTITIAL_FREQUENCY,
    interstitialCooldownMs: INTERSTITIAL_COOLDOWN_MS,
  };
}

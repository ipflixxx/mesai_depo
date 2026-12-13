import {
  AD_COUNTER_STORAGE_KEY,
  CALCULATOR_INTERSTITIAL_FREQUENCY,
  INTERSTITIAL_AD_FREQUENCY,
  INTERSTITIAL_COOLDOWN_MS,
  PAYROLL_INTERSTITIAL_FREQUENCY,
  resolveAdMobConfig,
} from '../config/adConfig';
import {
  NativeAdShowResult,
  NativeBannerBoundsPayload,
  hideNativeBanner,
  initializeNativeAds,
  preloadNativeInterstitial,
  registerNativeBannerListeners,
  showNativeBanner,
  showNativeInterstitial,
  updateNativeBannerBounds,
} from '../native/mesaiAds';
import { isNativeAndroidPlatform } from '../native/mesaiUpdater';

export interface PersistentAdState {
  successfulSaveCount: number;
  payrollGenerateCount: number;
  calculatorSessionCount: number;
  lastInterstitialShownAt: number;
}

export type AdTriggerSource = 'work_entry' | 'payroll' | 'calculator';

export interface InterstitialAdOutcome {
  source: AdTriggerSource;
  count: number;
  shouldShow: boolean;
  shown: boolean;
  reason?: string;
}

export interface WorkEntryAdOutcome {
  saveCount: number;
  shouldShow: boolean;
  shown: boolean;
  reason?: string;
}

export interface PayrollAdOutcome {
  payrollCount: number;
  shouldShow: boolean;
  shown: boolean;
  reason?: string;
}

export interface CalculatorAdOutcome {
  sessionCount: number;
  duplicate?: boolean;
  shouldShow: boolean;
  shown: boolean;
  reason?: string;
}

export interface BannerAdSnapshot {
  loaded: boolean;
  heightCss: number;
  suppressed: boolean;
  activeSlotId: string | null;
}

export interface AdServiceNativeHooks {
  isNativeAndroid?: () => boolean;
  initAds?: (interstitialId: string, bannerId: string) => Promise<boolean>;
  preloadInterstitial?: () => Promise<void>;
  showInterstitial?: () => Promise<NativeAdShowResult>;
}

const DEFAULT_PERSISTENT_STATE: PersistentAdState = {
  successfulSaveCount: 0,
  payrollGenerateCount: 0,
  calculatorSessionCount: 0,
  lastInterstitialShownAt: 0,
};

let hasInitializedSdk = false;
let initPromise: Promise<boolean> | null = null;
let isShowInFlight = false;
const processedCalculatorSessions = new Set<string>();
const MAX_TRACKED_SESSIONS = 200;

let nativeHooks: AdServiceNativeHooks | null = null;

// Banner state & modal/keyboard suppression state
const bannerSnapshot: BannerAdSnapshot = {
  loaded: false,
  heightCss: 0,
  suppressed: false,
  activeSlotId: null,
};
const suppressionSources = new Set<string>();
const bannerListeners = new Set<(snapshot: BannerAdSnapshot) => void>();
let bannerNativeListenersRegistered = false;
let bannerNativeListenerCleanup: (() => Promise<void>) | null = null;

function notifyBannerListeners(): void {
  const copy: BannerAdSnapshot = { ...bannerSnapshot };
  for (const listener of bannerListeners) {
    listener(copy);
  }
}

function checkIsNativeAndroid(): boolean {
  if (nativeHooks?.isNativeAndroid) {
    return nativeHooks.isNativeAndroid();
  }
  return isNativeAndroidPlatform();
}

function normalizeNonNegativeInt(val: unknown): number {
  const n = Number(val);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

function normalizeTimestamp(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function readPersistentAdState(): PersistentAdState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_PERSISTENT_STATE };
  }
  try {
    const raw = window.localStorage.getItem(AD_COUNTER_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PERSISTENT_STATE };
    const parsed = JSON.parse(raw) as Partial<PersistentAdState>;
    return {
      successfulSaveCount: normalizeNonNegativeInt(parsed?.successfulSaveCount),
      payrollGenerateCount: normalizeNonNegativeInt(parsed?.payrollGenerateCount),
      calculatorSessionCount: normalizeNonNegativeInt(parsed?.calculatorSessionCount),
      lastInterstitialShownAt: normalizeTimestamp(parsed?.lastInterstitialShownAt),
    };
  } catch {
    return { ...DEFAULT_PERSISTENT_STATE };
  }
}

function writePersistentAdState(state: PersistentAdState): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(AD_COUNTER_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors so core user flows never fail
  }
}

export function getSuccessfulSaveCount(): number {
  return readPersistentAdState().successfulSaveCount;
}

export function getPayrollGenerateCount(): number {
  return readPersistentAdState().payrollGenerateCount;
}

export function getCalculatorSessionCount(): number {
  return readPersistentAdState().calculatorSessionCount;
}

export function getLastInterstitialShownAt(): number {
  return readPersistentAdState().lastInterstitialShownAt;
}

export function incrementSuccessfulSaveCount(): number {
  const state = readPersistentAdState();
  const nextCount = state.successfulSaveCount + 1;
  writePersistentAdState({ ...state, successfulSaveCount: nextCount });
  return nextCount;
}

function incrementPayrollGenerateCount(): number {
  const state = readPersistentAdState();
  const nextCount = state.payrollGenerateCount + 1;
  writePersistentAdState({ ...state, payrollGenerateCount: nextCount });
  return nextCount;
}

function incrementCalculatorSessionCount(): number {
  const state = readPersistentAdState();
  const nextCount = state.calculatorSessionCount + 1;
  writePersistentAdState({ ...state, calculatorSessionCount: nextCount });
  return nextCount;
}

function recordLastInterstitialShownAt(timestampMs: number): void {
  const state = readPersistentAdState();
  writePersistentAdState({
    ...state,
    lastInterstitialShownAt: Math.max(0, timestampMs),
  });
}

export function shouldShowInterstitialForCount(
  count: number,
  frequency: number = INTERSTITIAL_AD_FREQUENCY
): boolean {
  return Number.isInteger(count) && count > 0 && frequency > 0 && count % frequency === 0;
}

export function isInterstitialCooldownActive(
  nowMs: number = Date.now(),
  cooldownMs: number = INTERSTITIAL_COOLDOWN_MS
): boolean {
  const lastShownAt = getLastInterstitialShownAt();
  if (lastShownAt <= 0 || cooldownMs <= 0) return false;
  const elapsed = nowMs - lastShownAt;
  return elapsed >= 0 && elapsed < cooldownMs;
}

export async function initAdsIfNeeded(): Promise<boolean> {
  if (!checkIsNativeAndroid()) return false;

  const config = resolveAdMobConfig();
  if (!config.adsEnabled) return false;

  if (nativeHooks?.initAds) {
    return nativeHooks.initAds(config.interstitialAdUnitId, config.bannerAdUnitId);
  }

  if (hasInitializedSdk) {
    return true;
  }

  if (initPromise) {
    return initPromise;
  }

  initPromise = initializeNativeAds(config.interstitialAdUnitId, config.bannerAdUnitId)
    .then((res) => {
      hasInitializedSdk = Boolean(res.initialized);
      return hasInitializedSdk;
    })
    .catch(() => false)
    .finally(() => {
      initPromise = null;
    });

  return initPromise;
}

function quietPreloadIfEligible(): void {
  const config = resolveAdMobConfig();
  if (!checkIsNativeAndroid() || !config.adsEnabled) return;
  if (nativeHooks?.preloadInterstitial) {
    void nativeHooks.preloadInterstitial();
    return;
  }
  void initAdsIfNeeded().then((ok) => {
    if (ok) {
      void preloadNativeInterstitial();
    }
  });
}

async function tryShowInterstitial(
  source: AdTriggerSource,
  count: number,
  shouldShow: boolean,
  nowMs: number
): Promise<InterstitialAdOutcome> {
  const config = resolveAdMobConfig();

  if (!shouldShow) {
    quietPreloadIfEligible();
    return { source, count, shouldShow: false, shown: false };
  }

  if (!checkIsNativeAndroid()) {
    return { source, count, shouldShow: true, shown: false, reason: 'not_native_android' };
  }

  if (!config.adsEnabled) {
    return {
      source,
      count,
      shouldShow: true,
      shown: false,
      reason: 'ads_disabled_missing_prod_ids',
    };
  }

  if (isShowInFlight) {
    return { source, count, shouldShow: true, shown: false, reason: 'already_showing' };
  }

  if (isInterstitialCooldownActive(nowMs, config.interstitialCooldownMs)) {
    quietPreloadIfEligible();
    return { source, count, shouldShow: true, shown: false, reason: 'cooldown_active' };
  }

  isShowInFlight = true;
  try {
    const initialized = await initAdsIfNeeded();
    if (!initialized) {
      return { source, count, shouldShow: true, shown: false, reason: 'sdk_not_initialized' };
    }
    const result = nativeHooks?.showInterstitial
      ? await nativeHooks.showInterstitial()
      : await showNativeInterstitial();

    if (result.shown) {
      recordLastInterstitialShownAt(nowMs);
    }

    return {
      source,
      count,
      shouldShow: true,
      shown: result.shown,
      reason: result.reason,
    };
  } catch {
    return { source, count, shouldShow: true, shown: false, reason: 'unexpected_error' };
  } finally {
    isShowInFlight = false;
  }
}

export async function recordSuccessfulWorkEntrySave(options?: {
  nowMs?: number;
}): Promise<WorkEntryAdOutcome> {
  const saveCount = incrementSuccessfulSaveCount();
  const config = resolveAdMobConfig();
  const shouldShow = shouldShowInterstitialForCount(saveCount, config.interstitialFrequency);
  const nowMs = options?.nowMs ?? Date.now();
  const outcome = await tryShowInterstitial('work_entry', saveCount, shouldShow, nowMs);
  return {
    saveCount,
    shouldShow: outcome.shouldShow,
    shown: outcome.shown,
    reason: outcome.reason,
  };
}

export async function recordSuccessfulPayrollGenerate(options?: {
  nowMs?: number;
}): Promise<PayrollAdOutcome> {
  const payrollCount = incrementPayrollGenerateCount();
  const config = resolveAdMobConfig();
  const shouldShow = shouldShowInterstitialForCount(
    payrollCount,
    config.payrollInterstitialFrequency || PAYROLL_INTERSTITIAL_FREQUENCY
  );
  const nowMs = options?.nowMs ?? Date.now();
  const outcome = await tryShowInterstitial('payroll', payrollCount, shouldShow, nowMs);
  return {
    payrollCount,
    shouldShow: outcome.shouldShow,
    shown: outcome.shown,
    reason: outcome.reason,
  };
}

export async function recordCompletedCalculatorSession(
  sessionId: string,
  options?: { nowMs?: number }
): Promise<CalculatorAdOutcome> {
  const trimmedId = sessionId.trim();
  if (!trimmedId || processedCalculatorSessions.has(trimmedId)) {
    return {
      sessionCount: getCalculatorSessionCount(),
      duplicate: true,
      shouldShow: false,
      shown: false,
      reason: 'duplicate_session',
    };
  }

  processedCalculatorSessions.add(trimmedId);
  if (processedCalculatorSessions.size > MAX_TRACKED_SESSIONS) {
    const oldest = processedCalculatorSessions.values().next().value;
    if (oldest) {
      processedCalculatorSessions.delete(oldest);
    }
  }

  const sessionCount = incrementCalculatorSessionCount();
  const config = resolveAdMobConfig();
  const shouldShow = shouldShowInterstitialForCount(
    sessionCount,
    config.calculatorInterstitialFrequency || CALCULATOR_INTERSTITIAL_FREQUENCY
  );
  const nowMs = options?.nowMs ?? Date.now();
  const outcome = await tryShowInterstitial('calculator', sessionCount, shouldShow, nowMs);
  return {
    sessionCount,
    shouldShow: outcome.shouldShow,
    shown: outcome.shown,
    reason: outcome.reason,
  };
}

// ---------------------------------------------------------------------------
// Adaptive Banner controller
// ---------------------------------------------------------------------------

async function ensureBannerListenersRegistered(): Promise<void> {
  if (bannerNativeListenersRegistered || !checkIsNativeAndroid()) return;
  bannerNativeListenersRegistered = true;
  bannerNativeListenerCleanup = await registerNativeBannerListeners({
    onLoaded: (event) => {
      bannerSnapshot.loaded = Boolean(event.loaded && event.heightCss > 0);
      bannerSnapshot.heightCss = bannerSnapshot.loaded ? Math.ceil(event.heightCss) : 0;
      notifyBannerListeners();
    },
    onFailed: () => {
      bannerSnapshot.loaded = false;
      bannerSnapshot.heightCss = 0;
      notifyBannerListeners();
    },
  });
}

export function getBannerSnapshot(): BannerAdSnapshot {
  return { ...bannerSnapshot };
}

export function subscribeBannerState(listener: (snapshot: BannerAdSnapshot) => void): () => void {
  bannerListeners.add(listener);
  listener({ ...bannerSnapshot });
  return () => {
    bannerListeners.delete(listener);
  };
}

export function setBannerSuppressed(sourceKey: string, suppressed: boolean): void {
  const prev = bannerSnapshot.suppressed;
  if (suppressed) {
    suppressionSources.add(sourceKey);
  } else {
    suppressionSources.delete(sourceKey);
  }
  const next = suppressionSources.size > 0;
  bannerSnapshot.suppressed = next;
  if (prev !== next) {
    if (next) {
      void hideNativeBanner();
    }
    notifyBannerListeners();
  }
}

export async function showAdaptiveBannerForSlot(
  slotId: string,
  bounds: Omit<NativeBannerBoundsPayload, 'adUnitId' | 'visible'>
): Promise<void> {
  if (!checkIsNativeAndroid()) return;
  const config = resolveAdMobConfig();
  if (!config.adsEnabled || !config.bannerAdUnitId) return;

  bannerSnapshot.activeSlotId = slotId;
  await ensureBannerListenersRegistered();

  if (bannerSnapshot.suppressed) {
    await hideNativeBanner();
    return;
  }

  const res = await showNativeBanner({
    adUnitId: config.bannerAdUnitId,
    ...bounds,
    visible: !bannerSnapshot.suppressed,
  });

  if (bannerSnapshot.activeSlotId !== slotId) return;

  const nextLoaded = Boolean(res.loaded && res.heightCss > 0);
  const nextHeight = nextLoaded ? Math.ceil(res.heightCss) : 0;
  if (bannerSnapshot.loaded !== nextLoaded || bannerSnapshot.heightCss !== nextHeight) {
    bannerSnapshot.loaded = nextLoaded;
    bannerSnapshot.heightCss = nextHeight;
    notifyBannerListeners();
  }
}

export async function updateAdaptiveBannerSlotBounds(
  slotId: string,
  bounds: Omit<NativeBannerBoundsPayload, 'adUnitId' | 'visible'>
): Promise<void> {
  if (!checkIsNativeAndroid()) return;
  if (bannerSnapshot.activeSlotId !== slotId) return;
  await updateNativeBannerBounds({
    ...bounds,
    visible: !bannerSnapshot.suppressed,
  });
}

export async function hideAdaptiveBannerForSlot(slotId: string): Promise<void> {
  if (bannerSnapshot.activeSlotId !== slotId) return;
  bannerSnapshot.activeSlotId = null;
  if (checkIsNativeAndroid()) {
    await hideNativeBanner();
  }
}

// ---------------------------------------------------------------------------
// Test helpers (no-op in app runtime unless explicitly called in unit tests)
// ---------------------------------------------------------------------------

export function _setAdServiceTestHooks(hooks: AdServiceNativeHooks | null): void {
  nativeHooks = hooks;
}

export function _resetAdServiceRuntimeForTests(): void {
  hasInitializedSdk = false;
  initPromise = null;
  isShowInFlight = false;
  processedCalculatorSessions.clear();
  suppressionSources.clear();
  bannerSnapshot.loaded = false;
  bannerSnapshot.heightCss = 0;
  bannerSnapshot.suppressed = false;
  bannerSnapshot.activeSlotId = null;
  nativeHooks = null;
  if (bannerNativeListenerCleanup) {
    void bannerNativeListenerCleanup();
    bannerNativeListenerCleanup = null;
  }
  bannerNativeListenersRegistered = false;
}

export const adService = {
  readPersistentAdState,
  getSuccessfulSaveCount,
  getPayrollGenerateCount,
  getCalculatorSessionCount,
  getLastInterstitialShownAt,
  incrementSuccessfulSaveCount,
  shouldShowInterstitialForCount,
  isInterstitialCooldownActive,
  initAdsIfNeeded,
  recordSuccessfulWorkEntrySave,
  recordSuccessfulPayrollGenerate,
  recordCompletedCalculatorSession,
  getBannerSnapshot,
  subscribeBannerState,
  setBannerSuppressed,
  showAdaptiveBannerForSlot,
  updateAdaptiveBannerSlotBounds,
  hideAdaptiveBannerForSlot,
};

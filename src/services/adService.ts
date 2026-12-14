import {
  AD_COUNTER_STORAGE_KEY,
  CALCULATOR_INTERSTITIAL_FREQUENCY,
  INTERSTITIAL_AD_FREQUENCY,
  INTERSTITIAL_COOLDOWN_MS,
  PAYROLL_INTERSTITIAL_FREQUENCY,
  resolveAdMobConfig,
} from '../config/adConfig';
import {
  AdErrorCategory,
  NativeAdInspectorResult,
  NativeAdShowResult,
  NativeBannerBoundsPayload,
  NativeBannerFailedEvent,
  NativeBannerShowResult,
  hideNativeBanner,
  initializeNativeAds,
  openNativeAdInspector,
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

export interface BannerAdErrorDiagnostic {
  code?: number;
  category: AdErrorCategory;
  domain?: string;
  message?: string;
  responseId?: string;
  timestamp: number;
}

export interface BannerAdSnapshot {
  loaded: boolean;
  heightCss: number;
  suppressed: boolean;
  activeSlotId: string | null;
  lastError?: BannerAdErrorDiagnostic | null;
}

export interface AdServiceNativeHooks {
  isNativeAndroid?: () => boolean;
  initAds?: (interstitialId: string, bannerId: string) => Promise<boolean>;
  preloadInterstitial?: () => Promise<void>;
  showInterstitial?: () => Promise<NativeAdShowResult>;
  showBanner?: (payload: NativeBannerBoundsPayload) => Promise<NativeBannerShowResult>;
  updateBannerBounds?: (payload: Omit<NativeBannerBoundsPayload, 'adUnitId'>) => Promise<void>;
  hideBanner?: () => Promise<void>;
  openAdInspector?: () => Promise<NativeAdInspectorResult>;
}

const DEFAULT_PERSISTENT_STATE: PersistentAdState = {
  successfulSaveCount: 0,
  payrollGenerateCount: 0,
  calculatorSessionCount: 0,
  lastInterstitialShownAt: 0,
};

const TRANSIENT_RETRY_DELAYS_MS = [15_000, 30_000, 60_000] as const;
const NO_FILL_RETRY_DELAYS_MS = [30_000, 60_000] as const;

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
  lastError: null,
};
const suppressionSources = new Set<string>();
const bannerListeners = new Set<(snapshot: BannerAdSnapshot) => void>();
let bannerNativeListenersRegistered = false;
let bannerNativeListenerCleanup: (() => Promise<void>) | null = null;
let bannerRetryTimer: ReturnType<typeof setTimeout> | null = null;
let bannerRetryAttempt = 0;
let lastBannerBounds: Omit<NativeBannerBoundsPayload, 'adUnitId' | 'visible'> | null = null;
let recoveryListenersBound = false;

export function classifyAdErrorCategory(
  errorCode?: number,
  reasonOrCategory?: string
): AdErrorCategory {
  if (
    reasonOrCategory === 'NO_FILL' ||
    reasonOrCategory === 'NETWORK_ERROR' ||
    reasonOrCategory === 'INVALID_REQUEST' ||
    reasonOrCategory === 'INTERNAL_ERROR' ||
    reasonOrCategory === 'APP_ID_MISSING'
  ) {
    return reasonOrCategory;
  }
  switch (errorCode) {
    case 0:
      return 'INTERNAL_ERROR';
    case 1:
      return 'INVALID_REQUEST';
    case 2:
      return 'NETWORK_ERROR';
    case 3:
    case 9:
      return 'NO_FILL';
    case 8:
      return 'APP_ID_MISSING';
    default:
      break;
  }
  const msg = (reasonOrCategory || '').toLowerCase();
  if (msg.includes('no fill') || msg.includes('no ad config')) return 'NO_FILL';
  if (msg.includes('network')) return 'NETWORK_ERROR';
  if (msg.includes('invalid')) return 'INVALID_REQUEST';
  if (msg.includes('internal')) return 'INTERNAL_ERROR';
  return 'UNKNOWN';
}

export function computeBannerRetryDelayMs(
  failedAttempt: number,
  category: AdErrorCategory
): number | null {
  if (!Number.isInteger(failedAttempt) || failedAttempt < 1) return null;
  if (category === 'INVALID_REQUEST' || category === 'APP_ID_MISSING') {
    return null;
  }
  const table = category === 'NO_FILL' ? NO_FILL_RETRY_DELAYS_MS : TRANSIENT_RETRY_DELAYS_MS;
  return failedAttempt <= table.length ? table[failedAttempt - 1] : null;
}

function clearBannerRetryTimer(): void {
  if (bannerRetryTimer !== null) {
    clearTimeout(bannerRetryTimer);
    bannerRetryTimer = null;
  }
}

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
      if (!hasInitializedSdk && res.error) {
        console.warn('[MesaiAds] SDK init failed:', res.error);
      }
      return hasInitializedSdk;
    })
    .catch((err) => {
      console.warn('[MesaiAds] SDK init exception:', err instanceof Error ? err.message : err);
      return false;
    })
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
    } else if (result.reason && result.reason !== 'already_showing') {
      console.warn(
        '[MesaiAds] Interstitial not shown:',
        JSON.stringify({
          source,
          code: result.errorCode,
          domain: result.domain,
          reason: result.reason,
        })
      );
    }

    return {
      source,
      count,
      shouldShow: true,
      shown: result.shown,
      reason: result.reason,
    };
  } catch (err) {
    console.warn(
      '[MesaiAds] Interstitial unexpected error:',
      err instanceof Error ? err.message : String(err)
    );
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

function handleNativeBannerLoaded(heightCss: number): void {
  clearBannerRetryTimer();
  bannerRetryAttempt = 0;
  bannerSnapshot.loaded = Boolean(heightCss > 0);
  bannerSnapshot.heightCss = bannerSnapshot.loaded ? Math.ceil(heightCss) : 0;
  bannerSnapshot.lastError = null;
  notifyBannerListeners();
}

function handleNativeBannerFailed(event: NativeBannerFailedEvent): void {
  const category = classifyAdErrorCategory(event.errorCode, event.category || event.message || event.reason);
  const diagnostic: BannerAdErrorDiagnostic = {
    code: event.errorCode,
    category,
    domain: event.domain,
    message: event.message || event.reason,
    responseId: event.responseId,
    timestamp: Date.now(),
  };

  console.warn('[MesaiAds] Banner failed to load:', JSON.stringify(diagnostic));

  bannerSnapshot.loaded = false;
  bannerSnapshot.heightCss = 0;
  bannerSnapshot.lastError = diagnostic;
  notifyBannerListeners();

  scheduleBannerRetryIfEligible(category);
}

function handleNativeInterstitialFailed(event: NativeBannerFailedEvent): void {
  const category = classifyAdErrorCategory(event.errorCode, event.category || event.message || event.reason);
  console.warn(
    '[MesaiAds] Interstitial failed to load:',
    JSON.stringify({
      code: event.errorCode,
      category,
      domain: event.domain,
      message: event.message || event.reason,
      responseId: event.responseId,
    })
  );
}

function scheduleBannerRetryIfEligible(category: AdErrorCategory): void {
  clearBannerRetryTimer();
  if (!bannerSnapshot.activeSlotId || bannerSnapshot.suppressed || !lastBannerBounds) {
    return;
  }
  bannerRetryAttempt += 1;
  const delayMs = computeBannerRetryDelayMs(bannerRetryAttempt, category);
  if (delayMs === null) {
    return;
  }
  const scheduledSlotId = bannerSnapshot.activeSlotId;
  bannerRetryTimer = setTimeout(() => {
    bannerRetryTimer = null;
    if (
      bannerSnapshot.activeSlotId === scheduledSlotId &&
      !bannerSnapshot.suppressed &&
      !bannerSnapshot.loaded &&
      lastBannerBounds
    ) {
      void showAdaptiveBannerForSlot(scheduledSlotId, lastBannerBounds);
    }
  }, delayMs);
}

function handleOnlineOrForegroundRecovery(): void {
  if (!checkIsNativeAndroid()) return;
  if (!bannerSnapshot.activeSlotId || bannerSnapshot.suppressed || bannerSnapshot.loaded) {
    return;
  }
  if (!lastBannerBounds) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  clearBannerRetryTimer();
  bannerRetryAttempt = 0;
  void showAdaptiveBannerForSlot(bannerSnapshot.activeSlotId, lastBannerBounds);
}

function bindRecoveryListenersOnce(): void {
  if (recoveryListenersBound) return;
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  recoveryListenersBound = true;
  window.addEventListener('online', handleOnlineOrForegroundRecovery);
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        handleOnlineOrForegroundRecovery();
      }
    });
  }
}

async function ensureBannerListenersRegistered(): Promise<void> {
  bindRecoveryListenersOnce();
  if (bannerNativeListenersRegistered || !checkIsNativeAndroid()) return;
  bannerNativeListenersRegistered = true;
  bannerNativeListenerCleanup = await registerNativeBannerListeners({
    onLoaded: (event) => {
      if (event.loaded && event.heightCss > 0) {
        handleNativeBannerLoaded(event.heightCss);
      }
    },
    onFailed: (event) => {
      handleNativeBannerFailed(event);
    },
    onInterstitialFailed: (event) => {
      handleNativeInterstitialFailed(event);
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
      clearBannerRetryTimer();
      void (nativeHooks?.hideBanner ? nativeHooks.hideBanner() : hideNativeBanner());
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

  if (bannerSnapshot.activeSlotId !== slotId) {
    clearBannerRetryTimer();
    bannerRetryAttempt = 0;
  }
  bannerSnapshot.activeSlotId = slotId;
  lastBannerBounds = { ...bounds };
  await ensureBannerListenersRegistered();

  if (bannerSnapshot.suppressed) {
    await (nativeHooks?.hideBanner ? nativeHooks.hideBanner() : hideNativeBanner());
    return;
  }

  const payload: NativeBannerBoundsPayload = {
    adUnitId: config.bannerAdUnitId,
    ...bounds,
    visible: !bannerSnapshot.suppressed,
  };
  const res = nativeHooks?.showBanner
    ? await nativeHooks.showBanner(payload)
    : await showNativeBanner(payload);

  if (bannerSnapshot.activeSlotId !== slotId) return;

  const nextLoaded = Boolean(res.loaded && res.heightCss > 0);
  const nextHeight = nextLoaded ? Math.ceil(res.heightCss) : 0;
  if (bannerSnapshot.loaded !== nextLoaded || bannerSnapshot.heightCss !== nextHeight) {
    bannerSnapshot.loaded = nextLoaded;
    bannerSnapshot.heightCss = nextHeight;
    if (nextLoaded) {
      bannerRetryAttempt = 0;
      clearBannerRetryTimer();
      bannerSnapshot.lastError = null;
    }
    notifyBannerListeners();
  }
}

export async function updateAdaptiveBannerSlotBounds(
  slotId: string,
  bounds: Omit<NativeBannerBoundsPayload, 'adUnitId' | 'visible'>
): Promise<void> {
  if (!checkIsNativeAndroid()) return;
  if (bannerSnapshot.activeSlotId !== slotId) return;
  lastBannerBounds = { ...bounds };
  const payload = {
    ...bounds,
    visible: !bannerSnapshot.suppressed,
  };
  await (nativeHooks?.updateBannerBounds
    ? nativeHooks.updateBannerBounds(payload)
    : updateNativeBannerBounds(payload));
}

export async function hideAdaptiveBannerForSlot(slotId: string): Promise<void> {
  if (bannerSnapshot.activeSlotId !== slotId) return;
  clearBannerRetryTimer();
  bannerRetryAttempt = 0;
  bannerSnapshot.activeSlotId = null;
  if (checkIsNativeAndroid()) {
    await (nativeHooks?.hideBanner ? nativeHooks.hideBanner() : hideNativeBanner());
  }
}

export async function openAdInspector(): Promise<NativeAdInspectorResult> {
  if (!checkIsNativeAndroid()) {
    return { opened: false, reason: 'not_native_android' };
  }
  await initAdsIfNeeded();
  if (nativeHooks?.openAdInspector) {
    return nativeHooks.openAdInspector();
  }
  return openNativeAdInspector();
}

// ---------------------------------------------------------------------------
// Test helpers (no-op in app runtime unless explicitly called in unit tests)
// ---------------------------------------------------------------------------

export function _setAdServiceTestHooks(hooks: AdServiceNativeHooks | null): void {
  nativeHooks = hooks;
}

export function _emitBannerFailedForTests(event: NativeBannerFailedEvent): void {
  handleNativeBannerFailed(event);
}

export function _emitBannerLoadedForTests(heightCss: number): void {
  handleNativeBannerLoaded(heightCss);
}

export function _resetAdServiceRuntimeForTests(): void {
  clearBannerRetryTimer();
  bannerRetryAttempt = 0;
  lastBannerBounds = null;
  hasInitializedSdk = false;
  initPromise = null;
  isShowInFlight = false;
  processedCalculatorSessions.clear();
  suppressionSources.clear();
  bannerSnapshot.loaded = false;
  bannerSnapshot.heightCss = 0;
  bannerSnapshot.suppressed = false;
  bannerSnapshot.activeSlotId = null;
  bannerSnapshot.lastError = null;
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
  openAdInspector,
};

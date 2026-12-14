import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { BenefitsEngine } from '../src/benefits/BenefitsEngine';
import { SickPayInput, UnemploymentInput } from '../src/benefits/types';
import {
  AD_COUNTER_STORAGE_KEY,
  ADMOB_IS_TEST_MODE,
  ADMOB_PROFILES,
  CALCULATOR_INTERSTITIAL_FREQUENCY,
  INTERSTITIAL_AD_FREQUENCY,
  INTERSTITIAL_COOLDOWN_MS,
  PAYROLL_INTERSTITIAL_FREQUENCY,
  PRODUCTION_ADMOB_APP_ID,
  PRODUCTION_BANNER_AD_UNIT_ID,
  PRODUCTION_INTERSTITIAL_AD_UNIT_ID,
  WORK_ENTRY_INTERSTITIAL_FREQUENCY,
  resolveAdMobConfig,
} from '../src/config/adConfig';
import { APP_ID, APP_VERSION_CODE, APP_VERSION_NAME } from '../src/config/appInfo';
import { DEFAULT_COUNTRY_SETTINGS } from '../src/country/CountryManager';
import { getTranslations, SUPPORTED_LANGUAGES } from '../src/i18n';
import {
  _emitBannerFailedForTests,
  _emitBannerLoadedForTests,
  _resetAdServiceRuntimeForTests,
  _setAdServiceTestHooks,
  adService,
  classifyAdErrorCategory,
  computeBannerRetryDelayMs,
} from '../src/services/adService';
import { releaseCanvasMemory, revokePreviewObjectUrl } from '../src/utils/exportUtils';
import { isOfficialHoliday } from '../src/services/holidayService';
import { buildPayrollReport } from '../src/services/payrollPdfService';
import { loadSettingsSync } from '../src/services/storageService';
import { TaxCalculationEngine } from '../src/tax/TaxCalculationEngine';
import { TurkeyTaxCalculator } from '../src/tax/calculators/TurkeyTaxCalculator';
import { USTaxCalculator } from '../src/tax/calculators/USTaxCalculator';
import { UserSettings, WorkEntry } from '../src/types/mesai';
import {
  calculateEntryPreview,
  calculateHourlyRate,
  DEFAULT_OVERTIME_RATES,
  DEFAULT_SETTINGS,
  filterEntriesForActiveProfile,
  getConfiguredRateForDate,
  getEffectiveWorkdays,
  getTodayDateString,
  getWeekStartKey,
  recalculateAllEntries,
  resolveOvertimeMultiplier,
  summarizeEntries,
  summarizeOvertimeByRate,
} from '../src/utils/calculations';
import {
  computeNetShiftMinutes,
  createDefaultWorkSchedule,
  normalizeWorkScheduleSettings,
  resolvePlannedScheduleForDate,
  resolveScheduledShiftWindowAtTimestamp,
} from '../src/utils/workSchedule';

function installMockWindowStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const localStorage = {
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      store.set(key, String(value));
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    clear(): void {
      store.clear();
    },
  };
  (globalThis as unknown as { window: { localStorage: typeof localStorage } }).window = {
    localStorage,
  };
  return store;
}

test('AdMob production configuration uses live App/Banner/Interstitial IDs and updated frequencies', async () => {
  assert.equal(ADMOB_IS_TEST_MODE, false);
  assert.equal(WORK_ENTRY_INTERSTITIAL_FREQUENCY, 1);
  assert.equal(PAYROLL_INTERSTITIAL_FREQUENCY, 1);
  assert.equal(CALCULATOR_INTERSTITIAL_FREQUENCY, 2);
  assert.equal(INTERSTITIAL_AD_FREQUENCY, 1);
  assert.equal(INTERSTITIAL_COOLDOWN_MS, 60_000);
  assert.equal(PRODUCTION_ADMOB_APP_ID, 'ca-app-pub-6163614817121854~5113437207');
  assert.equal(PRODUCTION_BANNER_AD_UNIT_ID, 'ca-app-pub-6163614817121854/7629148233');
  assert.equal(PRODUCTION_INTERSTITIAL_AD_UNIT_ID, 'ca-app-pub-6163614817121854/2682714980');

  assert.equal(ADMOB_PROFILES.production.appId, 'ca-app-pub-6163614817121854~5113437207');
  assert.equal(
    ADMOB_PROFILES.production.bannerAdUnitId,
    'ca-app-pub-6163614817121854/7629148233'
  );
  assert.equal(
    ADMOB_PROFILES.production.interstitialAdUnitId,
    'ca-app-pub-6163614817121854/2682714980'
  );
  assert.equal(
    ADMOB_PROFILES.test.interstitialAdUnitId,
    'ca-app-pub-3940256099942544/1033173712'
  );

  const resolved = resolveAdMobConfig({});
  assert.equal(resolved.effectiveMode, 'production');
  assert.equal(resolved.isTestMode, false);
  assert.equal(resolved.adsEnabled, true);
  assert.equal(resolved.appId, 'ca-app-pub-6163614817121854~5113437207');
  assert.equal(resolved.bannerAdUnitId, 'ca-app-pub-6163614817121854/7629148233');
  assert.equal(resolved.interstitialAdUnitId, 'ca-app-pub-6163614817121854/2682714980');
  assert.equal(resolved.interstitialFrequency, 1);
  assert.equal(resolved.payrollInterstitialFrequency, 1);
  assert.equal(resolved.calculatorInterstitialFrequency, 2);
  assert.equal(resolved.interstitialCooldownMs, 60_000);
  assert.equal(AD_COUNTER_STORAGE_KEY, 'mesai_ad_state_v1');

  // Legacy web runtime safely skips native ads without corrupting counters
  _resetAdServiceRuntimeForTests();
  const store = installMockWindowStorage({
    [AD_COUNTER_STORAGE_KEY]: JSON.stringify({ successfulSaveCount: 4 }),
  });

  const webSave = await adService.recordSuccessfulWorkEntrySave({ nowMs: 1_000_000 });
  assert.equal(webSave.saveCount, 5);
  assert.equal(webSave.shouldShow, true);
  assert.equal(webSave.shown, false);
  assert.equal(webSave.reason, 'not_native_android');
  assert.equal(adService.getSuccessfulSaveCount(), 5);

  const persisted = JSON.parse(store.get('mesai_ad_state_v1') || '{}');
  assert.equal(persisted.successfulSaveCount, 5);
});

test('Interstitial frequencies, 60s shared cooldown, calculator deduplication, and single-flight lock work reliably', async () => {
  _resetAdServiceRuntimeForTests();
  const store = installMockWindowStorage();
  let nativeShowCount = 0;

  _setAdServiceTestHooks({
    isNativeAndroid: () => true,
    initAds: async () => true,
    preloadInterstitial: async () => undefined,
    showInterstitial: async () => {
      nativeShowCount += 1;
      return { shown: true };
    },
  });

  try {
    // 1. Work entry triggers 1-in-1 when outside cooldown
    const w1 = await adService.recordSuccessfulWorkEntrySave({ nowMs: 100_000 });
    assert.equal(w1.saveCount, 1);
    assert.equal(w1.shouldShow, true);
    assert.equal(w1.shown, true);
    assert.equal(nativeShowCount, 1);

    // 2. Payroll within 60s cooldown does NOT show a second ad
    const p1 = await adService.recordSuccessfulPayrollGenerate({ nowMs: 130_000 });
    assert.equal(p1.payrollCount, 1);
    assert.equal(p1.shouldShow, true);
    assert.equal(p1.shown, false);
    assert.equal(p1.reason, 'cooldown_active');
    assert.equal(nativeShowCount, 1);

    // 3. Payroll at >= 60s shows successfully
    const p2 = await adService.recordSuccessfulPayrollGenerate({ nowMs: 165_000 });
    assert.equal(p2.payrollCount, 2);
    assert.equal(p2.shouldShow, true);
    assert.equal(p2.shown, true);
    assert.equal(nativeShowCount, 2);

    // 4. Calculator sessions: 1st does NOT show; duplicate sessionId is ignored; 2nd shows after 60s
    const c1 = await adService.recordCompletedCalculatorSession('calc:brut-net:1', {
      nowMs: 250_000,
    });
    assert.equal(c1.sessionCount, 1);
    assert.equal(c1.shouldShow, false);
    assert.equal(c1.shown, false);

    const c1Dup = await adService.recordCompletedCalculatorSession('calc:brut-net:1', {
      nowMs: 251_000,
    });
    assert.equal(c1Dup.duplicate, true);
    assert.equal(c1Dup.sessionCount, 1);
    assert.equal(c1Dup.shouldShow, false);

    const c2 = await adService.recordCompletedCalculatorSession('calc:issizlik:2', {
      nowMs: 260_000,
    });
    assert.equal(c2.sessionCount, 2);
    assert.equal(c2.shouldShow, true);
    assert.equal(c2.shown, true);
    assert.equal(nativeShowCount, 3);

    // 5. Verify persisted counters & cooldown timestamp in mesai_ad_state_v1
    const savedState = JSON.parse(store.get('mesai_ad_state_v1') || '{}');
    assert.equal(savedState.successfulSaveCount, 1);
    assert.equal(savedState.payrollGenerateCount, 2);
    assert.equal(savedState.calculatorSessionCount, 2);
    assert.equal(savedState.lastInterstitialShownAt, 260_000);

    // 6. Single-flight lock prevents overlapping interstitial calls
    let releaseAd!: () => void;
    _setAdServiceTestHooks({
      isNativeAndroid: () => true,
      initAds: async () => true,
      showInterstitial: () =>
        new Promise((resolve) => {
          releaseAd = () => resolve({ shown: true });
        }),
    });

    const firstInFlight = adService.recordSuccessfulWorkEntrySave({ nowMs: 400_000 });
    await new Promise((r) => setTimeout(r, 10));
    const concurrentCall = await adService.recordSuccessfulPayrollGenerate({ nowMs: 400_100 });
    assert.equal(concurrentCall.shown, false);
    assert.equal(concurrentCall.reason, 'already_showing');

    releaseAd();
    const finished = await firstInFlight;
    assert.equal(finished.shown, true);
  } finally {
    _resetAdServiceRuntimeForTests();
  }
});

test('Version constants match 1.0.17 (10017) and com.mesai.app', () => {
  assert.equal(APP_ID, 'com.mesai.app');
  assert.equal(APP_VERSION_NAME, '1.0.17');
  assert.equal(APP_VERSION_CODE, 10017);
});

test('Turkey 2026 tax calculator preserves statutory SGK, stamp exemption, and min-wage exemption', () => {
  const minWage = TurkeyTaxCalculator.calculateFromAnnualGross(33030 * 12, DEFAULT_COUNTRY_SETTINGS);
  assert.equal(minWage.currency, 'TRY');
  assert.equal(minWage.monthlyIncomeTax, 0);
  assert.equal(minWage.monthlyOtherDeductions, 0);
  assert.ok(Math.abs(minWage.monthlySocialSecurity - 33030 * 0.15) < 0.01);
  assert.ok(Math.abs(minWage.monthlyNet - 28075.5) < 0.01);

  const mid = TurkeyTaxCalculator.calculateFromAnnualGross(50000 * 12, DEFAULT_COUNTRY_SETTINGS);
  assert.ok(mid.annualNet > 0 && mid.annualNet < 50000 * 12);
  assert.ok(Math.abs(mid.annualGross - mid.monthlyGross * 12) < 0.01);
  assert.ok(Math.abs(mid.annualNet - mid.monthlyNet * 12) < 0.01);
});

test('Monthly and annual periods return exact consistent figures across all supported countries', () => {
  const cases = [
    { country: 'TR' as const, monthly: 50000 },
    { country: 'DE' as const, monthly: 5000 },
    { country: 'GB' as const, monthly: 4000 },
    { country: 'US' as const, monthly: 6500 },
    { country: 'FR' as const, monthly: 4500 },
    { country: 'NL' as const, monthly: 5000 },
  ];

  for (const c of cases) {
    const monthlyRes = TaxCalculationEngine.calculate({
      amount: c.monthly,
      period: 'monthly',
      mode: 'gross',
      country: c.country,
      countrySettings: DEFAULT_COUNTRY_SETTINGS,
    });
    const annualRes = TaxCalculationEngine.calculate({
      amount: c.monthly * 12,
      period: 'annual',
      mode: 'gross',
      country: c.country,
      countrySettings: DEFAULT_COUNTRY_SETTINGS,
    });

    assert.equal(monthlyRes.supported, true);
    assert.ok(Math.abs(monthlyRes.annualGross - annualRes.annualGross) < 0.01);
    assert.ok(Math.abs(monthlyRes.annualNet - annualRes.annualNet) < 0.01);
    assert.ok(Math.abs(annualRes.annualNet - annualRes.monthlyNet * 12) < 0.01);
    assert.ok(Math.abs(annualRes.annualIncomeTax - annualRes.monthlyIncomeTax * 12) < 0.01);

    // Net -> Gross round-trip check
    const reversed = TaxCalculationEngine.calculate({
      amount: annualRes.annualNet,
      period: 'annual',
      mode: 'net',
      country: c.country,
      countrySettings: DEFAULT_COUNTRY_SETTINGS,
    });
    assert.ok(
      Math.abs(reversed.annualGross - c.monthly * 12) < 5,
      `Net->Gross mismatch for ${c.country}: expected ${c.monthly * 12}, got ${reversed.annualGross}`
    );
  }
});

test('Germany Tax Classes V and VI emit de_class_approx partialNoticeKey', () => {
  for (const cls of [1, 2, 3, 4, 5, 6] as const) {
    const res = TaxCalculationEngine.calculate({
      amount: 60000,
      period: 'annual',
      mode: 'gross',
      country: 'DE',
      countrySettings: { ...DEFAULT_COUNTRY_SETTINGS, deTaxClass: cls },
    });
    if (cls === 5 || cls === 6) {
      assert.equal(res.partialNoticeKey, 'de_class_approx');
    } else {
      assert.equal(res.partialNoticeKey, undefined);
    }
  }
});

test('US 2026 state taxes apply verified rates, exemptions, distinct NY MFJ brackets, and notices', () => {
  const getStateTax = (
    usStateCode: typeof DEFAULT_COUNTRY_SETTINGS.usStateCode,
    annualGross: number,
    usFilingStatus: 'single' | 'married_joint' = 'single'
  ) => {
    const res = USTaxCalculator.calculateFromAnnualGross(annualGross, {
      ...DEFAULT_COUNTRY_SETTINGS,
      usStateCode,
      usFilingStatus,
    });
    const stateItem = res.breakdown.find((b) => b.key === 'us_state_tax');
    return {
      res,
      stateTax: stateItem?.annualAmount ?? 0,
    };
  };

  // Texas: $0 state tax, no partial notice
  const tx = getStateTax('TX', 100000);
  assert.equal(tx.stateTax, 0);
  assert.equal(tx.res.partialNoticeKey, undefined);

  // Indiana 2026: 2.95% on (100,000 - 1,000) = 2,920.50; us_state_approx notice
  const ind = getStateTax('IN', 100000, 'single');
  assert.ok(Math.abs(ind.stateTax - (100000 - 1000) * 0.0295) < 0.01);
  assert.equal(ind.res.partialNoticeKey, 'us_state_approx');

  // Georgia 2026 HB 463: 4.99% after $15,000 Single / $30,000 MFJ standard deduction
  const gaSingle = getStateTax('GA', 100000, 'single');
  assert.ok(Math.abs(gaSingle.stateTax - (100000 - 15000) * 0.0499) < 0.01);
  const gaMfj = getStateTax('GA', 100000, 'married_joint');
  assert.ok(Math.abs(gaMfj.stateTax - (100000 - 30000) * 0.0499) < 0.01);

  // Illinois 2026: 4.95% after $2,925 exemption <= $250k, $0 exemption > $250k
  const ilLow = getStateTax('IL', 100000, 'single');
  assert.ok(Math.abs(ilLow.stateTax - (100000 - 2925) * 0.0495) < 0.01);
  const ilHigh = getStateTax('IL', 300000, 'single');
  assert.ok(Math.abs(ilHigh.stateTax - 300000 * 0.0495) < 0.01);

  // Michigan 2026: 4.25% after $5,900 exemption; us_state_approx
  const mi = getStateTax('MI', 100000, 'single');
  assert.ok(Math.abs(mi.stateTax - (100000 - 5900) * 0.0425) < 0.01);
  assert.equal(mi.res.partialNoticeKey, 'us_state_approx');

  // North Carolina 2026: 3.99% after $12,750 Single std deduction
  const nc = getStateTax('NC', 100000, 'single');
  assert.ok(Math.abs(nc.stateTax - (100000 - 12750) * 0.0399) < 0.01);

  // Pennsylvania 2026: 3.07% on full gross, us_state_approx
  const pa = getStateTax('PA', 100000, 'single');
  assert.ok(Math.abs(pa.stateTax - 100000 * 0.0307) < 0.01);
  assert.equal(pa.res.partialNoticeKey, 'us_state_approx');

  // California 2026: $5,900 deduction + 1% MHSA surcharge over $1,000,000 taxable
  const caLow = getStateTax('CA', 5900, 'single');
  assert.equal(caLow.stateTax, 0);
  const caHigh = getStateTax('CA', 1200000, 'single');
  assert.equal(caHigh.res.partialNoticeKey, 'us_state_approx');
  assert.ok(caHigh.stateTax > 100000);

  // Massachusetts 2026: $4,400 exemption + 5% + 4% surtax above $1,107,750
  const maSur = getStateTax('MA', 1200000, 'single');
  const maTaxable = 1200000 - 4400;
  const maExpected = maTaxable * 0.05 + (maTaxable - 1107750) * 0.04;
  assert.ok(Math.abs(maSur.stateTax - maExpected) < 0.01);

  // New York 2026: Pub. NYS-50-T-NYS (1/26) distinct MFJ vs Single & us_ny_local_excluded notice
  const nySingle = getStateTax('NY', 100000, 'single');
  const nyMfj = getStateTax('NY', 100000, 'married_joint');
  assert.equal(nySingle.res.partialNoticeKey, 'us_ny_local_excluded');
  assert.equal(nyMfj.res.partialNoticeKey, 'us_ny_local_excluded');
  assert.ok(nyMfj.stateTax < nySingle.stateTax);

  // OTHER state: $0 state tax and us_state_unverified warning
  const other = getStateTax('OTHER', 100000, 'single');
  assert.equal(other.stateTax, 0);
  assert.equal(other.res.partialNoticeKey, 'us_state_unverified');
});

test('Legacy TR user settings without country field preserve TR and TRY', () => {
  installMockWindowStorage({
    mesai_user_settings_v1: JSON.stringify({
      userName: 'Ahmet',
      monthlySalary: 42000,
      currency: 'TRY',
      onboardingCompleted: true,
    }),
  });

  const loaded = loadSettingsSync();
  assert.equal(loaded.country, 'TR');
  assert.equal(loaded.currency, 'TRY');
  assert.equal(loaded.monthlySalary, 42000);
});

test('All 10 supported locales provide non-empty new warning & calculator keys', () => {
  for (const lang of SUPPORTED_LANGUAGES) {
    const tr = getTranslations(lang.code);
    assert.ok(tr.calculators.overtimeGeneralNote.length > 10, lang.code);
    assert.ok(tr.calculators.unsupportedCountryTitle.length > 5, lang.code);
    assert.ok(tr.calculators.unsupportedCountryNotice.includes('{country}'), lang.code);
    assert.ok(tr.countries.usNyLocalExcludedNote.length > 10, lang.code);
    assert.ok(tr.countries.usStateApproxNote.length > 10, lang.code);
    assert.ok(tr.countries.deClassApproxNote.length > 10, lang.code);
    assert.ok(tr.dashboard.rate75.length > 2, lang.code);
    assert.ok(tr.calendar.legend75.length > 2, lang.code);
    assert.ok(tr.calendar.rate75Title.length > 2, lang.code);
    assert.ok(tr.earningsPage.from75.length > 2, lang.code);
    assert.ok(tr.stats.rateBreakdownTitle.length > 3, lang.code);
    assert.ok(tr.stats.rate50Label.length > 2, lang.code);
    assert.ok(tr.stats.rate75Label.length > 2, lang.code);
    assert.ok(tr.stats.rate100Label.length > 2, lang.code);
    assert.ok(tr.entryModal.chooseOvertimeTitle.length > 2, lang.code);
    assert.ok(tr.entryModal.chooseLeaveTitle.length > 2, lang.code);
    assert.ok(tr.entryModal.rate75Btn.length > 2, lang.code);
    assert.ok(tr.entryModal.saveOvertimeBtn.length > 2, lang.code);
    assert.ok(tr.entryModal.saveLeaveBtn.length > 2, lang.code);
  }
});

test('Overtime multiplier and %50 / %75 / %100 calculations compute exact earnings and preserve legacy entries', () => {
  assert.equal(resolveOvertimeMultiplier(50, 1.5), 1.5);
  assert.equal(resolveOvertimeMultiplier(75, 1.5), 1.75);
  assert.equal(resolveOvertimeMultiplier(100, 1.5), 2.0);
  assert.equal(resolveOvertimeMultiplier(undefined, 1.8), 1.8);

  const settings: UserSettings = {
    ...DEFAULT_SETTINGS,
    monthlySalary: 39000,
    weeklyWorkHours: 45,
    dailyWorkHours: 9,
    currency: 'TRY',
    country: 'TR',
    onboardingCompleted: true,
  };
  const hourly = calculateHourlyRate(settings);
  assert.ok(Math.abs(hourly - 200) < 0.001);

  const today = getTodayDateString();

  // 2 hours at %50, %75, %100 -> 600, 700, 800 TL
  const p50 = calculateEntryPreview(
    {
      date: today,
      startTime: '00:00',
      endTime: '02:00',
      breakMinutes: 0,
      workType: 'overtime',
      overtimeRatePercent: 50,
      manualDurationMinutes: 120,
      notes: '',
    },
    settings,
    []
  );
  assert.equal(p50.isValid, true);
  assert.equal(p50.appliedMultiplier, 1.5);
  assert.ok(Math.abs(p50.estimatedEarnings - 600) < 0.01);

  const p75 = calculateEntryPreview(
    {
      date: today,
      startTime: '00:00',
      endTime: '02:00',
      breakMinutes: 0,
      workType: 'overtime',
      overtimeRatePercent: 75,
      manualDurationMinutes: 120,
      notes: '',
    },
    settings,
    []
  );
  assert.equal(p75.isValid, true);
  assert.equal(p75.appliedMultiplier, 1.75);
  assert.ok(Math.abs(p75.estimatedEarnings - 700) < 0.01);

  const p100 = calculateEntryPreview(
    {
      date: today,
      startTime: '00:00',
      endTime: '02:00',
      breakMinutes: 0,
      workType: 'overtime',
      overtimeRatePercent: 100,
      manualDurationMinutes: 120,
      notes: '',
    },
    settings,
    []
  );
  assert.equal(p100.isValid, true);
  assert.equal(p100.appliedMultiplier, 2.0);
  assert.ok(Math.abs(p100.estimatedEarnings - 800) < 0.01);

  // Mixed hours+minutes (1h 30m = 90m at %75 -> 200 * 1.75 * 1.5 = 525 TL)
  const pMixed = calculateEntryPreview(
    {
      date: today,
      startTime: '00:00',
      endTime: '01:30',
      breakMinutes: 0,
      workType: 'overtime',
      overtimeRatePercent: 75,
      manualDurationMinutes: 90,
      notes: '',
    },
    settings,
    []
  );
  assert.equal(pMixed.netMinutes, 90);
  assert.ok(Math.abs(pMixed.estimatedEarnings - 525) < 0.01);

  // 24h 0m (1440m) valid via manualDurationMinutes
  const p24 = calculateEntryPreview(
    {
      date: today,
      startTime: '00:00',
      endTime: '23:59',
      breakMinutes: 0,
      workType: 'overtime',
      overtimeRatePercent: 100,
      manualDurationMinutes: 1440,
      notes: '',
    },
    settings,
    []
  );
  assert.equal(p24.isValid, true);
  assert.equal(p24.netMinutes, 1440);
  assert.ok(Math.abs(p24.estimatedEarnings - 9600) < 0.01);

  // Legacy entries without manualDurationMinutes or overtimeRatePercent preserve original behavior
  const legacyEntries: WorkEntry[] = [
    {
      id: 'legacy-normal',
      date: today,
      startTime: '09:00',
      endTime: '20:00',
      breakMinutes: 60,
      workType: 'normal',
      notes: 'Legacy normal',
      calculatedDurationMinutes: 600,
      overtimeDurationMinutes: 60,
      estimatedEarnings: 300,
      isPlanned: false,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'legacy-weekend',
      date: today,
      startTime: '10:00',
      endTime: '13:00',
      breakMinutes: 0,
      workType: 'weekend',
      notes: 'Legacy weekend',
      calculatedDurationMinutes: 180,
      overtimeDurationMinutes: 180,
      estimatedEarnings: 1200,
      isPlanned: false,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'new-75',
      date: today,
      startTime: '00:00',
      endTime: '02:00',
      breakMinutes: 0,
      workType: 'overtime',
      overtimeRatePercent: 75,
      manualDurationMinutes: 120,
      notes: 'New 75',
      calculatedDurationMinutes: 120,
      overtimeDurationMinutes: 120,
      estimatedEarnings: 0,
      isPlanned: false,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ];
  const recalculated = recalculateAllEntries(legacyEntries, settings);
  const legNorm = recalculated.find((e) => e.id === 'legacy-normal')!;
  const legWknd = recalculated.find((e) => e.id === 'legacy-weekend')!;
  const new75 = recalculated.find((e) => e.id === 'new-75')!;

  assert.equal(legNorm.overtimeDurationMinutes, 60);
  assert.ok(Math.abs(legNorm.estimatedEarnings - 300) < 0.01);
  assert.equal(legWknd.overtimeDurationMinutes, 180);
  assert.ok(Math.abs(legWknd.estimatedEarnings - 1200) < 0.01);
  assert.equal(new75.overtimeDurationMinutes, 120);
  assert.ok(Math.abs(new75.estimatedEarnings - 700) < 0.01);
});

test('Custom % overtime rates, summarizeOvertimeByRate, and historical immutability work accurately', () => {
  const settings: UserSettings = {
    ...DEFAULT_SETTINGS,
    monthlySalary: 39000,
    weeklyWorkHours: 45,
    dailyWorkHours: 9,
    currency: 'TRY',
    country: 'TR',
    onboardingCompleted: true,
    overtimeRates: { ...DEFAULT_OVERTIME_RATES, weekday: 50, saturday: 50, sunday: 100, holiday: 100 },
  };
  // hourlyRate = 39000 / ((45 / 6) * 30?) -> actually 39000 / 195 = 200 (wait: 45 weekly => 45/6*30 = 225 or 30*6.5=195 depending on calc)
  const hourly = calculateHourlyRate(settings);
  assert.ok(Math.abs(hourly - 200) < 0.001);

  assert.equal(resolveOvertimeMultiplier(25, 1.5), 1.25);
  assert.equal(resolveOvertimeMultiplier(150, 1.5), 2.5);
  assert.equal(resolveOvertimeMultiplier(200, 1.5), 3.0);

  const p150 = calculateEntryPreview(
    {
      date: '2026-04-06',
      startTime: '18:00',
      endTime: '20:00',
      breakMinutes: 0,
      workType: 'overtime',
      overtimeRatePercent: 150,
      manualDurationMinutes: 120,
      notes: '',
    },
    settings,
    []
  );
  // 200 * (1 + 150/100) * 2h = 1000
  assert.ok(Math.abs(p150.estimatedEarnings - 1000) < 0.01);

  const pastEntry: WorkEntry = {
    id: 'past-50',
    date: '2026-04-06',
    startTime: '18:00',
    endTime: '20:00',
    breakMinutes: 0,
    workType: 'overtime',
    overtimeRatePercent: 50,
    appliedOvertimeRatePercent: 50,
    overtimeCategory: 'weekday',
    manualDurationMinutes: 120,
    notes: '',
    calculatedDurationMinutes: 120,
    overtimeDurationMinutes: 120,
    estimatedEarnings: 600,
    isPlanned: false,
    createdAt: '2026-04-06T20:00:00Z',
    updatedAt: '2026-04-06T20:00:00Z',
  };

  // Changing overtimeRates in settings must NEVER alter frozen pastEntry rate/earnings
  const updatedSettings: UserSettings = {
    ...settings,
    overtimeRates: {
      weekday: 150,
      saturday: 125,
      sunday: 200,
      holiday: 250,
    },
  };
  const recalcAfterRateChange = recalculateAllEntries([pastEntry], updatedSettings);
  assert.equal(recalcAfterRateChange[0].overtimeRatePercent, 50);
  assert.ok(Math.abs(recalcAfterRateChange[0].estimatedEarnings - 600) < 0.01);

  // New entry on weekday after rate update picks up 150%
  const configured = getConfiguredRateForDate('2026-04-07', updatedSettings);
  assert.equal(configured.category, 'weekday');
  assert.equal(configured.ratePercent, 150);

  // summarizeOvertimeByRate groups %50, %75, %150 cleanly and excludes leaves & future planned entries
  const entriesForSummary: WorkEntry[] = [
    pastEntry,
    {
      ...pastEntry,
      id: 'past-75',
      date: '2026-04-07',
      overtimeRatePercent: 75,
      appliedOvertimeRatePercent: 75,
      estimatedEarnings: 700,
    },
    {
      ...pastEntry,
      id: 'past-150',
      date: '2026-04-08',
      overtimeRatePercent: 150,
      appliedOvertimeRatePercent: 150,
      estimatedEarnings: 1000,
    },
    {
      ...pastEntry,
      id: 'leave-paid',
      date: '2026-04-09',
      workType: 'paid_leave',
      overtimeDurationMinutes: 0,
      estimatedEarnings: 0,
    },
    {
      ...pastEntry,
      id: 'future-entry',
      date: '2099-01-01',
      isPlanned: true,
      estimatedEarnings: 9999,
    },
  ];
  const buckets = summarizeOvertimeByRate(entriesForSummary, updatedSettings, '2026-04-30');
  assert.equal(buckets.length, 3);
  assert.deepEqual(
    buckets.map((b) => b.ratePercent),
    [50, 75, 150]
  );
  assert.equal(buckets[0].minutes, 120);
  assert.equal(buckets[0].earnings, 600);
  assert.equal(buckets[2].earnings, 1000);
});

test('holidayService detects TR fixed & religious holidays as well as DE/GB/US holidays offline', () => {
  assert.equal(isOfficialHoliday('2026-01-01', 'TR'), true);
  assert.equal(isOfficialHoliday('2026-05-19', 'TR'), true);
  assert.equal(isOfficialHoliday('2026-03-20', 'TR'), true); // Ramazan Bayramı
  assert.equal(isOfficialHoliday('2026-05-27', 'TR'), true); // Kurban Bayramı
  assert.equal(isOfficialHoliday('2026-04-08', 'TR'), false);
  assert.equal(isOfficialHoliday('2026-10-03', 'DE'), true);
  assert.equal(isOfficialHoliday('2026-07-04', 'US'), true);
  assert.equal(isOfficialHoliday('2026-12-26', 'GB'), true);
});

test('buildPayrollReport computes real TR deductions when salary > 0 and returns null deductions when unavailable', () => {
  const trSettings: UserSettings = {
    ...DEFAULT_SETTINGS,
    userName: 'Mehmet Yılmaz',
    country: 'TR',
    currency: 'TRY',
    salaryType: 'gross',
    monthlySalary: 50000,
    onboardingCompleted: true,
  };

  const reportTR = buildPayrollReport({
    entries: [
      {
        id: 'ot-weekday',
        date: '2026-04-08',
        startTime: '18:00',
        endTime: '20:00',
        breakMinutes: 0,
        workType: 'overtime',
        overtimeCategory: 'weekday',
        overtimeRatePercent: 50,
        manualDurationMinutes: 120,
        notes: '',
        currency: 'TRY',
        country: 'TR',
        calculatedDurationMinutes: 120,
        overtimeDurationMinutes: 120,
        estimatedEarnings: 1000,
        isPlanned: false,
        createdAt: '2026-04-08T20:00:00Z',
        updatedAt: '2026-04-08T20:00:00Z',
      },
    ],
    settings: trSettings,
    year: 2026,
    month: 3, // April
    lang: 'tr',
    todayStr: '2026-04-30',
  });

  assert.equal(reportTR.deductionsAvailable, true);
  assert.equal(reportTR.baseSalaryAmount, 50000);
  assert.equal(reportTR.weekdayOvertimeAmount, 1000);
  assert.ok((reportTR.sgkDeduction ?? 0) > 0);
  assert.ok((reportTR.totalDeductions ?? 0) > 0);
  assert.ok(reportTR.netPayableAmount < reportTR.grossPayableAmount);

  // Unsupported country (OTHER) must set deductionsAvailable=false and null deduction fields (never fake 0)
  const otherReport = buildPayrollReport({
    entries: [],
    settings: { ...trSettings, country: 'OTHER' },
    year: 2026,
    month: 3,
    lang: 'tr',
    todayStr: '2026-04-30',
  });
  assert.equal(otherReport.deductionsAvailable, false);
  assert.equal(otherReport.sgkDeduction, null);
  assert.equal(otherReport.incomeTaxDeduction, null);
  assert.equal(otherReport.totalDeductions, null);

  // Zero salary must also mark deductionsAvailable=false and null deduction fields
  const zeroSalaryReport = buildPayrollReport({
    entries: [],
    settings: { ...trSettings, monthlySalary: 0 },
    year: 2026,
    month: 3,
    lang: 'tr',
    todayStr: '2026-04-30',
  });
  assert.equal(zeroSalaryReport.deductionsAvailable, false);
  assert.equal(zeroSalaryReport.sgkDeduction, null);
  assert.equal(zeroSalaryReport.totalDeductions, null);
});

test('Recent earnings summary includes future-dated entries in selected month (24 Aralık %50 2s +415 ₺) and separates rates', () => {
  // Base salary yielding ~138.333 TL/h => 2h @ %50 = 415 TL (27,000 / 195 * 1.5 * 2 = 415.38...)
  const baseSettings: UserSettings = {
    ...DEFAULT_SETTINGS,
    monthlySalary: 26975, // 26975 / 195 = 138.3333... -> 138.3333 * 1.5 * 2 = 415.00
    weeklyWorkHours: 45,
    dailyWorkHours: 9,
    currency: 'TRY',
    country: 'TR',
    onboardingCompleted: true,
  };

  const dec24Raw: WorkEntry = {
    id: 'dec-24-ot-50',
    date: '2026-12-24',
    startTime: '18:00',
    endTime: '20:00',
    breakMinutes: 0,
    workType: 'overtime',
    overtimeCategory: 'weekday',
    overtimeRatePercent: 50,
    appliedOvertimeRatePercent: 50,
    manualDurationMinutes: 120,
    notes: '',
    currency: 'TRY',
    country: 'TR',
    calculatedDurationMinutes: 120,
    overtimeDurationMinutes: 120,
    estimatedEarnings: 0,
    isPlanned: true,
    createdAt: '2026-12-01T08:00:00Z',
    updatedAt: '2026-12-01T08:00:00Z',
  };

  const [dec24] = recalculateAllEntries([dec24Raw], baseSettings);
  assert.equal(Math.round(dec24.estimatedEarnings), 415);

  // Even when dec24 is in the future relative to todayStr ('2026-12-01'), includePlanned: true counts it for monthly summary
  const decSummary = summarizeEntries([dec24], { includePlanned: true });
  assert.equal(decSummary.overtimeMinutes, 120);
  assert.equal(Math.round(decSummary.totalExtraEarnings), 415);
  assert.equal(Math.round(baseSettings.monthlySalary + decSummary.totalExtraEarnings), 27390);

  const decBuckets = summarizeOvertimeByRate([dec24], baseSettings, '2026-12-01', {
    includePlanned: true,
  });
  assert.equal(decBuckets.length, 1);
  assert.equal(decBuckets[0].ratePercent, 50);
  assert.equal(decBuckets[0].minutes, 120);
  assert.equal(Math.round(decBuckets[0].earnings), 415);

  // Default behavior (without includePlanned) remains untouched for realized-only reports
  const realizedOnlyBuckets = summarizeOvertimeByRate([dec24], baseSettings, '2026-12-01');
  assert.equal(realizedOnlyBuckets.length, 0);

  // Multi-rate (%50, %75, %100, custom %150) + previous month exclusion + edit/delete + historical rate retention
  const dec75: WorkEntry = {
    ...dec24,
    id: 'dec-25-ot-75',
    date: '2026-12-25',
    overtimeRatePercent: 75,
    appliedOvertimeRatePercent: 75,
    isPlanned: true,
  };
  const dec100: WorkEntry = {
    ...dec24,
    id: 'dec-27-ot-100',
    date: '2026-12-27',
    workType: 'weekend',
    overtimeCategory: 'sunday',
    overtimeRatePercent: 100,
    appliedOvertimeRatePercent: 100,
    isPlanned: true,
  };
  const dec150: WorkEntry = {
    ...dec24,
    id: 'dec-29-ot-150',
    date: '2026-12-29',
    workType: 'holiday',
    overtimeCategory: 'holiday',
    overtimeRatePercent: 150,
    appliedOvertimeRatePercent: 150,
    manualDurationMinutes: 60,
    isPlanned: true,
  };
  const nov50: WorkEntry = {
    ...dec24,
    id: 'nov-15-ot-50',
    date: '2026-11-15',
    isPlanned: false,
  };

  const allRecalc = recalculateAllEntries([dec24, dec75, dec100, dec150, nov50], baseSettings);
  const decMonthEntries = allRecalc.filter((e) => e.date.startsWith('2026-12'));

  const multiBuckets = summarizeOvertimeByRate(decMonthEntries, baseSettings, '2026-12-01', {
    includePlanned: true,
  });
  assert.deepEqual(
    multiBuckets.map((b) => b.ratePercent),
    [50, 75, 100, 150]
  );
  assert.equal(multiBuckets[0].minutes, 120);
  assert.equal(multiBuckets[1].minutes, 120);
  assert.equal(multiBuckets[2].minutes, 120);
  assert.equal(multiBuckets[3].minutes, 60);

  const decMultiSummary = summarizeEntries(decMonthEntries, { includePlanned: true });
  assert.equal(decMultiSummary.overtimeMinutes, 420);

  // Deleting an entry updates totals immediately
  const afterDelete = decMonthEntries.filter((e) => e.id !== 'dec-25-ot-75');
  const bucketsAfterDelete = summarizeOvertimeByRate(afterDelete, baseSettings, '2026-12-01', {
    includePlanned: true,
  });
  assert.deepEqual(
    bucketsAfterDelete.map((b) => b.ratePercent),
    [50, 100, 150]
  );

  // Changing overtimeRates later preserves already recorded rates on historical entries
  const changedRateSettings: UserSettings = {
    ...baseSettings,
    overtimeRates: { weekday: 80, saturday: 90, sunday: 120, holiday: 200 },
  };
  const afterRateUpdate = recalculateAllEntries(afterDelete, changedRateSettings);
  const bucketsAfterRateUpdate = summarizeOvertimeByRate(
    afterRateUpdate,
    changedRateSettings,
    '2026-12-01',
    { includePlanned: true }
  );
  assert.deepEqual(
    bucketsAfterRateUpdate.map((b) => b.ratePercent),
    [50, 100, 150]
  );
});

test('Stats calculation matches table records across manual, auto_overtime, weekend, holiday, and future dates with exact day counts', () => {
  const settings: UserSettings = {
    ...DEFAULT_SETTINGS,
    monthlySalary: 39000, // 39000 / 195 = 200 TL/h
    weeklyWorkHours: 45,
    dailyWorkHours: 9,
    currency: 'TRY',
    country: 'TR',
    onboardingCompleted: true,
  };

  const rawEntries: WorkEntry[] = [
    // Day 1 (Dec 01): normal shift with 0 overtime -> counts in workedDaysCount, NOT overtimeDaysCount
    {
      id: 'dec-01-normal',
      date: '2026-12-01',
      startTime: '09:00',
      endTime: '18:00',
      breakMinutes: 60,
      workType: 'normal',
      notes: '',
      currency: 'TRY',
      country: 'TR',
      calculatedDurationMinutes: 480,
      overtimeDurationMinutes: 0,
      estimatedEarnings: 0,
      isPlanned: false,
      createdAt: '2026-12-01T18:00:00Z',
      updatedAt: '2026-12-01T18:00:00Z',
    },
    // Day 2 (Dec 02): auto_overtime 2h @ %50 -> 600 TL
    {
      id: 'dec-02-auto-50',
      date: '2026-12-02',
      startTime: '18:00',
      endTime: '20:00',
      breakMinutes: 0,
      workType: 'overtime',
      source: 'auto_overtime',
      overtimeCategory: 'weekday',
      overtimeRatePercent: 50,
      appliedOvertimeRatePercent: 50,
      manualDurationMinutes: 120,
      notes: '',
      currency: 'TRY',
      country: 'TR',
      calculatedDurationMinutes: 120,
      overtimeDurationMinutes: 120,
      estimatedEarnings: 0,
      isPlanned: true,
      createdAt: '2026-12-02T20:00:00Z',
      updatedAt: '2026-12-02T20:00:00Z',
    },
    // Day 2 second entry (Dec 02): manual %75 1h -> 350 TL (same day -> still 1 overtime day)
    {
      id: 'dec-02-manual-75',
      date: '2026-12-02',
      startTime: '20:30',
      endTime: '21:30',
      breakMinutes: 0,
      workType: 'overtime',
      source: 'manual',
      overtimeCategory: 'saturday',
      overtimeRatePercent: 75,
      appliedOvertimeRatePercent: 75,
      manualDurationMinutes: 60,
      notes: '',
      currency: 'TRY',
      country: 'TR',
      calculatedDurationMinutes: 60,
      overtimeDurationMinutes: 60,
      estimatedEarnings: 0,
      isPlanned: true,
      createdAt: '2026-12-02T21:30:00Z',
      updatedAt: '2026-12-02T21:30:00Z',
    },
    // Day 3 (Dec 24): future-dated manual %100 weekend 2h -> 800 TL
    {
      id: 'dec-24-weekend-100',
      date: '2026-12-24',
      startTime: '10:00',
      endTime: '12:00',
      breakMinutes: 0,
      workType: 'weekend',
      overtimeCategory: 'sunday',
      overtimeRatePercent: 100,
      appliedOvertimeRatePercent: 100,
      manualDurationMinutes: 120,
      notes: '',
      currency: 'TRY',
      country: 'TR',
      calculatedDurationMinutes: 120,
      overtimeDurationMinutes: 120,
      estimatedEarnings: 0,
      isPlanned: true,
      createdAt: '2026-12-01T08:00:00Z',
      updatedAt: '2026-12-01T08:00:00Z',
    },
    // Paid leave on Dec 10 -> does not add workedDaysCount or overtimeDaysCount
    {
      id: 'dec-10-leave',
      date: '2026-12-10',
      startTime: '09:00',
      endTime: '18:00',
      breakMinutes: 0,
      workType: 'paid_leave',
      source: 'auto_leave',
      notes: '',
      currency: 'TRY',
      country: 'TR',
      calculatedDurationMinutes: 0,
      overtimeDurationMinutes: 0,
      estimatedEarnings: 0,
      isPlanned: true,
      createdAt: '2026-12-01T08:00:00Z',
      updatedAt: '2026-12-01T08:00:00Z',
    },
    // Different month (Nov 2026) -> must NOT leak into Dec 2026
    {
      id: 'nov-20-ot-150',
      date: '2026-11-20',
      startTime: '18:00',
      endTime: '20:00',
      breakMinutes: 0,
      workType: 'holiday',
      overtimeCategory: 'holiday',
      overtimeRatePercent: 150,
      appliedOvertimeRatePercent: 150,
      manualDurationMinutes: 120,
      notes: '',
      currency: 'TRY',
      country: 'TR',
      calculatedDurationMinutes: 120,
      overtimeDurationMinutes: 120,
      estimatedEarnings: 0,
      isPlanned: false,
      createdAt: '2026-11-20T20:00:00Z',
      updatedAt: '2026-11-20T20:00:00Z',
    },
  ];

  const entries = recalculateAllEntries(rawEntries, settings);
  const active = filterEntriesForActiveProfile(entries, settings);

  // Monthly filter (2026-12) matches all 5 December entries
  const decEntries = active.filter((e) => e.date.startsWith('2026-12'));
  assert.equal(decEntries.length, 5);

  const decSummary = summarizeEntries(decEntries, { includePlanned: true });
  assert.equal(decSummary.workedDaysCount, 3); // Dec 01, Dec 02, Dec 24
  assert.equal(decSummary.overtimeDaysCount, 2); // Dec 02, Dec 24 (NOT Dec 01)
  assert.equal(decSummary.overtimeMinutes, 300); // 120 + 60 + 120 = 300m (5h)
  const totalOtEarnings = decSummary.overtimeEarnings + decSummary.weekendAndHolidayEarnings;
  assert.equal(Math.round(totalOtEarnings), 1750); // 600 + 350 + 800

  // Rate buckets sum must match totalOtEarnings and overtimeMinutes
  const decBuckets = summarizeOvertimeByRate(decEntries, settings, '2026-12-01', {
    includePlanned: true,
  });
  assert.deepEqual(
    decBuckets.map((b) => b.ratePercent),
    [50, 75, 100]
  );
  assert.equal(
    decBuckets.reduce((acc, b) => acc + b.minutes, 0),
    decSummary.overtimeMinutes
  );
  assert.equal(
    Math.round(decBuckets.reduce((acc, b) => acc + b.earnings, 0)),
    Math.round(totalOtEarnings)
  );

  // Weekly filter for week of 2026-12-01 includes Dec 01 + Dec 02 only (not Dec 24 or Nov 20)
  const weekKey = getWeekStartKey('2026-12-01');
  const weekEntries = active.filter((e) => getWeekStartKey(e.date) === weekKey);
  const weekSummary = summarizeEntries(weekEntries, { includePlanned: true });
  assert.equal(weekSummary.overtimeMinutes, 180);
  assert.equal(weekSummary.overtimeDaysCount, 1);
  assert.equal(Math.round(weekSummary.overtimeEarnings), 950);

  // November isolation
  const novEntries = active.filter((e) => e.date.startsWith('2026-11'));
  const novSummary = summarizeEntries(novEntries, { includePlanned: true });
  assert.equal(novEntries.length, 1);
  assert.equal(novSummary.overtimeMinutes, 120);
  assert.equal(Math.round(novSummary.weekendAndHolidayEarnings), 1000); // 200 * 2.5 * 2 = 1000
});

test('BenefitsEngine TR 2026 Unemployment Benefit enforces floor, cap, durations, stamp tax, eligibility, and period', () => {
  const baseTrInput: UnemploymentInput = {
    country: 'TR',
    currency: 'TRY',
    terminationDate: '2026-06-15',
    terminationReason: 'employer_termination',
    trLast4MonthsGross: [33030, 33030, 33030, 33030],
    trPremiumDaysLast3Years: 600,
    trWorkedLast120Days: true,
    monthlyGrossSalary: 33030,
    age: 30,
    deHasChildren: false,
    deInsuredMonthsLast30m: 24,
    frWorkedMonthsLast24m: 12,
    gbHasSufficientNiCredits: true,
    nlMeets26of36Weeks: true,
    nlWorkHistoryYears: 5,
  };

  // Floor at 40% of 2026 gross min wage (13,212 TL) & stamp tax 0.00759, 600 days => 180d (6m)
  const floorRes = BenefitsEngine.calculateUnemployment(baseTrInput);
  assert.equal(floorRes.supported, true);
  assert.equal(floorRes.eligible, true);
  assert.equal(floorRes.currency, 'TRY');
  assert.equal(floorRes.estimatedMonthlyGross, 13212);
  assert.ok(Math.abs(floorRes.estimatedMonthlyNet - 13111.72) < 0.02);
  assert.equal(floorRes.durationDays, 180);
  assert.equal(floorRes.durationMonths, 6);

  // Cap at 80% of 2026 gross min wage (26,424 TL), 900 days => 240d (8m)
  const capRes = BenefitsEngine.calculateUnemployment({
    ...baseTrInput,
    trLast4MonthsGross: [100000, 100000, 100000, 100000],
    trPremiumDaysLast3Years: 950,
  });
  assert.equal(capRes.eligible, true);
  assert.equal(capRes.estimatedMonthlyGross, 26424);
  assert.ok(Math.abs(capRes.estimatedMonthlyNet - 26223.44) < 0.02);
  assert.equal(capRes.durationDays, 240);
  assert.equal(capRes.durationMonths, 8);

  // 1080+ days => 300d (10m)
  const maxDurRes = BenefitsEngine.calculateUnemployment({
    ...baseTrInput,
    trPremiumDaysLast3Years: 1080,
  });
  assert.equal(maxDurRes.durationDays, 300);
  assert.equal(maxDurRes.durationMonths, 10);

  // Ineligible: voluntary resignation, <600 days, missing 120 continuous days
  const resignRes = BenefitsEngine.calculateUnemployment({
    ...baseTrInput,
    terminationReason: 'voluntary_resignation',
  });
  assert.equal(resignRes.eligible, false);
  assert.ok(resignRes.ineligibilityKeys.includes('tr_reason'));

  const lowDaysRes = BenefitsEngine.calculateUnemployment({
    ...baseTrInput,
    trPremiumDaysLast3Years: 599,
    trWorkedLast120Days: false,
  });
  assert.equal(lowDaysRes.eligible, false);
  assert.ok(lowDaysRes.ineligibilityKeys.includes('tr_600_days'));
  assert.ok(lowDaysRes.ineligibilityKeys.includes('tr_last_120'));

  // Out-of-period check blocks calculation cleanly
  const outPeriodRes = BenefitsEngine.calculateUnemployment({
    ...baseTrInput,
    terminationDate: '2027-02-01',
  });
  assert.equal(outPeriodRes.supported, false);
  assert.equal(outPeriodRes.unsupportedReason, 'out_of_legislation_period');
});

test('BenefitsEngine TR 2026 SGK Sick Pay enforces waiting days, rates, <180d cap, and zero tax deduction', () => {
  const baseSickTr: SickPayInput = {
    country: 'TR',
    currency: 'TRY',
    startDate: '2026-05-01',
    endDate: '2026-05-07', // 7 days
    reportType: 'illness',
    treatmentType: 'outpatient',
    trLast12MonthsGrossTotal: 396360, // 360 * 1101
    trLast12MonthsPremiumDays: 360,
    monthlyGrossSalary: 33030,
  };

  // Illness outpatient: 2 waiting days => 5 paid days @ 2/3 of 1101 = 734 TL/day => 3670 TL net (0 deductions)
  const illnessOut = BenefitsEngine.calculateSickPay(baseSickTr);
  assert.equal(illnessOut.supported, true);
  assert.equal(illnessOut.eligible, true);
  assert.equal(illnessOut.totalReportDays, 7);
  assert.equal(illnessOut.waitingDays, 2);
  assert.equal(illnessOut.paidDays, 5);
  assert.equal(illnessOut.totalDeductions, 0);
  assert.ok(Math.abs(illnessOut.dailyGrossAllowance - 734) < 0.01);
  assert.ok(Math.abs(illnessOut.estimatedNetPayment - 3670) < 0.05);

  // Illness inpatient: 50% rate => 550.50 TL/day * 5 = 2752.50 TL
  const illnessIn = BenefitsEngine.calculateSickPay({
    ...baseSickTr,
    treatmentType: 'inpatient',
  });
  assert.equal(illnessIn.appliedRatePercent, 50);
  assert.ok(Math.abs(illnessIn.estimatedNetPayment - 2752.5) < 0.05);

  // Illness < 90 days => ineligible
  const under90 = BenefitsEngine.calculateSickPay({
    ...baseSickTr,
    trLast12MonthsPremiumDays: 80,
  });
  assert.equal(under90.eligible, false);
  assert.ok(under90.ineligibilityKeys.includes('tr_sgk_90_days'));

  // Illness 90..179 days => capped at 2x daily min wage (2202 TL/day)
  const under180HighSalary = BenefitsEngine.calculateSickPay({
    ...baseSickTr,
    trLast12MonthsGrossTotal: 1_500_000,
    trLast12MonthsPremiumDays: 150,
  });
  assert.equal(under180HighSalary.eligible, true);
  assert.ok(Math.abs(under180HighSalary.dailyGrossAllowance - (2202 * 2) / 3) < 0.05);

  // Work accident & occupational disease: 0 waiting days, even with < 90 days (e.g. 30 days)
  const workAccident = BenefitsEngine.calculateSickPay({
    ...baseSickTr,
    reportType: 'work_accident',
    trLast12MonthsGrossTotal: 33030,
    trLast12MonthsPremiumDays: 30,
  });
  assert.equal(workAccident.eligible, true);
  assert.equal(workAccident.waitingDays, 0);
  assert.equal(workAccident.paidDays, 7);

  // Maternity: 0 waiting days, requires >= 90 days
  const maternity = BenefitsEngine.calculateSickPay({
    ...baseSickTr,
    reportType: 'maternity',
  });
  assert.equal(maternity.eligible, true);
  assert.equal(maternity.waitingDays, 0);
  assert.equal(maternity.paidDays, 7);
});

test('BenefitsEngine supports DE, GB, FR, NL 2026 rules and strictly rejects US & OTHER without fake numbers', () => {
  // Germany ALG I (67% with child vs 60% without) + Krankengeld split after 42 days
  const deChild = BenefitsEngine.calculateUnemployment({
    country: 'DE',
    currency: 'EUR',
    countrySettings: { ...DEFAULT_COUNTRY_SETTINGS, deHasChildren: true },
    terminationDate: '2026-08-01',
    terminationReason: 'employer_termination',
    trLast4MonthsGross: [0, 0, 0, 0],
    trPremiumDaysLast3Years: 0,
    trWorkedLast120Days: true,
    monthlyGrossSalary: 4500,
    age: 35,
    deHasChildren: true,
    deInsuredMonthsLast30m: 24,
    frWorkedMonthsLast24m: 12,
    gbHasSufficientNiCredits: true,
    nlMeets26of36Weeks: true,
    nlWorkHistoryYears: 5,
  });
  const deNoChild = BenefitsEngine.calculateUnemployment({
    country: 'DE',
    currency: 'EUR',
    terminationDate: '2026-08-01',
    terminationReason: 'employer_termination',
    trLast4MonthsGross: [0, 0, 0, 0],
    trPremiumDaysLast3Years: 0,
    trWorkedLast120Days: true,
    monthlyGrossSalary: 4500,
    age: 35,
    deHasChildren: false,
    deInsuredMonthsLast30m: 24,
    frWorkedMonthsLast24m: 12,
    gbHasSufficientNiCredits: true,
    nlMeets26of36Weeks: true,
    nlWorkHistoryYears: 5,
  });
  assert.equal(deChild.eligible, true);
  assert.equal(deChild.durationMonths, 12);
  assert.ok(deChild.estimatedMonthlyNet > deNoChild.estimatedMonthlyNet);

  const deSick50d = BenefitsEngine.calculateSickPay({
    country: 'DE',
    currency: 'EUR',
    startDate: '2026-05-01',
    endDate: '2026-06-19', // 50 days => 42 EFZG + 8 Krankengeld
    reportType: 'illness',
    treatmentType: 'outpatient',
    trLast12MonthsGrossTotal: 0,
    trLast12MonthsPremiumDays: 0,
    monthlyGrossSalary: 4500,
  });
  assert.equal(deSick50d.eligible, true);
  assert.equal(deSick50d.paidDays, 50);
  assert.ok(deSick50d.noteKeys.includes('de_krankengeld_split_note'));

  // UK 2026/27 JSA (£95.55/wk for 25+) & Day-one SSP (£123.25/wk)
  const gbJsa = BenefitsEngine.calculateUnemployment({
    country: 'GB',
    currency: 'GBP',
    terminationDate: '2026-06-01',
    terminationReason: 'employer_termination',
    trLast4MonthsGross: [0, 0, 0, 0],
    trPremiumDaysLast3Years: 0,
    trWorkedLast120Days: true,
    monthlyGrossSalary: 2500,
    age: 28,
    deHasChildren: false,
    deInsuredMonthsLast30m: 24,
    frWorkedMonthsLast24m: 12,
    gbHasSufficientNiCredits: true,
    nlMeets26of36Weeks: true,
    nlWorkHistoryYears: 5,
  });
  assert.equal(gbJsa.eligible, true);
  assert.ok(Math.abs(gbJsa.estimatedTotalGross - 95.55 * 26) < 0.01);

  const gbSsp = BenefitsEngine.calculateSickPay({
    country: 'GB',
    currency: 'GBP',
    startDate: '2026-06-01',
    endDate: '2026-06-07', // 1 week, 0 waiting days effective April 2026
    reportType: 'illness',
    treatmentType: 'outpatient',
    trLast12MonthsGrossTotal: 0,
    trLast12MonthsPremiumDays: 0,
    monthlyGrossSalary: 2500,
  });
  assert.equal(gbSsp.waitingDays, 0);
  assert.equal(gbSsp.paidDays, 7);
  assert.ok(Math.abs(gbSsp.totalGrossPayment - 123.25) < 0.01);

  // France 2026: ARE + IJSS 3-day carence capped at €41.95/day + AT Nov 2026 €65.17/day
  const frIllness = BenefitsEngine.calculateSickPay({
    country: 'FR',
    currency: 'EUR',
    startDate: '2026-06-01',
    endDate: '2026-06-10', // 10d -> 3 waiting, 7 paid @ €41.95
    reportType: 'illness',
    treatmentType: 'outpatient',
    trLast12MonthsGrossTotal: 0,
    trLast12MonthsPremiumDays: 0,
    monthlyGrossSalary: 4000,
  });
  assert.equal(frIllness.waitingDays, 3);
  assert.equal(frIllness.paidDays, 7);
  assert.ok(Math.abs(frIllness.dailyGrossAllowance - 41.95) < 0.01);

  const frAtNov = BenefitsEngine.calculateSickPay({
    country: 'FR',
    currency: 'EUR',
    startDate: '2026-11-15',
    endDate: '2026-11-24', // 10d, 0 waiting, capped at €65.17/day
    reportType: 'work_accident',
    treatmentType: 'outpatient',
    trLast12MonthsGrossTotal: 0,
    trLast12MonthsPremiumDays: 0,
    monthlyGrossSalary: 5000,
  });
  assert.equal(frAtNov.waitingDays, 0);
  assert.ok(Math.abs(frAtNov.dailyGrossAllowance - 65.17) < 0.01);

  // Netherlands 2026: WW (75% first 2m, max dagloon €309.91 from Jul 2026) & Ziektewet Mon–Fri
  const nlWw = BenefitsEngine.calculateUnemployment({
    country: 'NL',
    currency: 'EUR',
    terminationDate: '2026-08-15',
    terminationReason: 'employer_termination',
    trLast4MonthsGross: [0, 0, 0, 0],
    trPremiumDaysLast3Years: 0,
    trWorkedLast120Days: true,
    monthlyGrossSalary: 10000, // above cap -> capped at 309.91 * 21.75
    age: 35,
    deHasChildren: false,
    deInsuredMonthsLast30m: 24,
    frWorkedMonthsLast24m: 12,
    gbHasSufficientNiCredits: true,
    nlMeets26of36Weeks: true,
    nlWorkHistoryYears: 6,
  });
  assert.equal(nlWw.eligible, true);
  assert.equal(nlWw.durationMonths, 6);
  assert.ok(Math.abs(nlWw.estimatedMonthlyGross - 309.91 * 21.75 * 0.75) < 0.05);

  const nlZw = BenefitsEngine.calculateSickPay({
    country: 'NL',
    currency: 'EUR',
    startDate: '2026-11-02', // Mon Nov 2 .. Sun Nov 8 => 5 weekdays
    endDate: '2026-11-08',
    reportType: 'illness',
    treatmentType: 'outpatient',
    trLast12MonthsGrossTotal: 0,
    trLast12MonthsPremiumDays: 0,
    monthlyGrossSalary: 4350, // €200/day dagloon
  });
  assert.equal(nlZw.totalReportDays, 7);
  assert.equal(nlZw.paidDays, 5);
  assert.ok(Math.abs(nlZw.dailyGrossAllowance - 140) < 0.01);

  // US & OTHER strictly unsupported without fake numbers
  const usUnemp = BenefitsEngine.calculateUnemployment({
    country: 'US',
    currency: 'USD',
    terminationDate: '2026-08-15',
    terminationReason: 'employer_termination',
    trLast4MonthsGross: [0, 0, 0, 0],
    trPremiumDaysLast3Years: 0,
    trWorkedLast120Days: true,
    monthlyGrossSalary: 5000,
    age: 35,
    deHasChildren: false,
    deInsuredMonthsLast30m: 24,
    frWorkedMonthsLast24m: 12,
    gbHasSufficientNiCredits: true,
    nlMeets26of36Weeks: true,
    nlWorkHistoryYears: 5,
  });
  assert.equal(usUnemp.supported, false);
  assert.equal(usUnemp.unsupportedReason, 'state_based_or_unverified');
  assert.equal(usUnemp.estimatedMonthlyNet, 0);

  const otherSick = BenefitsEngine.calculateSickPay({
    country: 'OTHER',
    currency: 'USD',
    startDate: '2026-11-02',
    endDate: '2026-11-08',
    reportType: 'illness',
    treatmentType: 'outpatient',
    trLast12MonthsGrossTotal: 0,
    trLast12MonthsPremiumDays: 0,
    monthlyGrossSalary: 4000,
  });
  assert.equal(otherSick.supported, false);
  assert.equal(otherSick.unsupportedReason, 'country_unsupported');
  assert.equal(otherSick.estimatedNetPayment, 0);

  // All 10 languages include non-empty benefits translations
  for (const lang of SUPPORTED_LANGUAGES) {
    const tr = getTranslations(lang.code);
    assert.ok(tr.benefits.unemploymentCardTitle.length > 0);
    assert.ok(tr.benefits.sickPayCardTitle.length > 0);
    assert.ok(tr.benefits.disclaimerText.length > 0);
    assert.ok(tr.benefits.authorities.iskur.length > 0);
    assert.ok(tr.benefits.authorities.uwv.length > 0);
    assert.ok(tr.workSchedule.title.length > 0);
    assert.ok(tr.settingsMenu.workScheduleTitle.length > 0);
  }
});

test('Work schedule rotation cycle, overnight break calculation, and per-day override isolation', () => {
  const baseWs = createDefaultWorkSchedule();
  // Custom editable overnight shift: 22:00 -> 06:00 with 45 min break = 435 net min (7h 15m)
  const customShifts = [
    { id: 's1', name: 'Gündüz', startTime: '08:00', endTime: '16:00', breakMinutes: 30 },
    { id: 's2', name: 'Ara', startTime: '14:00', endTime: '22:00', breakMinutes: 30 },
    { id: 's3', name: 'Gece 22-06', startTime: '22:00', endTime: '06:00', breakMinutes: 45 },
  ];
  assert.equal(computeNetShiftMinutes('22:00', '06:00', 45), 435);

  const settings: UserSettings = {
    ...DEFAULT_SETTINGS,
    workSchedule: {
      ...baseWs,
      mode: 'shift',
      shifts: customShifts,
      shiftAssignmentMode: 'cycle',
      cycleStartDate: '2026-05-01',
      cycleSteps: [
        { id: 'c1', type: 'shift', shiftId: 's1', daysCount: 2 }, // May 1, 2
        { id: 'c2', type: 'shift', shiftId: 's2', daysCount: 2 }, // May 3, 4
        { id: 'c3', type: 'shift', shiftId: 's3', daysCount: 2 }, // May 5, 6 (overnight)
        { id: 'c4', type: 'off', daysCount: 2 }, // May 7, 8
      ],
    },
    dayScheduleOverrides: {
      '2026-05-05': { date: '2026-05-05', kind: 'leave', label: 'İzinli' },
    },
  };

  // Cycle repeats cleanly and override on May 5 does NOT shift May 6 or May 9!
  const may01 = resolvePlannedScheduleForDate('2026-05-01', settings);
  const may03 = resolvePlannedScheduleForDate('2026-05-03', settings);
  const may05 = resolvePlannedScheduleForDate('2026-05-05', settings);
  const may06 = resolvePlannedScheduleForDate('2026-05-06', settings);
  const may07 = resolvePlannedScheduleForDate('2026-05-07', settings);
  const may09 = resolvePlannedScheduleForDate('2026-05-09', settings);

  assert.equal(may01.label, 'Gündüz');
  assert.equal(may01.isWorkday, true);
  assert.equal(may03.label, 'Ara');
  assert.equal(may05.source, 'override');
  assert.equal(may05.kind, 'leave');
  assert.equal(may05.isWorkday, false);
  // May 6 still receives Gece 22-06 overnight shift unperturbed
  assert.equal(may06.label, 'Gece 22-06');
  assert.equal(may06.isOvernight, true);
  assert.equal(may06.plannedNetMinutes, 435);
  // May 7 is off
  assert.equal(may07.isWorkday, false);
  assert.equal(may07.kind, 'off');
  // May 9 wraps back to Gündüz
  assert.equal(may09.label, 'Gündüz');
});

test('Overnight shift window never ends overtime prematurely before 06:00 and anchors to shift start date', () => {
  const baseWs = createDefaultWorkSchedule();
  const settings: UserSettings = {
    ...DEFAULT_SETTINGS,
    country: 'TR',
    monthlySalary: 36000,
    workSchedule: {
      ...baseWs,
      mode: 'shift',
      shifts: [{ id: 'night', name: 'Gece', startTime: '22:00', endTime: '06:00', breakMinutes: 30 }],
      shiftAssignmentMode: 'weekly',
      weeklyShiftMap: {
        1: 'night',
        2: 'night',
        3: 'night',
        4: 'night',
        5: 'night',
        6: 'off',
        7: 'off',
      },
    },
  };

  // Wednesday 2026-04-08 22:00 -> Thursday 2026-04-09 06:00
  // At 2026-04-09 04:00, shift is STILL in progress (anchorDate = '2026-04-08')
  const at0400 = resolveScheduledShiftWindowAtTimestamp(
    new Date(2026, 3, 9, 4, 0, 0, 0).getTime(),
    settings
  );
  assert.equal(at0400.anchorDate, '2026-04-08');
  assert.equal(at0400.shiftInProgress, true);
  assert.equal(at0400.shiftEnded, false);

  // At 2026-04-09 06:15, overnight shift from 2026-04-08 HAS ended and stays anchored to 2026-04-08
  const at0615 = resolveScheduledShiftWindowAtTimestamp(
    new Date(2026, 3, 9, 6, 15, 0, 0).getTime(),
    settings
  );
  assert.equal(at0615.anchorDate, '2026-04-08');
  assert.equal(at0615.shiftInProgress, false);
  assert.equal(at0615.shiftEnded, true);

  // Manual overtime on overnight shift calculates earnings and duration accurately
  const manualOvernight = calculateEntryPreview(
    {
      date: '2026-04-08',
      startTime: '06:00',
      endTime: '08:00',
      breakMinutes: 0,
      workType: 'overtime',
      overtimeRatePercent: 50,
      notes: '',
    },
    settings,
    []
  );
  assert.equal(manualOvernight.isValid, true);
  assert.equal(manualOvernight.overtimeMinutes, 120);
  assert.ok(manualOvernight.estimatedEarnings > 0);
});

test('Flexible schedule, calendar day override, and legacy storage stripping preserve existing data', () => {
  const baseWs = createDefaultWorkSchedule();
  const flexSettings: UserSettings = {
    ...DEFAULT_SETTINGS,
    country: 'TR',
    monthlySalary: 30000,
    workSchedule: {
      ...baseWs,
      mode: 'flexible',
      flexible: {
        targetDailyHours: 8,
        weekdayRules: {
          1: { enabled: true, startTime: '09:00', endTime: '17:00', breakMinutes: 30 },
          2: { enabled: true, startTime: '10:00', endTime: '19:00', breakMinutes: 60 },
          3: { enabled: false, startTime: '09:00', endTime: '18:00', breakMinutes: 60 },
          4: { enabled: true, startTime: '08:30', endTime: '16:30', breakMinutes: 30 },
          5: { enabled: true, startTime: '09:00', endTime: '15:00', breakMinutes: 0 },
          6: { enabled: false, startTime: '09:00', endTime: '18:00', breakMinutes: 60 },
          7: { enabled: false, startTime: '09:00', endTime: '18:00', breakMinutes: 60 },
        },
      },
    },
    dayScheduleOverrides: {
      '2026-04-09': { date: '2026-04-09', kind: 'holiday', label: 'Özel Tatil' },
    },
  };

  // Wednesday 2026-04-08 is disabled in flexible mode
  const wedPlan = resolvePlannedScheduleForDate('2026-04-08', flexSettings);
  assert.equal(wedPlan.isWorkday, false);
  assert.equal(wedPlan.kind, 'off');

  // Thursday 2026-04-09 has holiday override
  const thuPlan = resolvePlannedScheduleForDate('2026-04-09', flexSettings);
  assert.equal(thuPlan.isWorkday, false);
  assert.equal(thuPlan.kind, 'holiday');
  assert.deepEqual(getEffectiveWorkdays(flexSettings), [1, 2, 4, 5]);

  // Backward compatibility: legacy user with removed autoTrack fields loads cleanly without losing salary/schedule
  installMockWindowStorage({
    mesai_user_settings_v1: JSON.stringify({
      userName: 'Ahmet',
      monthlySalary: 42000,
      currency: 'TRY',
      country: 'TR',
      onboardingCompleted: true,
      workplace: { name: 'Fabrika', latitude: 41.0, longitude: 29.0, radiusMeters: 300 },
      autoOvertime: { enabled: true, graceMinutes: 15, notifyOnStart: true, notifyOnComplete: true },
      autoLeave: { enabled: true, promptOnUncertain: true },
    }),
  });
  const loaded = loadSettingsSync() as UserSettings & Record<string, unknown>;
  assert.equal(loaded.userName, 'Ahmet');
  assert.equal(loaded.monthlySalary, 42000);
  assert.equal('workplace' in loaded, false);
  assert.equal('autoOvertime' in loaded, false);
  assert.equal('autoLeave' in loaded, false);

  // Backward compatibility: legacy user without workSchedule migrates cleanly
  const migratedWs = normalizeWorkScheduleSettings(undefined, {
    workStartTime: '07:30',
    workEndTime: '17:00',
    breakMinutes: 45,
    weeklyWorkDays: 6,
    dailyWorkHours: 8,
  });
  assert.equal(migratedWs.mode, 'fixed');
  assert.equal(migratedWs.fixed.startTime, '07:30');
  assert.equal(migratedWs.fixed.endTime, '17:00');
  assert.equal(migratedWs.fixed.workdays.length, 6);
});

test('AdMob LoadAdError classification, bounded banner retry, diagnostics, and Ad Inspector guard behave safely', async () => {
  assert.equal(classifyAdErrorCategory(0), 'INTERNAL_ERROR');
  assert.equal(classifyAdErrorCategory(1), 'INVALID_REQUEST');
  assert.equal(classifyAdErrorCategory(2), 'NETWORK_ERROR');
  assert.equal(classifyAdErrorCategory(3), 'NO_FILL');
  assert.equal(classifyAdErrorCategory(9), 'NO_FILL');
  assert.equal(classifyAdErrorCategory(8), 'APP_ID_MISSING');

  // Config errors never enter a retry loop
  assert.equal(computeBannerRetryDelayMs(1, 'INVALID_REQUEST'), null);
  assert.equal(computeBannerRetryDelayMs(1, 'APP_ID_MISSING'), null);

  // Transient errors back off cleanly and stop after 3 attempts
  assert.equal(computeBannerRetryDelayMs(1, 'NETWORK_ERROR'), 15_000);
  assert.equal(computeBannerRetryDelayMs(2, 'NETWORK_ERROR'), 30_000);
  assert.equal(computeBannerRetryDelayMs(3, 'NETWORK_ERROR'), 60_000);
  assert.equal(computeBannerRetryDelayMs(4, 'NETWORK_ERROR'), null);

  // NO_FILL stops after 2 capped attempts
  assert.equal(computeBannerRetryDelayMs(1, 'NO_FILL'), 30_000);
  assert.equal(computeBannerRetryDelayMs(2, 'NO_FILL'), 60_000);
  assert.equal(computeBannerRetryDelayMs(3, 'NO_FILL'), null);

  // Web runtime safely blocks Ad Inspector
  _resetAdServiceRuntimeForTests();
  const webInspector = await adService.openAdInspector();
  assert.equal(webInspector.opened, false);
  assert.equal(webInspector.reason, 'not_native_android');

  // Native diagnostic snapshot captures failure then clears cleanly on load
  let inspectorCalls = 0;
  _setAdServiceTestHooks({
    isNativeAndroid: () => true,
    initAds: async () => true,
    showBanner: async () => ({ loaded: false, heightCss: 0, loading: true }),
    hideBanner: async () => undefined,
    openAdInspector: async () => {
      inspectorCalls += 1;
      return { opened: true };
    },
  });

  try {
    await adService.showAdaptiveBannerForSlot('dashboard', {
      x: 0,
      y: 200,
      width: 340,
      viewportWidth: 360,
      viewportTopSafe: 24,
      viewportBottomSafe: 720,
    });
    _emitBannerFailedForTests({
      loaded: false,
      errorCode: 3,
      category: 'NO_FILL',
      domain: 'com.google.android.gms.ads',
      message: 'No fill.',
      responseId: 'resp-test-123',
    });
    const failedSnap = adService.getBannerSnapshot();
    assert.equal(failedSnap.loaded, false);
    assert.equal(failedSnap.heightCss, 0);
    assert.equal(failedSnap.lastError?.category, 'NO_FILL');
    assert.equal(failedSnap.lastError?.code, 3);
    assert.equal(failedSnap.lastError?.responseId, 'resp-test-123');

    _emitBannerLoadedForTests(52);
    const loadedSnap = adService.getBannerSnapshot();
    assert.equal(loadedSnap.loaded, true);
    assert.equal(loadedSnap.heightCss, 52);
    assert.equal(loadedSnap.lastError, null);

    const nativeInspector = await adService.openAdInspector();
    assert.equal(nativeInspector.opened, true);
    assert.equal(inspectorCalls, 1);
  } finally {
    _resetAdServiceRuntimeForTests();
  }
});

test('Canvas and ObjectURL memory helpers release resources safely and Android R8/Manifest invariants hold', () => {
  const mockCanvas = { width: 1240, height: 1754 } as unknown as HTMLCanvasElement;
  releaseCanvasMemory(mockCanvas);
  assert.equal(mockCanvas.width, 0);
  assert.equal(mockCanvas.height, 0);

  // revokePreviewObjectUrl safely ignores non-blob URLs and missing URL APIs
  revokePreviewObjectUrl('data:image/jpeg;base64,abc');
  revokePreviewObjectUrl(null);

  const rootDir = path.resolve(process.cwd());
  const gradle = fs.readFileSync(path.join(rootDir, 'android/app/build.gradle'), 'utf8');
  assert.match(gradle, /ANDROID_VERSION_CODE"\)\s*\?:\s*"10017"/);
  assert.match(gradle, /ANDROID_VERSION_NAME"\)\s*\?:\s*"1\.0\.17"/);
  assert.match(gradle, /minifyEnabled\s+true/);
  assert.match(gradle, /shrinkResources\s+false/);
  assert.match(gradle, /proguard-android-optimize\.txt/);
  assert.match(gradle, /ADMOB_IS_TEST_MODE"\)\s*\?:\s*"false"/);

  const proguard = fs.readFileSync(path.join(rootDir, 'android/app/proguard-rules.pro'), 'utf8');
  assert.match(proguard, /com\.mesai\.app\.MainActivity/);
  assert.match(proguard, /CapacitorPlugin/);
  assert.match(proguard, /MesaiAlarmService/);
  assert.match(proguard, /SourceFile,LineNumberTable/);

  const manifest = fs.readFileSync(
    path.join(rootDir, 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.equal(manifest.includes('ACCESS_FINE_LOCATION'), false);
  assert.equal(manifest.includes('ACCESS_COARSE_LOCATION'), false);
  assert.equal(manifest.includes('ACCESS_BACKGROUND_LOCATION'), false);
  assert.ok(manifest.includes('ca-app-pub-6163614817121854~5113437207'));
});







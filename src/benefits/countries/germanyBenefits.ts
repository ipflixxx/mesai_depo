import { DEFAULT_COUNTRY_SETTINGS } from '../../country/CountryManager';
import { GermanyTaxCalculator } from '../../tax/calculators/GermanyTaxCalculator';
import {
  EligibilityConditionItem,
  LegislationPeriod,
  SickPayInput,
  SickPayResult,
  UnemploymentInput,
  UnemploymentResult,
} from '../types';

// Germany 2026 Social Security Parameters (SGB III, SGB V, EFZG)
export const DE_BBG_ALV_MONTHLY_2026 = 8450; // Allgemeine Renten-/Arbeitslosenversicherung
export const DE_BBG_KV_MONTHLY_2026 = 5812.5; // Gesetzliche Kranken-/Pflegeversicherung
export const DE_KRANKENGELD_DAILY_CAP_2026 = 135.63; // 70% of (5812.50 / 30)

export const DE_UNEMPLOYMENT_LEGISLATION_2026: LegislationPeriod = {
  country: 'DE',
  legislationYear: '2026',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
  authorityKey: 'ba',
};

export const DE_SICK_PAY_LEGISLATION_2026: LegislationPeriod = {
  country: 'DE',
  legislationYear: '2026',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
  authorityKey: 'gkv',
};

function isDateWithinPeriod(dateStr: string, period: LegislationPeriod): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  return dateStr >= period.effectiveFrom && dateStr <= period.effectiveTo;
}

function computeInclusiveDays(startDate: string, endDate: string): { valid: boolean; days: number } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return { valid: false, days: 0 };
  }
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  if (endUtc < startUtc) return { valid: false, days: 0 };
  return { valid: true, days: Math.floor((endUtc - startUtc) / 86_400_000) + 1 };
}

/**
 * Germany 2026 Arbeitslosengeld I (SGB III)
 */
export function calculateGermanyUnemployment2026(input: UnemploymentInput): UnemploymentResult {
  if (!isDateWithinPeriod(input.terminationDate, DE_UNEMPLOYMENT_LEGISLATION_2026)) {
    return {
      supported: false,
      unsupportedReason: 'out_of_legislation_period',
      country: 'DE',
      currency: 'EUR',
      legislationPeriod: DE_UNEMPLOYMENT_LEGISLATION_2026,
      eligible: false,
      ineligibilityKeys: ['out_of_legislation_period'],
      conditionsChecklist: [],
      estimatedMonthlyGross: 0,
      estimatedMonthlyNet: 0,
      estimatedDeductionsMonthly: 0,
      durationDays: 0,
      durationMonths: 0,
      estimatedTotalGross: 0,
      estimatedTotalNet: 0,
      noteKeys: [],
    };
  }

  const monthsInsured = Math.max(0, Math.round(input.deInsuredMonthsLast30m || 0));
  const qualifiesPeriod = monthsInsured >= 12;
  const noBlockingReason =
    input.terminationReason !== 'voluntary_resignation' &&
    input.terminationReason !== 'misconduct';

  const conditionsChecklist: EligibilityConditionItem[] = [
    { key: 'de_12m_insured', passed: qualifiesPeriod },
    { key: 'de_no_sperrzeit', passed: noBlockingReason },
  ];

  const ineligibilityKeys: string[] = [];
  if (!qualifiesPeriod) ineligibilityKeys.push('de_12m_insured');

  const monthlyGross = Math.max(0, input.monthlyGrossSalary || 0);
  if (monthlyGross <= 0) ineligibilityKeys.push('invalid_earnings');

  if (!qualifiesPeriod || monthlyGross <= 0) {
    return {
      supported: true,
      country: 'DE',
      currency: 'EUR',
      legislationPeriod: DE_UNEMPLOYMENT_LEGISLATION_2026,
      eligible: false,
      ineligibilityKeys,
      conditionsChecklist,
      estimatedMonthlyGross: 0,
      estimatedMonthlyNet: 0,
      estimatedDeductionsMonthly: 0,
      durationDays: 0,
      durationMonths: 0,
      estimatedTotalGross: 0,
      estimatedTotalNet: 0,
      noteKeys: ['de_alg1_tax_free_note'],
    };
  }

  const cappedGrossMonthly = Math.min(monthlyGross, DE_BBG_ALV_MONTHLY_2026);
  const taxResult = GermanyTaxCalculator.calculateFromAnnualGross(
    cappedGrossMonthly * 12,
    input.countrySettings ?? DEFAULT_COUNTRY_SETTINGS
  );
  const pauschaliertesNetto = taxResult.monthlyNet;

  const rate = input.deHasChildren ? 0.67 : 0.6;
  const estimatedMonthlyNet = pauschaliertesNetto * rate;

  // SGB III §147 duration table
  const age = Math.max(16, Math.round(input.age || 30));
  let durationMonths = 6;
  if (age >= 58 && monthsInsured >= 48) durationMonths = 24;
  else if (age >= 55 && monthsInsured >= 36) durationMonths = 18;
  else if (age >= 50 && monthsInsured >= 30) durationMonths = 15;
  else if (monthsInsured >= 24) durationMonths = 12;
  else if (monthsInsured >= 20) durationMonths = 10;
  else if (monthsInsured >= 16) durationMonths = 8;

  const durationDays = durationMonths * 30;
  const noteKeys = ['de_alg1_tax_free_note'];
  if (!noBlockingReason) {
    noteKeys.push('de_sperrzeit_warning');
  }

  return {
    supported: true,
    country: 'DE',
    currency: 'EUR',
    legislationPeriod: DE_UNEMPLOYMENT_LEGISLATION_2026,
    eligible: true,
    ineligibilityKeys: [],
    conditionsChecklist,
    estimatedMonthlyGross: estimatedMonthlyNet, // ALG I is paid net (tax-free benefit)
    estimatedMonthlyNet,
    estimatedDeductionsMonthly: 0,
    durationDays,
    durationMonths,
    estimatedTotalGross: estimatedMonthlyNet * durationMonths,
    estimatedTotalNet: estimatedMonthlyNet * durationMonths,
    noteKeys,
  };
}

/**
 * Germany 2026 Entgeltfortzahlung (First 42 days 100%) + Krankengeld (Day 43+: 70% gross / max 90% net)
 */
export function calculateGermanySickPay2026(input: SickPayInput): SickPayResult {
  if (!isDateWithinPeriod(input.startDate, DE_SICK_PAY_LEGISLATION_2026)) {
    return {
      supported: false,
      unsupportedReason: 'out_of_legislation_period',
      country: 'DE',
      currency: 'EUR',
      legislationPeriod: DE_SICK_PAY_LEGISLATION_2026,
      eligible: false,
      ineligibilityKeys: ['out_of_legislation_period'],
      validDateRange: false,
      totalReportDays: 0,
      waitingDays: 0,
      paidDays: 0,
      appliedRatePercent: 0,
      dailyGrossAllowance: 0,
      totalGrossPayment: 0,
      totalDeductions: 0,
      estimatedNetPayment: 0,
      noteKeys: [],
    };
  }

  const { valid: validDateRange, days: totalReportDays } = computeInclusiveDays(
    input.startDate,
    input.endDate
  );
  const monthlyGross = Math.max(0, input.monthlyGrossSalary || 0);

  if (!validDateRange || monthlyGross <= 0) {
    return {
      supported: true,
      country: 'DE',
      currency: 'EUR',
      legislationPeriod: DE_SICK_PAY_LEGISLATION_2026,
      eligible: false,
      ineligibilityKeys: [
        ...(!validDateRange ? ['invalid_date_range'] : []),
        ...(monthlyGross <= 0 ? ['invalid_earnings'] : []),
      ],
      validDateRange,
      totalReportDays,
      waitingDays: 0,
      paidDays: totalReportDays,
      appliedRatePercent: 0,
      dailyGrossAllowance: 0,
      totalGrossPayment: 0,
      totalDeductions: 0,
      estimatedNetPayment: 0,
      noteKeys: [],
    };
  }

  const cappedKvGrossMonthly = Math.min(monthlyGross, DE_BBG_KV_MONTHLY_2026);
  const taxRes = GermanyTaxCalculator.calculateFromAnnualGross(
    cappedKvGrossMonthly * 12,
    input.countrySettings ?? DEFAULT_COUNTRY_SETTINGS
  );
  const fullDailyGross = cappedKvGrossMonthly / 30;
  const fullDailyNet = taxRes.monthlyNet / 30;

  if (input.reportType === 'maternity') {
    const totalGross = (monthlyGross / 30) * totalReportDays;
    const fullTax = GermanyTaxCalculator.calculateFromAnnualGross(
      monthlyGross * 12,
      input.countrySettings ?? DEFAULT_COUNTRY_SETTINGS
    );
    const totalNet = (fullTax.monthlyNet / 30) * totalReportDays;
    return {
      supported: true,
      country: 'DE',
      currency: 'EUR',
      legislationPeriod: DE_SICK_PAY_LEGISLATION_2026,
      eligible: true,
      ineligibilityKeys: [],
      validDateRange: true,
      totalReportDays,
      waitingDays: 0,
      paidDays: totalReportDays,
      appliedRatePercent: 100,
      dailyGrossAllowance: monthlyGross / 30,
      totalGrossPayment: totalGross,
      totalDeductions: Math.max(0, totalGross - totalNet),
      estimatedNetPayment: totalNet,
      noteKeys: ['de_efzg_100_note'],
    };
  }

  // First 42 days: 100% Entgeltfortzahlung by employer; Day 43+: Krankengeld (SGB V §47)
  const employerDays = Math.min(42, totalReportDays);
  const krankengeldDays = Math.max(0, totalReportDays - 42);

  const employerFullTax = GermanyTaxCalculator.calculateFromAnnualGross(
    monthlyGross * 12,
    input.countrySettings ?? DEFAULT_COUNTRY_SETTINGS
  );
  const employerDailyGross = monthlyGross / 30;
  const employerDailyNet = employerFullTax.monthlyNet / 30;

  const krankengeldRate =
    input.reportType === 'work_accident' || input.reportType === 'occupational_disease'
      ? 0.8
      : 0.7;
  const rawDailyKrankengeldGross = Math.min(
    DE_KRANKENGELD_DAILY_CAP_2026,
    fullDailyGross * krankengeldRate,
    fullDailyNet * 0.9
  );
  // Krankengeld employee social contribution share (~12.45% for RV 9.3% + ALV 1.3% + PV 1.85%)
  const kgDeductionRate = 0.1245;
  const dailyKrankengeldNet = rawDailyKrankengeldGross * (1 - kgDeductionRate);

  const totalGrossPayment =
    employerDays * employerDailyGross + krankengeldDays * rawDailyKrankengeldGross;
  const estimatedNetPayment =
    employerDays * employerDailyNet + krankengeldDays * dailyKrankengeldNet;
  const totalDeductions = Math.max(0, totalGrossPayment - estimatedNetPayment);

  return {
    supported: true,
    country: 'DE',
    currency: 'EUR',
    legislationPeriod: DE_SICK_PAY_LEGISLATION_2026,
    eligible: true,
    ineligibilityKeys: [],
    validDateRange: true,
    totalReportDays,
    waitingDays: 0,
    paidDays: totalReportDays,
    appliedRatePercent: krankengeldDays > 0 ? Math.round(krankengeldRate * 100) : 100,
    dailyGrossAllowance: totalGrossPayment / Math.max(1, totalReportDays),
    totalGrossPayment,
    totalDeductions,
    estimatedNetPayment,
    noteKeys: [krankengeldDays > 0 ? 'de_krankengeld_split_note' : 'de_efzg_100_note'],
  };
}

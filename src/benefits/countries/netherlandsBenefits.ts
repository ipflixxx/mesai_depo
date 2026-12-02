import { DEFAULT_COUNTRY_SETTINGS } from '../../country/CountryManager';
import { NetherlandsTaxCalculator } from '../../tax/calculators/NetherlandsTaxCalculator';
import {
  EligibilityConditionItem,
  LegislationPeriod,
  SickPayInput,
  SickPayResult,
  UnemploymentInput,
  UnemploymentResult,
} from '../types';

// Netherlands 2026 Parameters (UWV WW-uitkering & Ziektewet / WAZO)
export const NL_MAX_DAGLOON_H1_2026 = 304.25; // 2026-01-01 .. 2026-06-30
export const NL_MAX_DAGLOON_H2_2026 = 309.91; // 2026-07-01 .. 2026-12-31
export const NL_AVG_WORK_DAYS_PER_MONTH = 21.75;

export const NL_UNEMPLOYMENT_LEGISLATION_2026: LegislationPeriod = {
  country: 'NL',
  legislationYear: '2026',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
  authorityKey: 'uwv',
};

export const NL_SICK_PAY_LEGISLATION_2026: LegislationPeriod = {
  country: 'NL',
  legislationYear: '2026',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
  authorityKey: 'uwv',
};

export function getNlMaxDagloon2026(dateStr: string): number {
  return dateStr >= '2026-07-01' ? NL_MAX_DAGLOON_H2_2026 : NL_MAX_DAGLOON_H1_2026;
}

function isDateWithinPeriod(dateStr: string, period: LegislationPeriod): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  return dateStr >= period.effectiveFrom && dateStr <= period.effectiveTo;
}

function countWeekdaysInclusive(
  startDate: string,
  endDate: string
): { valid: boolean; totalDays: number; workingDays: number } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return { valid: false, totalDays: 0, workingDays: 0 };
  }
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  if (endUtc < startUtc) {
    return { valid: false, totalDays: 0, workingDays: 0 };
  }

  let totalDays = 0;
  let workingDays = 0;
  for (let ms = startUtc; ms <= endUtc; ms += 86_400_000) {
    totalDays += 1;
    const dow = new Date(ms).getUTCDay();
    if (dow >= 1 && dow <= 5) {
      workingDays += 1;
    }
  }
  return { valid: true, totalDays, workingDays };
}

/**
 * Netherlands 2026 WW-uitkering (UWV)
 */
export function calculateNetherlandsUnemployment2026(input: UnemploymentInput): UnemploymentResult {
  if (!isDateWithinPeriod(input.terminationDate, NL_UNEMPLOYMENT_LEGISLATION_2026)) {
    return {
      supported: false,
      unsupportedReason: 'out_of_legislation_period',
      country: 'NL',
      currency: 'EUR',
      legislationPeriod: NL_UNEMPLOYMENT_LEGISLATION_2026,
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

  const meets26of36 = Boolean(input.nlMeets26of36Weeks);
  const reasonOk =
    input.terminationReason !== 'voluntary_resignation' &&
    input.terminationReason !== 'misconduct';
  const monthlyGross = Math.max(0, input.monthlyGrossSalary || 0);

  const conditionsChecklist: EligibilityConditionItem[] = [
    { key: 'nl_26_of_36', passed: meets26of36 },
    { key: 'nl_reason', passed: reasonOk },
  ];

  const ineligibilityKeys: string[] = [];
  if (!meets26of36) ineligibilityKeys.push('nl_26_of_36');
  if (!reasonOk) ineligibilityKeys.push('nl_reason');
  if (monthlyGross <= 0) ineligibilityKeys.push('invalid_earnings');

  if (!meets26of36 || !reasonOk || monthlyGross <= 0) {
    return {
      supported: true,
      country: 'NL',
      currency: 'EUR',
      legislationPeriod: NL_UNEMPLOYMENT_LEGISLATION_2026,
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
      noteKeys: ['nl_ww_75_70_note'],
    };
  }

  const maxDagloon = getNlMaxDagloon2026(input.terminationDate);
  const dagloon = Math.min(monthlyGross / NL_AVG_WORK_DAYS_PER_MONTH, maxDagloon);
  const cappedMonthly = dagloon * NL_AVG_WORK_DAYS_PER_MONTH;

  const first2MonthsGross = cappedMonthly * 0.75;
  const laterMonthsGross = cappedMonthly * 0.7;

  const workYears = Math.max(0, Math.floor(input.nlWorkHistoryYears || 0));
  const durationMonths = Math.min(
    24,
    Math.max(3, workYears <= 10 ? workYears : 10 + Math.floor((workYears - 10) * 0.5))
  );
  const durationDays = durationMonths * 30;

  const settingsForTax = input.countrySettings ?? DEFAULT_COUNTRY_SETTINGS;
  const first2Tax = NetherlandsTaxCalculator.calculateFromAnnualGross(
    first2MonthsGross * 12,
    settingsForTax
  );
  const laterTax = NetherlandsTaxCalculator.calculateFromAnnualGross(
    laterMonthsGross * 12,
    settingsForTax
  );

  const first2MonthsCount = Math.min(2, durationMonths);
  const laterMonthsCount = Math.max(0, durationMonths - 2);

  const estimatedTotalGross =
    first2MonthsCount * first2MonthsGross + laterMonthsCount * laterMonthsGross;
  const estimatedTotalNet =
    first2MonthsCount * first2Tax.monthlyNet + laterMonthsCount * laterTax.monthlyNet;

  return {
    supported: true,
    country: 'NL',
    currency: 'EUR',
    legislationPeriod: NL_UNEMPLOYMENT_LEGISLATION_2026,
    eligible: true,
    ineligibilityKeys: [],
    conditionsChecklist,
    estimatedMonthlyGross: first2MonthsGross,
    estimatedMonthlyNet: first2Tax.monthlyNet,
    estimatedDeductionsMonthly: Math.max(0, first2MonthsGross - first2Tax.monthlyNet),
    durationDays,
    durationMonths,
    estimatedTotalGross,
    estimatedTotalNet,
    noteKeys: ['nl_ww_75_70_note'],
  };
}

/**
 * Netherlands 2026 Ziektewet / Loondoorbetaling & WAZO (UWV)
 */
export function calculateNetherlandsSickPay2026(input: SickPayInput): SickPayResult {
  if (!isDateWithinPeriod(input.startDate, NL_SICK_PAY_LEGISLATION_2026)) {
    return {
      supported: false,
      unsupportedReason: 'out_of_legislation_period',
      country: 'NL',
      currency: 'EUR',
      legislationPeriod: NL_SICK_PAY_LEGISLATION_2026,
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

  const { valid: validDateRange, totalDays: totalReportDays, workingDays } =
    countWeekdaysInclusive(input.startDate, input.endDate);
  const monthlyGross = Math.max(0, input.monthlyGrossSalary || 0);

  if (!validDateRange || monthlyGross <= 0) {
    return {
      supported: true,
      country: 'NL',
      currency: 'EUR',
      legislationPeriod: NL_SICK_PAY_LEGISLATION_2026,
      eligible: false,
      ineligibilityKeys: [
        ...(!validDateRange ? ['invalid_date_range'] : []),
        ...(monthlyGross <= 0 ? ['invalid_earnings'] : []),
      ],
      validDateRange,
      totalReportDays,
      waitingDays: 0,
      paidDays: workingDays,
      appliedRatePercent: 0,
      dailyGrossAllowance: 0,
      totalGrossPayment: 0,
      totalDeductions: 0,
      estimatedNetPayment: 0,
      noteKeys: [],
    };
  }

  const maxDagloon = getNlMaxDagloon2026(input.startDate);
  const dagloon = Math.min(monthlyGross / NL_AVG_WORK_DAYS_PER_MONTH, maxDagloon);
  const isMaternity = input.reportType === 'maternity';
  const rate = isMaternity ? 1.0 : 0.7;
  const appliedRatePercent = isMaternity ? 100 : 70;

  const dailyGrossAllowance = dagloon * rate;
  const totalGrossPayment = dailyGrossAllowance * workingDays;

  const taxResult = NetherlandsTaxCalculator.calculateFromAnnualGross(
    dailyGrossAllowance * NL_AVG_WORK_DAYS_PER_MONTH * 12,
    input.countrySettings ?? DEFAULT_COUNTRY_SETTINGS
  );
  const effectiveTaxRate = Math.min(0.495, Math.max(0, taxResult.effectiveDeductionRate / 100));
  const totalDeductions = totalGrossPayment * effectiveTaxRate;
  const estimatedNetPayment = totalGrossPayment - totalDeductions;

  return {
    supported: true,
    country: 'NL',
    currency: 'EUR',
    legislationPeriod: NL_SICK_PAY_LEGISLATION_2026,
    eligible: true,
    ineligibilityKeys: [],
    validDateRange: true,
    totalReportDays,
    waitingDays: 0,
    paidDays: workingDays,
    appliedRatePercent,
    dailyGrossAllowance,
    totalGrossPayment,
    totalDeductions,
    estimatedNetPayment,
    noteKeys: ['nl_zw_weekdays_note'],
  };
}

import {
  EligibilityConditionItem,
  LegislationPeriod,
  SickPayInput,
  SickPayResult,
  UnemploymentInput,
  UnemploymentResult,
} from '../types';

// UK 2026/27 Statutory Rates (6 April 2026 - 5 April 2027)
export const UK_JSA_UNDER_25_WEEKLY_2026 = 75.65;
export const UK_JSA_25_PLUS_WEEKLY_2026 = 95.55;
export const UK_SSP_WEEKLY_FLAT_2026 = 123.25;
export const UK_SSP_EARNINGS_PERCENT = 0.8;

export const GB_UNEMPLOYMENT_LEGISLATION_2026: LegislationPeriod = {
  country: 'GB',
  legislationYear: '2026/27',
  effectiveFrom: '2026-04-06',
  effectiveTo: '2027-04-05',
  authorityKey: 'dwp',
};

export const GB_SICK_PAY_LEGISLATION_2026: LegislationPeriod = {
  country: 'GB',
  legislationYear: '2026/27',
  effectiveFrom: '2026-04-06',
  effectiveTo: '2027-04-05',
  authorityKey: 'dwp',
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
 * UK 2026/27 New Style Jobseeker's Allowance (JSA)
 */
export function calculateUKUnemployment2026(input: UnemploymentInput): UnemploymentResult {
  if (!isDateWithinPeriod(input.terminationDate, GB_UNEMPLOYMENT_LEGISLATION_2026)) {
    return {
      supported: false,
      unsupportedReason: 'out_of_legislation_period',
      country: 'GB',
      currency: 'GBP',
      legislationPeriod: GB_UNEMPLOYMENT_LEGISLATION_2026,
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

  const niOk = Boolean(input.gbHasSufficientNiCredits);
  const reasonOk =
    input.terminationReason !== 'voluntary_resignation' &&
    input.terminationReason !== 'misconduct';

  const conditionsChecklist: EligibilityConditionItem[] = [
    { key: 'gb_ni_credits', passed: niOk },
    { key: 'gb_reason', passed: reasonOk },
  ];

  const ineligibilityKeys: string[] = [];
  if (!niOk) ineligibilityKeys.push('gb_ni_credits');
  if (!reasonOk) ineligibilityKeys.push('gb_reason');

  if (!niOk || !reasonOk) {
    return {
      supported: true,
      country: 'GB',
      currency: 'GBP',
      legislationPeriod: GB_UNEMPLOYMENT_LEGISLATION_2026,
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
      noteKeys: ['gb_jsa_taxable_note'],
    };
  }

  const age = Math.max(16, Math.round(input.age || 25));
  const weeklyRate = age >= 25 ? UK_JSA_25_PLUS_WEEKLY_2026 : UK_JSA_UNDER_25_WEEKLY_2026;
  const estimatedMonthlyGross = (weeklyRate * 52) / 12;
  const durationDays = 182; // 26 weeks maximum
  const durationMonths = 6;
  const totalPayment = weeklyRate * 26;

  return {
    supported: true,
    country: 'GB',
    currency: 'GBP',
    legislationPeriod: GB_UNEMPLOYMENT_LEGISLATION_2026,
    eligible: true,
    ineligibilityKeys: [],
    conditionsChecklist,
    estimatedMonthlyGross,
    estimatedMonthlyNet: estimatedMonthlyGross,
    estimatedDeductionsMonthly: 0,
    durationDays,
    durationMonths,
    estimatedTotalGross: totalPayment,
    estimatedTotalNet: totalPayment,
    noteKeys: ['gb_jsa_taxable_note'],
  };
}

/**
 * UK 2026/27 Statutory Sick Pay (SSP) - Day-one entitlement, min(£123.25/wk, 80% weekly earnings)
 */
export function calculateUKSickPay2026(input: SickPayInput): SickPayResult {
  if (!isDateWithinPeriod(input.startDate, GB_SICK_PAY_LEGISLATION_2026)) {
    return {
      supported: false,
      unsupportedReason: 'out_of_legislation_period',
      country: 'GB',
      currency: 'GBP',
      legislationPeriod: GB_SICK_PAY_LEGISLATION_2026,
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
      country: 'GB',
      currency: 'GBP',
      legislationPeriod: GB_SICK_PAY_LEGISLATION_2026,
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

  const weeklyEarnings = (monthlyGross * 12) / 52;
  const maxPaidDays = Math.min(totalReportDays, 196); // up to 28 weeks

  if (input.reportType === 'maternity') {
    // Statutory Maternity Pay (SMP): first 6 weeks 90% earnings, remaining weeks £194.32/wk or 90% if lower
    const paidWeeks = maxPaidDays / 7;
    const first6Weeks = Math.min(6, paidWeeks);
    const laterWeeks = Math.max(0, paidWeeks - 6);
    const smpLaterWeekly = Math.min(194.32, weeklyEarnings * 0.9);
    const totalGross = first6Weeks * (weeklyEarnings * 0.9) + laterWeeks * smpLaterWeekly;
    return {
      supported: true,
      country: 'GB',
      currency: 'GBP',
      legislationPeriod: GB_SICK_PAY_LEGISLATION_2026,
      eligible: true,
      ineligibilityKeys: [],
      validDateRange: true,
      totalReportDays,
      waitingDays: 0,
      paidDays: maxPaidDays,
      appliedRatePercent: 90,
      dailyGrossAllowance: totalGross / Math.max(1, maxPaidDays),
      totalGrossPayment: totalGross,
      totalDeductions: 0,
      estimatedNetPayment: totalGross,
      noteKeys: ['gb_ssp_day_one_note'],
    };
  }

  const weeklySsp = Math.min(
    UK_SSP_WEEKLY_FLAT_2026,
    weeklyEarnings * UK_SSP_EARNINGS_PERCENT
  );
  const dailyGrossAllowance = weeklySsp / 7;
  const totalGrossPayment = dailyGrossAllowance * maxPaidDays;

  return {
    supported: true,
    country: 'GB',
    currency: 'GBP',
    legislationPeriod: GB_SICK_PAY_LEGISLATION_2026,
    eligible: true,
    ineligibilityKeys: [],
    validDateRange: true,
    totalReportDays,
    waitingDays: 0, // Abolished effective April 2026
    paidDays: maxPaidDays,
    appliedRatePercent: 80,
    dailyGrossAllowance,
    totalGrossPayment,
    totalDeductions: 0,
    estimatedNetPayment: totalGrossPayment,
    noteKeys: ['gb_ssp_day_one_note'],
  };
}

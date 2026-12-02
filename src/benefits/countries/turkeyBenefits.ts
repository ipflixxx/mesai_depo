import {
  EligibilityConditionItem,
  LegislationPeriod,
  SickPayInput,
  SickPayResult,
  UnemploymentInput,
  UnemploymentResult,
} from '../types';

// 2026 Turkey Statutory Parameters (4447 sayılı Kanun & 5510 sayılı Kanun / 7566 sayılı Kanun)
export const TR_MIN_WAGE_MONTHLY_GROSS_2026 = 33030;
export const TR_MIN_WAGE_DAILY_GROSS_2026 = 1101;
export const TR_SGK_MONTHLY_CAP_2026 = 297270; // 9 x 33,030 TL
export const TR_SGK_DAILY_CAP_2026 = 9909; // 9 x 1,101 TL
export const TR_UNEMPLOYMENT_MIN_MONTHLY_2026 = TR_MIN_WAGE_MONTHLY_GROSS_2026 * 0.4; // 13,212 TL
export const TR_UNEMPLOYMENT_MAX_MONTHLY_2026 = TR_MIN_WAGE_MONTHLY_GROSS_2026 * 0.8; // 26,424 TL
export const TR_STAMP_TAX_RATE = 0.00759;

export const TR_UNEMPLOYMENT_LEGISLATION_2026: LegislationPeriod = {
  country: 'TR',
  legislationYear: '2026',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
  authorityKey: 'iskur',
};

export const TR_SICK_PAY_LEGISLATION_2026: LegislationPeriod = {
  country: 'TR',
  legislationYear: '2026',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
  authorityKey: 'sgk',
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
 * Turkey 2026 Unemployment Benefit (İŞKUR - 4447 sayılı Kanun md. 50)
 */
export function calculateTurkeyUnemployment2026(input: UnemploymentInput): UnemploymentResult {
  if (!isDateWithinPeriod(input.terminationDate, TR_UNEMPLOYMENT_LEGISLATION_2026)) {
    return {
      supported: false,
      unsupportedReason: 'out_of_legislation_period',
      country: 'TR',
      currency: 'TRY',
      legislationPeriod: TR_UNEMPLOYMENT_LEGISLATION_2026,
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

  const reasonEligible =
    input.terminationReason !== 'voluntary_resignation' &&
    input.terminationReason !== 'misconduct';
  const days600Ok = input.trPremiumDaysLast3Years >= 600;
  const last120Ok = Boolean(input.trWorkedLast120Days);

  const conditionsChecklist: EligibilityConditionItem[] = [
    { key: 'tr_reason', passed: reasonEligible },
    { key: 'tr_last_120', passed: last120Ok },
    { key: 'tr_600_days', passed: days600Ok },
  ];

  const ineligibilityKeys: string[] = [];
  if (!reasonEligible) ineligibilityKeys.push('tr_reason');
  if (!last120Ok) ineligibilityKeys.push('tr_last_120');
  if (!days600Ok) ineligibilityKeys.push('tr_600_days');

  const eligible = reasonEligible && last120Ok && days600Ok;

  let durationDays = 0;
  if (eligible) {
    if (input.trPremiumDaysLast3Years >= 1080) durationDays = 300;
    else if (input.trPremiumDaysLast3Years >= 900) durationDays = 240;
    else durationDays = 180;
  }
  const durationMonths = durationDays / 30;

  const cleanMonths = input.trLast4MonthsGross.map((val) => {
    const num = Number.isFinite(val) && val > 0 ? val : 0;
    return Math.min(num, TR_SGK_MONTHLY_CAP_2026);
  });
  const total4Months = cleanMonths.reduce((acc, v) => acc + v, 0);
  const avgMonthlyGross = total4Months / 4;

  if (!eligible || avgMonthlyGross <= 0) {
    return {
      supported: true,
      country: 'TR',
      currency: 'TRY',
      legislationPeriod: TR_UNEMPLOYMENT_LEGISLATION_2026,
      eligible: false,
      ineligibilityKeys:
        avgMonthlyGross <= 0 && eligible ? ['invalid_earnings'] : ineligibilityKeys,
      conditionsChecklist,
      estimatedMonthlyGross: 0,
      estimatedMonthlyNet: 0,
      estimatedDeductionsMonthly: 0,
      durationDays: 0,
      durationMonths: 0,
      estimatedTotalGross: 0,
      estimatedTotalNet: 0,
      noteKeys: ['tr_iskur_apply_30_days'],
    };
  }

  const rawMonthlyBenefit = avgMonthlyGross * 0.4;
  const estimatedMonthlyGross = Math.min(
    TR_UNEMPLOYMENT_MAX_MONTHLY_2026,
    Math.max(TR_UNEMPLOYMENT_MIN_MONTHLY_2026, rawMonthlyBenefit)
  );
  const estimatedDeductionsMonthly = estimatedMonthlyGross * TR_STAMP_TAX_RATE;
  const estimatedMonthlyNet = estimatedMonthlyGross - estimatedDeductionsMonthly;

  return {
    supported: true,
    country: 'TR',
    currency: 'TRY',
    legislationPeriod: TR_UNEMPLOYMENT_LEGISLATION_2026,
    eligible: true,
    ineligibilityKeys: [],
    conditionsChecklist,
    estimatedMonthlyGross,
    estimatedMonthlyNet,
    estimatedDeductionsMonthly,
    durationDays,
    durationMonths,
    estimatedTotalGross: estimatedMonthlyGross * durationMonths,
    estimatedTotalNet: estimatedMonthlyNet * durationMonths,
    noteKeys: ['tr_iskur_apply_30_days', 'tr_iskur_stamp_only'],
  };
}

/**
 * Turkey 2026 Temporary Incapacity Benefit (SGK Rapor Parası - 5510 sayılı Kanun md. 17 & 18)
 */
export function calculateTurkeySickPay2026(input: SickPayInput): SickPayResult {
  if (!isDateWithinPeriod(input.startDate, TR_SICK_PAY_LEGISLATION_2026)) {
    return {
      supported: false,
      unsupportedReason: 'out_of_legislation_period',
      country: 'TR',
      currency: 'TRY',
      legislationPeriod: TR_SICK_PAY_LEGISLATION_2026,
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

  const isWorkInjuryOrOccupational =
    input.reportType === 'work_accident' || input.reportType === 'occupational_disease';
  const isMaternity = input.reportType === 'maternity';
  const isIllness = input.reportType === 'illness';

  const premiumDays = Math.max(0, Math.round(input.trLast12MonthsPremiumDays || 0));
  const totalGross12m = Math.max(0, input.trLast12MonthsGrossTotal || 0);

  // Eligibility: illness & maternity require >= 90 short-term insurance days in last 12 months;
  // work accident / occupational disease have no prior premium days requirement.
  const eligible = isWorkInjuryOrOccupational || premiumDays >= 90;
  const ineligibilityKeys: string[] = [];
  if (!eligible) ineligibilityKeys.push('tr_sgk_90_days');
  if (!validDateRange) ineligibilityKeys.push('invalid_date_range');
  if (totalGross12m <= 0 || premiumDays <= 0) ineligibilityKeys.push('invalid_earnings');

  // Waiting days: illness omits first 2 days; work accident, occupational disease & maternity pay from day 1
  const waitingDays = isIllness ? Math.min(2, totalReportDays) : 0;
  const paidDays = validDateRange ? Math.max(0, totalReportDays - waitingDays) : 0;

  // Rate: inpatient = 1/2 (50%), outpatient = 2/3 (66.67%)
  const rate = input.treatmentType === 'inpatient' ? 0.5 : 2 / 3;
  const appliedRatePercent = input.treatmentType === 'inpatient' ? 50 : 66.67;

  if (!validDateRange || !eligible || totalGross12m <= 0 || premiumDays <= 0) {
    return {
      supported: true,
      country: 'TR',
      currency: 'TRY',
      legislationPeriod: TR_SICK_PAY_LEGISLATION_2026,
      eligible: eligible && validDateRange && totalGross12m > 0 && premiumDays > 0,
      ineligibilityKeys,
      validDateRange,
      totalReportDays,
      waitingDays,
      paidDays,
      appliedRatePercent,
      dailyGrossAllowance: 0,
      totalGrossPayment: 0,
      totalDeductions: 0,
      estimatedNetPayment: 0,
      noteKeys: ['tr_sgk_no_tax_direct'],
    };
  }

  let avgDailyGross = totalGross12m / premiumDays;
  // Floor at 2026 daily minimum wage, cap at 2026 daily SGK cap (9x)
  avgDailyGross = Math.min(
    TR_SGK_DAILY_CAP_2026,
    Math.max(TR_MIN_WAGE_DAILY_GROSS_2026, avgDailyGross)
  );

  // 5510 md. 17: If < 180 short-term premium days in last 12 months for illness/maternity,
  // daily earning used in calculation cannot exceed 2x daily minimum wage.
  const noteKeys = ['tr_sgk_no_tax_direct'];
  if ((isIllness || isMaternity) && premiumDays < 180) {
    avgDailyGross = Math.min(avgDailyGross, TR_MIN_WAGE_DAILY_GROSS_2026 * 2);
    noteKeys.push('tr_sgk_under_180_cap');
  }
  if (isIllness) {
    noteKeys.push('tr_sgk_illness_2_days');
  } else {
    noteKeys.push('tr_sgk_from_day_one');
  }

  const dailyGrossAllowance = avgDailyGross * rate;
  const totalGrossPayment = dailyGrossAllowance * paidDays;

  return {
    supported: true,
    country: 'TR',
    currency: 'TRY',
    legislationPeriod: TR_SICK_PAY_LEGISLATION_2026,
    eligible: true,
    ineligibilityKeys: [],
    validDateRange: true,
    totalReportDays,
    waitingDays,
    paidDays,
    appliedRatePercent,
    dailyGrossAllowance,
    totalGrossPayment,
    totalDeductions: 0,
    estimatedNetPayment: totalGrossPayment,
    noteKeys,
  };
}

import {
  EligibilityConditionItem,
  LegislationPeriod,
  SickPayInput,
  SickPayResult,
  UnemploymentInput,
  UnemploymentResult,
} from '../types';

// France 2026 Parameters (France Travail ARE & Ameli IJSS)
export const FR_PMSS_MONTHLY_2026 = 4005;
export const FR_ARE_FLOOR_DAILY_2026 = 32.13;
export const FR_ARE_CAP_DAILY_2026 = 290.0;
export const FR_ARE_CSG_THRESHOLD_DAILY_2026 = 63.0;
export const FR_CSG_CRDS_RATE = 0.067;
export const FR_IJSS_ILLNESS_CAP_DAILY_2026 = 41.95; // 50% of 1.4x SMIC
export const FR_IJSS_AT_CAP_28D_NOV_2026 = 65.17; // 60% of 1.8x SMIC reform (startDate >= 2026-11-01)
export const FR_IJSS_AT_CAP_29D_NOV_2026 = 86.9; // 80% of 1.8x SMIC reform (startDate >= 2026-11-01)
export const FR_IJSS_AT_CAP_28D_PRE_NOV_2026 = 239.04;
export const FR_IJSS_AT_CAP_29D_PRE_NOV_2026 = 318.72;
export const FR_IJSS_MATERNITY_CAP_DAILY_2026 = 101.56;

export const FR_UNEMPLOYMENT_LEGISLATION_2026: LegislationPeriod = {
  country: 'FR',
  legislationYear: '2026',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
  authorityKey: 'france_travail',
};

export const FR_SICK_PAY_LEGISLATION_2026: LegislationPeriod = {
  country: 'FR',
  legislationYear: '2026',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
  authorityKey: 'ameli',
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
 * France 2026 ARE (Allocation d'aide au Retour à l'Emploi - France Travail)
 */
export function calculateFranceUnemployment2026(input: UnemploymentInput): UnemploymentResult {
  if (!isDateWithinPeriod(input.terminationDate, FR_UNEMPLOYMENT_LEGISLATION_2026)) {
    return {
      supported: false,
      unsupportedReason: 'out_of_legislation_period',
      country: 'FR',
      currency: 'EUR',
      legislationPeriod: FR_UNEMPLOYMENT_LEGISLATION_2026,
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

  const workedMonths = Math.max(0, Math.round(input.frWorkedMonthsLast24m || 0));
  const workedOk = workedMonths >= 6;
  const reasonOk = input.terminationReason !== 'voluntary_resignation';
  const monthlyGross = Math.max(0, input.monthlyGrossSalary || 0);

  const conditionsChecklist: EligibilityConditionItem[] = [
    { key: 'fr_6m_worked', passed: workedOk },
    { key: 'fr_reason', passed: reasonOk },
  ];

  const ineligibilityKeys: string[] = [];
  if (!workedOk) ineligibilityKeys.push('fr_6m_worked');
  if (!reasonOk) ineligibilityKeys.push('fr_reason');
  if (monthlyGross <= 0) ineligibilityKeys.push('invalid_earnings');

  if (!workedOk || !reasonOk || monthlyGross <= 0) {
    return {
      supported: true,
      country: 'FR',
      currency: 'EUR',
      legislationPeriod: FR_UNEMPLOYMENT_LEGISLATION_2026,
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
      noteKeys: ['fr_are_differe_note'],
    };
  }

  // SJR capped at 4x PMSS
  const cappedMonthly = Math.min(monthlyGross, FR_PMSS_MONTHLY_2026 * 4);
  const sjr = (cappedMonthly * 12) / 365;
  const rawDaily = Math.max(0.404 * sjr + 13.11, 0.57 * sjr);
  const dailyGross = Math.min(
    FR_ARE_CAP_DAILY_2026,
    0.75 * sjr,
    Math.max(FR_ARE_FLOOR_DAILY_2026, rawDaily)
  );

  // Deductions: 3% supplementary pension on SJR (never below floor) + 6.7% CSG/CRDS above threshold
  const pensionDeduction =
    dailyGross > FR_ARE_FLOOR_DAILY_2026
      ? Math.max(0, Math.min(sjr * 0.03, dailyGross - FR_ARE_FLOOR_DAILY_2026))
      : 0;
  const csgCrds =
    dailyGross > FR_ARE_CSG_THRESHOLD_DAILY_2026 ? dailyGross * FR_CSG_CRDS_RATE : 0;
  const dailyNet = Math.max(0, dailyGross - pensionDeduction - csgCrds);

  const age = Math.max(16, Math.round(input.age || 30));
  const maxMonths =
    age >= 57 ? 22.5 : age >= 55 ? 18 : input.terminationDate >= '2026-09-01' ? 15 : 18;
  const durationMonths = Math.min(
    maxMonths,
    Math.max(6, Math.round(workedMonths * 0.75 * 2) / 2)
  );
  const durationDays = Math.round(durationMonths * 30.4);

  const estimatedMonthlyGross = dailyGross * 30.4;
  const estimatedMonthlyNet = dailyNet * 30.4;
  const estimatedDeductionsMonthly = Math.max(0, estimatedMonthlyGross - estimatedMonthlyNet);

  return {
    supported: true,
    country: 'FR',
    currency: 'EUR',
    legislationPeriod: FR_UNEMPLOYMENT_LEGISLATION_2026,
    eligible: true,
    ineligibilityKeys: [],
    conditionsChecklist,
    estimatedMonthlyGross,
    estimatedMonthlyNet,
    estimatedDeductionsMonthly,
    durationDays,
    durationMonths,
    estimatedTotalGross: dailyGross * durationDays,
    estimatedTotalNet: dailyNet * durationDays,
    noteKeys: ['fr_are_differe_note'],
  };
}

/**
 * France 2026 IJSS (Indemnités Journalières de Sécurité Sociale - Ameli)
 */
export function calculateFranceSickPay2026(input: SickPayInput): SickPayResult {
  if (!isDateWithinPeriod(input.startDate, FR_SICK_PAY_LEGISLATION_2026)) {
    return {
      supported: false,
      unsupportedReason: 'out_of_legislation_period',
      country: 'FR',
      currency: 'EUR',
      legislationPeriod: FR_SICK_PAY_LEGISLATION_2026,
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
      country: 'FR',
      currency: 'EUR',
      legislationPeriod: FR_SICK_PAY_LEGISLATION_2026,
      eligible: false,
      ineligibilityKeys: [
        ...(!validDateRange ? ['invalid_date_range'] : []),
        ...(monthlyGross <= 0 ? ['invalid_earnings'] : []),
      ],
      validDateRange,
      totalReportDays,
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

  const sjb = (monthlyGross * 3) / 91.25;

  if (input.reportType === 'work_accident' || input.reportType === 'occupational_disease') {
    const waitingDays = 0;
    const paidDays = totalReportDays;
    const first28 = Math.min(28, paidDays);
    const after28 = Math.max(0, paidDays - 28);

    const postReform = input.startDate >= '2026-11-01';
    const cap28 = postReform ? FR_IJSS_AT_CAP_28D_NOV_2026 : FR_IJSS_AT_CAP_28D_PRE_NOV_2026;
    const cap29 = postReform ? FR_IJSS_AT_CAP_29D_NOV_2026 : FR_IJSS_AT_CAP_29D_PRE_NOV_2026;

    const dailyFirst28 = Math.min(cap28, sjb * 0.6);
    const dailyAfter28 = Math.min(cap29, sjb * 0.8);
    const totalGrossPayment = first28 * dailyFirst28 + after28 * dailyAfter28;
    const totalDeductions = totalGrossPayment * FR_CSG_CRDS_RATE;
    const estimatedNetPayment = totalGrossPayment - totalDeductions;

    return {
      supported: true,
      country: 'FR',
      currency: 'EUR',
      legislationPeriod: FR_SICK_PAY_LEGISLATION_2026,
      eligible: true,
      ineligibilityKeys: [],
      validDateRange: true,
      totalReportDays,
      waitingDays,
      paidDays,
      appliedRatePercent: after28 > 0 ? 80 : 60,
      dailyGrossAllowance: totalGrossPayment / Math.max(1, paidDays),
      totalGrossPayment,
      totalDeductions,
      estimatedNetPayment,
      noteKeys: ['fr_ijss_csg_note'],
    };
  }

  if (input.reportType === 'maternity') {
    const waitingDays = 0;
    const paidDays = totalReportDays;
    const dailyGrossAllowance = Math.min(FR_IJSS_MATERNITY_CAP_DAILY_2026, sjb * 0.79);
    const totalGrossPayment = dailyGrossAllowance * paidDays;
    const totalDeductions = totalGrossPayment * FR_CSG_CRDS_RATE;
    return {
      supported: true,
      country: 'FR',
      currency: 'EUR',
      legislationPeriod: FR_SICK_PAY_LEGISLATION_2026,
      eligible: true,
      ineligibilityKeys: [],
      validDateRange: true,
      totalReportDays,
      waitingDays,
      paidDays,
      appliedRatePercent: 79,
      dailyGrossAllowance,
      totalGrossPayment,
      totalDeductions,
      estimatedNetPayment: totalGrossPayment - totalDeductions,
      noteKeys: ['fr_ijss_csg_note'],
    };
  }

  // Standard illness: 3-day carence, 50% SJB capped at €41.95/day
  const waitingDays = Math.min(3, totalReportDays);
  const paidDays = Math.max(0, totalReportDays - waitingDays);
  const dailyGrossAllowance = Math.min(FR_IJSS_ILLNESS_CAP_DAILY_2026, sjb * 0.5);
  const totalGrossPayment = dailyGrossAllowance * paidDays;
  const totalDeductions = totalGrossPayment * FR_CSG_CRDS_RATE;

  return {
    supported: true,
    country: 'FR',
    currency: 'EUR',
    legislationPeriod: FR_SICK_PAY_LEGISLATION_2026,
    eligible: true,
    ineligibilityKeys: [],
    validDateRange: true,
    totalReportDays,
    waitingDays,
    paidDays,
    appliedRatePercent: 50,
    dailyGrossAllowance,
    totalGrossPayment,
    totalDeductions,
    estimatedNetPayment: totalGrossPayment - totalDeductions,
    noteKeys: ['fr_ijss_3_days_note', 'fr_ijss_csg_note'],
  };
}

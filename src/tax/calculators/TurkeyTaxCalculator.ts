import { CountrySettings } from '../../types/mesai';
import { CountryTaxCalculator, TaxCalculationResult } from '../types';

const TR_MIN_WAGE_MONTHLY_GROSS_2026 = 33030;
const TR_SGK_CAP_MONTHLY_2026 = 297270;
const TR_SGK_WORKER_RATE = 0.14;
const TR_UNEMPLOYMENT_WORKER_RATE = 0.01;
const TR_STAMP_TAX_RATE = 0.00759;

const TR_BRACKETS_2026: readonly { upTo: number; rate: number }[] = [
  { upTo: 190000, rate: 0.15 },
  { upTo: 400000, rate: 0.2 },
  { upTo: 1500000, rate: 0.27 },
  { upTo: 5300000, rate: 0.35 },
  { upTo: Infinity, rate: 0.4 },
];

function computeCumulativeTrIncomeTax(cumulativeBase: number): number {
  if (cumulativeBase <= 0) return 0;
  let remaining = cumulativeBase;
  let prevCap = 0;
  let tax = 0;
  for (const bracket of TR_BRACKETS_2026) {
    const slice = Math.min(remaining, bracket.upTo - prevCap);
    if (slice <= 0) break;
    tax += slice * bracket.rate;
    remaining -= slice;
    prevCap = bracket.upTo;
    if (remaining <= 0) break;
  }
  return tax;
}

export const TurkeyTaxCalculator: CountryTaxCalculator = {
  country: 'TR',
  currency: 'TRY',
  taxYear: '2026',

  calculateFromAnnualGross(
    annualGrossInput: number,
    _countrySettings: CountrySettings
  ): Omit<TaxCalculationResult, 'inputMode'> {
    const annualGross = Math.max(0, annualGrossInput);
    const monthlyGross = annualGross / 12;

    if (annualGross <= 0) {
      return {
        supported: true,
        country: 'TR',
        currency: 'TRY',
        taxYear: '2026',
        monthlyGross: 0,
        annualGross: 0,
        monthlyIncomeTax: 0,
        annualIncomeTax: 0,
        monthlySocialSecurity: 0,
        annualSocialSecurity: 0,
        monthlyOtherDeductions: 0,
        annualOtherDeductions: 0,
        monthlyTotalDeductions: 0,
        annualTotalDeductions: 0,
        monthlyNet: 0,
        annualNet: 0,
        effectiveDeductionRate: 0,
        breakdown: [],
      };
    }

    const monthlySgkBase = Math.min(monthlyGross, TR_SGK_CAP_MONTHLY_2026);
    const monthlySgk = monthlySgkBase * TR_SGK_WORKER_RATE;
    const monthlyUnemp = monthlySgkBase * TR_UNEMPLOYMENT_WORKER_RATE;
    const monthlySocialSecurity = monthlySgk + monthlyUnemp;
    const annualSocialSecurity = monthlySocialSecurity * 12;

    const monthlyTaxableBase = Math.max(0, monthlyGross - monthlySocialSecurity);
    const minWageMonthlyTaxBase =
      TR_MIN_WAGE_MONTHLY_GROSS_2026 * (1 - (TR_SGK_WORKER_RATE + TR_UNEMPLOYMENT_WORKER_RATE));

    let prevEmpCumTax = 0;
    let prevMinCumTax = 0;
    let annualIncomeTax = 0;

    for (let m = 1; m <= 12; m++) {
      const empCumTax = computeCumulativeTrIncomeTax(monthlyTaxableBase * m);
      const empMonthRawTax = Math.max(0, empCumTax - prevEmpCumTax);
      prevEmpCumTax = empCumTax;

      const minCumTax = computeCumulativeTrIncomeTax(minWageMonthlyTaxBase * m);
      const minMonthExemption = Math.max(0, minCumTax - prevMinCumTax);
      prevMinCumTax = minCumTax;

      annualIncomeTax += Math.max(0, empMonthRawTax - minMonthExemption);
    }

    const monthlyStampRaw = monthlyGross * TR_STAMP_TAX_RATE;
    const minWageStampExemption = TR_MIN_WAGE_MONTHLY_GROSS_2026 * TR_STAMP_TAX_RATE;
    const monthlyStampTax = Math.max(0, monthlyStampRaw - minWageStampExemption);
    const annualStampTax = monthlyStampTax * 12;

    const monthlyIncomeTax = annualIncomeTax / 12;
    const annualTotalDeductions = annualIncomeTax + annualSocialSecurity + annualStampTax;
    const monthlyTotalDeductions = annualTotalDeductions / 12;
    const annualNet = Math.max(0, annualGross - annualTotalDeductions);
    const monthlyNet = annualNet / 12;
    const effectiveDeductionRate = annualGross > 0 ? (annualTotalDeductions / annualGross) * 100 : 0;

    return {
      supported: true,
      country: 'TR',
      currency: 'TRY',
      taxYear: '2026',
      monthlyGross,
      annualGross,
      monthlyIncomeTax,
      annualIncomeTax,
      monthlySocialSecurity,
      annualSocialSecurity,
      monthlyOtherDeductions: monthlyStampTax,
      annualOtherDeductions: annualStampTax,
      monthlyTotalDeductions,
      annualTotalDeductions,
      monthlyNet,
      annualNet,
      effectiveDeductionRate,
      breakdown: [
        {
          key: 'tr_income_tax',
          category: 'income_tax',
          annualAmount: annualIncomeTax,
          monthlyAmount: monthlyIncomeTax,
        },
        {
          key: 'tr_sgk',
          category: 'social_security',
          annualAmount: monthlySgk * 12,
          monthlyAmount: monthlySgk,
        },
        {
          key: 'tr_unemployment',
          category: 'social_security',
          annualAmount: monthlyUnemp * 12,
          monthlyAmount: monthlyUnemp,
        },
        {
          key: 'tr_stamp_tax',
          category: 'other',
          annualAmount: annualStampTax,
          monthlyAmount: monthlyStampTax,
        },
      ],
    };
  },
};

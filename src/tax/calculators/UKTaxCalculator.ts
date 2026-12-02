import { CountrySettings } from '../../types/mesai';
import { CountryTaxCalculator, TaxCalculationResult } from '../types';

const UK_STANDARD_PA = 12570;
const UK_PA_TAPER_START = 100000;
const UK_NI_PT = 12570;
const UK_NI_UEL = 50270;

function computeUkPersonalAllowance(annualGross: number): number {
  if (annualGross <= UK_PA_TAPER_START) return UK_STANDARD_PA;
  const reduction = (annualGross - UK_PA_TAPER_START) / 2;
  return Math.max(0, UK_STANDARD_PA - reduction);
}

function computeEwniIncomeTax(annualGross: number, allowance: number): number {
  const taxable = Math.max(0, annualGross - allowance);
  if (taxable <= 0) return 0;

  // Taxable band widths: Basic 37,700 (up to 50,270 total), Higher up to 125,140 taxable, Additional >125,140
  const basicWidth = 37700;
  const higherTop = 125140;

  let tax = 0;
  const basicSlice = Math.min(taxable, basicWidth);
  tax += basicSlice * 0.2;

  if (taxable > basicWidth) {
    const higherSlice = Math.min(taxable, higherTop) - basicWidth;
    tax += higherSlice * 0.4;
  }
  if (taxable > higherTop) {
    tax += (taxable - higherTop) * 0.45;
  }
  return tax;
}

function computeScottishIncomeTax(annualGross: number, allowance: number): number {
  const taxable = Math.max(0, annualGross - allowance);
  if (taxable <= 0) return 0;

  // Scottish 2026/27 taxable band widths above Personal Allowance:
  // Starter 19% (3,967), Basic 20% (12,989), Intermediate 21% (14,136), Higher 42% (31,338), Advanced 45% (up to 125,140), Top 48% (>125,140)
  const bands: readonly { width: number; rate: number }[] = [
    { width: 3967, rate: 0.19 },
    { width: 12989, rate: 0.2 },
    { width: 14136, rate: 0.21 },
    { width: 31338, rate: 0.42 },
    { width: 125140 - (3967 + 12989 + 14136 + 31338), rate: 0.45 },
    { width: Infinity, rate: 0.48 },
  ];

  let remaining = taxable;
  let tax = 0;
  for (const b of bands) {
    const slice = Math.min(remaining, b.width);
    if (slice <= 0) break;
    tax += slice * b.rate;
    remaining -= slice;
  }
  return tax;
}

export const UKTaxCalculator: CountryTaxCalculator = {
  country: 'GB',
  currency: 'GBP',
  taxYear: '2026/27',

  calculateFromAnnualGross(
    annualGrossInput: number,
    countrySettings: CountrySettings
  ): Omit<TaxCalculationResult, 'inputMode'> {
    const annualGross = Math.max(0, annualGrossInput);
    if (annualGross <= 0) {
      return {
        supported: true,
        country: 'GB',
        currency: 'GBP',
        taxYear: '2026/27',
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

    const allowance = computeUkPersonalAllowance(annualGross);
    const annualIncomeTax =
      countrySettings.ukRegion === 'scotland'
        ? computeScottishIncomeTax(annualGross, allowance)
        : computeEwniIncomeTax(annualGross, allowance);

    // Class 1 Employee NI 2026/27: 8% between £12,570 and £50,270, 2% above £50,270
    let annualNi = 0;
    if (annualGross > UK_NI_PT) {
      const mainSlice = Math.min(annualGross, UK_NI_UEL) - UK_NI_PT;
      annualNi += mainSlice * 0.08;
    }
    if (annualGross > UK_NI_UEL) {
      annualNi += (annualGross - UK_NI_UEL) * 0.02;
    }

    const annualTotalDeductions = annualIncomeTax + annualNi;
    const annualNet = Math.max(0, annualGross - annualTotalDeductions);

    return {
      supported: true,
      country: 'GB',
      currency: 'GBP',
      taxYear: '2026/27',
      monthlyGross: annualGross / 12,
      annualGross,
      monthlyIncomeTax: annualIncomeTax / 12,
      annualIncomeTax,
      monthlySocialSecurity: annualNi / 12,
      annualSocialSecurity: annualNi,
      monthlyOtherDeductions: 0,
      annualOtherDeductions: 0,
      monthlyTotalDeductions: annualTotalDeductions / 12,
      annualTotalDeductions,
      monthlyNet: annualNet / 12,
      annualNet,
      effectiveDeductionRate: (annualTotalDeductions / annualGross) * 100,
      breakdown: [
        {
          key: 'gb_income_tax',
          category: 'income_tax',
          annualAmount: annualIncomeTax,
          monthlyAmount: annualIncomeTax / 12,
        },
        {
          key: 'gb_national_insurance',
          category: 'social_security',
          annualAmount: annualNi,
          monthlyAmount: annualNi / 12,
        },
      ],
    };
  },
};

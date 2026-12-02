import { CountrySettings } from '../../types/mesai';
import { CountryTaxCalculator, TaxCalculationResult } from '../types';

// Belastingdienst 2026 Box 1 Thresholds
const NL_BRACKET1_LIMIT = 38883;
const NL_BRACKET2_LIMIT = 78426;

const NL_B1_RATE_UNDER_AOW = 0.3575; // 8.10% income tax + 27.65% volksverzekeringen
const NL_B1_RATE_AOW = 0.1785; // 8.10% income tax + 9.75% volksverzekeringen
const NL_B1_INCOME_TAX_PART = 0.081;
const NL_B1_VOLKS_PART_UNDER_AOW = 0.2765;
const NL_B1_VOLKS_PART_AOW = 0.0975;

const NL_B2_RATE = 0.3756;
const NL_B3_RATE = 0.495;

function computeAlgemeneHeffingskorting2026(gross: number, reachedAow: boolean): number {
  const maxCredit = reachedAow ? 1556 : 3115;
  const phaseOutStart = 29736;
  const phaseOutRate = reachedAow ? 0.03195 : 0.06398;
  if (gross <= phaseOutStart) return maxCredit;
  return Math.max(0, maxCredit - (gross - phaseOutStart) * phaseOutRate);
}

function computeArbeidskorting2026(gross: number, reachedAow: boolean): number {
  let credit = 0;
  if (gross <= 11965) {
    credit = gross * 0.08324;
  } else if (gross <= 25845) {
    credit = 996 + (gross - 11965) * 0.31009;
  } else if (gross <= 45592) {
    credit = 5300 + (gross - 25845) * 0.0195;
  } else if (gross <= 132920) {
    credit = Math.max(0, 5685 - (gross - 45592) * 0.0651);
  } else {
    credit = 0;
  }
  return reachedAow ? credit * 0.504 : credit;
}

export const NetherlandsTaxCalculator: CountryTaxCalculator = {
  country: 'NL',
  currency: 'EUR',
  taxYear: '2026',

  calculateFromAnnualGross(
    annualGrossInput: number,
    countrySettings: CountrySettings
  ): Omit<TaxCalculationResult, 'inputMode'> {
    const annualGross = Math.max(0, annualGrossInput);
    if (annualGross <= 0) {
      return {
        supported: true,
        country: 'NL',
        currency: 'EUR',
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

    const reachedAow = countrySettings.nlReachedAowAge;
    const b1Slice = Math.min(annualGross, NL_BRACKET1_LIMIT);
    const b2Slice = Math.max(0, Math.min(annualGross, NL_BRACKET2_LIMIT) - NL_BRACKET1_LIMIT);
    const b3Slice = Math.max(0, annualGross - NL_BRACKET2_LIMIT);

    const b1Rate = reachedAow ? NL_B1_RATE_AOW : NL_B1_RATE_UNDER_AOW;
    const b1VolksRate = reachedAow ? NL_B1_VOLKS_PART_AOW : NL_B1_VOLKS_PART_UNDER_AOW;

    const rawBox1IncomeTaxPart =
      b1Slice * NL_B1_INCOME_TAX_PART + b2Slice * NL_B2_RATE + b3Slice * NL_B3_RATE;
    const rawVolksverzekeringen = b1Slice * b1VolksRate;
    const rawTotal = b1Slice * b1Rate + b2Slice * NL_B2_RATE + b3Slice * NL_B3_RATE;

    const ahk = computeAlgemeneHeffingskorting2026(annualGross, reachedAow);
    const ak = computeArbeidskorting2026(annualGross, reachedAow);
    const totalCredits = ahk + ak;

    const annualTotalTax = Math.max(0, rawTotal - totalCredits);
    const volksShareRatio = rawTotal > 0 ? rawVolksverzekeringen / rawTotal : 0;
    const annualSocialSecurity = annualTotalTax * volksShareRatio;
    const annualIncomeTax = Math.max(0, annualTotalTax - annualSocialSecurity);
    const annualNet = Math.max(0, annualGross - annualTotalTax);

    return {
      supported: true,
      country: 'NL',
      currency: 'EUR',
      taxYear: '2026',
      monthlyGross: annualGross / 12,
      annualGross,
      monthlyIncomeTax: annualIncomeTax / 12,
      annualIncomeTax,
      monthlySocialSecurity: annualSocialSecurity / 12,
      annualSocialSecurity,
      monthlyOtherDeductions: 0,
      annualOtherDeductions: 0,
      monthlyTotalDeductions: annualTotalTax / 12,
      annualTotalDeductions: annualTotalTax,
      monthlyNet: annualNet / 12,
      annualNet,
      effectiveDeductionRate: (annualTotalTax / annualGross) * 100,
      breakdown: [
        {
          key: 'nl_box1_tax',
          category: 'income_tax',
          annualAmount: annualIncomeTax,
          monthlyAmount: annualIncomeTax / 12,
        },
        {
          key: 'nl_volksverzekeringen',
          category: 'social_security',
          annualAmount: annualSocialSecurity,
          monthlyAmount: annualSocialSecurity / 12,
        },
        ...(rawBox1IncomeTaxPart >= 0
          ? []
          : []),
      ],
    };
  },
};

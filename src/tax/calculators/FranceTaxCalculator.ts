import { CountrySettings } from '../../types/mesai';
import { CountryTaxCalculator, TaxCalculationResult } from '../types';

// 2026 France Social Security & Income Tax Parameters
const FR_PASS_2026 = 48060; // 4,005 EUR / month
const FR_VIEILLESSE_PLAF_RATE = 0.069;
const FR_VIEILLESSE_DEPLAF_RATE = 0.004;
const FR_AGIRC_T1_RATE = 0.0401; // 3.15% + 0.86% CEG
const FR_AGIRC_T2_RATE = 0.0972; // 8.64% + 1.08% CEG
const FR_CET_RATE = 0.0014;

const FR_CSG_CRDS_ASSIETTE = 0.9825;
const FR_CSG_DEDUCTIBLE_RATE = 0.068;
const FR_CSG_NON_DED_RATE = 0.024;
const FR_CRDS_RATE = 0.005;

const FR_ABATTEMENT_MIN = 509;
const FR_ABATTEMENT_MAX = 14555;

const FR_IR_BRACKETS_2026: readonly { upTo: number; rate: number }[] = [
  { upTo: 11600, rate: 0 },
  { upTo: 29579, rate: 0.11 },
  { upTo: 84577, rate: 0.3 },
  { upTo: 181917, rate: 0.41 },
  { upTo: Infinity, rate: 0.45 },
];

function computeSinglePartIr(taxablePerPart: number): number {
  if (taxablePerPart <= 0) return 0;
  let remaining = taxablePerPart;
  let prev = 0;
  let tax = 0;
  for (const b of FR_IR_BRACKETS_2026) {
    const slice = Math.min(remaining, b.upTo - prev);
    if (slice <= 0) break;
    tax += slice * b.rate;
    remaining -= slice;
    prev = b.upTo;
  }
  return tax;
}

export const FranceTaxCalculator: CountryTaxCalculator = {
  country: 'FR',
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
        country: 'FR',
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

    const t1Base = Math.min(annualGross, FR_PASS_2026);
    const t2Base = Math.max(0, Math.min(annualGross, FR_PASS_2026 * 8) - FR_PASS_2026);

    const vieillesse =
      t1Base * FR_VIEILLESSE_PLAF_RATE + annualGross * FR_VIEILLESSE_DEPLAF_RATE;
    const agircArrco =
      t1Base * FR_AGIRC_T1_RATE +
      t2Base * FR_AGIRC_T2_RATE +
      (annualGross > FR_PASS_2026 ? Math.min(annualGross, FR_PASS_2026 * 8) * FR_CET_RATE : 0);

    const csgBase = Math.min(annualGross, FR_PASS_2026 * 4) * FR_CSG_CRDS_ASSIETTE;
    const csgDeductible = csgBase * FR_CSG_DEDUCTIBLE_RATE;
    const csgNonDedAndCrds = csgBase * (FR_CSG_NON_DED_RATE + FR_CRDS_RATE);

    const annualSocialSecurity = vieillesse + agircArrco + csgDeductible;
    const annualOtherDeductions = csgNonDedAndCrds;

    // Net imposable includes non-deductible CSG/CRDS; 10% abattement applies
    const netImposableBeforeAbattement = Math.max(0, annualGross - annualSocialSecurity);
    const rawAbattement = netImposableBeforeAbattement * 0.1;
    const abattement = Math.min(
      netImposableBeforeAbattement,
      Math.max(FR_ABATTEMENT_MIN, Math.min(FR_ABATTEMENT_MAX, rawAbattement))
    );
    const netTaxable = Math.max(0, netImposableBeforeAbattement - abattement);

    const parts = Math.max(1, countrySettings.frQuotientParts || 1);
    const annualIncomeTax = parts * computeSinglePartIr(netTaxable / parts);

    const annualTotalDeductions = annualIncomeTax + annualSocialSecurity + annualOtherDeductions;
    const annualNet = Math.max(0, annualGross - annualTotalDeductions);

    return {
      supported: true,
      country: 'FR',
      currency: 'EUR',
      taxYear: '2026',
      monthlyGross: annualGross / 12,
      annualGross,
      monthlyIncomeTax: annualIncomeTax / 12,
      annualIncomeTax,
      monthlySocialSecurity: annualSocialSecurity / 12,
      annualSocialSecurity,
      monthlyOtherDeductions: annualOtherDeductions / 12,
      annualOtherDeductions,
      monthlyTotalDeductions: annualTotalDeductions / 12,
      annualTotalDeductions,
      monthlyNet: annualNet / 12,
      annualNet,
      effectiveDeductionRate: (annualTotalDeductions / annualGross) * 100,
      breakdown: [
        {
          key: 'fr_income_tax',
          category: 'income_tax',
          annualAmount: annualIncomeTax,
          monthlyAmount: annualIncomeTax / 12,
        },
        {
          key: 'fr_pension',
          category: 'social_security',
          annualAmount: vieillesse,
          monthlyAmount: vieillesse / 12,
        },
        {
          key: 'fr_agirc_arrco',
          category: 'social_security',
          annualAmount: agircArrco,
          monthlyAmount: agircArrco / 12,
        },
        {
          key: 'fr_csg_deductible',
          category: 'social_security',
          annualAmount: csgDeductible,
          monthlyAmount: csgDeductible / 12,
        },
        {
          key: 'fr_csg_crds_non_ded',
          category: 'other',
          annualAmount: csgNonDedAndCrds,
          monthlyAmount: csgNonDedAndCrds / 12,
        },
      ],
    };
  },
};

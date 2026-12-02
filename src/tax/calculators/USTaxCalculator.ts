import { CountrySettings, USFilingStatus, USStateCode } from '../../types/mesai';
import { CountryTaxCalculator, TaxCalculationResult, TaxPartialNoticeKey } from '../types';

// IRS Rev. Proc. 2025-32 (Tax Year 2026)
const US_STD_DEDUCTION_2026: Record<USFilingStatus, number> = {
  single: 16100,
  married_joint: 32200,
};

const US_FEDERAL_BRACKETS_2026: Record<USFilingStatus, readonly { upTo: number; rate: number }[]> = {
  single: [
    { upTo: 12400, rate: 0.1 },
    { upTo: 50400, rate: 0.12 },
    { upTo: 105700, rate: 0.22 },
    { upTo: 201775, rate: 0.24 },
    { upTo: 256225, rate: 0.32 },
    { upTo: 640600, rate: 0.35 },
    { upTo: Infinity, rate: 0.37 },
  ],
  married_joint: [
    { upTo: 24800, rate: 0.1 },
    { upTo: 100800, rate: 0.12 },
    { upTo: 211400, rate: 0.22 },
    { upTo: 403550, rate: 0.24 },
    { upTo: 512450, rate: 0.32 },
    { upTo: 768700, rate: 0.35 },
    { upTo: Infinity, rate: 0.37 },
  ],
};

// 2026 FICA Parameters (SSA / IRS)
const US_SS_WAGE_BASE_2026 = 184500;
const US_SS_RATE = 0.062;
const US_MEDICARE_RATE = 0.0145;
const US_ADD_MEDICARE_THRESHOLD: Record<USFilingStatus, number> = {
  single: 200000,
  married_joint: 250000,
};
const US_ADD_MEDICARE_RATE = 0.009;

function computeProgressive(
  taxable: number,
  brackets: readonly { upTo: number; rate: number }[]
): number {
  if (taxable <= 0) return 0;
  let remaining = taxable;
  let prev = 0;
  let tax = 0;
  for (const b of brackets) {
    const slice = Math.min(remaining, b.upTo - prev);
    if (slice <= 0) break;
    tax += slice * b.rate;
    remaining -= slice;
    prev = b.upTo;
  }
  return tax;
}

const ZERO_TAX_STATES: ReadonlySet<USStateCode> = new Set([
  'TX',
  'FL',
  'WA',
  'NV',
  'TN',
  'WY',
  'SD',
  'AK',
  'NH',
]);

// Official 2026 state flat-tax rules with applicable deductions/exemptions
interface FlatStateRule {
  rate: number;
  getExemptionOrDeduction: (annualGross: number, filingStatus: USFilingStatus) => number;
  hasLocalOrPartialExclusion?: boolean;
}

const FLAT_STATE_RULES_2026: Partial<Record<USStateCode, FlatStateRule>> = {
  // Arizona: 2.50% flat, conforms to federal standard deduction ($16,100 / $32,200)
  AZ: {
    rate: 0.025,
    getExemptionOrDeduction: (_g, f) => US_STD_DEDUCTION_2026[f],
  },
  // Colorado: 4.40% flat on federal taxable income (reflects federal standard deduction)
  CO: {
    rate: 0.044,
    getExemptionOrDeduction: (_g, f) => US_STD_DEDUCTION_2026[f],
  },
  // Georgia HB 463 (2026): 4.99% flat, standard deduction $15,000 Single / $30,000 MFJ (dor.georgia.gov)
  GA: {
    rate: 0.0499,
    getExemptionOrDeduction: (_g, f) => (f === 'married_joint' ? 30000 : 15000),
  },
  // Illinois: 4.95% flat, 2026 personal exemption $2,925/filer ($5,850 MFJ); phased out > $250k / $500k
  IL: {
    rate: 0.0495,
    getExemptionOrDeduction: (g, f) => {
      const cap = f === 'married_joint' ? 500000 : 250000;
      if (g > cap) return 0;
      return f === 'married_joint' ? 5850 : 2925;
    },
  },
  // Indiana DOR 2026: 2.95% flat (down from 3.00% in 2025), $1,000 personal exemption/filer (county tax excluded)
  IN: {
    rate: 0.0295,
    getExemptionOrDeduction: (_g, f) => (f === 'married_joint' ? 2000 : 1000),
    hasLocalOrPartialExclusion: true,
  },
  // Michigan (michigan.gov 2026): 4.25% flat, $5,900 personal exemption/filer (city tax excluded)
  MI: {
    rate: 0.0425,
    getExemptionOrDeduction: (_g, f) => (f === 'married_joint' ? 11800 : 5900),
    hasLocalOrPartialExclusion: true,
  },
  // North Carolina (ncdor.gov 2026): 3.99% flat, standard deduction $12,750 Single / $25,500 MFJ
  NC: {
    rate: 0.0399,
    getExemptionOrDeduction: (_g, f) => (f === 'married_joint' ? 25500 : 12750),
  },
  // Pennsylvania: 3.07% uniform tax on gross compensation ($0 standard deduction / $0 exemption; local EIT excluded)
  PA: {
    rate: 0.0307,
    getExemptionOrDeduction: () => 0,
    hasLocalOrPartialExclusion: true,
  },
};

// California FTB 2026 brackets (1%–12.3% schedule; 1% MHSA surtax > $1,000,000 computed separately)
const CA_STD_DEDUCTION_2026: Record<USFilingStatus, number> = {
  single: 5900,
  married_joint: 11800,
};

const CA_SINGLE_BRACKETS_2026: readonly { upTo: number; rate: number }[] = [
  { upTo: 11456, rate: 0.01 },
  { upTo: 27157, rate: 0.02 },
  { upTo: 42861, rate: 0.04 },
  { upTo: 59498, rate: 0.06 },
  { upTo: 75189, rate: 0.08 },
  { upTo: 384181, rate: 0.093 },
  { upTo: 460984, rate: 0.103 },
  { upTo: 768312, rate: 0.113 },
  { upTo: Infinity, rate: 0.123 },
];

const CA_MFJ_BRACKETS_2026: readonly { upTo: number; rate: number }[] = [
  { upTo: 22912, rate: 0.01 },
  { upTo: 54314, rate: 0.02 },
  { upTo: 85722, rate: 0.04 },
  { upTo: 118996, rate: 0.06 },
  { upTo: 150378, rate: 0.08 },
  { upTo: 768318, rate: 0.093 },
  { upTo: 921970, rate: 0.103 },
  { upTo: 1536626, rate: 0.113 },
  { upTo: Infinity, rate: 0.123 },
];

// New York State 2026 (Pub. NYS-50-T-NYS 1/26, Laws of 2025 Ch. 59 Part A middle-class tax cuts)
const NY_STD_DEDUCTION_2026: Record<USFilingStatus, number> = {
  single: 8000,
  married_joint: 16050,
};

const NY_SINGLE_BRACKETS_2026: readonly { upTo: number; rate: number }[] = [
  { upTo: 8500, rate: 0.039 },
  { upTo: 11700, rate: 0.044 },
  { upTo: 13900, rate: 0.0515 },
  { upTo: 80650, rate: 0.054 },
  { upTo: 215400, rate: 0.059 },
  { upTo: 1077550, rate: 0.0685 },
  { upTo: 5000000, rate: 0.0965 },
  { upTo: 25000000, rate: 0.103 },
  { upTo: Infinity, rate: 0.109 },
];

const NY_MFJ_BRACKETS_2026: readonly { upTo: number; rate: number }[] = [
  { upTo: 17150, rate: 0.039 },
  { upTo: 23600, rate: 0.044 },
  { upTo: 27900, rate: 0.0515 },
  { upTo: 161550, rate: 0.054 },
  { upTo: 323200, rate: 0.059 },
  { upTo: 2155350, rate: 0.0685 },
  { upTo: 5000000, rate: 0.0965 },
  { upTo: 25000000, rate: 0.103 },
  { upTo: Infinity, rate: 0.109 },
];

// Utah (tax.utah.gov 2026): 4.45% minus nonrefundable Taxpayer Tax Credit
const UT_TAX_RATE_2026 = 0.0445;
const UT_CREDIT_PHASEOUT_BASE_2026: Record<USFilingStatus, number> = {
  single: 18696,
  married_joint: 37392,
};

function computeStateTax2026(
  annualGross: number,
  state: USStateCode,
  filingStatus: USFilingStatus
): { tax: number; partialNoticeKey?: TaxPartialNoticeKey } {
  if (state === 'OTHER') {
    return { tax: 0, partialNoticeKey: 'us_state_unverified' };
  }
  if (ZERO_TAX_STATES.has(state)) {
    return { tax: 0 };
  }

  const flatRule = FLAT_STATE_RULES_2026[state];
  if (flatRule) {
    const deduction = flatRule.getExemptionOrDeduction(annualGross, filingStatus);
    const taxable = Math.max(0, annualGross - deduction);
    return {
      tax: taxable * flatRule.rate,
      partialNoticeKey: flatRule.hasLocalOrPartialExclusion ? 'us_state_approx' : undefined,
    };
  }

  if (state === 'UT') {
    const rawTax = annualGross * UT_TAX_RATE_2026;
    const initialCredit = US_STD_DEDUCTION_2026[filingStatus] * 0.06;
    const excess = Math.max(0, annualGross - UT_CREDIT_PHASEOUT_BASE_2026[filingStatus]);
    const taxpayerCredit = Math.max(0, initialCredit - excess * 0.013);
    return { tax: Math.max(0, rawTax - taxpayerCredit) };
  }

  if (state === 'MA') {
    // Massachusetts 2026 (mass.gov): $4,400 Single / $8,800 MFJ personal exemption + 5% + 4% surtax > $1,107,750
    const exemption = filingStatus === 'married_joint' ? 8800 : 4400;
    const taxable = Math.max(0, annualGross - exemption);
    const base = taxable * 0.05;
    const surtax = taxable > 1107750 ? (taxable - 1107750) * 0.04 : 0;
    return { tax: base + surtax };
  }

  if (state === 'CA') {
    const stdDed = CA_STD_DEDUCTION_2026[filingStatus];
    const taxable = Math.max(0, annualGross - stdDed);
    const brackets =
      filingStatus === 'married_joint' ? CA_MFJ_BRACKETS_2026 : CA_SINGLE_BRACKETS_2026;
    const baseTax = computeProgressive(taxable, brackets);
    const mhsaSurtax = taxable > 1000000 ? (taxable - 1000000) * 0.01 : 0;
    // Note: California personal exemption credit and CA SDI are not modeled separately
    return { tax: baseTax + mhsaSurtax, partialNoticeKey: 'us_state_approx' };
  }

  if (state === 'NY') {
    const stdDed = NY_STD_DEDUCTION_2026[filingStatus];
    const taxable = Math.max(0, annualGross - stdDed);
    const brackets =
      filingStatus === 'married_joint' ? NY_MFJ_BRACKETS_2026 : NY_SINGLE_BRACKETS_2026;
    // NYC (3.078%–3.876%), Yonkers (16.75% surcharge), and high-income recapture > $107,650 are excluded
    return {
      tax: computeProgressive(taxable, brackets),
      partialNoticeKey: 'us_ny_local_excluded',
    };
  }

  return { tax: 0, partialNoticeKey: 'us_state_unverified' };
}

export const US_STATE_OPTIONS: readonly { code: USStateCode; label: string }[] = [
  { code: 'TX', label: 'Texas (TX · 0%)' },
  { code: 'FL', label: 'Florida (FL · 0%)' },
  { code: 'WA', label: 'Washington (WA · 0%)' },
  { code: 'NV', label: 'Nevada (NV · 0%)' },
  { code: 'TN', label: 'Tennessee (TN · 0%)' },
  { code: 'WY', label: 'Wyoming (WY · 0%)' },
  { code: 'SD', label: 'South Dakota (SD · 0%)' },
  { code: 'AK', label: 'Alaska (AK · 0%)' },
  { code: 'NH', label: 'New Hampshire (NH · 0%)' },
  { code: 'CA', label: 'California (CA)' },
  { code: 'NY', label: 'New York State (NY)' },
  { code: 'IL', label: 'Illinois (IL · 4.95%)' },
  { code: 'PA', label: 'Pennsylvania (PA · 3.07%)' },
  { code: 'NC', label: 'North Carolina (NC · 3.99%)' },
  { code: 'GA', label: 'Georgia (GA · 4.99%)' },
  { code: 'AZ', label: 'Arizona (AZ · 2.50%)' },
  { code: 'CO', label: 'Colorado (CO · 4.40%)' },
  { code: 'IN', label: 'Indiana (IN · 2.95%)' },
  { code: 'MA', label: 'Massachusetts (MA · 5.00%)' },
  { code: 'MI', label: 'Michigan (MI · 4.25%)' },
  { code: 'UT', label: 'Utah (UT · 4.45%)' },
  { code: 'OTHER', label: 'Other State (Federal Only)' },
];

export const USTaxCalculator: CountryTaxCalculator = {
  country: 'US',
  currency: 'USD',
  taxYear: '2026',

  calculateFromAnnualGross(
    annualGrossInput: number,
    countrySettings: CountrySettings
  ): Omit<TaxCalculationResult, 'inputMode'> {
    const annualGross = Math.max(0, annualGrossInput);
    if (annualGross <= 0) {
      return {
        supported: true,
        country: 'US',
        currency: 'USD',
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

    const filing = countrySettings.usFilingStatus;
    const federalTaxable = Math.max(0, annualGross - US_STD_DEDUCTION_2026[filing]);
    const annualFederalTax = computeProgressive(federalTaxable, US_FEDERAL_BRACKETS_2026[filing]);

    const annualSocialSecurityTax = Math.min(annualGross, US_SS_WAGE_BASE_2026) * US_SS_RATE;
    const addMedThreshold = US_ADD_MEDICARE_THRESHOLD[filing];
    const annualMedicareTax =
      annualGross * US_MEDICARE_RATE +
      (annualGross > addMedThreshold ? (annualGross - addMedThreshold) * US_ADD_MEDICARE_RATE : 0);
    const annualFica = annualSocialSecurityTax + annualMedicareTax;

    const { tax: annualStateTax, partialNoticeKey } = computeStateTax2026(
      annualGross,
      countrySettings.usStateCode,
      filing
    );

    const annualTotalDeductions = annualFederalTax + annualFica + annualStateTax;
    const annualNet = Math.max(0, annualGross - annualTotalDeductions);

    const breakdown: TaxCalculationResult['breakdown'] = [
      {
        key: 'us_federal_tax',
        category: 'income_tax',
        annualAmount: annualFederalTax,
        monthlyAmount: annualFederalTax / 12,
      },
      {
        key: 'us_social_security',
        category: 'social_security',
        annualAmount: annualSocialSecurityTax,
        monthlyAmount: annualSocialSecurityTax / 12,
      },
      {
        key: 'us_medicare',
        category: 'social_security',
        annualAmount: annualMedicareTax,
        monthlyAmount: annualMedicareTax / 12,
      },
    ];

    if (annualStateTax > 0) {
      breakdown.push({
        key: 'us_state_tax',
        category: 'other',
        annualAmount: annualStateTax,
        monthlyAmount: annualStateTax / 12,
      });
    }

    return {
      supported: true,
      country: 'US',
      currency: 'USD',
      taxYear: '2026',
      monthlyGross: annualGross / 12,
      annualGross,
      monthlyIncomeTax: annualFederalTax / 12,
      annualIncomeTax: annualFederalTax,
      monthlySocialSecurity: annualFica / 12,
      annualSocialSecurity: annualFica,
      monthlyOtherDeductions: annualStateTax / 12,
      annualOtherDeductions: annualStateTax,
      monthlyTotalDeductions: annualTotalDeductions / 12,
      annualTotalDeductions,
      monthlyNet: annualNet / 12,
      annualNet,
      effectiveDeductionRate: (annualTotalDeductions / annualGross) * 100,
      breakdown,
      partialNoticeKey,
    };
  },
};

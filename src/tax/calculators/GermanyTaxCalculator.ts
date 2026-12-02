import { CountrySettings } from '../../types/mesai';
import { CountryTaxCalculator, TaxCalculationResult } from '../types';

// Statutory 2026 German Social Security (unified East/West)
const DE_BBG_RV_AV_ANNUAL_2026 = 101400;
const DE_BBG_KV_PV_ANNUAL_2026 = 69750;

const DE_RV_EMPLOYEE_RATE = 0.093; // 18.6% / 2
const DE_AV_EMPLOYEE_RATE = 0.013; // 2.6% / 2
const DE_KV_EMPLOYEE_RATE = 0.073 + 0.0145; // 14.6%/2 + avg 2.9%/2 Zusatzbeitrag = 8.75%
const DE_PV_BASE_EMPLOYEE_RATE = 0.018; // 3.6% / 2
const DE_PV_CHILDLESS_SURCHARGE = 0.006; // 0.6% paid solely by childless employee

const DE_WERBUNGSKOSTEN_PAUSCHBETRAG = 1230;
const DE_ENTLASTUNGSBETRAG_CLASS2 = 4260;
const DE_SOLZ_FREE_SINGLE_2026 = 20350;
const DE_SOLZ_FREE_SPLITTING_2026 = 40700;
const DE_CHURCH_TAX_RATE = 0.09;

/**
 * Official § 32a EStG 2026 income tax formula (rounded to whole EUR).
 */
function computeEst2026Single(zvEInput: number): number {
  const zvE = Math.floor(Math.max(0, zvEInput));
  if (zvE <= 12348) return 0;
  if (zvE <= 17799) {
    const y = (zvE - 12348) / 10000;
    return Math.floor((914.51 * y + 1400) * y);
  }
  if (zvE <= 69878) {
    const z = (zvE - 17799) / 10000;
    return Math.floor((173.1 * z + 2397) * z + 1034.87);
  }
  if (zvE <= 277825) {
    return Math.floor(0.42 * zvE - 10911.92);
  }
  return Math.floor(0.45 * zvE - 19246.67);
}

export const GermanyTaxCalculator: CountryTaxCalculator = {
  country: 'DE',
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
        country: 'DE',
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

    const rvAvBase = Math.min(annualGross, DE_BBG_RV_AV_ANNUAL_2026);
    const kvPvBase = Math.min(annualGross, DE_BBG_KV_PV_ANNUAL_2026);

    const annualRv = rvAvBase * DE_RV_EMPLOYEE_RATE;
    const annualAv = rvAvBase * DE_AV_EMPLOYEE_RATE;
    const annualKv = kvPvBase * DE_KV_EMPLOYEE_RATE;
    const pvRate =
      DE_PV_BASE_EMPLOYEE_RATE + (countrySettings.deHasChildren ? 0 : DE_PV_CHILDLESS_SURCHARGE);
    const annualPv = kvPvBase * pvRate;

    const annualSocialSecurity = annualRv + annualAv + annualKv + annualPv;

    // 2026 BMF Vorsorgepauschale (no Mindestvorsorgepauschale; KV/PV basic + AV capped at 1,900 EUR)
    const kvBasicForVorsorge = kvPvBase * (0.07 + 0.0145);
    const pvBasicForVorsorge = kvPvBase * DE_PV_BASE_EMPLOYEE_RATE;
    const kvPvAvVorsorge = Math.min(1900, kvBasicForVorsorge + pvBasicForVorsorge + annualAv);
    const vorsorgepauschale = annualRv + kvPvAvVorsorge;

    const taxClass = countrySettings.deTaxClass;
    const werbungskosten = taxClass === 6 ? 0 : DE_WERBUNGSKOSTEN_PAUSCHBETRAG;
    const class2Relief = taxClass === 2 ? DE_ENTLASTUNGSBETRAG_CLASS2 : 0;

    const baseZvE = Math.max(0, annualGross - werbungskosten - vorsorgepauschale - class2Relief);

    let annualIncomeTax = 0;
    if (taxClass === 3) {
      annualIncomeTax = 2 * computeEst2026Single(baseZvE / 2);
    } else if (taxClass === 5 || taxClass === 6) {
      // Classes V/VI have no Grundfreibetrag; approximate withholding above 0 EUR threshold
      annualIncomeTax = computeEst2026Single(baseZvE + 12348);
    } else {
      // Classes I, II, IV
      annualIncomeTax = computeEst2026Single(baseZvE);
    }

    const solzFree = taxClass === 3 ? DE_SOLZ_FREE_SPLITTING_2026 : DE_SOLZ_FREE_SINGLE_2026;
    let annualSolz = 0;
    if (annualIncomeTax > solzFree) {
      annualSolz = Math.min(annualIncomeTax * 0.055, (annualIncomeTax - solzFree) * 0.119);
    }

    const annualChurchTax = countrySettings.deChurchTax ? annualIncomeTax * DE_CHURCH_TAX_RATE : 0;
    const annualOtherDeductions = annualSolz + annualChurchTax;
    const annualTotalDeductions = annualIncomeTax + annualSocialSecurity + annualOtherDeductions;
    const annualNet = Math.max(0, annualGross - annualTotalDeductions);

    const breakdown: TaxCalculationResult['breakdown'] = [
      {
        key: 'de_income_tax',
        category: 'income_tax',
        annualAmount: annualIncomeTax,
        monthlyAmount: annualIncomeTax / 12,
      },
      {
        key: 'de_pension',
        category: 'social_security',
        annualAmount: annualRv,
        monthlyAmount: annualRv / 12,
      },
      {
        key: 'de_health',
        category: 'social_security',
        annualAmount: annualKv,
        monthlyAmount: annualKv / 12,
      },
      {
        key: 'de_nursing',
        category: 'social_security',
        annualAmount: annualPv,
        monthlyAmount: annualPv / 12,
      },
      {
        key: 'de_unemployment',
        category: 'social_security',
        annualAmount: annualAv,
        monthlyAmount: annualAv / 12,
      },
    ];

    if (annualSolz > 0) {
      breakdown.push({
        key: 'de_solz',
        category: 'other',
        annualAmount: annualSolz,
        monthlyAmount: annualSolz / 12,
      });
    }
    if (annualChurchTax > 0) {
      breakdown.push({
        key: 'de_church_tax',
        category: 'other',
        annualAmount: annualChurchTax,
        monthlyAmount: annualChurchTax / 12,
      });
    }

    return {
      supported: true,
      country: 'DE',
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
      breakdown,
      partialNoticeKey: taxClass === 5 || taxClass === 6 ? 'de_class_approx' : undefined,
    };
  },
};

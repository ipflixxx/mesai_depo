import { CountryManager } from '../country/CountryManager';
import { CurrencyManager } from '../country/CurrencyManager';
import { CountryCode, SupportedTaxCountryCode } from '../types/mesai';
import { FranceTaxCalculator } from './calculators/FranceTaxCalculator';
import { GermanyTaxCalculator } from './calculators/GermanyTaxCalculator';
import { NetherlandsTaxCalculator } from './calculators/NetherlandsTaxCalculator';
import { TurkeyTaxCalculator } from './calculators/TurkeyTaxCalculator';
import { UKTaxCalculator } from './calculators/UKTaxCalculator';
import { USTaxCalculator } from './calculators/USTaxCalculator';
import { CountryTaxCalculator, TaxCalculationInput, TaxCalculationResult } from './types';

const CALCULATOR_MAP: Record<SupportedTaxCountryCode, CountryTaxCalculator> = {
  TR: TurkeyTaxCalculator,
  DE: GermanyTaxCalculator,
  GB: UKTaxCalculator,
  US: USTaxCalculator,
  FR: FranceTaxCalculator,
  NL: NetherlandsTaxCalculator,
};

function solveAnnualGrossFromTargetNet(
  calculator: CountryTaxCalculator,
  targetAnnualNet: number,
  countrySettings: TaxCalculationInput['countrySettings']
): number {
  if (targetAnnualNet <= 0) return 0;
  let low = targetAnnualNet;
  let high = targetAnnualNet * 2.5 + 10000;

  // Ensure upper bound produces >= targetAnnualNet
  for (let i = 0; i < 12; i++) {
    const testNet = calculator.calculateFromAnnualGross(high, countrySettings).annualNet;
    if (testNet >= targetAnnualNet) break;
    high *= 1.5;
  }

  for (let iter = 0; iter < 56; iter++) {
    const mid = (low + high) / 2;
    const net = calculator.calculateFromAnnualGross(mid, countrySettings).annualNet;
    if (Math.abs(net - targetAnnualNet) < 0.01) {
      return mid;
    }
    if (net < targetAnnualNet) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return (low + high) / 2;
}

export const TaxCalculationEngine = {
  isSupported(country: CountryCode): country is SupportedTaxCountryCode {
    return CountryManager.isTaxSupported(country);
  },

  getCalculator(country: CountryCode): CountryTaxCalculator | null {
    if (!CountryManager.isTaxSupported(country)) return null;
    return CALCULATOR_MAP[country];
  },

  calculate(input: TaxCalculationInput): TaxCalculationResult {
    const cleanAmount = Number.isFinite(input.amount) && input.amount > 0 ? input.amount : 0;
    const annualInput = input.period === 'monthly' ? cleanAmount * 12 : cleanAmount;
    const calculator = this.getCalculator(input.country);

    if (!calculator) {
      return {
        supported: false,
        country: input.country,
        currency: CurrencyManager.getDefaultCurrencyForCountry(input.country),
        taxYear: '',
        inputMode: input.mode,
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
        unsupportedReasonKey: 'country_unsupported',
      };
    }

    const normalizedSettings = CountryManager.normalizeCountrySettings(input.countrySettings);

    const annualGross =
      input.mode === 'net'
        ? solveAnnualGrossFromTargetNet(calculator, annualInput, normalizedSettings)
        : annualInput;

    const base = calculator.calculateFromAnnualGross(annualGross, normalizedSettings);
    return {
      ...base,
      inputMode: input.mode,
    };
  },
};

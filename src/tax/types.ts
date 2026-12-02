import {
  CountryCode,
  CountrySettings,
  CurrencyCode,
  SupportedTaxCountryCode,
} from '../types/mesai';

export type SalaryPeriodInput = 'monthly' | 'annual';
export type SalaryInputMode = 'gross' | 'net';

export interface TaxCalculationInput {
  amount: number;
  period: SalaryPeriodInput;
  mode: SalaryInputMode;
  country: CountryCode;
  countrySettings: CountrySettings;
}

export interface TaxBreakdownItem {
  key: string;
  category: 'income_tax' | 'social_security' | 'other';
  annualAmount: number;
  monthlyAmount: number;
}

export type TaxPartialNoticeKey =
  | 'us_state_unverified'
  | 'us_ny_local_excluded'
  | 'us_state_approx'
  | 'de_class_approx'
  | 'fr_general_private';

export interface TaxCalculationResult {
  supported: boolean;
  country: CountryCode;
  currency: CurrencyCode;
  taxYear: string;
  inputMode: SalaryInputMode;
  monthlyGross: number;
  annualGross: number;
  monthlyIncomeTax: number;
  annualIncomeTax: number;
  monthlySocialSecurity: number;
  annualSocialSecurity: number;
  monthlyOtherDeductions: number;
  annualOtherDeductions: number;
  monthlyTotalDeductions: number;
  annualTotalDeductions: number;
  monthlyNet: number;
  annualNet: number;
  effectiveDeductionRate: number;
  breakdown: TaxBreakdownItem[];
  partialNoticeKey?: TaxPartialNoticeKey;
  unsupportedReasonKey?: 'country_unsupported';
}

export interface CountryTaxCalculator {
  readonly country: SupportedTaxCountryCode;
  readonly currency: CurrencyCode;
  readonly taxYear: string;
  calculateFromAnnualGross(
    annualGross: number,
    countrySettings: CountrySettings
  ): Omit<TaxCalculationResult, 'inputMode'>;
}

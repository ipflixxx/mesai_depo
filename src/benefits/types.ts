import { CountryCode, CountrySettings, CurrencyCode } from '../types/mesai';

export interface LegislationPeriod {
  country: CountryCode;
  legislationYear: string;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string; // YYYY-MM-DD
  authorityKey: 'iskur' | 'sgk' | 'ba' | 'gkv' | 'dwp' | 'france_travail' | 'ameli' | 'uwv';
}

export type BenefitUnsupportedReason =
  | 'country_unsupported'
  | 'state_based_or_unverified'
  | 'out_of_legislation_period';

export type TerminationReason =
  | 'employer_termination'
  | 'worker_just_cause'
  | 'fixed_term_expiry'
  | 'workplace_closure'
  | 'voluntary_resignation'
  | 'misconduct';

export interface UnemploymentInput {
  country: CountryCode;
  currency: CurrencyCode;
  countrySettings?: CountrySettings;
  // Dates
  terminationDate: string; // YYYY-MM-DD
  // TR specific
  trLast4MonthsGross: [number, number, number, number];
  trPremiumDaysLast3Years: number;
  trWorkedLast120Days: boolean;
  terminationReason: TerminationReason;
  // Shared / DE / FR / NL / GB fields
  monthlyGrossSalary: number;
  age: number;
  // DE specific
  deHasChildren: boolean;
  deInsuredMonthsLast30m: number;
  // FR specific
  frWorkedMonthsLast24m: number;
  // GB specific
  gbHasSufficientNiCredits: boolean;
  // NL specific
  nlMeets26of36Weeks: boolean;
  nlWorkHistoryYears: number;
}

export interface EligibilityConditionItem {
  key: string;
  passed: boolean;
}

export interface UnemploymentResult {
  supported: boolean;
  unsupportedReason?: BenefitUnsupportedReason;
  country: CountryCode;
  currency: CurrencyCode;
  legislationPeriod: LegislationPeriod | null;
  eligible: boolean;
  ineligibilityKeys: string[];
  conditionsChecklist: EligibilityConditionItem[];
  estimatedMonthlyGross: number;
  estimatedMonthlyNet: number;
  estimatedDeductionsMonthly: number;
  durationDays: number;
  durationMonths: number;
  estimatedTotalGross: number;
  estimatedTotalNet: number;
  noteKeys: string[];
}

export type SickPayReportType =
  | 'illness'
  | 'work_accident'
  | 'occupational_disease'
  | 'maternity';

export type SickPayTreatmentType = 'outpatient' | 'inpatient';

export interface SickPayInput {
  country: CountryCode;
  currency: CurrencyCode;
  countrySettings?: CountrySettings;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  reportType: SickPayReportType;
  treatmentType: SickPayTreatmentType;
  // TR specific
  trLast12MonthsGrossTotal: number;
  trLast12MonthsPremiumDays: number;
  // Shared DE / GB / FR / NL
  monthlyGrossSalary: number;
}

export interface SickPayResult {
  supported: boolean;
  unsupportedReason?: BenefitUnsupportedReason;
  country: CountryCode;
  currency: CurrencyCode;
  legislationPeriod: LegislationPeriod | null;
  eligible: boolean;
  ineligibilityKeys: string[];
  validDateRange: boolean;
  totalReportDays: number;
  waitingDays: number;
  paidDays: number;
  appliedRatePercent: number;
  dailyGrossAllowance: number;
  totalGrossPayment: number;
  totalDeductions: number;
  estimatedNetPayment: number;
  noteKeys: string[];
}

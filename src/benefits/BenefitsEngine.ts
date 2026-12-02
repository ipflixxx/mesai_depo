import { CountryCode } from '../types/mesai';
import {
  calculateFranceSickPay2026,
  calculateFranceUnemployment2026,
  FR_SICK_PAY_LEGISLATION_2026,
  FR_UNEMPLOYMENT_LEGISLATION_2026,
} from './countries/franceBenefits';
import {
  calculateGermanySickPay2026,
  calculateGermanyUnemployment2026,
  DE_SICK_PAY_LEGISLATION_2026,
  DE_UNEMPLOYMENT_LEGISLATION_2026,
} from './countries/germanyBenefits';
import {
  calculateNetherlandsSickPay2026,
  calculateNetherlandsUnemployment2026,
  NL_SICK_PAY_LEGISLATION_2026,
  NL_UNEMPLOYMENT_LEGISLATION_2026,
} from './countries/netherlandsBenefits';
import {
  calculateTurkeySickPay2026,
  calculateTurkeyUnemployment2026,
  TR_SICK_PAY_LEGISLATION_2026,
  TR_UNEMPLOYMENT_LEGISLATION_2026,
} from './countries/turkeyBenefits';
import {
  calculateUKSickPay2026,
  calculateUKUnemployment2026,
  GB_SICK_PAY_LEGISLATION_2026,
  GB_UNEMPLOYMENT_LEGISLATION_2026,
} from './countries/ukBenefits';
import {
  LegislationPeriod,
  SickPayInput,
  SickPayResult,
  UnemploymentInput,
  UnemploymentResult,
} from './types';

export type BenefitKind = 'unemployment' | 'sick_pay';

export class BenefitsEngine {
  static isCountrySupported(country: CountryCode): boolean {
    return (
      country === 'TR' ||
      country === 'DE' ||
      country === 'GB' ||
      country === 'FR' ||
      country === 'NL'
    );
  }

  static getLegislationPeriod(country: CountryCode, kind: BenefitKind): LegislationPeriod | null {
    switch (country) {
      case 'TR':
        return kind === 'unemployment'
          ? TR_UNEMPLOYMENT_LEGISLATION_2026
          : TR_SICK_PAY_LEGISLATION_2026;
      case 'DE':
        return kind === 'unemployment'
          ? DE_UNEMPLOYMENT_LEGISLATION_2026
          : DE_SICK_PAY_LEGISLATION_2026;
      case 'GB':
        return kind === 'unemployment'
          ? GB_UNEMPLOYMENT_LEGISLATION_2026
          : GB_SICK_PAY_LEGISLATION_2026;
      case 'FR':
        return kind === 'unemployment'
          ? FR_UNEMPLOYMENT_LEGISLATION_2026
          : FR_SICK_PAY_LEGISLATION_2026;
      case 'NL':
        return kind === 'unemployment'
          ? NL_UNEMPLOYMENT_LEGISLATION_2026
          : NL_SICK_PAY_LEGISLATION_2026;
      default:
        return null;
    }
  }

  static calculateUnemployment(input: UnemploymentInput): UnemploymentResult {
    switch (input.country) {
      case 'TR':
        return calculateTurkeyUnemployment2026(input);
      case 'DE':
        return calculateGermanyUnemployment2026(input);
      case 'GB':
        return calculateUKUnemployment2026(input);
      case 'FR':
        return calculateFranceUnemployment2026(input);
      case 'NL':
        return calculateNetherlandsUnemployment2026(input);
      case 'US':
        return {
          supported: false,
          unsupportedReason: 'state_based_or_unverified',
          country: input.country,
          currency: input.currency,
          legislationPeriod: null,
          eligible: false,
          ineligibilityKeys: [],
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
      default:
        return {
          supported: false,
          unsupportedReason: 'country_unsupported',
          country: input.country,
          currency: input.currency,
          legislationPeriod: null,
          eligible: false,
          ineligibilityKeys: [],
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
  }

  static calculateSickPay(input: SickPayInput): SickPayResult {
    switch (input.country) {
      case 'TR':
        return calculateTurkeySickPay2026(input);
      case 'DE':
        return calculateGermanySickPay2026(input);
      case 'GB':
        return calculateUKSickPay2026(input);
      case 'FR':
        return calculateFranceSickPay2026(input);
      case 'NL':
        return calculateNetherlandsSickPay2026(input);
      case 'US':
        return {
          supported: false,
          unsupportedReason: 'state_based_or_unverified',
          country: input.country,
          currency: input.currency,
          legislationPeriod: null,
          eligible: false,
          ineligibilityKeys: [],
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
      default:
        return {
          supported: false,
          unsupportedReason: 'country_unsupported',
          country: input.country,
          currency: input.currency,
          legislationPeriod: null,
          eligible: false,
          ineligibilityKeys: [],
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
  }
}

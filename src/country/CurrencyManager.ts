import { CountryCode, CurrencyCode } from '../types/mesai';

export interface CurrencyDefinition {
  code: CurrencyCode;
  symbol: string;
  defaultLocale: string;
}

export const CURRENCY_DEFINITIONS: Record<CurrencyCode, CurrencyDefinition> = {
  TRY: { code: 'TRY', symbol: '₺', defaultLocale: 'tr-TR' },
  EUR: { code: 'EUR', symbol: '€', defaultLocale: 'de-DE' },
  GBP: { code: 'GBP', symbol: '£', defaultLocale: 'en-GB' },
  USD: { code: 'USD', symbol: '$', defaultLocale: 'en-US' },
};

export const ALL_CURRENCIES: readonly CurrencyCode[] = ['TRY', 'EUR', 'GBP', 'USD'] as const;

const COUNTRY_DEFAULT_CURRENCY: Record<CountryCode, CurrencyCode> = {
  TR: 'TRY',
  DE: 'EUR',
  GB: 'GBP',
  US: 'USD',
  FR: 'EUR',
  NL: 'EUR',
  OTHER: 'USD',
};

export const CurrencyManager = {
  getDefaultCurrencyForCountry(country: CountryCode): CurrencyCode {
    return COUNTRY_DEFAULT_CURRENCY[country] ?? 'USD';
  },

  getSymbol(currency: CurrencyCode): string {
    return CURRENCY_DEFINITIONS[currency]?.symbol ?? '₺';
  },

  isValidCurrency(value: unknown): value is CurrencyCode {
    return value === 'TRY' || value === 'USD' || value === 'EUR' || value === 'GBP';
  },

  getSelectableCurrencies(country: CountryCode): readonly CurrencyCode[] {
    if (country === 'TR') return ['TRY', 'USD', 'EUR', 'GBP'];
    if (country === 'GB') return ['GBP', 'EUR', 'USD', 'TRY'];
    if (country === 'US') return ['USD', 'EUR', 'GBP', 'TRY'];
    if (country === 'DE' || country === 'FR' || country === 'NL') {
      return ['EUR', 'USD', 'GBP', 'TRY'];
    }
    return ALL_CURRENCIES;
  },
};

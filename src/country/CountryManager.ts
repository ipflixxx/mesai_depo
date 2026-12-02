import {
  CountryCode,
  CountrySettings,
  CurrencyCode,
  SupportedTaxCountryCode,
} from '../types/mesai';
import { CurrencyManager } from './CurrencyManager';

export interface CountryDefinition {
  code: CountryCode;
  flag: string;
  currency: CurrencyCode;
  taxSupported: boolean;
  taxYear: string;
}

export const COUNTRIES: readonly CountryDefinition[] = [
  { code: 'TR', flag: '🇹🇷', currency: 'TRY', taxSupported: true, taxYear: '2026' },
  { code: 'DE', flag: '🇩🇪', currency: 'EUR', taxSupported: true, taxYear: '2026' },
  { code: 'GB', flag: '🇬🇧', currency: 'GBP', taxSupported: true, taxYear: '2026/27' },
  { code: 'US', flag: '🇺🇸', currency: 'USD', taxSupported: true, taxYear: '2026' },
  { code: 'FR', flag: '🇫🇷', currency: 'EUR', taxSupported: true, taxYear: '2026' },
  { code: 'NL', flag: '🇳🇱', currency: 'EUR', taxSupported: true, taxYear: '2026' },
  { code: 'OTHER', flag: '🌐', currency: 'USD', taxSupported: false, taxYear: '' },
] as const;

export const SUPPORTED_TAX_COUNTRIES: readonly SupportedTaxCountryCode[] = [
  'TR',
  'DE',
  'GB',
  'US',
  'FR',
  'NL',
] as const;

export const DEFAULT_COUNTRY_SETTINGS: CountrySettings = {
  deTaxClass: 1,
  deHasChildren: false,
  deChurchTax: false,
  ukRegion: 'ewni',
  usFilingStatus: 'single',
  usStateCode: 'TX',
  frQuotientParts: 1,
  nlReachedAowAge: false,
};

const REGION_TO_COUNTRY: Record<string, SupportedTaxCountryCode> = {
  TR: 'TR',
  DE: 'DE',
  GB: 'GB',
  UK: 'GB',
  US: 'US',
  FR: 'FR',
  NL: 'NL',
};

const TIMEZONE_TO_COUNTRY: Record<string, SupportedTaxCountryCode> = {
  'Europe/Istanbul': 'TR',
  'Asia/Istanbul': 'TR',
  'Europe/Berlin': 'DE',
  'Europe/Busingen': 'DE',
  'Europe/London': 'GB',
  'Europe/Belfast': 'GB',
  'Europe/Paris': 'FR',
  'Europe/Amsterdam': 'NL',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'America/Anchorage': 'US',
  'Pacific/Honolulu': 'US',
  'America/Detroit': 'US',
  'America/Indiana/Indianapolis': 'US',
};

const BARE_LANGUAGE_TO_COUNTRY: Record<string, SupportedTaxCountryCode> = {
  tr: 'TR',
  de: 'DE',
  fr: 'FR',
  nl: 'NL',
};

function extractSubtags(tag: string): { lang: string; region: string | null } {
  const clean = tag.trim();
  if (!clean) return { lang: '', region: null };
  try {
    if (typeof Intl !== 'undefined' && 'Locale' in Intl) {
      const loc = new Intl.Locale(clean);
      return {
        lang: loc.language.toLowerCase(),
        region: loc.region ? loc.region.toUpperCase() : null,
      };
    }
  } catch {
    // Fallback regex parsing below
  }
  const parts = clean.replace(/_/g, '-').split('-');
  const lang = (parts[0] ?? '').toLowerCase();
  const regionPart = parts.slice(1).find((p) => /^[a-zA-Z]{2}$/.test(p));
  return { lang, region: regionPart ? regionPart.toUpperCase() : null };
}

export interface CountryDetectionResult {
  country: CountryCode | null;
  source: 'region' | 'timezone' | 'language' | 'undetected';
}

export const CountryManager = {
  isValidCountry(value: unknown): value is CountryCode {
    return (
      value === 'TR' ||
      value === 'DE' ||
      value === 'GB' ||
      value === 'US' ||
      value === 'FR' ||
      value === 'NL' ||
      value === 'OTHER'
    );
  },

  isTaxSupported(country: CountryCode): country is SupportedTaxCountryCode {
    return (
      country === 'TR' ||
      country === 'DE' ||
      country === 'GB' ||
      country === 'US' ||
      country === 'FR' ||
      country === 'NL'
    );
  },

  getDefinition(country: CountryCode): CountryDefinition {
    return COUNTRIES.find((c) => c.code === country) ?? COUNTRIES[COUNTRIES.length - 1];
  },

  getDefaultCurrency(country: CountryCode): CurrencyCode {
    return CurrencyManager.getDefaultCurrencyForCountry(country);
  },

  normalizeCountrySettings(partial?: Partial<CountrySettings>): CountrySettings {
    return {
      deTaxClass:
        partial?.deTaxClass && [1, 2, 3, 4, 5, 6].includes(partial.deTaxClass)
          ? partial.deTaxClass
          : DEFAULT_COUNTRY_SETTINGS.deTaxClass,
      deHasChildren:
        typeof partial?.deHasChildren === 'boolean'
          ? partial.deHasChildren
          : DEFAULT_COUNTRY_SETTINGS.deHasChildren,
      deChurchTax:
        typeof partial?.deChurchTax === 'boolean'
          ? partial.deChurchTax
          : DEFAULT_COUNTRY_SETTINGS.deChurchTax,
      ukRegion:
        partial?.ukRegion === 'scotland' || partial?.ukRegion === 'ewni'
          ? partial.ukRegion
          : DEFAULT_COUNTRY_SETTINGS.ukRegion,
      usFilingStatus:
        partial?.usFilingStatus === 'married_joint' || partial?.usFilingStatus === 'single'
          ? partial.usFilingStatus
          : DEFAULT_COUNTRY_SETTINGS.usFilingStatus,
      usStateCode: partial?.usStateCode ?? DEFAULT_COUNTRY_SETTINGS.usStateCode,
      frQuotientParts:
        typeof partial?.frQuotientParts === 'number' &&
        partial.frQuotientParts >= 1 &&
        partial.frQuotientParts <= 6
          ? partial.frQuotientParts
          : DEFAULT_COUNTRY_SETTINGS.frQuotientParts,
      nlReachedAowAge:
        typeof partial?.nlReachedAowAge === 'boolean'
          ? partial.nlReachedAowAge
          : DEFAULT_COUNTRY_SETTINGS.nlReachedAowAge,
    };
  },

  /**
   * Detects device country purely from local OS/runtime locale & timezone settings.
   * Never requests location permissions.
   * Priority:
   * 1. Device region/country subtag (e.g. tr-TR, de-DE, en-GB, en-US, fr-FR, nl-NL)
   * 2. Device timezone hint when primary locale omits region (e.g. Europe/Berlin)
   * 3. Bare language fallback when unambiguous (tr -> TR, de -> DE, fr -> FR, nl -> NL)
   * 4. Returns null if undetermined or outside verified countries -> triggers manual selector.
   */
  detectDeviceCountry(options?: {
    locales?: readonly string[];
    timeZone?: string;
  }): CountryDetectionResult {
    const candidateTags: string[] = [];
    if (options?.locales && options.locales.length > 0) {
      candidateTags.push(...options.locales);
    } else if (typeof navigator !== 'undefined') {
      if (Array.isArray(navigator.languages)) {
        candidateTags.push(...navigator.languages);
      }
      if (navigator.language) {
        candidateTags.push(navigator.language);
      }
      try {
        const intlLocale = Intl.DateTimeFormat().resolvedOptions().locale;
        if (intlLocale) candidateTags.push(intlLocale);
      } catch {
        // Ignore Intl errors
      }
    }

    // 1. Check primary and candidate locales for explicit country/region subtag
    const primary = candidateTags[0] ? extractSubtags(candidateTags[0]) : { lang: '', region: null };

    for (const tag of candidateTags) {
      const { region } = extractSubtags(tag);
      if (region && REGION_TO_COUNTRY[region]) {
        return { country: REGION_TO_COUNTRY[region], source: 'region' };
      }
      // If the primary locale explicitly carries a different country region (e.g. ja-JP, de-AT, es-ES),
      // stop before falling back to container timezone or bare language so manual selection triggers.
      if (tag === candidateTags[0] && region && !REGION_TO_COUNTRY[region]) {
        return { country: null, source: 'undetected' };
      }
    }

    // 2. Timezone fallback when locale lacks a country subtag
    let tz = options?.timeZone;
    if (!tz) {
      try {
        tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      } catch {
        tz = undefined;
      }
    }
    if (tz && TIMEZONE_TO_COUNTRY[tz]) {
      return { country: TIMEZONE_TO_COUNTRY[tz], source: 'timezone' };
    }

    // 3. Unambiguous bare language hint (tr, de, fr, nl)
    if (primary.lang && BARE_LANGUAGE_TO_COUNTRY[primary.lang]) {
      return { country: BARE_LANGUAGE_TO_COUNTRY[primary.lang], source: 'language' };
    }

    return { country: null, source: 'undetected' };
  },
};

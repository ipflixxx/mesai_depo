import React from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import { COUNTRIES } from '../country/CountryManager';
import { formatTemplate } from '../i18n';
import { TranslationSchema } from '../i18n/types';
import {
  CountryCode,
  CountrySettings,
  GermanyTaxClass,
  UKTaxRegion,
  USFilingStatus,
  USStateCode,
} from '../types/mesai';

const VERIFIED_US_STATES: readonly { code: USStateCode; label: string }[] = [
  { code: 'TX', label: 'Texas (TX — 0%)' },
  { code: 'FL', label: 'Florida (FL — 0%)' },
  { code: 'WA', label: 'Washington (WA — 0%)' },
  { code: 'NV', label: 'Nevada (NV — 0%)' },
  { code: 'TN', label: 'Tennessee (TN — 0%)' },
  { code: 'WY', label: 'Wyoming (WY — 0%)' },
  { code: 'SD', label: 'South Dakota (SD — 0%)' },
  { code: 'AK', label: 'Alaska (AK — 0%)' },
  { code: 'NH', label: 'New Hampshire (NH — 0%)' },
  { code: 'CA', label: 'California (CA)' },
  { code: 'NY', label: 'New York (NY)' },
  { code: 'AZ', label: 'Arizona (AZ — 2.5%)' },
  { code: 'CO', label: 'Colorado (CO — 4.4%)' },
  { code: 'GA', label: 'Georgia (GA — 4.99%)' },
  { code: 'IL', label: 'Illinois (IL — 4.95%)' },
  { code: 'IN', label: 'Indiana (IN — 2.95%)' },
  { code: 'MA', label: 'Massachusetts (MA — 5.0%)' },
  { code: 'MI', label: 'Michigan (MI — 4.25%)' },
  { code: 'NC', label: 'North Carolina (NC — 3.99%)' },
  { code: 'PA', label: 'Pennsylvania (PA — 3.07%)' },
  { code: 'UT', label: 'Utah (UT — 4.45%)' },
  { code: 'OTHER', label: '' },
];

const FR_PARTS_OPTIONS = [1, 1.5, 2, 2.5, 3, 4] as const;

interface CountryTaxParamsFormProps {
  country: CountryCode;
  countrySettings: CountrySettings;
  onChange: (partial: Partial<CountrySettings>) => void;
  t: TranslationSchema;
  compact?: boolean;
}

export const CountryTaxParamsForm: React.FC<CountryTaxParamsFormProps> = ({
  country,
  countrySettings,
  onChange,
  t,
  compact = false,
}) => {
  const def = COUNTRIES.find((c) => c.code === country);

  if (country === 'OTHER') {
    return (
      <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3.5 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <p className="leading-relaxed">{t.countries.unsupportedNotice}</p>
      </div>
    );
  }

  return (
    <div className={compact ? 'space-y-3' : 'space-y-3.5'}>
      {def?.taxYear && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#77827B] dark:text-[#929B95]">
            <span>{def.flag}</span>
            <span>{t.countries.names[country]}</span>
          </span>
          <span className="rounded-lg bg-[#159B61]/10 dark:bg-[#39D98A]/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#159B61] dark:text-[#39D98A]">
            {formatTemplate(t.countries.taxYearBadge, { year: def.taxYear })}
          </span>
        </div>
      )}

      {country === 'TR' && (
        <div className="rounded-2xl bg-[#EEF2EF]/80 dark:bg-[#222925]/70 border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 py-2.5 flex items-start gap-2 text-[11.5px] text-[#77827B] dark:text-[#929B95]">
          <Info className="w-3.5 h-3.5 text-[#159B61] dark:text-[#39D98A] shrink-0 mt-0.5" />
          <span>{t.calculators.grossNet.items.tr_income_tax}</span>
        </div>
      )}

      {country === 'DE' && (
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
              {t.countries.deTaxClass}
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {([1, 2, 3, 4, 5, 6] as GermanyTaxClass[]).map((cls) => (
                <button
                  key={cls}
                  type="button"
                  onClick={() => onChange({ deTaxClass: cls })}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold transition-colors ${
                    countrySettings.deTaxClass === cls
                      ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                      : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                  }`}
                >
                  {formatTemplate(t.countries.deClassLabel, { cls })}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 py-2">
              <span className="text-xs font-medium text-[#17221B] dark:text-[#F4F7F5]">
                {t.countries.deHasChildren}
              </span>
              <button
                type="button"
                onClick={() => onChange({ deHasChildren: !countrySettings.deHasChildren })}
                className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                  countrySettings.deHasChildren
                    ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                    : 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#77827B] dark:text-[#929B95]'
                }`}
              >
                {countrySettings.deHasChildren ? t.countries.yes : t.countries.no}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 py-2">
              <span className="text-xs font-medium text-[#17221B] dark:text-[#F4F7F5]">
                {t.countries.deChurchTax}
              </span>
              <button
                type="button"
                onClick={() => onChange({ deChurchTax: !countrySettings.deChurchTax })}
                className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                  countrySettings.deChurchTax
                    ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                    : 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#77827B] dark:text-[#929B95]'
                }`}
              >
                {countrySettings.deChurchTax ? t.countries.yes : t.countries.no}
              </button>
            </div>
          </div>

          {(countrySettings.deTaxClass === 5 || countrySettings.deTaxClass === 6) && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 flex items-start gap-2 text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{t.countries.deClassApproxNote}</span>
            </div>
          )}
        </div>
      )}

      {country === 'GB' && (
        <div>
          <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
            {t.countries.ukRegion}
          </label>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07]">
            {(
              [
                { id: 'ewni', label: t.countries.ukEwni },
                { id: 'scotland', label: t.countries.ukScotland },
              ] as const
            ).map((reg) => (
              <button
                key={reg.id}
                type="button"
                onClick={() => onChange({ ukRegion: reg.id as UKTaxRegion })}
                className={`min-h-[36px] px-2 rounded-lg text-xs font-medium transition-colors ${
                  countrySettings.ukRegion === reg.id
                    ? 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    : 'text-[#77827B] dark:text-[#929B95]'
                }`}
              >
                {reg.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {country === 'US' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.countries.usFilingStatus}
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07]">
                {(
                  [
                    { id: 'single', label: t.countries.usSingle },
                    { id: 'married_joint', label: t.countries.usMarriedJoint },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onChange({ usFilingStatus: st.id as USFilingStatus })}
                    className={`min-h-[36px] px-2 rounded-lg text-[11px] sm:text-xs font-medium transition-colors truncate ${
                      countrySettings.usFilingStatus === st.id
                        ? 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                        : 'text-[#77827B] dark:text-[#929B95]'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.countries.usState}
              </label>
              <select
                value={countrySettings.usStateCode}
                onChange={(e) => onChange({ usStateCode: e.target.value as USStateCode })}
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 text-xs sm:text-sm font-medium text-[#17221B] dark:text-[#F4F7F5] focus:outline-none focus:ring-2 focus:ring-[#159B61] dark:focus:ring-[#39D98A]"
              >
                {VERIFIED_US_STATES.map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.code === 'OTHER' ? t.countries.usStateOther : st.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {countrySettings.usStateCode === 'OTHER' && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 flex items-start gap-2 text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{t.countries.usStateUnverifiedNote}</span>
            </div>
          )}
          {countrySettings.usStateCode === 'NY' && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 flex items-start gap-2 text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{t.countries.usNyLocalExcludedNote}</span>
            </div>
          )}
          {(countrySettings.usStateCode === 'CA' ||
            countrySettings.usStateCode === 'IN' ||
            countrySettings.usStateCode === 'MI' ||
            countrySettings.usStateCode === 'PA') && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 flex items-start gap-2 text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{t.countries.usStateApproxNote}</span>
            </div>
          )}
        </div>
      )}

      {country === 'FR' && (
        <div>
          <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
            {t.countries.frQuotientParts}
          </label>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            {FR_PARTS_OPTIONS.map((parts) => (
              <button
                key={parts}
                type="button"
                onClick={() => onChange({ frQuotientParts: parts })}
                dir="ltr"
                className={`min-h-[38px] rounded-xl font-mono text-xs font-semibold transition-colors ${
                  countrySettings.frQuotientParts === parts
                    ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                    : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                }`}
              >
                {parts}
              </button>
            ))}
          </div>
        </div>
      )}

      {country === 'NL' && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 py-2.5">
          <span className="text-xs font-medium text-[#17221B] dark:text-[#F4F7F5]">
            {t.countries.nlReachedAowAge}
          </span>
          <button
            type="button"
            onClick={() => onChange({ nlReachedAowAge: !countrySettings.nlReachedAowAge })}
            className={`min-h-[32px] px-3.5 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
              countrySettings.nlReachedAowAge
                ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                : 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#77827B] dark:text-[#929B95]'
            }`}
          >
            {countrySettings.nlReachedAowAge ? t.countries.yes : t.countries.no}
          </button>
        </div>
      )}
    </div>
  );
};

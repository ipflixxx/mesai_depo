import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Info,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { BenefitsEngine } from '../../benefits/BenefitsEngine';
import { TerminationReason } from '../../benefits/types';
import { COUNTRIES } from '../../country/CountryManager';
import { useMesai } from '../../context/MesaiContext';
import { formatTemplate } from '../../i18n';
import { formatCurrency } from '../../utils/calculations';
import { NumericInput, parseLocaleNumber } from '../NumericInput';

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

const TERMINATION_REASONS: readonly TerminationReason[] = [
  'employer_termination',
  'worker_just_cause',
  'fixed_term_expiry',
  'workplace_closure',
  'voluntary_resignation',
  'misconduct',
];

export const UnemploymentCalculatorView: React.FC = () => {
  const navigate = useNavigate();
  const { settings, country, countrySettings, language, t } = useMesai();

  const activeCountryDef = useMemo(
    () => COUNTRIES.find((c) => c.code === country) ?? COUNTRIES[COUNTRIES.length - 1],
    [country]
  );

  const defaultSalary = useMemo(() => {
    if (settings.monthlySalary > 0) return String(Math.round(settings.monthlySalary));
    if (country === 'TR') return '33030';
    if (country === 'GB') return '2800';
    return '3500';
  }, [settings.monthlySalary, country]);

  const [terminationDate, setTerminationDate] = useState<string>(getTodayIso);
  const [terminationReason, setTerminationReason] =
    useState<TerminationReason>('employer_termination');

  // TR fields
  const [trMonth1, setTrMonth1] = useState<string>(defaultSalary);
  const [trMonth2, setTrMonth2] = useState<string>(defaultSalary);
  const [trMonth3, setTrMonth3] = useState<string>(defaultSalary);
  const [trMonth4, setTrMonth4] = useState<string>(defaultSalary);
  const [trPremiumDays, setTrPremiumDays] = useState<string>('720');
  const [trWorkedLast120, setTrWorkedLast120] = useState<boolean>(true);

  // Shared non-TR / demographic fields
  const [monthlyGross, setMonthlyGross] = useState<string>(defaultSalary);
  const [age, setAge] = useState<string>('32');
  const [deHasChildren, setDeHasChildren] = useState<boolean>(false);
  const [deInsuredMonths, setDeInsuredMonths] = useState<string>('24');
  const [frWorkedMonths, setFrWorkedMonths] = useState<string>('18');
  const [gbNiCredits, setGbNiCredits] = useState<boolean>(true);
  const [nlMeets26of36, setNlMeets26of36] = useState<boolean>(true);
  const [nlWorkHistoryYears, setNlWorkHistoryYears] = useState<string>('6');

  useEffect(() => {
    setMonthlyGross(defaultSalary);
    if (country === 'TR') {
      setTrMonth1(defaultSalary);
      setTrMonth2(defaultSalary);
      setTrMonth3(defaultSalary);
      setTrMonth4(defaultSalary);
    }
  }, [country, defaultSalary]);

  const result = useMemo(() => {
    return BenefitsEngine.calculateUnemployment({
      country,
      currency: settings.currency,
      countrySettings,
      terminationDate,
      terminationReason,
      trLast4MonthsGross: [
        Math.max(0, parseLocaleNumber(trMonth1) ?? 0),
        Math.max(0, parseLocaleNumber(trMonth2) ?? 0),
        Math.max(0, parseLocaleNumber(trMonth3) ?? 0),
        Math.max(0, parseLocaleNumber(trMonth4) ?? 0),
      ],
      trPremiumDaysLast3Years: Math.max(0, Math.round(parseLocaleNumber(trPremiumDays) ?? 0)),
      trWorkedLast120Days: trWorkedLast120,
      monthlyGrossSalary: Math.max(0, parseLocaleNumber(monthlyGross) ?? 0),
      age: Math.max(16, Math.round(parseLocaleNumber(age) ?? 32)),
      deHasChildren,
      deInsuredMonthsLast30m: Math.max(0, Math.round(parseLocaleNumber(deInsuredMonths) ?? 0)),
      frWorkedMonthsLast24m: Math.max(0, Math.round(parseLocaleNumber(frWorkedMonths) ?? 0)),
      gbHasSufficientNiCredits: gbNiCredits,
      nlMeets26of36Weeks: nlMeets26of36,
      nlWorkHistoryYears: Math.max(0, Math.round(parseLocaleNumber(nlWorkHistoryYears) ?? 0)),
    });
  }, [
    country,
    settings.currency,
    countrySettings,
    terminationDate,
    terminationReason,
    trMonth1,
    trMonth2,
    trMonth3,
    trMonth4,
    trPremiumDays,
    trWorkedLast120,
    monthlyGross,
    age,
    deHasChildren,
    deInsuredMonths,
    frWorkedMonths,
    gbNiCredits,
    nlMeets26of36,
    nlWorkHistoryYears,
  ]);

  const legislationPeriod = BenefitsEngine.getLegislationPeriod(country, 'unemployment');
  const countrySupported = BenefitsEngine.isCountrySupported(country);

  const unsupportedMessage = useMemo(() => {
    if (result.unsupportedReason === 'out_of_legislation_period' && result.legislationPeriod) {
      return formatTemplate(t.benefits.outOfPeriodMsg, {
        date: terminationDate || '-',
        year: result.legislationPeriod.legislationYear,
        from: result.legislationPeriod.effectiveFrom,
        to: result.legislationPeriod.effectiveTo,
      });
    }
    if (result.unsupportedReason === 'state_based_or_unverified') {
      return formatTemplate(t.benefits.unsupportedStateBasedMsg, {
        country: `${activeCountryDef.flag} ${t.countries.names[country]}`,
      });
    }
    return formatTemplate(t.benefits.unsupportedCountryMsg, {
      country: `${activeCountryDef.flag} ${t.countries.names[country]}`,
    });
  }, [result.unsupportedReason, result.legislationPeriod, terminationDate, t, activeCountryDef, country]);

  return (
    <div className="space-y-5 sm:space-y-6" data-testid="unemployment-calculator-view">
      {/* Header with Back Arrow */}
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate('/hesaplama')}
          aria-label={t.benefits.backToCalculators}
          data-testid="benefits-back-btn"
          className="min-h-[44px] min-w-[44px] rounded-2xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] text-[#17221B] dark:text-[#F4F7F5] hover:bg-[#EEF2EF] dark:hover:bg-[#222925] active:scale-95 transition-all flex items-center justify-center shrink-0"
        >
          <ArrowLeft className="w-5 h-5 rtl:rotate-180" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-bold text-[#17221B] dark:text-[#F4F7F5] tracking-tight truncate">
              {t.benefits.unemploymentTitle}
            </h1>
            <span className="rounded-lg bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-2 py-0.5 text-[11px] font-semibold text-[#17221B] dark:text-[#F4F7F5]">
              {activeCountryDef.flag} {t.countries.names[country]}
            </span>
          </div>
          <p className="text-xs text-[#77827B] dark:text-[#929B95] truncate">
            {t.benefits.unemploymentSubtitle}
          </p>
        </div>
      </header>

      {/* Legislation Period Badge */}
      {legislationPeriod && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 py-2.5 text-[11px]">
          <span className="font-semibold text-[#17221B] dark:text-[#F4F7F5]">
            {formatTemplate(t.benefits.legislationBadge, {
              country: `${activeCountryDef.flag} ${t.countries.names[country]}`,
              year: legislationPeriod.legislationYear,
              from: legislationPeriod.effectiveFrom,
              to: legislationPeriod.effectiveTo,
            })}
          </span>
          <span className="text-[#77827B] dark:text-[#929B95]">
            {t.benefits.authorityLabel}:{' '}
            <strong className="text-[#17221B] dark:text-[#F4F7F5]">
              {t.benefits.authorities[legislationPeriod.authorityKey]}
            </strong>
          </span>
        </div>
      )}

      {/* Unsupported Country Banner */}
      {!countrySupported && (
        <section
          data-testid="unemployment-unsupported-banner"
          className="rounded-3xl bg-amber-500/10 border border-amber-500/25 p-5 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-300"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <h2 className="text-sm font-bold">{t.benefits.unsupportedTitle}</h2>
            <p className="leading-relaxed opacity-95">{unsupportedMessage}</p>
          </div>
        </section>
      )}

      {/* Dynamic Country Inputs */}
      {countrySupported && (
        <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6 space-y-5">
          {/* Date & Reason (Common to Supported Countries) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.benefits.terminationDateLabel}
              </label>
              <input
                type="date"
                value={terminationDate}
                onChange={(e) => setTerminationDate(e.target.value)}
                data-testid="unemployment-date-input"
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.benefits.terminationReasonLabel}
              </label>
              <select
                value={terminationReason}
                onChange={(e) => setTerminationReason(e.target.value as TerminationReason)}
                data-testid="unemployment-reason-select"
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 text-sm font-medium text-[#17221B] dark:text-[#F4F7F5]"
              >
                {TERMINATION_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {t.benefits.reasons[r]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* TURKEY (TR) SPECIFIC INPUTS */}
          {country === 'TR' && (
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5] mb-2">
                  {t.benefits.trLast4MonthsTitle}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[
                    { idx: 1, val: trMonth1, set: setTrMonth1 },
                    { idx: 2, val: trMonth2, set: setTrMonth2 },
                    { idx: 3, val: trMonth3, set: setTrMonth3 },
                    { idx: 4, val: trMonth4, set: setTrMonth4 },
                  ].map((item) => (
                    <div key={item.idx}>
                      <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1">
                        {formatTemplate(t.benefits.trMonthNLabel, {
                          n: item.idx,
                          currency: settings.currency,
                        })}
                      </label>
                      <NumericInput
                        allowDecimal
                        value={item.val}
                        onChange={item.set}
                        placeholder="33030"
                        data-testid={`tr-month-${item.idx}-input`}
                        className="w-full min-h-[42px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                    {t.benefits.trPremiumDays3YearsLabel}
                  </label>
                  <NumericInput
                    value={trPremiumDays}
                    onChange={setTrPremiumDays}
                    placeholder="720"
                    data-testid="tr-premium-days-input"
                    className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                    {t.benefits.trWorkedLast120Label}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTrWorkedLast120(true)}
                      data-testid="tr-120-yes-btn"
                      className={`min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
                        trWorkedLast120
                          ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                          : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                      }`}
                    >
                      {t.benefits.yesLabel}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrWorkedLast120(false)}
                      data-testid="tr-120-no-btn"
                      className={`min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
                        !trWorkedLast120
                          ? 'bg-rose-600 text-white'
                          : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                      }`}
                    >
                      {t.benefits.noLabel}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* GERMANY (DE) SPECIFIC INPUTS */}
          {country === 'DE' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {formatTemplate(t.benefits.monthlyGrossLabel, { currency: settings.currency })}
                </label>
                <NumericInput
                  allowDecimal
                  value={monthlyGross}
                  onChange={setMonthlyGross}
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.benefits.deInsuredMonthsLabel}
                </label>
                <NumericInput
                  value={deInsuredMonths}
                  onChange={setDeInsuredMonths}
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.benefits.ageLabel}
                </label>
                <NumericInput
                  value={age}
                  onChange={setAge}
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.benefits.deHasChildrenLabel}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeHasChildren(true)}
                    className={`min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
                      deHasChildren
                        ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                        : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    }`}
                  >
                    {t.benefits.yesLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeHasChildren(false)}
                    className={`min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
                      !deHasChildren
                        ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                        : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    }`}
                  >
                    {t.benefits.noLabel}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* UNITED KINGDOM (GB) SPECIFIC INPUTS */}
          {country === 'GB' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.benefits.ageLabel}
                </label>
                <NumericInput
                  value={age}
                  onChange={setAge}
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.benefits.gbNiCreditsLabel}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setGbNiCredits(true)}
                    className={`min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
                      gbNiCredits
                        ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                        : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    }`}
                  >
                    {t.benefits.yesLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => setGbNiCredits(false)}
                    className={`min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
                      !gbNiCredits
                        ? 'bg-rose-600 text-white'
                        : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    }`}
                  >
                    {t.benefits.noLabel}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* FRANCE (FR) SPECIFIC INPUTS */}
          {country === 'FR' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {formatTemplate(t.benefits.monthlyGrossLabel, { currency: settings.currency })}
                </label>
                <NumericInput
                  allowDecimal
                  value={monthlyGross}
                  onChange={setMonthlyGross}
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.benefits.frWorkedMonthsLabel}
                </label>
                <NumericInput
                  value={frWorkedMonths}
                  onChange={setFrWorkedMonths}
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.benefits.ageLabel}
                </label>
                <NumericInput
                  value={age}
                  onChange={setAge}
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
            </div>
          )}

          {/* NETHERLANDS (NL) SPECIFIC INPUTS */}
          {country === 'NL' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {formatTemplate(t.benefits.monthlyGrossLabel, { currency: settings.currency })}
                </label>
                <NumericInput
                  allowDecimal
                  value={monthlyGross}
                  onChange={setMonthlyGross}
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.benefits.nlWorkHistoryYearsLabel}
                </label>
                <NumericInput
                  value={nlWorkHistoryYears}
                  onChange={setNlWorkHistoryYears}
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.benefits.nl26of36Label}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNlMeets26of36(true)}
                    className={`min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
                      nlMeets26of36
                        ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                        : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    }`}
                  >
                    {t.benefits.yesLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNlMeets26of36(false)}
                    className={`min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
                      !nlMeets26of36
                        ? 'bg-rose-600 text-white'
                        : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    }`}
                  >
                    {t.benefits.noLabel}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Out-of-period warning */}
          {!result.supported && result.unsupportedReason === 'out_of_legislation_period' && (
            <div
              data-testid="unemployment-out-of-period-banner"
              className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-4 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">{t.benefits.unsupportedTitle}</p>
                <p className="leading-relaxed opacity-95">{unsupportedMessage}</p>
              </div>
            </div>
          )}

          {/* Results Block (when supported and within period) */}
          {result.supported && (
            <div className="space-y-4">
              {/* Estimate Notice + Eligibility Status */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-4 py-3">
                <div className="flex items-center gap-2 text-xs text-[#77827B] dark:text-[#929B95]">
                  <ShieldAlert className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
                  <span>{t.benefits.estimateBadge}</span>
                </div>
                <span
                  data-testid="unemployment-eligibility-badge"
                  className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-bold ${
                    result.eligible
                      ? 'bg-[#159B61]/15 text-[#159B61] dark:bg-[#39D98A]/15 dark:text-[#39D98A]'
                      : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {result.eligible ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5" />
                  )}
                  {result.eligible ? t.benefits.eligibleBadge : t.benefits.notEligibleBadge}
                </span>
              </div>

              {/* Metrics Card */}
              <div className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.estMonthlyNetLabel}
                    </p>
                    <p
                      dir="ltr"
                      data-testid="unemployment-monthly-net"
                      className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#159B61] dark:text-[#39D98A] tabular-nums"
                    >
                      {formatCurrency(result.estimatedMonthlyNet, result.currency, 2, language)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.estDurationLabel}
                    </p>
                    <p
                      data-testid="unemployment-duration"
                      className="mt-1 font-display text-2xl font-extrabold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                    >
                      {result.eligible
                        ? formatTemplate(t.benefits.durationFormat, {
                            months: result.durationMonths,
                            days: result.durationDays,
                          })
                        : '-'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[#CFD8D2] dark:border-white/[0.06] text-xs">
                  <div>
                    <p className="text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.estMonthlyGrossLabel}
                    </p>
                    <p
                      dir="ltr"
                      className="font-mono font-bold text-[#17221B] dark:text-[#F4F7F5] mt-0.5 tabular-nums"
                    >
                      {formatCurrency(result.estimatedMonthlyGross, result.currency, 2, language)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.estDeductionsMonthlyLabel}
                    </p>
                    <p
                      dir="ltr"
                      className="font-mono font-bold text-[#17221B] dark:text-[#F4F7F5] mt-0.5 tabular-nums"
                    >
                      {formatCurrency(
                        result.estimatedDeductionsMonthly,
                        result.currency,
                        2,
                        language
                      )}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.estTotalGrossLabel}
                    </p>
                    <p
                      dir="ltr"
                      className="font-mono font-bold text-[#17221B] dark:text-[#F4F7F5] mt-0.5 tabular-nums"
                    >
                      {formatCurrency(result.estimatedTotalGross, result.currency, 0, language)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.estTotalNetLabel}
                    </p>
                    <p
                      dir="ltr"
                      data-testid="unemployment-total-net"
                      className="font-mono font-bold text-[#159B61] dark:text-[#39D98A] mt-0.5 tabular-nums"
                    >
                      {formatCurrency(result.estimatedTotalNet, result.currency, 0, language)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Conditions Checklist */}
              {result.conditionsChecklist.length > 0 && (
                <div className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] p-4 space-y-2.5">
                  <p className="text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                    {t.benefits.conditionsTitle}
                  </p>
                  <ul className="space-y-2">
                    {result.conditionsChecklist.map((item) => {
                      const label =
                        t.benefits.conditionLabels[
                          item.key as keyof typeof t.benefits.conditionLabels
                        ] ?? item.key;
                      return (
                        <li key={item.key} className="flex items-start gap-2 text-xs">
                          {item.passed ? (
                            <CheckCircle2 className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0 mt-0.5" />
                          ) : (
                            <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                          )}
                          <span
                            className={
                              item.passed
                                ? 'text-[#17221B] dark:text-[#F4F7F5]'
                                : 'text-rose-700 dark:text-rose-300 font-medium'
                            }
                          >
                            {label}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* Notes & Legal Disclaimer */}
              {(result.noteKeys.length > 0 || t.benefits.disclaimerText) && (
                <div className="rounded-2xl bg-[#EEF2EF]/60 dark:bg-[#222925]/60 border border-[#CFD8D2] dark:border-white/[0.06] p-4 space-y-2 text-[11px] text-[#77827B] dark:text-[#929B95]">
                  {result.noteKeys.length > 0 && (
                    <div className="space-y-1">
                      <p className="font-semibold text-[#17221B] dark:text-[#F4F7F5] flex items-center gap-1.5">
                        <Info className="w-3.5 h-3.5 text-[#159B61] dark:text-[#39D98A]" />
                        {t.benefits.notesTitle}
                      </p>
                      {result.noteKeys.map((nk) => (
                        <p key={nk} className="leading-relaxed">
                          • {t.benefits.notes[nk as keyof typeof t.benefits.notes] ?? nk}
                        </p>
                      ))}
                    </div>
                  )}
                  <p className="pt-2 border-t border-[#CFD8D2] dark:border-white/[0.06] leading-relaxed">
                    {t.benefits.disclaimerText}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};

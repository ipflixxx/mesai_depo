import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, Info, ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { BenefitsEngine } from '../../benefits/BenefitsEngine';
import { SickPayReportType, SickPayTreatmentType } from '../../benefits/types';
import { COUNTRIES } from '../../country/CountryManager';
import { useMesai } from '../../context/MesaiContext';
import { formatTemplate } from '../../i18n';
import { formatCurrency } from '../../utils/calculations';
import { NumericInput, parseLocaleNumber } from '../NumericInput';

function getDefaultReportDates(): { start: string; end: string } {
  const now = new Date();
  const start = now.toISOString().slice(0, 10);
  const endDt = new Date(now.getTime() + 6 * 86_400_000);
  return { start, end: endDt.toISOString().slice(0, 10) };
}

const REPORT_TYPES: readonly SickPayReportType[] = [
  'illness',
  'work_accident',
  'occupational_disease',
  'maternity',
];

export const SickPayCalculatorView: React.FC = () => {
  const navigate = useNavigate();
  const { settings, country, countrySettings, language, t } = useMesai();

  const activeCountryDef = useMemo(
    () => COUNTRIES.find((c) => c.code === country) ?? COUNTRIES[COUNTRIES.length - 1],
    [country]
  );

  const defaultMonthlySalary = useMemo(() => {
    if (settings.monthlySalary > 0) return String(Math.round(settings.monthlySalary));
    if (country === 'TR') return '33030';
    if (country === 'GB') return '2800';
    return '3500';
  }, [settings.monthlySalary, country]);

  const defaultDates = useMemo(() => getDefaultReportDates(), []);
  const [startDate, setStartDate] = useState<string>(defaultDates.start);
  const [endDate, setEndDate] = useState<string>(defaultDates.end);
  const [reportType, setReportType] = useState<SickPayReportType>('illness');
  const [treatmentType, setTreatmentType] = useState<SickPayTreatmentType>('outpatient');

  // TR 12-month totals
  const [tr12mGross, setTr12mGross] = useState<string>(
    String(Math.round((parseLocaleNumber(defaultMonthlySalary) ?? 33030) * 12))
  );
  const [tr12mDays, setTr12mDays] = useState<string>('360');

  // Shared DE/GB/FR/NL monthly gross
  const [monthlyGross, setMonthlyGross] = useState<string>(defaultMonthlySalary);

  useEffect(() => {
    setMonthlyGross(defaultMonthlySalary);
    if (country === 'TR') {
      const base = parseLocaleNumber(defaultMonthlySalary) ?? 33030;
      setTr12mGross(String(Math.round(base * 12)));
    }
  }, [country, defaultMonthlySalary]);

  const result = useMemo(() => {
    return BenefitsEngine.calculateSickPay({
      country,
      currency: settings.currency,
      countrySettings,
      startDate,
      endDate,
      reportType,
      treatmentType,
      trLast12MonthsGrossTotal: Math.max(0, parseLocaleNumber(tr12mGross) ?? 0),
      trLast12MonthsPremiumDays: Math.max(0, Math.round(parseLocaleNumber(tr12mDays) ?? 0)),
      monthlyGrossSalary: Math.max(0, parseLocaleNumber(monthlyGross) ?? 0),
    });
  }, [
    country,
    settings.currency,
    countrySettings,
    startDate,
    endDate,
    reportType,
    treatmentType,
    tr12mGross,
    tr12mDays,
    monthlyGross,
  ]);

  const legislationPeriod = BenefitsEngine.getLegislationPeriod(country, 'sick_pay');
  const countrySupported = BenefitsEngine.isCountrySupported(country);

  const unsupportedMessage = useMemo(() => {
    if (result.unsupportedReason === 'out_of_legislation_period' && result.legislationPeriod) {
      return formatTemplate(t.benefits.outOfPeriodMsg, {
        date: startDate || '-',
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
  }, [result.unsupportedReason, result.legislationPeriod, startDate, t, activeCountryDef, country]);

  return (
    <div className="space-y-5 sm:space-y-6" data-testid="sick-pay-calculator-view">
      {/* Header with Back Arrow */}
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate('/hesaplama')}
          aria-label={t.benefits.backToCalculators}
          data-testid="sick-pay-back-btn"
          className="min-h-[44px] min-w-[44px] rounded-2xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] text-[#17221B] dark:text-[#F4F7F5] hover:bg-[#EEF2EF] dark:hover:bg-[#222925] active:scale-95 transition-all flex items-center justify-center shrink-0"
        >
          <ArrowLeft className="w-5 h-5 rtl:rotate-180" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-bold text-[#17221B] dark:text-[#F4F7F5] tracking-tight truncate">
              {t.benefits.sickPayTitle}
            </h1>
            <span className="rounded-lg bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-2 py-0.5 text-[11px] font-semibold text-[#17221B] dark:text-[#F4F7F5]">
              {activeCountryDef.flag} {t.countries.names[country]}
            </span>
          </div>
          <p className="text-xs text-[#77827B] dark:text-[#929B95] truncate">
            {t.benefits.sickPaySubtitle}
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
          data-testid="sick-pay-unsupported-banner"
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
          {/* Dates & Report Type */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.benefits.reportStartDateLabel}
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                data-testid="sick-pay-start-input"
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.benefits.reportEndDateLabel}
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                data-testid="sick-pay-end-input"
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.benefits.reportTypeLabel}
              </label>
              <select
                value={reportType}
                onChange={(e) => setReportType(e.target.value as SickPayReportType)}
                data-testid="sick-pay-type-select"
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 text-sm font-medium text-[#17221B] dark:text-[#F4F7F5]"
              >
                {REPORT_TYPES.map((rt) => (
                  <option key={rt} value={rt}>
                    {t.benefits.reportTypes[rt]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Country-Specific Inputs */}
          {country === 'TR' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                    {formatTemplate(t.benefits.trLast12MonthsGrossLabel, {
                      currency: settings.currency,
                    })}
                  </label>
                  <NumericInput
                    allowDecimal
                    value={tr12mGross}
                    onChange={setTr12mGross}
                    placeholder="396360"
                    data-testid="tr-12m-gross-input"
                    className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                    {t.benefits.trLast12MonthsDaysLabel}
                  </label>
                  <NumericInput
                    value={tr12mDays}
                    onChange={setTr12mDays}
                    placeholder="360"
                    data-testid="tr-12m-days-input"
                    className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.benefits.treatmentTypeLabel}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTreatmentType('outpatient')}
                    data-testid="tr-treatment-outpatient"
                    className={`min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
                      treatmentType === 'outpatient'
                        ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                        : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    }`}
                  >
                    {t.benefits.treatmentTypes.outpatient}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTreatmentType('inpatient')}
                    data-testid="tr-treatment-inpatient"
                    className={`min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
                      treatmentType === 'inpatient'
                        ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                        : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    }`}
                  >
                    {t.benefits.treatmentTypes.inpatient}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {formatTemplate(t.benefits.monthlyGrossLabel, { currency: settings.currency })}
              </label>
              <NumericInput
                allowDecimal
                value={monthlyGross}
                onChange={setMonthlyGross}
                data-testid="sick-pay-monthly-gross-input"
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
              />
            </div>
          )}

          {/* Out-of-period warning */}
          {!result.supported && result.unsupportedReason === 'out_of_legislation_period' && (
            <div
              data-testid="sick-pay-out-of-period-banner"
              className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-4 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">{t.benefits.unsupportedTitle}</p>
                <p className="leading-relaxed opacity-95">{unsupportedMessage}</p>
              </div>
            </div>
          )}

          {/* Validation / Ineligibility Banner */}
          {result.supported && !result.eligible && result.ineligibilityKeys.length > 0 && (
            <div
              data-testid="sick-pay-ineligible-banner"
              className="rounded-2xl bg-rose-500/10 border border-rose-500/25 p-4 flex items-start gap-3 text-xs text-rose-800 dark:text-rose-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">{t.benefits.notEligibleBadge}</p>
                {result.ineligibilityKeys.map((k) => (
                  <p key={k}>
                    •{' '}
                    {t.benefits.conditionLabels[k as keyof typeof t.benefits.conditionLabels] ?? k}
                  </p>
                ))}
              </div>
            </div>
          )}

          {/* Results Card */}
          {result.supported && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-4 py-2.5 text-xs text-[#77827B] dark:text-[#929B95]">
                <ShieldAlert className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
                <span>{t.benefits.estimateBadge}</span>
              </div>

              <div className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.estNetPayoutLabel}
                    </p>
                    <p
                      dir="ltr"
                      data-testid="sick-pay-net-payout"
                      className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#159B61] dark:text-[#39D98A] tabular-nums"
                    >
                      {formatCurrency(result.estimatedNetPayment, result.currency, 2, language)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.dailyGrossLabel}
                    </p>
                    <p
                      dir="ltr"
                      data-testid="sick-pay-daily-gross"
                      className="mt-1 font-display text-2xl font-extrabold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                    >
                      {formatCurrency(result.dailyGrossAllowance, result.currency, 2, language)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[#CFD8D2] dark:border-white/[0.06] text-xs">
                  <div>
                    <p className="text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.totalReportDaysLabel}
                    </p>
                    <p
                      data-testid="sick-pay-total-days"
                      className="font-mono font-bold text-[#17221B] dark:text-[#F4F7F5] mt-0.5 tabular-nums"
                    >
                      {result.totalReportDays} {t.common.daysUnit}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.waitingDaysLabel}
                    </p>
                    <p
                      data-testid="sick-pay-waiting-days"
                      className="font-mono font-bold text-[#17221B] dark:text-[#F4F7F5] mt-0.5 tabular-nums"
                    >
                      {result.waitingDays} {t.common.daysUnit}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.paidDaysLabel}
                    </p>
                    <p
                      data-testid="sick-pay-paid-days"
                      className="font-mono font-bold text-[#17221B] dark:text-[#F4F7F5] mt-0.5 tabular-nums"
                    >
                      {result.paidDays} {t.common.daysUnit}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.appliedRateLabel}
                    </p>
                    <p
                      dir="ltr"
                      className="font-mono font-bold text-[#17221B] dark:text-[#F4F7F5] mt-0.5 tabular-nums"
                    >
                      {result.appliedRatePercent}%
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-3 border-t border-[#CFD8D2] dark:border-white/[0.06] text-xs">
                  <div>
                    <p className="text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.totalGrossLabel}
                    </p>
                    <p
                      dir="ltr"
                      className="font-mono font-bold text-[#17221B] dark:text-[#F4F7F5] mt-0.5 tabular-nums"
                    >
                      {formatCurrency(result.totalGrossPayment, result.currency, 2, language)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#77827B] dark:text-[#929B95]">
                      {t.benefits.totalDeductionsLabel}
                    </p>
                    <p
                      dir="ltr"
                      className="font-mono font-bold text-[#17221B] dark:text-[#F4F7F5] mt-0.5 tabular-nums"
                    >
                      {formatCurrency(result.totalDeductions, result.currency, 2, language)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Notes & Legal Disclaimer */}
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
            </div>
          )}
        </section>
      )}
    </div>
  );
};

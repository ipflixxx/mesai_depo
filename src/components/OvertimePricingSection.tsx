import React, { useEffect, useState } from 'react';
import { Check, Info, Percent } from 'lucide-react';
import { useMesai } from '../context/MesaiContext';
import { formatTemplate } from '../i18n';
import {
  calculateHourlyRate,
  DEFAULT_OVERTIME_RATES,
  formatCurrency,
  normalizeOvertimeRates,
} from '../utils/calculations';
import { NumericInput, parseLocaleNumber } from './NumericInput';

export const OvertimePricingSection: React.FC = () => {
  const { settings, updateSettings, language, t } = useMesai();
  const initialRates = normalizeOvertimeRates(settings.overtimeRates ?? DEFAULT_OVERTIME_RATES);

  const [weekdayDraft, setWeekdayDraft] = useState(String(initialRates.weekday));
  const [saturdayDraft, setSaturdayDraft] = useState(String(initialRates.saturday));
  const [sundayDraft, setSundayDraft] = useState(String(initialRates.sunday));
  const [holidayDraft, setHolidayDraft] = useState(String(initialRates.holiday));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    const r = normalizeOvertimeRates(settings.overtimeRates ?? DEFAULT_OVERTIME_RATES);
    setWeekdayDraft(String(r.weekday));
    setSaturdayDraft(String(r.saturday));
    setSundayDraft(String(r.sunday));
    setHolidayDraft(String(r.holiday));
  }, [settings.overtimeRates]);

  const hourlyBase = calculateHourlyRate(settings);

  const renderRateRow = (
    id: string,
    testId: string,
    label: string,
    value: string,
    onChange: (v: string) => void
  ) => {
    const parsed = parseLocaleNumber(value);
    const valid = parsed !== null && parsed >= 0 && parsed <= 1000;
    const mult = valid ? Math.round((1 + parsed / 100) * 1000) / 1000 : 1;
    const previewHourly = hourlyBase * mult;

    return (
      <div className="rounded-2xl bg-[#EEF2EF]/80 dark:bg-[#222925]/70 border border-[#CFD8D2] dark:border-white/[0.07] p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-3">
          <label
            htmlFor={id}
            className="text-xs sm:text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]"
          >
            {label}
          </label>
          <div className="flex items-center gap-1.5 rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-3 py-1.5">
            <span className="text-xs font-bold text-[#77827B] dark:text-[#929B95]">%</span>
            <NumericInput
              id={id}
              data-testid={testId}
              allowDecimal
              value={value}
              onChange={(v) => {
                setErrorMsg(null);
                setSavedNotice(null);
                onChange(v);
              }}
              className="w-16 text-end bg-transparent font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5] focus:outline-none tabular-nums"
            />
          </div>
        </div>
        <p dir="ltr" className="text-[11px] font-mono text-[#77827B] dark:text-[#929B95] tabular-nums">
          {formatTemplate(t.overtimePricing.hourlyPreview, {
            base: formatCurrency(hourlyBase, settings.currency, 2, language),
            mult: Math.round(mult * 100) / 100,
            result: formatCurrency(previewHourly, settings.currency, 2, language),
          })}
        </p>
      </div>
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedNotice(null);

    const w = parseLocaleNumber(weekdayDraft);
    const sat = parseLocaleNumber(saturdayDraft);
    const sun = parseLocaleNumber(sundayDraft);
    const hol = parseLocaleNumber(holidayDraft);

    const isValid = (n: number | null): n is number =>
      n !== null && Number.isFinite(n) && n >= 0 && n <= 1000;

    if (!isValid(w) || !isValid(sat) || !isValid(sun) || !isValid(hol)) {
      setErrorMsg(t.overtimePricing.errInvalidRate);
      return;
    }

    await updateSettings({
      overtimeRates: {
        weekday: w,
        saturday: sat,
        sunday: sun,
        holiday: hol,
      },
    });
    setSavedNotice(t.overtimePricing.savedSuccess);
    setTimeout(() => setSavedNotice(null), 3000);
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div>
          <div className="flex items-center gap-2">
            <Percent className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
            <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
              {t.overtimePricing.title}
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#77827B] dark:text-[#929B95] leading-relaxed">
            {t.overtimePricing.desc}
          </p>
        </div>

        <div className="space-y-2.5">
          {renderRateRow(
            'ot-rate-weekday',
            'rate-input-weekday',
            t.overtimePricing.weekdayLabel,
            weekdayDraft,
            setWeekdayDraft
          )}
          {renderRateRow(
            'ot-rate-saturday',
            'rate-input-saturday',
            t.overtimePricing.saturdayLabel,
            saturdayDraft,
            setSaturdayDraft
          )}
          {renderRateRow(
            'ot-rate-sunday',
            'rate-input-sunday',
            t.overtimePricing.sundayLabel,
            sundayDraft,
            setSundayDraft
          )}
          {renderRateRow(
            'ot-rate-holiday',
            'rate-input-holiday',
            t.overtimePricing.holidayLabel,
            holidayDraft,
            setHolidayDraft
          )}
        </div>

        <div className="rounded-2xl bg-[#EEF2EF]/60 dark:bg-[#222925]/60 border border-[#CFD8D2] dark:border-white/[0.07] p-3.5 space-y-1.5 text-xs text-[#77827B] dark:text-[#929B95]">
          <p className="font-medium text-[#17221B] dark:text-[#F4F7F5]">
            {t.overtimePricing.formulaHint}
          </p>
          <p className="flex items-start gap-1.5 leading-relaxed">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#159B61] dark:text-[#39D98A]" />
            <span>{t.overtimePricing.historyNotice}</span>
          </p>
        </div>
      </section>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
        {errorMsg ? (
          <p className="text-xs font-medium text-red-600 dark:text-red-400">{errorMsg}</p>
        ) : savedNotice ? (
          <div className="flex items-center gap-2 text-xs font-medium text-[#159B61] dark:text-[#39D98A]">
            <Check className="w-4 h-4" />
            <span>{savedNotice}</span>
          </div>
        ) : (
          <span />
        )}
        <button
          type="submit"
          data-testid="save-overtime-rates-btn"
          className="min-h-[46px] px-6 rounded-2xl bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211] font-semibold text-sm transition-transform active:scale-[0.98] whitespace-nowrap"
        >
          {t.overtimePricing.saveBtn}
        </button>
      </div>
    </form>
  );
};

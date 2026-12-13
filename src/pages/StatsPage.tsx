import React, { useMemo, useState } from 'react';
import { BarChart3, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AdBannerSlot } from '../components/AdBannerSlot';
import { useMesai } from '../context/MesaiContext';
import { useResolvedDark } from '../hooks/useTheme';
import { formatTemplate } from '../i18n';
import {
  filterEntriesForActiveProfile,
  formatCurrency,
  formatDuration,
  formatLocalizedDate,
  formatMonthYear,
  formatRatePercentLabel,
  getTodayDateString,
  getWeekStartKey,
  summarizeEntries,
  summarizeOvertimeByRate,
} from '../utils/calculations';

type StatsPeriod = 'weekly' | 'monthly' | 'yearly';

function shiftDateStringDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y || 2026, (m || 1) - 1, (d || 1) + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export const StatsPage: React.FC = () => {
  const { settings, entries, openNewEntryModal, language, locale, t } = useMesai();
  const [period, setPeriod] = useState<StatsPeriod>('monthly');

  const todayStr = getTodayDateString();
  const [anchorDate, setAnchorDate] = useState<string>(todayStr);

  const [anchorYear, anchorMonthNum] = useMemo(() => {
    const parts = anchorDate.split('-').map(Number);
    const y = parts[0] || new Date().getFullYear();
    const m = parts[1] || new Date().getMonth() + 1;
    return [y, m] as const;
  }, [anchorDate]);

  const viewMonth = anchorMonthNum - 1;
  const selectedMonthPrefix = `${anchorYear}-${String(anchorMonthNum).padStart(2, '0')}`;
  const selectedWeekKey = useMemo(() => getWeekStartKey(anchorDate), [anchorDate]);

  const activeEntries = useMemo(
    () => filterEntriesForActiveProfile(entries, settings),
    [entries, settings]
  );

  const periodEntries = useMemo(() => {
    if (period === 'weekly') {
      return activeEntries.filter((e) => getWeekStartKey(e.date) === selectedWeekKey);
    }
    if (period === 'monthly') {
      return activeEntries.filter((e) => e.date.startsWith(selectedMonthPrefix));
    }
    return activeEntries.filter((e) => e.date.startsWith(String(anchorYear)));
  }, [activeEntries, period, selectedWeekKey, selectedMonthPrefix, anchorYear]);

  const summary = useMemo(
    () => summarizeEntries(periodEntries, { includePlanned: true }),
    [periodEntries]
  );

  const rateBreakdown = useMemo(() => {
    const buckets = summarizeOvertimeByRate(periodEntries, settings, todayStr, {
      includePlanned: true,
    });
    const byRate = new Map(buckets.map((b) => [b.ratePercent, b]));
    const customBuckets = buckets.filter(
      (b) => b.ratePercent !== 50 && b.ratePercent !== 75 && b.ratePercent !== 100
    );

    return {
      rate50Minutes: byRate.get(50)?.minutes ?? 0,
      rate50Earnings: byRate.get(50)?.earnings ?? 0,
      rate75Minutes: byRate.get(75)?.minutes ?? 0,
      rate75Earnings: byRate.get(75)?.earnings ?? 0,
      rate100Minutes: byRate.get(100)?.minutes ?? 0,
      rate100Earnings: byRate.get(100)?.earnings ?? 0,
      customBuckets,
    };
  }, [periodEntries, settings, todayStr]);

  const totalOvertimeEarnings = summary.overtimeEarnings + summary.weekendAndHolidayEarnings;

  const periodTitle = useMemo(() => {
    if (period === 'weekly') {
      const weekEnd = shiftDateStringDays(selectedWeekKey, 6);
      const [sy, sm, sd] = selectedWeekKey.split('-').map(Number);
      const [ey, em, ed] = weekEnd.split('-').map(Number);
      const fmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
      const startLabel = fmt.format(new Date(sy, sm - 1, sd));
      const endLabel = fmt.format(new Date(ey, em - 1, ed));
      return `${startLabel} – ${endLabel} ${ey}`;
    }
    if (period === 'monthly') {
      return formatMonthYear(anchorYear, viewMonth, language);
    }
    return String(anchorYear);
  }, [period, selectedWeekKey, anchorYear, viewMonth, language, locale]);

  const isCurrentPeriod = useMemo(() => {
    if (period === 'weekly') {
      return selectedWeekKey === getWeekStartKey(todayStr);
    }
    if (period === 'monthly') {
      return selectedMonthPrefix === todayStr.slice(0, 7);
    }
    return String(anchorYear) === todayStr.slice(0, 4);
  }, [period, selectedWeekKey, selectedMonthPrefix, anchorYear, todayStr]);

  const handlePrevPeriod = () => {
    if (period === 'weekly') {
      setAnchorDate((prev) => shiftDateStringDays(prev, -7));
      return;
    }
    if (period === 'monthly') {
      const dt = new Date(anchorYear, viewMonth - 1, 1);
      setAnchorDate(
        `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-01`
      );
      return;
    }
    setAnchorDate(`${anchorYear - 1}-${String(anchorMonthNum).padStart(2, '0')}-01`);
  };

  const handleNextPeriod = () => {
    if (period === 'weekly') {
      setAnchorDate((prev) => shiftDateStringDays(prev, 7));
      return;
    }
    if (period === 'monthly') {
      const dt = new Date(anchorYear, viewMonth + 1, 1);
      setAnchorDate(
        `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-01`
      );
      return;
    }
    setAnchorDate(`${anchorYear + 1}-${String(anchorMonthNum).padStart(2, '0')}-01`);
  };

  // Daily Work Hours & Daily Earnings chart data (grouped by day for selected period)
  const dailyChartData = useMemo(() => {
    const dayFormatter = new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
    });
    const map = new Map<
      string,
      { date: string; label: string; normalHours: number; overtimeHours: number; extraEarnings: number }
    >();

    for (const e of periodEntries) {
      if (e.workType === 'paid_leave' || e.workType === 'unpaid_leave') continue;
      let label = e.date.slice(5);
      const [y, m, d] = e.date.split('-').map(Number);
      if (y && m && d) {
        label = dayFormatter.format(new Date(y, m - 1, d));
      }
      const existing = map.get(e.date) ?? {
        date: e.date,
        label,
        normalHours: 0,
        overtimeHours: 0,
        extraEarnings: 0,
      };
      const effectiveOtMinutes =
        e.overtimeDurationMinutes > 0
          ? e.overtimeDurationMinutes
          : e.workType === 'normal'
          ? 0
          : e.calculatedDurationMinutes;
      const regularMin = Math.max(0, e.calculatedDurationMinutes - effectiveOtMinutes);
      existing.normalHours = Number((existing.normalHours + regularMin / 60).toFixed(2));
      existing.overtimeHours = Number(
        (existing.overtimeHours + effectiveOtMinutes / 60).toFixed(2)
      );
      existing.extraEarnings = Number((existing.extraEarnings + e.estimatedEarnings).toFixed(2));
      map.set(e.date, existing);
    }

    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [periodEntries, locale]);

  // Monthly Earnings Comparison across months that have entries in selected year
  const monthlyComparisonData = useMemo(() => {
    const monthFormatter = new Intl.DateTimeFormat(locale, { month: 'short' });
    const monthTotals = new Map<number, number>();
    const yearPrefix = `${anchorYear}-`;
    for (const e of activeEntries) {
      if (!e.date.startsWith(yearPrefix)) continue;
      if (e.workType === 'paid_leave') continue;
      const mIdx = Number(e.date.slice(5, 7)) - 1;
      monthTotals.set(mIdx, (monthTotals.get(mIdx) ?? 0) + e.estimatedEarnings);
    }

    return Array.from(monthTotals.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([mIdx, extra]) => ({
        month: monthFormatter.format(new Date(anchorYear, mIdx, 1)),
        sabitMaas: settings.monthlySalary,
        ekKazanc: Math.max(0, Number(extra.toFixed(2))),
      }));
  }, [activeEntries, anchorYear, settings.monthlySalary, locale]);

  const isDark = useResolvedDark(settings.themeMode);
  const accentColor = isDark ? '#39D98A' : '#159B61';
  const mutedBarColor = isDark ? '#35413A' : '#CBD5CE';
  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(23,34,27,0.09)';
  const tickColor = isDark ? '#929B95' : '#77827B';

  const hasData =
    periodEntries.length > 0 &&
    (summary.totalMinutes > 0 ||
      summary.overtimeMinutes > 0 ||
      summary.totalExtraEarnings !== 0 ||
      summary.leaveDays > 0);

  return (
    <div className="space-y-6">
      {/* Header & Period Switcher */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#17221B] dark:text-[#F4F7F5] tracking-tight">
            {t.stats.title}
          </h1>
          <p className="text-xs text-[#77827B] dark:text-[#929B95]">
            {t.stats.subtitle}
          </p>
        </div>

        <div className="flex flex-col xs:flex-row sm:items-center gap-2 sm:w-auto">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] sm:w-72">
            {(
              [
                { id: 'weekly', label: t.stats.weekly },
                { id: 'monthly', label: t.stats.monthly },
                { id: 'yearly', label: t.stats.yearly },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`stats-period-${tab.id}`}
                onClick={() => setPeriod(tab.id)}
                className={`min-h-[38px] rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                  period === tab.id
                    ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                    : 'text-[#77827B] dark:text-[#929B95] hover:text-[#17221B] dark:hover:text-[#F4F7F5]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-1 rounded-2xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-1">
            <button
              type="button"
              onClick={handlePrevPeriod}
              data-testid="stats-prev-period"
              aria-label={t.stats.prevPeriodAria}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#2A302D] dark:text-[#F5F3EE] hover:bg-[#EEF2EF] dark:hover:bg-[#222925] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setAnchorDate(todayStr)}
              data-testid="stats-period-label"
              className="min-h-[38px] px-2.5 text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5] whitespace-nowrap truncate"
              title={!isCurrentPeriod ? t.calendar.todayFull : undefined}
            >
              {periodTitle}
            </button>

            <button
              type="button"
              onClick={handleNextPeriod}
              data-testid="stats-next-period"
              aria-label={t.stats.nextPeriodAria}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#2A302D] dark:text-[#F5F3EE] hover:bg-[#EEF2EF] dark:hover:bg-[#222925] transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Empty State when no real records exist for period */}
      {!hasData ? (
        <section
          data-testid="stats-empty-state"
          className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] px-6 py-14 text-center"
        >
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] flex items-center justify-center mb-4 text-[#77827B] dark:text-[#929B95]">
            <BarChart3 className="w-6 h-6" />
          </div>
          <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
            {t.stats.emptyTitle}
          </h2>
          <p className="mt-1.5 text-xs text-[#77827B] dark:text-[#929B95] max-w-sm mx-auto leading-relaxed">
            {t.stats.emptyDesc}
          </p>
          <button
            type="button"
            onClick={() => openNewEntryModal(todayStr)}
            className="mt-5 min-h-[44px] px-5 rounded-2xl bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>{t.common.addOvertime}</span>
          </button>
        </section>
      ) : (
        <>
          {/* Detailed Metric Cards */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div
              data-testid="stats-total-work"
              className="rounded-2xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-5"
            >
              <p className="text-xs text-[#77827B] dark:text-[#929B95]">{t.stats.totalWork}</p>
              <p className="mt-2 font-mono text-xl font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums">
                {formatDuration(summary.totalMinutes, language)}
              </p>
            </div>

            <div
              data-testid="stats-overtime-hours"
              className="rounded-2xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-5"
            >
              <p className="text-xs text-[#77827B] dark:text-[#929B95]">{t.stats.overtimeHours}</p>
              <p className="mt-2 font-mono text-xl font-bold text-[#159B61] dark:text-[#39D98A] tabular-nums">
                {formatDuration(summary.overtimeMinutes, language)}
              </p>
            </div>

            <div
              data-testid="stats-overtime-earnings"
              className="rounded-2xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-5"
            >
              <p className="text-xs text-[#77827B] dark:text-[#929B95]">{t.stats.overtimeEarnings}</p>
              <p
                dir="ltr"
                className="mt-2 font-mono text-xl font-bold text-[#159B61] dark:text-[#39D98A] tabular-nums"
              >
                {formatCurrency(summary.overtimeEarnings, settings.currency, 0, language)}
              </p>
            </div>

            <div
              data-testid="stats-weekend-holiday"
              className="rounded-2xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-5"
            >
              <p className="text-xs text-[#77827B] dark:text-[#929B95]">{t.stats.weekendAndHoliday}</p>
              <p
                dir="ltr"
                className="mt-2 font-mono text-xl font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
              >
                {formatCurrency(summary.weekendAndHolidayEarnings, settings.currency, 0, language)}
              </p>
            </div>
          </section>

          {/* Secondary Metric Strip */}
          <section className="rounded-2xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-5 grid grid-cols-2 lg:grid-cols-4 gap-4 lg:divide-x divide-[#D7E0DA] dark:divide-white/[0.06]">
            <div data-testid="stats-worked-days">
              <p className="text-xs text-[#77827B] dark:text-[#929B95]">{t.stats.workedDays}</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums">
                {summary.workedDaysCount} {t.common.daysUnit}
              </p>
            </div>
            <div data-testid="stats-overtime-days" className="lg:ps-4">
              <p className="text-xs text-[#77827B] dark:text-[#929B95]">{t.stats.overtimeDays}</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#159B61] dark:text-[#39D98A] tabular-nums">
                {summary.overtimeDaysCount} {t.common.daysUnit}
              </p>
            </div>
            <div className="lg:ps-4">
              <p className="text-xs text-[#77827B] dark:text-[#929B95]">{t.stats.averageDailyWork}</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums">
                {formatDuration(summary.averageDailyMinutes, language)}
              </p>
            </div>
            <div className="lg:ps-4">
              <p className="text-xs text-[#77827B] dark:text-[#929B95]">{t.stats.longestWorkDay}</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums">
                {formatDuration(summary.longestDayMinutes, language)}
                {summary.longestDayDate && (
                  <span className="ms-2 text-xs font-sans font-normal text-[#77827B] dark:text-[#929B95]">
                    · {formatLocalizedDate(summary.longestDayDate, false, language)}
                  </span>
                )}
              </p>
            </div>
          </section>

          <AdBannerSlot slotId="stats" />

          {/* Overtime Rate Breakdown (%50 / %75 / %100) */}
          <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                {t.stats.rateBreakdownTitle}
              </h2>
              <p
                data-testid="stats-total-overtime-earnings"
                className="text-xs font-medium text-[#77827B] dark:text-[#929B95]"
              >
                {t.stats.totalOvertimeEarningsLabel}:{' '}
                <span
                  dir="ltr"
                  className="font-mono font-bold text-[#159B61] dark:text-[#39D98A] tabular-nums"
                >
                  {totalOvertimeEarnings > 0 ? '+' : ''}
                  {formatCurrency(totalOvertimeEarnings, settings.currency, 0, language)}
                </span>
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
              <div
                data-testid="stats-rate-50"
                className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] p-3.5"
              >
                <p className="text-xs font-medium text-[#D97706] dark:text-[#F59E0B]">
                  {t.stats.rate50Label}
                </p>
                <p
                  dir="ltr"
                  className="mt-1 font-mono text-lg font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                >
                  {formatCurrency(rateBreakdown.rate50Earnings, settings.currency, 0, language)}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-[#77827B] dark:text-[#929B95] tabular-nums">
                  {formatDuration(rateBreakdown.rate50Minutes, language)}
                </p>
              </div>

              <div
                data-testid="stats-rate-75"
                className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] p-3.5"
              >
                <p className="text-xs font-medium text-[#DB2777] dark:text-[#F472B6]">
                  {t.stats.rate75Label}
                </p>
                <p
                  dir="ltr"
                  className="mt-1 font-mono text-lg font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                >
                  {formatCurrency(rateBreakdown.rate75Earnings, settings.currency, 0, language)}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-[#77827B] dark:text-[#929B95] tabular-nums">
                  {formatDuration(rateBreakdown.rate75Minutes, language)}
                </p>
              </div>

              <div
                data-testid="stats-rate-100"
                className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] p-3.5"
              >
                <p className="text-xs font-medium text-[#7C3AED] dark:text-[#A78BFA]">
                  {t.stats.rate100Label}
                </p>
                <p
                  dir="ltr"
                  className="mt-1 font-mono text-lg font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                >
                  {formatCurrency(rateBreakdown.rate100Earnings, settings.currency, 0, language)}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-[#77827B] dark:text-[#929B95] tabular-nums">
                  {formatDuration(rateBreakdown.rate100Minutes, language)}
                </p>
              </div>
            </div>

            {rateBreakdown.customBuckets.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
                {rateBreakdown.customBuckets.map((bucket) => (
                  <div
                    key={bucket.ratePercent}
                    data-testid={`stats-rate-${bucket.ratePercent}`}
                    className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] p-3.5"
                  >
                    <p className="text-xs font-medium text-[#159B61] dark:text-[#39D98A]">
                      {formatTemplate(t.dashboard.recentSummaryRateRow, {
                        rate: formatRatePercentLabel(bucket.ratePercent, language),
                      })}
                    </p>
                    <p
                      dir="ltr"
                      className="mt-1 font-mono text-lg font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                    >
                      {formatCurrency(bucket.earnings, settings.currency, 0, language)}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#77827B] dark:text-[#929B95] tabular-nums">
                      {formatDuration(bucket.minutes, language)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Daily Work Hours */}
            <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                    {t.stats.dailyWorkHoursTitle}
                  </h2>
                  <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                    {t.stats.dailyWorkHoursDesc}
                  </p>
                </div>
              </div>

              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyChartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: tickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: tickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? '#191E1B' : '#FFFFFF',
                        borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#CBD5CF',
                        borderRadius: '14px',
                        fontSize: '12px',
                        color: isDark ? '#F4F7F5' : '#17221B',
                      }}
                      formatter={(value, name) => [
                        `${Number(value ?? 0)} ${t.common.hoursShort}`,
                        name === 'normalHours' ? t.stats.tooltipNormal : t.stats.tooltipOvertime,
                      ]}
                    />
                    <Bar dataKey="normalHours" stackId="a" fill={mutedBarColor} radius={[0, 0, 4, 4]} />
                    <Bar dataKey="overtimeHours" stackId="a" fill={accentColor} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Daily Extra Earnings */}
            <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6">
              <div className="mb-4">
                <h2 className="text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                  {t.stats.dailyExtraEarningsTitle}
                </h2>
                <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                  {t.stats.dailyExtraEarningsDesc}
                </p>
              </div>

              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={dailyChartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="mesaiEarnGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={accentColor} stopOpacity={0.32} />
                        <stop offset="95%" stopColor={accentColor} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: tickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: tickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? '#191E1B' : '#FFFFFF',
                        borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#CBD5CF',
                        borderRadius: '14px',
                        fontSize: '12px',
                        color: isDark ? '#F4F7F5' : '#17221B',
                      }}
                      formatter={(value) => [
                        formatCurrency(Number(value ?? 0), settings.currency, 0, language),
                        t.stats.tooltipExtraEarnings,
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey="extraEarnings"
                      stroke={accentColor}
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#mesaiEarnGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Monthly Earnings Comparison */}
          {monthlyComparisonData.length > 0 && (
            <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6">
              <div className="mb-4">
                <h2 className="text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                  {formatTemplate(t.stats.monthlyComparisonTitle, { year: anchorYear })}
                </h2>
                <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                  {t.stats.monthlyComparisonDesc}
                </p>
              </div>

              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyComparisonData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis
                      dataKey="month"
                      tick={{ fontSize: 11, fill: tickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: tickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? '#191E1B' : '#FFFFFF',
                        borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#CBD5CF',
                        borderRadius: '14px',
                        fontSize: '12px',
                        color: isDark ? '#F4F7F5' : '#17221B',
                      }}
                      formatter={(value, name) => [
                        formatCurrency(Number(value ?? 0), settings.currency, 0, language),
                        name === 'sabitMaas' ? t.stats.tooltipFixedSalary : t.stats.tooltipExtra,
                      ]}
                    />
                    <Bar dataKey="sabitMaas" stackId="m" fill={mutedBarColor} radius={[0, 0, 4, 4]} />
                    <Bar dataKey="ekKazanc" stackId="m" fill={accentColor} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};

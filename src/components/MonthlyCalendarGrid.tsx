import React, { useMemo, useState } from 'react';
import { CalendarClock, CalendarDays, ChevronLeft, ChevronRight, List, Moon, Plus, Trash2 } from 'lucide-react';
import { useMesai } from '../context/MesaiContext';
import { DayScheduleModal } from './DayScheduleModal';
import { AppLanguage, formatTemplate } from '../i18n';
import { CurrencyCode, WorkEntry } from '../types/mesai';
import {
  CURRENCY_CONFIG,
  formatCompactCurrency,
  formatCurrency,
  formatDuration,
  formatLocalizedDate,
  formatMonthYear,
  formatRatePercentLabel,
  getTodayDateString,
  getWorkTypeLabel,
  resolveEffectiveEntryRatePercent,
} from '../utils/calculations';
import { resolvePlannedScheduleForDate } from '../utils/workSchedule';

function formatCalendarMobileCurrency(
  amount: number,
  currency: CurrencyCode,
  lang: AppLanguage,
  locale: string,
  thousandSuffix: string
): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const symbol = CURRENCY_CONFIG[currency]?.symbol ?? '₺';
  const sign = safe > 0 ? '+' : safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  if (abs >= 10000) {
    const thousands = new Intl.NumberFormat(locale, {
      minimumFractionDigits: abs >= 100000 ? 0 : 1,
      maximumFractionDigits: abs >= 100000 ? 0 : 1,
    }).format(abs / 1000);
    return `${sign}${thousands}${thousandSuffix}${symbol}`;
  }
  return formatCompactCurrency(safe, currency, lang);
}

function formatCompactHours(
  totalMinutes: number,
  locale: string,
  minSuffix: string,
  hourSuffix: string
): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  if (safe === 0) return '';
  if (safe < 60) return `${safe}${minSuffix}`;
  const hours = safe / 60;
  if (Number.isInteger(hours)) return `${hours}${hourSuffix}`;
  return `${new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(hours)}${hourSuffix}`;
}

function resolveEntryRatePercent(
  entry: WorkEntry,
  overtimeMultiplier: number,
  weekendMultiplier: number
): number | null {
  return resolveEffectiveEntryRatePercent(entry, {
    overtimeMultiplier,
    weekendMultiplier,
  });
}

type EntryTone = 'normal' | 'rate50' | 'rate75' | 'rate100' | 'leave';

function getEntryTypeSummary(
  entry: WorkEntry,
  overtimeMultiplier: number,
  weekendMultiplier: number,
  lang: AppLanguage
): { label: string; tone: EntryTone } {
  const typeLabel = getWorkTypeLabel(entry.workType, lang);
  if (entry.workType === 'paid_leave' || entry.workType === 'unpaid_leave') {
    return { label: typeLabel, tone: 'leave' };
  }
  const ratePercent = resolveEntryRatePercent(entry, overtimeMultiplier, weekendMultiplier);
  if (ratePercent === null) {
    return { label: typeLabel, tone: 'normal' };
  }
  const pct = formatRatePercentLabel(ratePercent, lang);
  const tone: EntryTone =
    ratePercent >= 100
      ? 'rate100'
      : ratePercent >= 75
      ? 'rate75'
      : 'rate50';
  return { label: `${typeLabel} · ${pct}`, tone };
}

function getToneTextClass(tone: EntryTone): string {
  if (tone === 'rate50') return 'text-[#D97706] dark:text-[#F59E0B]';
  if (tone === 'rate75') return 'text-[#DB2777] dark:text-[#F472B6]';
  if (tone === 'rate100') return 'text-[#7C3AED] dark:text-[#A78BFA]';
  if (tone === 'leave') return 'text-[#2563EB] dark:text-[#60A5FA]';
  return 'text-[#159B61] dark:text-[#39D98A]';
}

function getToneDotClass(tone: EntryTone): string {
  if (tone === 'rate50') return 'bg-[#D97706] dark:bg-[#F59E0B]';
  if (tone === 'rate75') return 'bg-[#DB2777] dark:bg-[#F472B6]';
  if (tone === 'rate100') return 'bg-[#7C3AED] dark:bg-[#A78BFA]';
  if (tone === 'leave') return 'bg-[#2563EB] dark:bg-[#60A5FA]';
  return 'bg-[#159B61] dark:bg-[#39D98A]';
}

interface MonthlyCalendarGridProps {
  viewYear: number;
  viewMonth: number; // 0-indexed
  selectedDate: string;
  entries: WorkEntry[];
  onSelectDate: (dateStr: string) => void;
  onSelectedDayClick?: (dateStr: string) => void;
  onEditEntry?: (entry: WorkEntry) => void;
  onDeleteEntry?: (entry: WorkEntry) => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onJumpToday: () => void;
  showEarningsInCells?: boolean;
  showHoursInCells?: boolean;
  currency?: CurrencyCode;
  overtimeMultiplier?: number;
  weekendMultiplier?: number;
}

export const MonthlyCalendarGrid: React.FC<MonthlyCalendarGridProps> = ({
  viewYear,
  viewMonth,
  selectedDate,
  entries,
  onSelectDate,
  onSelectedDayClick,
  onEditEntry,
  onDeleteEntry,
  onPrevMonth,
  onNextMonth,
  onJumpToday,
  showEarningsInCells = false,
  showHoursInCells = false,
  currency = 'TRY',
  overtimeMultiplier = 1.5,
  weekendMultiplier = 2.0,
}) => {
  const { settings, language, locale, t } = useMesai();
  const [displayMode, setDisplayMode] = useState<'calendar' | 'list'>('calendar');
  const [isDayPlanModalOpen, setIsDayPlanModalOpen] = useState(false);
  const todayStr = getTodayDateString();
  const hasCellDetailText = showEarningsInCells || showHoursInCells;
  const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;

  const entriesByDate = useMemo(() => {
    const map = new Map<string, WorkEntry[]>();
    for (const entry of entries) {
      const list = map.get(entry.date) ?? [];
      list.push(entry);
      map.set(entry.date, list);
    }
    return map;
  }, [entries]);

  const monthEntriesSorted = useMemo(
    () =>
      entries
        .filter((e) => e.date.startsWith(monthPrefix))
        .sort((a, b) => {
          if (a.date !== b.date) return b.date.localeCompare(a.date);
          return b.startTime.localeCompare(a.startTime);
        }),
    [entries, monthPrefix]
  );

  const selectedDayEntries = useMemo(
    () => entriesByDate.get(selectedDate) ?? [],
    [entriesByDate, selectedDate]
  );

  const selectedDayPlan = useMemo(
    () => resolvePlannedScheduleForDate(selectedDate, settings),
    [selectedDate, settings]
  );

  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
    const totalDays = new Date(viewYear, viewMonth + 1, 0).getDate();
    const startOffset = (firstDayOfMonth.getDay() + 6) % 7;

    const cells: Array<{ dateStr: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ dateStr: null, dayNum: null });
    }
    for (let d = 1; d <= totalDays; d++) {
      const dateStr = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ dateStr, dayNum: d });
    }
    return cells;
  }, [viewYear, viewMonth]);

  return (
    <section
      aria-label={t.calendar.ariaLabel}
      className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] px-2 min-[390px]:px-2.5 py-3 sm:p-6"
    >
      {/* Month, View Switcher & Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5 sm:mb-5 px-0.5 sm:px-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-[15px] min-[360px]:text-base sm:text-lg font-bold text-[#2A302D] dark:text-[#F5F3EE] truncate">
            {formatMonthYear(viewYear, viewMonth, language)}
          </h2>
        </div>

        <div className="flex items-center gap-1 min-[360px]:gap-1.5 shrink-0 ms-auto">
          {/* Takvim / Liste Görünümü */}
          <div
            role="group"
            aria-label={t.calendar.viewModeAria}
            className="flex items-center p-0.5 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07]"
          >
            <button
              type="button"
              onClick={() => setDisplayMode('calendar')}
              aria-label={t.calendar.calendarViewAria}
              aria-pressed={displayMode === 'calendar'}
              className={`min-h-[34px] px-2 min-[360px]:px-2.5 rounded-[10px] flex items-center gap-1 text-xs font-medium transition-colors whitespace-nowrap ${
                displayMode === 'calendar'
                  ? 'bg-[#FFFFFF] dark:bg-[#191E1B] text-[#17221B] dark:text-[#F4F7F5] border border-[#CFD8D2] dark:border-white/[0.08]'
                  : 'text-[#77827B] dark:text-[#929B95]'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{t.calendar.calendarTab}</span>
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('list')}
              aria-label={t.calendar.listViewAria}
              aria-pressed={displayMode === 'list'}
              className={`min-h-[34px] px-2 min-[360px]:px-2.5 rounded-[10px] flex items-center gap-1 text-xs font-medium transition-colors whitespace-nowrap ${
                displayMode === 'list'
                  ? 'bg-[#FFFFFF] dark:bg-[#191E1B] text-[#17221B] dark:text-[#F4F7F5] border border-[#CFD8D2] dark:border-white/[0.08]'
                  : 'text-[#77827B] dark:text-[#929B95]'
              }`}
            >
              <List className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{t.calendar.listTab}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onJumpToday}
            className="min-h-[36px] sm:min-h-[38px] px-2 min-[360px]:px-2.5 sm:px-3 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[11px] min-[360px]:text-xs font-medium text-[#17221B] dark:text-[#F4F7F5] hover:opacity-85 transition-opacity whitespace-nowrap"
          >
            <span className="sm:hidden">{t.calendar.todayShort}</span>
            <span className="hidden sm:inline">{t.calendar.todayFull}</span>
          </button>
          <button
            type="button"
            onClick={onPrevMonth}
            aria-label={t.calendar.prevMonthAria}
            className="min-h-[36px] min-w-[34px] sm:min-h-[38px] sm:min-w-[38px] flex items-center justify-center rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5] hover:opacity-85 transition-opacity"
          >
            <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
          </button>
          <button
            type="button"
            onClick={onNextMonth}
            aria-label={t.calendar.nextMonthAria}
            className="min-h-[36px] min-w-[34px] sm:min-h-[38px] sm:min-w-[38px] flex items-center justify-center rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5] hover:opacity-85 transition-opacity"
          >
            <ChevronRight className="w-4 h-4 rtl:rotate-180" />
          </button>
        </div>
      </div>

      {displayMode === 'calendar' ? (
        <>
          {/* Weekday Headers (Monday start, exact alignment with day cells) */}
          <div className="grid grid-cols-7 gap-x-1 min-[390px]:gap-x-1.5 sm:gap-x-3 mb-1.5 sm:mb-2.5">
            {t.calendar.weekdays.map((day, i) => (
              <div
                key={`${day}-${i}`}
                className={`min-w-0 text-center text-[11px] min-[390px]:text-xs font-semibold py-1 ${
                  i >= 5
                    ? 'text-[#77827B]/80 dark:text-[#929B95]/75'
                    : 'text-[#77827B] dark:text-[#929B95]'
                }`}
              >
                {day}
              </div>
            ))}
          </div>

          {/* Day Cells (balanced mobile proportions & crisp readability across viewports) */}
          <div className="grid grid-cols-7 auto-rows-fr gap-x-1 gap-y-1.5 min-[390px]:gap-x-1.5 min-[390px]:gap-y-1.5 sm:gap-3">
            {calendarDays.map((cell, idx) => {
              if (!cell.dateStr || !cell.dayNum) {
                return (
                  <div
                    key={`empty-${idx}`}
                    aria-hidden="true"
                    className={
                      hasCellDetailText
                        ? 'min-w-0 min-h-[2.45rem] min-[390px]:min-h-[2.625rem] sm:min-h-[5rem]'
                        : 'min-w-0 min-h-[2.375rem] min-[390px]:min-h-[2.5rem] sm:min-h-[3.875rem]'
                    }
                  />
                );
              }

              const dayEntries = entriesByDate.get(cell.dateStr) ?? [];
              let normalMinutes = 0;
              let rate50Minutes = 0;
              let rate75Minutes = 0;
              let rate100Minutes = 0;
              let otherOvertimeMinutes = 0;
              let hasLeave = false;

              for (const e of dayEntries) {
                if (e.workType === 'paid_leave' || e.workType === 'unpaid_leave') {
                  hasLeave = true;
                  continue;
                }

                const ratePercent = resolveEntryRatePercent(
                  e,
                  overtimeMultiplier,
                  weekendMultiplier
                );

                if (e.workType === 'normal') {
                  const regularMin = Math.max(
                    0,
                    e.calculatedDurationMinutes - e.overtimeDurationMinutes
                  );
                  normalMinutes += regularMin;
                  if (e.overtimeDurationMinutes > 0) {
                    if (ratePercent === 100) {
                      rate100Minutes += e.overtimeDurationMinutes;
                    } else if (ratePercent === 75) {
                      rate75Minutes += e.overtimeDurationMinutes;
                    } else if (ratePercent === 50 || ratePercent === null) {
                      rate50Minutes += e.overtimeDurationMinutes;
                    } else {
                      otherOvertimeMinutes += e.overtimeDurationMinutes;
                    }
                  }
                } else if (ratePercent === 100) {
                  rate100Minutes += e.calculatedDurationMinutes;
                } else if (ratePercent === 75) {
                  rate75Minutes += e.calculatedDurationMinutes;
                } else if (ratePercent === 50) {
                  rate50Minutes += e.calculatedDurationMinutes;
                } else if (ratePercent !== null) {
                  otherOvertimeMinutes += e.calculatedDurationMinutes;
                } else {
                  normalMinutes += e.calculatedDurationMinutes;
                }
              }

              const hasNormal = normalMinutes > 0;
              const hasRate50 = rate50Minutes > 0;
              const hasRate75 = rate75Minutes > 0;
              const hasRate100 = rate100Minutes > 0;
              const hasOtherOt = otherOvertimeMinutes > 0;

              const dayEarnings = dayEntries.reduce((sum, e) => sum + e.estimatedEarnings, 0);
              const dayCurrency = dayEntries.find((e) => e.currency)?.currency ?? currency;

              const isSelected = selectedDate === cell.dateStr;
              const isToday = todayStr === cell.dateStr;
              const entryCount = dayEntries.length;

              const handleCellClick = () => {
                if (isSelected && onSelectedDayClick) {
                  onSelectedDayClick(cell.dateStr!);
                } else {
                  onSelectDate(cell.dateStr!);
                }
              };

              const cellToneSurface = hasRate100
                ? 'bg-[#7C3AED]/[0.07] dark:bg-[#A78BFA]/[0.09] border-[#7C3AED]/25 dark:border-[#A78BFA]/25'
                : hasRate75
                ? 'bg-[#DB2777]/[0.07] dark:bg-[#F472B6]/[0.09] border-[#DB2777]/25 dark:border-[#F472B6]/25'
                : hasRate50 || hasOtherOt
                ? 'bg-[#D97706]/[0.07] dark:bg-[#F59E0B]/[0.09] border-[#D97706]/25 dark:border-[#F59E0B]/25'
                : hasNormal
                ? 'bg-[#159B61]/[0.07] dark:bg-[#39D98A]/[0.09] border-[#159B61]/25 dark:border-[#39D98A]/25'
                : hasLeave
                ? 'bg-[#2563EB]/[0.07] dark:bg-[#60A5FA]/[0.09] border-[#2563EB]/25 dark:border-[#60A5FA]/25'
                : 'bg-[#EEF2EF]/80 dark:bg-[#222925]/60 border-[#C9D3CD] dark:border-white/[0.08]';

              const cellDateLabel = `${cell.dayNum} ${formatMonthYear(viewYear, viewMonth, language)}`;
              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  onClick={handleCellClick}
                  data-calendar-cell={cell.dateStr}
                  aria-label={
                    entryCount > 0
                      ? formatTemplate(t.calendar.cellAriaWithEntries, {
                          date: cellDateLabel,
                          count: entryCount,
                        })
                      : cellDateLabel
                  }
                  aria-pressed={isSelected}
                  className={`${
                    hasCellDetailText
                      ? 'min-h-[2.45rem] min-[390px]:min-h-[2.625rem] sm:min-h-[5rem] px-1 py-1 min-[390px]:px-1 sm:p-2 justify-between'
                      : 'min-h-[2.375rem] min-[390px]:min-h-[2.5rem] sm:min-h-[3.875rem] px-1 py-1 sm:p-2 justify-center gap-0.5'
                  } w-full min-w-0 rounded-xl sm:rounded-2xl flex flex-col items-stretch relative transition-colors overflow-hidden ${
                    isSelected
                      ? 'bg-[#159B61]/12 dark:bg-[#39D98A]/14 ring-2 ring-[#159B61] dark:ring-[#39D98A] text-[#17221B] dark:text-[#F4F7F5]'
                      : isToday
                      ? 'bg-[#EEF2EF] dark:bg-[#222925] ring-1 ring-[#159B61]/70 dark:ring-[#39D98A]/60 text-[#17221B] dark:text-[#F4F7F5]'
                      : entryCount > 0
                      ? `border ${cellToneSurface} hover:opacity-90 text-[#17221B] dark:text-[#F4F7F5]`
                      : 'border border-[#DFE6E1] dark:border-white/[0.05] hover:bg-[#EEF2EF]/70 dark:hover:bg-[#222925]/60 text-[#17221B] dark:text-[#F4F7F5]'
                  }`}
                >
                  {/* Top Day Header (flex layout prevents overlap between day number and ×N indicator) */}
                  <div className="w-full flex items-center justify-between gap-0.5 leading-none px-0.5">
                    <span
                      data-cell-day-num
                      className={`font-sans sm:font-mono text-[12.5px] min-[390px]:text-[13.5px] sm:text-[15px] font-bold tabular-nums leading-none ${
                        isToday && !isSelected ? 'text-[#159B61] dark:text-[#39D98A]' : ''
                      }`}
                    >
                      {cell.dayNum}
                    </span>
                    {entryCount > 1 ? (
                      <span
                        data-cell-multi-badge
                        dir="ltr"
                        className="font-sans text-[9px] min-[390px]:text-[9.5px] sm:text-[10px] leading-none font-bold text-[#77827B] dark:text-[#929B95] tabular-nums shrink-0"
                      >
                        ×{entryCount}
                      </span>
                    ) : settings.dayScheduleOverrides?.[cell.dateStr] ? (
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full bg-[#7C3AED] dark:bg-[#A78BFA] shrink-0"
                      />
                    ) : null}
                  </div>

                  {showEarningsInCells ? (
                    <div
                      data-cell-metric
                      className={`w-full text-center leading-none flex items-center justify-center mt-0.5 min-h-[0.95rem] sm:mt-1.5 sm:min-h-[1.375rem] ${
                        entryCount > 0
                          ? 'pt-0.5 sm:pt-1 border-t border-black/[0.06] dark:border-white/[0.08]'
                          : ''
                      }`}
                    >
                      {entryCount === 0 ? (
                        <span className="block h-2 sm:h-2.5" />
                      ) : dayEarnings !== 0 ? (
                        <span
                          dir="ltr"
                          className={`block w-full font-sans sm:font-mono text-[9px] min-[390px]:text-[9.5px] sm:text-xs font-bold tracking-[-0.03em] sm:tracking-tight tabular-nums whitespace-nowrap ${
                            dayEarnings > 0
                              ? 'text-[#159B61] dark:text-[#39D98A]'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          <span className="sm:hidden">
                            {formatCalendarMobileCurrency(
                              dayEarnings,
                              dayCurrency,
                              language,
                              locale,
                              t.common.thousandSuffix
                            )}
                          </span>
                          <span className="hidden sm:inline">
                            {formatCompactCurrency(dayEarnings, dayCurrency, language)}
                          </span>
                        </span>
                      ) : (
                        <span className="block font-sans text-[9px] min-[390px]:text-[9.5px] sm:text-[11px] text-[#77827B] dark:text-[#929B95] whitespace-nowrap">
                          {hasLeave ? t.common.leave : t.common.normal}
                        </span>
                      )}
                    </div>
                  ) : showHoursInCells ? (
                    <div
                      data-cell-metric
                      className={`w-full text-center leading-tight flex flex-col items-center justify-center gap-[1.5px] sm:gap-[2px] mt-0.5 min-h-[0.95rem] sm:mt-1.5 sm:min-h-[1.375rem] ${
                        entryCount > 0
                          ? 'pt-0.5 sm:pt-1 border-t border-black/[0.06] dark:border-white/[0.08]'
                          : ''
                      }`}
                    >
                      {entryCount === 0 ? (
                        <span className="block h-2 sm:h-2.5" />
                      ) : hasRate50 || hasRate75 || hasRate100 || hasOtherOt ? (
                        <>
                          {hasRate50 && (
                            <span
                              title={t.calendar.rate50Title}
                              dir="ltr"
                              className="block w-full font-sans sm:font-mono text-[9.5px] min-[390px]:text-[10.5px] sm:text-xs font-bold tracking-[-0.02em] sm:tracking-tight text-[#D97706] dark:text-[#F59E0B] tabular-nums leading-none whitespace-nowrap"
                            >
                              {formatCompactHours(
                                rate50Minutes,
                                locale,
                                t.common.minutesCompact,
                                t.common.hoursCompact
                              )}
                            </span>
                          )}
                          {hasRate75 && (
                            <span
                              title={t.calendar.rate75Title}
                              dir="ltr"
                              className="block w-full font-sans sm:font-mono text-[9.5px] min-[390px]:text-[10.5px] sm:text-xs font-bold tracking-[-0.02em] sm:tracking-tight text-[#DB2777] dark:text-[#F472B6] tabular-nums leading-none whitespace-nowrap"
                            >
                              {formatCompactHours(
                                rate75Minutes,
                                locale,
                                t.common.minutesCompact,
                                t.common.hoursCompact
                              )}
                            </span>
                          )}
                          {hasRate100 && (
                            <span
                              title={t.calendar.rate100Title}
                              dir="ltr"
                              className="block w-full font-sans sm:font-mono text-[9.5px] min-[390px]:text-[10.5px] sm:text-xs font-bold tracking-[-0.02em] sm:tracking-tight text-[#7C3AED] dark:text-[#A78BFA] tabular-nums leading-none whitespace-nowrap"
                            >
                              {formatCompactHours(
                                rate100Minutes,
                                locale,
                                t.common.minutesCompact,
                                t.common.hoursCompact
                              )}
                            </span>
                          )}
                          {hasOtherOt && (
                            <span
                              dir="ltr"
                              className="block w-full font-sans sm:font-mono text-[9px] min-[390px]:text-[10px] sm:text-xs font-bold tracking-[-0.02em] sm:tracking-tight text-[#D97706] dark:text-[#F59E0B] tabular-nums leading-none whitespace-nowrap"
                            >
                              {formatCompactHours(
                                otherOvertimeMinutes,
                                locale,
                                t.common.minutesCompact,
                                t.common.hoursCompact
                              )}
                            </span>
                          )}
                        </>
                      ) : hasNormal ? (
                        <span
                          dir="ltr"
                          className="block w-full font-sans sm:font-mono text-[9.5px] min-[390px]:text-[10.5px] sm:text-xs font-bold tracking-[-0.02em] sm:tracking-tight text-[#159B61] dark:text-[#39D98A] tabular-nums leading-none whitespace-nowrap"
                        >
                          {formatCompactHours(
                            normalMinutes,
                            locale,
                            t.common.minutesCompact,
                            t.common.hoursCompact
                          )}
                        </span>
                      ) : hasLeave ? (
                        <span className="block font-sans text-[9.5px] min-[390px]:text-[10px] sm:text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] leading-none whitespace-nowrap">
                          {t.common.leave}
                        </span>
                      ) : (
                        <span className="block h-2 sm:h-2.5" />
                      )}
                    </div>
                  ) : (
                    <div className="h-1.5 flex items-center justify-center gap-0.5 mt-1">
                      {hasNormal && (
                        <span className="h-1.5 w-1.5 sm:w-2.5 rounded-full bg-[#159B61] dark:bg-[#39D98A]" />
                      )}
                      {(hasRate50 || hasOtherOt) && (
                        <span className="h-1.5 w-1.5 sm:w-2.5 rounded-full bg-[#D97706] dark:bg-[#F59E0B]" />
                      )}
                      {hasRate75 && (
                        <span className="h-1.5 w-1.5 sm:w-2.5 rounded-full bg-[#DB2777] dark:bg-[#F472B6]" />
                      )}
                      {hasRate100 && (
                        <span className="h-1.5 w-1.5 sm:w-2.5 rounded-full bg-[#7C3AED] dark:bg-[#A78BFA]" />
                      )}
                      {hasLeave && (
                        <span className="h-1.5 w-1.5 sm:w-2.5 rounded-full bg-[#2563EB] dark:bg-[#60A5FA]" />
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Color Legend (aligned across mobile & desktop, includes %75) */}
          <div
            data-calendar-legend
            className="mt-4 pt-3 border-t border-[#D7E0DA] dark:border-white/[0.06] grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-x-3 gap-y-2 sm:gap-x-5 text-[11px] text-[#77827B] dark:text-[#929B95]"
          >
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <span className="h-2 w-2 rounded-full shrink-0 bg-[#159B61] dark:bg-[#39D98A]" />
              <span className="truncate">{t.calendar.legendNormal}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <span className="h-2 w-2 rounded-full shrink-0 bg-[#D97706] dark:bg-[#F59E0B]" />
              <span className="truncate">{t.calendar.legend50}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <span className="h-2 w-2 rounded-full shrink-0 bg-[#DB2777] dark:bg-[#F472B6]" />
              <span className="truncate">{t.calendar.legend75}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <span className="h-2 w-2 rounded-full shrink-0 bg-[#7C3AED] dark:bg-[#A78BFA]" />
              <span className="truncate">{t.calendar.legend100}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <span className="h-2 w-2 rounded-full shrink-0 bg-[#2563EB] dark:bg-[#60A5FA]" />
              <span className="truncate">{t.calendar.legendLeave}</span>
            </span>
          </div>

          {/* Compact Selected Day Strip (mobile & desktop friendly, includes active day plan & modal trigger) */}
          <div className="mt-3 pt-3 border-t border-[#D7E0DA] dark:border-white/[0.06] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-[#2A302D] dark:text-[#F5F3EE] truncate">
                    {formatLocalizedDate(selectedDate, false, language)}
                  </span>
                  {selectedDayPlan.isOverride && (
                    <span className="rounded-md bg-[#7C3AED]/12 dark:bg-[#A78BFA]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#7C3AED] dark:text-[#A78BFA] shrink-0">
                      {t.workSchedule.calendarOverrideBadge}
                    </span>
                  )}
                </div>
                <div
                  data-testid="selected-day-plan-summary"
                  className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#77827B] dark:text-[#929B95]"
                >
                  <span className="font-medium text-[#17221B] dark:text-[#F4F7F5]">
                    {selectedDayPlan.kind === 'leave'
                      ? t.workSchedule.calendarKindLeave
                      : selectedDayPlan.kind === 'holiday'
                      ? t.workSchedule.calendarKindHoliday
                      : selectedDayPlan.kind === 'off'
                      ? t.workSchedule.calendarNoPlan
                      : selectedDayPlan.label || t.workSchedule.modeFixed}
                  </span>
                  {selectedDayPlan.isWorkday && (
                    <span dir="ltr" className="font-mono text-[11px]">
                      · {selectedDayPlan.startTime}–{selectedDayPlan.endTime}
                    </span>
                  )}
                  {selectedDayPlan.isWorkday && selectedDayPlan.isOvernight && (
                    <span className="inline-flex items-center gap-0.5 rounded-md bg-[#7C3AED]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#7C3AED] dark:text-[#A78BFA]">
                      <Moon className="w-2.5 h-2.5" />
                      <span>{t.workSchedule.overnightBadge}</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="open-day-plan-btn"
                  onClick={() => setIsDayPlanModalOpen(true)}
                  className="min-h-[34px] px-2.5 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.08] text-[#17221B] dark:text-[#F4F7F5] text-xs font-semibold inline-flex items-center gap-1 hover:opacity-85 transition-opacity whitespace-nowrap"
                >
                  <CalendarClock className="w-3.5 h-3.5 text-[#159B61] dark:text-[#39D98A]" />
                  <span>{t.workSchedule.calendarPlanBtn}</span>
                </button>
                {onSelectedDayClick && (
                  <button
                    type="button"
                    onClick={() => onSelectedDayClick(selectedDate)}
                    className="min-h-[34px] px-3 rounded-xl bg-[#159B61]/10 dark:bg-[#39D98A]/12 text-[#159B61] dark:text-[#39D98A] text-xs font-semibold inline-flex items-center gap-1 hover:opacity-85 transition-opacity whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.common.addOvertime}</span>
                  </button>
                )}
              </div>
            </div>

              {selectedDayEntries.length > 0 && (
                <div className="divide-y divide-[#D7E0DA] dark:divide-white/[0.06]">
                  {selectedDayEntries.map((entry) => {
                    const info = getEntryTypeSummary(
                      entry,
                      overtimeMultiplier,
                      weekendMultiplier,
                      language
                    );
                    const isLeaveEntry =
                      entry.workType === 'paid_leave' || entry.workType === 'unpaid_leave';
                    const dateLabel = formatLocalizedDate(entry.date, false, language);
                    return (
                      <div
                        key={entry.id}
                        className="py-1.5 flex items-center justify-between gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => onEditEntry?.(entry)}
                          disabled={!onEditEntry}
                          className="flex-1 min-w-0 py-1 flex items-center justify-between gap-2.5 text-start hover:opacity-80 transition-opacity disabled:cursor-default"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${getToneDotClass(
                                info.tone
                              )}`}
                            />
                            <span className="text-xs font-medium text-[#17221B] dark:text-[#F4F7F5] truncate">
                              {info.label}
                            </span>
                            {(entry.source === 'auto_overtime' || entry.source === 'auto_leave') && (
                              <span className="shrink-0 rounded-md bg-[#159B61]/12 dark:bg-[#39D98A]/14 px-1.5 py-0.5 text-[10px] font-semibold text-[#159B61] dark:text-[#39D98A]">
                                {t.entryModal.autoBadge}
                              </span>
                            )}
                            {entry.notes && (
                              <span className="text-[11px] text-[#77827B] dark:text-[#929B95] truncate">
                                · {entry.notes}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0 font-mono text-xs tabular-nums">
                            {!isLeaveEntry && (
                              <span className="text-[#77827B] dark:text-[#929B95]">
                                {formatDuration(entry.calculatedDurationMinutes, language)}
                              </span>
                            )}
                            {entry.estimatedEarnings !== 0 && (
                              <span
                                dir="ltr"
                                className={`font-semibold ${getToneTextClass(info.tone)}`}
                              >
                                {entry.estimatedEarnings > 0 ? '+' : ''}
                                {formatCurrency(
                                  entry.estimatedEarnings,
                                  entry.currency ?? currency,
                                  0,
                                  language
                                )}
                              </span>
                            )}
                          </div>
                        </button>
                        {onDeleteEntry && (
                          <button
                            type="button"
                            onClick={() => onDeleteEntry(entry)}
                            aria-label={formatTemplate(t.calendar.deleteEntryAria, {
                              date: dateLabel,
                            })}
                            title={t.calendar.deleteEntryTitle}
                            className="min-h-[34px] min-w-[34px] shrink-0 flex items-center justify-center rounded-xl text-red-600/80 dark:text-red-400/80 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 active:scale-95 transition-all"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
        </>
      ) : (
        /* Akıllı Mobil & Masaüstü Liste / Tablo Görünümü (Yatay kaydırma yok) */
        <div>
          {monthEntriesSorted.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                {t.calendar.emptyMonth}
              </p>
              {onSelectedDayClick && (
                <button
                  type="button"
                  onClick={() => onSelectedDayClick(selectedDate)}
                  className="min-h-[42px] px-4 rounded-xl bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t.common.addOvertime}</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile auto-sized table (no horizontal scroll, zero clipped currency) */}
              <div className="sm:hidden">
                <table className="w-full table-auto border-collapse text-start">
                  <thead>
                    <tr className="border-b border-[#D7E0DA] dark:border-white/[0.08] text-[10.5px] min-[360px]:text-[11px] font-semibold text-[#77827B] dark:text-[#929B95]">
                      <th className="py-2 pe-1">{t.calendar.colDateAndType}</th>
                      <th className="w-[1%] whitespace-nowrap py-2 px-1 text-end">
                        {t.calendar.colDuration}
                      </th>
                      <th className="w-[1%] whitespace-nowrap py-2 ps-1 text-end">
                        {t.calendar.colEarnings}
                      </th>
                      {onDeleteEntry && (
                        <th className="w-[1%] whitespace-nowrap py-2 ps-1 text-end">
                          <span className="sr-only">{t.common.delete}</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D7E0DA] dark:divide-white/[0.06]">
                    {monthEntriesSorted.map((entry) => {
                      const info = getEntryTypeSummary(
                        entry,
                        overtimeMultiplier,
                        weekendMultiplier,
                        language
                      );
                      const isLeaveEntry =
                        entry.workType === 'paid_leave' || entry.workType === 'unpaid_leave';
                      const dateLabel = formatLocalizedDate(entry.date, false, language);
                      return (
                        <tr
                          key={entry.id}
                          onClick={() => onEditEntry?.(entry)}
                          className={
                            onEditEntry
                              ? 'cursor-pointer active:bg-[#EEF2EF]/80 dark:active:bg-[#222925]/80 transition-colors'
                              : ''
                          }
                        >
                          <td className="py-2.5 pe-1 align-middle max-w-0 w-full">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${getToneDotClass(
                                  info.tone
                                )}`}
                              />
                              <span className="text-[12px] min-[360px]:text-[13px] font-semibold text-[#2A302D] dark:text-[#F5F3EE] truncate">
                                {dateLabel}
                              </span>
                            </div>
                            <p className="ps-3.5 mt-0.5 text-[10.5px] min-[360px]:text-[11px] text-[#77827B] dark:text-[#929B95] truncate">
                              {info.label}
                              {entry.notes ? ` · ${entry.notes}` : ''}
                            </p>
                          </td>

                          <td className="w-[1%] whitespace-nowrap py-2.5 px-1 text-end align-middle font-sans text-[11px] min-[360px]:text-xs text-[#77827B] dark:text-[#929B95] tabular-nums">
                            {isLeaveEntry
                              ? '—'
                              : formatDuration(entry.calculatedDurationMinutes, language)}
                          </td>

                          <td
                            className={`w-[1%] whitespace-nowrap py-2.5 ps-1 text-end align-middle font-sans text-[11.5px] min-[360px]:text-[13px] font-bold tabular-nums ${
                              entry.estimatedEarnings < 0
                                ? 'text-red-600 dark:text-red-400'
                                : entry.estimatedEarnings > 0
                                ? getToneTextClass(info.tone)
                                : 'text-[#77827B] dark:text-[#929B95]'
                            }`}
                          >
                            {entry.estimatedEarnings !== 0 ? (
                              <span dir="ltr">
                                {entry.estimatedEarnings > 0 ? '+' : ''}
                                {formatCurrency(
                                  entry.estimatedEarnings,
                                  entry.currency ?? currency,
                                  0,
                                  language
                                )}
                              </span>
                            ) : isLeaveEntry ? (
                              t.common.leave
                            ) : (
                              t.common.normal
                            )}
                          </td>

                          {onDeleteEntry && (
                            <td className="w-[1%] whitespace-nowrap py-1.5 ps-1 text-end align-middle">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteEntry(entry);
                                }}
                                aria-label={formatTemplate(t.calendar.deleteEntryAria, {
                                  date: dateLabel,
                                })}
                                title={t.calendar.deleteEntryTitle}
                                className="min-h-[34px] min-w-[32px] inline-flex items-center justify-center rounded-xl text-red-600/80 dark:text-red-400/80 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 active:scale-95 transition-all"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Desktop Structured Table */}
              <div className="hidden sm:block">
                <table className="w-full text-start border-collapse">
                  <thead>
                    <tr className="border-b border-[#D7E0DA] dark:border-white/[0.08] text-[11px] font-semibold text-[#77827B] dark:text-[#929B95]">
                      <th className="py-2.5 pe-3">{t.calendar.colDate}</th>
                      <th className="py-2.5 px-3">{t.calendar.colType}</th>
                      <th className="py-2.5 px-3 text-end">{t.calendar.colDuration}</th>
                      <th className="py-2.5 px-3 text-end">{t.calendar.colEarnings}</th>
                      <th className="py-2.5 ps-3">{t.calendar.colNotes}</th>
                      {onDeleteEntry && (
                        <th className="py-2.5 ps-3 text-end">{t.calendar.colAction}</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D7E0DA] dark:divide-white/[0.06] text-sm">
                    {monthEntriesSorted.map((entry) => {
                      const info = getEntryTypeSummary(
                        entry,
                        overtimeMultiplier,
                        weekendMultiplier,
                        language
                      );
                      const isLeaveEntry =
                        entry.workType === 'paid_leave' || entry.workType === 'unpaid_leave';
                      const dateLabel = formatLocalizedDate(entry.date, false, language);
                      return (
                        <tr
                          key={entry.id}
                          onClick={() => onEditEntry?.(entry)}
                          className={
                            onEditEntry
                              ? 'cursor-pointer hover:bg-[#EEF2EF]/60 dark:hover:bg-[#222925]/60 transition-colors'
                              : ''
                          }
                        >
                          <td className="py-3 pe-3 font-medium text-[#2A302D] dark:text-[#F5F3EE] whitespace-nowrap">
                            {dateLabel}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-2 text-xs font-medium text-[#17221B] dark:text-[#F4F7F5]">
                              <span
                                className={`w-2 h-2 rounded-full ${getToneDotClass(info.tone)}`}
                              />
                              {info.label}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-end font-mono text-xs text-[#77827B] dark:text-[#929B95] tabular-nums whitespace-nowrap">
                            {isLeaveEntry
                              ? '—'
                              : formatDuration(entry.calculatedDurationMinutes, language)}
                          </td>
                          <td
                            className={`py-3 px-3 text-end font-mono text-xs font-bold tabular-nums whitespace-nowrap ${
                              entry.estimatedEarnings < 0
                                ? 'text-red-600 dark:text-red-400'
                                : entry.estimatedEarnings > 0
                                ? getToneTextClass(info.tone)
                                : 'text-[#77827B] dark:text-[#929B95]'
                            }`}
                          >
                            {entry.estimatedEarnings !== 0 ? (
                              <span dir="ltr">
                                {entry.estimatedEarnings > 0 ? '+' : ''}
                                {formatCurrency(
                                  entry.estimatedEarnings,
                                  entry.currency ?? currency,
                                  0,
                                  language
                                )}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-3 ps-3 text-xs text-[#77827B] dark:text-[#929B95] max-w-[180px] truncate">
                            {entry.notes || '—'}
                          </td>
                          {onDeleteEntry && (
                            <td className="py-2 ps-3 text-end whitespace-nowrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteEntry(entry);
                                }}
                                aria-label={formatTemplate(t.calendar.deleteEntryAria, {
                                  date: dateLabel,
                                })}
                                title={t.calendar.deleteEntryTitle}
                                className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-xl text-red-600/80 dark:text-red-400/80 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      <DayScheduleModal
        isOpen={isDayPlanModalOpen}
        date={selectedDate}
        onClose={() => setIsDayPlanModalOpen(false)}
      />
    </section>
  );
};

import { AppLanguage, formatTemplate, getLanguageMeta, getTranslations } from '../i18n';
import { isOfficialHoliday } from '../services/holidayService';
import {
  AutoLeaveSettings,
  AutoOvertimeSettings,
  CalculationPreview,
  CountryCode,
  CurrencyCode,
  OverlapConflict,
  OvertimeCategory,
  OvertimeRateSettings,
  PeriodSummary,
  UserSettings,
  WorkEntry,
  WorkEntryInput,
  WorkType,
  WorkplaceSettings,
} from '../types/mesai';
import {
  getShiftWindowMillisForDate,
  resolvePlannedScheduleForDate,
} from './workSchedule';

export const WORK_TYPE_LABELS: Record<WorkType, string> = {
  normal: 'Normal mesai',
  overtime: 'Fazla mesai',
  weekend: 'Hafta sonu mesaisi',
  holiday: 'Resmî tatil mesaisi',
  paid_leave: 'İzin',
  unpaid_leave: 'Ücretsiz izin',
};

export function getWorkTypeLabel(workType: WorkType, lang: AppLanguage = 'tr'): string {
  return getTranslations(lang).workTypes[workType];
}

export const CURRENCY_CONFIG: Record<CurrencyCode, { symbol: string; locale: string }> = {
  TRY: { symbol: '₺', locale: 'tr-TR' },
  USD: { symbol: '$', locale: 'en-US' },
  EUR: { symbol: '€', locale: 'de-DE' },
  GBP: { symbol: '£', locale: 'en-GB' },
};

export const DEFAULT_OVERTIME_RATES: OvertimeRateSettings = {
  weekday: 50,
  saturday: 50,
  sunday: 100,
  holiday: 100,
};

export const DEFAULT_WORKPLACE: WorkplaceSettings = {
  name: '',
  latitude: null,
  longitude: null,
  radiusMeters: 200,
};

export const DEFAULT_AUTO_OVERTIME: AutoOvertimeSettings = {
  enabled: false,
  graceMinutes: 15,
  notifyOnStart: true,
  notifyOnComplete: true,
};

export const DEFAULT_AUTO_LEAVE: AutoLeaveSettings = {
  enabled: false,
  promptOnUncertain: true,
};

export const DEFAULT_SETTINGS: UserSettings = {
  userName: '',
  monthlySalary: 0,
  salaryType: 'net',
  currency: 'TRY',
  paymentDay: 15,
  dailyWorkHours: 8,
  weeklyWorkDays: 5,
  weeklyWorkHours: 40,
  workStartTime: '09:00',
  workEndTime: '18:00',
  breakMinutes: 60,
  overtimeMultiplier: 1.5,
  weekendMultiplier: 2.0,
  overtimeCalculationMode: 'daily',
  themeMode: 'dark',
  onboardingCompleted: false,
  alarm: {
    enabled: false,
    hour: 18,
    minute: 0,
    daysOfWeek: [1, 2, 3, 4, 5],
  },
  overtimeRates: { ...DEFAULT_OVERTIME_RATES },
  workplace: { ...DEFAULT_WORKPLACE },
  autoOvertime: { ...DEFAULT_AUTO_OVERTIME },
  autoLeave: { ...DEFAULT_AUTO_LEAVE },
};

export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isFutureDate(dateStr: string): boolean {
  return dateStr > getTodayDateString();
}

export function timeToMinutes(time: string): number {
  const parts = time.split(':');
  if (parts.length !== 2) return 0;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

/**
 * Haftalık çalışma saati * 52 / 12 = Aylık normal çalışma saati
 * Aylık maaş / Aylık normal çalışma saati = Saatlik ücret
 */
export function calculateMonthlyNormalHours(settings: UserSettings): number {
  const weekly = settings.weeklyWorkHours > 0
    ? settings.weeklyWorkHours
    : settings.dailyWorkHours * settings.weeklyWorkDays;
  return (weekly * 52) / 12;
}

export function calculateHourlyRate(settings: UserSettings): number {
  if (!settings.monthlySalary || settings.monthlySalary <= 0) return 0;
  const monthlyHours = calculateMonthlyNormalHours(settings);
  if (monthlyHours <= 0) return 0;
  return settings.monthlySalary / monthlyHours;
}

/**
 * Computes raw span and net duration in minutes, supporting overnight shifts.
 */
export function calculateShiftMinutes(
  startTime: string,
  endTime: string,
  breakMinutes: number,
  workType: WorkType,
  dailyWorkHours: number,
  lang: AppLanguage = 'tr'
): {
  totalSpanMinutes: number;
  netMinutes: number;
  isOvernight: boolean;
  isValid: boolean;
  validationError?: string;
} {
  const t = getTranslations(lang);
  if (workType === 'paid_leave' || workType === 'unpaid_leave') {
    const startMin = timeToMinutes(startTime);
    const endMin = timeToMinutes(endTime);
    if (startTime && endTime && startMin !== endMin) {
      const isOvernight = endMin < startMin;
      const span = isOvernight ? 24 * 60 - startMin + endMin : endMin - startMin;
      const net = Math.max(0, span - Math.max(0, breakMinutes));
      return { totalSpanMinutes: span, netMinutes: net, isOvernight, isValid: true };
    }
    const defaultLeaveMinutes = Math.max(0, Math.round(dailyWorkHours * 60));
    return {
      totalSpanMinutes: defaultLeaveMinutes,
      netMinutes: defaultLeaveMinutes,
      isOvernight: false,
      isValid: true,
    };
  }

  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);

  if (startMin === endMin) {
    return {
      totalSpanMinutes: 0,
      netMinutes: 0,
      isOvernight: false,
      isValid: false,
      validationError: t.entryModal.errSameStartEnd,
    };
  }

  const isOvernight = endMin < startMin;
  const totalSpanMinutes = isOvernight
    ? 24 * 60 - startMin + endMin
    : endMin - startMin;

  if (breakMinutes < 0) {
    return {
      totalSpanMinutes,
      netMinutes: 0,
      isOvernight,
      isValid: false,
      validationError: t.entryModal.errNegativeBreak,
    };
  }

  if (breakMinutes >= totalSpanMinutes) {
    return {
      totalSpanMinutes,
      netMinutes: 0,
      isOvernight,
      isValid: false,
      validationError: t.entryModal.errBreakTooLong,
    };
  }

  const netMinutes = totalSpanMinutes - breakMinutes;
  return {
    totalSpanMinutes,
    netMinutes,
    isOvernight,
    isValid: true,
  };
}

/**
 * Returns ISO week key (YYYY-MM-DD of Monday) for a given YYYY-MM-DD date.
 */
export function getWeekStartKey(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const day = dt.getDay(); // 0=Sun, 1=Mon
  const diffToMonday = day === 0 ? -6 : 1 - day;
  dt.setDate(dt.getDate() + diffToMonday);
  const wy = dt.getFullYear();
  const wm = String(dt.getMonth() + 1).padStart(2, '0');
  const wd = String(dt.getDate()).padStart(2, '0');
  return `${wy}-${wm}-${wd}`;
}

export function resolveOvertimeMultiplier(
  overtimeRatePercent: number | undefined,
  fallbackMultiplier: number
): number {
  if (
    typeof overtimeRatePercent === 'number' &&
    Number.isFinite(overtimeRatePercent) &&
    overtimeRatePercent >= 0
  ) {
    return 1 + overtimeRatePercent / 100;
  }
  return fallbackMultiplier;
}

/**
 * Calculates preview for a single entry considering existing entries on the same day/week
 * so normal hours are never double-counted.
 */
export function calculateEntryPreview(
  input: WorkEntryInput,
  settings: UserSettings,
  existingEntries: WorkEntry[],
  lang: AppLanguage = 'tr'
): CalculationPreview {
  const hourlyRate = calculateHourlyRate(settings);
  const hasManualDuration =
    typeof input.manualDurationMinutes === 'number' &&
    Number.isFinite(input.manualDurationMinutes) &&
    input.manualDurationMinutes > 0 &&
    input.workType !== 'paid_leave' &&
    input.workType !== 'unpaid_leave';

  const shift = hasManualDuration
    ? {
        totalSpanMinutes: Math.round(input.manualDurationMinutes!),
        netMinutes: Math.round(input.manualDurationMinutes!),
        isOvernight: false,
        isValid: true,
        validationError: undefined,
      }
    : calculateShiftMinutes(
        input.startTime,
        input.endTime,
        input.breakMinutes,
        input.workType,
        settings.dailyWorkHours,
        lang
      );

  const planned = isFutureDate(input.date);

  if (!shift.isValid) {
    return {
      netMinutes: 0,
      regularMinutes: 0,
      overtimeMinutes: 0,
      estimatedEarnings: 0,
      isOvernight: shift.isOvernight,
      isPlanned: planned,
      hourlyRate,
      appliedMultiplier: 1,
      isValid: false,
      validationError: shift.validationError,
    };
  }

  const netMinutes = shift.netMinutes;
  let regularMinutes = 0;
  let overtimeMinutes = 0;
  let appliedMultiplier = 1;
  let estimatedEarnings = 0;

  if (input.workType === 'paid_leave') {
    regularMinutes = netMinutes;
    overtimeMinutes = 0;
    estimatedEarnings = 0;
  } else if (input.workType === 'unpaid_leave') {
    regularMinutes = 0;
    overtimeMinutes = 0;
    appliedMultiplier = -1;
    estimatedEarnings = -(hourlyRate * (netMinutes / 60));
  } else if (input.workType === 'overtime') {
    regularMinutes = 0;
    overtimeMinutes = netMinutes;
    appliedMultiplier = resolveOvertimeMultiplier(
      input.overtimeRatePercent,
      settings.overtimeMultiplier
    );
    estimatedEarnings = hourlyRate * appliedMultiplier * (netMinutes / 60);
  } else if (input.workType === 'weekend' || input.workType === 'holiday') {
    regularMinutes = 0;
    overtimeMinutes = netMinutes;
    appliedMultiplier = resolveOvertimeMultiplier(
      input.overtimeRatePercent,
      settings.weekendMultiplier
    );
    estimatedEarnings = hourlyRate * appliedMultiplier * (netMinutes / 60);
  } else {
    // 'normal' mesai: excess over daily or weekly target becomes overtime without double-counting
    const activeCountry = settings.country ?? 'TR';
    const others = existingEntries.filter(
      (e) =>
        e.id !== input.id &&
        e.workType === 'normal' &&
        (!e.currency || e.currency === settings.currency) &&
        (!e.country || e.country === activeCountry)
    );

    if (settings.overtimeCalculationMode === 'weekly') {
      const targetWeek = getWeekStartKey(input.date);
      const alreadyNormalWeekMinutes = others
        .filter((e) => getWeekStartKey(e.date) === targetWeek)
        .reduce((acc, e) => acc + Math.max(0, e.calculatedDurationMinutes - e.overtimeDurationMinutes), 0);
      const weeklyTargetMinutes = Math.round(settings.weeklyWorkHours * 60);
      const remainingRegular = Math.max(0, weeklyTargetMinutes - alreadyNormalWeekMinutes);
      regularMinutes = Math.min(netMinutes, remainingRegular);
      overtimeMinutes = Math.max(0, netMinutes - regularMinutes);
    } else {
      const alreadyNormalDayMinutes = others
        .filter((e) => e.date === input.date)
        .reduce((acc, e) => acc + Math.max(0, e.calculatedDurationMinutes - e.overtimeDurationMinutes), 0);
      const dailyTargetMinutes = Math.round(settings.dailyWorkHours * 60);
      const remainingRegular = Math.max(0, dailyTargetMinutes - alreadyNormalDayMinutes);
      regularMinutes = Math.min(netMinutes, remainingRegular);
      overtimeMinutes = Math.max(0, netMinutes - regularMinutes);
    }

    const otMult = resolveOvertimeMultiplier(
      input.overtimeRatePercent,
      settings.overtimeMultiplier
    );
    appliedMultiplier = overtimeMinutes > 0 ? otMult : 1;
    estimatedEarnings =
      overtimeMinutes > 0
        ? hourlyRate * otMult * (overtimeMinutes / 60)
        : 0;
  }

  return {
    netMinutes,
    regularMinutes,
    overtimeMinutes,
    estimatedEarnings,
    isOvernight: shift.isOvernight,
    isPlanned: planned,
    hourlyRate,
    appliedMultiplier,
    isValid: true,
  };
}

/**
 * Re-evaluates all entries chronologically so daily/weekly normal overtime thresholds
 * and earnings stay exact and never double-count any minute.
 */
export function recalculateAllEntries(
  entries: WorkEntry[],
  settings: UserSettings
): WorkEntry[] {
  const sorted = [...entries].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.startTime.localeCompare(b.startTime);
  });

  const hourlyRate = calculateHourlyRate(settings);
  const dailyRegularUsed = new Map<string, number>();
  const weeklyRegularUsed = new Map<string, number>();

  const dailyTarget = Math.round(settings.dailyWorkHours * 60);
  const weeklyTarget = Math.round(settings.weeklyWorkHours * 60);

  const activeCountry = settings.country ?? 'TR';

  return sorted.map((entry) => {
    // Preserve historical entries recorded under another country/currency untouched
    const isForeignHistorical =
      (entry.country !== undefined && entry.country !== activeCountry) ||
      (entry.currency !== undefined && entry.currency !== settings.currency);
    if (isForeignHistorical) {
      return {
        ...entry,
        currency: entry.currency ?? settings.currency,
        country: entry.country ?? activeCountry,
        isPlanned: isFutureDate(entry.date),
      };
    }

    const hasManualDuration =
      typeof entry.manualDurationMinutes === 'number' &&
      Number.isFinite(entry.manualDurationMinutes) &&
      entry.manualDurationMinutes > 0 &&
      entry.workType !== 'paid_leave' &&
      entry.workType !== 'unpaid_leave';

    const shift = hasManualDuration
      ? {
          netMinutes: Math.round(entry.manualDurationMinutes!),
          isValid: true,
        }
      : calculateShiftMinutes(
          entry.startTime,
          entry.endTime,
          entry.breakMinutes,
          entry.workType,
          settings.dailyWorkHours
        );
    const netMinutes = shift.isValid ? shift.netMinutes : entry.calculatedDurationMinutes;
    const planned = isFutureDate(entry.date);

    let overtimeMinutes = 0;
    let estimatedEarnings = 0;

    const effectiveRate =
      typeof entry.overtimeRatePercent === 'number' && Number.isFinite(entry.overtimeRatePercent)
        ? entry.overtimeRatePercent
        : typeof entry.appliedOvertimeRatePercent === 'number' &&
          Number.isFinite(entry.appliedOvertimeRatePercent)
        ? entry.appliedOvertimeRatePercent
        : undefined;

    if (entry.workType === 'paid_leave') {
      overtimeMinutes = 0;
      estimatedEarnings = 0;
    } else if (entry.workType === 'unpaid_leave') {
      overtimeMinutes = 0;
      estimatedEarnings = -(hourlyRate * (netMinutes / 60));
    } else if (entry.workType === 'overtime') {
      overtimeMinutes = netMinutes;
      const mult = resolveOvertimeMultiplier(effectiveRate, settings.overtimeMultiplier);
      estimatedEarnings = hourlyRate * mult * (netMinutes / 60);
    } else if (entry.workType === 'weekend' || entry.workType === 'holiday') {
      overtimeMinutes = netMinutes;
      const mult = resolveOvertimeMultiplier(effectiveRate, settings.weekendMultiplier);
      estimatedEarnings = hourlyRate * mult * (netMinutes / 60);
    } else {
      // normal
      let regularMinutes = 0;
      if (settings.overtimeCalculationMode === 'weekly') {
        const wk = getWeekStartKey(entry.date);
        const used = weeklyRegularUsed.get(wk) ?? 0;
        const remaining = Math.max(0, weeklyTarget - used);
        regularMinutes = Math.min(netMinutes, remaining);
        overtimeMinutes = Math.max(0, netMinutes - regularMinutes);
        weeklyRegularUsed.set(wk, used + regularMinutes);
      } else {
        const used = dailyRegularUsed.get(entry.date) ?? 0;
        const remaining = Math.max(0, dailyTarget - used);
        regularMinutes = Math.min(netMinutes, remaining);
        overtimeMinutes = Math.max(0, netMinutes - regularMinutes);
        dailyRegularUsed.set(entry.date, used + regularMinutes);
      }
      const mult = resolveOvertimeMultiplier(effectiveRate, settings.overtimeMultiplier);
      estimatedEarnings =
        overtimeMinutes > 0 ? hourlyRate * mult * (overtimeMinutes / 60) : 0;
    }

    return {
      ...entry,
      overtimeRatePercent: effectiveRate ?? entry.overtimeRatePercent,
      appliedOvertimeRatePercent: effectiveRate ?? entry.appliedOvertimeRatePercent,
      currency: entry.currency ?? settings.currency,
      country: entry.country ?? activeCountry,
      calculatedDurationMinutes: netMinutes,
      overtimeDurationMinutes: overtimeMinutes,
      estimatedEarnings,
      isPlanned: planned,
    };
  });
}

/**
 * Checks if a candidate work entry overlaps with existing entries (including overnight spillover).
 */
export function detectEntryOverlaps(
  input: WorkEntryInput,
  existingEntries: WorkEntry[],
  lang: AppLanguage = 'tr'
): OverlapConflict[] {
  if (input.workType === 'paid_leave' || input.workType === 'unpaid_leave') {
    return [];
  }

  const startMin = timeToMinutes(input.startTime);
  const endMinRaw = timeToMinutes(input.endTime);
  if (startMin === endMinRaw) return [];

  const toAbsoluteInterval = (dateStr: string, sTime: string, eTime: string): [number, number] => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dayEpoch = Math.floor(Date.UTC(y, m - 1, d) / 60000);
    const s = timeToMinutes(sTime);
    const e = timeToMinutes(eTime);
    const endAbs = e < s ? dayEpoch + 1440 + e : dayEpoch + e;
    return [dayEpoch + s, endAbs];
  };

  const t = getTranslations(lang);
  const [candStart, candEnd] = toAbsoluteInterval(input.date, input.startTime, input.endTime);
  const conflicts: OverlapConflict[] = [];

  for (const existing of existingEntries) {
    if (existing.id === input.id) continue;
    if (existing.workType === 'paid_leave' || existing.workType === 'unpaid_leave') continue;

    const [exStart, exEnd] = toAbsoluteInterval(existing.date, existing.startTime, existing.endTime);
    if (candStart < exEnd && candEnd > exStart) {
      conflicts.push({
        conflictingEntry: existing,
        message: formatTemplate(t.entryModal.overlapMessage, {
          date: existing.date,
          start: existing.startTime,
          end: existing.endTime,
          type: t.workTypes[existing.workType],
        }),
      });
    }
  }

  return conflicts;
}

/**
 * Aggregates entries for any filtered set (week, month, year, or today).
 * By default excludes future planned entries; pass `{ includePlanned: true }` to include all entries in the period.
 */
export function summarizeEntries(
  entries: WorkEntry[],
  options?: { includePlanned?: boolean }
): PeriodSummary {
  const today = getTodayDateString();
  const realized = entries.filter((e) => !e.isPlanned && e.date <= today);
  const planned = entries.filter((e) => e.isPlanned || e.date > today);
  const counted = options?.includePlanned ? entries : realized;

  let totalMinutes = 0;
  let overtimeMinutes = 0;
  let weekendMinutes = 0;
  let holidayMinutes = 0;
  let leaveDays = 0;
  let unpaidLeaveDeduction = 0;
  let overtimeEarnings = 0;
  let weekendAndHolidayEarnings = 0;

  const dayDurationMap = new Map<string, number>();
  const overtimeDaySet = new Set<string>();

  for (const e of counted) {
    if (e.workType === 'paid_leave') {
      leaveDays += 1;
      continue;
    }
    if (e.workType === 'unpaid_leave') {
      leaveDays += 1;
      unpaidLeaveDeduction += Math.abs(e.estimatedEarnings);
      continue;
    }

    const effectiveOvertimeMinutes =
      e.overtimeDurationMinutes > 0
        ? e.overtimeDurationMinutes
        : e.workType === 'normal'
        ? 0
        : e.calculatedDurationMinutes;

    totalMinutes += e.calculatedDurationMinutes;
    overtimeMinutes += effectiveOvertimeMinutes;

    if (effectiveOvertimeMinutes > 0) {
      overtimeDaySet.add(e.date);
    }

    if (e.workType === 'weekend') {
      weekendMinutes += e.calculatedDurationMinutes;
      weekendAndHolidayEarnings += e.estimatedEarnings;
    } else if (e.workType === 'holiday') {
      holidayMinutes += e.calculatedDurationMinutes;
      weekendAndHolidayEarnings += e.estimatedEarnings;
    } else {
      overtimeEarnings += e.estimatedEarnings;
    }

    dayDurationMap.set(e.date, (dayDurationMap.get(e.date) ?? 0) + e.calculatedDurationMinutes);
  }

  const workedDaysCount = dayDurationMap.size;
  const overtimeDaysCount = overtimeDaySet.size;
  const averageDailyMinutes = workedDaysCount > 0 ? totalMinutes / workedDaysCount : 0;

  let longestDayDate: string | null = null;
  let longestDayMinutes = 0;
  for (const [date, mins] of dayDurationMap.entries()) {
    if (mins > longestDayMinutes) {
      longestDayMinutes = mins;
      longestDayDate = date;
    }
  }

  const regularMinutes = Math.max(0, totalMinutes - overtimeMinutes);
  const totalExtraEarnings = overtimeEarnings + weekendAndHolidayEarnings - unpaidLeaveDeduction;

  return {
    totalMinutes,
    regularMinutes,
    overtimeMinutes,
    weekendMinutes,
    holidayMinutes,
    leaveDays,
    unpaidLeaveDeduction,
    overtimeEarnings,
    weekendAndHolidayEarnings,
    totalExtraEarnings,
    workedDaysCount,
    overtimeDaysCount,
    averageDailyMinutes,
    longestDayDate,
    longestDayMinutes,
    plannedCount: planned.length,
  };
}

export function filterEntriesForActiveProfile(
  entries: WorkEntry[],
  settings: Pick<UserSettings, 'currency' | 'country'>
): WorkEntry[] {
  const activeCountry = settings.country ?? 'TR';
  return entries.filter(
    (e) =>
      (!e.currency || e.currency === settings.currency) &&
      (!e.country || e.country === activeCountry)
  );
}

export function formatCurrency(
  amount: number,
  currency: CurrencyCode,
  decimals = 0,
  lang: AppLanguage = 'tr'
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const locale = getLanguageMeta(lang).locale;
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.round(safe * Math.pow(10, decimals)) / Math.pow(10, decimals));

  const symbol = CURRENCY_CONFIG[currency]?.symbol ?? '₺';
  return `${formatted} ${symbol}`;
}

export function formatCompactCurrency(
  amount: number,
  currency: CurrencyCode,
  lang: AppLanguage = 'tr'
): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const symbol = CURRENCY_CONFIG[currency]?.symbol ?? '₺';
  const locale = getLanguageMeta(lang).locale;
  const sign = safe > 0 ? '+' : safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(abs);
  return `${sign}${formatted}${symbol}`;
}

export function formatDuration(totalMinutes: number, lang: AppLanguage = 'tr'): string {
  const rounded = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  const { hoursShort, minutesShort } = getTranslations(lang).common;
  if (h === 0 && m === 0) return `0 ${hoursShort}`;
  if (m === 0) return `${h} ${hoursShort}`;
  if (h === 0) return `${m} ${minutesShort}`;
  return `${h} ${hoursShort} ${m} ${minutesShort}`;
}

export function formatHoursDecimal(totalMinutes: number, lang: AppLanguage = 'tr'): string {
  const hours = Math.max(0, totalMinutes) / 60;
  const locale = getLanguageMeta(lang).locale;
  const { hoursShort } = getTranslations(lang).common;
  return `${new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(hours)} ${hoursShort}`;
}

export function formatLocalizedDate(
  dateStr: string,
  withYear = false,
  lang: AppLanguage = 'tr'
): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const locale = getLanguageMeta(lang).locale;
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
  }).format(dt);
}

export function formatTurkishDate(
  dateStr: string,
  withYear = false,
  lang: AppLanguage = 'tr'
): string {
  return formatLocalizedDate(dateStr, withYear, lang);
}

export function formatMonthYear(
  year: number,
  monthZeroIndexed: number,
  lang: AppLanguage = 'tr'
): string {
  const dt = new Date(year, monthZeroIndexed, 1);
  const locale = getLanguageMeta(lang).locale;
  const raw = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(dt);
  return raw.charAt(0).toLocaleUpperCase(locale) + raw.slice(1);
}

export function formatRatePercentLabel(ratePercent: number, lang: AppLanguage = 'tr'): string {
  const clean = Math.round(ratePercent * 100) / 100;
  return lang === 'tr' ? `%${clean}` : `${clean}%`;
}

export function getIsoWeekday(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return 1;
  const jsDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 7 : jsDay;
}

export function getEffectiveWorkdays(settings: UserSettings): number[] {
  if (settings.workSchedule?.mode === 'fixed' && Array.isArray(settings.workSchedule.fixed?.workdays)) {
    const fixedDays = Array.from(
      new Set(settings.workSchedule.fixed.workdays.filter((d) => d >= 1 && d <= 7))
    ).sort((a, b) => a - b);
    if (fixedDays.length > 0) return fixedDays;
  }
  if (settings.workSchedule?.mode === 'flexible' && settings.workSchedule.flexible?.weekdayRules) {
    const flexDays: number[] = [];
    for (let d = 1; d <= 7; d++) {
      if (settings.workSchedule.flexible.weekdayRules[d]?.enabled) {
        flexDays.push(d);
      }
    }
    if (flexDays.length > 0) return flexDays;
  }
  const alarmDays = settings.alarm?.daysOfWeek;
  if (Array.isArray(alarmDays) && alarmDays.length > 0) {
    return Array.from(new Set(alarmDays.filter((d) => d >= 1 && d <= 7))).sort((a, b) => a - b);
  }
  const count = Math.max(1, Math.min(7, Math.round(settings.weeklyWorkDays || 5)));
  const days: number[] = [];
  for (let i = 1; i <= count; i++) days.push(i);
  return days;
}

export function normalizeOvertimeRates(
  partial?: Partial<OvertimeRateSettings>
): OvertimeRateSettings {
  const sanitize = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1000 ? v : fallback;
  return {
    weekday: sanitize(partial?.weekday, DEFAULT_OVERTIME_RATES.weekday),
    saturday: sanitize(partial?.saturday, DEFAULT_OVERTIME_RATES.saturday),
    sunday: sanitize(partial?.sunday, DEFAULT_OVERTIME_RATES.sunday),
    holiday: sanitize(partial?.holiday, DEFAULT_OVERTIME_RATES.holiday),
  };
}

export function detectOvertimeCategoryForDate(
  dateStr: string,
  country: CountryCode = 'TR',
  workType?: WorkType
): OvertimeCategory {
  if (workType === 'holiday' || isOfficialHoliday(dateStr, country)) {
    return 'holiday';
  }
  const isoDay = getIsoWeekday(dateStr);
  if (isoDay === 6) return 'saturday';
  if (isoDay === 7 || workType === 'weekend') return 'sunday';
  return 'weekday';
}

export function getConfiguredRateForCategory(
  settings: UserSettings,
  category: OvertimeCategory
): number {
  const rates = normalizeOvertimeRates(settings.overtimeRates);
  return rates[category];
}

export function getConfiguredRateForDate(
  dateStr: string,
  settings: UserSettings,
  workType?: WorkType
): { category: OvertimeCategory; ratePercent: number } {
  const category = detectOvertimeCategoryForDate(dateStr, settings.country ?? 'TR', workType);
  return { category, ratePercent: getConfiguredRateForCategory(settings, category) };
}

export function resolveEffectiveEntryRatePercent(
  entry: WorkEntry,
  settings: Pick<UserSettings, 'overtimeMultiplier' | 'weekendMultiplier' | 'overtimeRates' | 'country'>
): number | null {
  if (entry.workType === 'paid_leave' || entry.workType === 'unpaid_leave') return null;
  const hasOvertime =
    entry.overtimeDurationMinutes > 0 ||
    entry.workType === 'overtime' ||
    entry.workType === 'weekend' ||
    entry.workType === 'holiday';
  if (!hasOvertime) return null;

  if (
    typeof entry.overtimeRatePercent === 'number' &&
    Number.isFinite(entry.overtimeRatePercent) &&
    entry.overtimeRatePercent >= 0
  ) {
    return Math.round(entry.overtimeRatePercent * 100) / 100;
  }
  if (
    typeof entry.appliedOvertimeRatePercent === 'number' &&
    Number.isFinite(entry.appliedOvertimeRatePercent) &&
    entry.appliedOvertimeRatePercent >= 0
  ) {
    return Math.round(entry.appliedOvertimeRatePercent * 100) / 100;
  }

  if (entry.overtimeCategory && settings.overtimeRates) {
    return settings.overtimeRates[entry.overtimeCategory];
  }

  if (entry.workType === 'weekend' || entry.workType === 'holiday') {
    const raw = (settings.weekendMultiplier - 1) * 100;
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 100) / 100 : 100;
  }
  const raw = (settings.overtimeMultiplier - 1) * 100;
  return Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 100) / 100 : 50;
}

export interface RateBucketSummary {
  ratePercent: number;
  minutes: number;
  earnings: number;
}

export function summarizeOvertimeByRate(
  entries: WorkEntry[],
  settings: Pick<UserSettings, 'overtimeMultiplier' | 'weekendMultiplier' | 'overtimeRates' | 'country'>,
  todayStr: string = getTodayDateString(),
  options?: { includePlanned?: boolean }
): RateBucketSummary[] {
  const map = new Map<number, RateBucketSummary>();

  for (const e of entries) {
    if (!options?.includePlanned && (e.isPlanned || e.date > todayStr)) continue;
    if (e.workType === 'paid_leave' || e.workType === 'unpaid_leave') continue;

    const mins =
      e.overtimeDurationMinutes > 0
        ? e.overtimeDurationMinutes
        : e.workType === 'normal'
        ? 0
        : e.calculatedDurationMinutes;
    if (mins <= 0 && e.estimatedEarnings <= 0) continue;

    const rate = resolveEffectiveEntryRatePercent(e, settings) ?? 50;

    const existing = map.get(rate) ?? { ratePercent: rate, minutes: 0, earnings: 0 };
    existing.minutes += mins;
    existing.earnings += e.estimatedEarnings;
    map.set(rate, existing);
  }

  return Array.from(map.values()).sort((a, b) => a.ratePercent - b.ratePercent);
}

/**
 * Computes clean start/end HH:mm and net minutes for a verified automatic overtime session.
 * IMPORTANT: `verifiedExitMillis` MUST be the real exit timestamp BEFORE any exit grace wait,
 * so the 15-minute verification delay is strictly excluded from worked overtime.
 */
export function computeAutoOvertimeSession(params: {
  date: string;
  startMillis: number;
  verifiedExitMillis: number;
  settings: UserSettings;
  existingEntries: WorkEntry[];
}): { valid: boolean; reason?: string; input?: WorkEntryInput } {
  const { date, startMillis, verifiedExitMillis, settings, existingEntries } = params;

  const alreadyHasAuto = existingEntries.some(
    (e) => e.date === date && e.source === 'auto_overtime'
  );
  if (alreadyHasAuto) {
    return { valid: false, reason: 'already_recorded_today' };
  }

  const plan = resolvePlannedScheduleForDate(date, settings);
  if (plan.kind === 'leave') {
    return { valid: false, reason: 'on_leave' };
  }

  let effectiveStartMillis = startMillis;
  if (plan.isWorkday) {
    const { shiftEndMillis } = getShiftWindowMillisForDate(date, plan.startTime, plan.endTime);
    if (verifiedExitMillis <= shiftEndMillis) {
      return { valid: false, reason: 'before_shift_end' };
    }
    effectiveStartMillis = Math.max(startMillis, shiftEndMillis);
  }

  const diffMs = verifiedExitMillis - effectiveStartMillis;
  const durationMinutes = Math.floor(diffMs / 60000);
  if (durationMinutes < 1) {
    return { valid: false, reason: 'duration_too_short' };
  }

  const startDt = new Date(effectiveStartMillis);
  const exitDt = new Date(verifiedExitMillis);
  const pad = (n: number) => String(n).padStart(2, '0');
  const startTime = `${pad(startDt.getHours())}:${pad(startDt.getMinutes())}`;
  const endTime = `${pad(exitDt.getHours())}:${pad(exitDt.getMinutes())}`;

  const { category, ratePercent } = getConfiguredRateForDate(date, settings);
  const workType: WorkType =
    category === 'holiday'
      ? 'holiday'
      : category === 'saturday' || category === 'sunday'
      ? 'weekend'
      : 'overtime';

  return {
    valid: true,
    input: {
      date,
      startTime,
      endTime,
      breakMinutes: 0,
      workType,
      overtimeRatePercent: ratePercent,
      overtimeCategory: category,
      source: 'auto_overtime',
      autoVerifiedExitAt: exitDt.toISOString(),
      manualDurationMinutes: Math.min(1440, durationMinutes),
      notes: '',
    },
  };
}

export type AutoLeaveEvaluation =
  | { action: 'none'; reason: string }
  | { action: 'create_leave'; date: string }
  | {
      action: 'prompt_uncertain';
      date: string;
      reason: 'permission_missing' | 'gps_unavailable' | 'device_rebooted' | 'tracking_uncertain';
    };

/**
 * Strict false-positive-safe evaluator for end-of-day automatic leave creation.
 * Never creates an automatic leave unless:
 * - autoLeave.enabled is true
 * - date is a configured workday and NOT an official public holiday
 * - date has no existing entries yet
 * - verifiedWorkplacePresence is false
 * - device reliability is verified (permission granted, GPS available, no shift-window reboot)
 */
export function evaluateAutoLeaveForDay(params: {
  date: string;
  settings: UserSettings;
  existingEntries: WorkEntry[];
  verifiedWorkplacePresence: boolean;
  locationPermissionGranted: boolean;
  gpsAvailable: boolean;
  deviceRebootedDuringShift: boolean;
  trackingArmedBeforeShift: boolean;
}): AutoLeaveEvaluation {
  const {
    date,
    settings,
    existingEntries,
    verifiedWorkplacePresence,
    locationPermissionGranted,
    gpsAvailable,
    deviceRebootedDuringShift,
    trackingArmedBeforeShift,
  } = params;

  if (!settings.autoLeave?.enabled) {
    return { action: 'none', reason: 'disabled' };
  }

  if (existingEntries.some((e) => e.date === date)) {
    return { action: 'none', reason: 'entry_exists' };
  }

  const plannedDay = resolvePlannedScheduleForDate(date, settings);
  if (!plannedDay.isWorkday) {
    return { action: 'none', reason: 'not_workday' };
  }

  const country = settings.country ?? 'TR';
  if (isOfficialHoliday(date, country)) {
    return { action: 'none', reason: 'official_holiday' };
  }

  if (verifiedWorkplacePresence) {
    return { action: 'none', reason: 'presence_verified' };
  }

  if (!locationPermissionGranted) {
    return { action: 'prompt_uncertain', date, reason: 'permission_missing' };
  }
  if (!gpsAvailable) {
    return { action: 'prompt_uncertain', date, reason: 'gps_unavailable' };
  }
  if (deviceRebootedDuringShift) {
    return { action: 'prompt_uncertain', date, reason: 'device_rebooted' };
  }
  if (!trackingArmedBeforeShift) {
    return { action: 'prompt_uncertain', date, reason: 'tracking_uncertain' };
  }

  return { action: 'create_leave', date };
}


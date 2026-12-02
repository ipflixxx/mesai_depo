import {
  DayScheduleOverride,
  FixedScheduleConfig,
  FlexibleDayRule,
  FlexibleScheduleConfig,
  ShiftAssignmentMode,
  ShiftCycleStep,
  ShiftTemplate,
  UserSettings,
  WorkScheduleMode,
  WorkScheduleSettings,
} from '../types/mesai';

export interface ResolvedDaySchedule {
  date: string; // anchor date YYYY-MM-DD
  source: 'override' | 'fixed' | 'shift_cycle' | 'shift_weekly' | 'shift_daily' | 'flexible';
  mode: WorkScheduleMode;
  kind: 'work' | 'leave' | 'holiday' | 'off';
  isWorkday: boolean;
  isOverride: boolean;
  shiftId?: string;
  label: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  isOvernight: boolean;
  plannedNetMinutes: number;
  note?: string;
}

export interface NativeScheduleWindow {
  date: string;
  isWorkday: boolean;
  isOverride: boolean;
  startTime: string;
  endTime: string;
  startMin: number;
  endMin: number;
  breakMinutes: number;
  isOvernight: boolean;
}

export interface ActiveShiftTimestampResolution {
  nowDate: string;
  anchorDate: string | null;
  shiftInProgress: boolean;
  shiftEnded: boolean;
  shiftStartMillis: number | null;
  shiftEndMillis: number | null;
  schedule: ResolvedDaySchedule | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidIsoDate(dateStr: unknown): dateStr is string {
  return typeof dateStr === 'string' && ISO_DATE_RE.test(dateStr);
}

export function sanitizeTimeString(val: unknown, fallback: string): string {
  if (typeof val === 'string' && TIME_HHMM_RE.test(val.trim())) {
    return val.trim();
  }
  return fallback;
}

export function parseTimeMinutesSafe(hhmm: string): number {
  const clean = sanitizeTimeString(hhmm, '00:00');
  const [h, m] = clean.split(':').map(Number);
  return h * 60 + m;
}

export function isOvernightTimeRange(startTime: string, endTime: string): boolean {
  return parseTimeMinutesSafe(endTime) < parseTimeMinutesSafe(startTime);
}

export function computeNetShiftMinutes(
  startTime: string,
  endTime: string,
  breakMinutes: number
): number {
  const s = parseTimeMinutesSafe(startTime);
  const e = parseTimeMinutesSafe(endTime);
  if (s === e) return 0;
  const span = e < s ? 1440 - s + e : e - s;
  return Math.max(0, span - Math.max(0, Math.round(breakMinutes || 0)));
}

export function addDaysToIsoDate(dateStr: string, deltaDays: number): string {
  if (!isValidIsoDate(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function diffIsoDays(dateA: string, dateB: string): number {
  if (!isValidIsoDate(dateA) || !isValidIsoDate(dateB)) return 0;
  const [ya, ma, da] = dateA.split('-').map(Number);
  const [yb, mb, db] = dateB.split('-').map(Number);
  const msA = Date.UTC(ya, ma - 1, da);
  const msB = Date.UTC(yb, mb - 1, db);
  return Math.round((msA - msB) / 86_400_000);
}

export function getIsoWeekdayForDate(dateStr: string): number {
  if (!isValidIsoDate(dateStr)) return 1;
  const [y, m, d] = dateStr.split('-').map(Number);
  const jsDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

export function formatLocalDateFromMillis(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getShiftWindowMillisForDate(
  anchorDateStr: string,
  startTime: string,
  endTime: string
): { shiftStartMillis: number; shiftEndMillis: number; isOvernight: boolean } {
  const [y, m, d] = anchorDateStr.split('-').map(Number);
  const sMin = parseTimeMinutesSafe(startTime);
  const eMin = parseTimeMinutesSafe(endTime);
  const overnight = eMin < sMin;
  const endDateStr = overnight ? addDaysToIsoDate(anchorDateStr, 1) : anchorDateStr;
  const [ey, em, ed] = endDateStr.split('-').map(Number);

  const shiftStartMillis = new Date(y, m - 1, d, Math.floor(sMin / 60), sMin % 60, 0, 0).getTime();
  const shiftEndMillis = new Date(ey, em - 1, ed, Math.floor(eMin / 60), eMin % 60, 0, 0).getTime();
  return { shiftStartMillis, shiftEndMillis, isOvernight: overnight };
}

export function createDefaultShiftTemplates(): ShiftTemplate[] {
  return [
    {
      id: 'shift_morning',
      name: 'Sabah',
      startTime: '08:00',
      endTime: '16:00',
      breakMinutes: 45,
    },
    {
      id: 'shift_evening',
      name: 'Akşam',
      startTime: '16:00',
      endTime: '00:00',
      breakMinutes: 45,
    },
    {
      id: 'shift_night',
      name: 'Gece',
      startTime: '00:00',
      endTime: '08:00',
      breakMinutes: 45,
    },
  ];
}

export function createDefaultFlexibleRules(
  baseStart = '09:00',
  baseEnd = '18:00',
  baseBreak = 60,
  workdays: number[] = [1, 2, 3, 4, 5]
): Record<number, FlexibleDayRule> {
  const activeSet = new Set(workdays);
  const rules: Record<number, FlexibleDayRule> = {};
  for (let d = 1; d <= 7; d++) {
    rules[d] = {
      enabled: activeSet.has(d),
      startTime: baseStart,
      endTime: baseEnd,
      breakMinutes: baseBreak,
    };
  }
  return rules;
}

export function createDefaultWorkSchedule(
  base?: Partial<Pick<UserSettings, 'workStartTime' | 'workEndTime' | 'breakMinutes' | 'weeklyWorkDays' | 'dailyWorkHours' | 'alarm'>>
): WorkScheduleSettings {
  const startTime = sanitizeTimeString(base?.workStartTime, '09:00');
  const endTime = sanitizeTimeString(base?.workEndTime, '18:00');
  const breakMinutes =
    typeof base?.breakMinutes === 'number' && Number.isFinite(base.breakMinutes) && base.breakMinutes >= 0
      ? Math.min(240, Math.round(base.breakMinutes))
      : 60;

  let workdays: number[] = [];
  if (Array.isArray(base?.alarm?.daysOfWeek) && base!.alarm!.daysOfWeek.length > 0) {
    workdays = Array.from(new Set(base!.alarm!.daysOfWeek.filter((d) => d >= 1 && d <= 7))).sort(
      (a, b) => a - b
    );
  }
  if (workdays.length === 0) {
    const count = Math.max(1, Math.min(7, Math.round(base?.weeklyWorkDays || 5)));
    for (let i = 1; i <= count; i++) workdays.push(i);
  }

  const shifts = createDefaultShiftTemplates();
  const weeklyShiftMap: Record<number, string | 'off'> = {
    1: shifts[0].id,
    2: shifts[0].id,
    3: shifts[0].id,
    4: shifts[0].id,
    5: shifts[0].id,
    6: 'off',
    7: 'off',
  };

  return {
    mode: 'fixed',
    fixed: {
      startTime,
      endTime,
      breakMinutes,
      workdays,
    },
    shifts,
    shiftAssignmentMode: 'cycle',
    weeklyShiftMap,
    cycleStartDate: formatLocalDateFromMillis(Date.now()),
    cycleSteps: [
      { id: 'step_1', type: 'shift', shiftId: shifts[0].id, daysCount: 3 },
      { id: 'step_2', type: 'shift', shiftId: shifts[1].id, daysCount: 3 },
      { id: 'step_3', type: 'shift', shiftId: shifts[2].id, daysCount: 3 },
      { id: 'step_4', type: 'off', daysCount: 3 },
    ],
    flexible: {
      targetDailyHours:
        typeof base?.dailyWorkHours === 'number' && Number.isFinite(base.dailyWorkHours) && base.dailyWorkHours > 0
          ? base.dailyWorkHours
          : 8,
      weekdayRules: createDefaultFlexibleRules(startTime, endTime, breakMinutes, workdays),
    },
  };
}

export function normalizeWorkScheduleSettings(
  saved: Partial<WorkScheduleSettings> | undefined,
  legacyBase?: Partial<
    Pick<UserSettings, 'workStartTime' | 'workEndTime' | 'breakMinutes' | 'weeklyWorkDays' | 'dailyWorkHours' | 'alarm'>
  >
): WorkScheduleSettings {
  const defaults = createDefaultWorkSchedule(legacyBase);
  if (!saved) return defaults;

  const mode: WorkScheduleMode =
    saved.mode === 'shift' || saved.mode === 'flexible' || saved.mode === 'fixed'
      ? saved.mode
      : defaults.mode;

  const fixedWorkdaysRaw = Array.isArray(saved.fixed?.workdays)
    ? saved.fixed!.workdays.filter((d) => typeof d === 'number' && d >= 1 && d <= 7)
    : defaults.fixed.workdays;

  const fixed: FixedScheduleConfig = {
    startTime: sanitizeTimeString(saved.fixed?.startTime, defaults.fixed.startTime),
    endTime: sanitizeTimeString(saved.fixed?.endTime, defaults.fixed.endTime),
    breakMinutes:
      typeof saved.fixed?.breakMinutes === 'number' && Number.isFinite(saved.fixed.breakMinutes)
        ? Math.max(0, Math.min(240, Math.round(saved.fixed.breakMinutes)))
        : defaults.fixed.breakMinutes,
    workdays:
      fixedWorkdaysRaw.length > 0
        ? Array.from(new Set(fixedWorkdaysRaw)).sort((a, b) => a - b)
        : defaults.fixed.workdays,
  };

  const shifts: ShiftTemplate[] =
    Array.isArray(saved.shifts) && saved.shifts.length > 0
      ? saved.shifts
          .filter((s) => s && typeof s.id === 'string' && s.id.trim() !== '')
          .map((s, idx) => ({
            id: s.id.trim(),
            name: typeof s.name === 'string' && s.name.trim() ? s.name.trim() : `Shift ${idx + 1}`,
            startTime: sanitizeTimeString(s.startTime, '08:00'),
            endTime: sanitizeTimeString(s.endTime, '16:00'),
            breakMinutes:
              typeof s.breakMinutes === 'number' && Number.isFinite(s.breakMinutes)
                ? Math.max(0, Math.min(240, Math.round(s.breakMinutes)))
                : 0,
          }))
      : defaults.shifts;

  const shiftIds = new Set(shifts.map((s) => s.id));
  const fallbackShiftId = shifts[0]?.id ?? 'shift_morning';

  const shiftAssignmentMode: ShiftAssignmentMode =
    saved.shiftAssignmentMode === 'weekly' ||
    saved.shiftAssignmentMode === 'cycle' ||
    saved.shiftAssignmentMode === 'daily'
      ? saved.shiftAssignmentMode
      : defaults.shiftAssignmentMode;

  const weeklyShiftMap: Record<number, string | 'off'> = {};
  for (let d = 1; d <= 7; d++) {
    const val = saved.weeklyShiftMap?.[d];
    if (val === 'off') {
      weeklyShiftMap[d] = 'off';
    } else if (typeof val === 'string' && shiftIds.has(val)) {
      weeklyShiftMap[d] = val;
    } else {
      weeklyShiftMap[d] = defaults.weeklyShiftMap[d] ?? 'off';
    }
  }

  const cycleStartDate = isValidIsoDate(saved.cycleStartDate)
    ? saved.cycleStartDate
    : defaults.cycleStartDate;

  const cycleSteps: ShiftCycleStep[] =
    Array.isArray(saved.cycleSteps) && saved.cycleSteps.length > 0
      ? saved.cycleSteps
          .filter((st) => st && (st.type === 'shift' || st.type === 'off'))
          .map((st, idx) => ({
            id: typeof st.id === 'string' && st.id ? st.id : `step_${idx + 1}`,
            type: st.type,
            shiftId:
              st.type === 'shift'
                ? st.shiftId && shiftIds.has(st.shiftId)
                  ? st.shiftId
                  : fallbackShiftId
                : undefined,
            daysCount:
              typeof st.daysCount === 'number' && Number.isFinite(st.daysCount)
                ? Math.max(1, Math.min(31, Math.round(st.daysCount)))
                : 1,
          }))
      : defaults.cycleSteps;

  const weekdayRules: Record<number, FlexibleDayRule> = {};
  for (let d = 1; d <= 7; d++) {
    const rawRule = saved.flexible?.weekdayRules?.[d];
    const defRule = defaults.flexible.weekdayRules[d];
    weekdayRules[d] = {
      enabled: typeof rawRule?.enabled === 'boolean' ? rawRule.enabled : defRule.enabled,
      startTime: sanitizeTimeString(rawRule?.startTime, defRule.startTime),
      endTime: sanitizeTimeString(rawRule?.endTime, defRule.endTime),
      breakMinutes:
        typeof rawRule?.breakMinutes === 'number' && Number.isFinite(rawRule.breakMinutes)
          ? Math.max(0, Math.min(240, Math.round(rawRule.breakMinutes)))
          : defRule.breakMinutes,
    };
  }

  const flexible: FlexibleScheduleConfig = {
    targetDailyHours:
      typeof saved.flexible?.targetDailyHours === 'number' &&
      Number.isFinite(saved.flexible.targetDailyHours) &&
      saved.flexible.targetDailyHours >= 1 &&
      saved.flexible.targetDailyHours <= 24
        ? saved.flexible.targetDailyHours
        : defaults.flexible.targetDailyHours,
    weekdayRules,
  };

  return {
    mode,
    fixed,
    shifts,
    shiftAssignmentMode,
    weeklyShiftMap,
    cycleStartDate,
    cycleSteps,
    flexible,
  };
}

export function normalizeDayScheduleOverrides(
  saved: unknown
): Record<string, DayScheduleOverride> {
  if (!saved || typeof saved !== 'object') return {};
  const out: Record<string, DayScheduleOverride> = {};
  for (const [key, raw] of Object.entries(saved as Record<string, unknown>)) {
    if (!isValidIsoDate(key) || !raw || typeof raw !== 'object') continue;
    const item = raw as Partial<DayScheduleOverride>;
    if (
      item.kind !== 'shift' &&
      item.kind !== 'custom' &&
      item.kind !== 'leave' &&
      item.kind !== 'holiday' &&
      item.kind !== 'off'
    ) {
      continue;
    }
    out[key] = {
      date: key,
      kind: item.kind,
      shiftId: typeof item.shiftId === 'string' ? item.shiftId : undefined,
      label: typeof item.label === 'string' ? item.label : undefined,
      startTime: item.startTime ? sanitizeTimeString(item.startTime, '09:00') : undefined,
      endTime: item.endTime ? sanitizeTimeString(item.endTime, '18:00') : undefined,
      breakMinutes:
        typeof item.breakMinutes === 'number' && Number.isFinite(item.breakMinutes)
          ? Math.max(0, Math.min(240, Math.round(item.breakMinutes)))
          : undefined,
      note: typeof item.note === 'string' ? item.note : undefined,
    };
  }
  return out;
}

/**
 * Resolves the planned schedule for any YYYY-MM-DD anchor date.
 * Priority:
 *   1. Explicit per-day override in settings.dayScheduleOverrides[dateStr]
 *   2. Active work schedule mode (fixed / shift / flexible)
 * Per-day overrides NEVER mutate or shift a repeating rotation cycle.
 */
export function resolvePlannedScheduleForDate(
  dateStr: string,
  settings: UserSettings
): ResolvedDaySchedule {
  const ws = normalizeWorkScheduleSettings(settings.workSchedule, settings);
  const overrides = settings.dayScheduleOverrides ?? {};
  const override = isValidIsoDate(dateStr) ? overrides[dateStr] : undefined;

  if (override) {
    if (override.kind === 'leave' || override.kind === 'holiday' || override.kind === 'off') {
      return {
        date: dateStr,
        source: 'override',
        mode: ws.mode,
        kind: override.kind,
        isWorkday: false,
        isOverride: true,
        label: override.label || '',
        startTime: ws.fixed.startTime,
        endTime: ws.fixed.endTime,
        breakMinutes: 0,
        isOvernight: false,
        plannedNetMinutes: 0,
        note: override.note,
      };
    }

    if (override.kind === 'shift') {
      const matchedShift = override.shiftId
        ? ws.shifts.find((s) => s.id === override.shiftId)
        : undefined;
      const startTime = sanitizeTimeString(
        matchedShift?.startTime ?? override.startTime,
        ws.fixed.startTime
      );
      const endTime = sanitizeTimeString(
        matchedShift?.endTime ?? override.endTime,
        ws.fixed.endTime
      );
      const breakMinutes =
        matchedShift?.breakMinutes ?? override.breakMinutes ?? ws.fixed.breakMinutes;
      return {
        date: dateStr,
        source: 'override',
        mode: ws.mode,
        kind: 'work',
        isWorkday: true,
        isOverride: true,
        shiftId: matchedShift?.id ?? override.shiftId,
        label: matchedShift?.name ?? override.label ?? '',
        startTime,
        endTime,
        breakMinutes,
        isOvernight: isOvernightTimeRange(startTime, endTime),
        plannedNetMinutes: computeNetShiftMinutes(startTime, endTime, breakMinutes),
        note: override.note,
      };
    }

    // custom override
    const startTime = sanitizeTimeString(override.startTime, ws.fixed.startTime);
    const endTime = sanitizeTimeString(override.endTime, ws.fixed.endTime);
    const breakMinutes =
      typeof override.breakMinutes === 'number' ? override.breakMinutes : ws.fixed.breakMinutes;
    return {
      date: dateStr,
      source: 'override',
      mode: ws.mode,
      kind: 'work',
      isWorkday: true,
      isOverride: true,
      label: override.label || '',
      startTime,
      endTime,
      breakMinutes,
      isOvernight: isOvernightTimeRange(startTime, endTime),
      plannedNetMinutes: computeNetShiftMinutes(startTime, endTime, breakMinutes),
      note: override.note,
    };
  }

  const isoWeekday = getIsoWeekdayForDate(dateStr);

  if (ws.mode === 'shift') {
    if (ws.shiftAssignmentMode === 'cycle') {
      const totalCycleDays = ws.cycleSteps.reduce((acc, step) => acc + Math.max(1, step.daysCount), 0);
      if (totalCycleDays > 0 && isValidIsoDate(ws.cycleStartDate)) {
        const diff = diffIsoDays(dateStr, ws.cycleStartDate);
        let pos = ((diff % totalCycleDays) + totalCycleDays) % totalCycleDays;
        for (const step of ws.cycleSteps) {
          const stepLen = Math.max(1, step.daysCount);
          if (pos < stepLen) {
            if (step.type === 'off') {
              return {
                date: dateStr,
                source: 'shift_cycle',
                mode: 'shift',
                kind: 'off',
                isWorkday: false,
                isOverride: false,
                label: '',
                startTime: ws.fixed.startTime,
                endTime: ws.fixed.endTime,
                breakMinutes: 0,
                isOvernight: false,
                plannedNetMinutes: 0,
              };
            }
            const shift =
              (step.shiftId && ws.shifts.find((s) => s.id === step.shiftId)) || ws.shifts[0];
            if (shift) {
              return {
                date: dateStr,
                source: 'shift_cycle',
                mode: 'shift',
                kind: 'work',
                isWorkday: true,
                isOverride: false,
                shiftId: shift.id,
                label: shift.name,
                startTime: shift.startTime,
                endTime: shift.endTime,
                breakMinutes: shift.breakMinutes,
                isOvernight: isOvernightTimeRange(shift.startTime, shift.endTime),
                plannedNetMinutes: computeNetShiftMinutes(
                  shift.startTime,
                  shift.endTime,
                  shift.breakMinutes
                ),
              };
            }
          }
          pos -= stepLen;
        }
      }
      return {
        date: dateStr,
        source: 'shift_cycle',
        mode: 'shift',
        kind: 'off',
        isWorkday: false,
        isOverride: false,
        label: '',
        startTime: ws.fixed.startTime,
        endTime: ws.fixed.endTime,
        breakMinutes: 0,
        isOvernight: false,
        plannedNetMinutes: 0,
      };
    }

    if (ws.shiftAssignmentMode === 'weekly') {
      const assigned = ws.weeklyShiftMap[isoWeekday] ?? 'off';
      if (assigned === 'off') {
        return {
          date: dateStr,
          source: 'shift_weekly',
          mode: 'shift',
          kind: 'off',
          isWorkday: false,
          isOverride: false,
          label: '',
          startTime: ws.fixed.startTime,
          endTime: ws.fixed.endTime,
          breakMinutes: 0,
          isOvernight: false,
          plannedNetMinutes: 0,
        };
      }
      const shift = ws.shifts.find((s) => s.id === assigned) ?? ws.shifts[0];
      if (shift) {
        return {
          date: dateStr,
          source: 'shift_weekly',
          mode: 'shift',
          kind: 'work',
          isWorkday: true,
          isOverride: false,
          shiftId: shift.id,
          label: shift.name,
          startTime: shift.startTime,
          endTime: shift.endTime,
          breakMinutes: shift.breakMinutes,
          isOvernight: isOvernightTimeRange(shift.startTime, shift.endTime),
          plannedNetMinutes: computeNetShiftMinutes(
            shift.startTime,
            shift.endTime,
            shift.breakMinutes
          ),
        };
      }
    }

    // shiftAssignmentMode === 'daily' with no calendar override yet
    return {
      date: dateStr,
      source: 'shift_daily',
      mode: 'shift',
      kind: 'off',
      isWorkday: false,
      isOverride: false,
      label: '',
      startTime: ws.fixed.startTime,
      endTime: ws.fixed.endTime,
      breakMinutes: 0,
      isOvernight: false,
      plannedNetMinutes: 0,
    };
  }

  if (ws.mode === 'flexible') {
    const rule = ws.flexible.weekdayRules[isoWeekday];
    if (!rule || !rule.enabled) {
      return {
        date: dateStr,
        source: 'flexible',
        mode: 'flexible',
        kind: 'off',
        isWorkday: false,
        isOverride: false,
        label: '',
        startTime: ws.fixed.startTime,
        endTime: ws.fixed.endTime,
        breakMinutes: 0,
        isOvernight: false,
        plannedNetMinutes: 0,
      };
    }
    return {
      date: dateStr,
      source: 'flexible',
      mode: 'flexible',
      kind: 'work',
      isWorkday: true,
      isOverride: false,
      label: '',
      startTime: rule.startTime,
      endTime: rule.endTime,
      breakMinutes: rule.breakMinutes,
      isOvernight: isOvernightTimeRange(rule.startTime, rule.endTime),
      plannedNetMinutes: computeNetShiftMinutes(rule.startTime, rule.endTime, rule.breakMinutes),
    };
  }

  // 'fixed' mode
  const isWorkday = ws.fixed.workdays.includes(isoWeekday);
  return {
    date: dateStr,
    source: 'fixed',
    mode: 'fixed',
    kind: isWorkday ? 'work' : 'off',
    isWorkday,
    isOverride: false,
    label: '',
    startTime: ws.fixed.startTime,
    endTime: ws.fixed.endTime,
    breakMinutes: isWorkday ? ws.fixed.breakMinutes : 0,
    isOvernight: isWorkday && isOvernightTimeRange(ws.fixed.startTime, ws.fixed.endTime),
    plannedNetMinutes: isWorkday
      ? computeNetShiftMinutes(ws.fixed.startTime, ws.fixed.endTime, ws.fixed.breakMinutes)
      : 0,
  };
}

/**
 * Evaluates a real-world timestamp against yesterday's (for overnight shifts) and today's
 * scheduled shifts so automatic overtime never ends/starts prematurely before an overnight shift finishes,
 * and always attaches overtime to the shift's start/anchor date.
 */
export function resolveScheduledShiftWindowAtTimestamp(
  nowMillis: number,
  settings: UserSettings
): ActiveShiftTimestampResolution {
  const nowDate = formatLocalDateFromMillis(nowMillis);
  const yesterday = addDaysToIsoDate(nowDate, -1);

  const yPlan = resolvePlannedScheduleForDate(yesterday, settings);
  if (yPlan.isWorkday && yPlan.isOvernight) {
    const { shiftStartMillis, shiftEndMillis } = getShiftWindowMillisForDate(
      yesterday,
      yPlan.startTime,
      yPlan.endTime
    );
    if (nowMillis >= shiftStartMillis && nowMillis < shiftEndMillis) {
      return {
        nowDate,
        anchorDate: yesterday,
        shiftInProgress: true,
        shiftEnded: false,
        shiftStartMillis,
        shiftEndMillis,
        schedule: yPlan,
      };
    }
    const tPlanCheck = resolvePlannedScheduleForDate(nowDate, settings);
    const tWindow = tPlanCheck.isWorkday
      ? getShiftWindowMillisForDate(nowDate, tPlanCheck.startTime, tPlanCheck.endTime)
      : null;

    if (nowMillis >= shiftEndMillis && (!tWindow || nowMillis < tWindow.shiftStartMillis)) {
      return {
        nowDate,
        anchorDate: yesterday,
        shiftInProgress: false,
        shiftEnded: true,
        shiftStartMillis,
        shiftEndMillis,
        schedule: yPlan,
      };
    }
  }

  const tPlan = resolvePlannedScheduleForDate(nowDate, settings);
  if (tPlan.isWorkday) {
    const { shiftStartMillis, shiftEndMillis } = getShiftWindowMillisForDate(
      nowDate,
      tPlan.startTime,
      tPlan.endTime
    );
    if (nowMillis >= shiftStartMillis && nowMillis < shiftEndMillis) {
      return {
        nowDate,
        anchorDate: nowDate,
        shiftInProgress: true,
        shiftEnded: false,
        shiftStartMillis,
        shiftEndMillis,
        schedule: tPlan,
      };
    }
    if (nowMillis >= shiftEndMillis) {
      return {
        nowDate,
        anchorDate: nowDate,
        shiftInProgress: false,
        shiftEnded: true,
        shiftStartMillis,
        shiftEndMillis,
        schedule: tPlan,
      };
    }
    return {
      nowDate,
      anchorDate: nowDate,
      shiftInProgress: false,
      shiftEnded: false,
      shiftStartMillis,
      shiftEndMillis,
      schedule: tPlan,
    };
  }

  return {
    nowDate,
    anchorDate: null,
    shiftInProgress: false,
    shiftEnded: false,
    shiftStartMillis: null,
    shiftEndMillis: null,
    schedule: tPlan,
  };
}

/**
 * Generates resolved schedule windows covering [anchor - daysBefore .. anchor + daysAfter]
 * for native Android background geofence/alarm scheduling.
 */
export function buildNativeScheduleWindows(
  settings: UserSettings,
  centerDateStr = formatLocalDateFromMillis(Date.now()),
  daysBefore = 2,
  daysAfter = 35
): NativeScheduleWindow[] {
  const out: NativeScheduleWindow[] = [];
  for (let offset = -daysBefore; offset <= daysAfter; offset++) {
    const d = addDaysToIsoDate(centerDateStr, offset);
    const plan = resolvePlannedScheduleForDate(d, settings);
    out.push({
      date: d,
      isWorkday: plan.isWorkday,
      isOverride: plan.isOverride,
      startTime: plan.startTime,
      endTime: plan.endTime,
      startMin: parseTimeMinutesSafe(plan.startTime),
      endMin: parseTimeMinutesSafe(plan.endTime),
      breakMinutes: plan.breakMinutes,
      isOvernight: plan.isOvernight,
    });
  }
  return out;
}

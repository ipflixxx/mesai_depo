import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CalendarDays,
  Check,
  Clock,
  Moon,
  Plus,
  Repeat,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useMesai } from '../context/MesaiContext';
import { formatTemplate } from '../i18n';
import {
  ShiftAssignmentMode,
  ShiftCycleStep,
  ShiftTemplate,
  WorkScheduleMode,
  WorkScheduleSettings,
} from '../types/mesai';
import { formatDuration, getTodayDateString } from '../utils/calculations';
import {
  addDaysToIsoDate,
  computeNetShiftMinutes,
  getIsoWeekdayForDate,
  isOvernightTimeRange,
  normalizeWorkScheduleSettings,
  resolvePlannedScheduleForDate,
} from '../utils/workSchedule';
import { NumericInput, parseLocaleNumber } from './NumericInput';

const ISO_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export const WorkScheduleSettingsSection: React.FC = () => {
  const { settings, updateSettings, language, t } = useMesai();

  const normalizedFromSettings = useMemo(
    () => normalizeWorkScheduleSettings(settings.workSchedule, settings),
    [settings]
  );

  const [ws, setWs] = useState<WorkScheduleSettings>(normalizedFromSettings);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    setWs(normalizedFromSettings);
  }, [normalizedFromSettings]);

  const persistSchedule = async (nextWs: WorkScheduleSettings) => {
    setWs(nextWs);
    const patch: Record<string, unknown> = { workSchedule: nextWs };
    if (nextWs.mode === 'fixed') {
      patch.workStartTime = nextWs.fixed.startTime;
      patch.workEndTime = nextWs.fixed.endTime;
      patch.breakMinutes = nextWs.fixed.breakMinutes;
      patch.weeklyWorkDays = nextWs.fixed.workdays.length;
      if (settings.alarm) {
        patch.alarm = {
          ...settings.alarm,
          daysOfWeek: nextWs.fixed.workdays,
        };
      }
    }
    await updateSettings(patch);
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 2200);
  };

  const handleModeChange = (mode: WorkScheduleMode) => {
    void persistSchedule({ ...ws, mode });
  };

  const handleFixedField = <K extends keyof WorkScheduleSettings['fixed']>(
    field: K,
    value: WorkScheduleSettings['fixed'][K]
  ) => {
    const next: WorkScheduleSettings = {
      ...ws,
      fixed: { ...ws.fixed, [field]: value },
    };
    void persistSchedule(next);
  };

  const toggleFixedWorkday = (isoDay: number) => {
    const exists = ws.fixed.workdays.includes(isoDay);
    if (exists && ws.fixed.workdays.length <= 1) return;
    const nextDays = exists
      ? ws.fixed.workdays.filter((d) => d !== isoDay)
      : [...ws.fixed.workdays, isoDay].sort((a, b) => a - b);
    handleFixedField('workdays', nextDays);
  };

  const handleUpdateShift = (id: string, patch: Partial<ShiftTemplate>) => {
    const nextShifts = ws.shifts.map((s) => (s.id === id ? { ...s, ...patch } : s));
    void persistSchedule({ ...ws, shifts: nextShifts });
  };

  const handleAddShift = () => {
    const newId = `shift_${Date.now().toString(36)}`;
    const nextShift: ShiftTemplate = {
      id: newId,
      name: `${t.workSchedule.modeShift.split(' ')[0]} ${ws.shifts.length + 1}`,
      startTime: '08:00',
      endTime: '16:00',
      breakMinutes: 45,
    };
    void persistSchedule({ ...ws, shifts: [...ws.shifts, nextShift] });
  };

  const handleDeleteShift = (id: string) => {
    if (ws.shifts.length <= 1) return;
    const remaining = ws.shifts.filter((s) => s.id !== id);
    const fallbackId = remaining[0].id;
    const nextWeekly = { ...ws.weeklyShiftMap };
    for (const d of ISO_WEEKDAYS) {
      if (nextWeekly[d] === id) nextWeekly[d] = fallbackId;
    }
    const nextSteps = ws.cycleSteps.map((st) =>
      st.type === 'shift' && st.shiftId === id ? { ...st, shiftId: fallbackId } : st
    );
    void persistSchedule({
      ...ws,
      shifts: remaining,
      weeklyShiftMap: nextWeekly,
      cycleSteps: nextSteps,
    });
  };

  const handleAssignmentMode = (mode: ShiftAssignmentMode) => {
    void persistSchedule({ ...ws, shiftAssignmentMode: mode });
  };

  const handleUpdateCycleStep = (id: string, patch: Partial<ShiftCycleStep>) => {
    const nextSteps = ws.cycleSteps.map((st) => (st.id === id ? { ...st, ...patch } : st));
    void persistSchedule({ ...ws, cycleSteps: nextSteps });
  };

  const handleAddCycleStep = (type: 'shift' | 'off') => {
    const step: ShiftCycleStep = {
      id: `step_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      shiftId: type === 'shift' ? ws.shifts[0]?.id : undefined,
      daysCount: 1,
    };
    void persistSchedule({ ...ws, cycleSteps: [...ws.cycleSteps, step] });
  };

  const handleDeleteCycleStep = (id: string) => {
    if (ws.cycleSteps.length <= 1) return;
    void persistSchedule({
      ...ws,
      cycleSteps: ws.cycleSteps.filter((st) => st.id !== id),
    });
  };

  const handleWeeklyMapChange = (isoDay: number, val: string) => {
    void persistSchedule({
      ...ws,
      weeklyShiftMap: { ...ws.weeklyShiftMap, [isoDay]: val },
    });
  };

  const handleFlexibleTargetChange = (raw: string) => {
    const parsed = parseLocaleNumber(raw);
    if (parsed === null || parsed < 1 || parsed > 24) return;
    void persistSchedule({
      ...ws,
      flexible: { ...ws.flexible, targetDailyHours: parsed },
    });
  };

  const handleFlexibleRuleChange = (
    isoDay: number,
    patch: Partial<WorkScheduleSettings['flexible']['weekdayRules'][number]>
  ) => {
    const current = ws.flexible.weekdayRules[isoDay] ?? {
      enabled: false,
      startTime: '09:00',
      endTime: '18:00',
      breakMinutes: 60,
    };
    void persistSchedule({
      ...ws,
      flexible: {
        ...ws.flexible,
        weekdayRules: {
          ...ws.flexible.weekdayRules,
          [isoDay]: { ...current, ...patch },
        },
      },
    });
  };

  const totalCycleDays = useMemo(
    () => ws.cycleSteps.reduce((acc, st) => acc + Math.max(1, st.daysCount), 0),
    [ws.cycleSteps]
  );

  const preview14Days = useMemo(() => {
    const today = getTodayDateString();
    const previewSettings = { ...settings, workSchedule: ws };
    const list: Array<{
      date: string;
      weekdayLabel: string;
      plan: ReturnType<typeof resolvePlannedScheduleForDate>;
    }> = [];
    for (let i = 0; i < 14; i++) {
      const d = addDaysToIsoDate(today, i);
      const isoWd = getIsoWeekdayForDate(d);
      const weekdayLabel = t.calendar.weekdays[isoWd - 1] ?? '';
      list.push({
        date: d,
        weekdayLabel,
        plan: resolvePlannedScheduleForDate(d, previewSettings),
      });
    }
    return list;
  }, [settings, ws, t.calendar.weekdays]);

  const fixedOvernight = isOvernightTimeRange(ws.fixed.startTime, ws.fixed.endTime);
  const fixedNetMinutes = computeNetShiftMinutes(
    ws.fixed.startTime,
    ws.fixed.endTime,
    ws.fixed.breakMinutes
  );

  return (
    <div className="space-y-4">
      {/* Mode Selection Card */}
      <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
              <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                {t.workSchedule.modeLabel}
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#77827B] dark:text-[#929B95] leading-relaxed">
              {t.workSchedule.desc}
            </p>
          </div>
          {savedToast && (
            <span
              data-testid="work-schedule-saved"
              className="inline-flex items-center gap-1 rounded-xl bg-[#159B61]/12 dark:bg-[#39D98A]/15 px-2.5 py-1 text-[11px] font-semibold text-[#159B61] dark:text-[#39D98A] shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{t.workSchedule.savedSuccess}</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {(
            [
              {
                id: 'fixed',
                title: t.workSchedule.modeFixed,
                desc: t.workSchedule.modeFixedDesc,
                icon: Clock,
              },
              {
                id: 'shift',
                title: t.workSchedule.modeShift,
                desc: t.workSchedule.modeShiftDesc,
                icon: Repeat,
              },
              {
                id: 'flexible',
                title: t.workSchedule.modeFlexible,
                desc: t.workSchedule.modeFlexibleDesc,
                icon: SlidersHorizontal,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = ws.mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-schedule-mode={item.id}
                aria-pressed={active}
                onClick={() => handleModeChange(item.id)}
                className={`min-h-[72px] rounded-2xl p-3.5 border text-start transition-colors flex flex-col justify-between gap-1.5 ${
                  active
                    ? 'border-[#159B61] dark:border-[#39D98A] bg-[#159B61]/10 dark:bg-[#39D98A]/12 text-[#17221B] dark:text-[#F4F7F5]'
                    : 'border-[#CFD8D2] dark:border-white/[0.07] bg-[#EEF2EF]/65 dark:bg-[#222925]/60 text-[#17221B] dark:text-[#F4F7F5] hover:bg-[#EEF2EF] dark:hover:bg-[#222925]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active
                          ? 'text-[#159B61] dark:text-[#39D98A]'
                          : 'text-[#77827B] dark:text-[#929B95]'
                      }`}
                    />
                    <span className="text-xs sm:text-sm font-bold truncate">{item.title}</span>
                  </div>
                  {active && (
                    <Check className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
                  )}
                </div>
                <p className="text-[11px] text-[#77827B] dark:text-[#929B95] leading-snug">
                  {item.desc}
                </p>
              </button>
            );
          })}
        </div>

        <div className="rounded-2xl bg-[#EEF2EF]/70 dark:bg-[#222925]/60 border border-[#CFD8D2] dark:border-white/[0.06] px-3.5 py-2.5 flex items-start gap-2.5 text-[11px] text-[#77827B] dark:text-[#929B95]">
          <ShieldAlert className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0 mt-0.5" />
          <span>{t.workSchedule.retroactiveNotice}</span>
        </div>
      </section>

      {/* A. FIXED MODE */}
      {ws.mode === 'fixed' && (
        <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
              {t.workSchedule.fixedTitle}
            </h3>
            <div className="flex items-center gap-2">
              {fixedOvernight && (
                <span className="inline-flex items-center gap-1 rounded-xl bg-[#7C3AED]/12 dark:bg-[#A78BFA]/15 px-2.5 py-1 text-[11px] font-semibold text-[#7C3AED] dark:text-[#A78BFA]">
                  <Moon className="w-3 h-3" />
                  <span>{t.workSchedule.overnightBadge}</span>
                </span>
              )}
              <span className="rounded-xl bg-[#EEF2EF] dark:bg-[#222925] px-2.5 py-1 text-[11px] font-semibold text-[#159B61] dark:text-[#39D98A]">
                {t.workSchedule.netDurationLabel}: {formatDuration(fixedNetMinutes, language)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.workSchedule.startLabel}
              </label>
              <input
                type="time"
                dir="ltr"
                value={ws.fixed.startTime}
                onChange={(e) => handleFixedField('startTime', e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-2.5 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.workSchedule.endLabel}
              </label>
              <input
                type="time"
                dir="ltr"
                value={ws.fixed.endTime}
                onChange={(e) => handleFixedField('endTime', e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-2.5 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.workSchedule.breakLabel}
              </label>
              <NumericInput
                value={String(ws.fixed.breakMinutes)}
                onChange={(v) => {
                  const n = parseLocaleNumber(v);
                  if (n !== null && n >= 0 && n <= 240) {
                    handleFixedField('breakMinutes', Math.round(n));
                  }
                }}
                placeholder="60"
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-2">
              {t.workSchedule.workdaysLabel}
            </label>
            <div className="grid grid-cols-7 gap-1.5">
              {ISO_WEEKDAYS.map((isoDay, idx) => {
                const active = ws.fixed.workdays.includes(isoDay);
                return (
                  <button
                    key={isoDay}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleFixedWorkday(isoDay)}
                    className={`min-h-[44px] rounded-xl border text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[#159B61] dark:border-[#39D98A] bg-[#159B61]/12 dark:bg-[#39D98A]/15 text-[#159B61] dark:text-[#39D98A]'
                        : 'border-[#CFD8D2] dark:border-white/[0.07] bg-[#EEF2EF]/60 dark:bg-[#222925]/60 text-[#77827B] dark:text-[#929B95]'
                    }`}
                  >
                    {t.calendar.weekdays[idx]}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* B. SHIFT MODE */}
      {ws.mode === 'shift' && (
        <>
          {/* Shift Templates Editor (Fully editable, addable, deletable) */}
          <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                  {t.workSchedule.shiftsTitle}
                </h3>
                <p className="mt-0.5 text-xs text-[#77827B] dark:text-[#929B95]">
                  {t.workSchedule.shiftsDesc}
                </p>
              </div>
              <button
                type="button"
                data-testid="add-shift-btn"
                onClick={handleAddShift}
                className="min-h-[40px] px-3 rounded-xl bg-[#159B61]/12 dark:bg-[#39D98A]/15 text-[#159B61] dark:text-[#39D98A] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-85 transition-opacity shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>{t.workSchedule.addShiftBtn}</span>
              </button>
            </div>

            <div className="space-y-3">
              {ws.shifts.map((shift) => {
                const overnight = isOvernightTimeRange(shift.startTime, shift.endTime);
                const netMin = computeNetShiftMinutes(
                  shift.startTime,
                  shift.endTime,
                  shift.breakMinutes
                );
                return (
                  <div
                    key={shift.id}
                    data-shift-card={shift.id}
                    className="rounded-2xl bg-[#EEF2EF]/70 dark:bg-[#222925]/60 border border-[#CFD8D2] dark:border-white/[0.07] p-3.5 space-y-3"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={shift.name}
                        onChange={(e) => handleUpdateShift(shift.id, { name: e.target.value })}
                        placeholder={t.workSchedule.shiftNamePlaceholder}
                        aria-label={t.workSchedule.shiftNameLabel}
                        className="flex-1 min-w-0 min-h-[40px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-3 text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]"
                      />
                      {overnight && (
                        <span className="inline-flex items-center gap-1 rounded-xl bg-[#7C3AED]/12 dark:bg-[#A78BFA]/15 px-2 py-1 text-[10.5px] font-semibold text-[#7C3AED] dark:text-[#A78BFA] shrink-0">
                          <Moon className="w-3 h-3" />
                          <span>{t.workSchedule.overnightBadge}</span>
                        </span>
                      )}
                      {ws.shifts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteShift(shift.id)}
                          aria-label={t.workSchedule.deleteShiftBtn}
                          className="min-h-[40px] min-w-[40px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] text-red-600 dark:text-red-400 flex items-center justify-center shrink-0 hover:bg-red-500/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10.5px] font-medium text-[#77827B] dark:text-[#929B95] mb-1">
                          {t.workSchedule.startLabel}
                        </label>
                        <input
                          type="time"
                          dir="ltr"
                          value={shift.startTime}
                          onChange={(e) =>
                            handleUpdateShift(shift.id, { startTime: e.target.value })
                          }
                          className="w-full min-h-[40px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-2 font-mono text-xs sm:text-sm text-[#17221B] dark:text-[#F4F7F5]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-medium text-[#77827B] dark:text-[#929B95] mb-1">
                          {t.workSchedule.endLabel}
                        </label>
                        <input
                          type="time"
                          dir="ltr"
                          value={shift.endTime}
                          onChange={(e) =>
                            handleUpdateShift(shift.id, { endTime: e.target.value })
                          }
                          className="w-full min-h-[40px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-2 font-mono text-xs sm:text-sm text-[#17221B] dark:text-[#F4F7F5]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-medium text-[#77827B] dark:text-[#929B95] mb-1">
                          {t.workSchedule.breakLabel}
                        </label>
                        <NumericInput
                          value={String(shift.breakMinutes)}
                          onChange={(v) => {
                            const n = parseLocaleNumber(v);
                            if (n !== null && n >= 0 && n <= 240) {
                              handleUpdateShift(shift.id, { breakMinutes: Math.round(n) });
                            }
                          }}
                          className="w-full min-h-[40px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-2.5 font-mono text-xs sm:text-sm text-[#17221B] dark:text-[#F4F7F5]"
                        />
                      </div>
                    </div>

                    <div className="text-[11px] font-medium text-[#159B61] dark:text-[#39D98A]">
                      {t.workSchedule.netDurationLabel}: {formatDuration(netMin, language)}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Shift Assignment Method */}
          <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
              {t.workSchedule.assignmentModeLabel}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'cycle',
                    title: t.workSchedule.assignCycle,
                    desc: t.workSchedule.assignCycleDesc,
                  },
                  {
                    id: 'weekly',
                    title: t.workSchedule.assignWeekly,
                    desc: t.workSchedule.assignWeeklyDesc,
                  },
                  {
                    id: 'daily',
                    title: t.workSchedule.assignDaily,
                    desc: t.workSchedule.assignDailyDesc,
                  },
                ] as const
              ).map((m) => {
                const active = ws.shiftAssignmentMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    data-shift-assign-mode={m.id}
                    aria-pressed={active}
                    onClick={() => handleAssignmentMode(m.id)}
                    className={`min-h-[60px] rounded-2xl p-3 border text-start transition-colors flex flex-col justify-between gap-1 ${
                      active
                        ? 'border-[#159B61] dark:border-[#39D98A] bg-[#159B61]/10 dark:bg-[#39D98A]/12 text-[#17221B] dark:text-[#F4F7F5]'
                        : 'border-[#CFD8D2] dark:border-white/[0.07] bg-[#EEF2EF]/60 dark:bg-[#222925]/60 text-[#17221B] dark:text-[#F4F7F5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">{m.title}</span>
                      {active && (
                        <Check className="w-3.5 h-3.5 text-[#159B61] dark:text-[#39D98A] shrink-0" />
                      )}
                    </div>
                    <span className="text-[10.5px] text-[#77827B] dark:text-[#929B95] leading-snug">
                      {m.desc}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* 1. Cycle Rotation */}
            {ws.shiftAssignmentMode === 'cycle' && (
              <div className="space-y-4 pt-1">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                      {t.workSchedule.cycleStartDateLabel}
                    </label>
                    <input
                      type="date"
                      dir="ltr"
                      value={ws.cycleStartDate}
                      onChange={(e) => {
                        if (e.target.value) {
                          void persistSchedule({ ...ws, cycleStartDate: e.target.value });
                        }
                      }}
                      className="w-full sm:w-52 min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
                    />
                  </div>
                  <span className="rounded-xl bg-[#159B61]/10 dark:bg-[#39D98A]/12 px-3 py-1.5 text-xs font-semibold text-[#159B61] dark:text-[#39D98A] self-start sm:self-auto">
                    {formatTemplate(t.workSchedule.totalCycleDays, { days: totalCycleDays })}
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                      {t.workSchedule.cycleStepsTitle}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleAddCycleStep('shift')}
                        className="min-h-[34px] px-2.5 rounded-xl bg-[#159B61]/12 dark:bg-[#39D98A]/15 text-[#159B61] dark:text-[#39D98A] text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t.workSchedule.addShiftStepBtn}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddCycleStep('off')}
                        className="min-h-[34px] px-2.5 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.08] text-[#17221B] dark:text-[#F4F7F5] text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t.workSchedule.addOffStepBtn}</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {ws.cycleSteps.map((step, idx) => (
                      <div
                        key={step.id}
                        className="rounded-2xl bg-[#EEF2EF]/70 dark:bg-[#222925]/60 border border-[#CFD8D2] dark:border-white/[0.07] px-3 py-2.5 flex items-center gap-2"
                      >
                        <span className="font-mono text-xs font-bold text-[#77827B] dark:text-[#929B95] w-5 shrink-0">
                          {idx + 1}.
                        </span>
                        <select
                          value={step.type === 'off' ? '__off__' : step.shiftId ?? ws.shifts[0]?.id}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === '__off__') {
                              handleUpdateCycleStep(step.id, { type: 'off', shiftId: undefined });
                            } else {
                              handleUpdateCycleStep(step.id, { type: 'shift', shiftId: val });
                            }
                          }}
                          className="flex-1 min-w-0 min-h-[40px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-2.5 text-xs sm:text-sm font-medium text-[#17221B] dark:text-[#F4F7F5]"
                        >
                          {ws.shifts.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.startTime}–{s.endTime})
                            </option>
                          ))}
                          <option value="__off__">{t.workSchedule.offDayLabel}</option>
                        </select>

                        <div className="flex items-center gap-1 shrink-0">
                          <NumericInput
                            value={String(step.daysCount)}
                            onChange={(v) => {
                              const n = parseLocaleNumber(v);
                              if (n !== null && n >= 1 && n <= 31) {
                                handleUpdateCycleStep(step.id, { daysCount: Math.round(n) });
                              }
                            }}
                            className="w-14 min-h-[40px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-2 text-center font-mono text-xs sm:text-sm text-[#17221B] dark:text-[#F4F7F5]"
                          />
                          <span className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                            {t.workSchedule.daysCountLabel}
                          </span>
                        </div>

                        {ws.cycleSteps.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCycleStep(step.id)}
                            aria-label={t.workSchedule.deleteShiftBtn}
                            className="min-h-[40px] min-w-[36px] rounded-xl text-red-600 dark:text-red-400 flex items-center justify-center shrink-0 hover:bg-red-500/10"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* 14-day Preview */}
                <div className="pt-2 border-t border-[#D7E0DA] dark:border-white/[0.06] space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                    <CalendarDays className="w-3.5 h-3.5 text-[#159B61] dark:text-[#39D98A]" />
                    <span>{t.workSchedule.cyclePreviewTitle}</span>
                  </div>
                  <div
                    data-testid="cycle-preview-14"
                    className="grid grid-cols-2 sm:grid-cols-7 gap-1.5"
                  >
                    {preview14Days.map((item) => {
                      const isOff = !item.plan.isWorkday;
                      return (
                        <div
                          key={item.date}
                          className={`rounded-xl px-2.5 py-2 border text-[11px] ${
                            isOff
                              ? 'border-[#CFD8D2] dark:border-white/[0.06] bg-[#EEF2EF]/50 dark:bg-[#222925]/40 text-[#77827B] dark:text-[#929B95]'
                              : item.plan.isOvernight
                              ? 'border-[#7C3AED]/30 bg-[#7C3AED]/8 text-[#17221B] dark:text-[#F4F7F5]'
                              : 'border-[#159B61]/30 bg-[#159B61]/8 text-[#17221B] dark:text-[#F4F7F5]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 font-mono text-[10px] opacity-80">
                            <span>{item.date.slice(5).split('-').reverse().join('.')}</span>
                            <span>{item.weekdayLabel}</span>
                          </div>
                          <div className="font-semibold truncate mt-0.5">
                            {isOff ? t.workSchedule.offDayLabel : item.plan.label || t.common.normal}
                          </div>
                          {!isOff && (
                            <div dir="ltr" className="font-mono text-[10px] opacity-80 truncate">
                              {item.plan.startTime}–{item.plan.endTime}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* 2. Weekly Shift Map */}
            {ws.shiftAssignmentMode === 'weekly' && (
              <div className="space-y-2 pt-1">
                <span className="block text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                  {t.workSchedule.weeklyMapTitle}
                </span>
                <div className="space-y-2">
                  {ISO_WEEKDAYS.map((isoDay, idx) => (
                    <div
                      key={isoDay}
                      className="rounded-2xl bg-[#EEF2EF]/70 dark:bg-[#222925]/60 border border-[#CFD8D2] dark:border-white/[0.07] px-3 py-2 flex items-center justify-between gap-3"
                    >
                      <span className="text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5] w-16 shrink-0">
                        {t.calendar.weekdays[idx]}
                      </span>
                      <select
                        value={ws.weeklyShiftMap[isoDay] ?? 'off'}
                        onChange={(e) => handleWeeklyMapChange(isoDay, e.target.value)}
                        className="flex-1 min-w-0 min-h-[40px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-2.5 text-xs sm:text-sm font-medium text-[#17221B] dark:text-[#F4F7F5]"
                      >
                        {ws.shifts.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.startTime}–{s.endTime})
                          </option>
                        ))}
                        <option value="off">{t.workSchedule.offDayLabel}</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 3. Daily Mode Notice */}
            {ws.shiftAssignmentMode === 'daily' && (
              <div className="rounded-2xl bg-[#159B61]/8 dark:bg-[#39D98A]/10 border border-[#159B61]/25 px-3.5 py-3 text-xs text-[#17221B] dark:text-[#F4F7F5]">
                {t.workSchedule.dailyNotice}
              </div>
            )}
          </section>
        </>
      )}

      {/* C. FLEXIBLE MODE */}
      {ws.mode === 'flexible' && (
        <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                {t.workSchedule.flexibleTitle}
              </h3>
              <p className="mt-0.5 text-xs text-[#77827B] dark:text-[#929B95]">
                {t.workSchedule.flexibleDesc}
              </p>
            </div>
            <div className="w-full sm:w-44 shrink-0">
              <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1">
                {t.workSchedule.targetDailyHoursLabel}
              </label>
              <NumericInput
                allowDecimal
                value={String(ws.flexible.targetDailyHours)}
                onChange={handleFlexibleTargetChange}
                className="w-full min-h-[40px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            {ISO_WEEKDAYS.map((isoDay, idx) => {
              const rule = ws.flexible.weekdayRules[isoDay] ?? {
                enabled: false,
                startTime: '09:00',
                endTime: '18:00',
                breakMinutes: 60,
              };
              const overnight = rule.enabled && isOvernightTimeRange(rule.startTime, rule.endTime);
              const netMin = rule.enabled
                ? computeNetShiftMinutes(rule.startTime, rule.endTime, rule.breakMinutes)
                : 0;
              return (
                <div
                  key={isoDay}
                  className="rounded-2xl bg-[#EEF2EF]/70 dark:bg-[#222925]/60 border border-[#CFD8D2] dark:border-white/[0.07] p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={rule.enabled}
                      onClick={() => handleFlexibleRuleChange(isoDay, { enabled: !rule.enabled })}
                      className="flex items-center gap-2.5 min-h-[36px]"
                    >
                      <span
                        className={`w-9 h-5 rounded-full inline-flex items-center transition-colors ${
                          rule.enabled
                            ? 'bg-[#159B61] dark:bg-[#39D98A]'
                            : 'bg-[#CBD5CF] dark:bg-white/[0.16]'
                        }`}
                      >
                        <span
                          className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                            rule.enabled ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0.5 rtl:-translate-x-0.5'
                          }`}
                        />
                      </span>
                      <span className="text-xs sm:text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]">
                        {t.calendar.weekdays[idx]}
                      </span>
                    </button>

                    <div className="flex items-center gap-2">
                      {overnight && (
                        <span className="rounded-lg bg-[#7C3AED]/12 px-2 py-0.5 text-[10px] font-semibold text-[#7C3AED] dark:text-[#A78BFA]">
                          {t.workSchedule.overnightBadge}
                        </span>
                      )}
                      <span className="text-[11px] font-medium text-[#77827B] dark:text-[#929B95]">
                        {rule.enabled ? formatDuration(netMin, language) : t.workSchedule.offDayLabel}
                      </span>
                    </div>
                  </div>

                  {rule.enabled && (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-[#77827B] dark:text-[#929B95] mb-1">
                          {t.workSchedule.startLabel}
                        </label>
                        <input
                          type="time"
                          dir="ltr"
                          value={rule.startTime}
                          onChange={(e) =>
                            handleFlexibleRuleChange(isoDay, { startTime: e.target.value })
                          }
                          className="w-full min-h-[38px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-2 font-mono text-xs text-[#17221B] dark:text-[#F4F7F5]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#77827B] dark:text-[#929B95] mb-1">
                          {t.workSchedule.endLabel}
                        </label>
                        <input
                          type="time"
                          dir="ltr"
                          value={rule.endTime}
                          onChange={(e) =>
                            handleFlexibleRuleChange(isoDay, { endTime: e.target.value })
                          }
                          className="w-full min-h-[38px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-2 font-mono text-xs text-[#17221B] dark:text-[#F4F7F5]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#77827B] dark:text-[#929B95] mb-1">
                          {t.workSchedule.breakLabel}
                        </label>
                        <NumericInput
                          value={String(rule.breakMinutes)}
                          onChange={(v) => {
                            const n = parseLocaleNumber(v);
                            if (n !== null && n >= 0 && n <= 240) {
                              handleFlexibleRuleChange(isoDay, { breakMinutes: Math.round(n) });
                            }
                          }}
                          className="w-full min-h-[38px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-2 font-mono text-xs text-[#17221B] dark:text-[#F4F7F5]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};

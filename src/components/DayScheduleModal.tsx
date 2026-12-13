import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Check, Moon, RotateCcw, X } from 'lucide-react';
import { useMesai } from '../context/MesaiContext';
import { adService } from '../services/adService';
import { DayScheduleOverride, DayScheduleOverrideKind } from '../types/mesai';
import { formatDuration, formatLocalizedDate } from '../utils/calculations';
import {
  computeNetShiftMinutes,
  isOvernightTimeRange,
  normalizeWorkScheduleSettings,
  resolvePlannedScheduleForDate,
} from '../utils/workSchedule';
import { NumericInput, parseLocaleNumber } from './NumericInput';

interface DayScheduleModalProps {
  isOpen: boolean;
  date: string;
  onClose: () => void;
}

export const DayScheduleModal: React.FC<DayScheduleModalProps> = ({ isOpen, date, onClose }) => {
  const { settings, updateSettings, language, t } = useMesai();

  const ws = useMemo(
    () => normalizeWorkScheduleSettings(settings.workSchedule, settings),
    [settings]
  );

  const existingOverride = settings.dayScheduleOverrides?.[date];
  const basePlan = useMemo(
    () => resolvePlannedScheduleForDate(date, settings),
    [date, settings]
  );

  const [kind, setKind] = useState<DayScheduleOverrideKind>('shift');
  const [shiftId, setShiftId] = useState<string>(ws.shifts[0]?.id ?? '');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('18:00');
  const [breakMinutes, setBreakMinutes] = useState('60');
  const [note, setNote] = useState('');

  useEffect(() => {
    adService.setBannerSuppressed('day-schedule-modal', isOpen);
    return () => {
      adService.setBannerSuppressed('day-schedule-modal', false);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (existingOverride) {
      setKind(existingOverride.kind);
      setShiftId(existingOverride.shiftId ?? ws.shifts[0]?.id ?? '');
      setStartTime(existingOverride.startTime ?? basePlan.startTime ?? ws.fixed.startTime);
      setEndTime(existingOverride.endTime ?? basePlan.endTime ?? ws.fixed.endTime);
      setBreakMinutes(
        String(existingOverride.breakMinutes ?? basePlan.breakMinutes ?? ws.fixed.breakMinutes)
      );
      setNote(existingOverride.note ?? '');
    } else {
      const initialKind: DayScheduleOverrideKind =
        basePlan.kind === 'leave'
          ? 'leave'
          : basePlan.kind === 'holiday'
          ? 'holiday'
          : basePlan.kind === 'off'
          ? 'off'
          : basePlan.shiftId
          ? 'shift'
          : 'custom';
      setKind(initialKind);
      setShiftId(basePlan.shiftId ?? ws.shifts[0]?.id ?? '');
      setStartTime(basePlan.startTime || ws.fixed.startTime);
      setEndTime(basePlan.endTime || ws.fixed.endTime);
      setBreakMinutes(String(basePlan.breakMinutes ?? ws.fixed.breakMinutes));
      setNote('');
    }
  }, [isOpen, existingOverride, basePlan, ws]);

  if (!isOpen) return null;

  const customOvernight = isOvernightTimeRange(startTime, endTime);
  const parsedBreak = parseLocaleNumber(breakMinutes) ?? 0;
  const customNetMin = computeNetShiftMinutes(startTime, endTime, Math.max(0, parsedBreak));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextOverride: DayScheduleOverride = {
      date,
      kind,
      ...(note.trim() ? { note: note.trim() } : {}),
    };

    if (kind === 'shift') {
      const chosen = ws.shifts.find((s) => s.id === shiftId) ?? ws.shifts[0];
      if (chosen) {
        nextOverride.shiftId = chosen.id;
        nextOverride.label = chosen.name;
        nextOverride.startTime = chosen.startTime;
        nextOverride.endTime = chosen.endTime;
        nextOverride.breakMinutes = chosen.breakMinutes;
      }
    } else if (kind === 'custom') {
      nextOverride.startTime = startTime;
      nextOverride.endTime = endTime;
      nextOverride.breakMinutes = Math.max(0, Math.min(240, Math.round(parsedBreak)));
    } else if (kind === 'leave') {
      nextOverride.label = t.workSchedule.calendarKindLeave;
    } else if (kind === 'holiday') {
      nextOverride.label = t.workSchedule.calendarKindHoliday;
    } else {
      nextOverride.label = t.workSchedule.calendarKindOff;
    }

    const nextOverrides = {
      ...(settings.dayScheduleOverrides ?? {}),
      [date]: nextOverride,
    };
    await updateSettings({ dayScheduleOverrides: nextOverrides });
    onClose();
  };

  const handleResetOverride = async () => {
    const nextOverrides = { ...(settings.dayScheduleOverrides ?? {}) };
    delete nextOverrides[date];
    await updateSettings({ dayScheduleOverrides: nextOverrides });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.workSchedule.calendarPlanTitle}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <form
        onSubmit={(e) => void handleSave(e)}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.1] p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
              <h2 className="text-base font-bold text-[#17221B] dark:text-[#F4F7F5] truncate">
                {t.workSchedule.calendarPlanTitle}
              </h2>
            </div>
            <p className="text-xs text-[#77827B] dark:text-[#929B95] mt-0.5">
              {formatLocalizedDate(date, true, language)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.cancel}
            className="min-h-[38px] min-w-[38px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] text-[#77827B] dark:text-[#929B95] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Kind Selector */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {(
            [
              { id: 'shift', label: t.workSchedule.calendarKindShift },
              { id: 'custom', label: t.workSchedule.calendarKindCustom },
              { id: 'leave', label: t.workSchedule.calendarKindLeave },
              { id: 'holiday', label: t.workSchedule.calendarKindHoliday },
              { id: 'off', label: t.workSchedule.calendarKindOff },
            ] as const
          ).map((opt) => {
            const active = kind === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-day-plan-kind={opt.id}
                aria-pressed={active}
                onClick={() => setKind(opt.id)}
                className={`min-h-[42px] rounded-xl px-3 border text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[#159B61] dark:border-[#39D98A] bg-[#159B61]/12 dark:bg-[#39D98A]/15 text-[#159B61] dark:text-[#39D98A]'
                    : 'border-[#CFD8D2] dark:border-white/[0.08] bg-[#EEF2EF]/65 dark:bg-[#222925]/60 text-[#17221B] dark:text-[#F4F7F5]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Shift Picker */}
        {kind === 'shift' && (
          <div className="space-y-2">
            {ws.shifts.map((shift) => {
              const active = shiftId === shift.id;
              const overnight = isOvernightTimeRange(shift.startTime, shift.endTime);
              const netMin = computeNetShiftMinutes(
                shift.startTime,
                shift.endTime,
                shift.breakMinutes
              );
              return (
                <button
                  key={shift.id}
                  type="button"
                  data-pick-shift={shift.id}
                  aria-pressed={active}
                  onClick={() => setShiftId(shift.id)}
                  className={`w-full min-h-[52px] rounded-2xl px-3.5 py-2.5 border flex items-center justify-between gap-2 text-start transition-colors ${
                    active
                      ? 'border-[#159B61] dark:border-[#39D98A] bg-[#159B61]/10 dark:bg-[#39D98A]/12'
                      : 'border-[#CFD8D2] dark:border-white/[0.08] bg-[#EEF2EF]/60 dark:bg-[#222925]/60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs sm:text-sm font-bold text-[#17221B] dark:text-[#F4F7F5] truncate">
                        {shift.name}
                      </span>
                      {overnight && (
                        <span className="inline-flex items-center gap-0.5 rounded-lg bg-[#7C3AED]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#7C3AED] dark:text-[#A78BFA]">
                          <Moon className="w-2.5 h-2.5" />
                          <span>{t.workSchedule.overnightBadge}</span>
                        </span>
                      )}
                    </div>
                    <div dir="ltr" className="font-mono text-[11px] text-[#77827B] dark:text-[#929B95]">
                      {shift.startTime} – {shift.endTime} · {formatDuration(netMin, language)}
                    </div>
                  </div>
                  {active && (
                    <Check className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Custom Hours */}
        {kind === 'custom' && (
          <div className="rounded-2xl bg-[#EEF2EF]/70 dark:bg-[#222925]/60 border border-[#CFD8D2] dark:border-white/[0.07] p-3.5 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10.5px] font-medium text-[#77827B] dark:text-[#929B95] mb-1">
                  {t.workSchedule.startLabel}
                </label>
                <input
                  type="time"
                  dir="ltr"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-2 font-mono text-xs sm:text-sm text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-medium text-[#77827B] dark:text-[#929B95] mb-1">
                  {t.workSchedule.endLabel}
                </label>
                <input
                  type="time"
                  dir="ltr"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-2 font-mono text-xs sm:text-sm text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-medium text-[#77827B] dark:text-[#929B95] mb-1">
                  {t.workSchedule.breakLabel}
                </label>
                <NumericInput
                  value={breakMinutes}
                  onChange={setBreakMinutes}
                  className="w-full min-h-[42px] rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-2.5 font-mono text-xs sm:text-sm text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[#159B61] dark:text-[#39D98A]">
                {t.workSchedule.netDurationLabel}: {formatDuration(customNetMin, language)}
              </span>
              {customOvernight && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-[#7C3AED]/12 px-2 py-0.5 font-semibold text-[#7C3AED] dark:text-[#A78BFA]">
                  <Moon className="w-3 h-3" />
                  <span>{t.workSchedule.overnightBadge}</span>
                </span>
              )}
            </div>
          </div>
        )}

        {/* Optional Note */}
        <div>
          <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1">
            {t.workSchedule.calendarNoteLabel}
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t.workSchedule.calendarNotePlaceholder}
            className="w-full min-h-[42px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 text-sm text-[#17221B] dark:text-[#F4F7F5]"
          />
        </div>

        {/* Actions */}
        <div className="flex items-center justify-between gap-2 pt-1">
          {existingOverride ? (
            <button
              type="button"
              data-testid="reset-day-plan-btn"
              onClick={() => void handleResetOverride()}
              className="min-h-[44px] px-3.5 rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.08] text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5] inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t.workSchedule.calendarResetBtn}</span>
            </button>
          ) : (
            <span />
          )}

          <button
            type="submit"
            data-testid="save-day-plan-btn"
            className="min-h-[44px] px-5 rounded-2xl bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#0E1310] text-sm font-bold inline-flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>{t.workSchedule.calendarSaveBtn}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

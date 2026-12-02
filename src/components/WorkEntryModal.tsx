import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CalendarDays,
  ChevronRight,
  Clock,
  Trash2,
  X,
} from 'lucide-react';
import { useMesai } from '../context/MesaiContext';
import { formatTemplate } from '../i18n';
import { adService } from '../services/adService';
import { OvertimeCategory, WorkEntryInput, WorkType } from '../types/mesai';
import { NumericInput, parseLocaleNumber } from './NumericInput';
import {
  calculateEntryPreview,
  detectOvertimeCategoryForDate,
  formatCurrency,
  formatDuration,
  formatLocalizedDate,
  formatRatePercentLabel,
  getConfiguredRateForCategory,
  getConfiguredRateForDate,
  getTodayDateString,
  getWorkTypeLabel,
  resolveOvertimeMultiplier,
  timeToMinutes,
} from '../utils/calculations';
import { resolvePlannedScheduleForDate } from '../utils/workSchedule';

type ModalStep = 'choose' | 'overtime' | 'leave';

function minutesToTimeString(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function expandDateRange(startDate: string, endDate: string, maxDays = 60): string[] {
  if (!startDate || !endDate || endDate < startDate) return [];
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return [];

  const cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  const result: string[] = [];

  while (cur.getTime() <= end.getTime()) {
    result.push(cur.toISOString().slice(0, 10));
    if (result.length > maxDays) return result;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return result;
}

export const WorkEntryModal: React.FC = () => {
  const {
    settings,
    entries,
    modalState,
    closeEntryModal,
    addEntry,
    addEntries,
    updateEntry,
    requestDeleteEntry,
    language,
    t,
  } = useMesai();

  const { isOpen, editingEntry, defaultDate } = modalState;

  const [step, setStep] = useState<ModalStep>('choose');
  const [date, setDate] = useState(defaultDate);
  const [leaveStartDate, setLeaveStartDate] = useState(defaultDate);
  const [leaveEndDate, setLeaveEndDate] = useState(defaultDate);

  const [workType, setWorkType] = useState<WorkType>('overtime');
  const [overtimeCategory, setOvertimeCategory] = useState<OvertimeCategory>('weekday');
  const [overtimeRatePercent, setOvertimeRatePercent] = useState<number>(50);
  const [customRateDraft, setCustomRateDraft] = useState<string>('50');
  const [rateManuallyEdited, setRateManuallyEdited] = useState<boolean>(false);
  const [hoursInput, setHoursInput] = useState<string>('2');
  const [minutesInput, setMinutesInput] = useState<string>('0');

  const [startTime, setStartTime] = useState('18:00');
  const [showNotes, setShowNotes] = useState(false);
  const [notes, setNotes] = useState('');

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const findNextFreeStartTime = (targetDate: string, preferredStart: string): string => {
    const dayEntries = entries.filter((e) => e.date === targetDate && e.id !== editingEntry?.id);
    if (dayEntries.length === 0) return preferredStart;
    let latestEnd = timeToMinutes(preferredStart);
    for (const e of dayEntries) {
      if (e.workType === 'paid_leave' || e.workType === 'unpaid_leave') continue;
      const s = timeToMinutes(e.startTime);
      const end = timeToMinutes(e.endTime);
      const absEnd = end < s ? end + 1440 : end;
      if (absEnd > latestEnd && absEnd < 1440) {
        latestEnd = absEnd;
      }
    }
    return minutesToTimeString(latestEnd);
  };

  useEffect(() => {
    if (!isOpen) return;
    setSubmitError(null);

    if (editingEntry) {
      const isEditingLeave =
        editingEntry.workType === 'paid_leave' || editingEntry.workType === 'unpaid_leave';
      setStep(isEditingLeave ? 'leave' : 'overtime');
      setDate(editingEntry.date);
      setLeaveStartDate(editingEntry.date);
      setLeaveEndDate(editingEntry.date);
      setWorkType(editingEntry.workType);
      const detectedCat =
        editingEntry.overtimeCategory ??
        detectOvertimeCategoryForDate(
          editingEntry.date,
          settings.country ?? 'TR',
          editingEntry.workType
        );
      const initialRate =
        typeof editingEntry.overtimeRatePercent === 'number'
          ? editingEntry.overtimeRatePercent
          : typeof editingEntry.appliedOvertimeRatePercent === 'number'
          ? editingEntry.appliedOvertimeRatePercent
          : editingEntry.workType === 'weekend' || editingEntry.workType === 'holiday'
          ? 100
          : 50;
      setOvertimeCategory(detectedCat);
      setOvertimeRatePercent(initialRate);
      setCustomRateDraft(String(initialRate));
      setRateManuallyEdited(true);
      const totalMins = Math.max(0, Math.round(editingEntry.calculatedDurationMinutes));
      setHoursInput(String(Math.floor(totalMins / 60)));
      setMinutesInput(String(totalMins % 60));
      setStartTime(editingEntry.startTime || settings.workEndTime || '18:00');
      setNotes(editingEntry.notes);
      setShowNotes(Boolean(editingEntry.notes));
    } else {
      const targetDate = defaultDate || getTodayDateString();
      const detected = getConfiguredRateForDate(targetDate, settings);
      setStep('choose');
      setDate(targetDate);
      setLeaveStartDate(targetDate);
      setLeaveEndDate(targetDate);
      setWorkType('overtime');
      setOvertimeCategory(detected.category);
      setOvertimeRatePercent(detected.ratePercent);
      setCustomRateDraft(String(detected.ratePercent));
      setRateManuallyEdited(false);
      setHoursInput('2');
      setMinutesInput('0');
      const targetPlan = resolvePlannedScheduleForDate(targetDate, settings);
      const preferredStart =
        targetPlan.isWorkday && targetPlan.endTime
          ? targetPlan.endTime
          : settings.workEndTime || '18:00';
      setStartTime(findNextFreeStartTime(targetDate, preferredStart));
      setNotes('');
      setShowNotes(false);
    }
  }, [isOpen, editingEntry, defaultDate, settings]);

  const parsedHours = useMemo(() => {
    if (hoursInput.trim() === '') return 0;
    const n = parseLocaleNumber(hoursInput);
    if (n === null || !Number.isFinite(n)) return NaN;
    return Math.trunc(n);
  }, [hoursInput]);

  const parsedMinutes = useMemo(() => {
    if (minutesInput.trim() === '') return 0;
    const n = parseLocaleNumber(minutesInput);
    if (n === null || !Number.isFinite(n)) return NaN;
    return Math.trunc(n);
  }, [minutesInput]);

  const totalOvertimeMinutes = useMemo(() => {
    if (Number.isNaN(parsedHours) || Number.isNaN(parsedMinutes)) return -1;
    if (parsedHours < 0 || parsedHours > 24) return -1;
    if (parsedMinutes < 0 || parsedMinutes > 59) return -1;
    const total = parsedHours * 60 + parsedMinutes;
    if (total < 1 || total > 1440) return -1;
    return total;
  }, [parsedHours, parsedMinutes]);

  const leaveDates = useMemo(() => {
    if (editingEntry) return date ? [date] : [];
    return expandDateRange(leaveStartDate, leaveEndDate, 61);
  }, [editingEntry, date, leaveStartDate, leaveEndDate]);

  const effectiveOvertimeStart = useMemo(() => {
    if (editingEntry) return startTime;
    return findNextFreeStartTime(date, settings.workEndTime || '18:00');
  }, [editingEntry, startTime, date, settings.workEndTime, entries]);

  const isLeaveStep = step === 'leave';

  const inputPayload: WorkEntryInput = useMemo(() => {
    if (isLeaveStep) {
      const targetDate = editingEntry ? date : leaveStartDate;
      return {
        id: editingEntry?.id,
        date: targetDate,
        startTime: settings.workStartTime || '09:00',
        endTime: settings.workEndTime || '18:00',
        breakMinutes: 0,
        workType: workType === 'unpaid_leave' ? 'unpaid_leave' : 'paid_leave',
        notes,
      };
    }

    const safeMinutes = totalOvertimeMinutes > 0 ? totalOvertimeMinutes : 0;
    const endTimeStr =
      safeMinutes > 0
        ? minutesToTimeString(timeToMinutes(effectiveOvertimeStart) + safeMinutes)
        : effectiveOvertimeStart;

    const targetWorkType: WorkType = editingEntry
      ? workType
      : overtimeCategory === 'holiday'
      ? 'holiday'
      : overtimeCategory === 'saturday' || overtimeCategory === 'sunday'
      ? 'weekend'
      : 'overtime';

    return {
      id: editingEntry?.id,
      date,
      startTime: effectiveOvertimeStart,
      endTime: endTimeStr,
      breakMinutes: 0,
      workType: targetWorkType,
      overtimeRatePercent,
      overtimeCategory,
      manualDurationMinutes: safeMinutes > 0 ? safeMinutes : undefined,
      notes,
    };
  }, [
    isLeaveStep,
    editingEntry,
    date,
    leaveStartDate,
    settings.workStartTime,
    settings.workEndTime,
    workType,
    notes,
    totalOvertimeMinutes,
    effectiveOvertimeStart,
    overtimeRatePercent,
    overtimeCategory,
  ]);

  const preview = useMemo(() => {
    if (!isLeaveStep && totalOvertimeMinutes <= 0) {
      return {
        netMinutes: 0,
        regularMinutes: 0,
        overtimeMinutes: 0,
        estimatedEarnings: 0,
        isOvernight: false,
        isPlanned: date > getTodayDateString(),
        hourlyRate: 0,
        appliedMultiplier: 1,
        isValid: false,
        validationError:
          !Number.isNaN(parsedMinutes) && (parsedMinutes < 0 || parsedMinutes > 59)
            ? t.entryModal.errMinutesRange
            : t.entryModal.errDurationRange,
      };
    }
    return calculateEntryPreview(inputPayload, settings, entries, language);
  }, [
    isLeaveStep,
    totalOvertimeMinutes,
    parsedMinutes,
    date,
    inputPayload,
    settings,
    entries,
    language,
    t.entryModal.errMinutesRange,
    t.entryModal.errDurationRange,
  ]);

  if (!isOpen) return null;

  const handleChooseOvertime = () => {
    setSubmitError(null);
    const detected = getConfiguredRateForDate(date, settings);
    setWorkType('overtime');
    setOvertimeCategory(detected.category);
    setOvertimeRatePercent(detected.ratePercent);
    setCustomRateDraft(String(detected.ratePercent));
    setRateManuallyEdited(false);
    setHoursInput('2');
    setMinutesInput('0');
    setStep('overtime');
  };

  const handleChooseLeave = () => {
    setSubmitError(null);
    setWorkType('paid_leave');
    setLeaveStartDate(date);
    setLeaveEndDate(date);
    setStep('leave');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (step === 'leave') {
      if (editingEntry) {
        if (!date) {
          setSubmitError(t.entryModal.errSelectDate);
          return;
        }
      } else {
        if (!leaveStartDate || !leaveEndDate) {
          setSubmitError(t.entryModal.errSelectDate);
          return;
        }
        if (leaveEndDate < leaveStartDate) {
          setSubmitError(t.entryModal.errLeaveDateOrder);
          return;
        }
        if (leaveDates.length === 0) {
          setSubmitError(t.entryModal.errSelectDate);
          return;
        }
        if (leaveDates.length > 60) {
          setSubmitError(t.entryModal.errLeaveRangeMax);
          return;
        }
      }

      setIsSubmitting(true);
      let savedNewEntry = false;
      try {
        if (editingEntry) {
          await updateEntry(editingEntry.id, inputPayload);
        } else {
          const payloads: WorkEntryInput[] = leaveDates.map((d) => ({
            ...inputPayload,
            date: d,
          }));
          await addEntries(payloads);
          savedNewEntry = true;
        }
        closeEntryModal();
      } catch {
        setSubmitError(t.entryModal.errGenericSave);
        return;
      } finally {
        setIsSubmitting(false);
      }

      if (savedNewEntry) {
        void adService.recordSuccessfulWorkEntrySave();
      }
      return;
    }

    // Overtime save
    if (!date) {
      setSubmitError(t.entryModal.errSelectDate);
      return;
    }
    if (!Number.isNaN(parsedMinutes) && (parsedMinutes < 0 || parsedMinutes > 59)) {
      setSubmitError(t.entryModal.errMinutesRange);
      return;
    }
    if (totalOvertimeMinutes <= 0) {
      setSubmitError(t.entryModal.errDurationRange);
      return;
    }
    if (!preview.isValid) {
      setSubmitError(preview.validationError || t.entryModal.invalidDuration);
      return;
    }

    setIsSubmitting(true);
    let savedNewEntry = false;
    try {
      if (editingEntry) {
        await updateEntry(editingEntry.id, inputPayload);
      } else {
        await addEntry(inputPayload);
        savedNewEntry = true;
      }
      closeEntryModal();
    } catch {
      setSubmitError(t.entryModal.errGenericSave);
      return;
    } finally {
      setIsSubmitting(false);
    }

    if (savedNewEntry) {
      void adService.recordSuccessfulWorkEntrySave();
    }
  };

  const handleDelete = () => {
    if (!editingEntry) return;
    requestDeleteEntry(editingEntry);
  };

  const headerTitle = editingEntry
    ? t.entryModal.editTitle
    : step === 'choose'
    ? t.entryModal.chooseTitle
    : step === 'leave'
    ? t.entryModal.addLeaveTitle
    : t.entryModal.addTitle;

  const leaveDayCount = editingEntry ? 1 : leaveDates.length;
  const isLeaveRangeOverMax = !editingEntry && leaveDates.length > 60;
  const isLeaveDateInvalidOrder = !editingEntry && Boolean(leaveStartDate && leaveEndDate && leaveEndDate < leaveStartDate);
  const totalLeavePreviewEarnings =
    workType === 'unpaid_leave'
      ? preview.estimatedEarnings * Math.max(1, Math.min(60, leaveDayCount || 1))
      : 0;
  const anyPlannedInLeave = editingEntry
    ? date > getTodayDateString()
    : leaveDates.some((d) => d > getTodayDateString());

  const effectiveMultiplier = resolveOvertimeMultiplier(
    overtimeRatePercent,
    settings.overtimeMultiplier
  );
  const rateMultiplierText = `${Math.round(effectiveMultiplier * 100) / 100}x`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4"
      onClick={closeEntryModal}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="entry-modal-title"
        className="w-full sm:max-w-md max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#C8D3CD] dark:border-white/[0.09] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag handle */}
        <div className="sm:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-[#77827B]/30 dark:bg-[#929B95]/30" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-[#D7E0DA] dark:border-white/[0.06]">
          <div className="flex items-center gap-2 min-w-0">
            {!editingEntry && step !== 'choose' && (
              <button
                type="button"
                onClick={() => {
                  setSubmitError(null);
                  setStep('choose');
                }}
                aria-label={t.common.back}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5] hover:opacity-85 transition-opacity shrink-0"
              >
                <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
              </button>
            )}
            <h2
              id="entry-modal-title"
              className="text-base font-bold text-[#17221B] dark:text-[#F4F7F5] truncate"
            >
              {headerTitle}
            </h2>
          </div>

          <button
            type="button"
            onClick={closeEntryModal}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#77827B] dark:text-[#929B95] hover:bg-[#EEF2EF] dark:hover:bg-[#222925] shrink-0"
            aria-label={t.common.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* STEP 1: Initial Choice Screen (ONLY Mesai Ekle & İzin Ekle) */}
        {step === 'choose' && !editingEntry ? (
          <div className="overflow-y-auto px-5 py-5 pb-safe space-y-3.5">
            <div className="flex items-center justify-between gap-2 text-xs text-[#77827B] dark:text-[#929B95]">
              <span>{t.entryModal.chooseSubtitle}</span>
              {date && (
                <span className="font-medium text-[#17221B] dark:text-[#F4F7F5] whitespace-nowrap shrink-0">
                  {formatLocalizedDate(date, false, language)}
                </span>
              )}
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                data-testid="choice-add-overtime"
                onClick={handleChooseOvertime}
                className="w-full rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.08] p-4 flex items-center justify-between gap-3 text-start hover:border-[#159B61]/60 dark:hover:border-[#39D98A]/50 active:scale-[0.99] transition-all"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-[#159B61]/15 dark:bg-[#39D98A]/15 text-[#159B61] dark:text-[#39D98A] flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]">
                      {t.entryModal.chooseOvertimeTitle}
                    </p>
                    <p className="mt-0.5 text-xs text-[#77827B] dark:text-[#929B95]">
                      {t.entryModal.chooseOvertimeDesc}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#77827B] dark:text-[#929B95] shrink-0 rtl:rotate-180" />
              </button>

              <button
                type="button"
                data-testid="choice-add-leave"
                onClick={handleChooseLeave}
                className="w-full rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.08] p-4 flex items-center justify-between gap-3 text-start hover:border-[#2563EB]/60 dark:hover:border-[#60A5FA]/50 active:scale-[0.99] transition-all"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-[#2563EB]/15 dark:bg-[#60A5FA]/15 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
                    <CalendarDays className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]">
                      {t.entryModal.chooseLeaveTitle}
                    </p>
                    <p className="mt-0.5 text-xs text-[#77827B] dark:text-[#929B95]">
                      {t.entryModal.chooseLeaveDesc}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#77827B] dark:text-[#929B95] shrink-0 rtl:rotate-180" />
              </button>
            </div>
          </div>
        ) : step === 'overtime' ? (
          /* STEP 2A: Overtime Form (Mesai Ekle) */
          <form onSubmit={handleSave} className="overflow-y-auto px-5 py-4 space-y-4">
            {/* 1. Tarih */}
            <div>
              <label
                htmlFor="mesai-entry-date"
                className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5"
              >
                {t.entryModal.dateLabel}
              </label>
              <input
                id="mesai-entry-date"
                type="date"
                dir="ltr"
                value={date}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setSubmitError(null);
                  setDate(nextDate);
                  if (!editingEntry && nextDate && !rateManuallyEdited) {
                    const detected = getConfiguredRateForDate(nextDate, settings);
                    setOvertimeCategory(detected.category);
                    setOvertimeRatePercent(detected.ratePercent);
                    setCustomRateDraft(String(detected.ratePercent));
                  }
                }}
                aria-label={t.entryModal.dateAria}
                className="w-full min-h-[46px] rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5] focus:outline-none focus:ring-2 focus:ring-[#159B61] dark:focus:ring-[#39D98A]"
              />
            </div>

            {/* 2. Mesai süresi: Saat + Dakika */}
            <div>
              <span className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.entryModal.overtimeDurationLabel}
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 py-2.5">
                  <label
                    htmlFor="mesai-hours-input"
                    className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95]"
                  >
                    {t.entryModal.hoursInputLabel}
                  </label>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <NumericInput
                      id="mesai-hours-input"
                      aria-label={t.entryModal.hoursInputLabel}
                      value={hoursInput}
                      onChange={(val) => {
                        setSubmitError(null);
                        setHoursInput(val);
                      }}
                      placeholder="0"
                      className="w-full bg-transparent font-mono text-xl font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums focus:outline-none"
                    />
                    <span className="text-xs font-medium text-[#77827B] dark:text-[#929B95] shrink-0">
                      {t.common.hoursShort}
                    </span>
                  </div>
                </div>

                <div className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 py-2.5">
                  <label
                    htmlFor="mesai-minutes-input"
                    className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95]"
                  >
                    {t.entryModal.minutesInputLabel}
                  </label>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <NumericInput
                      id="mesai-minutes-input"
                      aria-label={t.entryModal.minutesInputLabel}
                      value={minutesInput}
                      onChange={(val) => {
                        setSubmitError(null);
                        setMinutesInput(val);
                      }}
                      placeholder="0"
                      className="w-full bg-transparent font-mono text-xl font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums focus:outline-none"
                    />
                    <span className="text-xs font-medium text-[#77827B] dark:text-[#929B95] shrink-0">
                      {t.common.minutesShort}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* 3. Gün Kategorisi & Mesai oranı (%50 / %75 / %100 veya Özel %) */}
            <div className="space-y-2.5">
              <div>
                <span className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.entryModal.categoryLabel}
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'weekday', label: t.entryModal.categoryWeekday },
                      { id: 'saturday', label: t.entryModal.categorySaturday },
                      { id: 'sunday', label: t.entryModal.categorySunday },
                      { id: 'holiday', label: t.entryModal.categoryHoliday },
                    ] as const
                  ).map((cat) => {
                    const active = overtimeCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setOvertimeCategory(cat.id);
                          const configuredRate = getConfiguredRateForCategory(settings, cat.id);
                          setOvertimeRatePercent(configuredRate);
                          setCustomRateDraft(String(configuredRate));
                          setRateManuallyEdited(false);
                        }}
                        className={`min-h-[36px] rounded-xl px-1.5 text-[11px] font-semibold transition-colors truncate ${
                          active
                            ? 'bg-[#159B61]/15 dark:bg-[#39D98A]/15 border border-[#159B61] dark:border-[#39D98A] text-[#159B61] dark:text-[#39D98A]'
                            : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#77827B] dark:text-[#929B95]'
                        }`}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.entryModal.overtimeRateLabel}
                </span>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    data-testid="rate-option-50"
                    onClick={() => {
                      setOvertimeRatePercent(50);
                      setCustomRateDraft('50');
                      setRateManuallyEdited(true);
                    }}
                    className={`min-h-[54px] rounded-2xl px-2 py-2 flex flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors ${
                      overtimeRatePercent === 50
                        ? 'bg-[#D97706] dark:bg-[#F59E0B] text-white dark:text-[#101211]'
                        : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    }`}
                  >
                    <span className="leading-tight text-center">{t.entryModal.rate50Btn}</span>
                    <span dir="ltr" className="font-mono text-[11px] opacity-85">
                      1.5x
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="rate-option-75"
                    onClick={() => {
                      setOvertimeRatePercent(75);
                      setCustomRateDraft('75');
                      setRateManuallyEdited(true);
                    }}
                    className={`min-h-[54px] rounded-2xl px-2 py-2 flex flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors ${
                      overtimeRatePercent === 75
                        ? 'bg-[#DB2777] dark:bg-[#F472B6] text-white dark:text-[#101211]'
                        : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    }`}
                  >
                    <span className="leading-tight text-center">{t.entryModal.rate75Btn}</span>
                    <span dir="ltr" className="font-mono text-[11px] opacity-85">
                      1.75x
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="rate-option-100"
                    onClick={() => {
                      setOvertimeRatePercent(100);
                      setCustomRateDraft('100');
                      setRateManuallyEdited(true);
                    }}
                    className={`min-h-[54px] rounded-2xl px-2 py-2 flex flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors ${
                      overtimeRatePercent === 100
                        ? 'bg-[#7C3AED] dark:bg-[#A78BFA] text-white dark:text-[#101211]'
                        : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    }`}
                  >
                    <span className="leading-tight text-center">{t.entryModal.rate100Btn}</span>
                    <span dir="ltr" className="font-mono text-[11px] opacity-85">
                      2.0x
                    </span>
                  </button>
                </div>

                {/* Özel % mesai oranı girişi */}
                <div className="mt-2 flex items-center justify-between gap-2 rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 py-2">
                  <label
                    htmlFor="mesai-custom-rate-input"
                    className="text-[11px] font-medium text-[#77827B] dark:text-[#929B95]"
                  >
                    {t.entryModal.customRateLabel}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-[#77827B] dark:text-[#929B95]">%</span>
                    <NumericInput
                      id="mesai-custom-rate-input"
                      data-testid="custom-rate-input"
                      allowDecimal
                      value={customRateDraft}
                      onChange={(val) => {
                        setCustomRateDraft(val);
                        setRateManuallyEdited(true);
                        const parsed = parseLocaleNumber(val);
                        if (parsed !== null && parsed >= 0 && parsed <= 1000) {
                          setOvertimeRatePercent(parsed);
                        }
                      }}
                      placeholder="50"
                      className="w-16 text-end bg-transparent font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5] focus:outline-none tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Optional Note Toggle */}
            {!showNotes ? (
              <button
                type="button"
                onClick={() => setShowNotes(true)}
                className="text-xs font-medium text-[#77827B] dark:text-[#929B95] hover:text-[#17221B] dark:hover:text-[#F4F7F5]"
              >
                {t.entryModal.addNoteToggle}
              </button>
            ) : (
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.entryModal.notePlaceholder}
                className="w-full min-h-[42px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 text-sm text-[#17221B] dark:text-[#F4F7F5] placeholder:text-[#77827B]/60 dark:placeholder:text-[#929B95]/60 focus:outline-none focus:ring-2 focus:ring-[#159B61] dark:focus:ring-[#39D98A]"
              />
            )}

            {preview.isPlanned && (
              <div className="flex items-center gap-2 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 py-2 text-xs text-[#77827B] dark:text-[#929B95]">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>{t.entryModal.plannedNotice}</span>
              </div>
            )}

            {/* Clean Calculation Summary */}
            <div className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="text-xs text-[#77827B] dark:text-[#929B95]">
                {preview.isValid
                  ? `${formatDuration(preview.netMinutes, language)} · ${formatRatePercentLabel(
                      overtimeRatePercent,
                      language
                    )} (${rateMultiplierText})`
                  : t.entryModal.invalidDuration}
              </div>
              <div
                dir="ltr"
                data-testid="overtime-preview-amount"
                className="font-mono text-lg font-bold text-[#159B61] dark:text-[#39D98A] tabular-nums"
              >
                {preview.isValid
                  ? `${preview.estimatedEarnings > 0 ? '+' : ''}${formatCurrency(
                      preview.estimatedEarnings,
                      settings.currency,
                      0,
                      language
                    )}`
                  : '—'}
              </div>
            </div>

            {submitError && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">
                {submitError}
              </p>
            )}

            {/* Prominent Primary CTA */}
            <div className="pt-1 pb-safe flex items-center gap-2.5">
              {editingEntry && (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="min-h-[48px] px-4 rounded-2xl text-sm font-medium flex items-center justify-center gap-1.5 transition-colors bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-red-600 dark:text-red-400 hover:bg-red-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{t.common.delete}</span>
                </button>
              )}
              <button
                type="submit"
                data-testid="save-overtime-btn"
                disabled={isSubmitting || !preview.isValid}
                className="flex-1 min-h-[48px] rounded-2xl bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211] font-semibold text-sm disabled:opacity-40 transition-transform active:scale-[0.98]"
              >
                {editingEntry ? t.common.update : t.entryModal.saveOvertimeBtn}
              </button>
            </div>
          </form>
        ) : (
          /* STEP 2B: Leave Form (İzin Ekle) */
          <form onSubmit={handleSave} className="overflow-y-auto px-5 py-4 space-y-4">
            {/* 1. İzin Türü (Ücretli / Ücretsiz) */}
            <div>
              <span className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.entryModal.leaveTypeLabel}
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="leave-type-paid"
                  onClick={() => setWorkType('paid_leave')}
                  className={`min-h-[46px] rounded-2xl px-3 text-xs font-semibold transition-colors ${
                    workType !== 'unpaid_leave'
                      ? 'bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#101211]'
                      : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                  }`}
                >
                  {t.entryModal.subPaidLeave}
                </button>
                <button
                  type="button"
                  data-testid="leave-type-unpaid"
                  onClick={() => setWorkType('unpaid_leave')}
                  className={`min-h-[46px] rounded-2xl px-3 text-xs font-semibold transition-colors ${
                    workType === 'unpaid_leave'
                      ? 'bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#101211]'
                      : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                  }`}
                >
                  {t.entryModal.subUnpaidLeave}
                </button>
              </div>
            </div>

            {/* 2. Tarih veya Tarih Aralığı */}
            {editingEntry ? (
              <div>
                <label
                  htmlFor="leave-edit-date"
                  className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5"
                >
                  {t.entryModal.dateLabel}
                </label>
                <input
                  id="leave-edit-date"
                  type="date"
                  dir="ltr"
                  value={date}
                  onChange={(e) => {
                    setSubmitError(null);
                    setDate(e.target.value);
                  }}
                  aria-label={t.entryModal.dateAria}
                  className="w-full min-h-[46px] rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5] focus:outline-none focus:ring-2 focus:ring-[#2563EB] dark:focus:ring-[#60A5FA]"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="leave-start-date"
                    className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5"
                  >
                    {t.entryModal.leaveStartDate}
                  </label>
                  <input
                    id="leave-start-date"
                    type="date"
                    dir="ltr"
                    value={leaveStartDate}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setSubmitError(null);
                      setLeaveStartDate(nextStart);
                      if (nextStart && (!leaveEndDate || leaveEndDate < nextStart)) {
                        setLeaveEndDate(nextStart);
                      }
                    }}
                    className="w-full min-h-[46px] rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5] focus:outline-none focus:ring-2 focus:ring-[#2563EB] dark:focus:ring-[#60A5FA]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="leave-end-date"
                    className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5"
                  >
                    {t.entryModal.leaveEndDate}
                  </label>
                  <input
                    id="leave-end-date"
                    type="date"
                    dir="ltr"
                    value={leaveEndDate}
                    min={leaveStartDate || undefined}
                    onChange={(e) => {
                      setSubmitError(null);
                      setLeaveEndDate(e.target.value);
                    }}
                    className="w-full min-h-[46px] rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5] focus:outline-none focus:ring-2 focus:ring-[#2563EB] dark:focus:ring-[#60A5FA]"
                  />
                </div>
              </div>
            )}

            {/* Optional Note Toggle */}
            {!showNotes ? (
              <button
                type="button"
                onClick={() => setShowNotes(true)}
                className="text-xs font-medium text-[#77827B] dark:text-[#929B95] hover:text-[#17221B] dark:hover:text-[#F4F7F5]"
              >
                {t.entryModal.addNoteToggle}
              </button>
            ) : (
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.entryModal.notePlaceholder}
                className="w-full min-h-[42px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 text-sm text-[#17221B] dark:text-[#F4F7F5] placeholder:text-[#77827B]/60 dark:placeholder:text-[#929B95]/60 focus:outline-none focus:ring-2 focus:ring-[#2563EB] dark:focus:ring-[#60A5FA]"
              />
            )}

            {anyPlannedInLeave && (
              <div className="flex items-center gap-2 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 py-2 text-xs text-[#77827B] dark:text-[#929B95]">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>{t.entryModal.plannedNotice}</span>
              </div>
            )}

            {/* Leave Summary */}
            <div className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="text-xs text-[#77827B] dark:text-[#929B95]">
                {isLeaveDateInvalidOrder || isLeaveRangeOverMax || leaveDayCount <= 0
                  ? t.entryModal.invalidDuration
                  : `${getWorkTypeLabel(
                      workType === 'unpaid_leave' ? 'unpaid_leave' : 'paid_leave',
                      language
                    )} · ${formatTemplate(t.entryModal.leaveDaysSummary, {
                      days: leaveDayCount,
                    })}`}
              </div>
              <div
                dir="ltr"
                className={`font-mono text-lg font-bold tabular-nums ${
                  totalLeavePreviewEarnings < 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-[#2563EB] dark:text-[#60A5FA]'
                }`}
              >
                {isLeaveDateInvalidOrder || isLeaveRangeOverMax || leaveDayCount <= 0
                  ? '—'
                  : formatCurrency(totalLeavePreviewEarnings, settings.currency, 0, language)}
              </div>
            </div>

            {submitError && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">
                {submitError}
              </p>
            )}

            {/* Action Buttons */}
            <div className="pt-1 pb-safe flex items-center gap-2.5">
              {editingEntry && (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="min-h-[48px] px-4 rounded-2xl text-sm font-medium flex items-center justify-center gap-1.5 transition-colors bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-red-600 dark:text-red-400 hover:bg-red-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{t.common.delete}</span>
                </button>
              )}
              <button
                type="submit"
                data-testid="save-leave-btn"
                disabled={isSubmitting || isLeaveDateInvalidOrder || isLeaveRangeOverMax || leaveDayCount <= 0}
                className="flex-1 min-h-[48px] rounded-2xl bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#101211] font-semibold text-sm disabled:opacity-40 transition-transform active:scale-[0.98]"
              >
                {editingEntry ? t.common.update : t.entryModal.saveLeaveBtn}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

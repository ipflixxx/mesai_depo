import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { APP_ID, APP_VERSION_CODE, APP_VERSION_NAME, DEFAULT_DISTRIBUTION_CHANNEL } from '../config/appInfo';
import { useTheme } from '../hooks/useTheme';
import {
  AppLanguage,
  TranslationSchema,
  getLanguageMeta,
  getTranslations,
  resolveLanguage,
} from '../i18n';
import {
  checkForAndroidUpdate,
  getAppRuntimeInfo,
} from '../services/androidUpdateService';
import {
  saveNativeAlarmConfig,
  syncNativeRecordedDates,
} from '../native/mesaiAlarm';
import {
  loadEntriesSync,
  loadPayrollHistorySync,
  loadSettingsSync,
  storageService,
} from '../services/storageService';
import { CountryManager } from '../country/CountryManager';
import { CurrencyManager } from '../country/CurrencyManager';
import { adService } from '../services/adService';
import {
  CountryCode,
  CountrySettings,
  PayrollRecord,
  UserSettings,
  WorkEntry,
  WorkEntryInput,
} from '../types/mesai';
import { AppRuntimeInfo, UpdateCheckResult } from '../types/update';
import {
  calculateHourlyRate,
  DEFAULT_SETTINGS,
  detectOvertimeCategoryForDate,
  getTodayDateString,
  normalizeOvertimeRates,
  recalculateAllEntries,
  resolveEffectiveEntryRatePercent,
} from '../utils/calculations';
import {
  normalizeDayScheduleOverrides,
  normalizeWorkScheduleSettings,
} from '../utils/workSchedule';

interface EntryModalState {
  isOpen: boolean;
  editingEntry: WorkEntry | null;
  defaultDate: string;
}

interface MesaiContextValue {
  settings: UserSettings;
  entries: WorkEntry[];
  isHydrating: boolean;
  language: AppLanguage;
  locale: string;
  isRtl: boolean;
  t: TranslationSchema;
  setLanguage: (lang: AppLanguage) => Promise<void>;
  country: CountryCode;
  countrySettings: CountrySettings;
  changeCountry: (nextCountry: CountryCode, syncCurrency?: boolean) => Promise<void>;
  updateCountrySettings: (partial: Partial<CountrySettings>) => Promise<void>;
  modalState: EntryModalState;
  pendingDeleteEntry: WorkEntry | null;
  runtimeInfo: AppRuntimeInfo;
  updateResult: UpdateCheckResult | null;
  isCheckingUpdate: boolean;
  isUpdateModalOpen: boolean;
  checkForUpdates: (silent?: boolean) => Promise<UpdateCheckResult>;
  openUpdateModal: () => void;
  closeUpdateModal: () => void;
  openNewEntryModal: (date?: string) => void;
  openEditEntryModal: (entry: WorkEntry) => void;
  closeEntryModal: () => void;
  requestDeleteEntry: (entry: WorkEntry) => void;
  cancelDeleteEntry: () => void;
  confirmDeleteEntry: () => Promise<void>;
  updateSettings: (partial: Partial<UserSettings>) => Promise<void>;
  completeOnboarding: (initialSettings: UserSettings) => Promise<void>;
  addEntry: (input: WorkEntryInput) => Promise<void>;
  addEntries: (inputs: WorkEntryInput[]) => Promise<void>;
  updateEntry: (id: string, input: WorkEntryInput) => Promise<void>;
  deleteEntry: (id: string) => Promise<void>;
  restoreBackup: (newSettings: UserSettings, newEntries: WorkEntry[]) => Promise<void>;
  resetAllData: () => Promise<void>;
  payrollHistory: PayrollRecord[];
  addPayrollRecord: (record: PayrollRecord) => Promise<void>;
  deletePayrollRecord: (id: string) => Promise<void>;
}

const MesaiContext = createContext<MesaiContextValue | null>(null);

export const MesaiProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<UserSettings>(() => loadSettingsSync());
  const [entries, setEntries] = useState<WorkEntry[]>(() => loadEntriesSync());
  const [payrollHistory, setPayrollHistory] = useState<PayrollRecord[]>(() =>
    loadPayrollHistorySync()
  );
  const [isHydrating, setIsHydrating] = useState(true);
  const [modalState, setModalState] = useState<EntryModalState>({
    isOpen: false,
    editingEntry: null,
    defaultDate: getTodayDateString(),
  });
  const [pendingDeleteEntry, setPendingDeleteEntry] = useState<WorkEntry | null>(null);

  const [runtimeInfo, setRuntimeInfo] = useState<AppRuntimeInfo>({
    appId: APP_ID,
    versionName: APP_VERSION_NAME,
    versionCode: APP_VERSION_CODE,
    channel: DEFAULT_DISTRIBUTION_CHANNEL,
    isNativeAndroid: false,
  });
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const initialUpdateCheckedRef = useRef(false);

  const language = useMemo(() => resolveLanguage(settings.language), [settings.language]);
  const languageMeta = useMemo(() => getLanguageMeta(language), [language]);
  const isRtl = languageMeta.dir === 'rtl';
  const t = useMemo(() => getTranslations(language), [language]);
  const country = useMemo<CountryCode>(() => settings.country ?? 'TR', [settings.country]);
  const countrySettings = useMemo<CountrySettings>(
    () => CountryManager.normalizeCountrySettings(settings.countrySettings),
    [settings.countrySettings]
  );

  useTheme(settings.themeMode);

  useEffect(() => {
    document.documentElement.lang = languageMeta.code;
    document.documentElement.dir = languageMeta.dir;
    document.title = t.meta.appTitle;
  }, [languageMeta.code, languageMeta.dir, t.meta.appTitle]);

  useEffect(() => {
    let active = true;
    Promise.all([
      storageService.loadInitial(),
      storageService.loadPayrollHistory(),
    ])
      .then(([{ settings: loadedSettings, entries: loadedEntries }, loadedPayroll]) => {
        if (!active) return;
        setSettings(loadedSettings);
        const synced = recalculateAllEntries(loadedEntries, loadedSettings);
        setEntries(synced);
        setPayrollHistory(loadedPayroll);
      })
      .finally(() => {
        if (active) setIsHydrating(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const lastSyncedAlarmSignatureRef = useRef<string>('');

  useEffect(() => {
    if (isHydrating) return;
    const uniqueDates = Array.from(new Set(entries.map((e) => e.date)));
    void syncNativeRecordedDates(uniqueDates);
    if (settings.alarm) {
      const sig = `${language}:${JSON.stringify(settings.alarm)}`;
      if (lastSyncedAlarmSignatureRef.current !== sig) {
        lastSyncedAlarmSignatureRef.current = sig;
        void saveNativeAlarmConfig(settings.alarm, uniqueDates, language);
      }
    }
  }, [entries, isHydrating, settings.alarm, language]);

  const checkForUpdates = useCallback(
    async (silent = false): Promise<UpdateCheckResult> => {
      setIsCheckingUpdate(true);
      try {
        const info = await getAppRuntimeInfo();
        setRuntimeInfo(info);
        const res = await checkForAndroidUpdate(info, language);
        setUpdateResult(res);
        if (res.hasUpdate) {
          setIsUpdateModalOpen(true);
        } else if (!silent && res.error) {
          // Keep error accessible via updateResult.error for manual check UI
        }
        return res;
      } finally {
        setIsCheckingUpdate(false);
      }
    },
    [language]
  );

  useEffect(() => {
    if (isHydrating || initialUpdateCheckedRef.current) return;
    initialUpdateCheckedRef.current = true;
    void checkForUpdates(true);
    void adService.initAdsIfNeeded();
  }, [isHydrating, checkForUpdates]);

  const openUpdateModal = useCallback(() => {
    if (updateResult?.hasUpdate) {
      setIsUpdateModalOpen(true);
    }
  }, [updateResult]);

  const closeUpdateModal = useCallback(() => {
    if (updateResult?.mandatory) return;
    setIsUpdateModalOpen(false);
  }, [updateResult]);

  const openNewEntryModal = useCallback((date?: string) => {
    setModalState({
      isOpen: true,
      editingEntry: null,
      defaultDate: date || getTodayDateString(),
    });
  }, []);

  const openEditEntryModal = useCallback((entry: WorkEntry) => {
    setModalState({
      isOpen: true,
      editingEntry: entry,
      defaultDate: entry.date,
    });
  }, []);

  const closeEntryModal = useCallback(() => {
    setModalState((prev) => ({ ...prev, isOpen: false, editingEntry: null }));
  }, []);

  const requestDeleteEntry = useCallback((entry: WorkEntry) => {
    setPendingDeleteEntry(entry);
  }, []);

  const cancelDeleteEntry = useCallback(() => {
    setPendingDeleteEntry(null);
  }, []);

  const updateSettings = useCallback(
    async (partial: Partial<UserSettings>) => {
      const normalizedRates = partial.overtimeRates
        ? normalizeOvertimeRates(partial.overtimeRates)
        : settings.overtimeRates;

      // Freeze implicit overtime rate onto legacy entries BEFORE updating overtimeRates or multipliers
      // so past entries never change retroactively when rate preferences change.
      let baseEntries = entries;
      if (
        partial.overtimeRates ||
        partial.overtimeMultiplier !== undefined ||
        partial.weekendMultiplier !== undefined
      ) {
        baseEntries = entries.map((e) => {
          if (e.workType === 'paid_leave' || e.workType === 'unpaid_leave') return e;
          if (
            typeof e.overtimeRatePercent === 'number' ||
            typeof e.appliedOvertimeRatePercent === 'number'
          ) {
            return e;
          }
          const resolvedRate = resolveEffectiveEntryRatePercent(e, settings);
          if (resolvedRate === null) return e;
          return {
            ...e,
            overtimeRatePercent: resolvedRate,
            appliedOvertimeRatePercent: resolvedRate,
          };
        });
      }

      const nextSettings: UserSettings = {
        ...settings,
        ...partial,
        ...(partial.overtimeRates ? { overtimeRates: normalizedRates } : {}),
      };
      setSettings(nextSettings);

      const affectsEntryCalculation =
        partial.monthlySalary !== undefined ||
        partial.dailyWorkHours !== undefined ||
        partial.weeklyWorkDays !== undefined ||
        partial.weeklyWorkHours !== undefined ||
        partial.workStartTime !== undefined ||
        partial.workEndTime !== undefined ||
        partial.breakMinutes !== undefined ||
        partial.overtimeCalculationMode !== undefined ||
        partial.overtimeMultiplier !== undefined ||
        partial.weekendMultiplier !== undefined ||
        partial.currency !== undefined;

      if (affectsEntryCalculation) {
        const recalculated = recalculateAllEntries(baseEntries, nextSettings);
        setEntries(recalculated);
        await Promise.all([
          storageService.saveSettings(nextSettings),
          storageService.saveEntries(recalculated),
        ]);
      } else if (baseEntries !== entries) {
        setEntries(baseEntries);
        await Promise.all([
          storageService.saveSettings(nextSettings),
          storageService.saveEntries(baseEntries),
        ]);
      } else {
        await storageService.saveSettings(nextSettings);
      }
    },
    [settings, entries]
  );

  const setLanguage = useCallback(
    async (nextLang: AppLanguage) => {
      const nextSettings: UserSettings = { ...settings, language: nextLang };
      setSettings(nextSettings);
      await storageService.saveSettings(nextSettings);
    },
    [settings]
  );

  const changeCountry = useCallback(
    async (nextCountry: CountryCode, syncCurrency = true) => {
      const prevCountry = settings.country ?? 'TR';
      const nextCurrency =
        syncCurrency && nextCountry !== 'OTHER'
          ? CurrencyManager.getDefaultCurrencyForCountry(nextCountry)
          : syncCurrency && nextCountry === 'OTHER' && !settings.currency
          ? CurrencyManager.getDefaultCurrencyForCountry(nextCountry)
          : settings.currency;

      // Snapshot original currency and country on all existing entries so historical values are never overwritten
      const preservedEntries = entries.map((e) => ({
        ...e,
        currency: e.currency ?? settings.currency,
        country: e.country ?? prevCountry,
      }));

      const nextSettings: UserSettings = {
        ...settings,
        country: nextCountry,
        currency: nextCurrency,
        countrySettings: CountryManager.normalizeCountrySettings(settings.countrySettings),
      };

      setSettings(nextSettings);
      setEntries(preservedEntries);
      await Promise.all([
        storageService.saveSettings(nextSettings),
        storageService.saveEntries(preservedEntries),
      ]);
    },
    [settings, entries]
  );

  const updateCountrySettings = useCallback(
    async (partial: Partial<CountrySettings>) => {
      const nextCountrySettings = CountryManager.normalizeCountrySettings({
        ...settings.countrySettings,
        ...partial,
      });
      const nextSettings: UserSettings = {
        ...settings,
        countrySettings: nextCountrySettings,
      };
      setSettings(nextSettings);
      await storageService.saveSettings(nextSettings);
    },
    [settings]
  );

  const completeOnboarding = useCallback(async (initialSettings: UserSettings) => {
    const resolvedCountry = initialSettings.country ?? 'TR';
    const finalSettings: UserSettings = {
      ...initialSettings,
      country: resolvedCountry,
      countrySettings: CountryManager.normalizeCountrySettings(initialSettings.countrySettings),
      onboardingCompleted: true,
    };
    setSettings(finalSettings);
    await storageService.saveSettings(finalSettings);
  }, []);

  const addEntries = useCallback(
    async (inputs: WorkEntryInput[]) => {
      if (inputs.length === 0) return;
      const now = new Date().toISOString();
      const activeCountry = settings.country ?? 'TR';
      const currentHourly = calculateHourlyRate(settings);

      const rawEntries: WorkEntry[] = inputs.map((input, idx) => {
        const id =
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 9)}`;

        const isLeave = input.workType === 'paid_leave' || input.workType === 'unpaid_leave';
        const category = isLeave
          ? undefined
          : input.overtimeCategory ??
            detectOvertimeCategoryForDate(input.date, activeCountry, input.workType);
        const appliedRate = isLeave
          ? undefined
          : typeof input.overtimeRatePercent === 'number' &&
            Number.isFinite(input.overtimeRatePercent)
          ? input.overtimeRatePercent
          : category && settings.overtimeRates
          ? settings.overtimeRates[category]
          : undefined;

        return {
          id,
          date: input.date,
          startTime: input.startTime,
          endTime: input.endTime,
          breakMinutes: input.breakMinutes,
          workType: input.workType,
          overtimeRatePercent: appliedRate ?? input.overtimeRatePercent,
          overtimeCategory: category,
          appliedOvertimeRatePercent: appliedRate,
          appliedHourlyRate: currentHourly,
          source: input.source ?? 'manual',
          manualDurationMinutes: input.manualDurationMinutes,
          notes: input.notes.trim(),
          currency: settings.currency,
          country: activeCountry,
          calculatedDurationMinutes: 0,
          overtimeDurationMinutes: 0,
          estimatedEarnings: 0,
          isPlanned: false,
          createdAt: now,
          updatedAt: now,
        };
      });

      const updated = recalculateAllEntries([...entries, ...rawEntries], settings);
      setEntries(updated);
      await storageService.saveEntries(updated);
    },
    [entries, settings]
  );

  const addEntry = useCallback(
    async (input: WorkEntryInput) => {
      await addEntries([input]);
    },
    [addEntries]
  );

  const updateEntry = useCallback(
    async (id: string, input: WorkEntryInput) => {
      const now = new Date().toISOString();
      const activeCountry = settings.country ?? 'TR';
      const currentHourly = calculateHourlyRate(settings);

      const nextRaw = entries.map((e) => {
        if (e.id !== id) return e;
        const isLeave = input.workType === 'paid_leave' || input.workType === 'unpaid_leave';
        const category = isLeave
          ? undefined
          : input.overtimeCategory ??
            e.overtimeCategory ??
            detectOvertimeCategoryForDate(input.date, activeCountry, input.workType);
        const appliedRate = isLeave
          ? undefined
          : typeof input.overtimeRatePercent === 'number' &&
            Number.isFinite(input.overtimeRatePercent)
          ? input.overtimeRatePercent
          : e.appliedOvertimeRatePercent ?? e.overtimeRatePercent;

        return {
          ...e,
          date: input.date,
          startTime: input.startTime,
          endTime: input.endTime,
          breakMinutes: input.breakMinutes,
          workType: input.workType,
          overtimeRatePercent: appliedRate ?? input.overtimeRatePercent,
          overtimeCategory: category,
          appliedOvertimeRatePercent: appliedRate,
          appliedHourlyRate: e.appliedHourlyRate ?? currentHourly,
          manualDurationMinutes: input.manualDurationMinutes,
          notes: input.notes.trim(),
          updatedAt: now,
        };
      });
      const updated = recalculateAllEntries(nextRaw, settings);
      setEntries(updated);
      await storageService.saveEntries(updated);
    },
    [entries, settings]
  );

  const deleteEntry = useCallback(
    async (id: string) => {
      const remaining = entries.filter((e) => e.id !== id);
      const updated = recalculateAllEntries(remaining, settings);
      setEntries(updated);
      await storageService.saveEntries(updated);
    },
    [entries, settings]
  );

  const confirmDeleteEntry = useCallback(async () => {
    if (!pendingDeleteEntry) return;
    const targetId = pendingDeleteEntry.id;
    await deleteEntry(targetId);
    setPendingDeleteEntry(null);
    setModalState((prev) =>
      prev.isOpen && prev.editingEntry?.id === targetId
        ? { ...prev, isOpen: false, editingEntry: null }
        : prev
    );
  }, [pendingDeleteEntry, deleteEntry]);

  const restoreBackup = useCallback(
    async (newSettings: UserSettings, newEntries: WorkEntry[]) => {
      const restoredCountry = CountryManager.isValidCountry(newSettings.country)
        ? newSettings.country
        : 'TR';
      const restoredCurrency = CurrencyManager.isValidCurrency(newSettings.currency)
        ? newSettings.currency
        : CurrencyManager.getDefaultCurrencyForCountry(restoredCountry);
      const cleanSettings: UserSettings = {
        ...DEFAULT_SETTINGS,
        ...newSettings,
        country: restoredCountry,
        currency: restoredCurrency,
        countrySettings: CountryManager.normalizeCountrySettings(newSettings.countrySettings),
        alarm: {
          ...DEFAULT_SETTINGS.alarm!,
          ...(newSettings.alarm ?? {}),
        },
        workSchedule: normalizeWorkScheduleSettings(newSettings.workSchedule, newSettings),
        dayScheduleOverrides: normalizeDayScheduleOverrides(newSettings.dayScheduleOverrides),
        onboardingCompleted: true,
      };
      const recalculated = recalculateAllEntries(newEntries, cleanSettings);
      setSettings(cleanSettings);
      setEntries(recalculated);
      await Promise.all([
        storageService.saveSettings(cleanSettings),
        storageService.saveEntries(recalculated),
      ]);
      const dates = Array.from(new Set(recalculated.map((e) => e.date)));
      await syncNativeRecordedDates(dates);
      if (cleanSettings.alarm) {
        const resolved = resolveLanguage(cleanSettings.language);
        await saveNativeAlarmConfig(cleanSettings.alarm, dates, resolved);
      }
    },
    []
  );

  const addPayrollRecord = useCallback(
    async (record: PayrollRecord) => {
      const next = [record, ...payrollHistory.filter((r) => r.id !== record.id)];
      setPayrollHistory(next);
      await storageService.savePayrollHistory(next);
    },
    [payrollHistory]
  );

  const deletePayrollRecord = useCallback(
    async (id: string) => {
      const next = payrollHistory.filter((r) => r.id !== id);
      setPayrollHistory(next);
      await storageService.savePayrollHistory(next);
    },
    [payrollHistory]
  );

  const resetAllData = useCallback(async () => {
    await storageService.clearAll();
    const freshSettings: UserSettings = { ...DEFAULT_SETTINGS };
    const detectedLang = resolveLanguage(undefined);
    setSettings(freshSettings);
    setEntries([]);
    setPayrollHistory([]);
    await syncNativeRecordedDates([]);
    await saveNativeAlarmConfig(DEFAULT_SETTINGS.alarm!, [], detectedLang);
  }, []);

  return (
    <MesaiContext.Provider
      value={{
        settings,
        entries,
        isHydrating,
        language,
        locale: languageMeta.locale,
        isRtl,
        t,
        setLanguage,
        country,
        countrySettings,
        changeCountry,
        updateCountrySettings,
        modalState,
        pendingDeleteEntry,
        runtimeInfo,
        updateResult,
        isCheckingUpdate,
        isUpdateModalOpen,
        checkForUpdates,
        openUpdateModal,
        closeUpdateModal,
        openNewEntryModal,
        openEditEntryModal,
        closeEntryModal,
        requestDeleteEntry,
        cancelDeleteEntry,
        confirmDeleteEntry,
        updateSettings,
        completeOnboarding,
        addEntry,
        addEntries,
        updateEntry,
        deleteEntry,
        restoreBackup,
        resetAllData,
        payrollHistory,
        addPayrollRecord,
        deletePayrollRecord,
      }}
    >
      {children}
    </MesaiContext.Provider>
  );
};

export function useMesai(): MesaiContextValue {
  const ctx = useContext(MesaiContext);
  if (!ctx) {
    throw new Error('useMesai must be used inside MesaiProvider');
  }
  return ctx;
}

import { CountryManager } from '../country/CountryManager';
import { CurrencyManager } from '../country/CurrencyManager';
import { isSupportedLanguage } from '../i18n';
import {
  CountryCode,
  PayrollRecord,
  PendingLeaveConfirmation,
  UserSettings,
  WorkEntry,
} from '../types/mesai';
import {
  DEFAULT_AUTO_LEAVE,
  DEFAULT_AUTO_OVERTIME,
  DEFAULT_OVERTIME_RATES,
  DEFAULT_SETTINGS,
  DEFAULT_WORKPLACE,
  normalizeOvertimeRates,
} from '../utils/calculations';
import {
  normalizeDayScheduleOverrides,
  normalizeWorkScheduleSettings,
} from '../utils/workSchedule';

const DB_NAME = 'mesai_app_db';
const DB_VERSION = 1;
const STORE_KV = 'kv_store';
const SETTINGS_KEY = 'mesai_user_settings_v1';
const ENTRIES_KEY = 'mesai_work_entries_v1';
const PAYROLL_HISTORY_KEY = 'mesai_payroll_history_v1';
const PENDING_LEAVE_KEY = 'mesai_pending_leave_v1';

export interface StorageRepository {
  loadInitial(): Promise<{ settings: UserSettings; entries: WorkEntry[] }>;
  saveSettings(settings: UserSettings): Promise<void>;
  saveEntries(entries: WorkEntry[]): Promise<void>;
  loadPayrollHistory(): Promise<PayrollRecord[]>;
  savePayrollHistory(records: PayrollRecord[]): Promise<void>;
  loadPendingLeaveConfirmations(): Promise<PendingLeaveConfirmation[]>;
  savePendingLeaveConfirmations(items: PendingLeaveConfirmation[]): Promise<void>;
  clearAll(): Promise<void>;
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDatabase();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readonly');
      const store = tx.objectStore(STORE_KV);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readwrite');
      const store = tx.objectStore(STORE_KV);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbClear(): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function lsGet<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function lsSet<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors cleanly
  }
}

function normalizeLoadedSettings(saved?: Partial<UserSettings> | null): UserSettings {
  const validCountry: CountryCode | undefined = CountryManager.isValidCountry(saved?.country)
    ? saved.country
    : saved?.onboardingCompleted
    ? 'TR'
    : undefined;

  const validCurrency = CurrencyManager.isValidCurrency(saved?.currency)
    ? saved.currency
    : validCountry
    ? CurrencyManager.getDefaultCurrencyForCountry(validCountry)
    : DEFAULT_SETTINGS.currency;

  return {
    ...DEFAULT_SETTINGS,
    ...(saved ?? {}),
    country: validCountry,
    countrySettings: CountryManager.normalizeCountrySettings(saved?.countrySettings),
    currency: validCurrency,
    language: isSupportedLanguage(saved?.language) ? saved.language : undefined,
    alarm: {
      enabled: saved?.alarm?.enabled ?? DEFAULT_SETTINGS.alarm!.enabled,
      hour: saved?.alarm?.hour ?? DEFAULT_SETTINGS.alarm!.hour,
      minute: saved?.alarm?.minute ?? DEFAULT_SETTINGS.alarm!.minute,
      daysOfWeek: Array.isArray(saved?.alarm?.daysOfWeek)
        ? saved.alarm.daysOfWeek
        : DEFAULT_SETTINGS.alarm!.daysOfWeek,
    },
    overtimeRates: normalizeOvertimeRates(saved?.overtimeRates ?? DEFAULT_OVERTIME_RATES),
    workplace: {
      name: typeof saved?.workplace?.name === 'string' ? saved.workplace.name : DEFAULT_WORKPLACE.name,
      latitude:
        typeof saved?.workplace?.latitude === 'number' && Number.isFinite(saved.workplace.latitude)
          ? saved.workplace.latitude
          : null,
      longitude:
        typeof saved?.workplace?.longitude === 'number' && Number.isFinite(saved.workplace.longitude)
          ? saved.workplace.longitude
          : null,
      radiusMeters:
        typeof saved?.workplace?.radiusMeters === 'number' &&
        Number.isFinite(saved.workplace.radiusMeters) &&
        saved.workplace.radiusMeters >= 50
          ? Math.min(2000, Math.round(saved.workplace.radiusMeters))
          : DEFAULT_WORKPLACE.radiusMeters,
    },
    autoOvertime: {
      enabled: Boolean(saved?.autoOvertime?.enabled),
      graceMinutes:
        typeof saved?.autoOvertime?.graceMinutes === 'number' &&
        Number.isFinite(saved.autoOvertime.graceMinutes) &&
        saved.autoOvertime.graceMinutes >= 1
          ? Math.min(60, Math.round(saved.autoOvertime.graceMinutes))
          : DEFAULT_AUTO_OVERTIME.graceMinutes,
      notifyOnStart:
        typeof saved?.autoOvertime?.notifyOnStart === 'boolean'
          ? saved.autoOvertime.notifyOnStart
          : DEFAULT_AUTO_OVERTIME.notifyOnStart,
      notifyOnComplete:
        typeof saved?.autoOvertime?.notifyOnComplete === 'boolean'
          ? saved.autoOvertime.notifyOnComplete
          : DEFAULT_AUTO_OVERTIME.notifyOnComplete,
    },
    autoLeave: {
      enabled: Boolean(saved?.autoLeave?.enabled),
      promptOnUncertain:
        typeof saved?.autoLeave?.promptOnUncertain === 'boolean'
          ? saved.autoLeave.promptOnUncertain
          : DEFAULT_AUTO_LEAVE.promptOnUncertain,
    },
    workSchedule: normalizeWorkScheduleSettings(saved?.workSchedule, {
      workStartTime: saved?.workStartTime ?? DEFAULT_SETTINGS.workStartTime,
      workEndTime: saved?.workEndTime ?? DEFAULT_SETTINGS.workEndTime,
      breakMinutes: saved?.breakMinutes ?? DEFAULT_SETTINGS.breakMinutes,
      weeklyWorkDays: saved?.weeklyWorkDays ?? DEFAULT_SETTINGS.weeklyWorkDays,
      dailyWorkHours: saved?.dailyWorkHours ?? DEFAULT_SETTINGS.dailyWorkHours,
      alarm: saved?.alarm ?? DEFAULT_SETTINGS.alarm,
    }),
    dayScheduleOverrides: normalizeDayScheduleOverrides(saved?.dayScheduleOverrides),
  };
}

export function loadSettingsSync(): UserSettings {
  const saved = lsGet<Partial<UserSettings>>(SETTINGS_KEY);
  return normalizeLoadedSettings(saved);
}

export function loadEntriesSync(): WorkEntry[] {
  const saved = lsGet<WorkEntry[]>(ENTRIES_KEY);
  return Array.isArray(saved) ? saved : [];
}

export function loadPayrollHistorySync(): PayrollRecord[] {
  if (typeof window === 'undefined') return [];
  const saved = lsGet<PayrollRecord[]>(PAYROLL_HISTORY_KEY);
  return Array.isArray(saved) ? saved : [];
}

export function loadPendingLeaveConfirmationsSync(): PendingLeaveConfirmation[] {
  if (typeof window === 'undefined') return [];
  const saved = lsGet<PendingLeaveConfirmation[]>(PENDING_LEAVE_KEY);
  return Array.isArray(saved) ? saved : [];
}

class LocalHybridStorageRepository implements StorageRepository {
  async loadInitial(): Promise<{ settings: UserSettings; entries: WorkEntry[] }> {
    const [idbSettings, idbEntries] = await Promise.all([
      idbGet<Partial<UserSettings>>(SETTINGS_KEY),
      idbGet<WorkEntry[]>(ENTRIES_KEY),
    ]);

    const lsSettings = lsGet<Partial<UserSettings>>(SETTINGS_KEY);
    const lsEntries = lsGet<WorkEntry[]>(ENTRIES_KEY);
    const chosenSettings = idbSettings ?? lsSettings ?? {};
    const mergedSettings = normalizeLoadedSettings(chosenSettings);

    const resolvedEntries: WorkEntry[] = Array.isArray(idbEntries)
      ? idbEntries
      : Array.isArray(lsEntries)
      ? lsEntries
      : [];

    return {
      settings: mergedSettings,
      entries: resolvedEntries,
    };
  }

  async saveSettings(settings: UserSettings): Promise<void> {
    lsSet(SETTINGS_KEY, settings);
    await idbSet(SETTINGS_KEY, settings);
  }

  async saveEntries(entries: WorkEntry[]): Promise<void> {
    lsSet(ENTRIES_KEY, entries);
    await idbSet(ENTRIES_KEY, entries);
  }

  async loadPayrollHistory(): Promise<PayrollRecord[]> {
    const [idbList, lsList] = await Promise.all([
      idbGet<PayrollRecord[]>(PAYROLL_HISTORY_KEY),
      Promise.resolve(lsGet<PayrollRecord[]>(PAYROLL_HISTORY_KEY)),
    ]);
    if (Array.isArray(idbList)) return idbList;
    if (Array.isArray(lsList)) return lsList;
    return [];
  }

  async savePayrollHistory(records: PayrollRecord[]): Promise<void> {
    lsSet(PAYROLL_HISTORY_KEY, records);
    await idbSet(PAYROLL_HISTORY_KEY, records);
  }

  async loadPendingLeaveConfirmations(): Promise<PendingLeaveConfirmation[]> {
    const [idbList, lsList] = await Promise.all([
      idbGet<PendingLeaveConfirmation[]>(PENDING_LEAVE_KEY),
      Promise.resolve(lsGet<PendingLeaveConfirmation[]>(PENDING_LEAVE_KEY)),
    ]);
    if (Array.isArray(idbList)) return idbList;
    if (Array.isArray(lsList)) return lsList;
    return [];
  }

  async savePendingLeaveConfirmations(items: PendingLeaveConfirmation[]): Promise<void> {
    lsSet(PENDING_LEAVE_KEY, items);
    await idbSet(PENDING_LEAVE_KEY, items);
  }

  async clearAll(): Promise<void> {
    try {
      window.localStorage.removeItem(SETTINGS_KEY);
      window.localStorage.removeItem(ENTRIES_KEY);
      window.localStorage.removeItem(PAYROLL_HISTORY_KEY);
      window.localStorage.removeItem(PENDING_LEAVE_KEY);
    } catch {
      // noop
    }
    await idbClear();
  }
}

export const storageService: StorageRepository = new LocalHybridStorageRepository();

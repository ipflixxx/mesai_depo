import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  Bell,
  CalendarCheck2,
  CalendarClock,
  Check,
  ChevronRight,
  Coins,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  Info,
  Landmark,
  Languages,
  Mail,
  MapPin,
  Megaphone,
  Moon,
  Navigation,
  Palette,
  Percent,
  Receipt,
  RefreshCw,
  RotateCcw,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Upload,
  Wallet,
} from 'lucide-react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { AutoLeaveSettingsSection } from '../components/AutoLeaveSettingsSection';
import { AutoOvertimeSettingsSection } from '../components/AutoOvertimeSettingsSection';
import { CountryTaxParamsForm } from '../components/CountryTaxParamsForm';
import { MesaiAlarmSection } from '../components/MesaiAlarmSection';
import { MesaiWordmark } from '../components/MesaiWordmark';
import { NumericInput, parseLocaleNumber } from '../components/NumericInput';
import { OvertimePricingSection } from '../components/OvertimePricingSection';
import { PayrollSettingsSection } from '../components/PayrollSettingsSection';
import { WorkScheduleSettingsSection } from '../components/WorkScheduleSettingsSection';
import { useMesai } from '../context/MesaiContext';
import { COUNTRIES, CountryManager } from '../country/CountryManager';
import { CurrencyManager } from '../country/CurrencyManager';
import { AppLanguage, SUPPORTED_LANGUAGES, formatTemplate } from '../i18n';
import {
  CountryCode,
  CurrencyCode,
  OvertimeCalculationMode,
  SalaryType,
  ThemeMode,
} from '../types/mesai';
import {
  calculateHourlyRate,
  formatCurrency,
  formatRatePercentLabel,
  normalizeOvertimeRates,
} from '../utils/calculations';
import { normalizeWorkScheduleSettings } from '../utils/workSchedule';
import {
  exportEntriesToCSV,
  exportJSONBackup,
  exportMonthlyPDFReport,
  parseAndValidateBackup,
} from '../utils/exportUtils';

type SettingsSectionKey =
  | 'genel'
  | 'dil'
  | 'calisma-duzeni'
  | 'alarm'
  | 'otomatik-mesai'
  | 'otomatik-izin'
  | 'maas'
  | 'ucretlendirme'
  | 'bordro'
  | 'gorunum'
  | 'hakkinda';

const VALID_SECTIONS: ReadonlySet<string> = new Set<SettingsSectionKey>([
  'genel',
  'dil',
  'calisma-duzeni',
  'alarm',
  'otomatik-mesai',
  'otomatik-izin',
  'maas',
  'ucretlendirme',
  'bordro',
  'gorunum',
  'hakkinda',
]);

function formatAlarmTime(hour?: number, minute?: number): string {
  const h = typeof hour === 'number' ? hour : 18;
  const m = typeof minute === 'number' ? minute : 0;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const SettingsPage: React.FC = () => {
  const { section } = useParams<{ section?: string }>();
  const navigate = useNavigate();

  const {
    settings,
    entries,
    country,
    countrySettings,
    changeCountry,
    updateCountrySettings,
    runtimeInfo,
    updateResult,
    isCheckingUpdate,
    checkForUpdates,
    openUpdateModal,
    updateSettings,
    restoreBackup,
    resetAllData,
    payrollHistory,
    language,
    t,
    setLanguage,
  } = useMesai();

  const [form, setForm] = useState(settings);
  const [numericDrafts, setNumericDrafts] = useState(() => ({
    monthlySalary: settings.monthlySalary > 0 ? String(settings.monthlySalary) : '',
    paymentDay: String(settings.paymentDay),
    weeklyWorkDays: String(settings.weeklyWorkDays),
    dailyWorkHours: String(settings.dailyWorkHours),
    weeklyWorkHours: String(settings.weeklyWorkHours),
    breakMinutes: String(settings.breakMinutes),
    overtimeMultiplier: String(settings.overtimeMultiplier),
    weekendMultiplier: String(settings.weekendMultiplier),
  }));
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [salarySavedNotice, setSalarySavedNotice] = useState<string | null>(null);
  const [salaryError, setSalaryError] = useState<string | null>(null);
  const [updateCheckMessage, setUpdateCheckMessage] = useState<string | null>(null);
  const [restoreStatus, setRestoreStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setForm(settings);
    setNumericDrafts({
      monthlySalary: settings.monthlySalary > 0 ? String(settings.monthlySalary) : '',
      paymentDay: String(settings.paymentDay),
      weeklyWorkDays: String(settings.weeklyWorkDays),
      dailyWorkHours: String(settings.dailyWorkHours),
      weeklyWorkHours: String(settings.weeklyWorkHours),
      breakMinutes: String(settings.breakMinutes),
      overtimeMultiplier: String(settings.overtimeMultiplier),
      weekendMultiplier: String(settings.weekendMultiplier),
    });
  }, [settings]);

  useEffect(() => {
    setSalaryError(null);
    setSalarySavedNotice(null);
    setShowCountryPicker(false);
    setConfirmReset(false);
    window.scrollTo({ top: 0 });
  }, [section]);

  const activeSection = (
    section && VALID_SECTIONS.has(section) ? section : undefined
  ) as SettingsSectionKey | undefined;

  const setDraft = (key: keyof typeof numericDrafts, value: string) => {
    setSalaryError(null);
    setNumericDrafts((prev) => ({ ...prev, [key]: value }));
  };

  const handleCountrySelect = async (nextCountry: CountryCode) => {
    setShowCountryPicker(false);
    await changeCountry(nextCountry, true);
  };

  const handleCurrencySelect = async (nextCurrency: CurrencyCode) => {
    setForm((prev) => ({ ...prev, currency: nextCurrency }));
    await updateSettings({ currency: nextCurrency });
  };

  const handleSalaryTypeSelect = async (nextType: SalaryType) => {
    setForm((prev) => ({ ...prev, salaryType: nextType }));
    await updateSettings({ salaryType: nextType });
  };

  const handleSaveSalaryAndWork = async (e: React.FormEvent) => {
    e.preventDefault();
    setSalaryError(null);
    setSalarySavedNotice(null);

    const parsedSalary = parseLocaleNumber(numericDrafts.monthlySalary);
    const parsedPayDay = parseLocaleNumber(numericDrafts.paymentDay);
    const parsedDays = parseLocaleNumber(numericDrafts.weeklyWorkDays);
    const parsedDaily = parseLocaleNumber(numericDrafts.dailyWorkHours);
    const parsedWeekly = parseLocaleNumber(numericDrafts.weeklyWorkHours);
    const parsedBreak = parseLocaleNumber(numericDrafts.breakMinutes);
    const parsedOt = parseLocaleNumber(numericDrafts.overtimeMultiplier);
    const parsedWk = parseLocaleNumber(numericDrafts.weekendMultiplier);

    if (parsedSalary === null || parsedSalary < 0) {
      setSalaryError(t.settings.errors.invalidSalary);
      return;
    }
    if (
      parsedPayDay === null ||
      !Number.isInteger(parsedPayDay) ||
      parsedPayDay < 1 ||
      parsedPayDay > 31
    ) {
      setSalaryError(t.settings.errors.paymentDayRange);
      return;
    }
    if (parsedDays === null || !Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 7) {
      setSalaryError(t.settings.errors.weeklyDaysRange);
      return;
    }
    if (parsedDaily === null || parsedDaily < 1 || parsedDaily > 24) {
      setSalaryError(t.settings.errors.dailyHoursRange);
      return;
    }
    if (parsedWeekly === null || parsedWeekly < 1 || parsedWeekly > 100) {
      setSalaryError(t.settings.errors.weeklyHoursRange);
      return;
    }
    if (parsedBreak === null || parsedBreak < 0 || parsedBreak > 240) {
      setSalaryError(t.settings.errors.breakRange);
      return;
    }
    if (parsedOt === null || parsedOt < 1) {
      setSalaryError(t.settings.errors.otMultiplierMin);
      return;
    }
    if (parsedWk === null || parsedWk < 1) {
      setSalaryError(t.settings.errors.wkMultiplierMin);
      return;
    }

    const currentWs = normalizeWorkScheduleSettings(settings.workSchedule, settings);
    await updateSettings({
      userName: form.userName,
      monthlySalary: parsedSalary,
      paymentDay: parsedPayDay,
      salaryType: form.salaryType,
      weeklyWorkDays: parsedDays,
      dailyWorkHours: parsedDaily,
      weeklyWorkHours: parsedWeekly,
      workStartTime: form.workStartTime,
      workEndTime: form.workEndTime,
      breakMinutes: Math.round(parsedBreak),
      overtimeMultiplier: parsedOt,
      weekendMultiplier: parsedWk,
      overtimeCalculationMode: form.overtimeCalculationMode,
      workSchedule: {
        ...currentWs,
        fixed: {
          ...currentWs.fixed,
          startTime: form.workStartTime,
          endTime: form.workEndTime,
          breakMinutes: Math.round(parsedBreak),
        },
        flexible: {
          ...currentWs.flexible,
          targetDailyHours: parsedDaily,
        },
      },
    });
    setSalarySavedNotice(t.settings.savedSuccess);
    setTimeout(() => setSalarySavedNotice(null), 3000);
  };

  const handleThemeChange = async (mode: ThemeMode) => {
    setForm((prev) => ({ ...prev, themeMode: mode }));
    await updateSettings({ themeMode: mode });
  };

  const handleLanguageChange = async (nextLang: AppLanguage) => {
    setForm((prev) => ({ ...prev, language: nextLang }));
    await setLanguage(nextLang);
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const { settings: nextSettings, entries: nextEntries } = parseAndValidateBackup(
        text,
        language
      );
      await restoreBackup(nextSettings, nextEntries);
      setRestoreStatus({
        type: 'success',
        message: formatTemplate(t.settings.restoreSuccess, { count: nextEntries.length }),
      });
    } catch (err) {
      setRestoreStatus({
        type: 'error',
        message: err instanceof Error ? err.message : t.settings.restoreFailed,
      });
    } finally {
      e.target.value = '';
    }
  };

  const handlePDFReport = () => {
    const now = new Date();
    exportMonthlyPDFReport(entries, settings, now.getFullYear(), now.getMonth(), language);
  };

  const handleCheckUpdate = async () => {
    setUpdateCheckMessage(null);
    const res = await checkForUpdates(false);
    if (res.hasUpdate) {
      setUpdateCheckMessage(
        res.manifest
          ? formatTemplate(t.settings.newVersionFound, { version: res.manifest.versionName })
          : t.settings.playUpdateAvailable
      );
      openUpdateModal();
    } else if (res.error) {
      setUpdateCheckMessage(res.error);
    } else {
      setUpdateCheckMessage(
        formatTemplate(t.settings.upToDate, { version: res.currentVersionName })
      );
    }
  };

  const hourlyRate = calculateHourlyRate({
    ...settings,
    ...form,
    monthlySalary: parseLocaleNumber(numericDrafts.monthlySalary) ?? settings.monthlySalary,
    weeklyWorkHours:
      parseLocaleNumber(numericDrafts.weeklyWorkHours) ?? settings.weeklyWorkHours,
    dailyWorkHours: parseLocaleNumber(numericDrafts.dailyWorkHours) ?? settings.dailyWorkHours,
    weeklyWorkDays: parseLocaleNumber(numericDrafts.weeklyWorkDays) ?? settings.weeklyWorkDays,
  });

  const activeCountryDef = CountryManager.getDefinition(country);
  const selectableCurrencies = CurrencyManager.getSelectableCurrencies(country);

  const activeLanguageNative = useMemo(
    () => SUPPORTED_LANGUAGES.find((l) => l.code === language)?.nativeName ?? language,
    [language]
  );

  const activeThemeLabel = useMemo(() => {
    if (settings.themeMode === 'light') return t.settings.themeLight;
    if (settings.themeMode === 'system') return t.settings.themeSystem;
    return t.settings.themeDark;
  }, [settings.themeMode, t.settings.themeDark, t.settings.themeLight, t.settings.themeSystem]);

  const normalizedRates = normalizeOvertimeRates(settings.overtimeRates);

  const menuItems: readonly {
    id: SettingsSectionKey;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      id: 'genel',
      title: t.settingsMenu.generalTitle,
      subtitle: `${activeCountryDef.flag} ${t.countries.names[country]} · ${settings.currency}`,
      icon: Globe,
    },
    {
      id: 'dil',
      title: t.settingsMenu.languageTitle,
      subtitle: activeLanguageNative,
      icon: Languages,
    },
    {
      id: 'calisma-duzeni',
      title: t.settingsMenu.workScheduleTitle,
      subtitle: (() => {
        const ws = normalizeWorkScheduleSettings(settings.workSchedule, settings);
        if (ws.mode === 'shift') return t.workSchedule.modeShift;
        if (ws.mode === 'flexible') return t.workSchedule.modeFlexible;
        return `${t.workSchedule.modeFixed} · ${ws.fixed.startTime}–${ws.fixed.endTime}`;
      })(),
      icon: CalendarClock,
    },
    {
      id: 'alarm',
      title: t.settingsMenu.alarmTitle,
      subtitle: settings.alarm?.enabled
        ? `${t.alarm.active} · ${formatAlarmTime(settings.alarm.hour, settings.alarm.minute)}`
        : t.alarm.inactive,
      icon: Bell,
    },
    {
      id: 'otomatik-mesai',
      title: t.settingsMenu.autoOvertimeTitle,
      subtitle: settings.autoOvertime?.enabled
        ? settings.workplace?.name?.trim()
          ? `${t.autoTrack.statusActive} · ${settings.workplace.name.trim()}`
          : t.autoTrack.statusActive
        : t.settingsMenu.autoOvertimeSubtitle,
      icon: Navigation,
    },
    {
      id: 'otomatik-izin',
      title: t.settingsMenu.autoLeaveTitle,
      subtitle: settings.autoLeave?.enabled
        ? t.autoTrack.statusActive
        : t.settingsMenu.autoLeaveSubtitle,
      icon: CalendarCheck2,
    },
    {
      id: 'maas',
      title: t.settingsMenu.salaryTitle,
      subtitle:
        settings.monthlySalary > 0
          ? `${formatCurrency(settings.monthlySalary, settings.currency, 0, language)} · ${
              settings.salaryType === 'gross' ? t.common.gross : t.common.net
            }`
          : t.settingsCategories.salaryAndCalcDesc,
      icon: Wallet,
    },
    {
      id: 'ucretlendirme',
      title: t.settingsMenu.overtimePricingTitle,
      subtitle: `${formatRatePercentLabel(normalizedRates.weekday, language)} / ${formatRatePercentLabel(
        normalizedRates.saturday,
        language
      )} / ${formatRatePercentLabel(normalizedRates.sunday, language)} / ${formatRatePercentLabel(
        normalizedRates.holiday,
        language
      )}`,
      icon: Percent,
    },
    {
      id: 'bordro',
      title: t.settingsMenu.payrollTitle,
      subtitle:
        payrollHistory.length > 0
          ? `${t.payroll.historyTitle} (${payrollHistory.length})`
          : t.settingsMenu.payrollSubtitle,
      icon: Receipt,
    },
    {
      id: 'gorunum',
      title: t.settingsMenu.appearanceTitle,
      subtitle: activeThemeLabel,
      icon: Palette,
    },
    {
      id: 'hakkinda',
      title: t.settingsMenu.aboutTitle,
      subtitle: `v${runtimeInfo.versionName} (${runtimeInfo.versionCode})`,
      icon: Info,
    },
  ];

  if (section === 'hesaplama') {
    return <Navigate to="/ayarlar/maas" replace />;
  }

  if (section && !VALID_SECTIONS.has(section)) {
    return <Navigate to="/ayarlar" replace />;
  }

  // =========================================================================
  // MAIN SETTINGS MENU SCREEN (ONLY 6 MENU ROWS)
  // =========================================================================
  if (!activeSection) {
    return (
      <div className="space-y-5">
        <header>
          <h1 className="text-xl sm:text-2xl font-bold text-[#17221B] dark:text-[#F4F7F5] tracking-tight">
            {t.settings.title}
          </h1>
          <p className="text-xs text-[#77827B] dark:text-[#929B95]">{t.settings.subtitle}</p>
        </header>

        <nav
          aria-label={t.settings.title}
          className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] divide-y divide-[#D7E0DA] dark:divide-white/[0.06] overflow-hidden"
        >
          {menuItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                data-settings-row={item.id}
                onClick={() => navigate(`/ayarlar/${item.id}`)}
                className="w-full min-h-[64px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-start hover:bg-[#EEF2EF]/65 dark:hover:bg-[#222925]/65 active:bg-[#EEF2EF] dark:active:bg-[#222925] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-[#159B61]/10 dark:bg-[#39D98A]/12 text-[#159B61] dark:text-[#39D98A] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm sm:text-[15px] font-semibold text-[#17221B] dark:text-[#F4F7F5] truncate">
                      {item.title}
                    </div>
                    <div className="text-xs text-[#77827B] dark:text-[#929B95] truncate mt-0.5">
                      {item.subtitle}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-[#77827B] dark:text-[#929B95] shrink-0 rtl:rotate-180" />
              </button>
            );
          })}
        </nav>
      </div>
    );
  }

  // Subpage metadata for header
  const subpageMeta: Record<SettingsSectionKey, { title: string; subtitle: string }> = {
    genel: {
      title: t.settingsMenu.generalTitle,
      subtitle: t.settingsMenu.generalSubtitle,
    },
    dil: {
      title: t.settingsMenu.languageTitle,
      subtitle: t.settingsMenu.languageSubtitle,
    },
    'calisma-duzeni': {
      title: t.settingsMenu.workScheduleTitle,
      subtitle: t.settingsMenu.workScheduleSubtitle,
    },
    alarm: {
      title: t.settingsMenu.alarmTitle,
      subtitle: t.settingsMenu.alarmSubtitle,
    },
    'otomatik-mesai': {
      title: t.settingsMenu.autoOvertimeTitle,
      subtitle: t.settingsMenu.autoOvertimeSubtitle,
    },
    'otomatik-izin': {
      title: t.settingsMenu.autoLeaveTitle,
      subtitle: t.settingsMenu.autoLeaveSubtitle,
    },
    maas: {
      title: t.settingsMenu.salaryTitle,
      subtitle: t.settingsCategories.salaryAndCalcDesc,
    },
    ucretlendirme: {
      title: t.settingsMenu.overtimePricingTitle,
      subtitle: t.settingsMenu.overtimePricingSubtitle,
    },
    bordro: {
      title: t.settingsMenu.payrollTitle,
      subtitle: t.settingsMenu.payrollSubtitle,
    },
    gorunum: {
      title: t.settingsMenu.appearanceTitle,
      subtitle: t.settingsMenu.appearanceSubtitle,
    },
    hakkinda: {
      title: t.settingsMenu.aboutTitle,
      subtitle: t.settingsMenu.aboutSubtitle,
    },
  };

  return (
    <div className="space-y-5">
      {/* Shared Subpage Top Bar with Back Arrow + Title */}
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate('/ayarlar')}
          aria-label={t.settingsMenu.backLabel}
          className="min-h-[44px] min-w-[44px] rounded-2xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] text-[#17221B] dark:text-[#F4F7F5] hover:bg-[#EEF2EF] dark:hover:bg-[#222925] active:scale-95 transition-all flex items-center justify-center shrink-0"
        >
          <ArrowLeft className="w-5 h-5 rtl:rotate-180" />
        </button>
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-[#17221B] dark:text-[#F4F7F5] tracking-tight truncate">
            {subpageMeta[activeSection].title}
          </h1>
          <p className="text-xs text-[#77827B] dark:text-[#929B95] truncate">
            {subpageMeta[activeSection].subtitle}
          </p>
        </div>
      </header>

      {/* =================================================================== */}
      {/* 1. GENEL ALT SAYFASI (Ülke ve Bölge, Para Birimi)                   */}
      {/* =================================================================== */}
      {activeSection === 'genel' && (
        <div className="space-y-4">
          <section
            aria-label={t.settingsCategories.countryTitle}
            className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
                  <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                    {t.settingsCategories.countryTitle}
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[#77827B] dark:text-[#929B95] leading-relaxed">
                  {t.settingsCategories.countryDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCountryPicker((v) => !v)}
                className="min-h-[36px] px-3 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.08] text-xs font-semibold text-[#159B61] dark:text-[#39D98A] hover:opacity-85 transition-opacity whitespace-nowrap shrink-0"
              >
                {showCountryPicker ? t.countries.hideCountryList : t.countries.changeCountry}
              </button>
            </div>

            <div className="rounded-2xl bg-[#EEF2EF]/80 dark:bg-[#222925]/70 border border-[#CFD8D2] dark:border-white/[0.07] px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-2xl leading-none shrink-0">{activeCountryDef.flag}</span>
                <div className="min-w-0">
                  <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                    {t.countries.activeCountryLabel}
                  </p>
                  <p className="text-sm font-bold text-[#17221B] dark:text-[#F4F7F5] truncate">
                    {t.countries.names[country]}
                  </p>
                </div>
              </div>
              <span className="rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#159B61] dark:text-[#39D98A] shrink-0">
                {activeCountryDef.taxSupported
                  ? `${activeCountryDef.currency} · ${activeCountryDef.taxYear}`
                  : t.countries.unsupportedBadge}
              </span>
            </div>

            {showCountryPicker && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {COUNTRIES.map((c) => {
                  const active = c.code === country;
                  return (
                    <button
                      key={c.code}
                      type="button"
                      aria-pressed={active}
                      onClick={() => void handleCountrySelect(c.code)}
                      className={`min-h-[48px] rounded-2xl px-3.5 py-2 border flex items-center justify-between gap-2 text-start transition-colors ${
                        active
                          ? 'border-[#159B61] dark:border-[#39D98A] bg-[#159B61]/10 dark:bg-[#39D98A]/12 text-[#159B61] dark:text-[#39D98A]'
                          : 'border-[#CFD8D2] dark:border-white/[0.07] bg-[#EEF2EF]/60 dark:bg-[#222925]/60 text-[#17221B] dark:text-[#F4F7F5] hover:bg-[#EEF2EF] dark:hover:bg-[#222925]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-lg leading-none shrink-0">{c.flag}</span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">
                            {t.countries.names[c.code]}
                          </div>
                          <div className="text-[10.5px] opacity-75">
                            {c.taxSupported
                              ? `${c.currency} · ${c.taxYear}`
                              : t.countries.unsupportedBadge}
                          </div>
                        </div>
                      </div>
                      {active && <Check className="w-4 h-4 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}

            <p className="text-[11px] text-[#77827B] dark:text-[#929B95] leading-relaxed">
              {t.countries.historyPreservedNote}
            </p>
          </section>

          <section
            aria-label={t.settings.currency}
            className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-3"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Coins className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
                <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                  {t.settings.currency}
                </h2>
              </div>
              <p className="mt-1 text-xs text-[#77827B] dark:text-[#929B95] leading-relaxed">
                {t.settingsCategories.currencyDesc}
              </p>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {selectableCurrencies.map((cur) => {
                const active = settings.currency === cur;
                const symbol = CurrencyManager.getSymbol(cur);
                return (
                  <button
                    key={cur}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void handleCurrencySelect(cur)}
                    className={`min-h-[44px] rounded-2xl px-2 border font-mono text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      active
                        ? 'border-[#159B61] dark:border-[#39D98A] bg-[#159B61]/10 dark:bg-[#39D98A]/12 text-[#159B61] dark:text-[#39D98A]'
                        : 'border-[#CFD8D2] dark:border-white/[0.07] bg-[#EEF2EF]/75 dark:bg-[#222925]/60 text-[#17221B] dark:text-[#F4F7F5]'
                    }`}
                  >
                    <span>{symbol}</span>
                    <span>{cur}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* 2. DİL ALT SAYFASI                                                   */}
      {/* =================================================================== */}
      {activeSection === 'dil' && (
        <section
          aria-label={t.settings.languageTitle}
          className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Languages className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
                <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                  {t.settings.languageTitle}
                </h2>
              </div>
              <p className="mt-1 text-xs text-[#77827B] dark:text-[#929B95] leading-relaxed">
                {t.settings.languageDesc}
              </p>
            </div>
            {!settings.language && (
              <span className="shrink-0 rounded-xl bg-[#159B61]/10 dark:bg-[#39D98A]/12 px-2.5 py-1 text-[11px] font-semibold text-[#159B61] dark:text-[#39D98A]">
                {t.settings.languageSystemAuto}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {SUPPORTED_LANGUAGES.map((langMeta) => {
              const active = language === langMeta.code;
              return (
                <button
                  key={langMeta.code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void handleLanguageChange(langMeta.code)}
                  className={`min-h-[46px] rounded-2xl px-3 py-2 border flex items-center justify-between gap-2 text-start transition-colors ${
                    active
                      ? 'border-[#159B61] dark:border-[#39D98A] bg-[#159B61]/10 dark:bg-[#39D98A]/12 text-[#159B61] dark:text-[#39D98A]'
                      : 'border-[#CFD8D2] dark:border-white/[0.07] bg-[#EEF2EF]/75 dark:bg-[#222925]/60 text-[#17221B] dark:text-[#F4F7F5] hover:bg-[#EEF2EF] dark:hover:bg-[#222925]'
                  }`}
                >
                  <span className="text-xs font-semibold truncate">{langMeta.nativeName}</span>
                  {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* 2b. ÇALIŞMA DÜZENİ ALT SAYFASI                                       */}
      {/* =================================================================== */}
      {activeSection === 'calisma-duzeni' && <WorkScheduleSettingsSection />}

      {/* =================================================================== */}
      {/* 3. ALARM ALT SAYFASI                                                 */}
      {/* =================================================================== */}
      {activeSection === 'alarm' && <MesaiAlarmSection />}

      {/* =================================================================== */}
      {/* 4. OTOMATİK MESAİ ALT SAYFASI                                        */}
      {/* =================================================================== */}
      {activeSection === 'otomatik-mesai' && <AutoOvertimeSettingsSection />}

      {/* =================================================================== */}
      {/* 5. OTOMATİK İZİN ALT SAYFASI                                         */}
      {/* =================================================================== */}
      {activeSection === 'otomatik-izin' && <AutoLeaveSettingsSection />}

      {/* =================================================================== */}
      {/* 6. MAAŞ BİLGİLERİ ALT SAYFASI                                        */}
      {/*    (Maaş ve çalışma bilgileri, Brüt/Net, Vergi ve Çalışma Düzeni)    */}
      {/* =================================================================== */}
      {activeSection === 'maas' && (
        <form onSubmit={handleSaveSalaryAndWork} className="space-y-4">
          <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Banknote className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
                <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5] truncate">
                  {t.settingsCategories.salaryInfoTitle}
                </h2>
              </div>
              <span
                dir="ltr"
                className="font-mono text-xs text-[#159B61] dark:text-[#39D98A] tabular-nums shrink-0"
              >
                {formatTemplate(t.settings.perHour, {
                  amount: formatCurrency(hourlyRate, settings.currency, 2, language),
                })}
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.settings.userName}
              </label>
              <input
                type="text"
                value={form.userName}
                onChange={(e) => setForm({ ...form, userName: e.target.value })}
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 text-sm text-[#17221B] dark:text-[#F4F7F5] focus:outline-none focus:ring-2 focus:ring-[#159B61] dark:focus:ring-[#39D98A]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.settings.monthlySalary} ({settings.currency})
                </label>
                <NumericInput
                  allowDecimal
                  value={numericDrafts.monthlySalary}
                  onChange={(v) => setDraft('monthlySalary', v)}
                  placeholder={t.onboarding.salaryPlaceholder}
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5] placeholder:text-[#77827B]/60 dark:placeholder:text-[#929B95]/60 focus:outline-none focus:ring-2 focus:ring-[#159B61] dark:focus:ring-[#39D98A]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.settings.paymentDay}
                </label>
                <NumericInput
                  value={numericDrafts.paymentDay}
                  onChange={(v) => setDraft('paymentDay', v)}
                  placeholder="15"
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5] placeholder:text-[#77827B]/60 dark:placeholder:text-[#929B95]/60 focus:outline-none focus:ring-2 focus:ring-[#159B61] dark:focus:ring-[#39D98A]"
                />
              </div>
            </div>
          </section>

          {/* Brüt / Net hesaplama tercihleri */}
          <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6 space-y-3">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
              <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                {t.settingsCategories.salaryPreferenceTitle}
              </h2>
            </div>
            <p className="text-xs text-[#77827B] dark:text-[#929B95]">
              {t.settingsCategories.salaryPreferenceDesc}
            </p>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07]">
              {(['net', 'gross'] as SalaryType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => void handleSalaryTypeSelect(type)}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                    form.salaryType === type
                      ? 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                      : 'text-[#77827B] dark:text-[#929B95]'
                  }`}
                >
                  {type === 'net' ? t.common.net : t.common.gross}
                </button>
              ))}
            </div>
          </section>

          {/* Vergi ve kesinti ayarları + Ülkeye özel vergi parametreleri */}
          <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6 space-y-3.5">
            <div>
              <div className="flex items-center gap-2">
                <Landmark className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
                <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                  {t.settingsCategories.taxInfoTitle}
                </h2>
              </div>
              <p className="mt-1 text-xs text-[#77827B] dark:text-[#929B95]">
                {t.settingsCategories.taxInfoDesc}
              </p>
            </div>

            <CountryTaxParamsForm
              country={country}
              countrySettings={countrySettings}
              onChange={(partial) => void updateCountrySettings(partial)}
              t={t}
            />
          </section>

          {/* Çalışma düzeni ve mesai katsayıları */}
          <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6 space-y-4">
            <div>
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
                <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                  {t.settingsCategories.calcPrefsTitle}
                </h2>
              </div>
              <p className="mt-1 text-xs text-[#77827B] dark:text-[#929B95]">
                {t.settingsCategories.calcPrefsDesc}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.settings.weeklyDays}
                </label>
                <NumericInput
                  value={numericDrafts.weeklyWorkDays}
                  onChange={(v) => setDraft('weeklyWorkDays', v)}
                  placeholder="5"
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.settings.dailyHours}
                </label>
                <NumericInput
                  allowDecimal
                  value={numericDrafts.dailyWorkHours}
                  onChange={(v) => setDraft('dailyWorkHours', v)}
                  placeholder="8"
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.settings.weeklyHours}
                </label>
                <NumericInput
                  allowDecimal
                  value={numericDrafts.weeklyWorkHours}
                  onChange={(v) => setDraft('weeklyWorkHours', v)}
                  placeholder="40"
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.settings.start}
                </label>
                <input
                  type="time"
                  dir="ltr"
                  value={form.workStartTime}
                  onChange={(e) => setForm({ ...form, workStartTime: e.target.value })}
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-2.5 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.settings.end}
                </label>
                <input
                  type="time"
                  dir="ltr"
                  value={form.workEndTime}
                  onChange={(e) => setForm({ ...form, workEndTime: e.target.value })}
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-2.5 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.settings.breakMin}
                </label>
                <NumericInput
                  value={numericDrafts.breakMinutes}
                  onChange={(v) => setDraft('breakMinutes', v)}
                  placeholder="60"
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.settings.otMultiplier}
                </label>
                <NumericInput
                  allowDecimal
                  value={numericDrafts.overtimeMultiplier}
                  onChange={(v) => setDraft('overtimeMultiplier', v)}
                  placeholder="1.5"
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.settings.wkMultiplier}
                </label>
                <NumericInput
                  allowDecimal
                  value={numericDrafts.weekendMultiplier}
                  onChange={(v) => setDraft('weekendMultiplier', v)}
                  placeholder="2.0"
                  className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.settings.otCalcBasis}
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07]">
                {(
                  [
                    { id: 'daily', label: t.settings.dailyTarget },
                    { id: 'weekly', label: t.settings.weeklyTarget },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        overtimeCalculationMode: m.id as OvertimeCalculationMode,
                      })
                    }
                    className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors ${
                      form.overtimeCalculationMode === m.id
                        ? 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                        : 'text-[#77827B] dark:text-[#929B95]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
            {salaryError ? (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">{salaryError}</p>
            ) : salarySavedNotice ? (
              <div className="flex items-center gap-2 text-xs font-medium text-[#159B61] dark:text-[#39D98A]">
                <Check className="w-4 h-4" />
                <span>{salarySavedNotice}</span>
              </div>
            ) : (
              <span className="text-xs text-[#77827B] dark:text-[#929B95]">
                {t.settings.autoRecalcNote}
              </span>
            )}
            <button
              type="submit"
              className="min-h-[46px] px-6 rounded-2xl bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211] font-semibold text-sm transition-transform active:scale-[0.98] whitespace-nowrap"
            >
              {t.settings.saveInfoBtn}
            </button>
          </div>
        </form>
      )}

      {/* =================================================================== */}
      {/* 7. MESAİ ÜCRETLENDİRME ALT SAYFASI                                   */}
      {/* =================================================================== */}
      {activeSection === 'ucretlendirme' && <OvertimePricingSection />}

      {/* =================================================================== */}
      {/* 8. BORDRO VE PDF ALT SAYFASI                                         */}
      {/* =================================================================== */}
      {activeSection === 'bordro' && <PayrollSettingsSection />}

      {/* =================================================================== */}
      {/* 9. GÖRÜNÜM ALT SAYFASI (Açık tema, Koyu tema, Sistem teması)         */}
      {/* =================================================================== */}
      {activeSection === 'gorunum' && (
        <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
            <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
              {t.settings.appearance}
            </h2>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'light', label: t.settings.themeLight, icon: Sun },
                { id: 'dark', label: t.settings.themeDark, icon: Moon },
                { id: 'system', label: t.settings.themeSystem, icon: Smartphone },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = settings.themeMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void handleThemeChange(opt.id)}
                  className={`min-h-[76px] rounded-2xl p-3 flex flex-col items-center justify-center gap-1.5 border transition-colors ${
                    active
                      ? 'border-[#159B61] dark:border-[#39D98A] bg-[#159B61]/10 dark:bg-[#39D98A]/12 text-[#159B61] dark:text-[#39D98A]'
                      : 'border-[#CFD8D2] dark:border-white/[0.07] bg-[#EEF2EF]/75 dark:bg-[#222925]/60 text-[#77827B] dark:text-[#929B95]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-xs font-semibold">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* 7. UYGULAMA HAKKINDA ALT SAYFASI                                    */}
      {/*    (Sürüm, Gizlilik, Reklam, Veri Yönetimi, Güncelleme, Sıfırlama)  */}
      {/* =================================================================== */}
      {activeSection === 'hakkinda' && (
        <div className="space-y-4">
          {/* Sürüm, Gizlilik, Reklam, Güncelleme & Sıfırlama */}
          <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                {t.settings.appSection}
              </h2>
              <MesaiWordmark size="xs" />
            </div>

            <div className="divide-y divide-[#D7E0DA] dark:divide-white/[0.06] text-sm">
              <div className="py-3 flex items-start justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <Info className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-[#17221B] dark:text-[#F4F7F5]">
                      {t.settings.aboutTitle}
                    </div>
                    <p className="text-xs text-[#77827B] dark:text-[#929B95] mt-0.5">
                      {runtimeInfo.channel === 'play'
                        ? t.settings.aboutPlay
                        : t.settings.aboutDirect}
                    </p>
                  </div>
                </div>
                <div className="text-end shrink-0">
                  <span className="block text-[10px] text-[#77827B] dark:text-[#929B95]">
                    {t.settingsCategories.versionTitle}
                  </span>
                  <span
                    dir="ltr"
                    className="font-mono text-xs text-[#77827B] dark:text-[#929B95] tabular-nums"
                  >
                    v{runtimeInfo.versionName} ({runtimeInfo.versionCode})
                  </span>
                </div>
              </div>

              <div className="py-3 flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="font-medium text-[#17221B] dark:text-[#F4F7F5]">
                    {t.settings.privacyTitle}
                  </div>
                  <p className="text-xs text-[#77827B] dark:text-[#929B95] mt-0.5 leading-relaxed">
                    {t.settings.privacyBody}
                  </p>
                  <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#159B61] dark:text-[#39D98A]">
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {t.settingsCategories.privacyContactLabel}:{' '}
                      {t.settingsCategories.privacyContactValue}
                    </span>
                  </p>
                </div>
              </div>

              <div className="py-3 flex items-start gap-3">
                <Megaphone className="w-4 h-4 text-[#77827B] dark:text-[#929B95] mt-0.5 shrink-0" />
                <div>
                  <div className="font-medium text-[#17221B] dark:text-[#F4F7F5]">
                    {t.settings.adsTitle}
                  </div>
                  <p className="text-xs text-[#77827B] dark:text-[#929B95] mt-0.5 leading-relaxed">
                    {t.settings.adsBody}
                  </p>
                </div>
              </div>
            </div>

            {updateCheckMessage && (
              <p className="text-xs font-medium text-[#159B61] dark:text-[#39D98A]">
                {updateCheckMessage}
              </p>
            )}

            <div className="pt-2 flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                disabled={isCheckingUpdate}
                onClick={() => void handleCheckUpdate()}
                className="sm:flex-1 min-h-[44px] px-4 rounded-xl bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211] text-xs font-semibold flex items-center justify-center gap-2 transition-transform active:scale-[0.98] disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
                <span>
                  {isCheckingUpdate
                    ? t.settings.checkingVersion
                    : updateResult?.hasUpdate
                    ? t.settings.viewNewUpdate
                    : t.settings.checkUpdates}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!confirmReset) {
                    setConfirmReset(true);
                    return;
                  }
                  void resetAllData();
                }}
                className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                  confirmReset
                    ? 'bg-red-600 text-white'
                    : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-red-600 dark:text-red-400'
                }`}
              >
                <RotateCcw className="w-4 h-4" />
                <span>
                  {confirmReset ? t.settings.confirmReset : t.settings.resetAllData}
                </span>
              </button>
            </div>
          </section>

          {/* Veri Yönetimi */}
          <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
              <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                {t.settings.dataManagement}
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => exportEntriesToCSV(entries, settings, language)}
                className="min-h-[46px] px-3.5 rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5] flex items-center justify-center gap-2 hover:opacity-90"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
                <span>{t.settings.exportCsv}</span>
              </button>

              <button
                type="button"
                onClick={handlePDFReport}
                className="min-h-[46px] px-3.5 rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5] flex items-center justify-center gap-2 hover:opacity-90"
              >
                <FileText className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
                <span>{t.settings.pdfReport}</span>
              </button>

              <button
                type="button"
                onClick={() => exportJSONBackup(settings, entries)}
                className="min-h-[46px] px-3.5 rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5] flex items-center justify-center gap-2 hover:opacity-90"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>{t.settings.jsonBackup}</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[46px] px-3.5 rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5] flex items-center justify-center gap-2 hover:opacity-90"
              >
                <Upload className="w-4 h-4 shrink-0" />
                <span>{t.settings.jsonRestore}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json,text/plain"
                onChange={handleRestoreFile}
                className="hidden"
              />
            </div>

            {restoreStatus && (
              <p
                className={`text-xs font-medium ${
                  restoreStatus.type === 'success'
                    ? 'text-[#159B61] dark:text-[#39D98A]'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {restoreStatus.message}
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

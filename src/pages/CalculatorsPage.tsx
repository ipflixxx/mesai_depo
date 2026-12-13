import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  Calculator,
  CalendarCheck,
  ChevronRight,
  Clock,
  HeartPulse,
  Info,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { AdBannerSlot } from '../components/AdBannerSlot';
import { SickPayCalculatorView } from '../components/benefits/SickPayCalculatorView';
import { UnemploymentCalculatorView } from '../components/benefits/UnemploymentCalculatorView';
import { CountryTaxParamsForm } from '../components/CountryTaxParamsForm';
import { NumericInput, parseLocaleNumber } from '../components/NumericInput';
import { useMesai } from '../context/MesaiContext';
import { COUNTRIES } from '../country/CountryManager';
import { formatTemplate } from '../i18n';
import { adService } from '../services/adService';
import { TaxCalculationEngine } from '../tax/TaxCalculationEngine';
import { SalaryInputMode, SalaryPeriodInput } from '../tax/types';
import { formatCurrency } from '../utils/calculations';

type CalcTab = 'grossNet' | 'raise' | 'severance' | 'overtime' | 'leave';

const VALID_CALCULATOR_SECTIONS = new Set([
  'issizlik',
  'rapor-parasi',
  'brut-net',
  'zam',
  'tazminat',
  'mesai',
  'yillik-izin',
]);

const SECTION_TO_TAB: Record<string, CalcTab> = {
  'brut-net': 'grossNet',
  zam: 'raise',
  tazminat: 'severance',
  mesai: 'overtime',
  'yillik-izin': 'leave',
};

const RAISE_PRESETS = [15, 25, 30, 40, 50];

function getDefaultDates(): { start: string; end: string } {
  const now = new Date();
  const end = now.toISOString().slice(0, 10);
  const startDt = new Date(now.getFullYear() - 2, now.getMonth(), now.getDate());
  return { start: startDt.toISOString().slice(0, 10), end };
}

export const CalculatorsPage: React.FC = () => {
  const { section } = useParams<{ section?: string }>();
  const navigate = useNavigate();
  const { settings, country, countrySettings, updateCountrySettings, language, t } = useMesai();
  const activeTab: CalcTab | null = section ? SECTION_TO_TAB[section] ?? null : null;
  const calcSessionSeqRef = useRef(0);

  useEffect(() => {
    if (!section || !VALID_CALCULATOR_SECTIONS.has(section)) return;
    calcSessionSeqRef.current += 1;
    const sessionId = `calc:${section}:${Date.now()}:${calcSessionSeqRef.current}`;
    const enteredAt = Date.now();
    return () => {
      if (Date.now() - enteredAt >= 400) {
        void adService.recordCompletedCalculatorSession(sessionId);
      }
    };
  }, [section]);

  // 0. Brüt / Net Vergi Hesaplama State
  const [taxMode, setTaxMode] = useState<SalaryInputMode>(settings.salaryType ?? 'gross');
  const [taxPeriod, setTaxPeriod] = useState<SalaryPeriodInput>('monthly');
  const [taxSalaryInput, setTaxSalaryInput] = useState<string>(
    settings.monthlySalary > 0
      ? String(settings.monthlySalary)
      : country === 'TR'
      ? '35000'
      : '4500'
  );

  // 1. Zam Hesaplama State
  const [raiseMode, setRaiseMode] = useState<'percent' | 'target'>('percent');
  const [currentSalary, setCurrentSalary] = useState<string>(
    settings.monthlySalary > 0 ? String(settings.monthlySalary) : '35000'
  );
  const [raisePercent, setRaisePercent] = useState<string>('30');
  const [targetSalary, setTargetSalary] = useState<string>(
    settings.monthlySalary > 0 ? String(Math.round(settings.monthlySalary * 1.3)) : '45500'
  );

  // 2. Tazminat Hesaplama State
  const defaultDates = useMemo(() => getDefaultDates(), []);
  const [hireDate, setHireDate] = useState<string>(defaultDates.start);
  const [exitDate, setExitDate] = useState<string>(defaultDates.end);
  const [grossSalary, setGrossSalary] = useState<string>(
    settings.monthlySalary > 0 ? String(settings.monthlySalary) : '40000'
  );
  const [monthlyBenefits, setMonthlyBenefits] = useState<string>('0');
  const [includeNotice, setIncludeNotice] = useState<boolean>(true);

  // 3. Mesai Simülatörü State
  const [simSalary, setSimSalary] = useState<string>(
    settings.monthlySalary > 0 ? String(settings.monthlySalary) : '35000'
  );
  const [simWeeklyHours, setSimWeeklyHours] = useState<string>(
    String(settings.weeklyWorkHours || (country === 'TR' ? 45 : 40))
  );
  const [simHours, setSimHours] = useState<string>('4');
  const [simRate, setSimRate] = useState<50 | 75 | 100>(50);

  // 4. Yıllık İzin Hesaplama State
  const [tenureYears, setTenureYears] = useState<string>('3');
  const [unusedLeaveDays, setUnusedLeaveDays] = useState<string>('5');
  const [leaveSalary, setLeaveSalary] = useState<string>(
    settings.monthlySalary > 0 ? String(settings.monthlySalary) : '35000'
  );

  // 0. Brüt / Net Tax Calculations
  const taxResult = useMemo(() => {
    const amount = Math.max(0, parseLocaleNumber(taxSalaryInput) ?? 0);
    return TaxCalculationEngine.calculate({
      amount,
      period: taxPeriod,
      mode: taxMode,
      country,
      countrySettings,
    });
  }, [taxSalaryInput, taxPeriod, taxMode, country, countrySettings]);

  const activeCountryDef = useMemo(
    () => COUNTRIES.find((c) => c.code === country) ?? COUNTRIES[COUNTRIES.length - 1],
    [country]
  );

  useEffect(() => {
    setSimWeeklyHours(String(settings.weeklyWorkHours || (country === 'TR' ? 45 : 40)));
  }, [country, settings.weeklyWorkHours]);

  // Zam Calculations
  const raiseResult = useMemo(() => {
    const base = Math.max(0, parseLocaleNumber(currentSalary) ?? 0);
    const defaultWeekly = country === 'TR' ? 45 : 40;
    const weeklyHrs = settings.weeklyWorkHours > 0 ? settings.weeklyWorkHours : defaultWeekly;
    const monthlyHrs = (weeklyHrs * 52) / 12;

    if (raiseMode === 'percent') {
      const pct = parseLocaleNumber(raisePercent) ?? 0;
      const newSalary = base * (1 + pct / 100);
      const diff = newSalary - base;
      return {
        newSalary,
        diff,
        annualDiff: diff * 12,
        percent: pct,
        newHourly: monthlyHrs > 0 ? newSalary / monthlyHrs : 0,
      };
    } else {
      const target = Math.max(0, parseLocaleNumber(targetSalary) ?? 0);
      const diff = target - base;
      const pct = base > 0 ? (diff / base) * 100 : 0;
      return {
        newSalary: target,
        diff,
        annualDiff: diff * 12,
        percent: pct,
        newHourly: monthlyHrs > 0 ? target / monthlyHrs : 0,
      };
    }
  }, [raiseMode, currentSalary, raisePercent, targetSalary, settings.weeklyWorkHours, country]);

  // Tazminat Calculations
  const severanceResult = useMemo(() => {
    const startMs = Date.parse(hireDate);
    const endMs = Date.parse(exitDate);
    const validDates = !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs;
    const totalDays = validDates ? Math.floor((endMs - startMs) / (1000 * 60 * 60 * 24)) : 0;

    const yearsFloat = totalDays / 365;
    const fullYears = Math.floor(totalDays / 365);
    const remDaysAfterYears = totalDays % 365;
    const months = Math.floor(remDaysAfterYears / 30);
    const days = remDaysAfterYears % 30;

    const baseGross = Math.max(0, parseLocaleNumber(grossSalary) ?? 0);
    const benefits = Math.max(0, parseLocaleNumber(monthlyBenefits) ?? 0);
    const dressedGross = baseGross + benefits;

    // Kıdem tazminatı yalnızca 1 yıl (365 gün) ve üzeri çalışmalarda doğar
    const eligibleForSeverance = totalDays >= 365;
    const grossSeverance = eligibleForSeverance ? dressedGross * yearsFloat : 0;
    const stampTax = grossSeverance * 0.00759;
    const netSeverance = grossSeverance - stampTax;

    // İhbar süresi (4857 Sayılı İş Kanunu md. 17)
    let noticeWeeks = 2;
    if (totalDays >= 365 * 3) noticeWeeks = 8;
    else if (totalDays >= 540) noticeWeeks = 6;
    else if (totalDays >= 180) noticeWeeks = 4;

    const noticeDays = noticeWeeks * 7;
    const dailyGross = dressedGross / 30;
    const grossNotice = includeNotice && validDates && totalDays > 0 ? dailyGross * noticeDays : 0;

    return {
      validDates,
      totalDays,
      fullYears,
      months,
      days,
      dressedGross,
      eligibleForSeverance,
      grossSeverance,
      stampTax,
      netSeverance,
      noticeWeeks,
      noticeDays,
      grossNotice,
      totalEstimate: netSeverance + grossNotice,
    };
  }, [hireDate, exitDate, grossSalary, monthlyBenefits, includeNotice]);

  // Mesai Simülatörü Calculations
  const overtimeSimResult = useMemo(() => {
    const sal = Math.max(0, parseLocaleNumber(simSalary) ?? 0);
    const defaultWeekly = country === 'TR' ? 45 : 40;
    const wk = Math.max(1, parseLocaleNumber(simWeeklyHours) ?? defaultWeekly);
    const hrs = Math.max(0, parseLocaleNumber(simHours) ?? 0);
    const monthlyHours = (wk * 52) / 12;
    const hourly = monthlyHours > 0 ? sal / monthlyHours : 0;
    const mult = simRate === 100 ? 2.0 : simRate === 75 ? 1.75 : 1.5;
    const total = hourly * mult * hrs;
    return { hourly, mult, total };
  }, [simSalary, simWeeklyHours, simHours, simRate, country]);

  // Yıllık İzin Calculations
  const leaveResult = useMemo(() => {
    const yrs = Math.max(0, parseLocaleNumber(tenureYears) ?? 0);
    let entitledDays = 0;
    if (yrs >= 15) entitledDays = 26;
    else if (yrs > 5) entitledDays = 20;
    else if (yrs >= 1) entitledDays = 14;

    const sal = Math.max(0, parseLocaleNumber(leaveSalary) ?? 0);
    const dailyPay = sal / 30;
    const unused = Math.max(0, parseLocaleNumber(unusedLeaveDays) ?? 0);
    const payout = dailyPay * unused;
    return { entitledDays, dailyPay, payout };
  }, [tenureYears, unusedLeaveDays, leaveSalary]);

  if (section === 'issizlik') {
    return <UnemploymentCalculatorView />;
  }

  if (section === 'rapor-parasi') {
    return <SickPayCalculatorView />;
  }

  if (section && !activeTab) {
    return <Navigate to="/hesaplama" replace />;
  }

  if (!activeTab) {
    const calculatorCards = [
      {
        to: '/hesaplama/issizlik',
        testId: 'card-unemployment-calc',
        icon: ShieldCheck,
        title: t.benefits.unemploymentCardTitle,
        desc: t.benefits.unemploymentCardDesc,
        showCountryBadge: true,
      },
      {
        to: '/hesaplama/rapor-parasi',
        testId: 'card-sick-pay-calc',
        icon: HeartPulse,
        title: t.benefits.sickPayCardTitle,
        desc: t.benefits.sickPayCardDesc,
        showCountryBadge: true,
      },
      {
        to: '/hesaplama/brut-net',
        testId: 'card-gross-net-calc',
        icon: Calculator,
        title: t.calculators.grossNet.title,
        desc: t.calculators.grossNet.desc,
        showCountryBadge: false,
      },
      {
        to: '/hesaplama/zam',
        testId: 'card-raise-calc',
        icon: TrendingUp,
        title: t.calculators.raiseTitle,
        desc: t.calculators.raiseDesc,
        showCountryBadge: false,
      },
      {
        to: '/hesaplama/tazminat',
        testId: 'card-severance-calc',
        icon: Briefcase,
        title: t.calculators.severanceTitle,
        desc: t.calculators.severanceDesc,
        showCountryBadge: false,
      },
      {
        to: '/hesaplama/mesai',
        testId: 'card-overtime-calc',
        icon: Clock,
        title: t.calculators.overtimeTitle,
        desc: t.calculators.overtimeDesc,
        showCountryBadge: false,
      },
      {
        to: '/hesaplama/yillik-izin',
        testId: 'card-leave-calc',
        icon: CalendarCheck,
        title: t.calculators.leaveTitle,
        desc: t.calculators.leaveDesc,
        showCountryBadge: false,
      },
    ] as const;

    return (
      <div className="space-y-5 sm:space-y-6">
        <header>
          <h1 className="text-xl sm:text-2xl font-bold text-[#17221B] dark:text-[#F4F7F5] tracking-tight">
            {t.calculators.title}
          </h1>
          <p className="text-xs text-[#77827B] dark:text-[#929B95]">
            {t.calculators.subtitle}
          </p>
        </header>

        <div className="grid grid-cols-1 gap-3" data-testid="calculators-cards-list">
          {calculatorCards.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.to}
                to={card.to}
                data-testid={card.testId}
                className="group rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 hover:border-[#159B61]/50 dark:hover:border-[#39D98A]/50 transition-colors flex items-center gap-3.5 min-h-[72px]"
              >
                <div className="w-11 h-11 rounded-2xl bg-[#159B61]/12 dark:bg-[#39D98A]/12 text-[#159B61] dark:text-[#39D98A] flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-sm font-bold text-[#17221B] dark:text-[#F4F7F5] truncate">
                      {card.title}
                    </h2>
                    {card.showCountryBadge && (
                      <span className="shrink-0 text-[10px] font-semibold rounded-md bg-[#EEF2EF] dark:bg-[#222925] px-1.5 py-0.5 text-[#77827B] dark:text-[#929B95]">
                        {activeCountryDef.flag} {country}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#77827B] dark:text-[#929B95] line-clamp-1 mt-0.5">
                    {card.desc}
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-[#77827B] dark:text-[#929B95] group-hover:translate-x-0.5 transition-transform shrink-0 rtl:rotate-180" />
              </Link>
            );
          })}
        </div>

        <AdBannerSlot slotId="calculators" />
      </div>
    );
  }

  const sectionHeaderMeta: Record<CalcTab, { title: string; subtitle: string }> = {
    grossNet: { title: t.calculators.grossNet.title, subtitle: t.calculators.grossNet.desc },
    raise: { title: t.calculators.raiseTitle, subtitle: t.calculators.raiseDesc },
    severance: { title: t.calculators.severanceTitle, subtitle: t.calculators.severanceDesc },
    overtime: { title: t.calculators.overtimeTitle, subtitle: t.calculators.overtimeDesc },
    leave: { title: t.calculators.leaveTitle, subtitle: t.calculators.leaveDesc },
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate('/hesaplama')}
          aria-label={t.benefits.backToCalculators}
          data-testid="calculator-back-btn"
          className="min-h-[44px] min-w-[44px] rounded-2xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] text-[#17221B] dark:text-[#F4F7F5] hover:bg-[#EEF2EF] dark:hover:bg-[#222925] active:scale-95 transition-all flex items-center justify-center shrink-0"
        >
          <ArrowLeft className="w-5 h-5 rtl:rotate-180" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-bold text-[#17221B] dark:text-[#F4F7F5] tracking-tight truncate">
              {sectionHeaderMeta[activeTab].title}
            </h1>
            {(activeTab === 'grossNet' || activeTab === 'severance' || activeTab === 'leave') && (
              <span className="rounded-lg bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-2 py-0.5 text-[11px] font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                {activeCountryDef.flag} {t.countries.names[country]}
              </span>
            )}
          </div>
          <p className="text-xs text-[#77827B] dark:text-[#929B95] truncate">
            {sectionHeaderMeta[activeTab].subtitle}
          </p>
        </div>
      </header>

      {/* 0. BRÜT / NET MAAŞ VE VERGİ HESAPLAMA */}
      {activeTab === 'grossNet' && (
        <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#17221B] dark:text-[#F4F7F5]">
                  {t.calculators.grossNet.title}
                </h2>
                <span className="rounded-lg bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-2 py-0.5 text-[11px] font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                  {activeCountryDef.flag} {t.countries.names[country]}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#77827B] dark:text-[#929B95]">
                {t.calculators.grossNet.desc}
              </p>
            </div>
          </div>

          {/* Country-Specific Tax Parameters (or Unsupported Notice for OTHER) */}
          <CountryTaxParamsForm
            country={country}
            countrySettings={countrySettings}
            onChange={(partial) => void updateCountrySettings(partial)}
            t={t}
            compact
          />

          {taxResult.supported && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Gross->Net / Net->Gross Mode */}
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => setTaxMode('gross')}
                    className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors ${
                      taxMode === 'gross'
                        ? 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                        : 'text-[#77827B] dark:text-[#929B95]'
                    }`}
                  >
                    {t.calculators.grossNet.modeGrossToNet}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTaxMode('net')}
                    className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors ${
                      taxMode === 'net'
                        ? 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                        : 'text-[#77827B] dark:text-[#929B95]'
                    }`}
                  >
                    {t.calculators.grossNet.modeNetToGross}
                  </button>
                </div>

                {/* Monthly / Annual Period */}
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => setTaxPeriod('monthly')}
                    className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors ${
                      taxPeriod === 'monthly'
                        ? 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                        : 'text-[#77827B] dark:text-[#929B95]'
                    }`}
                  >
                    {t.calculators.grossNet.periodMonthly}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTaxPeriod('annual')}
                    className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors ${
                      taxPeriod === 'annual'
                        ? 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                        : 'text-[#77827B] dark:text-[#929B95]'
                    }`}
                  >
                    {t.calculators.grossNet.periodAnnual}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {formatTemplate(
                    taxMode === 'gross'
                      ? t.calculators.grossNet.inputGrossLabel
                      : t.calculators.grossNet.inputNetLabel,
                    { currency: taxResult.currency }
                  )}{' '}
                  ({taxPeriod === 'annual'
                    ? t.calculators.grossNet.periodAnnual
                    : t.calculators.grossNet.periodMonthly})
                </label>
                <NumericInput
                  allowDecimal
                  value={taxSalaryInput}
                  onChange={setTaxSalaryInput}
                  placeholder={country === 'TR' ? '35000' : '4500'}
                  className="w-full min-h-[46px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-base font-bold text-[#17221B] dark:text-[#F4F7F5] focus:outline-none focus:ring-2 focus:ring-[#159B61] dark:focus:ring-[#39D98A]"
                />
              </div>

              {/* Result Card — strictly follows selected monthly or annual period */}
              {(() => {
                const isAnnual = taxPeriod === 'annual';
                const periodLabel = isAnnual
                  ? t.calculators.grossNet.periodAnnual
                  : t.calculators.grossNet.periodMonthly;
                const displayGross = isAnnual ? taxResult.annualGross : taxResult.monthlyGross;
                const displayIncomeTax = isAnnual
                  ? taxResult.annualIncomeTax
                  : taxResult.monthlyIncomeTax;
                const displaySocialSecurity = isAnnual
                  ? taxResult.annualSocialSecurity
                  : taxResult.monthlySocialSecurity;
                const displayOtherDeductions = isAnnual
                  ? taxResult.annualOtherDeductions
                  : taxResult.monthlyOtherDeductions;
                const displayTotalDeductions = isAnnual
                  ? taxResult.annualTotalDeductions
                  : taxResult.monthlyTotalDeductions;
                const displayNet = isAnnual ? taxResult.annualNet : taxResult.monthlyNet;

                const partialNoticeText =
                  taxResult.partialNoticeKey === 'de_class_approx'
                    ? t.countries.deClassApproxNote
                    : taxResult.partialNoticeKey === 'us_ny_local_excluded'
                    ? t.countries.usNyLocalExcludedNote
                    : taxResult.partialNoticeKey === 'us_state_approx'
                    ? t.countries.usStateApproxNote
                    : taxResult.partialNoticeKey === 'us_state_unverified'
                    ? t.countries.usStateUnverifiedNote
                    : null;

                return (
                  <div className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                          {t.calculators.grossNet.netSalary} ({periodLabel})
                        </p>
                        <p
                          data-testid="grossnet-main-net"
                          dir="ltr"
                          className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#159B61] dark:text-[#39D98A] tabular-nums"
                        >
                          {formatCurrency(displayNet, taxResult.currency, 2, language)}
                        </p>
                      </div>
                      <div className="text-end">
                        <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                          {t.calculators.grossNet.effectiveRate}
                        </p>
                        <p
                          dir="ltr"
                          className="mt-1 font-mono text-base font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                        >
                          {taxResult.effectiveDeductionRate.toFixed(1)}%
                        </p>
                      </div>
                    </div>

                    {/* Required 5-metric overview + Net */}
                    <div className="pt-3 border-t border-[#CFD8D2] dark:border-white/[0.06] grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                      <div>
                        <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                          {t.calculators.grossNet.grossSalary} ({periodLabel})
                        </p>
                        <p
                          data-testid="grossnet-metric-gross"
                          dir="ltr"
                          className="mt-0.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                        >
                          {formatCurrency(displayGross, taxResult.currency, 2, language)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                          {t.calculators.grossNet.incomeTax} ({periodLabel})
                        </p>
                        <p
                          data-testid="grossnet-metric-income-tax"
                          dir="ltr"
                          className="mt-0.5 font-mono text-sm font-bold text-[#D97706] dark:text-[#F59E0B] tabular-nums"
                        >
                          -{formatCurrency(displayIncomeTax, taxResult.currency, 2, language)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                          {t.calculators.grossNet.socialSecurity} ({periodLabel})
                        </p>
                        <p
                          data-testid="grossnet-metric-social-security"
                          dir="ltr"
                          className="mt-0.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                        >
                          -{formatCurrency(displaySocialSecurity, taxResult.currency, 2, language)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                          {t.calculators.grossNet.otherDeductions} ({periodLabel})
                        </p>
                        <p
                          data-testid="grossnet-metric-other"
                          dir="ltr"
                          className="mt-0.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                        >
                          -{formatCurrency(displayOtherDeductions, taxResult.currency, 2, language)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                          {t.calculators.grossNet.totalDeductions} ({periodLabel})
                        </p>
                        <p
                          data-testid="grossnet-metric-total-deductions"
                          dir="ltr"
                          className="mt-0.5 font-mono text-sm font-bold text-red-600 dark:text-red-400 tabular-nums"
                        >
                          -{formatCurrency(displayTotalDeductions, taxResult.currency, 2, language)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                          {t.calculators.grossNet.netSalary} ({periodLabel})
                        </p>
                        <p
                          data-testid="grossnet-metric-net"
                          dir="ltr"
                          className="mt-0.5 font-mono text-sm font-bold text-[#159B61] dark:text-[#39D98A] tabular-nums"
                        >
                          {formatCurrency(displayNet, taxResult.currency, 2, language)}
                        </p>
                      </div>
                    </div>

                    {/* Itemized Breakdown */}
                    {taxResult.breakdown.length > 0 && (
                      <div className="pt-3 border-t border-[#CFD8D2] dark:border-white/[0.06] space-y-1.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#77827B] dark:text-[#929B95]">
                          {t.calculators.grossNet.breakdownTitle} ({periodLabel})
                        </p>
                        <div className="divide-y divide-[#CFD8D2]/70 dark:divide-white/[0.05] text-xs">
                          {taxResult.breakdown.map((item) => {
                            const label =
                              t.calculators.grossNet.items[
                                item.key as keyof typeof t.calculators.grossNet.items
                              ] ?? item.key;
                            const itemAmount = isAnnual ? item.annualAmount : item.monthlyAmount;
                            return (
                              <div
                                key={item.key}
                                className="py-1.5 flex items-center justify-between gap-3"
                              >
                                <span className="text-[#77827B] dark:text-[#929B95] min-w-0">
                                  {label}
                                </span>
                                <span
                                  data-testid={`breakdown-amount-${item.key}`}
                                  dir="ltr"
                                  className="font-mono font-semibold text-[#17221B] dark:text-[#F4F7F5] shrink-0 tabular-nums"
                                >
                                  -{formatCurrency(itemAmount, taxResult.currency, 2, language)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <p
                      data-testid="grossnet-annual-summary"
                      className="pt-2 border-t border-[#CFD8D2] dark:border-white/[0.06] text-[11px] text-[#77827B] dark:text-[#929B95]"
                    >
                      {formatTemplate(t.calculators.grossNet.annualSummary, {
                        net: formatCurrency(taxResult.annualNet, taxResult.currency, 2, language),
                        gross: formatCurrency(taxResult.annualGross, taxResult.currency, 2, language),
                      })}
                    </p>

                    {partialNoticeText && (
                      <div
                        data-testid={`tax-partial-notice-${taxResult.partialNoticeKey}`}
                        className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 flex items-start gap-2 text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed"
                      >
                        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{partialNoticeText}</span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          )}
        </section>
      )}

      {/* 1. ZAM HESAPLAMA */}
      {activeTab === 'raise' && (
        <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#17221B] dark:text-[#F4F7F5]">
                {t.calculators.raiseTitle}
              </h2>
              <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                {t.calculators.raiseDesc}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] sm:w-56">
              <button
                type="button"
                onClick={() => setRaiseMode('percent')}
                className={`min-h-[34px] rounded-lg text-xs font-medium transition-colors ${
                  raiseMode === 'percent'
                    ? 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    : 'text-[#77827B] dark:text-[#929B95]'
                }`}
              >
                {t.calculators.raiseModePercent}
              </button>
              <button
                type="button"
                onClick={() => setRaiseMode('target')}
                className={`min-h-[34px] rounded-lg text-xs font-medium transition-colors ${
                  raiseMode === 'target'
                    ? 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                    : 'text-[#77827B] dark:text-[#929B95]'
                }`}
              >
                {t.calculators.raiseModeTarget}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {formatTemplate(t.calculators.currentMonthlySalary, {
                  currency: settings.currency,
                })}
              </label>
              <NumericInput
                allowDecimal
                value={currentSalary}
                onChange={setCurrentSalary}
                placeholder="35000"
                className="w-full min-h-[46px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-base font-bold text-[#17221B] dark:text-[#F4F7F5] focus:outline-none focus:ring-2 focus:ring-[#159B61] dark:focus:ring-[#39D98A]"
              />
            </div>

            {raiseMode === 'percent' ? (
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {t.calculators.raisePercentLabel}
                </label>
                <NumericInput
                  allowDecimal
                  value={raisePercent}
                  onChange={setRaisePercent}
                  placeholder="30"
                  className="w-full min-h-[46px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-base font-bold text-[#17221B] dark:text-[#F4F7F5] focus:outline-none focus:ring-2 focus:ring-[#159B61] dark:focus:ring-[#39D98A]"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                  {formatTemplate(t.calculators.targetSalaryLabel, {
                    currency: settings.currency,
                  })}
                </label>
                <NumericInput
                  allowDecimal
                  value={targetSalary}
                  onChange={setTargetSalary}
                  placeholder="45500"
                  className="w-full min-h-[46px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-base font-bold text-[#17221B] dark:text-[#F4F7F5] focus:outline-none focus:ring-2 focus:ring-[#159B61] dark:focus:ring-[#39D98A]"
                />
              </div>
            )}
          </div>

          {raiseMode === 'percent' && (
            <div className="grid grid-cols-5 gap-1.5">
              {RAISE_PRESETS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setRaisePercent(String(pct))}
                  dir="ltr"
                  className={`min-h-[38px] rounded-xl font-mono text-xs font-semibold transition-colors ${
                    Number(raisePercent) === pct
                      ? 'bg-[#17221B] dark:bg-[#F4F7F5] text-white dark:text-[#101211]'
                      : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
                  }`}
                >
                  {language === 'tr' ? `%${pct}` : `${pct}%`}
                </button>
              ))}
            </div>
          )}

          {/* Result */}
          <div className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                  {t.calculators.newMonthlySalary}
                </p>
                <p
                  dir="ltr"
                  className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#159B61] dark:text-[#39D98A] tabular-nums"
                >
                  {formatCurrency(raiseResult.newSalary, settings.currency, 0, language)}
                </p>
              </div>
              <div className="text-end">
                <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                  {t.calculators.raiseRateResult}
                </p>
                <p
                  dir="ltr"
                  className="mt-1 font-mono text-lg font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                >
                  {language === 'tr'
                    ? `%${raiseResult.percent.toFixed(1)}`
                    : `${raiseResult.percent.toFixed(1)}%`}
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-[#CFD8D2] dark:border-white/[0.06] grid grid-cols-3 gap-3">
              <div>
                <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                  {t.calculators.monthlyDiff}
                </p>
                <p
                  dir="ltr"
                  className="mt-0.5 font-mono text-sm font-bold text-[#159B61] dark:text-[#39D98A] tabular-nums"
                >
                  {raiseResult.diff >= 0 ? '+' : ''}
                  {formatCurrency(raiseResult.diff, settings.currency, 0, language)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                  {t.calculators.annualDiff}
                </p>
                <p
                  dir="ltr"
                  className="mt-0.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                >
                  {raiseResult.annualDiff >= 0 ? '+' : ''}
                  {formatCurrency(raiseResult.annualDiff, settings.currency, 0, language)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">
                  {t.calculators.newHourly}
                </p>
                <p
                  dir="ltr"
                  className="mt-0.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                >
                  {formatCurrency(raiseResult.newHourly, settings.currency, 2, language)}
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 2. TAZMİNAT HESAPLAMA (KIDEM & İHBAR — YALNIZCA TÜRKİYE 4857/1475) */}
      {activeTab === 'severance' && (
        <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-[#17221B] dark:text-[#F4F7F5]">
              {t.calculators.severanceTitle}
            </h2>
            <p className="text-xs text-[#77827B] dark:text-[#929B95]">
              {t.calculators.severanceDesc}
            </p>
          </div>

          {country !== 'TR' ? (
            <div
              data-testid="severance-unsupported-notice"
              className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-4 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">{t.calculators.unsupportedCountryTitle}</p>
                <p className="leading-relaxed opacity-90">
                  {formatTemplate(t.calculators.unsupportedCountryNotice, {
                    country: `${activeCountryDef.flag} ${t.countries.names[country]}`,
                  })}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                    {t.calculators.hireDate}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={hireDate}
                    onChange={(e) => setHireDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                    {t.calculators.exitDate}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={exitDate}
                    onChange={(e) => setExitDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 font-mono text-sm text-[#17221B] dark:text-[#F4F7F5]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                    {formatTemplate(t.calculators.monthlyGrossSalary, {
                      currency: settings.currency,
                    })}
                  </label>
                  <NumericInput
                    allowDecimal
                    value={grossSalary}
                    onChange={setGrossSalary}
                    placeholder="40000"
                    className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-base font-bold text-[#17221B] dark:text-[#F4F7F5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                    {t.calculators.monthlyBenefits}
                  </label>
                  <NumericInput
                    allowDecimal
                    value={monthlyBenefits}
                    onChange={setMonthlyBenefits}
                    placeholder="0"
                    className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-base font-bold text-[#17221B] dark:text-[#F4F7F5]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl bg-[#EEF2EF]/75 dark:bg-[#222925]/60 border border-[#CFD8D2] dark:border-white/[0.07] px-4 py-3">
                <span className="text-xs font-medium text-[#17221B] dark:text-[#F4F7F5]">
                  {t.calculators.includeNoticeLabel}
                </span>
                <button
                  type="button"
                  onClick={() => setIncludeNotice((v) => !v)}
                  className={`min-h-[34px] px-3.5 rounded-xl text-xs font-semibold transition-colors ${
                    includeNotice
                      ? 'bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211]'
                      : 'bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.07] text-[#77827B] dark:text-[#929B95]'
                  }`}
                >
                  {includeNotice ? t.calculators.included : t.calculators.excluded}
                </button>
              </div>

              {/* Results */}
              <div className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                      {t.calculators.estimatedTotalSeverance}
                    </p>
                    <p
                      dir="ltr"
                      className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#159B61] dark:text-[#39D98A] tabular-nums"
                    >
                      {formatCurrency(severanceResult.totalEstimate, settings.currency, 0, language)}
                    </p>
                  </div>
                  <div className="text-end">
                    <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                      {t.calculators.workDuration}
                    </p>
                    <p className="mt-1 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums">
                      {severanceResult.validDates
                        ? formatTemplate(t.calculators.durationFormat, {
                            years: severanceResult.fullYears,
                            months: severanceResult.months,
                            days: severanceResult.days,
                          })
                        : t.calculators.invalidDate}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#CFD8D2] dark:border-white/[0.06] space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#77827B] dark:text-[#929B95]">
                      {t.calculators.netSeveranceLabel}
                    </span>
                    <span
                      dir="ltr"
                      className="font-mono font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums shrink-0"
                    >
                      {severanceResult.eligibleForSeverance
                        ? formatCurrency(severanceResult.netSeverance, settings.currency, 0, language)
                        : t.calculators.underOneYear}
                    </span>
                  </div>

                  {includeNotice && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[#77827B] dark:text-[#929B95]">
                        {formatTemplate(t.calculators.grossNoticeLabel, {
                          weeks: severanceResult.noticeWeeks,
                          days: severanceResult.noticeDays,
                        })}
                      </span>
                      <span
                        dir="ltr"
                        className="font-mono font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums shrink-0"
                      >
                        {formatCurrency(severanceResult.grossNotice, settings.currency, 0, language)}
                      </span>
                    </div>
                  )}

                  <p className="pt-1 text-[11px] text-[#77827B] dark:text-[#929B95] leading-relaxed">
                    {t.calculators.severanceNote}
                  </p>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* 3. MESAİ ÜCRETİ SİMÜLATÖRÜ */}
      {activeTab === 'overtime' && (
        <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-[#17221B] dark:text-[#F4F7F5]">
              {t.calculators.overtimeTitle}
            </h2>
            <p className="text-xs text-[#77827B] dark:text-[#929B95]">
              {t.calculators.overtimeDesc}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {formatTemplate(t.calculators.monthlySalaryLabel, {
                  currency: settings.currency,
                })}
              </label>
              <NumericInput
                allowDecimal
                value={simSalary}
                onChange={setSimSalary}
                placeholder="35000"
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.calculators.weeklyNormalHours}
              </label>
              <NumericInput
                allowDecimal
                value={simWeeklyHours}
                onChange={setSimWeeklyHours}
                placeholder="40"
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                {t.calculators.overtimeHoursLabel}
              </label>
              <NumericInput
                allowDecimal
                value={simHours}
                onChange={setSimHours}
                placeholder="4"
                className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setSimRate(50)}
              dir="ltr"
              className={`min-h-[44px] rounded-2xl font-semibold text-xs sm:text-sm transition-colors ${
                simRate === 50
                  ? 'bg-[#D97706] dark:bg-[#F59E0B] text-white dark:text-[#101211]'
                  : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
              }`}
            >
              {language === 'tr' ? '%50 (1.5x)' : '50% (1.5x)'}
            </button>
            <button
              type="button"
              onClick={() => setSimRate(75)}
              dir="ltr"
              className={`min-h-[44px] rounded-2xl font-semibold text-xs sm:text-sm transition-colors ${
                simRate === 75
                  ? 'bg-[#DB2777] dark:bg-[#F472B6] text-white dark:text-[#101211]'
                  : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
              }`}
            >
              {language === 'tr' ? '%75 (1.75x)' : '75% (1.75x)'}
            </button>
            <button
              type="button"
              onClick={() => setSimRate(100)}
              dir="ltr"
              className={`min-h-[44px] rounded-2xl font-semibold text-xs sm:text-sm transition-colors ${
                simRate === 100
                  ? 'bg-[#7C3AED] dark:bg-[#A78BFA] text-white dark:text-[#101211]'
                  : 'bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-[#17221B] dark:text-[#F4F7F5]'
              }`}
            >
              {language === 'tr' ? '%100 (2.0x)' : '100% (2.0x)'}
            </button>
          </div>

          <div className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] p-5 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                  {t.calculators.earnedOvertimeAmount}
                </p>
                <p
                  dir="ltr"
                  className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#159B61] dark:text-[#39D98A] tabular-nums"
                >
                  +{formatCurrency(overtimeSimResult.total, settings.currency, 0, language)}
                </p>
              </div>
              <div className="text-end">
                <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                  {t.calculators.normalHourly}
                </p>
                <p
                  dir="ltr"
                  className="mt-1 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums"
                >
                  {formatCurrency(overtimeSimResult.hourly, settings.currency, 2, language)}
                </p>
              </div>
            </div>
            {country !== 'TR' && (
              <p className="pt-2 border-t border-[#CFD8D2] dark:border-white/[0.06] text-[11px] text-[#77827B] dark:text-[#929B95] leading-relaxed">
                {t.calculators.overtimeGeneralNote}
              </p>
            )}
          </div>
        </section>
      )}

      {/* 4. YILLIK İZİN HESAPLAMA (YALNIZCA TÜRKİYE 4857) */}
      {activeTab === 'leave' && (
        <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-[#17221B] dark:text-[#F4F7F5]">
              {t.calculators.leaveTitle}
            </h2>
            <p className="text-xs text-[#77827B] dark:text-[#929B95]">
              {t.calculators.leaveDesc}
            </p>
          </div>

          {country !== 'TR' ? (
            <div
              data-testid="leave-unsupported-notice"
              className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-4 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">{t.calculators.unsupportedCountryTitle}</p>
                <p className="leading-relaxed opacity-90">
                  {formatTemplate(t.calculators.unsupportedCountryNotice, {
                    country: `${activeCountryDef.flag} ${t.countries.names[country]}`,
                  })}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                    {t.calculators.tenureYears}
                  </label>
                  <NumericInput
                    allowDecimal
                    value={tenureYears}
                    onChange={setTenureYears}
                    placeholder="3"
                    className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                    {t.calculators.unusedLeaveDays}
                  </label>
                  <NumericInput
                    allowDecimal
                    value={unusedLeaveDays}
                    onChange={setUnusedLeaveDays}
                    placeholder="5"
                    className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
                    {formatTemplate(t.calculators.monthlySalaryLabel, {
                      currency: settings.currency,
                    })}
                  </label>
                  <NumericInput
                    allowDecimal
                    value={leaveSalary}
                    onChange={setLeaveSalary}
                    placeholder="35000"
                    className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
                  />
                </div>
              </div>

              <div className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] p-5 space-y-3">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                      {t.calculators.annualLeaveEntitlement}
                    </p>
                    <p className="mt-1 font-display text-2xl font-extrabold text-[#17221B] dark:text-[#F4F7F5] tabular-nums">
                      {leaveResult.entitledDays} {t.common.workDaysUnit}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                      {t.calculators.unusedLeavePayout}
                    </p>
                    <p
                      dir="ltr"
                      className="mt-1 font-display text-2xl font-extrabold text-[#159B61] dark:text-[#39D98A] tabular-nums"
                    >
                      {formatCurrency(leaveResult.payout, settings.currency, 0, language)}
                    </p>
                  </div>
                </div>
                <p className="pt-2 border-t border-[#CFD8D2] dark:border-white/[0.06] text-[11px] text-[#77827B] dark:text-[#929B95]">
                  {t.calculators.leaveNote}
                </p>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
};

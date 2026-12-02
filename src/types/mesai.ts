import type { AppLanguage } from '../i18n/types';

export type SalaryType = 'net' | 'gross';

export type CurrencyCode = 'TRY' | 'USD' | 'EUR' | 'GBP';

export type ThemeMode = 'dark' | 'light' | 'system';

export type OvertimeCalculationMode = 'daily' | 'weekly';

export type CountryCode = 'TR' | 'DE' | 'GB' | 'US' | 'FR' | 'NL' | 'OTHER';

export type SupportedTaxCountryCode = 'TR' | 'DE' | 'GB' | 'US' | 'FR' | 'NL';

export type GermanyTaxClass = 1 | 2 | 3 | 4 | 5 | 6;

export type UKTaxRegion = 'ewni' | 'scotland';

export type USFilingStatus = 'single' | 'married_joint';

export type USStateCode =
  | 'TX'
  | 'FL'
  | 'WA'
  | 'NV'
  | 'TN'
  | 'WY'
  | 'SD'
  | 'AK'
  | 'NH'
  | 'CA'
  | 'NY'
  | 'IL'
  | 'PA'
  | 'NC'
  | 'GA'
  | 'AZ'
  | 'CO'
  | 'IN'
  | 'MA'
  | 'MI'
  | 'UT'
  | 'OTHER';

export interface CountrySettings {
  deTaxClass: GermanyTaxClass;
  deHasChildren: boolean;
  deChurchTax: boolean;
  ukRegion: UKTaxRegion;
  usFilingStatus: USFilingStatus;
  usStateCode: USStateCode;
  frQuotientParts: number;
  nlReachedAowAge: boolean;
}

export type WorkType =
  | 'normal'
  | 'overtime'
  | 'weekend'
  | 'holiday'
  | 'paid_leave'
  | 'unpaid_leave';

export type OvertimeCategory = 'weekday' | 'saturday' | 'sunday' | 'holiday';

export type WorkEntrySource = 'manual' | 'auto_overtime' | 'auto_leave';

export interface OvertimeRateSettings {
  weekday: number; // % (default 50)
  saturday: number; // % (default 50)
  sunday: number; // % (default 100)
  holiday: number; // % (default 100)
}

export interface WorkplaceSettings {
  name: string;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number; // default 200
}

export interface AutoOvertimeSettings {
  enabled: boolean;
  graceMinutes: number; // default 15
  notifyOnStart: boolean;
  notifyOnComplete: boolean;
}

export interface AutoLeaveSettings {
  enabled: boolean;
  promptOnUncertain: boolean;
}

export interface PendingLeaveConfirmation {
  id: string;
  date: string; // YYYY-MM-DD
  reason: 'permission_missing' | 'gps_unavailable' | 'device_rebooted' | 'tracking_uncertain';
  detectedAt: string;
}

export interface AutoTrackingNativeStatus {
  isNativeAndroid: boolean;
  foregroundLocationGranted: boolean;
  backgroundLocationGranted: boolean;
  notificationsGranted: boolean;
  batteryOptimizationIgnored: boolean;
  geofenceRegistered: boolean;
  isInsideWorkplace: boolean;
  activeSessionDate: string | null;
  activeSessionStartMillis: number | null;
  tentativeExitMillis: number | null;
  lastError?: string | null;
}

export interface PayrollLineItem {
  key: string;
  label: string;
  amount: number;
  minutes?: number;
}

export interface PayrollReportData {
  id: string;
  year: number;
  month: number; // 0-indexed (0..11)
  periodLabel: string;
  createdAt: string;
  country: CountryCode;
  currency: CurrencyCode;
  salaryType: SalaryType;
  personName: string;
  workplaceName: string;
  workedDaysCount: number;
  workDaysTotal: number;
  baseSalaryAmount: number;
  weekdayOvertimeMinutes: number;
  weekdayOvertimeAmount: number;
  saturdayOvertimeMinutes: number;
  saturdayOvertimeAmount: number;
  sundayOvertimeMinutes: number;
  sundayOvertimeAmount: number;
  holidayOvertimeMinutes: number;
  holidayOvertimeAmount: number;
  otherExtraAmount: number;
  totalGrossEarnings: number;
  deductionsAvailable: boolean;
  deductionsUnavailableReason?: string;
  sgkDeduction: number | null;
  unemploymentDeduction: number | null;
  incomeTaxDeduction: number | null;
  stampTaxDeduction: number | null;
  otherDeductions: number | null;
  totalDeductions: number | null;
  netPayableAmount: number;
  grossPayableAmount: number;
  entriesCount: number;
}

export interface PayrollRecord {
  id: string;
  year: number;
  month: number; // 0-indexed
  createdAt: string;
  fileName: string;
  report: PayrollReportData;
}

export interface MesaiAlarmSettings {
  enabled: boolean;
  hour: number;
  minute: number;
  daysOfWeek: number[]; // ISO weekdays: 1 = Pzt ... 7 = Paz
}

export type WorkScheduleMode = 'fixed' | 'shift' | 'flexible';

export type ShiftAssignmentMode = 'weekly' | 'cycle' | 'daily';

export interface ShiftTemplate {
  id: string;
  name: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm (may be < startTime for overnight shifts)
  breakMinutes: number;
}

export interface ShiftCycleStep {
  id: string;
  type: 'shift' | 'off';
  shiftId?: string;
  daysCount: number;
}

export interface FixedScheduleConfig {
  startTime: string;
  endTime: string;
  breakMinutes: number;
  workdays: number[]; // ISO weekdays 1..7
}

export interface FlexibleDayRule {
  enabled: boolean;
  startTime: string;
  endTime: string;
  breakMinutes: number;
}

export interface FlexibleScheduleConfig {
  targetDailyHours: number;
  weekdayRules: Record<number, FlexibleDayRule>; // 1..7
}

export interface WorkScheduleSettings {
  mode: WorkScheduleMode;
  fixed: FixedScheduleConfig;
  shifts: ShiftTemplate[];
  shiftAssignmentMode: ShiftAssignmentMode;
  weeklyShiftMap: Record<number, string | 'off'>; // ISO 1..7 -> shiftId | 'off'
  cycleStartDate: string; // YYYY-MM-DD
  cycleSteps: ShiftCycleStep[];
  flexible: FlexibleScheduleConfig;
}

export type DayScheduleOverrideKind = 'shift' | 'custom' | 'leave' | 'holiday' | 'off';

export interface DayScheduleOverride {
  date: string; // YYYY-MM-DD
  kind: DayScheduleOverrideKind;
  shiftId?: string;
  label?: string;
  startTime?: string;
  endTime?: string;
  breakMinutes?: number;
  note?: string;
}

export interface UserSettings {
  userName: string;
  monthlySalary: number;
  salaryType: SalaryType;
  currency: CurrencyCode;
  country?: CountryCode;
  countrySettings?: CountrySettings;
  paymentDay: number;
  dailyWorkHours: number;
  weeklyWorkDays: number;
  weeklyWorkHours: number;
  workStartTime: string;
  workEndTime: string;
  breakMinutes: number;
  overtimeMultiplier: number;
  weekendMultiplier: number;
  overtimeCalculationMode: OvertimeCalculationMode;
  themeMode: ThemeMode;
  onboardingCompleted: boolean;
  language?: AppLanguage;
  alarm?: MesaiAlarmSettings;
  overtimeRates?: OvertimeRateSettings;
  workplace?: WorkplaceSettings;
  autoOvertime?: AutoOvertimeSettings;
  autoLeave?: AutoLeaveSettings;
  workSchedule?: WorkScheduleSettings;
  dayScheduleOverrides?: Record<string, DayScheduleOverride>;
}

export interface WorkEntry {
  id: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  breakMinutes: number;
  workType: WorkType;
  overtimeRatePercent?: number;
  overtimeCategory?: OvertimeCategory;
  appliedOvertimeRatePercent?: number;
  appliedHourlyRate?: number;
  earningsLocked?: boolean;
  source?: WorkEntrySource;
  autoVerifiedExitAt?: string;
  manualDurationMinutes?: number;
  notes: string;
  calculatedDurationMinutes: number;
  overtimeDurationMinutes: number;
  estimatedEarnings: number;
  currency?: CurrencyCode;
  country?: CountryCode;
  isPlanned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WorkEntryInput {
  id?: string;
  date: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  workType: WorkType;
  overtimeRatePercent?: number;
  overtimeCategory?: OvertimeCategory;
  source?: WorkEntrySource;
  autoVerifiedExitAt?: string;
  manualDurationMinutes?: number;
  notes: string;
}

export interface CalculationPreview {
  netMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  estimatedEarnings: number;
  isOvernight: boolean;
  isPlanned: boolean;
  hourlyRate: number;
  appliedMultiplier: number;
  isValid: boolean;
  validationError?: string;
}

export interface OverlapConflict {
  conflictingEntry: WorkEntry;
  message: string;
}

export interface PeriodSummary {
  totalMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  weekendMinutes: number;
  holidayMinutes: number;
  leaveDays: number;
  unpaidLeaveDeduction: number;
  overtimeEarnings: number;
  weekendAndHolidayEarnings: number;
  totalExtraEarnings: number;
  workedDaysCount: number;
  overtimeDaysCount: number;
  averageDailyMinutes: number;
  longestDayDate: string | null;
  longestDayMinutes: number;
  plannedCount: number;
}

export interface BackupPayload {
  app: 'MESAI';
  version: string;
  exportedAt: string;
  settings: UserSettings;
  entries: WorkEntry[];
}

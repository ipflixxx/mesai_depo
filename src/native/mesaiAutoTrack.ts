import { registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { AppLanguage, getTranslations } from '../i18n';
import { getHolidayDatesWindow } from '../services/holidayService';
import {
  AutoTrackingNativeStatus,
  PendingLeaveConfirmation,
  UserSettings,
  WorkEntry,
} from '../types/mesai';
import { getEffectiveWorkdays } from '../utils/calculations';
import { buildNativeScheduleWindows, NativeScheduleWindow } from '../utils/workSchedule';
import { isNativeAndroidPlatform } from './mesaiUpdater';

export interface NativeCurrentLocationResult {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  provider: string;
  timestamp: number;
}

export interface NativeAutoOvertimeCompletedEvent {
  type: 'auto_overtime';
  id: string;
  date: string;
  startMillis: number;
  verifiedExitMillis: number;
}

export interface NativeAutoLeaveCreatedEvent {
  type: 'auto_leave';
  id: string;
  date: string;
}

export interface NativeUncertainLeaveEvent {
  type: 'uncertain_leave';
  id: string;
  date: string;
  reason: PendingLeaveConfirmation['reason'];
  detectedAt: string;
}

export type NativeAutoTrackPendingEvent =
  | NativeAutoOvertimeCompletedEvent
  | NativeAutoLeaveCreatedEvent
  | NativeUncertainLeaveEvent;

export interface AutoTrackNativeNotificationStrings {
  channelName: string;
  channelDesc: string;
  overtimeStartTitle: string;
  overtimeStartBody: string;
  overtimeCompleteTitle: string;
  overtimeCompleteBody: string;
  autoLeaveTitle: string;
  autoLeaveBody: string;
  uncertainLeaveTitle: string;
  uncertainLeaveBody: string;
}

export interface MesaiAutoTrackPlugin {
  getStatus(): Promise<AutoTrackingNativeStatus>;
  saveConfig(options: {
    workplaceName: string;
    latitude: number | null;
    longitude: number | null;
    radiusMeters: number;
    autoOvertimeEnabled: boolean;
    graceMinutes: number;
    notifyOnStart: boolean;
    notifyOnComplete: boolean;
    autoLeaveEnabled: boolean;
    workStartTime: string;
    workEndTime: string;
    workdays: number[];
    holidayDates: string[];
    recordedDates: string[];
    scheduleWindows: NativeScheduleWindow[];
    notificationStrings: AutoTrackNativeNotificationStrings;
  }): Promise<AutoTrackingNativeStatus>;
  syncState(options: {
    recordedDates: string[];
    holidayDates: string[];
  }): Promise<AutoTrackingNativeStatus>;
  getCurrentLocation(): Promise<NativeCurrentLocationResult>;
  requestLocationPermissions(): Promise<AutoTrackingNativeStatus>;
  openBackgroundLocationSettings(): Promise<void>;
  openBatterySettings(): Promise<void>;
  consumePendingEvents(): Promise<{ events: NativeAutoTrackPendingEvent[] }>;
  clearActiveOvertimeSession(): Promise<AutoTrackingNativeStatus>;
  addListener(
    eventName: 'autoTrackEvent',
    listenerFunc: (event: NativeAutoTrackPendingEvent) => void
  ): Promise<PluginListenerHandle>;
}

export const MesaiAutoTrack = registerPlugin<MesaiAutoTrackPlugin>('MesaiAutoTrack');

export function buildDefaultAutoTrackStatus(): AutoTrackingNativeStatus {
  return {
    isNativeAndroid: isNativeAndroidPlatform(),
    foregroundLocationGranted: false,
    backgroundLocationGranted: false,
    notificationsGranted: false,
    batteryOptimizationIgnored: false,
    geofenceRegistered: false,
    isInsideWorkplace: false,
    activeSessionDate: null,
    activeSessionStartMillis: null,
    tentativeExitMillis: null,
    lastError: null,
  };
}

export async function getNativeAutoTrackStatus(): Promise<AutoTrackingNativeStatus> {
  if (!isNativeAndroidPlatform()) {
    return buildDefaultAutoTrackStatus();
  }
  try {
    return await MesaiAutoTrack.getStatus();
  } catch {
    return buildDefaultAutoTrackStatus();
  }
}

export async function syncNativeAutoTrackConfig(
  settings: UserSettings,
  entries: WorkEntry[],
  lang: AppLanguage
): Promise<AutoTrackingNativeStatus> {
  if (!isNativeAndroidPlatform()) {
    return buildDefaultAutoTrackStatus();
  }
  const t = getTranslations(lang);
  const nowYear = new Date().getFullYear();
  const country = settings.country ?? 'TR';
  const holidayDates = getHolidayDatesWindow(nowYear, nowYear + 1, country);
  const recordedDates = Array.from(new Set(entries.map((e) => e.date)));

  try {
    return await MesaiAutoTrack.saveConfig({
      workplaceName: settings.workplace?.name ?? '',
      latitude: settings.workplace?.latitude ?? null,
      longitude: settings.workplace?.longitude ?? null,
      radiusMeters: settings.workplace?.radiusMeters ?? 200,
      autoOvertimeEnabled: Boolean(settings.autoOvertime?.enabled),
      graceMinutes: settings.autoOvertime?.graceMinutes ?? 15,
      notifyOnStart: settings.autoOvertime?.notifyOnStart ?? true,
      notifyOnComplete: settings.autoOvertime?.notifyOnComplete ?? true,
      autoLeaveEnabled: Boolean(settings.autoLeave?.enabled),
      workStartTime: settings.workStartTime || '09:00',
      workEndTime: settings.workEndTime || '18:00',
      workdays: getEffectiveWorkdays(settings),
      holidayDates,
      recordedDates,
      scheduleWindows: buildNativeScheduleWindows(settings),
      notificationStrings: {
        channelName: t.autoTrack.native.channelName,
        channelDesc: t.autoTrack.native.channelDesc,
        overtimeStartTitle: t.autoTrack.native.overtimeStartTitle,
        overtimeStartBody: t.autoTrack.native.overtimeStartBody,
        overtimeCompleteTitle: t.autoTrack.native.overtimeCompleteTitle,
        overtimeCompleteBody: t.autoTrack.native.overtimeCompleteBody,
        autoLeaveTitle: t.autoTrack.native.autoLeaveTitle,
        autoLeaveBody: t.autoTrack.native.autoLeaveBody,
        uncertainLeaveTitle: t.autoTrack.native.uncertainLeaveTitle,
        uncertainLeaveBody: t.autoTrack.native.uncertainLeaveBody,
      },
    });
  } catch {
    return buildDefaultAutoTrackStatus();
  }
}

export async function captureCurrentLocation(): Promise<NativeCurrentLocationResult> {
  if (isNativeAndroidPlatform()) {
    return MesaiAutoTrack.getCurrentLocation();
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('LOCATION_UNSUPPORTED');
  }

  return new Promise<NativeCurrentLocationResult>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy || 0,
          provider: 'browser_geolocation',
          timestamp: pos.timestamp || Date.now(),
        });
      },
      (err) => {
        reject(new Error(err.message || 'LOCATION_FAILED'));
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 10000,
      }
    );
  });
}

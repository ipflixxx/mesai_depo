import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  Bell,
  Check,
  Clock,
  Crosshair,
  MapPin,
  Navigation,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { useMesai } from '../context/MesaiContext';
import { formatTemplate } from '../i18n';
import { MesaiAlarm } from '../native/mesaiAlarm';
import { captureCurrentLocation, MesaiAutoTrack } from '../native/mesaiAutoTrack';
import { isNativeAndroidPlatform } from '../native/mesaiUpdater';
import { getTodayDateString } from '../utils/calculations';
import { resolvePlannedScheduleForDate } from '../utils/workSchedule';
import { NumericInput, parseLocaleNumber } from './NumericInput';

export const AutoOvertimeSettingsSection: React.FC = () => {
  const {
    settings,
    updateSettings,
    autoTrackStatus,
    refreshAutoTrackStatus,
    clearActiveAutoOvertime,
    t,
  } = useMesai();

  const workplace = settings.workplace ?? {
    name: '',
    latitude: null,
    longitude: null,
    radiusMeters: 200,
  };
  const autoOvertime = settings.autoOvertime ?? {
    enabled: false,
    graceMinutes: 15,
    notifyOnStart: true,
    notifyOnComplete: true,
  };

  const [nameInput, setNameInput] = useState(workplace.name);
  const [radiusInput, setRadiusInput] = useState(String(workplace.radiusMeters || 200));
  const [graceInput, setGraceInput] = useState(String(autoOvertime.graceMinutes || 15));
  const [showManualCoords, setShowManualCoords] = useState(false);
  const [latDraft, setLatDraft] = useState(
    workplace.latitude !== null ? String(workplace.latitude) : ''
  );
  const [lngDraft, setLngDraft] = useState(
    workplace.longitude !== null ? String(workplace.longitude) : ''
  );
  const [isLocating, setIsLocating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const isNative = isNativeAndroidPlatform();

  useEffect(() => {
    setNameInput(workplace.name);
    setRadiusInput(String(workplace.radiusMeters || 200));
    setGraceInput(String(autoOvertime.graceMinutes || 15));
    setLatDraft(workplace.latitude !== null ? String(workplace.latitude) : '');
    setLngDraft(workplace.longitude !== null ? String(workplace.longitude) : '');
  }, [
    workplace.name,
    workplace.radiusMeters,
    workplace.latitude,
    workplace.longitude,
    autoOvertime.graceMinutes,
  ]);

  useEffect(() => {
    if (isNative) {
      void refreshAutoTrackStatus();
    }
  }, [isNative, refreshAutoTrackStatus]);

  const hasCoords =
    typeof workplace.latitude === 'number' &&
    Number.isFinite(workplace.latitude) &&
    typeof workplace.longitude === 'number' &&
    Number.isFinite(workplace.longitude);

  const statusBadge = (() => {
    if (!autoOvertime.enabled) {
      return {
        label: t.autoTrack.statusInactive,
        cls: 'bg-[#EEF2EF] dark:bg-[#222925] text-[#77827B] dark:text-[#929B95] border-[#CFD8D2] dark:border-white/[0.08]',
      };
    }
    if (!hasCoords) {
      return {
        label: t.autoTrack.statusLocationNeeded,
        cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
      };
    }
    if (
      isNative &&
      (!autoTrackStatus.foregroundLocationGranted || !autoTrackStatus.backgroundLocationGranted)
    ) {
      return {
        label: t.autoTrack.statusPermissionNeeded,
        cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
      };
    }
    return {
      label: t.autoTrack.statusActive,
      cls: 'bg-[#159B61]/12 dark:bg-[#39D98A]/14 text-[#159B61] dark:text-[#39D98A] border-[#159B61]/25 dark:border-[#39D98A]/25',
    };
  })();

  const handleToggleEnabled = async () => {
    const nextEnabled = !autoOvertime.enabled;
    await updateSettings({
      autoOvertime: {
        ...autoOvertime,
        enabled: nextEnabled,
      },
    });
    if (nextEnabled && isNative) {
      try {
        await MesaiAutoTrack.requestLocationPermissions();
      } catch {
        // Status pill reflects exact permission state
      }
      await refreshAutoTrackStatus();
    }
  };

  const handleSaveCurrentLocation = async () => {
    setStatusMessage(null);
    setIsLocating(true);
    try {
      if (isNative && !autoTrackStatus.foregroundLocationGranted) {
        await MesaiAutoTrack.requestLocationPermissions();
        await refreshAutoTrackStatus();
      }
      const loc = await captureCurrentLocation();
      await updateSettings({
        workplace: {
          ...workplace,
          name: nameInput.trim(),
          latitude: Number(loc.latitude.toFixed(6)),
          longitude: Number(loc.longitude.toFixed(6)),
        },
      });
      setStatusMessage({
        type: 'success',
        text: t.autoTrack.locationSavedSuccess,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMessage({
        type: 'error',
        text: `${t.autoTrack.locationErrorPrefix} ${msg}`,
      });
    } finally {
      setIsLocating(false);
    }
  };

  const handleApplyManualCoords = async () => {
    setStatusMessage(null);
    const lat = parseLocaleNumber(latDraft);
    const lng = parseLocaleNumber(lngDraft);
    if (
      lat === null ||
      lng === null ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      setStatusMessage({
        type: 'error',
        text: `${t.autoTrack.locationErrorPrefix} (-90..90 / -180..180)`,
      });
      return;
    }
    await updateSettings({
      workplace: {
        ...workplace,
        name: nameInput.trim(),
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lng.toFixed(6)),
      },
    });
    setStatusMessage({ type: 'success', text: t.autoTrack.locationSavedSuccess });
  };

  const handleRadiusCommit = async (rawVal: string) => {
    const parsed = parseLocaleNumber(rawVal);
    if (parsed === null) return;
    const clamped = Math.max(50, Math.min(2000, Math.round(parsed)));
    setRadiusInput(String(clamped));
    await updateSettings({
      workplace: {
        ...workplace,
        name: nameInput.trim(),
        radiusMeters: clamped,
      },
    });
  };

  const handleGraceCommit = async (rawVal: string) => {
    const parsed = parseLocaleNumber(rawVal);
    if (parsed === null) return;
    const clamped = Math.max(1, Math.min(60, Math.round(parsed)));
    setGraceInput(String(clamped));
    await updateSettings({
      autoOvertime: {
        ...autoOvertime,
        graceMinutes: clamped,
      },
    });
  };

  const radiusVal = Math.max(50, Math.min(1000, Number(radiusInput) || workplace.radiusMeters || 200));

  return (
    <div className="space-y-4">
      {/* Main Toggle + Status */}
      <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Navigation className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
              <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                {t.autoTrack.title}
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#77827B] dark:text-[#929B95] leading-relaxed">
              {t.autoTrack.desc}
            </p>
          </div>
          <span
            data-testid="auto-overtime-status"
            className={`shrink-0 rounded-xl border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${statusBadge.cls}`}
          >
            {statusBadge.label}
          </span>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={autoOvertime.enabled}
          data-testid="toggle-auto-overtime"
          onClick={() => void handleToggleEnabled()}
          className="w-full rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-4 py-3 flex items-center justify-between gap-3 text-start transition-colors"
        >
          <span className="text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]">
            {t.autoTrack.enableAutoOvertime}
          </span>
          <span
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              autoOvertime.enabled
                ? 'bg-[#159B61] dark:bg-[#39D98A]'
                : 'bg-[#CBD5CF] dark:bg-white/[0.16]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                autoOvertime.enabled ? 'translate-x-6 rtl:-translate-x-6' : 'translate-x-1 rtl:-translate-x-1'
              }`}
            />
          </span>
        </button>

        {!isNative && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/20 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t.autoTrack.webPreviewNotice}</span>
          </div>
        )}

        {(() => {
          const todayPlan = resolvePlannedScheduleForDate(getTodayDateString(), settings);
          return (
            <p className="text-[11px] text-[#77827B] dark:text-[#929B95] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 shrink-0 text-[#159B61] dark:text-[#39D98A]" />
              <span>
                {todayPlan.isWorkday
                  ? formatTemplate(t.workSchedule.calendarShiftLinkNote, {
                      start: todayPlan.startTime,
                      end: todayPlan.endTime,
                    })
                  : `${t.workSchedule.calendarNoPlan} · ${t.workSchedule.title}`}
              </span>
            </p>
          );
        })()}
      </section>

      {/* Active Session Banner if tracking is ongoing on Android */}
      {isNative && autoTrackStatus.activeSessionStartMillis !== null && (
        <section className="rounded-3xl bg-[#159B61]/10 dark:bg-[#39D98A]/12 border border-[#159B61]/30 dark:border-[#39D98A]/30 p-4 sm:p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#159B61] dark:text-[#39D98A]">
              {t.autoTrack.activeSessionTitle}
            </p>
            <button
              type="button"
              onClick={() => void clearActiveAutoOvertime()}
              className="inline-flex items-center gap-1 rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] px-2.5 py-1 text-[11px] font-semibold text-[#17221B] dark:text-[#F4F7F5]"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{t.autoTrack.clearSessionBtn}</span>
            </button>
          </div>
          <p className="text-xs text-[#17221B] dark:text-[#F4F7F5]">
            {autoTrackStatus.tentativeExitMillis
              ? formatTemplate(t.autoTrack.activeSessionExitPending, {
                  time: new Date(autoTrackStatus.tentativeExitMillis).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                })
              : formatTemplate(t.autoTrack.activeSessionRunning, {
                  time: new Date(autoTrackStatus.activeSessionStartMillis).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                })}
          </p>
        </section>
      )}

      {/* Workplace Location Setup (100% Free Native Location — Zero Maps APIs) */}
      <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
          <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
            {t.autoTrack.workplaceTitle}
          </h2>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#77827B] dark:text-[#929B95] mb-1.5">
            {t.autoTrack.workplaceNameLabel}
          </label>
          <input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            onBlur={() => {
              if (nameInput.trim() !== workplace.name) {
                void updateSettings({
                  workplace: { ...workplace, name: nameInput.trim() },
                });
              }
            }}
            placeholder={t.autoTrack.workplaceNamePlaceholder}
            className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3.5 text-sm text-[#17221B] dark:text-[#F4F7F5] focus:outline-none focus:ring-2 focus:ring-[#159B61] dark:focus:ring-[#39D98A]"
          />
        </div>

        <button
          type="button"
          data-testid="save-current-location-btn"
          disabled={isLocating}
          onClick={() => void handleSaveCurrentLocation()}
          className="w-full min-h-[46px] rounded-2xl bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211] font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.99] transition-all"
        >
          <Crosshair className="w-4 h-4" />
          <span>
            {isLocating ? t.autoTrack.fetchingLocation : t.autoTrack.saveCurrentLocationBtn}
          </span>
        </button>

        {/* Clean Pure SVG Geofence Zone Card (Zero Paid Map APIs) */}
        <div className="rounded-2xl bg-[#EEF2EF]/80 dark:bg-[#222925]/70 border border-[#CFD8D2] dark:border-white/[0.07] p-3.5 flex items-center gap-3.5">
          <div className="w-16 h-16 shrink-0 rounded-2xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] flex items-center justify-center">
            <svg viewBox="0 0 64 64" className="w-12 h-12" aria-hidden="true">
              <circle
                cx="32"
                cy="32"
                r={Math.max(12, Math.min(26, 10 + (radiusVal / 1000) * 16))}
                fill={hasCoords ? 'rgba(21,155,97,0.14)' : 'rgba(119,130,123,0.12)'}
                stroke={hasCoords ? '#159B61' : '#77827B'}
                strokeWidth="1.5"
                strokeDasharray="3 2"
              />
              <circle cx="32" cy="32" r="4.5" fill={hasCoords ? '#159B61' : '#77827B'} />
            </svg>
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-[11px] font-medium text-[#77827B] dark:text-[#929B95]">
              {t.autoTrack.coordsLabel}
            </p>
            {hasCoords ? (
              <p
                dir="ltr"
                data-testid="saved-workplace-coords"
                className="font-mono text-xs sm:text-sm font-bold text-[#17221B] dark:text-[#F4F7F5] tabular-nums truncate"
              >
                {workplace.latitude!.toFixed(6)}, {workplace.longitude!.toFixed(6)}
              </p>
            ) : (
              <p className="text-xs text-[#77827B] dark:text-[#929B95]">
                {t.autoTrack.noLocationSaved}
              </p>
            )}
            <p className="text-[11px] font-mono text-[#159B61] dark:text-[#39D98A] tabular-nums">
              Ø {radiusInput || workplace.radiusMeters} m
            </p>
          </div>
        </div>

        {/* Radius Slider + Manual Coordinates Toggle */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="workplace-radius-range"
              className="text-xs font-medium text-[#77827B] dark:text-[#929B95]"
            >
              {t.autoTrack.radiusLabel}
            </label>
            <div className="flex items-center gap-1">
              <NumericInput
                data-testid="workplace-radius-input"
                value={radiusInput}
                onChange={(v) => setRadiusInput(v)}
                onBlur={() => void handleRadiusCommit(radiusInput)}
                className="w-16 rounded-lg bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-2 py-1 text-end font-mono text-xs font-bold text-[#17221B] dark:text-[#F4F7F5]"
              />
              <span className="text-xs text-[#77827B] dark:text-[#929B95]">m</span>
            </div>
          </div>
          <input
            id="workplace-radius-range"
            type="range"
            min={50}
            max={1000}
            step={25}
            value={radiusVal}
            onChange={(e) => setRadiusInput(e.target.value)}
            onMouseUp={(e) => void handleRadiusCommit((e.target as HTMLInputElement).value)}
            onTouchEnd={(e) => void handleRadiusCommit((e.target as HTMLInputElement).value)}
            className="w-full accent-[#159B61] dark:accent-[#39D98A]"
          />
          <p className="text-[11px] text-[#77827B] dark:text-[#929B95]">{t.autoTrack.radiusHint}</p>
        </div>

        <div>
          <button
            type="button"
            data-testid="toggle-manual-coords"
            onClick={() => setShowManualCoords((v) => !v)}
            className="text-xs font-semibold text-[#159B61] dark:text-[#39D98A] hover:opacity-80"
          >
            {t.autoTrack.manualCoordsToggle}
          </button>

          {showManualCoords && (
            <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                dir="ltr"
                data-testid="manual-lat-input"
                value={latDraft}
                onChange={(e) => setLatDraft(e.target.value)}
                placeholder={t.autoTrack.latitudeLabel}
                aria-label={t.autoTrack.latitudeLabel}
                className="min-h-[42px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 font-mono text-xs text-[#17221B] dark:text-[#F4F7F5]"
              />
              <input
                type="text"
                dir="ltr"
                data-testid="manual-lng-input"
                value={lngDraft}
                onChange={(e) => setLngDraft(e.target.value)}
                placeholder={t.autoTrack.longitudeLabel}
                aria-label={t.autoTrack.longitudeLabel}
                className="min-h-[42px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 font-mono text-xs text-[#17221B] dark:text-[#F4F7F5]"
              />
              <button
                type="button"
                data-testid="apply-manual-coords-btn"
                onClick={() => void handleApplyManualCoords()}
                className="min-h-[42px] rounded-xl bg-[#159B61]/12 dark:bg-[#39D98A]/14 border border-[#159B61]/30 dark:border-[#39D98A]/30 text-xs font-semibold text-[#159B61] dark:text-[#39D98A]"
              >
                {t.autoTrack.applyManualCoords}
              </button>
            </div>
          )}
        </div>

        {statusMessage && (
          <p
            className={`text-xs font-medium ${
              statusMessage.type === 'success'
                ? 'text-[#159B61] dark:text-[#39D98A]'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {statusMessage.text}
          </p>
        )}
      </section>

      {/* Exit Verification & Notifications */}
      <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
          <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
            {t.autoTrack.graceTitle}
          </h2>
        </div>

        <div className="flex items-center justify-between gap-3">
          <label
            htmlFor="auto-grace-minutes"
            className="text-xs font-medium text-[#77827B] dark:text-[#929B95]"
          >
            {t.autoTrack.graceLabel}
          </label>
          <NumericInput
            id="auto-grace-minutes"
            data-testid="grace-minutes-input"
            value={graceInput}
            onChange={(v) => setGraceInput(v)}
            onBlur={() => void handleGraceCommit(graceInput)}
            className="w-20 min-h-[40px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 text-end font-mono text-sm font-bold text-[#17221B] dark:text-[#F4F7F5]"
          />
        </div>
        <p className="text-[11px] text-[#77827B] dark:text-[#929B95] leading-relaxed">
          {t.autoTrack.graceDesc}
        </p>

        <div className="pt-3 border-t border-[#D7E0DA] dark:border-white/[0.06] space-y-2">
          <p className="text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5]">
            {t.autoTrack.notificationsPrefsTitle}
          </p>
          <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
            <span className="text-xs text-[#77827B] dark:text-[#929B95]">
              {t.autoTrack.notifyStartLabel}
            </span>
            <input
              type="checkbox"
              checked={autoOvertime.notifyOnStart}
              onChange={(e) =>
                void updateSettings({
                  autoOvertime: { ...autoOvertime, notifyOnStart: e.target.checked },
                })
              }
              className="h-4 w-4 accent-[#159B61] dark:accent-[#39D98A]"
            />
          </label>
          <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
            <span className="text-xs text-[#77827B] dark:text-[#929B95]">
              {t.autoTrack.notifyCompleteLabel}
            </span>
            <input
              type="checkbox"
              checked={autoOvertime.notifyOnComplete}
              onChange={(e) =>
                void updateSettings({
                  autoOvertime: { ...autoOvertime, notifyOnComplete: e.target.checked },
                })
              }
              className="h-4 w-4 accent-[#159B61] dark:accent-[#39D98A]"
            />
          </label>
        </div>
      </section>

      {/* Permissions Checklist */}
      <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]">
            {t.autoTrack.permissionsTitle}
          </h2>
          {isNative && (
            <button
              type="button"
              onClick={() => void refreshAutoTrackStatus()}
              aria-label={t.common.retry}
              className="min-h-[32px] min-w-[32px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] flex items-center justify-center text-[#77827B] dark:text-[#929B95]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="divide-y divide-[#D7E0DA] dark:divide-white/[0.06] text-xs">
          {[
            {
              label: t.autoTrack.permForeground,
              ok: autoTrackStatus.foregroundLocationGranted,
            },
            {
              label: t.autoTrack.permBackground,
              ok: autoTrackStatus.backgroundLocationGranted,
            },
            {
              label: t.autoTrack.permNotifications,
              ok: autoTrackStatus.notificationsGranted,
            },
            {
              label: t.autoTrack.permBattery,
              ok: autoTrackStatus.batteryOptimizationIgnored,
            },
          ].map((item) => (
            <div key={item.label} className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-[#77827B] dark:text-[#929B95]">{item.label}</span>
              <span
                className={`inline-flex items-center gap-1 font-semibold ${
                  item.ok
                    ? 'text-[#159B61] dark:text-[#39D98A]'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {item.ok && <Check className="w-3.5 h-3.5" />}
                {item.ok ? t.autoTrack.permGranted : t.autoTrack.permMissing}
              </span>
            </div>
          ))}
        </div>

        {isNative && (
          <div className="flex flex-wrap gap-2 pt-1">
            {!autoTrackStatus.foregroundLocationGranted && (
              <button
                type="button"
                onClick={() =>
                  void MesaiAutoTrack.requestLocationPermissions().then(() => refreshAutoTrackStatus())
                }
                className="min-h-[38px] px-3 rounded-xl bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211] text-xs font-semibold"
              >
                {t.autoTrack.grantLocationBtn}
              </button>
            )}
            {!autoTrackStatus.backgroundLocationGranted && (
              <button
                type="button"
                onClick={() => void MesaiAutoTrack.openBackgroundLocationSettings()}
                className="min-h-[38px] px-3 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.08] text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5]"
              >
                {t.autoTrack.openBgSettingsBtn}
              </button>
            )}
            {!autoTrackStatus.notificationsGranted && (
              <button
                type="button"
                onClick={() =>
                  void MesaiAlarm.requestNotificationPermission().then(() => refreshAutoTrackStatus())
                }
                className="min-h-[38px] px-3 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.08] text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5] inline-flex items-center gap-1.5"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>{t.alarm.grantNotifPerm}</span>
              </button>
            )}
            {!autoTrackStatus.batteryOptimizationIgnored && (
              <button
                type="button"
                onClick={() => void MesaiAutoTrack.openBatterySettings()}
                className="min-h-[38px] px-3 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.08] text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5] inline-flex items-center gap-1.5"
              >
                <BatteryCharging className="w-3.5 h-3.5" />
                <span>{t.autoTrack.openBatteryBtn}</span>
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
};

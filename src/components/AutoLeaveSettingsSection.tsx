import React from 'react';
import { CalendarCheck2, Check, ShieldCheck } from 'lucide-react';
import { useMesai } from '../context/MesaiContext';
import { formatLocalizedDate } from '../utils/calculations';

export const AutoLeaveSettingsSection: React.FC = () => {
  const {
    settings,
    updateSettings,
    pendingLeaveConfirmations,
    confirmPendingLeave,
    dismissPendingLeave,
    language,
    t,
  } = useMesai();

  const autoLeave = settings.autoLeave ?? {
    enabled: false,
    promptOnUncertain: true,
  };

  const getReasonText = (reason: string) => {
    if (reason === 'permission_missing') return t.autoTrack.pendingReasonPermission;
    if (reason === 'gps_unavailable') return t.autoTrack.pendingReasonGps;
    if (reason === 'device_rebooted') return t.autoTrack.pendingReasonReboot;
    return t.autoTrack.pendingReasonUncertain;
  };

  return (
    <div className="space-y-4">
      <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <CalendarCheck2 className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
              <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
                {t.autoTrack.leaveTitle}
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#77827B] dark:text-[#929B95] leading-relaxed">
              {t.autoTrack.leaveDesc}
            </p>
          </div>
          <span
            data-testid="auto-leave-status"
            className={`shrink-0 rounded-xl border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
              autoLeave.enabled
                ? 'bg-[#159B61]/12 dark:bg-[#39D98A]/14 text-[#159B61] dark:text-[#39D98A] border-[#159B61]/25 dark:border-[#39D98A]/25'
                : 'bg-[#EEF2EF] dark:bg-[#222925] text-[#77827B] dark:text-[#929B95] border-[#CFD8D2] dark:border-white/[0.08]'
            }`}
          >
            {autoLeave.enabled ? t.autoTrack.statusActive : t.autoTrack.statusInactive}
          </span>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={autoLeave.enabled}
          data-testid="toggle-auto-leave"
          onClick={() =>
            void updateSettings({
              autoLeave: { ...autoLeave, enabled: !autoLeave.enabled },
            })
          }
          className="w-full rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-4 py-3 flex items-center justify-between gap-3 text-start transition-colors"
        >
          <span className="text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]">
            {t.autoTrack.enableAutoLeave}
          </span>
          <span
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              autoLeave.enabled
                ? 'bg-[#159B61] dark:bg-[#39D98A]'
                : 'bg-[#CBD5CF] dark:bg-white/[0.16]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                autoLeave.enabled ? 'translate-x-6 rtl:-translate-x-6' : 'translate-x-1 rtl:-translate-x-1'
              }`}
            />
          </span>
        </button>

        <div className="rounded-2xl bg-[#EEF2EF]/70 dark:bg-[#222925]/60 border border-[#CFD8D2] dark:border-white/[0.07] p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5]">
            <ShieldCheck className="w-4 h-4 text-[#159B61] dark:text-[#39D98A]" />
            <span>{t.autoTrack.leaveRulesTitle}</span>
          </div>
          <ul className="space-y-1.5 text-xs text-[#77827B] dark:text-[#929B95]">
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-[#159B61] dark:text-[#39D98A] shrink-0 mt-0.5" />
              <span>{t.autoTrack.leaveRuleWorkdays}</span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-[#159B61] dark:text-[#39D98A] shrink-0 mt-0.5" />
              <span>{t.autoTrack.leaveRuleHolidays}</span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-[#159B61] dark:text-[#39D98A] shrink-0 mt-0.5" />
              <span>{t.autoTrack.leaveRuleSafety}</span>
            </li>
          </ul>
        </div>
      </section>

      {/* Pending Uncertain Day Confirmations */}
      <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-3">
        <h2 className="text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]">
          {t.autoTrack.pendingTitle}
        </h2>

        {pendingLeaveConfirmations.length === 0 ? (
          <p className="text-xs text-[#77827B] dark:text-[#929B95] py-2">
            {t.autoTrack.pendingEmpty}
          </p>
        ) : (
          <div className="space-y-2.5">
            {pendingLeaveConfirmations.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] p-3.5 space-y-2.5"
              >
                <div>
                  <p className="text-xs font-bold text-[#17221B] dark:text-[#F4F7F5]">
                    {formatLocalizedDate(item.date, true, language)}
                  </p>
                  <p className="text-[11px] text-[#77827B] dark:text-[#929B95] mt-0.5">
                    {getReasonText(item.reason)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void confirmPendingLeave(item.id, 'paid_leave')}
                    className="min-h-[36px] px-3 rounded-xl bg-[#2563EB] dark:bg-[#60A5FA] text-white dark:text-[#101211] text-xs font-semibold"
                  >
                    {t.autoTrack.confirmPaidLeaveBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => void confirmPendingLeave(item.id, 'unpaid_leave')}
                    className="min-h-[36px] px-3 rounded-xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CFD8D2] dark:border-white/[0.08] text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5]"
                  >
                    {t.autoTrack.confirmUnpaidLeaveBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => void dismissPendingLeave(item.id)}
                    className="min-h-[36px] px-3 rounded-xl text-xs font-medium text-[#77827B] dark:text-[#929B95] hover:opacity-80"
                  >
                    {t.autoTrack.dismissPendingBtn}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

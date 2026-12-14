import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  FileText,
  History,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { useMesai } from '../context/MesaiContext';
import { adService } from '../services/adService';
import {
  buildPayrollReport,
  createPayrollHistoryRecord,
  renderPayrollPdfDocument,
  savePayrollPdfToDevice,
  sharePayrollPdf,
} from '../services/payrollPdfService';
import { PayrollReportData } from '../types/mesai';
import { formatCurrency } from '../utils/calculations';
import { revokePreviewObjectUrl } from '../utils/exportUtils';

interface ActivePreviewState {
  report: PayrollReportData;
  previewDataUrl: string;
  pdfBlob: Blob;
  fileName: string;
}

export const PayrollSettingsSection: React.FC = () => {
  const {
    settings,
    entries,
    payrollHistory,
    addPayrollRecord,
    deletePayrollRecord,
    language,
    locale,
    t,
  } = useMesai();

  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth());
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [isGenerating, setIsGenerating] = useState(false);
  const [activePreview, setActivePreview] = useState<ActivePreviewState | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    adService.setBannerSuppressed('payroll-preview-modal', Boolean(activePreview));
    const currentPreviewUrl = activePreview?.previewDataUrl;
    return () => {
      adService.setBannerSuppressed('payroll-preview-modal', false);
      revokePreviewObjectUrl(currentPreviewUrl);
    };
  }, [activePreview]);

  const monthOptions = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { month: 'long' });
    return Array.from({ length: 12 }, (_, idx) => {
      const label = fmt.format(new Date(2026, idx, 1));
      return {
        value: idx,
        label: label.charAt(0).toLocaleUpperCase(locale) + label.slice(1),
      };
    });
  }, [locale]);

  const yearOptions = useMemo(() => {
    const cur = now.getFullYear();
    return [cur - 2, cur - 1, cur, cur + 1];
  }, [now]);

  const handleGenerate = async () => {
    setFeedback(null);
    setIsGenerating(true);
    let generatedAndOpened = false;
    try {
      const report = buildPayrollReport({
        entries,
        settings,
        year: selectedYear,
        month: selectedMonth,
        lang: language,
      });
      const rendered = await renderPayrollPdfDocument(report, language);
      if (!rendered) {
        setFeedback({ type: 'error', text: t.payroll.saveFailed });
        return;
      }
      const record = createPayrollHistoryRecord(report);
      await addPayrollRecord(record);
      setActivePreview({
        report,
        previewDataUrl: rendered.previewDataUrl,
        pdfBlob: rendered.pdfBlob,
        fileName: rendered.fileName,
      });
      generatedAndOpened = true;
    } catch {
      setFeedback({ type: 'error', text: t.payroll.saveFailed });
    } finally {
      setIsGenerating(false);
    }

    if (generatedAndOpened) {
      void adService.recordSuccessfulPayrollGenerate();
    }
  };

  const handleOpenHistoryRecord = async (report: PayrollReportData) => {
    setFeedback(null);
    try {
      const rendered = await renderPayrollPdfDocument(report, language);
      if (!rendered) {
        setFeedback({ type: 'error', text: t.payroll.saveFailed });
        return;
      }
      setActivePreview({
        report,
        previewDataUrl: rendered.previewDataUrl,
        pdfBlob: rendered.pdfBlob,
        fileName: rendered.fileName,
      });
    } catch {
      setFeedback({ type: 'error', text: t.payroll.saveFailed });
    }
  };

  const handleSaveToDevice = async () => {
    if (!activePreview) return;
    setFeedback(null);
    try {
      const res = await savePayrollPdfToDevice(activePreview.pdfBlob, activePreview.fileName);
      if (res.saved) {
        setFeedback({ type: 'success', text: t.payroll.savedToDeviceSuccess });
      } else {
        setFeedback({ type: 'error', text: t.payroll.saveFailed });
      }
    } catch {
      setFeedback({ type: 'error', text: t.payroll.saveFailed });
    }
  };

  const handleShare = async () => {
    if (!activePreview) return;
    setFeedback(null);
    try {
      await sharePayrollPdf(activePreview.pdfBlob, activePreview.fileName);
    } catch {
      setFeedback({ type: 'error', text: t.payroll.saveFailed });
    }
  };

  return (
    <div className="space-y-4">
      {/* Period Selection & Generate Button */}
      <section className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div>
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
            <h2 className="text-base font-semibold text-[#17221B] dark:text-[#F4F7F5]">
              {t.payroll.title}
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#77827B] dark:text-[#929B95] leading-relaxed">
            {t.payroll.desc}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label
              htmlFor="payroll-month-select"
              className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5"
            >
              {t.payroll.monthLabel}
            </label>
            <select
              id="payroll-month-select"
              data-testid="payroll-month-select"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
              className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 text-sm font-medium text-[#17221B] dark:text-[#F4F7F5]"
            >
              {monthOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="payroll-year-select"
              className="block text-[11px] font-medium text-[#77827B] dark:text-[#929B95] mb-1.5"
            >
              {t.payroll.yearLabel}
            </label>
            <select
              id="payroll-year-select"
              data-testid="payroll-year-select"
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="w-full min-h-[44px] rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] px-3 font-mono text-sm font-medium text-[#17221B] dark:text-[#F4F7F5]"
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="button"
          data-testid="generate-payroll-btn"
          disabled={isGenerating}
          onClick={() => void handleGenerate()}
          className="w-full min-h-[48px] rounded-2xl bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211] font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.99] transition-all"
        >
          <FileText className="w-4 h-4" />
          <span>{isGenerating ? t.payroll.generating : t.payroll.generateBtn}</span>
        </button>

        {feedback && (
          <div
            className={`flex items-center gap-2 text-xs font-medium ${
              feedback.type === 'success'
                ? 'text-[#159B61] dark:text-[#39D98A]'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {feedback.type === 'success' && <Check className="w-4 h-4 shrink-0" />}
            <span>{feedback.text}</span>
          </div>
        )}
      </section>

      {/* Bordro Geçmişi */}
      <section
        data-testid="payroll-history-section"
        className="rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.08] p-4 sm:p-6 space-y-3"
      >
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-[#159B61] dark:text-[#39D98A] shrink-0" />
          <h2 className="text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5]">
            {t.payroll.historyTitle}
          </h2>
        </div>

        {payrollHistory.length === 0 ? (
          <p className="text-xs text-[#77827B] dark:text-[#929B95] py-2">
            {t.payroll.historyEmpty}
          </p>
        ) : (
          <div className="divide-y divide-[#D7E0DA] dark:divide-white/[0.06]">
            {payrollHistory.map((rec) => (
              <div
                key={rec.id}
                data-testid={`payroll-history-item-${rec.id}`}
                className="py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5] truncate">
                    {rec.report.periodLabel}
                  </p>
                  <p
                    dir="ltr"
                    className="text-xs font-mono text-[#159B61] dark:text-[#39D98A] tabular-nums mt-0.5"
                  >
                    {formatCurrency(
                      rec.report.netPayableAmount,
                      rec.report.currency,
                      0,
                      language
                    )}{' '}
                    <span className="text-[#77827B] dark:text-[#929B95] font-sans">
                      · {new Date(rec.createdAt).toLocaleDateString(locale)}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-testid={`payroll-open-${rec.id}`}
                    onClick={() => void handleOpenHistoryRecord(rec.report)}
                    className="min-h-[36px] px-3 rounded-xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.07] text-xs font-semibold text-[#17221B] dark:text-[#F4F7F5] inline-flex items-center gap-1.5"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{t.payroll.openPreviewBtn}</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`payroll-delete-${rec.id}`}
                    aria-label={t.payroll.deleteRecordBtn}
                    title={t.payroll.deleteRecordBtn}
                    onClick={() => void deletePayrollRecord(rec.id)}
                    className="min-h-[36px] min-w-[36px] rounded-xl text-red-600/80 dark:text-red-400/80 hover:bg-red-500/10 flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* A4 Payroll PDF Preview Modal */}
      {activePreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-6"
          onClick={() => setActivePreview(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.payroll.previewTitle}
            data-testid="payroll-preview-modal"
            className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-3xl bg-[#FFFFFF] dark:bg-[#191E1B] border border-[#CBD5CF] dark:border-white/[0.1] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[#D7E0DA] dark:border-white/[0.08]">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-[#17221B] dark:text-[#F4F7F5] truncate">
                  {t.payroll.previewTitle} · {activePreview.report.periodLabel}
                </h3>
                <p className="text-[11px] font-mono text-[#77827B] dark:text-[#929B95] truncate">
                  {activePreview.fileName}
                </p>
              </div>
              <button
                type="button"
                data-testid="close-payroll-preview-btn"
                onClick={() => setActivePreview(null)}
                aria-label={t.common.close}
                className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-[#77827B] dark:text-[#929B95] hover:bg-[#EEF2EF] dark:hover:bg-[#222925]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto bg-[#E5EBE7] dark:bg-[#0F1311] p-3 sm:p-5 flex justify-center">
              <img
                src={activePreview.previewDataUrl}
                alt={activePreview.fileName}
                className="w-full max-w-[540px] h-auto rounded-lg shadow-md border border-black/10 bg-white object-contain"
              />
            </div>

            <div className="p-4 border-t border-[#D7E0DA] dark:border-white/[0.08] flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                data-testid="payroll-save-pdf-btn"
                onClick={() => void handleSaveToDevice()}
                className="flex-1 min-h-[44px] px-4 rounded-2xl bg-[#159B61] dark:bg-[#39D98A] text-white dark:text-[#101211] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>{t.payroll.saveToDeviceBtn}</span>
              </button>
              <button
                type="button"
                data-testid="payroll-share-pdf-btn"
                onClick={() => void handleShare()}
                className="min-h-[44px] px-4 rounded-2xl bg-[#EEF2EF] dark:bg-[#222925] border border-[#CFD8D2] dark:border-white/[0.08] text-xs sm:text-sm font-semibold text-[#17221B] dark:text-[#F4F7F5] inline-flex items-center justify-center gap-2"
              >
                <Share2 className="w-4 h-4" />
                <span>{t.payroll.sharePdfBtn}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

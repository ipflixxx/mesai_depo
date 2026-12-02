import { CountryManager } from '../country/CountryManager';
import { AppLanguage, formatTemplate, getLanguageMeta, getTranslations } from '../i18n';
import { isNativeAndroidPlatform, MesaiUpdater } from '../native/mesaiUpdater';
import { TaxCalculationEngine } from '../tax/TaxCalculationEngine';
import {
  OvertimeCategory,
  PayrollRecord,
  PayrollReportData,
  UserSettings,
  WorkEntry,
} from '../types/mesai';
import {
  detectOvertimeCategoryForDate,
  formatCurrency,
  formatDuration,
  formatMonthYear,
  getEffectiveWorkdays,
  getTodayDateString,
} from '../utils/calculations';
import { blobToBase64, wrapJpegInPdf } from '../utils/exportUtils';

function countPlannedWorkdaysInMonth(
  year: number,
  monthZeroIndexed: number,
  workdays: number[]
): number {
  const daysInMonth = new Date(Date.UTC(year, monthZeroIndexed + 1, 0)).getUTCDate();
  const set = new Set(workdays);
  let count = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const jsDay = new Date(Date.UTC(year, monthZeroIndexed, d)).getUTCDay();
    const isoDay = jsDay === 0 ? 7 : jsDay;
    if (set.has(isoDay)) count++;
  }
  return count;
}

export function buildPayrollReport(params: {
  entries: WorkEntry[];
  settings: UserSettings;
  year: number;
  month: number; // 0-indexed
  lang?: AppLanguage;
  todayStr?: string;
}): PayrollReportData {
  const { entries, settings, year, month, lang = 'tr', todayStr = getTodayDateString() } = params;
  const activeCountry = settings.country ?? 'TR';
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;

  const realizedMonthEntries = entries.filter(
    (e) =>
      e.date.startsWith(monthPrefix) &&
      !e.isPlanned &&
      e.date <= todayStr &&
      (!e.currency || e.currency === settings.currency) &&
      (!e.country || e.country === activeCountry)
  );

  let weekdayOvertimeMinutes = 0;
  let weekdayOvertimeAmount = 0;
  let saturdayOvertimeMinutes = 0;
  let saturdayOvertimeAmount = 0;
  let sundayOvertimeMinutes = 0;
  let sundayOvertimeAmount = 0;
  let holidayOvertimeMinutes = 0;
  let holidayOvertimeAmount = 0;
  let otherExtraAmount = 0;

  const workedDaySet = new Set<string>();

  for (const e of realizedMonthEntries) {
    if (e.workType === 'paid_leave') {
      continue;
    }
    if (e.workType === 'unpaid_leave') {
      otherExtraAmount -= Math.abs(e.estimatedEarnings);
      continue;
    }

    workedDaySet.add(e.date);

    const otMins =
      e.overtimeDurationMinutes > 0
        ? e.overtimeDurationMinutes
        : e.workType === 'normal'
        ? 0
        : e.calculatedDurationMinutes;

    const earn = e.estimatedEarnings;
    if (otMins <= 0 && earn === 0) continue;

    const category: OvertimeCategory =
      e.overtimeCategory ??
      detectOvertimeCategoryForDate(e.date, activeCountry, e.workType);

    if (category === 'holiday') {
      holidayOvertimeMinutes += otMins;
      holidayOvertimeAmount += earn;
    } else if (category === 'saturday') {
      saturdayOvertimeMinutes += otMins;
      saturdayOvertimeAmount += earn;
    } else if (category === 'sunday') {
      sundayOvertimeMinutes += otMins;
      sundayOvertimeAmount += earn;
    } else {
      weekdayOvertimeMinutes += otMins;
      weekdayOvertimeAmount += earn;
    }
  }

  const baseSalaryAmount = Math.max(0, settings.monthlySalary || 0);
  const overtimeEarningsTotal =
    weekdayOvertimeAmount +
    saturdayOvertimeAmount +
    sundayOvertimeAmount +
    holidayOvertimeAmount +
    otherExtraAmount;
  const totalDisplayedEarnings = baseSalaryAmount + overtimeEarningsTotal;

  let deductionsAvailable = false;
  let deductionsUnavailableReason: string | undefined;
  let sgkDeduction: number | null = null;
  let unemploymentDeduction: number | null = null;
  let incomeTaxDeduction: number | null = null;
  let stampTaxDeduction: number | null = null;
  let otherDeductions: number | null = null;
  let totalDeductions: number | null = null;
  let grossPayableAmount = totalDisplayedEarnings;
  let netPayableAmount = totalDisplayedEarnings;

  const t = getTranslations(lang);
  if (!TaxCalculationEngine.isSupported(activeCountry)) {
    deductionsUnavailableReason = t.payroll.deductionsUnsupportedCountry;
  } else if (baseSalaryAmount <= 0) {
    deductionsUnavailableReason = t.payroll.deductionsNeedSalary;
  } else {
    const normalizedCountrySettings = CountryManager.normalizeCountrySettings(
      settings.countrySettings
    );
    const baseTax = TaxCalculationEngine.calculate({
      amount: baseSalaryAmount,
      period: 'monthly',
      mode: settings.salaryType,
      country: activeCountry,
      countrySettings: normalizedCountrySettings,
    });

    let effectiveMonthlyGross = baseTax.monthlyGross;
    if (overtimeEarningsTotal !== 0) {
      if (settings.salaryType === 'net') {
        const targetMonthlyNet = Math.max(0, baseSalaryAmount + overtimeEarningsTotal);
        const solved = TaxCalculationEngine.calculate({
          amount: targetMonthlyNet,
          period: 'monthly',
          mode: 'net',
          country: activeCountry,
          countrySettings: normalizedCountrySettings,
        });
        effectiveMonthlyGross = solved.monthlyGross;
      } else {
        effectiveMonthlyGross = Math.max(0, baseTax.monthlyGross + overtimeEarningsTotal);
      }
    }

    const finalTax = TaxCalculationEngine.calculate({
      amount: effectiveMonthlyGross,
      period: 'monthly',
      mode: 'gross',
      country: activeCountry,
      countrySettings: normalizedCountrySettings,
    });

    if (finalTax.supported) {
      deductionsAvailable = true;
      if (activeCountry === 'TR') {
        const sgkItem = finalTax.breakdown.find((b) => b.key === 'tr_sgk');
        const unempItem = finalTax.breakdown.find((b) => b.key === 'tr_unemployment');
        const stampItem = finalTax.breakdown.find((b) => b.key === 'tr_stamp_tax');
        sgkDeduction = sgkItem?.monthlyAmount ?? finalTax.monthlySocialSecurity;
        unemploymentDeduction = unempItem?.monthlyAmount ?? 0;
        incomeTaxDeduction = finalTax.monthlyIncomeTax;
        stampTaxDeduction = stampItem?.monthlyAmount ?? finalTax.monthlyOtherDeductions;
        otherDeductions = 0;
      } else {
        sgkDeduction = finalTax.monthlySocialSecurity;
        unemploymentDeduction = 0;
        incomeTaxDeduction = finalTax.monthlyIncomeTax;
        stampTaxDeduction = 0;
        otherDeductions = finalTax.monthlyOtherDeductions;
      }
      totalDeductions = finalTax.monthlyTotalDeductions;
      grossPayableAmount = finalTax.monthlyGross;
      netPayableAmount = finalTax.monthlyNet;
    } else {
      deductionsUnavailableReason = t.payroll.deductionsUnsupportedCountry;
    }
  }

  const workdays = getEffectiveWorkdays(settings);
  const workDaysTotal = countPlannedWorkdaysInMonth(year, month, workdays);

  const id = `payroll-${monthPrefix}-${Date.now().toString(36)}`;

  return {
    id,
    year,
    month,
    periodLabel: formatMonthYear(year, month, lang),
    createdAt: new Date().toISOString(),
    country: activeCountry,
    currency: settings.currency,
    salaryType: settings.salaryType,
    personName: settings.userName.trim(),
    workplaceName: settings.workplace?.name?.trim() ?? '',
    workedDaysCount: workedDaySet.size,
    workDaysTotal,
    baseSalaryAmount,
    weekdayOvertimeMinutes,
    weekdayOvertimeAmount,
    saturdayOvertimeMinutes,
    saturdayOvertimeAmount,
    sundayOvertimeMinutes,
    sundayOvertimeAmount,
    holidayOvertimeMinutes,
    holidayOvertimeAmount,
    otherExtraAmount,
    totalGrossEarnings: totalDisplayedEarnings,
    deductionsAvailable,
    deductionsUnavailableReason,
    sgkDeduction,
    unemploymentDeduction,
    incomeTaxDeduction,
    stampTaxDeduction,
    otherDeductions,
    totalDeductions,
    netPayableAmount,
    grossPayableAmount,
    entriesCount: realizedMonthEntries.length,
  };
}

export function buildPayrollFileName(year: number, monthZeroIndexed: number): string {
  const monthPrefix = `${year}-${String(monthZeroIndexed + 1).padStart(2, '0')}`;
  return `mesai-bordro-${monthPrefix}.pdf`;
}

export function renderPayrollPdfDocument(
  report: PayrollReportData,
  lang: AppLanguage = 'tr'
): { previewDataUrl: string; pdfBlob: Blob; fileName: string } | null {
  if (typeof document === 'undefined') return null;

  const t = getTranslations(lang);
  const meta = getLanguageMeta(lang);
  const isRtl = meta.dir === 'rtl';

  const width = 1240;
  const height = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.direction = isRtl ? 'rtl' : 'ltr';

  // Clean corporate A4 white surface
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Subtle top accent border
  ctx.fillStyle = '#159B61';
  ctx.fillRect(0, 0, width, 12);

  // Header band
  ctx.fillStyle = '#F6F8F6';
  ctx.fillRect(0, 12, width, 152);
  ctx.strokeStyle = '#DCE3DE';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 164);
  ctx.lineTo(width, 164);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#159B61';
  ctx.font = 'bold 40px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('MESAİ', 72, 78);

  ctx.fillStyle = '#5B6760';
  ctx.font = '600 18px "DM Sans", sans-serif';
  ctx.fillText(t.payroll.pdfStatementTagline, 72, 114);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#17221B';
  ctx.font = 'bold 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(t.payroll.pdfTitle, width - 72, 74);

  ctx.fillStyle = '#5B6760';
  ctx.font = '600 20px "DM Sans", sans-serif';
  ctx.fillText(report.periodLabel, width - 72, 112);

  ctx.font = '15px "DM Sans", sans-serif';
  ctx.fillStyle = '#77827B';
  ctx.fillText(
    formatTemplate(t.payroll.generatedAtLabel, {
      date: new Intl.DateTimeFormat(meta.locale, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date(report.createdAt)),
    }),
    width - 72,
    140
  );

  const drawSectionHeader = (title: string, topY: number) => {
    ctx.fillStyle = '#17221B';
    ctx.fillRect(72, topY, width - 144, 44);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 19px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillText(title.toLocaleUpperCase(meta.locale), isRtl ? width - 92 : 92, topY + 29);
    return topY + 44;
  };

  const drawKeyValueRow = (
    label: string,
    value: string,
    topY: number,
    striped: boolean,
    opts?: { bold?: boolean; valueColor?: string; subValue?: string }
  ) => {
    const rowH = 48;
    ctx.fillStyle = striped ? '#FAFBF9' : '#FFFFFF';
    ctx.fillRect(72, topY, width - 144, rowH);
    ctx.strokeStyle = '#E6ECE8';
    ctx.lineWidth = 1;
    ctx.strokeRect(72, topY, width - 144, rowH);

    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillStyle = opts?.bold ? '#17221B' : '#3E4A43';
    ctx.font = opts?.bold
      ? 'bold 18px "DM Sans", sans-serif'
      : '500 18px "DM Sans", sans-serif';
    ctx.fillText(label, isRtl ? width - 92 : 92, topY + 30, 560);

    if (opts?.subValue) {
      ctx.fillStyle = '#77827B';
      ctx.font = '500 16px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(opts.subValue, 760, topY + 30);
    }

    ctx.textAlign = isRtl ? 'left' : 'right';
    ctx.fillStyle = opts?.valueColor ?? '#17221B';
    ctx.font = opts?.bold
      ? 'bold 19px "JetBrains Mono", monospace'
      : '600 18px "JetBrains Mono", monospace';
    ctx.fillText(value, isRtl ? 92 : width - 92, topY + 30);
    return topY + rowH;
  };

  let y = 200;

  // 1. PERSONEL BİLGİLERİ
  y = drawSectionHeader(t.payroll.sectionEmployee, y);
  y = drawKeyValueRow(
    t.payroll.fieldName,
    report.personName || t.payroll.notSpecified,
    y,
    false
  );
  y = drawKeyValueRow(t.payroll.fieldPeriod, report.periodLabel, y, true);
  y = drawKeyValueRow(
    t.payroll.fieldWorkplace,
    report.workplaceName || t.payroll.notSpecified,
    y,
    false
  );
  y = drawKeyValueRow(
    t.payroll.fieldWorkdays,
    `${report.workedDaysCount} / ${report.workDaysTotal} ${t.common.daysUnit}`,
    y,
    true
  );

  y += 28;

  // 2. KAZANÇLAR
  y = drawSectionHeader(t.payroll.sectionEarnings, y);
  y = drawKeyValueRow(
    `${t.payroll.fieldBaseSalary} (${
      report.salaryType === 'gross' ? t.common.gross : t.common.net
    })`,
    formatCurrency(report.baseSalaryAmount, report.currency, 2, lang),
    y,
    false
  );
  y = drawKeyValueRow(
    t.payroll.fieldWeekdayOt,
    formatCurrency(report.weekdayOvertimeAmount, report.currency, 2, lang),
    y,
    true,
    {
      subValue:
        report.weekdayOvertimeMinutes > 0
          ? formatDuration(report.weekdayOvertimeMinutes, lang)
          : '—',
    }
  );
  y = drawKeyValueRow(
    t.payroll.fieldSaturdayOt,
    formatCurrency(report.saturdayOvertimeAmount, report.currency, 2, lang),
    y,
    false,
    {
      subValue:
        report.saturdayOvertimeMinutes > 0
          ? formatDuration(report.saturdayOvertimeMinutes, lang)
          : '—',
    }
  );
  y = drawKeyValueRow(
    t.payroll.fieldSundayOt,
    formatCurrency(report.sundayOvertimeAmount, report.currency, 2, lang),
    y,
    true,
    {
      subValue:
        report.sundayOvertimeMinutes > 0
          ? formatDuration(report.sundayOvertimeMinutes, lang)
          : '—',
    }
  );
  y = drawKeyValueRow(
    t.payroll.fieldHolidayOt,
    formatCurrency(report.holidayOvertimeAmount, report.currency, 2, lang),
    y,
    false,
    {
      subValue:
        report.holidayOvertimeMinutes > 0
          ? formatDuration(report.holidayOvertimeMinutes, lang)
          : '—',
    }
  );
  y = drawKeyValueRow(
    t.payroll.fieldOtherExtra,
    formatCurrency(report.otherExtraAmount, report.currency, 2, lang),
    y,
    true
  );
  y = drawKeyValueRow(
    t.payroll.fieldTotalEarnings,
    formatCurrency(report.totalGrossEarnings, report.currency, 2, lang),
    y,
    false,
    { bold: true, valueColor: '#159B61' }
  );

  y += 28;

  // 3. KESİNTİLER
  y = drawSectionHeader(t.payroll.sectionDeductions, y);
  if (report.deductionsAvailable) {
    y = drawKeyValueRow(
      t.payroll.fieldSgk,
      formatCurrency(report.sgkDeduction ?? 0, report.currency, 2, lang),
      y,
      false
    );
    y = drawKeyValueRow(
      t.payroll.fieldUnemployment,
      formatCurrency(report.unemploymentDeduction ?? 0, report.currency, 2, lang),
      y,
      true
    );
    y = drawKeyValueRow(
      t.payroll.fieldIncomeTax,
      formatCurrency(report.incomeTaxDeduction ?? 0, report.currency, 2, lang),
      y,
      false
    );
    y = drawKeyValueRow(
      t.payroll.fieldStampTax,
      formatCurrency(report.stampTaxDeduction ?? 0, report.currency, 2, lang),
      y,
      true
    );
    y = drawKeyValueRow(
      t.payroll.fieldOtherDeductions,
      formatCurrency(report.otherDeductions ?? 0, report.currency, 2, lang),
      y,
      false
    );
  } else {
    ctx.fillStyle = '#FFFBEB';
    ctx.fillRect(72, y, width - 144, 96);
    ctx.strokeStyle = '#FCD34D';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(72, y, width - 144, 96);
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillStyle = '#92400E';
    ctx.font = 'bold 17px "DM Sans", sans-serif';
    ctx.fillText(t.payroll.deductionsUnavailableTitle, isRtl ? width - 92 : 92, y + 36, width - 184);
    ctx.font = '16px "DM Sans", sans-serif';
    ctx.fillText(
      report.deductionsUnavailableReason || t.payroll.deductionsUnsupportedCountry,
      isRtl ? width - 92 : 92,
      y + 68,
      width - 184
    );
    y += 96;
  }

  y += 28;

  // 4. SONUÇ
  y = drawSectionHeader(t.payroll.sectionSummary, y);
  y = drawKeyValueRow(
    t.payroll.fieldGrossTotal,
    formatCurrency(report.grossPayableAmount, report.currency, 2, lang),
    y,
    false,
    { bold: true }
  );
  y = drawKeyValueRow(
    t.payroll.fieldTotalDeductions,
    report.deductionsAvailable && report.totalDeductions !== null
      ? `-${formatCurrency(report.totalDeductions, report.currency, 2, lang)}`
      : t.payroll.unavailableValue,
    y,
    true,
    {
      valueColor: report.deductionsAvailable ? '#DC2626' : '#77827B',
    }
  );
  y = drawKeyValueRow(
    t.payroll.fieldNetTotal,
    formatCurrency(report.netPayableAmount, report.currency, 2, lang),
    y,
    false,
    { bold: true, valueColor: '#159B61' }
  );

  // Honest footer disclaimer
  ctx.fillStyle = '#77827B';
  ctx.font = '15px "DM Sans", sans-serif';
  ctx.textAlign = isRtl ? 'right' : 'left';
  ctx.fillText(t.payroll.pdfFooterDisclaimer, isRtl ? width - 72 : 72, height - 58, width - 144);

  const previewDataUrl = canvas.toDataURL('image/jpeg', 0.92);
  const base64 = previewDataUrl.split(',')[1];
  const binaryStr = atob(base64);
  const imgBytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    imgBytes[i] = binaryStr.charCodeAt(i);
  }
  const pdfBlob = wrapJpegInPdf(imgBytes, width, height);
  const fileName = buildPayrollFileName(report.year, report.month);

  return { previewDataUrl, pdfBlob, fileName };
}

export async function savePayrollPdfToDevice(
  pdfBlob: Blob,
  fileName: string
): Promise<{ saved: boolean; path?: string }> {
  if (isNativeAndroidPlatform()) {
    const base64Data = await blobToBase64(pdfBlob);
    return MesaiUpdater.saveFileToDevice({
      filename: fileName,
      mimeType: 'application/pdf',
      base64Data,
    });
  }

  const url = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true };
}

export async function sharePayrollPdf(
  pdfBlob: Blob,
  fileName: string
): Promise<{ shared: boolean }> {
  if (isNativeAndroidPlatform()) {
    const base64Data = await blobToBase64(pdfBlob);
    return MesaiUpdater.exportFile({
      filename: fileName,
      mimeType: 'application/pdf',
      base64Data,
    });
  }

  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      const file = new File([pdfBlob], fileName, { type: 'application/pdf' });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: fileName });
        return { shared: true };
      }
    } catch {
      // Fall back to download
    }
  }
  await savePayrollPdfToDevice(pdfBlob, fileName);
  return { shared: true };
}

export function createPayrollHistoryRecord(
  report: PayrollReportData
): PayrollRecord {
  return {
    id: report.id,
    year: report.year,
    month: report.month,
    createdAt: report.createdAt,
    fileName: buildPayrollFileName(report.year, report.month),
    report,
  };
}

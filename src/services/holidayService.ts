import { CountryCode } from '../types/mesai';

// Offline deterministic official public holiday table (YYYY-MM-DD) for 2024–2030.
// Includes fixed national holidays and verified Islamic/lunar/Easter dates so
// automatic overtime/leave detection works completely offline with zero API calls.

const TR_RELIGIOUS_HOLIDAYS: readonly string[] = [
  // 2024
  '2024-04-10', '2024-04-11', '2024-04-12',
  '2024-06-16', '2024-06-17', '2024-06-18', '2024-06-19',
  // 2025
  '2025-03-30', '2025-03-31', '2025-04-01',
  '2025-06-06', '2025-06-07', '2025-06-08', '2025-06-09',
  // 2026
  '2026-03-20', '2026-03-21', '2026-03-22',
  '2026-05-27', '2026-05-28', '2026-05-29', '2026-05-30',
  // 2027
  '2027-03-09', '2027-03-10', '2027-03-11',
  '2027-05-16', '2027-05-17', '2027-05-18', '2027-05-19',
  // 2028
  '2028-02-27', '2028-02-28', '2028-02-29',
  '2028-05-05', '2028-05-06', '2028-05-07', '2028-05-08',
  // 2029
  '2029-02-15', '2029-02-16', '2029-02-17',
  '2029-04-24', '2029-04-25', '2029-04-26', '2029-04-27',
  // 2030
  '2030-02-05', '2030-02-06', '2030-02-07',
  '2030-04-14', '2030-04-15', '2030-04-16', '2030-04-17',
];

const TR_FIXED_MM_DD = new Set([
  '01-01', // Yılbaşı
  '04-23', // Ulusal Egemenlik ve Çocuk Bayramı
  '05-01', // Emek ve Dayanışma Günü
  '05-19', // Atatürk'ü Anma, Gençlik ve Spor Bayramı
  '07-15', // Demokrasi ve Millî Birlik Günü
  '08-30', // Zafer Bayramı
  '10-29', // Cumhuriyet Bayramı
]);

const TR_RELIGIOUS_SET = new Set(TR_RELIGIOUS_HOLIDAYS);

function computeEasterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function addDaysUtc(date: Date, days: number): string {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy.toISOString().slice(0, 10);
}

function nthWeekdayOfMonth(year: number, month1Based: number, weekday0Sun: number, nth: number): string {
  const first = new Date(Date.UTC(year, month1Based - 1, 1));
  const diff = (weekday0Sun - first.getUTCDay() + 7) % 7;
  const day = 1 + diff + (nth - 1) * 7;
  return `${year}-${String(month1Based).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function lastWeekdayOfMonth(year: number, month1Based: number, weekday0Sun: number): string {
  const last = new Date(Date.UTC(year, month1Based, 0));
  const diff = (last.getUTCDay() - weekday0Sun + 7) % 7;
  const day = last.getUTCDate() - diff;
  return `${year}-${String(month1Based).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getOfficialHolidaysForYear(year: number, country: CountryCode = 'TR'): Set<string> {
  const set = new Set<string>();

  if (country === 'TR') {
    for (const mmdd of TR_FIXED_MM_DD) {
      set.add(`${year}-${mmdd}`);
    }
    const prefix = `${year}-`;
    for (const d of TR_RELIGIOUS_HOLIDAYS) {
      if (d.startsWith(prefix)) set.add(d);
    }
    return set;
  }

  const easter = computeEasterSunday(year);

  if (country === 'DE') {
    for (const mmdd of ['01-01', '05-01', '10-03', '12-25', '12-26']) {
      set.add(`${year}-${mmdd}`);
    }
    set.add(addDaysUtc(easter, -2)); // Karfreitag
    set.add(addDaysUtc(easter, 1));  // Ostermontag
    set.add(addDaysUtc(easter, 39)); // Christi Himmelfahrt
    set.add(addDaysUtc(easter, 50)); // Pfingstmontag
    return set;
  }

  if (country === 'FR') {
    for (const mmdd of ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25']) {
      set.add(`${year}-${mmdd}`);
    }
    set.add(addDaysUtc(easter, 1));
    set.add(addDaysUtc(easter, 39));
    set.add(addDaysUtc(easter, 50));
    return set;
  }

  if (country === 'NL') {
    for (const mmdd of ['01-01', '04-27', '05-05', '12-25', '12-26']) {
      set.add(`${year}-${mmdd}`);
    }
    set.add(addDaysUtc(easter, 1));
    set.add(addDaysUtc(easter, 39));
    set.add(addDaysUtc(easter, 50));
    return set;
  }

  if (country === 'GB') {
    for (const mmdd of ['01-01', '12-25', '12-26']) {
      set.add(`${year}-${mmdd}`);
    }
    set.add(addDaysUtc(easter, -2));
    set.add(addDaysUtc(easter, 1));
    set.add(nthWeekdayOfMonth(year, 5, 1, 1));
    set.add(lastWeekdayOfMonth(year, 5, 1));
    set.add(lastWeekdayOfMonth(year, 8, 1));
    return set;
  }

  if (country === 'US') {
    for (const mmdd of ['01-01', '06-19', '07-04', '11-11', '12-25']) {
      set.add(`${year}-${mmdd}`);
    }
    set.add(nthWeekdayOfMonth(year, 1, 1, 3));  // MLK Jr Day
    set.add(nthWeekdayOfMonth(year, 2, 1, 3));  // Presidents Day
    set.add(lastWeekdayOfMonth(year, 5, 1));    // Memorial Day
    set.add(nthWeekdayOfMonth(year, 9, 1, 1));  // Labor Day
    set.add(nthWeekdayOfMonth(year, 11, 4, 4)); // Thanksgiving
    return set;
  }

  // Fallback for OTHER: New Year's Day
  set.add(`${year}-01-01`);
  return set;
}

export function isOfficialHoliday(dateStr: string, country: CountryCode = 'TR'): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  if (country === 'TR') {
    if (TR_FIXED_MM_DD.has(dateStr.slice(5))) return true;
    if (TR_RELIGIOUS_SET.has(dateStr)) return true;
  }
  const year = Number(dateStr.slice(0, 4));
  if (!Number.isFinite(year)) return false;
  return getOfficialHolidaysForYear(year, country).has(dateStr);
}

export function getHolidayDatesWindow(
  startYear: number,
  endYear: number,
  country: CountryCode = 'TR'
): string[] {
  const all = new Set<string>();
  for (let y = startYear; y <= endYear; y++) {
    for (const d of getOfficialHolidaysForYear(y, country)) {
      all.add(d);
    }
  }
  return Array.from(all).sort();
}

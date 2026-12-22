import { Timestamp } from 'firebase/firestore';

export const IST_TIMEZONE = 'Asia/Kolkata';

const istDatePartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const istDateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const istShortDateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIMEZONE,
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

export function getCurrentISTDateString(): string {
  return istDatePartsFormatter.format(new Date()); // YYYY-MM-DD
}

export function getCurrentISTMonth(): string {
  return getCurrentISTDateString().slice(0, 7); // YYYY-MM
}

export function addMonths(monthStr: string, offset: number): string {
  const [y, m] = monthStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 + offset, 1));
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function getDefaultTargetMonth(): string {
  return addMonths(getCurrentISTMonth(), 1);
}

export function formatMonthLabel(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, 15));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  }).format(date);
}

export function formatDayWithWeekday(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatISTTimestamp(value?: Timestamp | Date | null): string {
  if (!value) return 'Syncing server time...';
  const date = value instanceof Timestamp ? value.toDate() : value;
  return `${istDateTimeFormatter.format(date)} IST`;
}

export function formatISTShort(value?: Timestamp | Date | null): string {
  if (!value) return 'Syncing...';
  const date = value instanceof Timestamp ? value.toDate() : value;
  return `${istShortDateTimeFormatter.format(date)} IST`;
}

/**
 * Convert an IST date (YYYY-MM-DD) and time (HH:mm) to a UTC Date/Timestamp.
 * IST is always UTC+05:30 with no DST.
 */
export function istLocalToTimestamp(dateStr: string, timeHHMM: string): Timestamp {
  const iso = `${dateStr}T${timeHHMM}:00+05:30`;
  const parsed = new Date(iso);
  return Timestamp.fromDate(parsed);
}

export function getDaysInMonth(monthStr: string): number {
  const [y, m] = monthStr.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function buildAllDatesInMonth(monthStr: string): string[] {
  const count = getDaysInMonth(monthStr);
  const dates: string[] = [];
  for (let d = 1; d <= count; d++) {
    dates.push(`${monthStr}-${String(d).padStart(2, '0')}`);
  }
  return dates;
}

export interface CalendarCell {
  date: string; // YYYY-MM-DD
  day: number;
  inMonth: boolean;
  isWeekend: boolean;
}

/**
 * Builds a Sunday-to-Saturday calendar matrix for the given YYYY-MM month.
 */
export function buildCalendarGrid(monthStr: string): CalendarCell[] {
  const [y, m] = monthStr.split('-').map(Number);
  const firstDay = new Date(Date.UTC(y, m - 1, 1));
  const startWeekday = firstDay.getUTCDay(); // 0 = Sun
  const totalDays = getDaysInMonth(monthStr);

  const cells: CalendarCell[] = [];

  // Leading blanks from previous month
  const prevMonth = addMonths(monthStr, -1);
  const prevTotal = getDaysInMonth(prevMonth);
  for (let i = startWeekday - 1; i >= 0; i--) {
    const day = prevTotal - i;
    const date = `${prevMonth}-${String(day).padStart(2, '0')}`;
    const wd = new Date(Date.UTC(y, m - 2, day)).getUTCDay();
    cells.push({ date, day, inMonth: false, isWeekend: wd === 0 || wd === 6 });
  }

  // Days in month
  for (let d = 1; d <= totalDays; d++) {
    const date = `${monthStr}-${String(d).padStart(2, '0')}`;
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    cells.push({ date, day: d, inMonth: true, isWeekend: wd === 0 || wd === 6 });
  }

  // Trailing blanks from next month to fill row
  const nextMonth = addMonths(monthStr, 1);
  let nextDay = 1;
  while (cells.length % 7 !== 0) {
    const date = `${nextMonth}-${String(nextDay).padStart(2, '0')}`;
    const wd = new Date(Date.UTC(y, m, nextDay)).getUTCDay();
    cells.push({ date, day: nextDay, inMonth: false, isWeekend: wd === 0 || wd === 6 });
    nextDay++;
  }

  return cells;
}

export function getPrevMonthOpenDate(targetMonth: string, openDay: number): string {
  const prev = addMonths(targetMonth, -1);
  const clampedDay = Math.min(Math.max(1, openDay), getDaysInMonth(prev));
  return `${prev}-${String(clampedDay).padStart(2, '0')}`;
}

export function getDefaultDeadlineDate(targetMonth: string): string {
  const prev = addMonths(targetMonth, -1);
  const lastDay = getDaysInMonth(prev);
  const day = Math.min(28, lastDay);
  return `${prev}-${String(day).padStart(2, '0')}`;
}

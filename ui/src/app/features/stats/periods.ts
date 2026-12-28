import { Choice } from '../../shared/ui/form/segmented';

/** How long one bar of the charts is. */
export type Period = 'day' | 'week' | 'month' | 'year';

export const PERIODS: Choice<Period>[] = [
  { id: 'day', label: 'Daily' },
  { id: 'week', label: 'Weekly' },
  { id: 'month', label: 'Monthly' },
  { id: 'year', label: 'Yearly' },
];
const SHOWN: Record<Period, number> = { day: 30, week: 12, month: 12, year: 5 };

/** "last 30 days" */
export const rangeText = (period: Period): string => `last ${SHOWN[period]} ${period}s`;

const two = (value: number) => String(value).padStart(2, '0');

/** A local date as the plugin writes it: 2026-12-27. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Noon, so that a change to or from summer time cannot move it to another day. */
export const dayOf = (key: string): Date => new Date(key + 'T12:00:00');

function startOf(date: Date, period: Period): Date {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  if (period === 'week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // from Monday
  if (period === 'month') start.setDate(1);
  if (period === 'year') start.setMonth(0, 1);
  return start;
}

function step(date: Date, period: Period, by: number): Date {
  const next = new Date(date);
  if (period === 'day') next.setDate(next.getDate() + by);
  if (period === 'week') next.setDate(next.getDate() + 7 * by);
  if (period === 'month') next.setMonth(next.getMonth() + by);
  if (period === 'year') next.setFullYear(next.getFullYear() + by);
  return next;
}

/** One bar's worth of days. */
export interface Bucket {
  /** Its first day. */
  key: string;
  /** For the axis. */
  short: string;
  /** In full. */
  name: string;
}

function bucket(date: Date, period: Period): Bucket {
  const say = (how: Intl.DateTimeFormatOptions) => date.toLocaleDateString(undefined, how);
  const key = dayKey(date);
  switch (period) {
    case 'year':
      return { key, short: String(date.getFullYear()), name: String(date.getFullYear()) };
    case 'month':
      return { key, short: say({ month: 'short', year: '2-digit' }), name: say({ month: 'long', year: 'numeric' }) };
    case 'week':
      return {
        key,
        short: say({ day: 'numeric', month: 'short' }),
        name: 'Week of ' + say({ day: 'numeric', month: 'short', year: 'numeric' }),
      };
    case 'day':
      return {
        key,
        short: say({ day: 'numeric', month: 'short' }),
        name: say({ weekday: 'short', day: 'numeric', month: 'short' }),
      };
  }
}

/** The days, weeks, months or years up to today, oldest first. */
export function bucketsUpTo(today: string, period: Period): Bucket[] {
  const last = startOf(dayOf(today), period);
  return Array.from({ length: SHOWN[period] }, (_, index) =>
    bucket(step(last, period, index + 1 - SHOWN[period]), period),
  );
}

/** Adds the figures of single days up into the buckets they fall in. Days before the first one are left out. */
export function addUp(
  days: Iterable<readonly [day: string, value: number]>,
  buckets: Bucket[],
  period: Period,
): number[] {
  const totals = new Map(buckets.map((bucket) => [bucket.key, 0]));
  for (const [day, value] of days) {
    const key = dayKey(startOf(dayOf(day), period));
    const total = totals.get(key);
    if (total !== undefined) totals.set(key, total + value);
  }
  return [...totals.values()];
}

import { TaskDto } from '../../core/models/task';
import { ChartData } from '../../shared/chart/chart-data';
import { duration } from '../../shared/format/duration';
import { money } from '../../shared/format/money';
import { statusColour } from '../../shared/format/status-colour';
import { tokens } from '../../shared/format/tokens';
import { Bucket, Period, addUp } from './periods';
import { DayFigures } from './project-figures';

export type UsageMetric = Exclude<keyof DayFigures, 'day'>;

export const METRICS: { id: UsageMetric; label: string; format: (value: number) => string }[] = [
  { id: 'tokens', label: 'Tokens', format: tokens },
  { id: 'cost', label: 'Cost', format: money },
  { id: 'working', label: 'Working time', format: duration },
  { id: 'turns', label: 'Turns', format: String },
  { id: 'toolCalls', label: 'Tool calls', format: String },
  { id: 'started', label: 'Tasks started', format: String },
  { id: 'done', label: 'Tasks done', format: String },
];

const PERIOD_NAME: Record<Period, string> = { day: 'Day', week: 'Week', month: 'Month', year: 'Year' };

/** These figures added up for each bucket, one series each. */
function perBucket(
  days: readonly DayFigures[],
  buckets: Bucket[],
  period: Period,
  series: { id: UsageMetric; name: string }[],
  format: (value: number) => string,
): ChartData {
  const totals = series.map(({ id }) =>
    addUp(
      days.map((day) => [day.day, day[id]] as const),
      buckets,
      period,
    ),
  );
  return {
    rowName: PERIOD_NAME[period],
    series: series.map(({ name }) => ({ name })),
    rows: buckets.map(({ name, short }, index) => ({ name, short, values: totals.map((total) => total[index] ?? 0) })),
    format,
  };
}

export const startedAndFinished = (days: readonly DayFigures[], buckets: Bucket[], period: Period): ChartData =>
  perBucket(
    days,
    buckets,
    period,
    [
      { id: 'started', name: 'Started' },
      { id: 'done', name: 'Finished' },
    ],
    String,
  );

export function usageChart(
  days: readonly DayFigures[],
  buckets: Bucket[],
  period: Period,
  metric: UsageMetric,
): ChartData {
  const { label, format } = METRICS.find((option) => option.id === metric)!;
  return perBucket(days, buckets, period, [{ id: metric, name: label }], (value) => format(value));
}

/** The highest figure in it, in words. */
export const peakOf = (chart: ChartData): string =>
  'peak ' + chart.format(Math.max(0, ...chart.rows.flatMap((row) => row.values.map((value) => value ?? 0))));

/** How many Tasks have each status. */
export function tasksByStatus(tasks: readonly TaskDto[]): ChartData {
  const counts = new Map<string, number>();
  for (const { status } of tasks) counts.set(status, (counts.get(status) ?? 0) + 1);
  return {
    rowName: 'Status',
    series: [{ name: 'Tasks' }],
    rows: [...counts].map(([status, count]) => ({
      name: status.charAt(0) + status.slice(1).toLowerCase(),
      values: [count],
      colour: statusColour(status),
    })),
    format: String,
  };
}

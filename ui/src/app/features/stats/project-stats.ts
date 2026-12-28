import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { AppStore } from '../../core/state/app-store';
import { Clock } from '../../core/state/clock';
import { Requests } from '../../core/state/requests';
import { TaskNews } from '../../core/state/tasks/task-news';
import { UsageStore } from '../../core/state/usage-store';
import { Chart } from '../../shared/chart/chart';
import { DurationPipe } from '../../shared/format/duration';
import { MoneyPipe } from '../../shared/format/money';
import { TokensPipe } from '../../shared/format/tokens';
import { Choice, Segmented } from '../../shared/ui/form/segmented';
import { DayTable } from './day-table';
import { PERIODS, Period, bucketsUpTo, dayKey, rangeText } from './periods';
import { METRICS, UsageMetric, peakOf, startedAndFinished, tasksByStatus, usageChart } from './project-charts';
import { dayFigures, groupUsage, projectTotals, withUsage } from './project-figures';
import { TaskTable } from './task-table';
import { UsageTable } from './usage-table';
import { Page } from '../../shared/ui/page';
import { Chip } from '../../shared/ui/status/chip';

const KINDS: Choice<'bars' | 'line'>[] = [
  { id: 'bars', label: 'Bars' },
  { id: 'line', label: 'Line' },
];

/** What all the Tasks of the Workspace took: time, tokens and money, in total, over time and for each Task. */
@Component({
  selector: 'sy-project-stats',
  imports: [Chart, Chip, DayTable, DurationPipe, MoneyPipe, Page, Segmented, TaskTable, TokensPipe, UsageTable],
  templateUrl: './project-stats.html',
  styleUrl: './project-stats.css',
})
export class ProjectStats {
  protected readonly app = inject(AppStore);
  private readonly usageStore = inject(UsageStore);
  /** A finished Task's age stands still. */
  protected readonly now = inject(Clock).forAges(() => this.app.tasks().some((task) => task.status !== 'DONE'));

  protected readonly periods = PERIODS;
  protected readonly kinds = KINDS;
  protected readonly metrics = METRICS;
  protected readonly period = signal<Period>('day');
  protected readonly kind = signal<'bars' | 'line'>('bars');
  protected readonly metric = signal<UsageMetric>('tokens');
  protected readonly rangeText = computed(() => rangeText(this.period()));

  protected readonly rows = computed(() => withUsage(this.app.tasks(), this.usageStore.byTask()));
  protected readonly totals = computed(() => projectTotals(this.rows()));
  protected readonly byAgent = computed(() => groupUsage(this.rows(), (row) => row.task.agentLabel));
  protected readonly byModel = computed(() => groupUsage(this.rows(), (row) => row.usage?.model));
  protected readonly days = computed(() => dayFigures(this.app.tasks(), this.usageStore.daily()));

  private readonly today = computed(() => dayKey(new Date(this.now())));
  private readonly buckets = computed(() => bucketsUpTo(this.today(), this.period()));
  protected readonly statusChart = computed(() => tasksByStatus(this.app.tasks()));
  protected readonly taskChart = computed(() => {
    const data = startedAndFinished(this.days(), this.buckets(), this.period());
    return { data, captions: [peakOf(data)] };
  });
  protected readonly usageChart = computed(() => {
    const data = usageChart(this.days(), this.buckets(), this.period(), this.metric());
    const what = `${data.series[0]?.name} per ${this.period()}`;
    return { data, label: `${what}, ${this.rangeText()}`, captions: [peakOf(data), what.toLowerCase(), ''] };
  });

  constructor() {
    const requests = inject(Requests).repeating();
    // The plugin has these figures at hand, so a read is over long before the next can come.
    const load = () => {
      // Each shows its own error.
      void this.usageStore.loadByTask(requests);
      void this.usageStore.loadDaily(requests);
    };
    load();
    inject(DestroyRef).onDestroy(inject(TaskNews).on('usage', load));
  }
}

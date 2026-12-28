import { Component, computed, input, signal } from '@angular/core';
import { ChartData, ChartKind, ChartRow, shareText } from './chart-data';
import { PLOT_SIZES, axisLabels, plot } from './chart-geometry';

let charts = 0;

/**
 * Every chart of the app: a drawing with a name, a key where there is more than one series, and a button that shows the figures as a table.
 * The second series is striped, and dashed as a line, so that nobody has to tell the two apart by colour.
 */
@Component({
  selector: 'sy-chart',
  templateUrl: './chart.html',
  styleUrl: './chart.css',
})
export class Chart {
  /** What it shows, for screen readers and as the caption of the table. */
  readonly label = input.required<string>();
  readonly data = input.required<ChartData>();
  readonly kind = input.required<ChartKind>();
  readonly size = input<keyof typeof PLOT_SIZES>('small');
  /** Up to three texts below it: on the left, in the middle and on the right. */
  readonly captions = input<readonly string[]>([]);

  protected readonly asTable = signal(false);
  protected readonly stripes = `chart-stripes-${charts++}`;

  protected readonly frame = computed(() => PLOT_SIZES[this.size()]);
  protected readonly plot = computed(() => {
    const kind = this.kind();
    return kind === 'share' ? null : plot(this.data(), kind, this.frame());
  });
  protected readonly axis = computed(() => axisLabels(this.data().rows));

  protected tone(series: number): string {
    return this.data().series[series]?.tone ?? (series ? 'second' : 'first');
  }

  protected share(row: ChartRow): string {
    return shareText(row, this.data().rows);
  }

  protected figure(value: number | null | undefined): string {
    return value === null || value === undefined ? '–' : this.data().format(value);
  }
}

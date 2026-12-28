export interface ChartSeries {
  name: string;
  /** Its colour. By default the first series is blue and the second green. */
  tone?: 'first' | 'second' | 'waiting';
}

export interface ChartRow {
  /** In full, for the table and the text on hover. */
  name: string;
  /** For the axis below the chart. */
  short?: string;
  /** One for each series; null where there is no figure. */
  values: readonly (number | null)[];
  /** When it was. Rows with a time stand that far apart in a line chart; without one, the same distance. */
  at?: number;
  /** Its colour in a chart of shares. */
  colour?: string;
}

/** What a chart shows. The table version is made from the same rows, so the two cannot differ. */
export interface ChartData {
  /** What a row is, as the heading of the table's first column: "Turn", "Day". */
  rowName: string;
  series: readonly ChartSeries[];
  rows: readonly ChartRow[];
  format: (value: number) => string;
  /** Drawn as a dashed line across the chart. */
  limit?: number | null;
}

/** `bars` stand side by side, `stacked` ones on top of each other. `share` is one bar, divided among the rows. */
export type ChartKind = 'bars' | 'stacked' | 'line' | 'share';

/** The figures of one row in words: "Turn 3: 4.0k in, 500 out". */
export function rowText({ series, format }: ChartData, row: ChartRow): string {
  const figures = series.map(({ name }, index) => {
    const value = row.values[index] ?? null;
    return `${value === null ? 'no' : format(value)} ${name.toLowerCase()}`;
  });
  return `${row.name}: ${figures.join(', ')}`;
}

/** What part of the whole a row is: "42%", or "<1%" so that nothing there is reads as nothing. */
export function shareText(row: ChartRow, rows: readonly ChartRow[]): string {
  const total = rows.reduce((sum, other) => sum + (other.values[0] ?? 0), 0);
  const percent = total ? ((row.values[0] ?? 0) / total) * 100 : 0;
  return percent > 0 && percent < 1 ? '<1%' : `${Math.round(percent)}%`;
}

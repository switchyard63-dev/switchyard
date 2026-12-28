import { ChartData, ChartRow, rowText } from './chart-data';

/** In the units of the drawing. It is stretched to the width of the page, but its height is in pixels. */
export interface PlotSize {
  width: number;
  height: number;
  /** Kept free above the highest value. */
  top: number;
  /** Between the bars of two rows. */
  gap: number;
}
export const PLOT_SIZES = {
  small: { width: 300, height: 76, top: 4, gap: 1 },
  wide: { width: 600, height: 110, top: 8, gap: 2 },
} satisfies Record<string, PlotSize>;

export interface PlotBar {
  key: string;
  series: number;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface PlotLine {
  series: number;
  points: string;
  area: string;
}
export interface Plot {
  bars: PlotBar[];
  lines: PlotLine[];
  /** The strip above and below each row, which shows its figures on hover. */
  columns: { x: number; width: number; text: string }[];
  limitY: number | null;
}

const sum = (values: readonly (number | null)[]) => values.reduce<number>((total, v) => total + (v ?? 0), 0);

/** The highest value there is, or 1 when there is nothing to show, as everything is divided by it. */
function scaleOf(data: ChartData, stacked: boolean): number {
  const heights = data.rows.flatMap((r) => (stacked ? [sum(r.values)] : r.values.map((v) => v ?? 0)));
  return Math.max(0, data.limit ?? 0, ...heights) || 1;
}

/** Where the middle of each row is, from left to right. */
function middles(rows: readonly ChartRow[], width: number): number[] {
  const first = rows[0]?.at;
  const last = rows.at(-1)?.at;
  if (first !== undefined && last !== undefined)
    return rows.map((r) => (((r.at ?? first) - first) / Math.max(1, last - first)) * width);
  return rows.map((_, i) => ((i + 0.5) / rows.length) * width);
}

const at = (x: number, y: number) => `${x.toFixed(1)},${y.toFixed(1)}`;

function drawBars(data: ChartData, stacked: boolean, size: PlotSize): PlotBar[] {
  const perRow = size.width / data.rows.length;
  const perBar = Math.max(1, perRow - size.gap) / (stacked ? 1 : data.series.length);
  const scale = (size.height - size.top) / scaleOf(data, stacked);
  return data.rows.flatMap((row, i) =>
    row.values.map((value, series) => {
      const height = (value ?? 0) * scale;
      const below = stacked ? sum(row.values.slice(series + 1)) * scale : 0;
      return {
        key: `${i}-${series}`,
        series,
        x: i * perRow + size.gap / 2 + (stacked ? 0 : series * perBar),
        y: size.height - below - height,
        width: perBar,
        height,
      };
    }),
  );
}

function drawLines(data: ChartData, size: PlotSize): PlotLine[] {
  const xs = middles(data.rows, size.width);
  const scale = (size.height - size.top) / scaleOf(data, false);
  return data.series.map((_, series) => {
    const known = data.rows.flatMap((row, i) => {
      const value = row.values[series] ?? null;
      return value === null ? [] : [{ x: xs[i] ?? 0, y: size.height - value * scale }];
    });
    const points = known.map((p) => at(p.x, p.y)).join(' ');
    const ends = [known.at(-1), known[0]].map((p) => at(p?.x ?? 0, size.height));
    return { series, points, area: known.length ? `${points} ${ends.join(' ')}` : '' };
  });
}

export function plot(data: ChartData, kind: 'bars' | 'stacked' | 'line', size: PlotSize): Plot {
  const xs = middles(data.rows, size.width);
  /** A strip goes from halfway to the row before it to halfway to the row after it. */
  const edgeBefore = (i: number) => {
    const [before, after] = [xs[i - 1], xs[i]];
    if (before === undefined) return 0;
    return after === undefined ? size.width : (before + after) / 2;
  };
  return {
    bars: kind === 'line' ? [] : drawBars(data, kind === 'stacked', size),
    lines: kind === 'line' ? drawLines(data, size) : [],
    columns: data.rows.map((row, i) => ({
      x: edgeBefore(i),
      width: edgeBefore(i + 1) - edgeBefore(i),
      text: rowText(data, row),
    })),
    limitY: data.limit
      ? size.height - (data.limit / scaleOf(data, kind === 'stacked')) * (size.height - size.top)
      : null,
  };
}

/** At most eight of the rows' short names, evenly spread and always with the last, so that they never overlap. */
export function axisLabels(rows: readonly ChartRow[]): { text: string; percent: number }[] {
  const every = Math.ceil(rows.length / 8);
  return rows.flatMap((row, i) =>
    row.short && (rows.length - 1 - i) % every === 0
      ? [{ text: row.short, percent: ((i + 0.5) / rows.length) * 100 }]
      : [],
  );
}

import { ChartData, ChartRow, rowText, shareText } from './chart-data';
import { PlotSize, axisLabels, plot } from './chart-geometry';

const size: PlotSize = { width: 100, height: 60, top: 10, gap: 2 };
const row = (...values: (number | null)[]): ChartRow => ({ name: 'Row', values });
const chart = (rows: ChartRow[], more: Partial<ChartData> = {}): ChartData => ({
  rowName: 'Row',
  series: rows[0]?.values.map((_, index) => ({ name: 'S' + index })) ?? [],
  rows,
  format: String,
  ...more,
});

describe('bars', () => {
  it('stand side by side on the bottom edge, the highest one leaving only the margin free', () => {
    const { bars } = plot(chart([row(5, 10), row(0, 1)]), 'bars', size);
    expect(bars).toEqual([
      { key: '0-0', series: 0, x: 1, y: 35, width: 24, height: 25 },
      { key: '0-1', series: 1, x: 25, y: 10, width: 24, height: 50 },
      { key: '1-0', series: 0, x: 51, y: 60, width: 24, height: 0 },
      { key: '1-1', series: 1, x: 75, y: 55, width: 24, height: 5 },
    ]);
  });

  it('stand on top of each other when stacked, with the first series uppermost', () => {
    const { bars } = plot(chart([row(6, 4), row(5, 0)]), 'stacked', size);
    expect(bars.map((bar) => [bar.x, bar.y, bar.height])).toEqual([
      [1, 10, 30],
      [1, 40, 20],
      [51, 35, 25],
      [51, 60, 0],
    ]);
  });

  it('are flat, not broken, when there is nothing to show', () => {
    expect(plot(chart([row(0), row(null)]), 'bars', size).bars.map((bar) => [bar.y, bar.height])).toEqual([
      [60, 0],
      [60, 0],
    ]);
    expect(plot(chart([]), 'bars', size)).toEqual({ bars: [], lines: [], columns: [], limitY: null });
  });
});

describe('lines', () => {
  it('run through the middle of each row, and enclose the area down to the bottom edge', () => {
    const [line] = plot(chart([row(5), row(10)]), 'line', size).lines;
    expect(line?.points).toBe('25.0,35.0 75.0,10.0');
    expect(line?.area).toBe('25.0,35.0 75.0,10.0 75.0,60.0 25.0,60.0');
  });

  it('are spaced by time where the rows have one, and leave out what is not known', () => {
    const rows = [
      { ...row(10), at: 1000 },
      { ...row(null), at: 1500 },
      { ...row(10), at: 2000 },
      { ...row(5), at: 5000 },
    ];
    expect(plot(chart(rows), 'line', size).lines[0]!.points).toBe('0.0,10.0 25.0,10.0 100.0,35.0');
  });

  it('are drawn to the scale of the limit when that is higher', () => {
    const { lines, limitY } = plot(chart([row(5), row(10)], { limit: 20 }), 'line', size);
    expect(limitY).toBe(10);
    expect(lines[0]!.points).toBe('25.0,47.5 75.0,35.0');
  });
});

describe('what a chart says', () => {
  it('has the figures of each row in a strip as wide as the row', () => {
    const { columns } = plot(chart([row(1), row(2)]), 'bars', size);
    expect(columns).toEqual([
      { x: 0, width: 50, text: 'Row: 1 s0' },
      { x: 50, width: 50, text: 'Row: 2 s0' },
    ]);
    expect(rowText(chart([row(1, null)]), row(1, null))).toBe('Row: 1 s0, no s1');
  });

  it('names eight rows at most, the last one always', () => {
    const days = Array.from({ length: 30 }, (_, index) => ({ ...row(1), short: String(index + 1) }));
    const labels = axisLabels(days);
    expect(labels.map((label) => label.text)).toEqual(['2', '6', '10', '14', '18', '22', '26', '30']);
    expect(labels.at(-1)?.percent).toBeCloseTo(98.3, 1);
    expect(axisLabels([row(1)])).toEqual([]);
  });

  it('gives shares in whole percents, and does not call a little nothing', () => {
    const rows = [row(998), row(2), row(0)];
    expect(rows.map((row) => shareText(row, rows))).toEqual(['100%', '<1%', '0%']);
    expect(shareText(row(0), [row(0)])).toBe('0%');
  });
});

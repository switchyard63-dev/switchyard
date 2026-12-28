import { aTask } from '../../../testing/fixtures';
import { bucketsUpTo } from './periods';
import { peakOf, startedAndFinished, tasksByStatus, usageChart } from './project-charts';
import { DayFigures } from './project-figures';

const day = (key: string, over: Partial<DayFigures>): DayFigures => ({
  day: key,
  started: 0,
  done: 0,
  tokens: 0,
  cost: 0,
  working: 0,
  turns: 0,
  toolCalls: 0,
  ...over,
});
const days = [
  day('2026-12-27', { started: 1, tokens: 1500, working: 90_000 }),
  day('2026-12-22', { started: 2, done: 1, tokens: 500 }),
  day('2026-12-15', { done: 4 }),
];
const weeks = bucketsUpTo('2026-12-27', 'week');

describe('project charts', () => {
  it('count the Tasks started and finished in each period', () => {
    const chart = startedAndFinished(days, weeks, 'week');
    expect(chart.rowName).toBe('Week');
    expect(chart.series.map((series) => series.name)).toEqual(['Started', 'Finished']);
    expect(chart.rows.slice(-3).map((row) => row.values)).toEqual([
      [0, 0],
      [0, 4],
      [3, 1],
    ]);
    expect(peakOf(chart)).toBe('peak 4');
  });

  it('show the chosen figure in its own unit', () => {
    const tokens = usageChart(days, weeks, 'week', 'tokens');
    expect(tokens.series).toEqual([{ name: 'Tokens' }]);
    expect(tokens.rows.at(-1)?.values).toEqual([2000]);
    expect(peakOf(tokens)).toBe('peak 2.0k');
    expect(peakOf(usageChart(days, weeks, 'week', 'working'))).toBe('peak 1m 30s');
    expect(peakOf(usageChart(days, weeks, 'week', 'cost'))).toBe('peak $0.000');
  });

  it('count the Tasks by status', () => {
    const chart = tasksByStatus([aTask(), aTask({ status: 'DONE' }), aTask()]);
    expect(chart.rows.map((row) => [row.name, row.values[0]])).toEqual([
      ['Idle', 2],
      ['Done', 1],
    ]);
  });
});

import { aChatItem } from '../../../../testing/fixtures';
import { StatsDto, TurnStat } from '../../../core/models/usage';
import { contextParts } from './context-parts';
import { overTime, timePerTurn, timeSpent, tokensPerTurn, toolFigures } from './session-figures';

const MINUTE = 60_000;
const turn = (number: number, over: Partial<TurnStat> = {}): TurnStat => ({
  n: number,
  startedAt: 0,
  endedAt: 0,
  waitedMs: 0,
  inputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
  tools: 0,
  ctxUsed: null,
  ...over,
});
const values = (chart: { rows: readonly { values: readonly (number | null)[] }[] } | null) =>
  chart?.rows.map((row) => row.values);

describe('time spent', () => {
  const stats = (over: Partial<StatsDto>): StatsDto => ({
    turns: [],
    current: null,
    samples: [],
    toolCalls: 0,
    subagents: 0,
    ...over,
  });

  it('keeps waiting apart from working, and counts the turn that is still running', () => {
    const turns = [turn(1, { endedAt: 10 * MINUTE, waitedMs: 4 * MINUTE })];
    expect(timeSpent(stats({ turns }), 0)).toEqual({ working: 6 * MINUTE, waiting: 4 * MINUTE });
    const current = { n: 2, startedAt: 20 * MINUTE, waitedMs: MINUTE };
    expect(timeSpent(stats({ turns, current }), 25 * MINUTE)).toEqual({ working: 10 * MINUTE, waiting: 5 * MINUTE });
  });
});

describe('figures over time', () => {
  const samples: StatsDto['samples'] = [
    [1000, 100, 0, null],
    [2000, null, 50, 0.1],
    [3000, 300, 80, 0.2],
  ];

  it('leaves out readings that were not taken, and tokens before the first report', () => {
    expect(values(overTime(samples, 'context', null))).toEqual([[100], [300]]);
    expect(values(overTime(samples, 'tokens', null))).toEqual([[50], [80]]);
    expect(overTime(samples, 'cost', null)?.rows.map((row) => row.at)).toEqual([2000, 3000]);
    expect(overTime(samples.slice(0, 1), 'context', null)).toBeNull();
  });

  it('measures the context against its size, and gives the cost in its currency', () => {
    expect(overTime(samples, 'context', { contextSize: 500 })?.limit).toBe(500);
    expect(overTime(samples, 'tokens', { contextSize: 500 })?.limit).toBeNull();
    expect(overTime(samples, 'cost', { currency: 'EUR' })?.format(2)).toBe('EUR 2.00');
  });
});

describe('figures per turn', () => {
  it('are tokens in and out where the agent reports them', () => {
    const chart = tokensPerTurn([turn(1, { inputTokens: 5, outputTokens: 2, totalTokens: 7 })]);
    expect(chart?.series.map((series) => series.name)).toEqual(['In', 'Out']);
    expect(values(chart)).toEqual([[5, 2]]);
  });

  it('are the growth of the context otherwise, never less than none', () => {
    const chart = tokensPerTurn([100, 250, 40].map((ctxUsed, index) => turn(index + 1, { ctxUsed })));
    expect(chart?.series.map((series) => series.name)).toEqual(['Added']);
    expect(values(chart)).toEqual([[100], [150], [0]]);
    expect(tokensPerTurn([turn(1)])).toBeNull();
    expect(tokensPerTurn([])).toBeNull();
  });

  it('cover the last 30 turns, and the first of those still grows from the one before', () => {
    const turns = Array.from({ length: 31 }, (_, index) => turn(index + 1, { ctxUsed: (index + 1) * 10 }));
    const chart = tokensPerTurn(turns);
    expect(chart?.rows).toHaveLength(30);
    expect(chart?.rows[0]).toEqual({ name: 'Turn 2', values: [10] });
  });

  it('split the time into working and waiting', () => {
    const chart = timePerTurn([
      turn(1, { endedAt: 5 * MINUTE, waitedMs: MINUTE, tools: 1 }),
      turn(2, { endedAt: MINUTE, waitedMs: 2 * MINUTE, tools: 3 }),
    ]);
    expect(chart?.rows).toEqual([
      { name: 'Turn 1 (1 tool call)', values: [4 * MINUTE, MINUTE] },
      { name: 'Turn 2 (3 tool calls)', values: [0, MINUTE] },
    ]);
    expect(timePerTurn([])).toBeNull();
  });
});

describe('tools', () => {
  const tool = (id: string, toolKind: string, ms: number | null) =>
    aChatItem({ id, kind: 'tool', toolKind, title: id, startedAt: 1000, doneAt: ms === null ? null : 1000 + ms });

  it('are counted by kind, the most used first, with the slowest named', () => {
    const figures = toolFigures([
      aChatItem(),
      tool('a', 'read', 500),
      tool('b', 'edit', 4000),
      tool('c', 'read', 2000),
      tool('d', '', null),
    ]);
    expect(figures.kinds).toEqual([
      { kind: 'read', count: 2, percent: 100 },
      { kind: 'edit', count: 1, percent: 50 },
      { kind: 'other', count: 1, percent: 50 },
    ]);
    expect(figures.slowest.map((timing) => [timing.id, timing.ms])).toEqual([
      ['b', 4000],
      ['c', 2000],
    ]);
    expect(figures.time).toBe(6500);
  });
});

describe('what the context is made of', () => {
  const items = [aChatItem({ kind: 'user', text: 'x'.repeat(40) }), aChatItem({ text: 'x'.repeat(80) })];

  it('is estimated from the conversation, with the rest of the reported total as one part', () => {
    const { chart, note } = contextParts(items, 100);
    expect(chart?.rows.map((row) => [row.name, row.values[0]])).toEqual([
      ['Your messages', 10],
      ['Agent replies', 20],
      ['System prompt, tools, files (not itemised)', 70],
    ]);
    expect(note).toMatch(/^The agent reports only the total/);
  });

  it("names every part, counting a tool's title, output and edits", () => {
    const all = (['user', 'agent', 'thought'] as const).map((kind) => aChatItem({ kind, text: 'abcd' }));
    const edit = { path: 'a', isNew: true, line: 1, added: 1, removed: 0, lines: [] };
    const call = aChatItem({ kind: 'tool', title: 'abcd', output: 'abcd', diffs: [edit] });
    const rows = contextParts([...all, call], undefined).chart?.rows ?? [];
    expect(rows.map((row) => [row.name, row.colour])).toEqual([
      ['Your messages', 'var(--context-user)'],
      ['Agent replies', 'var(--context-agent)'],
      ['Thinking', 'var(--context-thought)'],
      ['Tool output', 'var(--context-tool)'],
      ['File edits', 'var(--context-edit)'],
    ]);
    expect(rows.slice(0, 4).map((row) => row.values[0])).toEqual([1, 1, 1, 2]);
  });

  it('says so when the estimate is all there is, or does not fit', () => {
    expect(values(contextParts(items, undefined).chart)).toEqual([[10], [20]]);
    expect(contextParts(items, undefined).note).toMatch(/does not report context use/);
    expect(contextParts(items, 5).note).toMatch(/larger than the reported total/);
    expect(contextParts([], undefined).chart).toBeNull();
  });
});

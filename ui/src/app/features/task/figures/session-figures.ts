import { ChatItemDto } from '../../../core/models/chat';
import { StatsDto, TurnStat, UsageDto } from '../../../core/models/usage';
import { ChartData, ChartRow } from '../../../shared/chart/chart-data';
import { duration } from '../../../shared/format/duration';
import { money } from '../../../shared/format/money';
import { tokens } from '../../../shared/format/tokens';

/** More turns than this would be bars too thin to tell apart, so only the last ones are drawn. */
const TURNS_SHOWN = 30;

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

/** How long the agent worked and how long it waited for the person, the turn that is still running included. */
export function timeSpent({ turns, current }: StatsDto, now: number): { working: number; waiting: number } {
  const all = current ? [...turns, { ...current, endedAt: now }] : turns;
  return {
    working: sum(all.map((t) => Math.max(0, t.endedAt - t.startedAt - t.waitedMs))),
    waiting: sum(all.map((t) => t.waitedMs)),
  };
}

export type SessionMetric = 'context' | 'tokens' | 'cost';

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Context, tokens or cost as they grew, or null while there are not two readings to draw a line between. */
export function overTime(
  samples: StatsDto['samples'],
  metric: SessionMetric,
  usage: UsageDto | null,
): ChartData | null {
  const rows = samples.flatMap((sample): ChartRow[] => {
    const [at, context, used, cost] = sample;
    const value = { context, tokens: used, cost }[metric];
    // No tokens means the agent has not reported any yet, not that it used none.
    return value === null || (metric === 'tokens' && !value) ? [] : [{ name: clock(at), values: [value], at }];
  });
  if (rows.length < 2) return null;
  return {
    rowName: 'Time',
    series: [{ name: { context: 'Tokens in context', tokens: 'Tokens', cost: 'Cost' }[metric] }],
    rows,
    format: metric === 'cost' ? (amount) => money(amount, usage?.currency) : tokens,
    limit: metric === 'context' ? usage?.contextSize : null,
  };
}

/** Tokens in and out for each turn. An agent that reports none may still tell how much its context grew. */
export function tokensPerTurn(turns: TurnStat[]): ChartData | null {
  const chart = { rowName: 'Turn', format: tokens };
  if (turns.some((t) => t.totalTokens > 0))
    return {
      ...chart,
      series: [{ name: 'In' }, { name: 'Out' }],
      rows: turns.slice(-TURNS_SHOWN).map((t) => ({ name: `Turn ${t.n}`, values: [t.inputTokens, t.outputTokens] })),
    };
  if (!turns.some((t) => t.ctxUsed !== null)) return null;
  const grown = (t: TurnStat, i: number) => Math.max(0, (t.ctxUsed ?? 0) - (turns[i - 1]?.ctxUsed ?? 0));
  return {
    ...chart,
    series: [{ name: 'Added' }],
    rows: turns.map((t, i) => ({ name: `Turn ${t.n}`, values: [grown(t, i)] })).slice(-TURNS_SHOWN),
  };
}

export function timePerTurn(turns: TurnStat[]): ChartData | null {
  if (!turns.length) return null;
  return {
    rowName: 'Turn',
    series: [{ name: 'Working' }, { name: 'Waiting on you', tone: 'waiting' }],
    rows: turns.slice(-TURNS_SHOWN).map((t) => {
      const total = Math.max(0, t.endedAt - t.startedAt);
      const waiting = Math.min(total, t.waitedMs);
      const calls = `${t.tools} tool ${t.tools === 1 ? 'call' : 'calls'}`;
      return { name: `Turn ${t.n} (${calls})`, values: [total - waiting, waiting] };
    }),
    format: duration,
  };
}

export interface ToolFigures {
  kinds: { kind: string; count: number; percent: number }[];
  /** The three longest that took a second or more. */
  slowest: { id: string; title: string; ms: number }[];
  time: number;
}

/** How often the agent used each kind of tool, and what took longest. */
export function toolFigures(items: readonly ChatItemDto[]): ToolFigures {
  const tools = items.filter((i) => i.kind === 'tool');
  const counts = new Map<string, number>();
  for (const { toolKind } of tools) counts.set(toolKind || 'other', (counts.get(toolKind || 'other') ?? 0) + 1);
  const most = Math.max(1, ...counts.values());
  const timed = tools.flatMap((i) =>
    i.startedAt && i.doneAt
      ? [{ id: i.id, title: i.title || i.toolKind, ms: Math.max(0, i.doneAt - i.startedAt) }]
      : [],
  );
  return {
    kinds: [...counts]
      .sort((a, b) => b[1] - a[1])
      .map(([kind, count]) => ({ kind, count, percent: (count / most) * 100 })),
    slowest: timed
      .filter((t) => t.ms >= 1000)
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 3),
    time: sum(timed.map((t) => t.ms)),
  };
}

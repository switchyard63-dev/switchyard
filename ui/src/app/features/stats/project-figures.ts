import { TaskDto } from '../../core/models/task';
import { DailyUsageDto, TaskUsageDto } from '../../core/models/usage';
import { dayKey } from './periods';

/** A Task and what was recorded for it, which is nothing if it ran before recording began. */
export interface TaskUsage {
  task: TaskDto;
  usage: TaskUsageDto | undefined;
}

/** The Tasks with their usage, the most worked on first. */
export function withUsage(tasks: readonly TaskDto[], byTask: Partial<Record<string, TaskUsageDto>>): TaskUsage[] {
  return tasks
    .map((task) => ({ task, usage: byTask[task.id] }))
    .sort((a, b) => (b.usage?.workingMs ?? 0) - (a.usage?.workingMs ?? 0) || b.task.createdAt - a.task.createdAt);
}

const add = (rows: readonly TaskUsage[], figure: (usage: TaskUsageDto) => number) =>
  rows.reduce((total, { usage }) => total + (usage ? figure(usage) : 0), 0);
/** Null when no agent reported a cost, which is not the same as nothing. */
const costOf = (rows: readonly TaskUsage[]): number | null =>
  rows.some((r) => r.usage?.cost !== undefined) ? add(rows, (u) => u.cost ?? 0) : null;

export interface ProjectTotals {
  tasks: number;
  done: number;
  working: number;
  tokens: number;
  tokensIn: number;
  tokensOut: number;
  cost: number | null;
  /** On average from start to done, or null while nothing is done. */
  cycle: number | null;
  turns: number;
  toolCalls: number;
  subagents: number;
}

export function projectTotals(rows: readonly TaskUsage[]): ProjectTotals {
  const done = rows.map((r) => r.task).filter((t) => t.status === 'DONE');
  const cycles = done.filter((t) => t.doneAt > t.createdAt).map((t) => t.doneAt - t.createdAt);
  return {
    tasks: rows.length,
    done: done.length,
    working: add(rows, (u) => u.workingMs),
    tokens: add(rows, (u) => u.totalTokens),
    tokensIn: add(rows, (u) => u.inputTokens),
    tokensOut: add(rows, (u) => u.outputTokens),
    cost: costOf(rows),
    cycle: cycles.length ? cycles.reduce((a, b) => a + b) / cycles.length : null,
    turns: add(rows, (u) => u.turns),
    toolCalls: add(rows, (u) => u.toolCalls),
    subagents: add(rows, (u) => u.subagents),
  };
}

/** What the Tasks of one agent, or of one model, used together. */
export interface UsageGroup {
  name: string;
  tasks: number;
  working: number;
  tokens: number;
  cost: number | null;
}

/** Groups by the name [by] gives, the most tokens first. Tasks without a name are left out. */
export function groupUsage(rows: readonly TaskUsage[], by: (row: TaskUsage) => string | undefined): UsageGroup[] {
  const groups = new Map<string, TaskUsage[]>();
  for (const row of rows) {
    const name = by(row);
    if (name) groups.set(name, [...(groups.get(name) ?? []), row]);
  }
  return [...groups]
    .map(([name, members]) => ({
      name,
      tasks: members.length,
      working: add(members, (u) => u.workingMs),
      tokens: add(members, (u) => u.totalTokens),
      cost: costOf(members),
    }))
    .sort((a, b) => b.tokens - a.tokens || b.tasks - a.tasks);
}

/** Everything that happened on one local day. */
export interface DayFigures {
  day: string;
  started: number;
  done: number;
  tokens: number;
  cost: number;
  working: number;
  turns: number;
  toolCalls: number;
}

/** One row for each day on which anything happened, newest first. Usage is across all projects, started and done are this one's. */
export function dayFigures(tasks: readonly TaskDto[], daily: Partial<Record<string, DailyUsageDto>>): DayFigures[] {
  const count = (days: string[]) => {
    const counts = new Map<string, number>();
    for (const day of days) counts.set(day, (counts.get(day) ?? 0) + 1);
    return counts;
  };
  const started = count(tasks.map((t) => dayKey(new Date(t.createdAt))));
  const done = count(tasks.filter((t) => t.doneAt).map((t) => dayKey(new Date(t.doneAt))));
  return [...new Set([...Object.keys(daily), ...started.keys(), ...done.keys()])]
    .sort()
    .reverse()
    .map((day) => {
      const usage = daily[day];
      return {
        day,
        started: started.get(day) ?? 0,
        done: done.get(day) ?? 0,
        tokens: usage?.totalTokens ?? 0,
        cost: usage?.cost ?? 0,
        working: usage?.workingMs ?? 0,
        turns: usage?.turns ?? 0,
        toolCalls: usage?.toolCalls ?? 0,
      };
    });
}

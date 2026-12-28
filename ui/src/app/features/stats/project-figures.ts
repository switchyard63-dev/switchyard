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
    .sort(
      (first, second) =>
        (second.usage?.workingMs ?? 0) - (first.usage?.workingMs ?? 0) || second.task.createdAt - first.task.createdAt,
    );
}

const add = (rows: readonly TaskUsage[], figure: (usage: TaskUsageDto) => number) =>
  rows.reduce((total, { usage }) => total + (usage ? figure(usage) : 0), 0);
/** Null when no agent reported a cost, which is not the same as nothing. */
const costOf = (rows: readonly TaskUsage[]): number | null =>
  rows.some((row) => row.usage?.cost !== undefined) ? add(rows, (usage) => usage.cost ?? 0) : null;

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
  const done = rows.map((row) => row.task).filter((task) => task.status === 'DONE');
  const cycles = done.filter((task) => task.doneAt > task.createdAt).map((task) => task.doneAt - task.createdAt);
  return {
    tasks: rows.length,
    done: done.length,
    working: add(rows, (usage) => usage.workingMs),
    tokens: add(rows, (usage) => usage.totalTokens),
    tokensIn: add(rows, (usage) => usage.inputTokens),
    tokensOut: add(rows, (usage) => usage.outputTokens),
    cost: costOf(rows),
    cycle: cycles.length ? cycles.reduce((first, second) => first + second) / cycles.length : null,
    turns: add(rows, (usage) => usage.turns),
    toolCalls: add(rows, (usage) => usage.toolCalls),
    subagents: add(rows, (usage) => usage.subagents),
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
      working: add(members, (usage) => usage.workingMs),
      tokens: add(members, (usage) => usage.totalTokens),
      cost: costOf(members),
    }))
    .sort((first, second) => second.tokens - first.tokens || second.tasks - first.tasks);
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
  const started = count(tasks.map((task) => dayKey(new Date(task.createdAt))));
  const done = count(tasks.filter((task) => task.doneAt).map((task) => dayKey(new Date(task.doneAt))));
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

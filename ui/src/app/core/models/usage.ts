import { ModelOption } from './model-catalog';

export interface UsageDto {
  effortId?: string;
  efforts?: ModelOption[];
  modelId?: string;
  models?: ModelOption[];
  model?: string;
  contextUsed?: number;
  contextSize?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cost?: number;
  currency?: string | null;
}
export interface TurnStat {
  n: number;
  startedAt: number;
  endedAt: number;
  waitedMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  tools: number;
  ctxUsed: number | null;
}
export interface TaskUsageDto {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  /** Left out when no session reported one. */
  cost?: number;
  workingMs: number;
  waitingMs: number;
  turns: number;
  toolCalls: number;
  subagents: number;
  model?: string;
  sessions: number;
}
/** One day's usage across all Tasks. Only the figures that grew that day are sent. */
export type DailyUsageDto = Partial<Omit<TaskUsageDto, 'model' | 'sessions'>>;
export interface StatsDto {
  turns: TurnStat[];
  current: {
    n: number;
    startedAt: number;
    waitedMs: number;
  } | null;
  samples: [number, number | null, number, number | null][];
  toolCalls: number;
  subagents: number;
}

/** An agent that has reported nothing sends an empty object, which counts as nothing here. */
export function reportedUsage(usage: UsageDto | undefined): UsageDto | null {
  return usage && Object.keys(usage).length ? usage : null;
}
/** How full the context window is, from 0 to 100, or null when the agent did not say. */
export function contextPercent(usage: UsageDto | null): number | null {
  if (usage?.contextUsed == null || !usage.contextSize) return null;
  return Math.min(100, Math.round((usage.contextUsed / usage.contextSize) * 100));
}

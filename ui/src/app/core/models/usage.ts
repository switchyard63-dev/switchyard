import { ModelOpt } from './model-catalog';

export interface UsageDto {
  effortId?: string;
  efforts?: ModelOpt[];
  modelId?: string;
  models?: ModelOpt[];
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

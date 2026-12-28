import { DailyUsageDto, TaskUsageDto } from '../../models/usage';

export function sampleTaskUsage(): Record<string, TaskUsageDto> {
  return {
    t1: {
      inputTokens: 91200,
      outputTokens: 14300,
      totalTokens: 105500,
      cost: 0.42,
      workingMs: 1_405_000,
      waitingMs: 260_000,
      turns: 5,
      toolCalls: 31,
      subagents: 2,
      model: 'Claude Sonnet 4.5',
      sessions: 1,
    },
    t2: {
      inputTokens: 210000,
      outputTokens: 31000,
      totalTokens: 241000,
      cost: 1.1,
      workingMs: 3_300_000,
      waitingMs: 900_000,
      turns: 9,
      toolCalls: 52,
      subagents: 0,
      model: 'GPT-5',
      sessions: 2,
    },
    t3: {
      inputTokens: 60000,
      outputTokens: 9000,
      totalTokens: 69000,
      cost: 0.31,
      workingMs: 1_100_000,
      waitingMs: 120_000,
      turns: 4,
      toolCalls: 18,
      subagents: 0,
      model: 'Claude Sonnet 4.5',
      sessions: 1,
    },
  };
}

/** 400 days back from today, with every fourth day idle. */
export function sampleDailyUsage(): Record<string, DailyUsageDto> {
  const usage: Record<string, DailyUsageDto> = {};
  const today = new Date();
  for (let i = 0; i < 400; i++) {
    if (i % 4 === 3) continue;
    usage[dayKey(new Date(today.getTime() - i * 86_400_000))] = dayUsage(1 + ((i * 7) % 5));
  }
  return usage;
}

/** yyyy-MM-dd in local time. */
function dayKey(day: Date): string {
  const twoDigits = (value: number) => String(value).padStart(2, '0');
  return day.getFullYear() + '-' + twoDigits(day.getMonth() + 1) + '-' + twoDigits(day.getDate());
}

function dayUsage(factor: number): DailyUsageDto {
  return {
    inputTokens: 40000 * factor,
    outputTokens: 6000 * factor,
    totalTokens: 46000 * factor,
    cost: 0.2 * factor,
    workingMs: 600_000 * factor,
    turns: 2 * factor,
    toolCalls: 9 * factor,
  };
}

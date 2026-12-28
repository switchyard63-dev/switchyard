import { StatsDto } from '../../models/usage';

const TURN_PLAN = [
  { seconds: 140, waited: 0, tokensIn: 9000 },
  { seconds: 95, waited: 20, tokensIn: 7000 },
  { seconds: 260, waited: 45, tokensIn: 16000 },
  { seconds: 80, waited: 0, tokensIn: 6000 },
  { seconds: 410, waited: 120, tokensIn: 24000 },
  { seconds: 170, waited: 0, tokensIn: 11000 },
  { seconds: 120, waited: 15, tokensIn: 8000 },
  { seconds: 300, waited: 60, tokensIn: 19000 },
  { seconds: 90, waited: 0, tokensIn: 5000 },
];

/** Where the made-up session has got to: the clock, the context used and the tokens spent. */
interface Progress {
  time: number;
  context: number;
  total: number;
}

/** Plausible statistics for the browser preview: nine turns over the last hour, context growing from 8k to 58k. */
export function sampleStats(count = 9): StatsDto {
  const turns: StatsDto['turns'] = [];
  const samples: StatsDto['samples'] = [];
  const progress: Progress = { time: Date.now() - 62 * 60_000, context: 8000, total: 0 };
  for (const [i, plan] of TURN_PLAN.slice(0, count).entries()) {
    const turn = nextTurn(progress, i, plan);
    turns.push(turn);
    samples.push(...turnSamples(progress, turn, plan.seconds));
    progress.time = turn.endedAt + 240_000;
  }
  return { turns, current: null, samples, toolCalls: 31, subagents: 2 };
}

/** Adds the turn's tokens to the progress and describes the turn. */
function nextTurn(progress: Progress, i: number, { seconds, waited, tokensIn }: (typeof TURN_PLAN)[number]) {
  const tokensOut = Math.round(tokensIn * 0.16);
  progress.context += Math.round((tokensIn + tokensOut) * 0.55);
  progress.total += tokensIn + tokensOut;
  return {
    n: i + 1,
    startedAt: progress.time,
    endedAt: progress.time + seconds * 1000,
    waitedMs: waited * 1000,
    inputTokens: tokensIn,
    outputTokens: tokensOut,
    totalTokens: tokensIn + tokensOut,
    tools: 2 + (i % 5),
    ctxUsed: progress.context,
  };
}

/** Three readings within a turn, rising to where the turn ends. */
function turnSamples({ context, total }: Progress, turn: StatsDto['turns'][number], seconds: number) {
  return [1, 2, 3].map((step): StatsDto['samples'][number] => {
    const ahead = (3 - step) / 3;
    return [
      turn.startedAt + (seconds * 1000 * step) / 3,
      context - Math.round(ahead * (turn.inputTokens * 0.3)),
      total - Math.round(ahead * turn.outputTokens),
      0.05 * turn.n + step * 0.01,
    ];
  });
}

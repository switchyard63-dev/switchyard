import { ChatDto } from '../../../core/models/chat';
import { FileProgressDto } from '../../../core/models/task';

export interface ProgressStep {
  text: string;
  state: string;
  /** How long it took, or has taken so far. Null when nobody timed it. */
  ms: number | null;
  /** The file the step was read from, empty for a step of the agent's own plan. */
  path: string;
  line: number;
}

export interface Progress {
  steps: ProgressStep[];
  total: number;
  done: number;
  /** Where the step being worked on is in `steps`, or -1. */
  current: number;
  percent: number;
  /** A guess at the milliseconds left. Null until enough steps have been timed. */
  timeLeft: number | null;
  /** How many finished steps that guess is made from. */
  timedSteps: number;
  /** Whether the agent has stopped to ask something. */
  paused: boolean;
  /** Where the steps were read from, when they are not the agent's own plan. */
  file: Pick<FileProgressDto, 'source' | 'kind'> | null;
}

/** A finished step shorter than this was replayed from history, not worked on, so its time says nothing. */
const SHORTEST_STEP = 2000;
/** Only the latest steps count, as the work can change pace. */
const STEPS_TIMED = 5;

export type Plan = ChatDto['items'][number]['entries'];

/** The steps of the agent's own plan. Empty when it has not written one. */
export function planOf(chat: ChatDto | undefined): Plan {
  return chat?.items.find((item) => item.kind === 'plan')?.entries ?? [];
}

export function isBeingTimed(plan: Plan): boolean {
  return plan.some((step) => step.status === 'in_progress' && step.startedAt);
}

/** How long a step took, or has taken so far. Null when nobody timed it. */
function timeSpent({ status, startedAt, doneAt }: Plan[number], now: number): number | null {
  if (status === 'completed' && startedAt && doneAt) return doneAt - startedAt;
  return status === 'in_progress' && startedAt ? now - startedAt : null;
}

/** How far the agent is with its own plan. */
export function planProgress(plan: Plan, now: number, paused: boolean): Progress {
  const times = plan
    .flatMap((step) =>
      step.status === 'completed' && step.startedAt && step.doneAt ? [step.doneAt - step.startedAt] : [],
    )
    .filter((ms) => ms >= SHORTEST_STEP)
    .slice(-STEPS_TIMED);
  const steps = plan.map((step) => ({
    text: step.content,
    state: step.status,
    ms: timeSpent(step, now),
    path: '',
    line: 0,
  }));
  return { ...count(steps), timeLeft: timeLeft(steps, times), timedSteps: times.length, paused, file: null };
}

/** How far the ticket files or the checklist in the worktree say the work is. */
export function fileProgress({ steps, source, kind }: FileProgressDto): Progress {
  return {
    ...count(
      steps.map((step) => ({ text: step.content, state: step.status, ms: null, path: step.path, line: step.line })),
    ),
    timeLeft: null,
    timedSteps: 0,
    paused: false,
    file: { source, kind },
  };
}

function count(steps: ProgressStep[]): Pick<Progress, 'steps' | 'total' | 'done' | 'current' | 'percent'> {
  const done = steps.filter((step) => step.state === 'completed').length;
  return {
    steps,
    total: steps.length,
    done,
    current: steps.findIndex((step) => step.state === 'in_progress'),
    percent: Math.round((done / steps.length) * 100),
  };
}

function timeLeft(steps: readonly ProgressStep[], times: readonly number[]): number | null {
  if (!times.length) return null;
  const average = times.reduce((total, time) => total + time, 0) / times.length;
  const current = steps.find((step) => step.state === 'in_progress');
  const waiting = steps.filter((step) => step.state !== 'completed' && step.state !== 'in_progress').length;
  // A step that runs over its time is taken to be nearly done, never done.
  return waiting * average + (current ? Math.max(average * 0.15, average - (current.ms ?? 0)) : 0);
}

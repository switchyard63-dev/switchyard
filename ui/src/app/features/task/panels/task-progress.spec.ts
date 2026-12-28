import { aChat, aChatItem } from '../../../../testing/fixtures';
import { Plan, fileProgress, isBeingTimed, planOf, planProgress } from './task-progress';

const MINUTE = 60_000;
const step = (status: string, startedAt: number | null = null, doneAt: number | null = null): Plan[number] => ({
  content: 'A step',
  status,
  startedAt,
  doneAt,
});
const took = (ms: number) => step('completed', 1000, 1000 + ms);

describe('Progress from the plan of the agent', () => {
  it('counts the steps and finds the one being worked on', () => {
    const progress = planProgress([step('completed'), step('in_progress'), step('pending')], 0, false);
    expect(progress).toMatchObject({ total: 3, done: 1, current: 1, percent: 33, file: null });
    expect(planProgress([step('completed')], 0, false)).toMatchObject({ done: 1, current: -1, percent: 100 });
  });

  it('says how long each step took, or has taken so far', () => {
    const plan = [took(5000), step('in_progress', 10_000), step('pending'), step('completed')];
    expect(planProgress(plan, 17_000, false).steps.map((step) => step.ms)).toEqual([5000, 7000, null, null]);
  });

  it('guesses the time left from the finished steps', () => {
    const plan = [took(MINUTE), took(3 * MINUTE), step('in_progress', 0.5 * MINUTE), step('pending')];
    const progress = planProgress(plan, MINUTE, false);
    expect(progress.timedSteps).toBe(2);
    // Two minutes on average: one and a half for the rest of this step, and two for the next.
    expect(progress.timeLeft).toBe(3.5 * MINUTE);
  });

  it('never takes a step that runs over its time to be done', () => {
    const plan = [took(MINUTE), step('in_progress', 1)];
    expect(planProgress(plan, 60 * MINUTE, false).timeLeft).toBe(0.15 * MINUTE);
  });

  it('makes no guess from steps that were replayed from history', () => {
    expect(planProgress([took(100), step('pending')], 0, false)).toMatchObject({ timeLeft: null, timedSteps: 0 });
  });

  it('goes by the last five steps', () => {
    const plan = [took(60 * MINUTE), ...Array.from({ length: 5 }, () => took(MINUTE)), step('pending')];
    expect(planProgress(plan, 0, false)).toMatchObject({ timeLeft: MINUTE, timedSteps: 5 });
  });

  it('needs a clock only while a step is being timed', () => {
    expect(isBeingTimed([step('in_progress', 5)])).toBe(true);
    expect(isBeingTimed([step('in_progress'), took(MINUTE)])).toBe(false);
  });

  it('is found in the chat, if there is one', () => {
    const plan = [step('pending')];
    expect(planOf(aChat({ items: [aChatItem(), aChatItem({ kind: 'plan', entries: plan })] }))).toBe(plan);
    expect(planOf(aChat())).toEqual([]);
    expect(planOf(undefined)).toEqual([]);
  });
});

it('Progress from files has no times, but says where each step stands', () => {
  const progress = fileProgress({
    repoId: 'r1',
    source: 'docs/tickets',
    kind: 'tickets',
    steps: [
      { content: 'Links', status: 'completed', path: 'docs/tickets/1.md', line: 1 },
      { content: 'Colours', status: 'pending', path: 'docs/tickets/2.md', line: 1 },
    ],
  });
  expect(progress).toMatchObject({
    total: 2,
    done: 1,
    percent: 50,
    timeLeft: null,
    file: { source: 'docs/tickets', kind: 'tickets' },
  });
  expect(progress.steps[1]).toEqual({
    text: 'Colours',
    state: 'pending',
    ms: null,
    path: 'docs/tickets/2.md',
    line: 1,
  });
});

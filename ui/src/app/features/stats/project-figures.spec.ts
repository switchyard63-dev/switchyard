import { aTask } from '../../../testing/fixtures';
import { TaskUsageDto } from '../../core/models/usage';
import { dayFigures, groupUsage, projectTotals, withUsage } from './project-figures';

const HOUR = 3_600_000;
const usage = (over: Partial<TaskUsageDto> = {}): TaskUsageDto => ({
  inputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
  workingMs: 0,
  waitingMs: 0,
  turns: 0,
  toolCalls: 0,
  subagents: 0,
  sessions: 1,
  ...over,
});

const noon = new Date(2026, 4, 5, 12).getTime();
const tasks = [
  aTask({ id: 'new', createdAt: noon + HOUR }),
  aTask({ id: 'done', createdAt: noon, status: 'DONE', doneAt: noon + 4 * HOUR, agentLabel: 'Claude' }),
  aTask({ id: 'busy', createdAt: noon, status: 'WORKING' }),
];
const rows = withUsage(tasks, {
  done: usage({ workingMs: 10, totalTokens: 100, inputTokens: 80, outputTokens: 20, cost: 0, model: 'Swift' }),
  busy: usage({ workingMs: 30, totalTokens: 50, turns: 2 }),
});

describe('project figures', () => {
  it('put the Task worked on most first, and the newest first among the rest', () => {
    expect(rows.map((row) => row.task.id)).toEqual(['busy', 'done', 'new']);
  });

  it('add up what was recorded', () => {
    expect(projectTotals(rows)).toMatchObject({
      tasks: 3,
      done: 1,
      working: 40,
      tokens: 150,
      turns: 2,
      cycle: 4 * HOUR,
    });
  });

  it('tell a cost of nothing from no cost reported', () => {
    expect(projectTotals(rows).cost).toBe(0);
    expect(projectTotals(rows.filter((row) => row.task.id === 'busy')).cost).toBeNull();
    expect(projectTotals([])).toMatchObject({ tasks: 0, cost: null, cycle: null });
  });

  it('are grouped by agent and by model, leaving out Tasks whose model is not known', () => {
    expect(groupUsage(rows, (row) => row.task.agentLabel)).toEqual([
      { name: 'Claude', tasks: 1, working: 10, tokens: 100, cost: 0 },
      { name: 'GitHub Copilot', tasks: 2, working: 30, tokens: 50, cost: null },
    ]);
    expect(groupUsage(rows, (row) => row.usage?.model).map((group) => group.name)).toEqual(['Swift']);
  });

  it('are given for each day on which anything happened, newest first', () => {
    const days = dayFigures(tasks, { '2026-05-04': { totalTokens: 7 }, '2026-05-05': { turns: 3 } });
    expect(days.map((day) => [day.day, day.started, day.done, day.tokens, day.turns])).toEqual([
      ['2026-05-05', 3, 1, 0, 3],
      ['2026-05-04', 0, 0, 7, 0],
    ]);
  });
});

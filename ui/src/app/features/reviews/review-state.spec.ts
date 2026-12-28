import { aTask, aTaskRepo } from '../../../testing/fixtures';
import { PushResultDto } from '../../core/models/changes';
import { TaskRepoDto } from '../../core/models/task';
import { anyPushed, pushNote, repoState, taskState } from './review-state';

describe('how a repo stands', () => {
  it.each<[Partial<TaskRepoDto>, string]>([
    [{}, 'No changes'],
    [{ changed: 1 }, 'Not pushed'],
    [{ ahead: 1 }, 'Not pushed'],
    [{ uncommitted: true }, 'Not pushed'],
    [{ pushed: true, changed: 1 }, 'Pushed'],
    [{ pushed: true, merged: true }, 'Merged'],
    [{ merged: true }, 'No changes'],
  ])('%o is %s', (repo, state) => expect(repoState(aTaskRepo(repo))).toBe(state));
});

describe('how a Task stands', () => {
  const task = (...repos: Partial<TaskRepoDto>[]) => aTask({ repos: repos.map((repo) => aTaskRepo(repo)) });

  it('is in review from the first push until every repo has merged', () => {
    expect(taskState(task({ changed: 1 }, {}))).toBe('Not pushed');
    expect(taskState(task({ pushed: true }, {}))).toBe('In review');
    expect(taskState(task({ pushed: true, merged: true }, {}))).toBe('In review');
    expect(taskState(task({ pushed: true, merged: true }, { merged: true }))).toBe('Merged');
  });

  it('has something to check only while a pushed repo has not merged', () => {
    expect(anyPushed(task({ pushed: true }))).toBe(true);
    expect(anyPushed(task({ pushed: true, merged: true }, { changed: 1 }))).toBe(false);
  });
});

describe('what a push did', () => {
  const result = (over: Partial<PushResultDto>): PushResultDto => ({
    repoId: 'r1',
    outcome: 'PUSHED',
    message: 'From git',
    url: '',
    committed: false,
    ...over,
  });

  it.each<[Partial<PushResultDto>, string, boolean]>([
    [{ url: 'https://git/1' }, 'Pushed. Merge request created.', false],
    [{}, 'From git', false],
    [{ outcome: 'NOTHING_TO_PUSH' }, 'No changes in this repo, nothing to push.', false],
    [{ outcome: 'ALREADY_MERGED' }, 'From git', false],
    [{ outcome: 'NO_REMOTE' }, 'From git', true],
    [{ outcome: 'FAILED' }, 'From git', true],
  ])('%o says "%s"', (over, text, bad) => expect(pushNote(result(over))).toEqual({ text, bad }));
});

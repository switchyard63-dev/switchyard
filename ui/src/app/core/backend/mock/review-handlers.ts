import { RequestOf, ReplyOf } from '../commands';
import { PushResultDto } from '../../models/changes';
import { TaskDto } from '../../models/task';
import { Handlers, MockStore } from './mock-store';
import { sampleChanges } from './sample-changes';
import { sampleComments } from './sample-documents';

/** Changes, comments and merge requests. */
export function reviewHandlers(store: MockStore): Handlers {
  return {
    getChanges: () => sampleChanges(store.demoRepos()),
    getComments: ({ taskId }) => sampleComments(taskId),
    reviewPush: (payload) => reviewPush(store, payload),
    reviewCheck: (payload) => reviewCheck(store, payload),
    reviewUpdate: () => ({
      outcome: 'UPDATED',
      message: 'Merged the latest develop into the branch.',
      conflictFiles: [],
    }),
    reviewMarkMerged: (payload) => markMerged(store, payload),
    openMergeRequest: () => null,
  };
}

const taskOf = (store: MockStore, taskId: string) => store.state.tasks.find((task) => task.id === taskId);

function reviewPush(store: MockStore, { taskId }: RequestOf<'reviewPush'>): ReplyOf<'reviewPush'> {
  const task = taskOf(store, taskId);
  if (!task) return { results: [] };
  const results = task.repos.map((_, i) => pushResult(task, i));
  for (const result of results) {
    const repo = task.repos.find((other) => other.repoId === result.repoId)!;
    if (result.outcome === 'PUSHED') {
      repo.pushed = true;
      repo.mrUrl = result.url;
    } else repo.merged = true;
  }
  store.emit('state', { ...store.state });
  return { results };
}

/** A repo with changes is pushed, and gets a merge request. */
function pushResult(task: TaskDto, index: number): PushResultDto {
  const { repoId, name, changed } = task.repos[index]!;
  const url = 'https://gitlab.example.com/team/' + name + '/-/merge_requests/' + (300 + index);
  return changed > 0
    ? { repoId, outcome: 'PUSHED', message: '', url, committed: false }
    : { repoId, outcome: 'NOTHING_TO_PUSH', message: 'No changes in this repo.', url: '', committed: false };
}

function reviewCheck(store: MockStore, { taskId }: RequestOf<'reviewCheck'>): ReplyOf<'reviewCheck'> {
  const task = taskOf(store, taskId);
  const all = !!task && task.repos.every((repo) => repo.merged || repo.pushed);
  if (task && all) {
    task.repos.forEach((repo) => (repo.merged = true));
    task.status = 'DONE';
  }
  store.emit('state', { ...store.state });
  return { done: all, merged: {} };
}

function markMerged(store: MockStore, { taskId, repoId }: RequestOf<'reviewMarkMerged'>): null {
  const task = taskOf(store, taskId);
  const merged = task?.repos.find((repo) => repo.repoId === repoId);
  if (merged) merged.merged = true;
  if (task && task.repos.every((repo) => repo.merged)) task.status = 'DONE';
  store.emit('state', { ...store.state });
  return null;
}

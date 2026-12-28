import { PushResultDto } from '../../core/models/changes';
import { TaskDto, TaskRepoDto } from '../../core/models/task';

export type RepoState = 'Merged' | 'Pushed' | 'Not pushed' | 'No changes';

export function repoState(repo: TaskRepoDto): RepoState {
  // The plugin also calls a repo merged when there was never anything to push.
  if (repo.merged) return repo.pushed ? 'Merged' : 'No changes';
  if (repo.pushed) return 'Pushed';
  return repo.changed > 0 || repo.ahead > 0 || repo.uncommitted ? 'Not pushed' : 'No changes';
}

export const allMerged = (task: TaskDto): boolean => task.repos.every((repo) => repo.merged);
/** Whether a merge request may be waiting: something was pushed and has not merged. */
export const anyPushed = (task: TaskDto): boolean => task.repos.some((repo) => repo.pushed && !repo.merged);

export function taskState(task: TaskDto): 'Merged' | 'In review' | 'Not pushed' {
  if (allMerged(task)) return 'Merged';
  return task.repos.some((repo) => repo.pushed) ? 'In review' : 'Not pushed';
}

/** What a push or an update did to one repo. */
export interface RepoNote {
  text: string;
  bad: boolean;
}

export function pushNote({ outcome, url, message }: PushResultDto): RepoNote {
  if (outcome === 'PUSHED' && url) return { text: 'Pushed. Merge request created.', bad: false };
  if (outcome === 'NOTHING_TO_PUSH') return { text: 'No changes in this repo, nothing to push.', bad: false };
  return { text: message, bad: outcome === 'FAILED' || outcome === 'NO_REMOTE' };
}

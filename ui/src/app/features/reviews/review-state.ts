import { PushResultDto } from '../../core/models/changes';
import { TaskDto, TaskRepoDto } from '../../core/models/task';

export type RepoState = 'Merged' | 'Pushed' | 'Not pushed' | 'No changes';

export function repoState(r: TaskRepoDto): RepoState {
  // The plugin also calls a repo merged when there was never anything to push.
  if (r.merged) return r.pushed ? 'Merged' : 'No changes';
  if (r.pushed) return 'Pushed';
  return r.changed > 0 || r.ahead > 0 || r.uncommitted ? 'Not pushed' : 'No changes';
}

export const allMerged = (t: TaskDto): boolean => t.repos.every((r) => r.merged);
/** Whether a merge request may be waiting: something was pushed and has not merged. */
export const anyPushed = (t: TaskDto): boolean => t.repos.some((r) => r.pushed && !r.merged);

export function taskState(t: TaskDto): 'Merged' | 'In review' | 'Not pushed' {
  if (allMerged(t)) return 'Merged';
  return t.repos.some((r) => r.pushed) ? 'In review' : 'Not pushed';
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

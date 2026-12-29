export type Status = 'WORKING' | 'WAITING' | 'DONE' | 'ERROR' | 'STOPPED' | 'IDLE';
export interface TaskRepoDto {
  repoId: string;
  name: string;
  worktreePath: string;
  baseBranch: string;
  merged: boolean;
  isPrimary: boolean;
  pushed: boolean;
  /** Empty until a push prints a merge request link. */
  mrUrl: string;
  running: boolean;
  setupDone: boolean;
  runUrl: string | null;
  changed: number;
  ahead: number;
  uncommitted: boolean;
  error: string | null;
}
export interface TaskDto {
  id: string;
  workspaceId: string;
  ticket: string;
  title: string;
  slug: string;
  branch: string;
  primaryRepoId: string;
  status: Status;
  statusLabel: string;
  agent: 'copilot' | 'claude';
  agentLabel: string;
  inTerminal: boolean;
  ideDatabase: boolean;
  designDir: string;
  databaseHint: string;
  readOnlyRepos: {
    repoId: string;
    name: string;
    /** Where the agent reads it: the Repo's own folder, or the Task's checkout of [branch]. */
    path: string;
    /** Empty when the Repo's own folder is read. */
    branch: string;
  }[];
  /** Workspace repos this Task does not use: neither edited nor read. Each can be switched on from the Repos tab. */
  otherRepos?: { repoId: string; name: string; path: string }[];
  source: 'CHAT' | 'HOOKS' | 'POLLING';
  createdAt: number;
  /** 0 until the Task is done. */
  doneAt: number;
  portOffset: number;
  unsentComments: number;
  repos: TaskRepoDto[];
}
export interface PlanDto {
  slug: string;
  branch: string;
  worktrees: {
    repoId: string;
    repoName: string;
    path: string;
    baseBranch: string;
  }[];
}
/** A plan read from ticket files or a spec checklist in the worktree, shown when the agent sends no plan of its own. */
export interface FileProgressDto {
  repoId: string;
  source: string;
  kind: 'tickets' | 'checklist';
  steps: {
    content: string;
    status: 'pending' | 'in_progress' | 'completed';
    path: string;
    line: number;
  }[];
}

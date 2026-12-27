import { AppState, ChangedFileDto, ChatItemDto, TaskDto, TaskRepoDto } from '../app/types';

/** Complete, valid DTOs with dull defaults. A test names only the fields it is about. */
export const anAppState = (over: Partial<AppState> = {}): AppState => ({
  ide: 'WebStorm',
  activeWorkspaceId: null,
  workspaces: [],
  tasks: [],
  hooks: {
    installed: false,
    disabledBySettings: false,
    configFile: '',
    copilotExe: '',
    claudeAcp: '',
    claudeExe: '',
    ideMcpUrl: '',
  },
  ...over,
});

export const aTask = (over: Partial<TaskDto> = {}): TaskDto => ({
  id: 't1',
  workspaceId: 'w1',
  ticket: 'TB-1',
  title: 'Add login',
  slug: 'tb-1',
  branch: 'Add-login',
  primaryRepoId: 'r1',
  status: 'IDLE',
  statusLabel: 'Idle',
  agent: 'copilot',
  agentLabel: 'GitHub Copilot',
  inTerminal: false,
  ideDatabase: false,
  designDir: '',
  databaseHint: '',
  readOnlyRepos: [],
  source: 'CHAT',
  createdAt: 0,
  portOffset: 0,
  unsentComments: 0,
  repos: [],
  ...over,
});

export const aTaskRepo = (over: Partial<TaskRepoDto> = {}): TaskRepoDto => ({
  repoId: 'r1',
  name: 'web',
  worktreePath: '/work/web',
  baseBranch: 'develop',
  merged: false,
  isPrimary: true,
  changed: 0,
  ahead: 0,
  uncommitted: false,
  error: null,
  ...over,
});

export const aFile = (path: string, over: Partial<ChangedFileDto> = {}): ChangedFileDto => ({
  path,
  kind: 'M',
  added: 0,
  removed: 0,
  untracked: false,
  oldPath: null,
  ...over,
});

export const aChatItem = (over: Partial<ChatItemDto> = {}): ChatItemDto => ({
  id: 'i1',
  kind: 'agent',
  text: '',
  title: '',
  toolKind: '',
  status: 'completed',
  output: '',
  diffs: [],
  locations: [],
  entries: [],
  permission: null,
  ...over,
});

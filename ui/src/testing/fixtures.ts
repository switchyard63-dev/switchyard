import { AppState } from '../app/core/models/app-state';
import { ChangedFileDto } from '../app/core/models/changes';
import { ChatDto, ChatItemDto, GhostDto } from '../app/core/models/chat';
import { RepoDto } from '../app/core/models/workspace';
import { TaskDto, TaskRepoDto } from '../app/core/models/task';

/** Complete, valid DTOs with dull defaults. A test names only the fields it is about. */
export const anAppState = (over: Partial<AppState> = {}): AppState => ({
  ide: 'WebStorm',
  activeWorkspaceId: null,
  workspaces: [],
  tasks: [],
  ghosts: [],
  hooks: {
    installed: false,
    disabledBySettings: false,
    configFile: '',
    copilotExe: '',
    claudeAcp: '',
    claudeExe: '',
    ideMcpUrl: '',
    subagentModel: '',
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
  doneAt: 0,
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
  pushed: false,
  mrUrl: '',
  running: false,
  setupDone: false,
  runUrl: null,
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
  startedAt: 0,
  doneAt: null,
  subagent: false,
  agentType: '',
  desc: '',
  parentId: null,
  ...over,
});

export const aRepo = (over: Partial<RepoDto> = {}): RepoDto => ({
  id: 'r1',
  name: 'web',
  path: '/src/web',
  defaultBranch: 'develop',
  instructions: '',
  runCommand: '',
  setupCommand: '',
  runUrl: '',
  ...over,
});

export const aChat = (over: Partial<ChatDto> = {}): ChatDto => ({
  state: 'READY',
  sessionId: 's1',
  turnStartedAt: 0,
  error: null,
  items: [],
  commands: [],
  sides: {},
  ...over,
});

export const aGhost = (over: Partial<GhostDto> = {}): GhostDto => ({
  id: 'g1',
  agent: 'copilot',
  agentLabel: 'GitHub Copilot',
  createdAt: 0,
  ...over,
});

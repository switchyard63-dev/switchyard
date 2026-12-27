export type Status = 'WORKING' | 'WAITING' | 'DONE' | 'ERROR' | 'STOPPED' | 'IDLE';
export interface RepoDto {
  id: string;
  name: string;
  path: string;
  defaultBranch: string;
  instructions?: string;
  runCommand?: string;
  setupCommand?: string;
  runUrl?: string;
}
export interface WorkspaceDto {
  id: string;
  name: string;
  repos: RepoDto[];
}
export interface TaskRepoDto {
  repoId: string;
  name: string;
  worktreePath: string;
  baseBranch: string;
  merged: boolean;
  isPrimary: boolean;
  pushed?: boolean;
  mrUrl?: string;
  running?: boolean;
  setupDone?: boolean;
  runUrl?: string | null;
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
    path: string;
  }[];
  source: 'CHAT' | 'HOOKS' | 'POLLING';
  createdAt: number;
  doneAt?: number;
  portOffset: number;
  unsentComments: number;
  repos: TaskRepoDto[];
  /** A ghost chat: no repos, no context, not a real Task. */
  ghost?: boolean;
}
export interface HooksDto {
  installed: boolean;
  disabledBySettings: boolean;
  configFile: string;
  copilotExe: string;
  claudeAcp: string;
  claudeExe: string;
  ideMcpUrl: string;
}
export interface GhostDto {
  id: string;
  agent: 'copilot' | 'claude';
  agentLabel: string;
  createdAt: number;
}
export interface AppState {
  ghosts?: GhostDto[];
  ide: string;
  activeWorkspaceId: string | null;
  workspaces: WorkspaceDto[];
  tasks: TaskDto[];
  hooks: HooksDto;
}
export interface ChangedFileDto {
  path: string;
  kind: string;
  added: number;
  removed: number;
  untracked: boolean;
  oldPath: string | null;
}
export interface RepoChangesDto {
  repoId: string;
  merged: boolean;
  files: ChangedFileDto[];
}
export interface CommentDto {
  id: string;
  taskId: string;
  repoId: string;
  filePath: string;
  line: number;
  text: string;
  sent: boolean;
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
export interface HookFileDto {
  path: string;
  content: string;
}

export type ChatState = 'STOPPED' | 'STARTING' | 'READY' | 'WORKING' | 'WAITING' | 'ERROR';
export interface PermissionOption {
  optionId: string;
  name: string;
  kind: string;
}
export interface DiffDto {
  path: string;
  line?: number;
  added: number;
  removed: number;
  isNew: boolean;
  lines: {
    t: ' ' | '+' | '-';
    text: string;
  }[];
}
export interface ChatItemDto {
  id: string;
  kind: 'user' | 'agent' | 'thought' | 'tool' | 'plan' | 'notice';
  text: string;
  title: string;
  toolKind: string;
  status: string;
  output: string;
  diffs: DiffDto[];
  locations: string[];
  entries: {
    content: string;
    status: string;
    startedAt?: number | null;
    doneAt?: number | null;
  }[];
  permission: {
    requestId: string | number;
    options: PermissionOption[];
  } | null;
  startedAt?: number;
  doneAt?: number | null;
  subagent?: boolean;
  agentType?: string;
  desc?: string;
  parentId?: string | null;
}
export interface ModelOpt {
  id: string;
  name: string;
  description?: string | null;
}
export interface CatalogModel {
  provider: string;
  id: string;
  name: string;
  context?: number;
  output?: number;
  costIn?: number;
  costOut?: number;
  reasoning?: boolean;
  tools?: boolean;
  attachments?: boolean;
  released?: string;
}
export interface ArenaRow {
  name: string;
  org: string;
  rating: number;
  rank: number;
  votes: number;
}
export interface ArenaDto {
  date: string;
  boards: Record<string, ArenaRow[]>;
  error?: string;
}
export interface CatalogDto {
  fetchedAt: number;
  models: CatalogModel[];
  stale: boolean;
  error?: string;
  arena?: ArenaDto;
}
export interface UsageDto {
  effortId?: string;
  efforts?: ModelOpt[];
  modelId?: string;
  models?: ModelOpt[];
  model?: string;
  contextUsed?: number;
  contextSize?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cost?: number;
  currency?: string;
}
export interface TurnStat {
  n: number;
  startedAt: number;
  endedAt: number;
  waitedMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  tools: number;
  ctxUsed: number | null;
}
export interface TaskUsageDto {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cost?: number;
  workingMs?: number;
  waitingMs?: number;
  turns?: number;
  toolCalls?: number;
  subagents?: number;
  model?: string;
  sessions?: number;
}
export interface StatsDto {
  turns: TurnStat[];
  current: {
    n: number;
    startedAt: number;
    waitedMs: number;
  } | null;
  samples: [number, number | null, number, number | null][];
  toolCalls: number;
  subagents?: number;
}
/** A side thread: a read-only agent session answering questions about one chat message. */
export interface SideDto {
  state: ChatState;
  error: string | null;
  items: {
    id: string;
    kind: 'user' | 'agent' | 'notice';
    text: string;
  }[];
}
export interface ChatDto {
  sides?: Record<string, SideDto>;
  stats?: StatsDto;
  usage?: UsageDto;
  state: ChatState;
  sessionId: string | null;
  turnStartedAt: number;
  error: string | null;
  items: ChatItemDto[];
  commands: {
    name: string;
    description: string;
    hint: string;
  }[];
}

/** A plan read from ticket files or a spec checklist in the worktree, shown when the agent sends no plan of its own. */
export interface FileProgressDto {
  repoId: string;
  source: string;
  kind: 'tickets' | 'checklist';
  steps: {
    content: string;
    status: string;
    path: string;
    line: number;
  }[];
}

/** What a folder is, for the Add repo dialog. `not_git` and `empty` need setting up before the folder can be added. */
export interface FolderInfoDto {
  kind: 'missing' | 'not_git' | 'empty' | 'ready';
  branch: string;
  files: number;
  hasGitignore: boolean;
  added?: string | null;
}

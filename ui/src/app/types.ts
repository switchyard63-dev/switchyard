export type Status = 'WORKING' | 'WAITING' | 'DONE' | 'ERROR' | 'STOPPED' | 'IDLE';
export interface RepoDto {
  id: string;
  name: string;
  path: string;
  defaultBranch: string;
  instructions: string;
  runCommand: string;
  setupCommand: string;
  runUrl: string;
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
    path: string;
  }[];
  source: 'CHAT' | 'HOOKS' | 'POLLING';
  createdAt: number;
  /** 0 until the Task is done. */
  doneAt: number;
  portOffset: number;
  unsentComments: number;
  repos: TaskRepoDto[];
}
export interface HookStatusDto {
  installed: boolean;
  disabledBySettings: boolean;
  configFile: string;
}
export interface SettingsDto {
  copilotExe: string;
  claudeAcp: string;
  claudeExe: string;
  ideMcpUrl: string;
  /** Empty when sub-agents use the main model. */
  subagentModel: string;
}
/** In the state, the plugin sends both as one object. */
export type HooksDto = HookStatusDto & SettingsDto;
export interface GhostDto {
  id: string;
  agent: 'copilot' | 'claude';
  agentLabel: string;
  createdAt: number;
}
/** What the chat needs to know about whatever it is showing: a Task, or a ghost chat. */
export interface ChatSubject {
  id: string;
  agentLabel: string;
  /** No repos, no context, and not a Task. */
  ghost?: boolean;
  status?: Status;
  inTerminal?: boolean;
}
/** A ghost chat as the UI shows it, named after its first question. */
export interface GhostChat extends GhostDto, ChatSubject {
  title: string;
  ghost: true;
}
export interface AppState {
  ghosts: GhostDto[];
  ide: string;
  activeWorkspaceId: string | null;
  workspaces: WorkspaceDto[];
  tasks: TaskDto[];
  hooks: HooksDto;
}
export interface ChangedFileDto {
  path: string;
  /** The letter git gives the change: A, M, D or R, and rarely another such as T. */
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
  line: number;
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
    startedAt: number | null;
    doneAt: number | null;
  }[];
  permission: {
    requestId: string | number;
    options: PermissionOption[];
  } | null;
  /** 0 for anything but a tool call. */
  startedAt: number;
  doneAt: number | null;
  subagent: boolean;
  agentType: string;
  desc: string;
  parentId: string | null;
}
export interface ModelOpt {
  id: string;
  name: string;
  description: string | null;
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
  /** 0 when the rankings could never be loaded. */
  fetchedAt: number;
  date: string;
  boards: Record<string, ArenaRow[]>;
  error?: string;
}
export interface CatalogDto {
  fetchedAt: number;
  models: CatalogModel[];
  stale: boolean;
  error?: string;
  arena: ArenaDto;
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
  currency?: string | null;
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
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  /** Left out when no session reported one. */
  cost?: number;
  workingMs: number;
  waitingMs: number;
  turns: number;
  toolCalls: number;
  subagents: number;
  model?: string;
  sessions: number;
}
/** One day's usage across all Tasks. Only the figures that grew that day are sent. */
export type DailyUsageDto = Partial<Omit<TaskUsageDto, 'model' | 'sessions'>>;
export interface StatsDto {
  turns: TurnStat[];
  current: {
    n: number;
    startedAt: number;
    waitedMs: number;
  } | null;
  samples: [number, number | null, number, number | null][];
  toolCalls: number;
  subagents: number;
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
/** While no agent has run for the chat, the plugin leaves out `commands`, `usage` and `stats`. */
export interface ChatDto {
  /** By the id of the message each thread branches from. */
  sides: Record<string, SideDto>;
  stats?: StatsDto;
  usage?: UsageDto;
  state: ChatState;
  sessionId: string | null;
  turnStartedAt: number;
  error: string | null;
  items: ChatItemDto[];
  commands?: {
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
    status: 'pending' | 'in_progress' | 'completed';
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
  /** The name it already has in this Workspace, if it is there. */
  added: string | null;
}

/** A file sent in a Task's chat. */
export interface AttachmentDto {
  /** The stored name, which starts with the time it was saved. */
  file: string;
  name: string;
  path: string;
  size: number;
  createdAt: number;
  kind: 'image' | 'pdf' | 'text' | 'file';
}
/** A document or image the agent added to one of the Task's worktrees. */
export interface AgentDocDto {
  source: 'agent';
  repoId: string;
  repoName: string;
  file: string;
  name: string;
  path: string;
  size: number;
  createdAt: number;
  kind: 'image' | 'pdf' | 'text';
}

export type PushOutcome = 'PUSHED' | 'NOTHING_TO_PUSH' | 'NO_REMOTE' | 'FAILED' | 'ALREADY_MERGED';
export interface PushResultDto {
  repoId: string;
  outcome: PushOutcome;
  message: string;
  url: string;
  committed: boolean;
}
export interface UpdateResultDto {
  outcome: 'CONFLICT' | 'FAILED' | 'UP_TO_DATE' | 'UPDATED';
  message: string;
  conflictFiles: string[];
}

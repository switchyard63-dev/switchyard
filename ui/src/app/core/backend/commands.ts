import { AgentDocDto, AttachmentDto } from '../models/documents';
import { AppState } from '../models/app-state';
import { CatalogDto } from '../models/model-catalog';
import { ChatDto } from '../models/chat';
import { CommentDto, PushResultDto, RepoChangesDto, UpdateResultDto } from '../models/changes';
import { DailyUsageDto, TaskUsageDto } from '../models/usage';
import { FileProgressDto, PlanDto } from '../models/task';
import { FolderInfoDto } from '../models/workspace';
import { HookFileDto, HookStatusDto, SettingsDto } from '../models/settings';

type Agent = 'copilot' | 'claude';
type OpenMode = 'ide' | 'system' | 'folder';
type Empty = Record<string, never>;
interface OfTask {
  taskId: string;
}
interface OfTaskRepo {
  taskId: string;
  repoId: string;
}
interface OfWorkspaceRepo {
  workspaceId: string;
  repoId: string;
}
interface NewTask {
  workspaceId: string;
  ticket: string;
  title?: string;
  repoIds: string[];
  primaryRepoId?: string;
  /** By Repo id. A Repo left out starts from its default branch. */
  baseBranches?: Record<string, string>;
  agent?: Agent;
  readOnlyRepoIds?: string[];
  /** The branch to read, by read-only Repo id. A Repo left out is read from its own folder. */
  readOnlyBranches?: Record<string, string>;
  ideDatabase?: boolean;
  databaseHint?: string;
  designDir?: string;
}

/**
 * Every command the UI sends, with what it carries and what comes back. This describes BridgeHandler.kt, which is the authority: change the two together.
 * A command that fails rejects with a message to show, so failure is not part of any reply. The plugin also answers a few commands the UI has no use for; they are not listed.
 */
/** How a Task uses one repo. */
export type RepoMode = 'edit' | 'read' | 'skip';

export interface Commands {
  getState: { req: Empty; res: AppState };

  // Workspaces and Repos
  setActiveWorkspace: { req: { id: string }; res: AppState };
  createWorkspace: { req: { name: string }; res: AppState };
  /** Null when the person cancels. */
  pickFolder: { req: Empty; res: { path: string } | null };
  inspectFolder: { req: { workspaceId?: string; path: string }; res: FolderInfoDto };
  addRepo: {
    req: { workspaceId: string; path: string; name?: string; prepare?: boolean; includeFiles?: boolean };
    res: AppState;
  };
  createProject: { req: { workspaceId: string; parent: string; name: string }; res: AppState };
  makeFirstCommit: { req: OfWorkspaceRepo & { includeFiles?: boolean }; res: AppState };
  repoBranches: {
    req: OfWorkspaceRepo;
    res: { branches: string[]; default: string; onOrigin: string[]; empty: boolean; files: number };
  };
  /** New Tasks only: a Task keeps the base it was created with. */
  setRepoBase: { req: OfWorkspaceRepo & { branch: string }; res: AppState };
  setRepoInstructions: { req: OfWorkspaceRepo & { text: string }; res: AppState };
  setRepoRun: { req: OfWorkspaceRepo & { command?: string; url?: string; setup?: string }; res: AppState };

  // Tasks
  planTask: { req: NewTask; res: PlanDto };
  createTask: { req: NewTask & { start?: boolean }; res: { taskId: string } };
  openTask: { req: OfTask & { mode?: 'auto' | 'new' | 'picker' | 'resume' }; res: null };
  discardTask: { req: OfTask; res: AppState };
  /** An empty path removes the folder. */
  setDesignDir: { req: OfTask & { path: string }; res: AppState };
  /** Switches one repo of a Task between editing it, reading it, and leaving it out. Refused for the primary repo. */
  /** Moves a Task to Done without merging or deleting anything. The agent and runs stop. */
  markTaskDone: { req: OfTask; res: AppState };
  setTaskRepoMode: { req: OfTaskRepo & { mode: RepoMode }; res: AppState };
  designOpen: { req: OfTask & { url: string }; res: null };
  /** Null when the worktrees hold no tickets or checklist. */
  fileProgress: { req: OfTask; res: FileProgressDto | null };

  // Running a Repo's app
  runRepo: { req: OfTaskRepo & { redoSetup?: boolean }; res: null };
  restartRun: { req: OfTaskRepo; res: null };
  stopRun: { req: OfTaskRepo; res: null };
  openRunUrl: { req: OfTaskRepo; res: null };
  /** Null when nothing in the worktree is recognised. */
  detectRun: { req: OfTaskRepo; res: { command: string; url: string; source: string } | null };

  // Files and links
  openFile: { req: OfTask & { path: string; line?: number }; res: null };
  openFolder: { req: OfTaskRepo & { which?: 'worktree' | 'repo' }; res: null };
  openLink: { req: { url: string }; res: null };
  fileOpen: { req: OfTaskRepo & { path: string; mode?: OpenMode }; res: null };
  agentDocs: { req: OfTask; res: AgentDocDto[] };
  attachments: { req: OfTask; res: AttachmentDto[] };
  attachmentOpen: { req: OfTask & { file: string; mode?: OpenMode }; res: null };
  openAttachment: { req: OfTask & { name: string }; res: null };
  /** A data URL; null when the file is gone, too large or not a picture. `file` is the stored name and wins over `name`. */
  attachmentData: { req: OfTask & { name?: string; file?: string }; res: string | null };

  // Chat. The ids are a Task's or a ghost chat's, except where only a Task can do it.
  chatOpen: { req: OfTask & { fresh?: boolean }; res: ChatDto };
  chatRestart: { req: OfTask; res: ChatDto };
  chatGet: { req: OfTask; res: ChatDto };
  chatSend: {
    req: OfTask & { text: string; images?: { name: string; mime: string; data: string }[]; context?: string };
    res: null;
  };
  chatCancel: { req: OfTask; res: null };
  /** A null option cancels the question. */
  chatAnswer: { req: OfTask & { requestId: string | number; optionId: string | null }; res: null };
  chatSetModel: { req: OfTask & { modelId: string }; res: null };
  chatSetEffort: { req: OfTask & { value: string }; res: null };
  sideAsk: { req: OfTask & { anchorId: string; text: string }; res: null };
  sideClose: { req: OfTask & { anchorId: string }; res: null };
  ghostOpen: { req: { agent: Agent }; res: { id: string } };
  ghostClose: { req: { id: string }; res: null };

  // Changes, comments and review
  getChanges: { req: OfTask; res: RepoChangesDto[] };
  openDiff: { req: OfTaskRepo & { path: string }; res: null };
  getComments: { req: OfTask; res: CommentDto[] };
  removeComment: { req: { id: string }; res: null };
  sendReview: { req: OfTask; res: { sent: number; via: 'chat' | 'terminal' } };
  reviewPush: {
    req: OfTask & { order?: string[]; message?: string; squash?: boolean };
    res: { results: PushResultDto[] };
  };
  /** `merged` is by Repo id. */
  reviewCheck: { req: OfTask; res: { done: boolean; merged: Record<string, boolean> } };
  reviewUpdate: { req: OfTaskRepo; res: UpdateResultDto };
  reviewMarkMerged: { req: OfTaskRepo; res: null };
  openMergeRequest: { req: OfTaskRepo; res: null };

  // Usage, models and settings
  /** By Task id. */
  projectStats: { req: Empty; res: Record<string, TaskUsageDto> };
  /** By day, as yyyy-MM-dd. */
  dailyStats: { req: Empty; res: Record<string, DailyUsageDto> };
  modelCatalog: { req: { refresh?: boolean }; res: CatalogDto };
  getSettings: { req: Empty; res: SettingsDto };
  /** Changes only the settings it is given. */
  setSettings: { req: Partial<SettingsDto>; res: SettingsDto };
  hooksPreview: { req: Empty; res: HookFileDto[] };
  hooksInstall: { req: Empty; res: HookStatusDto };
  hooksUninstall: { req: Empty; res: HookStatusDto };
}
export type CommandName = keyof Commands;

/**
 * Reads the plugin answers from memory or a small file, so a long silence means something is wrong and the wait can end.
 * Everything else may rightly take minutes: folder pickers wait for a person, agents take their time, and git can be slow on a large repo.
 * That includes reads that run git (getChanges, agentDocs, fileProgress, inspectFolder, repoBranches, reviewCheck) and modelCatalog, which downloads.
 */
export const QUICK_READS: ReadonlySet<CommandName> = new Set<CommandName>([
  'getState',
  'planTask',
  'detectRun',
  'attachments',
  'attachmentData',
  'chatGet',
  'getComments',
  'projectStats',
  'dailyStats',
  'getSettings',
  'hooksPreview',
]);
export type RequestOf<Name extends CommandName> = Commands[Name]['req'];
export type ReplyOf<Name extends CommandName> = Commands[Name]['res'];

/** Every event the plugin pushes to the UI (WebHost.kt, and `progress` in BridgeHandler.kt). */
export interface Events {
  state: AppState;
  chat: { taskId: string; chat: ChatDto };
  /** One Repo of a reviewPush is finished. Nothing listens yet: the reply to reviewPush holds the same results. */
  reviewProgress: { taskId: string } & Omit<PushResultDto, 'committed'>;
}
export type EventName = keyof Events;

// Written as a record so that adding an event without listing it here does not compile.
const EVENT_NAMES: Record<EventName, true> = { state: true, chat: true, reviewProgress: true };
export const isEventName = (name: string): name is EventName => Object.hasOwn(EVENT_NAMES, name);

export type Status = 'WORKING' | 'WAITING' | 'DONE' | 'ERROR' | 'STOPPED' | 'IDLE';
export interface RepoDto { id: string; name: string; path: string; defaultBranch: string; instructions?: string }
export interface WorkspaceDto { id: string; name: string; repos: RepoDto[] }
export interface TaskRepoDto {
  repoId: string; name: string; worktreePath: string; baseBranch: string; merged: boolean;
  isPrimary: boolean; changed: number; ahead: number; uncommitted: boolean; error: string | null;
}
export interface TaskDto {
  id: string; workspaceId: string; ticket: string; title: string; slug: string; branch: string; primaryRepoId: string;
  status: Status; statusLabel: string; agent: 'copilot' | 'claude'; agentLabel: string; inTerminal: boolean; ideDatabase: boolean; designDir: string; databaseHint: string; readOnlyRepos: { repoId: string; name: string; path: string }[]; source: 'CHAT' | 'HOOKS' | 'POLLING'; createdAt: number; portOffset: number;
  unsentComments: number; repos: TaskRepoDto[];
}
export interface HooksDto { installed: boolean; disabledBySettings: boolean; configFile: string; copilotExe: string; claudeAcp: string; claudeExe: string; ideMcpUrl: string }
export interface AppState { ide: string; activeWorkspaceId: string | null; workspaces: WorkspaceDto[]; tasks: TaskDto[]; hooks: HooksDto }
export interface ChangedFileDto { path: string; kind: string; added: number; removed: number; untracked: boolean; oldPath: string | null }
export interface RepoChangesDto { repoId: string; merged: boolean; files: ChangedFileDto[] }
export interface CommentDto { id: string; taskId: string; repoId: string; filePath: string; line: number; text: string; sent: boolean }
export interface PlanDto { slug: string; branch: string; worktrees: { repoId: string; repoName: string; path: string; baseBranch: string }[] }
export interface CompletePlanDto { order: { repoId: string; name: string; baseBranch: string; merged: boolean }[]; message: string; unsentComments: number }
export interface RunResultDto { repoId: string; outcome: string; message: string; conflictFiles: string[]; committed?: boolean }
export interface CompleteResultDto { completed: boolean; results: RunResultDto[] }
export interface HookFileDto { path: string; content: string }

export type ChatState = 'STOPPED' | 'STARTING' | 'READY' | 'WORKING' | 'WAITING' | 'ERROR';
export interface PermissionOption { optionId: string; name: string; kind: string }
export interface DiffDto { path: string; added: number; removed: number; isNew: boolean; lines: { t: ' ' | '+' | '-'; text: string }[] }
export interface ChatItemDto {
  id: string; kind: 'user' | 'agent' | 'thought' | 'tool' | 'plan' | 'notice';
  text: string; title: string; toolKind: string; status: string; output: string;
  diffs: DiffDto[]; locations: string[]; entries: { content: string; status: string; startedAt?: number | null; doneAt?: number | null }[];
  permission: { requestId: string | number; options: PermissionOption[] } | null;
}
export interface ChatDto { state: ChatState; sessionId: string | null; turnStartedAt: number; error: string | null; items: ChatItemDto[]; commands: { name: string; description: string; hint: string }[] }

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

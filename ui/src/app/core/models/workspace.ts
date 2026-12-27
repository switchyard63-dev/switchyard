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
/** What a folder is, for the Add repo dialog. `not_git` and `empty` need setting up before the folder can be added. */
export interface FolderInfoDto {
  kind: 'missing' | 'not_git' | 'empty' | 'ready';
  branch: string;
  files: number;
  hasGitignore: boolean;
  /** The name it already has in this Workspace, if it is there. */
  added: string | null;
}

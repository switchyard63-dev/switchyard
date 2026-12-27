import { GhostDto } from './chat';
import { HooksDto } from './settings';
import { TaskDto } from './task';
import { WorkspaceDto } from './workspace';

export interface AppState {
  ghosts: GhostDto[];
  ide: string;
  activeWorkspaceId: string | null;
  workspaces: WorkspaceDto[];
  tasks: TaskDto[];
  hooks: HooksDto;
}

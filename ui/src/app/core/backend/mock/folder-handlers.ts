import { RequestOf } from '../commands';
import { FolderInfoDto } from '../../models/workspace';
import { Handlers, MockStore } from './mock-store';

/** Picking a folder and saying what is in it. */
export function folderHandlers(store: MockStore): Handlers {
  return {
    pickFolder: () => ({ path: 'C:/src/new-repo' }),
    inspectFolder: (payload) => inspectFolder(store, payload),
  };
}

/** A path containing "nogit" is not a repo yet, "empty" has git but no commits, "missing" does not exist. */
function inspectFolder(store: MockStore, payload: RequestOf<'inspectFolder'>): FolderInfoDto {
  const path = String(payload.path);
  const workspace = store.state.workspaces.find((other) => other.id === payload.workspaceId);
  const added = workspace?.repos.find((repo) => repo.path === path)?.name ?? null;
  const kind = folderKind(path);
  return {
    kind,
    branch: kind === 'ready' || kind === 'empty' ? 'main' : '',
    files: fileCount(kind, path),
    hasGitignore: /ignored/i.test(path),
    added,
  };
}

/** A path containing "bare" has nothing in it to commit. */
function fileCount(kind: FolderInfoDto['kind'], path: string): number {
  if (kind === 'ready' || kind === 'missing') return 0;
  return /bare/i.test(path) ? 0 : 12;
}

function folderKind(path: string): FolderInfoDto['kind'] {
  if (/missing/i.test(path)) return 'missing';
  if (/nogit/i.test(path)) return 'not_git';
  return /empty/i.test(path) ? 'empty' : 'ready';
}

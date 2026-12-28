import { RequestOf } from '../commands';
import { AppState } from '../../models/app-state';
import { RepoDto, WorkspaceDto } from '../../models/workspace';
import { Handlers, MockStore } from './mock-store';
import { sampleRepo } from './sample-state';

/** Workspaces, and the Repos in them. */
export function repoHandlers(store: MockStore): Handlers {
  return {
    getState: () => store.state,
    setActiveWorkspace: ({ id }) => {
      store.state.activeWorkspaceId = id;
      store.emit('state', { ...store.state });
      return { ...store.state };
    },
    repoBranches: ({ repoId }) => ({
      branches: ['develop', 'main', 'release/2.4', 'feature/checkout'],
      default: 'develop',
      onOrigin: ['develop', 'main', 'release/2.4', 'feature/checkout'],
      empty: store.emptyRepos.has(String(repoId)),
      files: 4,
    }),
    addRepo: (payload) => addRepo(store, payload),
    createProject: (payload) => createProject(store, payload),
    makeFirstCommit: ({ repoId, includeFiles }) => {
      store.emptyRepos.delete(String(repoId));
      store.prepared.push({ path: String(repoId), includeFiles: !!includeFiles, prepare: true });
      return announce(store);
    },
    ...repoSettingHandlers(store),
  };
}

function repoSettingHandlers(store: MockStore): Handlers {
  const change = (repoId: string, edit: (repo: RepoDto) => void) => {
    const repo = store.demoRepos().find((other) => other.id === repoId);
    if (repo) edit(repo);
    return announce(store);
  };
  return {
    setRepoBase: ({ repoId, branch }) => change(repoId, (repo) => (repo.defaultBranch = String(branch))),
    setRepoInstructions: ({ repoId, text }) => change(repoId, (repo) => (repo.instructions = String(text ?? ''))),
    setRepoRun: ({ repoId, command, setup, url }) =>
      change(repoId, (repo) => {
        repo.runCommand = String(command ?? '');
        repo.setupCommand = String(setup ?? '');
        repo.runUrl = String(url ?? '');
      }),
  };
}

function announce(store: MockStore): AppState {
  store.emit('state', store.state);
  return store.state;
}

function workspaceOf(store: MockStore, workspaceId: string): WorkspaceDto {
  const workspace = store.state.workspaces.find((other) => other.id === workspaceId);
  if (!workspace) throw new Error('Unknown Workspace.');
  return workspace;
}

function addRepo(store: MockStore, payload: RequestOf<'addRepo'>): AppState {
  const path = String(payload.path);
  const workspace = workspaceOf(store, payload.workspaceId);
  const needs = /nogit|empty/i.test(path);
  if (needs && !payload.prepare)
    throw new Error(path + (/nogit/i.test(path) ? ' is not a git repository yet.' : ' has no commits yet.'));
  store.prepared.push({ path, includeFiles: !!payload.includeFiles, prepare: !!payload.prepare });
  // Already added (before it had commits): repaired, not added twice.
  if (workspace.repos.some((repo) => repo.path === path)) {
    if (!needs) throw new Error('That Repo is already in this Workspace.');
    return announce(store);
  }
  const name = String(payload.name || '') || path.split(/[\\/]/).pop()!;
  workspace.repos.push(sampleRepo('n' + Date.now(), name, path, 'main'));
  return announce(store);
}

function createProject(store: MockStore, payload: RequestOf<'createProject'>): AppState {
  const workspace = workspaceOf(store, payload.workspaceId);
  const name = String(payload.name).trim();
  if (!name || /[\\/:*?"<>|]/.test(name)) throw new Error('A project name cannot contain \\ / : * ? " < > |');
  const path = payload.parent + '/' + name;
  store.prepared.push({ path, includeFiles: false, prepare: true });
  workspace.repos.push(sampleRepo('n' + Date.now(), name, path, 'main'));
  return announce(store);
}

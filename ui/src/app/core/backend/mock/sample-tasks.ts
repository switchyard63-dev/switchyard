import { RepoDto } from '../../models/workspace';
import { Status, TaskDto, TaskRepoDto } from '../../models/task';

/** How long ago a sample task was made, when not ten minutes. */
const AGE_OF: Partial<Record<string, number>> = { t2: 3600000, t3: 86400000 * 3 };

export function sampleTasks(repos: RepoDto[]): TaskDto[] {
  return [
    task(repos, ['t1', 'TB-101', 'Add login'], ['WORKING', 'Working'], [3, 1, 0]),
    task(repos, ['t2', 'TB-102', 'Order export'], ['WAITING', 'Waiting on you'], [2, 0, 0]),
    task(repos, ['t3', 'TB-90', 'Fix footer'], ['DONE', 'Done'], [0, 0, 0]),
  ];
}

type Identity = [id: string, ticket: string, title: string];
type Standing = [status: Status, label: string];

/** `changed` is the number of changed files in each repo. */
function task(repos: RepoDto[], [id, ticket, title]: Identity, standing: Standing, changed: number[]): TaskDto {
  const [status, statusLabel] = standing;
  const slug = ticket.toLowerCase();
  return {
    id,
    workspaceId: 'w1',
    ticket,
    title,
    slug,
    branch: 'switchyard/' + slug,
    primaryRepoId: 'r1',
    status,
    statusLabel,
    ...agentOf(id),
    ...extrasOf(id),
    source: 'HOOKS',
    createdAt: Date.now() - (AGE_OF[id] ?? 600000),
    doneAt: id === 't3' ? Date.now() - 86400000 * 2 : 0,
    portOffset: 100,
    repos: repos.map((repo, i) => taskRepo(repo, slug, status, { isPrimary: i === 0, changed: changed[i] ?? 0 })),
  };
}

function agentOf(id: string) {
  const isClaude = id === 't1';
  return {
    agent: isClaude ? 'claude' : 'copilot',
    agentLabel: isClaude ? 'Claude Code' : 'GitHub Copilot CLI',
  } as const;
}

/** Only "Add login" has the optional things filled in. */
function extrasOf(id: string) {
  const has = id === 't1';
  return {
    inTerminal: false,
    ideDatabase: has,
    designDir: has ? 'C:/design/shop' : '',
    databaseHint: has ? 'shop-dev' : '',
    readOnlyRepos: has ? [{ repoId: 'r9', name: 'shop-db', path: 'C:/repos/shop-db', branch: '' }] : [],
    otherRepos: [],
    unsentComments: has ? 2 : 0,
  };
}

function taskRepo(
  repo: RepoDto,
  slug: string,
  status: Status,
  own: { isPrimary: boolean; changed: number },
): TaskRepoDto {
  return {
    repoId: repo.id,
    name: repo.name,
    worktreePath: repo.path + '.switchyard/' + slug,
    baseBranch: repo.defaultBranch,
    merged: status === 'DONE',
    pushed: false,
    mrUrl: '',
    running: false,
    setupDone: false,
    runUrl: null,
    isPrimary: own.isPrimary,
    changed: own.changed,
    ahead: own.changed ? 1 : 0,
    uncommitted: own.changed > 1,
    error: null,
  };
}

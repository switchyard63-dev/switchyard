import { RequestOf, ReplyOf } from '../commands';
import { TaskRepoDto } from '../../models/task';
import { Handlers, MockStore } from './mock-store';

/** Running a Repo's app. */
export function runHandlers(store: MockStore): Handlers {
  return {
    detectRun: ({ repoId }) => detectRun(repoId),
    runRepo: (payload) => setRunning(store, payload, true),
    stopRun: (payload) => setRunning(store, payload, false),
    restartRun: () => null,
    openRunUrl: () => null,
  };
}

function detectRun(repoId: string): ReplyOf<'detectRun'> {
  if (repoId === 'r1') return { command: 'npm start', url: 'http://localhost:4200', source: 'package.json' };
  if (repoId !== 'r2') return null;
  return {
    command: 'dotnet run --project Api/Api.csproj',
    url: 'http://localhost:5001',
    source: 'launchSettings.json',
  };
}

function setRunning(store: MockStore, { taskId, repoId }: RequestOf<'runRepo'>, running: boolean): null {
  const task = store.state.tasks.find((other) => other.id === taskId);
  const repo = task?.repos.find((other) => other.repoId === repoId);
  if (repo) {
    repo.running = running;
    if (running) runSetup(store, repo);
    repo.runUrl = running ? 'http://localhost:' + portFor(store, taskId, repoId) : null;
  }
  store.emit('state', store.state);
  return null;
}

function runSetup(store: MockStore, repo: TaskRepoDto): void {
  const settings = store.demoRepos().find((other) => other.id === repo.repoId);
  if (settings?.setupCommand?.trim()) repo.setupDone = true;
}

/** One port up for every other Task already running this Repo. */
function portFor(store: MockStore, taskId: string, repoId: string): number {
  const others = store.state.tasks.filter(
    (task) => task.id !== taskId && task.repos.some((repo) => repo.repoId === repoId && repo.running),
  );
  return 4200 + others.length;
}

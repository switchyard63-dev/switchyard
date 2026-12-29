import { RequestOf } from '../commands';
import { PlanDto } from '../../models/task';
import { Handlers, MockStore } from './mock-store';
import { sampleFileProgress } from './sample-documents';

/** Planning a Task, and what is kept with it. */
export function taskHandlers(store: MockStore): Handlers {
  return {
    planTask,
    fileProgress: ({ taskId }) => (taskId === 't3' ? sampleFileProgress() : null),
    markTaskDone: ({ taskId }) => {
      const task = store.state.tasks.find((other) => other.id === taskId);
      if (!task) throw new Error('No such task');
      if (task.status !== 'DONE') {
        task.status = 'DONE';
        task.statusLabel = 'Done';
        task.doneAt = Date.now();
      }
      store.emit('state', store.state);
      return store.state;
    },
    setTaskRepoMode: ({ taskId, repoId, mode }) => {
      const task = store.state.tasks.find((other) => other.id === taskId);
      if (!task) throw new Error('No such task');
      const edited = task.repos.find((repo) => repo.repoId === repoId);
      if (edited?.isPrimary) throw new Error(`${edited.name} is this Task's primary repo, so it has to stay editable.`);
      if (edited?.uncommitted && mode !== 'edit') {
        throw new Error(
          `${edited.name} has changes that are not committed. Commit or discard them first, so nothing is lost.`,
        );
      }
      const known = store.demoRepos().find((repo) => repo.id === repoId);
      const name =
        edited?.name ?? task.readOnlyRepos.find((repo) => repo.repoId === repoId)?.name ?? known?.name ?? repoId;
      const path = known?.path ?? '';
      task.repos = task.repos.filter((repo) => repo.repoId !== repoId);
      task.readOnlyRepos = task.readOnlyRepos.filter((repo) => repo.repoId !== repoId);
      task.otherRepos = (task.otherRepos ?? []).filter((repo) => repo.repoId !== repoId);
      if (mode === 'edit') {
        task.repos.push({
          repoId,
          name,
          worktreePath: path + '.switchyard/' + task.slug,
          baseBranch: known?.defaultBranch ?? 'main',
          merged: false,
          isPrimary: false,
          pushed: false,
          mrUrl: '',
          running: false,
          setupDone: false,
          runUrl: null,
          changed: 0,
          ahead: 0,
          uncommitted: false,
          error: null,
        });
      } else if (mode === 'read') task.readOnlyRepos.push({ repoId, name, path, branch: '' });
      else task.otherRepos.push({ repoId, name, path });
      store.emit('state', store.state);
      return store.state;
    },
    setDesignDir: ({ taskId, path }) => {
      const task = store.state.tasks.find((other) => other.id === taskId);
      if (task) task.designDir = String(path ?? '');
      store.emit('state', store.state);
      return store.state;
    },
  };
}

function planTask({ ticket, title, repoIds }: RequestOf<'planTask'>): PlanDto {
  return {
    slug: String(ticket).toLowerCase(),
    branch: branchName(String(title || ticket)),
    worktrees: repoIds.map((repoId) => ({
      repoId,
      repoName: repoId,
      path: 'C:/src/' + repoId + '.switchyard/x',
      baseBranch: 'main',
    })),
  };
}

function branchName(text: string): string {
  return (
    text
      .trim()
      .replace(/[^A-Za-z0-9._/-]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-|-$/g, '') || 'task'
  );
}

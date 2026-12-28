import { RequestOf } from '../commands';
import { PlanDto } from '../../models/task';
import { Handlers, MockStore } from './mock-store';
import { sampleFileProgress } from './sample-documents';

/** Planning a Task, and what is kept with it. */
export function taskHandlers(store: MockStore): Handlers {
  return {
    planTask,
    fileProgress: ({ taskId }) => (taskId === 't3' ? sampleFileProgress() : null),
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

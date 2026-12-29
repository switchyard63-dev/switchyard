import { Component, computed, inject, input, signal } from '@angular/core';
import { TaskDto } from '../../../core/models/task';
import { AppStore } from '../../../core/state/app-store';
import { Dialogs } from '../../../core/state/layout/dialogs';
import { Requests } from '../../../core/state/requests';
import { DiscardTask } from './discard-task';
import { RepoMode } from '../../../core/backend/commands';
import { Badge } from '../../../shared/ui/status/badge';

/** The Repos tab: what the Task is made of, and the button that throws it away. */
@Component({
  selector: 'sy-repos-panel',
  imports: [Badge, DiscardTask],
  templateUrl: './repos-panel.html',
  styleUrl: './repos-panel.css',
})
export class ReposPanel {
  readonly task = input.required<TaskDto>();

  private readonly app = inject(AppStore);
  private readonly requests = inject(Requests);
  protected readonly dialogs = inject(Dialogs);

  /** IDs of the repos that have standing instructions. */
  protected readonly instructed = computed(
    () => new Set(this.app.workspace()?.repos.flatMap((repo) => (repo.instructions.trim() ? [repo.id] : []))),
  );

  protected readonly modes: { id: RepoMode; label: string }[] = [
    { id: 'edit', label: 'Edit' },
    { id: 'read', label: 'Read only' },
    { id: 'skip', label: 'Skip' },
  ];

  /** True while "Mark done" waits for its second click. */
  protected readonly confirmingDone = signal(false);

  protected async restartAgent(): Promise<void> {
    await this.requests.run('chatRestart', { taskId: this.task().id }, 'Agent restarted.');
  }

  protected async markDone(): Promise<void> {
    this.confirmingDone.set(false);
    await this.requests.run('markTaskDone', { taskId: this.task().id }, 'Task moved to Done. Nothing was merged.');
  }

  protected setMode(repoId: string, mode: RepoMode): void {
    this.requests.tell(
      'setTaskRepoMode',
      { taskId: this.task().id, repoId, mode },
      'Updated. Restart the agent to apply it.',
    );
  }

  protected openFolder(repoId: string, which: 'worktree' | 'repo'): void {
    this.requests.tell('openFolder', { taskId: this.task().id, repoId, which });
  }

  protected async attachDesign(): Promise<void> {
    const taskId = this.task().id;
    const picked = await this.requests.run('pickFolder', {});
    if (picked)
      await this.requests.run(
        'setDesignDir',
        { taskId, path: picked.path },
        'Design folder attached. Restart the agent to apply it.',
      );
  }

  protected removeDesign(): void {
    this.requests.tell('setDesignDir', { taskId: this.task().id, path: '' }, 'Design folder removed.');
  }
}

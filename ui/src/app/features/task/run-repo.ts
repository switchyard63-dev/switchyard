import { Component, computed, OnChanges, inject, input } from '@angular/core';
import { TaskRepoDto } from '../../core/models/task';
import { Requests } from '../../core/state/requests';
import { RunCommands, RunSettings } from './run-settings';
import { StatusDot } from '../../shared/ui/status-dot';

/** One repo in the Run tab: its commands, and the buttons that start and stop it. */
@Component({
  selector: 'sy-run-repo',
  imports: [StatusDot],
  templateUrl: './run-repo.html',
  styleUrl: './run-repo.css',
})
export class RunRepo implements OnChanges {
  readonly taskId = input.required<string>();
  readonly repo = input.required<TaskRepoDto>();

  protected readonly settings = inject(RunSettings);
  private readonly requests = inject(Requests);

  protected readonly commands = computed(() => this.settings.current(this.repo().repoId));
  protected readonly status = computed(() => {
    const { merged, running, runUrl } = this.repo();
    if (merged) return 'merged';
    if (!running) return 'stopped';
    return runUrl ? 'running on ' + runUrl.replace('http://', '') : 'running';
  });

  /** Asks the plugin, once, when there is nothing to run yet. */
  ngOnChanges(): void {
    if (!this.repo().merged) void this.settings.fillIn(this.taskId(), this.repo().repoId); // shows its own error
  }

  /** The same repo can be on screen in two panes. */
  protected id(field: keyof RunCommands): string {
    return ['run', field, this.taskId(), this.repo().repoId].join('-');
  }

  /** At least three lines, so that the hint can be read, and always one to spare. */
  protected rows(text: string): number {
    return Math.max(3, Math.min(10, text.split('\n').length + 1));
  }

  protected openFolder(): void {
    this.requests.tell('openFolder', { taskId: this.taskId(), repoId: this.repo().repoId, which: 'worktree' });
  }

  protected openUrl(): void {
    this.requests.tell('openRunUrl', { taskId: this.taskId(), repoId: this.repo().repoId });
  }
}

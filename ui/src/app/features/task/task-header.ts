import { Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { TaskDto } from '../../core/models/task';
import { Navigation } from '../../core/state/navigation';
import { Requests } from '../../core/state/requests';
import { TaskStatuses } from '../../core/state/task-statuses';
import { PaneMenu } from './pane-menu';
import { RunSettings } from './run-settings';
import { StatusDot } from '../../shared/ui/status-dot';
import { Badge } from '../../shared/ui/badge';

/** The bar above a Task's chat: what the Task is, how it stands, and what can be done with it as a whole. */
@Component({
  selector: 'sy-task-header',
  imports: [Badge, PaneMenu, StatusDot],
  templateUrl: './task-header.html',
  styleUrl: './task-header.css',
})
export class TaskHeader {
  readonly task = input.required<TaskDto>();
  /** In a split pane there is less room, and the side panel is opened from here. */
  readonly compact = input(false);
  readonly panelOpen = input(false);
  readonly panelToggled = output<void>();
  /** There is nothing to run yet, so the Run tab is wanted. */
  readonly runSetUp = output<void>();

  protected readonly navigation = inject(Navigation);
  protected readonly statuses = inject(TaskStatuses);
  protected readonly runs = inject(RunSettings);
  private readonly requests = inject(Requests);

  protected readonly runRepo = computed(() => this.runs.mainRepo(this.task()));
  protected readonly runHint = computed(() => {
    const repo = this.runRepo();
    if (!repo) return '';
    if (repo.running) return `Stop ${repo.name} and close its terminal tab`;
    const { url } = this.runs.saved(repo.repoId);
    return `Run ${repo.name} in a terminal tab${url ? ` and open ${url} when it is up` : ''}`;
  });

  private readonly taskId = computed(() => this.task().id);
  /** The page to open in Design Mode. While it is empty its box is hidden. */
  protected readonly designUrl = linkedSignal({ source: this.taskId, computation: () => '' });

  protected openInChat(): void {
    this.requests.tell('chatOpen', { taskId: this.task().id, fresh: false });
  }

  protected openInTerminal(): void {
    this.requests.tell('openTask', { taskId: this.task().id, mode: 'auto' });
  }

  protected design(): void {
    const url = this.designUrl();
    if (!url) return this.designUrl.set('http://localhost:4200');
    this.requests.tell('designOpen', { taskId: this.task().id, url });
    this.designUrl.set('');
  }
}

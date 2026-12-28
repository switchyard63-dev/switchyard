import { Component, computed, inject, input, linkedSignal, output, viewChild } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { Bridge } from '../../core/backend/bridge';
import { TaskDto } from '../../core/models/task';
import { lateFailure } from '../../core/state/late-failure';
import { Navigation } from '../../core/state/layout/navigation';
import { Notifications } from '../../core/state/notifications';
import { Requests } from '../../core/state/requests';
import { TaskStatuses } from '../../core/state/tasks/task-statuses';
import { PaneMenu } from './panes/pane-menu';
import { RunSettings } from './panels/run-settings';
import { StatusDot } from '../../shared/ui/status/status-dot';
import { Field, FieldControl } from '../../shared/ui/form/field';
import { Form, SendResult, filledIn, webAddress } from '../../shared/ui/form/form';
import { Badge } from '../../shared/ui/status/badge';

/** Where most dev servers of a front end are. */
const DESIGN_PAGE = 'http://localhost:4200';

/** The bar above a Task's chat: what the Task is, how it stands, and what can be done with it as a whole. */
@Component({
  selector: 'sy-task-header',
  imports: [Badge, Field, FieldControl, Form, FormField, PaneMenu, StatusDot],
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
  private readonly bridge = inject(Bridge);
  private readonly notifications = inject(Notifications);
  private readonly failed = lateFailure();

  protected readonly runRepo = computed(() => this.runs.mainRepo(this.task()));
  protected readonly runHint = computed(() => {
    const repo = this.runRepo();
    if (!repo) return '';
    if (repo.running) return `Stop ${repo.name} and close its terminal tab`;
    const { url } = this.runs.saved(repo.repoId);
    return `Run ${repo.name} in a terminal tab${url ? ` and open ${url} when it is up` : ''}`;
  });

  private readonly taskId = computed(() => this.task().id);
  /** Whether the address of the page to open in Design Mode is asked for. */
  protected readonly designing = linkedSignal({ source: this.taskId, computation: () => false });
  protected readonly page = form(
    linkedSignal({ source: this.taskId, computation: () => ({ url: DESIGN_PAGE }) }),
    (path) => {
      filledIn(path.url, 'Enter the address of the page to open.');
      webAddress(path.url);
    },
  );
  private readonly pageForm = viewChild(Form);

  protected openInChat(): void {
    this.requests.tell('chatOpen', { taskId: this.task().id, fresh: false });
  }

  protected openInTerminal(): void {
    this.requests.tell('openTask', { taskId: this.task().id, mode: 'auto' });
  }

  /** Asks for the address first, then opens it. */
  protected design(): void {
    if (this.designing()) return this.pageForm()?.submit();
    this.page().value.set({ url: DESIGN_PAGE });
    this.designing.set(true);
  }

  protected readonly openPage = async (): Promise<SendResult> => {
    const taskId = this.taskId();
    try {
      await this.bridge.call('designOpen', { taskId, url: this.page.url().value().trim() });
      if (this.taskId() === taskId) this.designing.set(false);
    } catch (error) {
      if (this.taskId() === taskId) return this.failed(error, this.page.url);
      this.notifications.error((error as Error).message);
    }
  };
}

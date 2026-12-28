import { Component, inject, input } from '@angular/core';
import { Navigation } from '../../core/state/layout/navigation';
import { TaskStatuses } from '../../core/state/tasks/task-statuses';
import { DurationPipe, ElapsedPipe } from '../../shared/format/duration';
import { MoneyPipe } from '../../shared/format/money';
import { StatusColourPipe } from '../../shared/format/status-colour';
import { TokensPipe } from '../../shared/format/tokens';
import { TaskUsage } from './project-figures';
import { StatusDot } from '../../shared/ui/status/status-dot';

/** Every Task of the Workspace with what it used. A row opens its Task. */
@Component({
  selector: 'sy-task-table',
  imports: [DurationPipe, ElapsedPipe, MoneyPipe, StatusColourPipe, StatusDot, TokensPipe],
  templateUrl: './task-table.html',
  styleUrls: ['./table.css', './task-table.css'],
})
export class TaskTable {
  readonly rows = input.required<readonly TaskUsage[]>();
  /** For the ages of Tasks that are not finished. */
  readonly now = input.required<number>();

  protected readonly navigation = inject(Navigation);
  protected readonly statuses = inject(TaskStatuses);
}

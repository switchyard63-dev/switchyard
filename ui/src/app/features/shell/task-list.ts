import { Component, inject } from '@angular/core';
import { AppStore } from '../../core/state/app-store';
import { TaskRepoDto } from '../../core/models/task';
import { Clock } from '../../core/state/clock';
import { DraggableTask } from '../../core/state/tasks/draggable-task';
import { Navigation } from '../../core/state/layout/navigation';
import { TaskGroups } from '../../core/state/tasks/task-groups';
import { TaskStatuses } from '../../core/state/tasks/task-statuses';
import { RelativeTimePipe } from '../../shared/format/relative-time';
import { StatusDot } from '../../shared/ui/status/status-dot';
import { Badge } from '../../shared/ui/status/badge';
import { Empty } from '../../shared/ui/empty';

/** The Tasks of the Workspace in the sidebar, by how they stand with the person. A row opens its Task, and can be dragged to a pane. */
@Component({
  selector: 'sy-task-list',
  imports: [Badge, DraggableTask, Empty, RelativeTimePipe, StatusDot],
  templateUrl: './task-list.html',
  styleUrl: './task-list.css',
})
export class TaskList {
  protected readonly app = inject(AppStore);
  protected readonly groups = inject(TaskGroups);
  protected readonly statuses = inject(TaskStatuses);
  protected readonly navigation = inject(Navigation);
  protected readonly now = inject(Clock).forAges(() => this.app.tasks().length > 0);

  protected changesIn({ merged, changed }: TaskRepoDto): string {
    if (merged) return 'merged';
    if (!changed) return 'clean';
    return changed + (changed === 1 ? ' file' : ' files');
  }
}

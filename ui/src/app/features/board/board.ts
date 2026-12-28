import { Component, inject } from '@angular/core';
import { AppStore } from '../../core/state/app-store';
import { Navigation } from '../../core/state/layout/navigation';
import { TaskGroups } from '../../core/state/tasks/task-groups';
import { Page } from '../../shared/ui/page';
import { Chip } from '../../shared/ui/status/chip';

/** Every Task of the Workspace as a card, in a column for each way it can stand with the person. */
@Component({
  selector: 'sy-board',
  imports: [Chip, Page],
  templateUrl: './board.html',
  styleUrl: './board.css',
})
export class Board {
  protected readonly app = inject(AppStore);
  protected readonly groups = inject(TaskGroups);
  protected readonly navigation = inject(Navigation);
}

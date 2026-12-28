import { Service, computed, inject, signal } from '@angular/core';
import { TaskDto } from '../../models/task';
import { TaskStatuses } from './task-statuses';

export interface TaskGroup {
  name: string;
  tasks: readonly TaskDto[];
}

/** The Tasks that match the search, by how they stand with the person. The Task list and the board show the same groups. */
@Service()
export class TaskGroups {
  private readonly statuses = inject(TaskStatuses);

  private readonly wanted = signal('');
  /** What is typed in the search box. */
  readonly query = this.wanted.asReadonly();

  readonly groups = computed<readonly TaskGroup[]>(() => {
    const query = this.query().trim().toLowerCase();
    const matching = (tasks: readonly TaskDto[]) =>
      tasks.filter((task) => `${task.ticket} ${task.title} ${task.branch}`.toLowerCase().includes(query));
    return [
      { name: 'Needs you', tasks: matching(this.statuses.needsYou()) },
      { name: 'Ready for you', tasks: matching(this.statuses.ready()) },
      { name: 'In progress', tasks: matching(this.statuses.inProgress()) },
      { name: 'Done', tasks: matching(this.statuses.done()) },
    ];
  });

  search(text: string): void {
    this.wanted.set(text);
  }
}

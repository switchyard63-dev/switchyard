import { Component, computed, inject, input, signal } from '@angular/core';
import { RepoChangesDto } from '../../core/models/changes';
import { TaskDto, TaskRepoDto } from '../../core/models/task';
import { Requests } from '../../core/state/requests';
import { totals } from '../changes/change-groups';
import { Changes } from '../changes/changes';
import { ReviewActions } from './review-actions';
import { repoState } from './review-state';
import { StatePill } from './state-pill';

/** One repo of a Task on the Reviews page: what it would send for review, and how its merge request stands. */
@Component({
  selector: 'sy-repo-review',
  imports: [Changes, StatePill],
  templateUrl: './repo-review.html',
  styleUrl: './repo-review.css',
})
export class RepoReview {
  readonly task = input.required<TaskDto>();
  readonly repo = input.required<TaskRepoDto>();
  /** Undefined until they have arrived. */
  readonly changes = input.required<RepoChangesDto | undefined>();

  protected readonly requests = inject(Requests);
  protected readonly actions = inject(ReviewActions);

  protected readonly state = computed(() => repoState(this.repo()));
  protected readonly note = computed(() => this.actions.note(this.repo().repoId));
  /** As the list the Changes component takes, or null when there is nothing for it to show. */
  protected readonly changed = computed(() => {
    const changes = this.changes();
    return changes?.files.length ? [changes] : null;
  });
  protected readonly summary = computed(() => {
    const { count, added, removed } = totals(this.changes()?.files ?? []);
    if (count) return `${count} ${count === 1 ? 'file' : 'files'} · +${added} −${removed}`;
    return this.repo().merged ? '' : 'no file changes';
  });
  protected readonly repoName = (): string => this.repo().name;

  /** Whether the first of the two presses on "Mark merged" has been made. Leaving the button takes it back. */
  protected readonly sure = signal(false);

  protected markMerged(): void {
    if (!this.sure()) return this.sure.set(true);
    this.sure.set(false);
    this.requests.tell('reviewMarkMerged', { taskId: this.task().id, repoId: this.repo().repoId });
  }

  protected openDiff(path: string): void {
    this.requests.tell('openDiff', { taskId: this.task().id, repoId: this.repo().repoId, path });
  }
}

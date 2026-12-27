import { Component, computed, inject, input } from '@angular/core';
import { TaskDto } from '../../core/models/task';
import { ChangeCounts } from '../changes/change-counts';
import { statusCounts, totals } from '../changes/change-groups';
import { RepoReview } from './repo-review';
import { ReviewActions } from './review-actions';
import { ReviewChanges } from './review-changes';
import { allMerged, anyPushed, taskState } from './review-state';
import { StatePill } from './state-pill';

/** One Task on the Reviews page: its repos, and the push that sends them all for review. */
@Component({
  selector: 'sy-task-review',
  imports: [ChangeCounts, RepoReview, StatePill],
  providers: [ReviewActions],
  templateUrl: './task-review.html',
  styleUrl: './task-review.css',
})
export class TaskReview {
  readonly task = input.required<TaskDto>();
  /** Whether this is the Task that is open. */
  readonly current = input(false);

  protected readonly actions = inject(ReviewActions);
  private readonly reviewChanges = inject(ReviewChanges);

  protected readonly state = computed(() => taskState(this.task()));
  protected readonly canCheck = computed(() => anyPushed(this.task()));
  protected readonly canPush = computed(() => !allMerged(this.task()));

  private readonly changes = computed(() => this.reviewChanges.of(this.task().id));
  protected readonly repos = computed(() =>
    this.task().repos.map((repo) => ({ repo, changes: this.changes().find((c) => c.repoId === repo.repoId) })),
  );
  /** Everything the Task has changed, across all of its repos. Null while nothing has changed. */
  protected readonly total = computed(() => {
    const changed = this.changes().filter((c) => c.files.length);
    const files = changed.flatMap((c) => c.files);
    return files.length ? { ...totals(files), repos: changed.length, counts: statusCounts(files) } : null;
  });
}

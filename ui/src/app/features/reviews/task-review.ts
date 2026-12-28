import { Component, DestroyRef, computed, inject, input, linkedSignal } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { RepoChangesDto } from '../../core/models/changes';
import { TaskDto } from '../../core/models/task';
import { lateFailure } from '../../core/state/late-failure';
import { Requests } from '../../core/state/requests';
import { TaskNews } from '../../core/state/tasks/task-news';
import { taskResource } from '../../core/state/tasks/task-resource';
import { Field, FieldControl, FormProblems } from '../../shared/ui/form/field';
import { Form, SendResult, filledIn } from '../../shared/ui/form/form';
import { NotLoaded } from '../../shared/ui/not-loaded';
import { ChangeCounts } from '../changes/change-counts';
import { statusCounts, totals } from '../changes/change-groups';
import { RepoReview } from './repo-review';
import { PushForReview, ReviewActions } from './review-actions';
import { allMerged, anyPushed, taskState } from './review-state';
import { StatePill } from './state-pill';

/** One Task on the Reviews page: its repos, and the push that sends them all for review. */
@Component({
  selector: 'sy-task-review',
  imports: [ChangeCounts, Field, FieldControl, Form, FormField, FormProblems, NotLoaded, RepoReview, StatePill],
  providers: [ReviewActions],
  templateUrl: './task-review.html',
  styleUrl: './task-review.css',
})
export class TaskReview {
  readonly task = input.required<TaskDto>();
  /** Whether this is the Task that is open. */
  readonly current = input(false);

  protected readonly actions = inject(ReviewActions);
  private readonly failed = lateFailure();

  private readonly name = computed(() => `${this.task().ticket} ${this.task().title}`.trim());
  protected readonly review = form(
    linkedSignal<string, PushForReview>({
      source: this.name,
      // The message follows the name of the Task until it is changed.
      computation: (message, before) =>
        before && before.value.message !== before.source
          ? before.value
          : { message, squash: before?.value.squash ?? false },
    }),
    (path) => filledIn(path.message, 'Write a commit message.'),
  );

  protected readonly state = computed(() => taskState(this.task()));
  protected readonly canCheck = computed(() => anyPushed(this.task()));
  protected readonly canPush = computed(() => !allMerged(this.task()));
  protected readonly pushLabel = computed(() => {
    if (this.actions.busy()) return 'Working…';
    return this.canCheck() ? 'Push again' : 'Push for review';
  });

  private readonly refreshes = inject(Requests).repeating();
  private readonly taskId = computed(() => this.task().id);
  protected readonly loaded = taskResource<RepoChangesDto[]>({
    id: this.taskId,
    empty: [],
    load: (taskId) => this.refreshes.run('getChanges', { taskId }),
  });
  private readonly changes = this.loaded.value;
  protected readonly repos = computed(() =>
    this.task().repos.map((repo) => ({
      repo,
      changes: this.changes().find((change) => change.repoId === repo.repoId),
    })),
  );
  /** Everything the Task has changed, across all of its repos. Null while nothing has changed. */
  protected readonly total = computed(() => {
    const changed = this.changes().filter((change) => change.files.length);
    const files = changed.flatMap((change) => change.files);
    return files.length ? { ...totals(files), repos: changed.length, counts: statusCounts(files) } : null;
  });

  protected readonly push = async (): Promise<SendResult> => {
    try {
      await this.actions.push(this.taskId(), this.review().value());
    } catch (error) {
      return this.failed(error);
    }
  };

  constructor() {
    inject(DestroyRef).onDestroy(
      inject(TaskNews).on('files', (taskId) => {
        if (taskId === this.taskId()) this.loaded.refresh();
      }),
    );
  }
}

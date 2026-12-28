import { Component, computed, inject } from '@angular/core';
import { AppStore } from '../../core/state/app-store';
import { LayoutStore } from '../../core/state/layout/layout-store';
import { TaskReview } from './task-review';
import { Empty } from '../../shared/ui/empty';
import { Page } from '../../shared/ui/page';
import { Chip } from '../../shared/ui/status/chip';

/**
 * Reviews: every Task that is not finished, with what each repo would send for review. Push sends the Task's branch (named after its title)
 * to origin and GitLab opens the merge request; Switchyard never merges into the base branch itself.
 */
@Component({
  selector: 'sy-reviews',
  imports: [Chip, Empty, Page, TaskReview],
  templateUrl: './reviews.html',
  styleUrl: './reviews.css',
})
export class Reviews {
  protected readonly app = inject(AppStore);
  protected readonly layout = inject(LayoutStore);

  /** The Task that is open comes first. */
  protected readonly tasks = computed(() =>
    this.app
      .tasks()
      .filter((task) => task.repos.length && task.status !== 'DONE')
      .sort((a, b) => Number(b.id === this.layout.focused()) - Number(a.id === this.layout.focused())),
  );
}

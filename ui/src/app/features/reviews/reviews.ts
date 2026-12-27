import { Component, computed, effect, inject } from '@angular/core';
import { AppStore } from '../../core/state/app-store';
import { LayoutStore } from '../../core/state/layout-store';
import { ReviewChanges } from './review-changes';
import { TaskReview } from './task-review';
import { Empty } from '../../shared/ui/empty';
import { Page } from '../../shared/ui/page';
import { Chip } from '../../shared/ui/chip';

/**
 * Reviews: every Task that is not finished, with what each repo would send for review. Push sends the Task's branch (named after its title)
 * to origin and GitLab opens the merge request; Switchyard never merges into the base branch itself.
 */
@Component({
  selector: 'sy-reviews',
  imports: [Chip, Empty, Page, TaskReview],
  providers: [ReviewChanges],
  template: `
    <sy-page wide heading="Reviews · {{ app.workspace()?.name ?? 'Project' }}">
      <sy-chip>{{ tasks().length }} open</sy-chip>

      <div class="mu intro">
        Push sends each repo's branch to origin and GitLab creates the merge request. You confirm and merge it in
        GitLab; this page never merges into develop.
      </div>
      @for (t of tasks(); track t.id) {
        <sy-task-review [task]="t" [current]="t.id === layout.focused()" />
      } @empty {
        <sy-empty>No open tasks to review.</sy-empty>
      }
    </sy-page>
  `,
  styles: `
    :host {
      display: flex;
      flex: 1;
      min-width: 0;
      min-height: 0;
    }
    .intro {
      margin-bottom: 12px;
    }
  `,
})
export class Reviews {
  protected readonly app = inject(AppStore);
  protected readonly layout = inject(LayoutStore);
  private readonly changes = inject(ReviewChanges);

  /** The Task that is open comes first. */
  protected readonly tasks = computed(() =>
    this.app
      .tasks()
      .filter((t) => t.repos.length && t.status !== 'DONE')
      .sort((a, b) => Number(b.id === this.layout.focused()) - Number(a.id === this.layout.focused())),
  );
  /** What each task's repos looked like, so a state push that moved nothing here can be told from one that did. */
  private readonly countKeys = computed(
    () =>
      new Map(
        this.tasks().map((t) => [
          t.id,
          t.repos.map((r) => `${r.repoId}:${r.changed}/${r.ahead}/${r.pushed}/${r.merged}`).join(),
        ]),
      ),
  );
  private readonly loadedKeys = new Map<string, string>();

  constructor() {
    // Files change as the agent works, and state is pushed several times a second; ask again only for a task that is new or whose counts moved.
    effect(() => {
      for (const [id, key] of this.countKeys())
        if (this.loadedKeys.get(id) !== key) {
          this.loadedKeys.set(id, key);
          void this.changes.load(id); // shows its own error
        }
    });
  }
}

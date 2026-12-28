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
  template: `
    <sy-page wide heading="{{ app.workspace()?.name ?? 'Switchyard' }}">
      @for (r of app.workspace()?.repos ?? []; track r.id) {
        <sy-chip>{{ r.name }} · {{ r.defaultBranch }}</sy-chip>
      }

      <div class="cols">
        @for (g of groups.groups(); track g.name) {
          <section class="col">
            <h2>{{ g.name }} · {{ g.tasks.length }}</h2>
            <ul [attr.aria-label]="g.name">
              @for (t of g.tasks; track t.id) {
                <li class="kc">
                  <button class="t cover" (click)="navigation.openTask(t.id)">{{ t.ticket }} {{ t.title }}</button>
                  <div class="m">
                    <sy-chip>{{ t.branch }}</sy-chip>
                    @for (r of t.repos; track r.repoId) {
                      <sy-chip>{{ r.name }}{{ r.changed ? ' +' + r.changed : '' }}</sy-chip>
                    }
                  </div>
                </li>
              }
            </ul>
          </section>
        }
      </div>
    </sy-page>
  `,
  styleUrl: './board.css',
})
export class Board {
  protected readonly app = inject(AppStore);
  protected readonly groups = inject(TaskGroups);
  protected readonly navigation = inject(Navigation);
}

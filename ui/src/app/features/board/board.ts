import { Component, inject } from '@angular/core';
import { AppStore } from '../../core/state/app-store';
import { Navigation } from '../../core/state/navigation';
import { TaskGroups } from '../../core/state/task-groups';

/** Every Task of the Workspace as a card, in a column for each way it can stand with the person. */
@Component({
  selector: 'sy-board',
  template: `
    <div class="page">
      <div class="pg wide">
        <div class="pgh">
          <h1>{{ app.workspace()?.name ?? 'Switchyard' }}</h1>
          @for (r of app.workspace()?.repos ?? []; track r.id) {
            <span class="chip">{{ r.name }} · {{ r.defaultBranch }}</span>
          }
        </div>
        <div class="cols">
          @for (g of groups.groups(); track g.name) {
            <section class="col">
              <h2>{{ g.name }} · {{ g.tasks.length }}</h2>
              <ul [attr.aria-label]="g.name">
                @for (t of g.tasks; track t.id) {
                  <li class="kc">
                    <button class="t cover" (click)="navigation.openTask(t.id)">{{ t.ticket }} {{ t.title }}</button>
                    <div class="m">
                      <span class="chip">{{ t.branch }}</span>
                      @for (r of t.repos; track r.repoId) {
                        <span class="chip">{{ r.name }}{{ r.changed ? ' +' + r.changed : '' }}</span>
                      }
                    </div>
                  </li>
                }
              </ul>
            </section>
          }
        </div>
      </div>
    </div>
  `,
  styleUrl: './board.css',
})
export class Board {
  protected readonly app = inject(AppStore);
  protected readonly groups = inject(TaskGroups);
  protected readonly navigation = inject(Navigation);
}

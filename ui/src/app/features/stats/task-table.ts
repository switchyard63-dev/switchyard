import { Component, inject, input } from '@angular/core';
import { Navigation } from '../../core/state/layout/navigation';
import { TaskStatuses } from '../../core/state/tasks/task-statuses';
import { DurationPipe, ElapsedPipe } from '../../shared/format/duration';
import { MoneyPipe } from '../../shared/format/money';
import { StatusColourPipe } from '../../shared/format/status-colour';
import { TokensPipe } from '../../shared/format/tokens';
import { TaskUsage } from './project-figures';
import { StatusDot } from '../../shared/ui/status/status-dot';

/** Every Task of the Workspace with what it used. A row opens its Task. */
@Component({
  selector: 'sy-task-table',
  imports: [DurationPipe, ElapsedPipe, MoneyPipe, StatusColourPipe, StatusDot, TokensPipe],
  template: `
    <table aria-label="Tasks">
      <thead>
        <tr>
          <th scope="col">Task</th>
          <th scope="col">Status</th>
          <th scope="col">Agent</th>
          <th scope="col">Age</th>
          <th scope="col">Working</th>
          <th scope="col">Turns</th>
          <th scope="col">Tokens</th>
          <th scope="col">Cost</th>
        </tr>
      </thead>
      <tbody>
        @for (r of rows(); track r.task.id) {
          @let t = r.task;
          @let u = r.usage;
          <tr class="opens">
            <th scope="row">
              <button class="cover" (click)="navigation.openTask(t.id)">
                <b>{{ t.ticket }}</b>&ngsp;<span>{{ t.title }}</span>
              </button>
            </th>
            <td>
              <sy-dot class="dot" [style.background]="statuses.dot(t) | statusColour" />
              {{ statuses.label(t) }}
            </td>
            <td>{{ t.agentLabel.replace(' CLI', '') }}</td>
            <td>{{ t.createdAt | elapsed: t.doneAt || now() }}</td>
            <td>{{ u?.workingMs ? (u!.workingMs | duration) : '–' }}</td>
            <td>{{ u?.turns || '–' }}</td>
            <td>{{ u?.totalTokens ? (u!.totalTokens | tokens) : '–' }}</td>
            <td>{{ u?.cost !== undefined ? (u!.cost! | money) : '–' }}</td>
          </tr>
        } @empty {
          <tr>
            <td colspan="8">No tasks in this workspace yet.</td>
          </tr>
        }
      </tbody>
    </table>
  `,
  styleUrl: './table.css',
  styles: `
    th:first-child {
      width: 30%;
    }
    .opens {
      position: relative;
    }
    .opens:hover {
      background: var(--mut);
    }
    .cover {
      max-width: 100%;
    }
    .cover span {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .dot {
      display: inline-block;
      margin-right: 4px;
    }
  `,
})
export class TaskTable {
  readonly rows = input.required<readonly TaskUsage[]>();
  /** For the ages of Tasks that are not finished. */
  readonly now = input.required<number>();

  protected readonly navigation = inject(Navigation);
  protected readonly statuses = inject(TaskStatuses);
}

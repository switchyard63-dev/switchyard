import { Component, computed, input } from '@angular/core';
import { DurationPipe } from '../../shared/format/duration';
import { MoneyPipe } from '../../shared/format/money';
import { TokensPipe } from '../../shared/format/tokens';
import { dayOf } from './periods';
import { DayFigures } from './project-figures';

const DAYS_SHOWN = 45;

/** Everything recorded for the last days on which something happened. */
@Component({
  selector: 'sy-day-table',
  imports: [DurationPipe, MoneyPipe, TokensPipe],
  template: `
    <table aria-label="Daily usage">
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">Started</th>
          <th scope="col">Done</th>
          <th scope="col">Tokens</th>
          <th scope="col">Cost</th>
          <th scope="col">Working</th>
          <th scope="col">Turns</th>
          <th scope="col">Tool calls</th>
        </tr>
      </thead>
      <tbody>
        @for (r of rows(); track r.day) {
          <tr>
            <th scope="row">
              <b>{{ r.name }}</b>
            </th>
            <td>{{ r.started || '–' }}</td>
            <td>{{ r.done || '–' }}</td>
            <td>{{ r.tokens ? (r.tokens | tokens) : '–' }}</td>
            <td>{{ r.cost ? (r.cost | money) : '–' }}</td>
            <td>{{ r.working ? (r.working | duration) : '–' }}</td>
            <td>{{ r.turns || '–' }}</td>
            <td>{{ r.toolCalls || '–' }}</td>
          </tr>
        } @empty {
          <tr>
            <td colspan="8">
              No activity recorded yet. Per-day usage starts counting from this version, across all your projects.
            </td>
          </tr>
        }
      </tbody>
    </table>
  `,
  styleUrl: './table.css',
  styles: `
    th:first-child {
      width: 16%;
    }
  `,
})
export class DayTable {
  readonly days = input.required<readonly DayFigures[]>();

  protected readonly rows = computed(() =>
    this.days()
      .slice(0, DAYS_SHOWN)
      .map((day) => ({
        ...day,
        name: dayOf(day.day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }),
      })),
  );
}

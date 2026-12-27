import { Component, input } from '@angular/core';
import { DurationPipe } from '../../shared/format/duration';
import { MoneyPipe } from '../../shared/format/money';
import { TokensPipe } from '../../shared/format/tokens';
import { UsageGroup } from './project-figures';

/** What each agent, or each model, has used. */
@Component({
  selector: 'sy-usage-table',
  imports: [DurationPipe, MoneyPipe, TokensPipe],
  template: `
    <table [attr.aria-label]="'By ' + what().toLowerCase()">
      <thead>
        <tr>
          <th scope="col">{{ what() }}</th>
          <th scope="col">Tasks</th>
          <th scope="col">Working</th>
          <th scope="col">Tokens</th>
          <th scope="col">Cost</th>
        </tr>
      </thead>
      <tbody>
        @for (g of groups(); track g.name) {
          <tr>
            <th scope="row">{{ g.name }}</th>
            <td>{{ g.tasks }}</td>
            <td>{{ g.working ? (g.working | duration) : '–' }}</td>
            <td>{{ g.tokens ? (g.tokens | tokens) : '–' }}</td>
            <td>{{ g.cost !== null ? (g.cost | money) : '–' }}</td>
          </tr>
        }
      </tbody>
    </table>
  `,
  styles: `
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    th,
    td {
      padding: 4px 0 4px 8px;
      border-bottom: 1px solid var(--bd);
      text-align: right;
      font-weight: 400;
    }
    th:first-child {
      padding-left: 0;
      text-align: left;
    }
    thead th {
      color: var(--mfg);
      font-size: 11px;
    }
  `,
})
export class UsageTable {
  /** What the rows are, as the heading of the first column. */
  readonly what = input.required<string>();
  readonly groups = input.required<readonly UsageGroup[]>();
}

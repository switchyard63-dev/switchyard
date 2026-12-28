import { Component, input } from '@angular/core';
import { DurationPipe } from '../../shared/format/duration';
import { MoneyPipe } from '../../shared/format/money';
import { TokensPipe } from '../../shared/format/tokens';
import { UsageGroup } from './project-figures';

/** What each agent, or each model, has used. */
@Component({
  selector: 'sy-usage-table',
  imports: [DurationPipe, MoneyPipe, TokensPipe],
  templateUrl: './usage-table.html',
  styleUrl: './usage-table.css',
})
export class UsageTable {
  /** What the rows are, as the heading of the first column. */
  readonly what = input.required<string>();
  readonly groups = input.required<readonly UsageGroup[]>();
}

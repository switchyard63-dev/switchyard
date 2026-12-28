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
  templateUrl: './day-table.html',
  styleUrls: ['./table.css', './day-table.css'],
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

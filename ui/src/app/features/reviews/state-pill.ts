import { Component, input } from '@angular/core';
import { RepoState } from './review-state';

/** How a Task or one of its repos stands, as a small label. */
@Component({
  selector: 'sy-state-pill',
  host: {
    '[class.merged]': "state() === 'Merged'",
    '[class.in-review]': "state() === 'In review' || state() === 'Pushed'",
  },
  templateUrl: './state-pill.html',
  styleUrl: './state-pill.css',
})
export class StatePill {
  readonly state = input.required<RepoState | 'In review'>();
}

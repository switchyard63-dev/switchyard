import { Component, input } from '@angular/core';
import { RepoState } from './review-state';

/** How a Task or one of its repos stands, as a small label. */
@Component({
  selector: 'sy-state-pill',
  host: {
    '[class.merged]': "state() === 'Merged'",
    '[class.in-review]': "state() === 'In review' || state() === 'Pushed'",
  },
  template: `{{ state() }}`,
  styles: `
    :host {
      flex: none;
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--review-open);
    }
    :host(.merged) {
      background: var(--review-merged);
    }
    :host(.in-review) {
      background: var(--review-sent);
    }
  `,
})
export class StatePill {
  readonly state = input.required<RepoState | 'In review'>();
}

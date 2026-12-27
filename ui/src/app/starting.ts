import { Component, inject } from '@angular/core';
import { Store } from './store';

/** Shown in place of the whole app until the first state arrives, so an app that knows nothing yet never looks like one with no Tasks. */
@Component({
  selector: 'sy-starting',
  template: `
    <main class="noide">
      @if (store.loadError(); as why) {
        <div role="alert">
          <h1>Could not load your Tasks</h1>
          <p class="mu">{{ why }}</p>
        </div>
        <button class="pri" (click)="store.load()">Retry</button>
      } @else {
        <p class="mu" role="status">Loading…</p>
      }
    </main>
  `,
})
export class Starting {
  readonly store = inject(Store);
}

import { Component, inject } from '@angular/core';
import { AppStore } from '../../core/state/app-store';

/** Shown in place of the whole app until the first state arrives, so an app that knows nothing yet never looks like one with no Tasks. */
@Component({
  selector: 'sy-starting',
  template: `
    <main class="noide">
      @if (app.loadError(); as why) {
        <div role="alert">
          <h1>Could not load your Tasks</h1>
          <p class="mu">{{ why }}</p>
        </div>
        <button class="pri" (click)="app.load()">Retry</button>
      } @else {
        <p class="mu" role="status">Loading…</p>
      }
    </main>
  `,
  styleUrl: './startup.css',
})
export class Starting {
  protected readonly app = inject(AppStore);
}

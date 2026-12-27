import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Bridge } from './bridge';

/** Shown in place of the whole app while there is no IDE to talk to. */
@Component({
  selector: 'sy-unreachable',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="noide">
      <div role="alert">
        <h1>Can't reach the IDE</h1>
        <p class="mu">
          Switchyard runs inside the IDE and could not connect to it. If the IDE connects later, this page carries on by
          itself.
        </p>
      </div>
      <button class="pri" (click)="bridge.retry()">Retry</button>
    </main>
  `,
})
export class Unreachable {
  readonly bridge = inject(Bridge);
}

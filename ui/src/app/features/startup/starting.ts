import { Component, inject } from '@angular/core';
import { AppStore } from '../../core/state/app-store';

/** Shown in place of the whole app until the first state arrives, so an app that knows nothing yet never looks like one with no Tasks. */
@Component({
  selector: 'sy-starting',
  templateUrl: './starting.html',
  styleUrl: './startup.css',
})
export class Starting {
  protected readonly app = inject(AppStore);
}

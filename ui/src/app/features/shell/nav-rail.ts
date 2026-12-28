import { Component, inject } from '@angular/core';
import { Dialogs } from '../../core/state/layout/dialogs';
import { Navigation, Page } from '../../core/state/layout/navigation';

/** The buttons down the left edge: one for each page, and Settings. */
@Component({
  selector: 'sy-nav-rail',
  templateUrl: './nav-rail.html',
  styleUrl: './nav-rail.css',
})
export class NavRail {
  protected readonly navigation = inject(Navigation);
  protected readonly dialogs = inject(Dialogs);

  protected current(page: Page): 'page' | null {
    return this.navigation.page() === page ? 'page' : null;
  }
}

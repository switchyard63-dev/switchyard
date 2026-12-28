import { Component } from '@angular/core';

/** A count or a word that belongs to the name beside it. */
@Component({
  selector: 'sy-badge',
  template: '<ng-content />',
  styles: `
    :host {
      border: 1px solid var(--badge-bd);
      border-radius: 99px;
      padding: 0 7px;
      font-family: var(--sans);
      font-size: 10.5px;
      color: var(--badge-fg);
      background: var(--badge-bg);
    }
  `,
})
export class Badge {}

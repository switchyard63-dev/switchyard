import { Component } from '@angular/core';

/** Says that there is nothing to show, where something could have been. */
@Component({
  selector: 'sy-empty',
  template: '<ng-content />',
  styles: `
    :host {
      display: block;
      color: var(--mfg);
      padding: 14px 4px;
    }
  `,
})
export class Empty {}

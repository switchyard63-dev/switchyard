import { Component } from '@angular/core';

/** A small fact in a frame, such as a branch or a count. */
@Component({
  selector: 'sy-chip',
  template: '<ng-content />',
  styles: `
    :host {
      display: inline-flex;
      gap: 5px;
      align-items: center;
      border: 1px solid var(--bd);
      border-radius: 5px;
      padding: 0 6px;
      font-family: var(--mono);
      font-size: 11px;
      color: var(--mfg);
    }
  `,
})
export class Chip {}

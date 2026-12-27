import { Component } from '@angular/core';

/** Where a dragged Task would land. The owner says how much of the space around it that is. */
@Component({
  selector: 'sy-drop-preview',
  host: { class: 'snapprev' },
  template: '',
  styles: `
    :host {
      position: absolute;
      z-index: 25;
      border: 2px solid var(--fg);
      background: var(--drop-bg);
      border-radius: 8px;
      pointer-events: none;
      transition: all 0.08s;
    }
  `,
})
export class DropPreview {}

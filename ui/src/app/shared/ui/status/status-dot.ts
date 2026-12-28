import { Component, input } from '@angular/core';

/** How a Task stands, as a dot. Whoever shows it gives the words for it too. Without a status the owner sets the colour. */
@Component({
  selector: 'sy-dot',
  host: { '[class]': 'status()' },
  template: '',
  styles: `
    :host {
      display: block;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--status-stopped);
    }
    :host(.WORKING) {
      border: 1.6px solid var(--mfg);
      border-top-color: var(--fg);
      background: transparent;
      width: 11px;
      height: 11px;
      animation: spin 1s linear infinite;
    }
    :host(.WAITING) {
      background: var(--status-waiting);
    }
    :host(.READY) {
      background: var(--status-ready);
    }
    :host(.DONE) {
      background: var(--status-done);
    }
    :host(.ERROR) {
      background: var(--status-error);
    }
    :host(.IDLE) {
      background: var(--status-idle);
    }
  `,
})
export class StatusDot {
  readonly status = input('');
}

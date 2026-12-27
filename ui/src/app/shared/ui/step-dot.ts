import { Component, input } from '@angular/core';

/** How one step of an agent went, as a dot. It turns while the step is going on. */
@Component({
  selector: 'sy-step-dot',
  host: { '[class]': 'status()' },
  template: '',
  styles: `
    :host {
      flex: none;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--ok);
    }
    :host(.in_progress),
    :host(.pending) {
      background: transparent;
      border: 1.5px solid var(--mfg);
      border-top-color: var(--fg);
      width: 10px;
      height: 10px;
      animation: spin 1s linear infinite;
    }
    :host(.failed) {
      background: var(--er);
    }
  `,
})
export class StepDot {
  readonly status = input.required<string>();
}

import { Component } from '@angular/core';

/** Turns while something is going on. The words beside it say what. */
@Component({
  selector: 'sy-spinner',
  template: '',
  styles: `
    :host {
      width: 11px;
      height: 11px;
      border-radius: 50%;
      border: 1.6px solid var(--mfg);
      border-top-color: var(--fg);
      animation: spin 1s linear infinite;
    }
  `,
})
export class Spinner {}

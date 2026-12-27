import { Component, input } from '@angular/core';

/** Code, or what a command printed, as it is. */
@Component({
  selector: 'sy-code-block',
  template: '<pre>{{ text() }}</pre>',
  styles: `
    :host {
      display: block;
    }
    pre {
      margin: 4px 0 8px;
      background: var(--code-bg);
      border-radius: 8px;
      padding: 9px 11px;
      font-family: var(--mono);
      font-size: 11.5px;
      white-space: pre;
      max-height: 280px;
    }
  `,
})
export class CodeBlock {
  readonly text = input.required<string>();
}

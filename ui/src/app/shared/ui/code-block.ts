import { Component, input } from '@angular/core';

/** Code, or what a command printed, as it is. */
@Component({
  selector: 'sy-code-block',
  templateUrl: './code-block.html',
  styleUrl: './code-block.css',
})
export class CodeBlock {
  readonly text = input.required<string>();
}

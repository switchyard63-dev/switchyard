import { Component, booleanAttribute, input } from '@angular/core';

/** The frame of a whole page: its heading, the chips beside that, and what it shows, which scrolls. */
@Component({
  selector: 'sy-page',
  templateUrl: './page.html',
  styleUrl: './page.css',
})
export class Page {
  readonly heading = input.required<string>();
  /** Uses all the width there is, for what is laid out in columns. */
  readonly wide = input(false, { transform: booleanAttribute });
}

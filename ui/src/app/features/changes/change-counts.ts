import { Component, input } from '@angular/core';
import { StatusCount, statusName } from './change-groups';

/** How many files were added, modified and so on: in words ("3 added"), or `short` for beside a folder's name ("A3"). */
@Component({
  selector: 'sy-change-counts',
  host: { '[class.short]': 'short()' },
  template: `
    @for (s of counts(); track s.k) {
      @let words = s.n + ' ' + name(s.k).toLowerCase();
      @if (short()) {
        <span [class]="'L ' + s.k" aria-hidden="true">{{ s.k }}{{ s.n }}</span
        ><span class="sr-only">{{ words }}</span
        >&ngsp;
      } @else {
        <span [class]="'L ' + s.k">{{ words }}</span>&ngsp;
      }
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    :host(.short) {
      gap: 7px;
      font-family: var(--mono);
      font-size: 10.5px;
    }
    .A {
      color: var(--change-added);
    }
    .M {
      color: var(--change-modified);
    }
    .D {
      color: var(--change-deleted);
    }
  `,
})
export class ChangeCounts {
  readonly counts = input.required<readonly StatusCount[]>();
  readonly short = input(false);

  protected readonly name = statusName;
}

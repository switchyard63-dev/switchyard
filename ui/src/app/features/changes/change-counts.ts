import { Component, input } from '@angular/core';
import { StatusCount, statusName } from './change-groups';

/** How many files were added, modified and so on: in words ("3 added"), or `short` for beside a folder's name ("A3"). */
@Component({
  selector: 'sy-change-counts',
  host: { '[class.short]': 'short()' },
  templateUrl: './change-counts.html',
  styleUrl: './change-counts.css',
})
export class ChangeCounts {
  readonly counts = input.required<readonly StatusCount[]>();
  readonly short = input(false);

  protected readonly name = statusName;
}

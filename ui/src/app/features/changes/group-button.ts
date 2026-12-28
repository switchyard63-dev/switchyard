import { Component, inject, input } from '@angular/core';
import { Totals } from './change-groups';
import { ClosedGroups } from './closed-groups';

/** The line above a repo, a group or a folder: opens and closes it, and says how many lines changed in it. Its name goes between the tags. */
@Component({
  selector: 'sy-group-button',
  templateUrl: './group-button.html',
  styleUrl: './group-button.css',
})
export class GroupButton {
  readonly key = input.required<string>();
  readonly totals = input.required<Totals>();
  readonly look = input<'repo' | 'group'>('group');

  protected readonly closed = inject(ClosedGroups);
}

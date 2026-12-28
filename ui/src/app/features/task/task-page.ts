import { Component, inject } from '@angular/core';
import { LayoutStore } from '../../core/state/layout/layout-store';
import { PaneTree } from './panes/pane-tree';

/** The page of the open Tasks: one, or several in panes side by side. */
@Component({
  selector: 'sy-task-page',
  imports: [PaneTree],
  templateUrl: './task-page.html',
  styleUrl: './task-page.css',
})
export class TaskPage {
  protected readonly layout = inject(LayoutStore);
}

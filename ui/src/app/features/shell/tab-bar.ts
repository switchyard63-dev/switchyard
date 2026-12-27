import { Component, ElementRef, Injector, afterNextRender, computed, inject, input, viewChild } from '@angular/core';
import { DraggableTask } from '../../core/state/draggable-task';
import { LayoutStore } from '../../core/state/layout-store';
import { Navigation } from '../../core/state/navigation';
import { TaskDrag } from '../../core/state/task-drag';
import { TaskStatuses } from '../../core/state/task-statuses';
import { TabStrip } from '../../shared/ui/tab-strip';
import { BOARD_TAB, shownTab, taskTab } from './shown-tab';

/** The row of tabs above the page: the board, and each open Task. */
@Component({
  selector: 'sy-tab-bar',
  host: { style: 'flex:none' },
  imports: [DraggableTask, TabStrip],
  templateUrl: './tab-bar.html',
  styleUrl: './tab-bar.css',
})
export class TabBar {
  /** The id of the element that shows the page of the chosen tab. */
  readonly pageId = input.required<string>();

  protected readonly layout = inject(LayoutStore);
  protected readonly navigation = inject(Navigation);
  protected readonly statuses = inject(TaskStatuses);
  protected readonly drag = inject(TaskDrag);
  private readonly injector = inject(Injector);
  private readonly strip = viewChild.required<ElementRef<HTMLElement>>('strip');

  protected readonly boardTab = BOARD_TAB;
  protected readonly taskTab = taskTab;
  protected readonly shown = shownTab();
  /** The one tab the Tab key stops at; the arrow keys reach the rest. */
  protected readonly stop = computed(() => this.shown() ?? BOARD_TAB);
  protected readonly ids = computed(() => [BOARD_TAB, ...this.layout.openTasks().map((t) => taskTab(t.id))].join(' '));

  /** Closing removes the focused button, so focus moves to the tab that takes its place instead of being lost. */
  protected close(id: string): void {
    const at = this.layout.openTasks().findIndex((t) => t.id === id);
    this.navigation.closeTab(id);
    afterNextRender(
      () => {
        const tabs = this.strip().nativeElement.querySelectorAll<HTMLElement>('[role=tab]');
        // Board comes first, so the Task that followed the closed one is now at + 1.
        tabs[Math.min(at + 1, tabs.length - 1)].focus();
      },
      { injector: this.injector },
    );
  }
}

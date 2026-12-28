import { Component, ElementRef, Injector, afterNextRender, computed, inject, input, viewChild } from '@angular/core';
import { DraggableTask } from '../../core/state/tasks/draggable-task';
import { LayoutStore } from '../../core/state/layout/layout-store';
import { Navigation } from '../../core/state/layout/navigation';
import { TaskDrag } from '../../core/state/tasks/task-drag';
import { TaskStatuses } from '../../core/state/tasks/task-statuses';
import { MenuButton, MenuChoice, MenuEntry } from '../../shared/ui/menu/menu-button';
import { TabStrip } from '../../shared/ui/tab-strip';
import { BOARD_TAB, shownTab, taskTab } from './shown-tab';
import { StatusDot } from '../../shared/ui/status/status-dot';

/** The row of tabs above the page: the board, and each open Task. */
@Component({
  selector: 'sy-tab-bar',
  imports: [DraggableTask, MenuButton, StatusDot, TabStrip],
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
  protected readonly ids = computed(() =>
    [BOARD_TAB, ...this.layout.openTasks().map((task) => taskTab(task.id))].join(' '),
  );

  protected moves(at: number): MenuEntry[] {
    return [
      { id: 'left', label: 'Move left', disabled: at === 0 },
      { id: 'right', label: 'Move right', disabled: at === this.layout.openTasks().length - 1 },
    ];
  }

  protected move(id: string, { id: way }: MenuChoice, menu: MenuButton): void {
    this.layout.shiftTab(id, way === 'left' ? -1 : 1);
    // Moving an element takes focus away from it.
    afterNextRender(() => menu.focus(), { injector: this.injector });
  }

  /** Closing removes the focused button, so focus moves to the tab that takes its place instead of being lost. */
  protected close(id: string): void {
    const at = this.layout.openTasks().findIndex((task) => task.id === id);
    this.navigation.closeTab(id);
    afterNextRender(
      () => {
        const tabs = this.strip().nativeElement.querySelectorAll<HTMLElement>('[role=tab]');
        // Board comes first, so the Task that followed the closed one is now at + 1.
        tabs[Math.min(at + 1, tabs.length - 1)]?.focus();
      },
      { injector: this.injector },
    );
  }
}

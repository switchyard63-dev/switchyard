import { Component, computed, inject, input, signal } from '@angular/core';
import { TaskDto } from '../../core/models/task';
import { LayoutStore } from '../../core/state/layout/layout-store';
import { Chat } from '../chat/chat';
import { RunSettings } from './panels/run-settings';
import { SidePanel, SidePanelTab } from './panels/side-panel';
import { TaskHeader } from './task-header';

/** One Task: its header and chat, with the side panel beside them. The same view stays when another Task is selected in its pane. */
@Component({
  selector: 'sy-task',
  imports: [Chat, SidePanel, TaskHeader],
  providers: [RunSettings],
  templateUrl: './task-view.html',
  styleUrl: './task-view.css',
})
export class TaskView {
  readonly task = input.required<TaskDto>();
  /** In a split pane the side panel starts closed and the header wraps. */
  readonly compact = input(false);
  private readonly layout = inject(LayoutStore);

  protected readonly tab = signal<SidePanelTab>('changes');
  /** Whether the panel is open in a split pane. A Task that has the whole page shares that choice with all others. */
  protected readonly ownPanel = signal(false);
  protected readonly panelOpen = computed(() => (this.compact() ? this.ownPanel() : this.layout.sidePanel()));

  protected showTab(tab: SidePanelTab): void {
    this.tab.set(tab);
    if (this.compact()) this.ownPanel.set(true);
    else if (!this.layout.sidePanel()) this.layout.toggleSidePanel();
  }
}

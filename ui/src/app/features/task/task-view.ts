import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { TaskDto } from '../../core/models/task';
import { LayoutStore } from '../../core/state/layout-store';
import { Chat } from '../chat/chat';
import { RunSettings } from './run-settings';
import { SidePanel, SidePanelTab } from './side-panel';
import { TaskHeader } from './task-header';

/** One Task: its header and chat, with the side panel beside them. The same view stays when another Task is selected in its pane. */
@Component({
  selector: 'sy-task',
  imports: [Chat, SidePanel, TaskHeader],
  providers: [RunSettings],
  template: `
    <section>
      <sy-task-header
        [task]="task()"
        [compact]="compact()"
        [panelOpen]="panelOpen()"
        (panelToggled)="ownPanel.set(!ownPanel())"
        (runSetUp)="showTab('run')"
      />
      <sy-chat [task]="task()" />
    </section>
    <sy-side-panel [task]="task()" [open]="panelOpen()" [(tab)]="tab" />
  `,
  styles: `
    :host {
      display: flex;
      flex: 1;
      min-width: 0;
      min-height: 0;
    }
    section {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
      overflow: hidden;
    }
  `,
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

  constructor() {
    // Another part of the app asks for a tab here, such as a slash command.
    effect(() => {
      const wanted = this.layout.sideTabRequest();
      if (wanted?.taskId !== this.task().id) return;
      untracked(() => this.showTab(wanted.tab));
      this.layout.sideTabDone();
    });
  }

  protected showTab(tab: SidePanelTab): void {
    this.tab.set(tab);
    if (this.compact()) this.ownPanel.set(true);
    else if (!this.layout.sidePanel()) this.layout.toggleSidePanel();
  }
}

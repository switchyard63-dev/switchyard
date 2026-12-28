import { Component, computed, inject } from '@angular/core';
import { AppStore } from '../../core/state/app-store';
import { LayoutStore } from '../../core/state/layout/layout-store';
import { TaskStatuses } from '../../core/state/tasks/task-statuses';

@Component({
  selector: 'sy-status-bar',
  templateUrl: './status-bar.html',
  styleUrl: './status-bar.css',
})
export class StatusBar {
  protected readonly app = inject(AppStore);
  private readonly layout = inject(LayoutStore);
  private readonly statuses = inject(TaskStatuses);

  protected readonly source = computed(() => {
    const task = this.layout.focusedTask();
    if (task) return this.statuses.source(task);
    return this.app.state()?.hooks.installed ? 'hooks' : 'polling';
  });
}

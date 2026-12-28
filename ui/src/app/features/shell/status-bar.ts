import { Component, computed, inject } from '@angular/core';
import { AppStore } from '../../core/state/app-store';
import { LayoutStore } from '../../core/state/layout/layout-store';
import { TaskStatuses } from '../../core/state/tasks/task-statuses';

@Component({
  selector: 'sy-status-bar',
  template: `
    <footer class="status">
      <span>{{ app.state()?.ide }}</span>
      <span>{{ app.tasks().length }} tasks</span>
      <span>Status via {{ source() }}</span>
    </footer>
  `,
  styles: `
    .status {
      height: 24px;
      border-top: 1px solid var(--bd);
      background: var(--card);
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 0 12px;
      color: var(--mfg);
      font-size: 11.5px;
    }
  `,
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

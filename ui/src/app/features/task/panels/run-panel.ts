import { Component, computed, inject, input } from '@angular/core';
import { TaskDto } from '../../../core/models/task';
import { RunRepo } from './run-repo';
import { RunSettings } from './run-settings';

/** The Run tab: every repo of the Task, with how to start it. */
@Component({
  selector: 'sy-run-panel',
  imports: [RunRepo],
  templateUrl: './run-panel.html',
  styleUrls: ['./section.css', './run-panel.css'],
})
export class RunPanel {
  readonly task = input.required<TaskDto>();
  private readonly settings = inject(RunSettings);

  protected readonly running = computed(() => this.task().repos.filter((r) => r.running));
  protected readonly stopped = computed(() => this.task().repos.filter((r) => !r.running && this.settings.canRun(r)));

  protected startAll(): void {
    for (const r of this.stopped()) this.settings.startFromAfar(this.task().id, r.repoId);
  }

  protected stopAll(): void {
    for (const r of this.running()) this.settings.stop(this.task().id, r.repoId);
  }
}

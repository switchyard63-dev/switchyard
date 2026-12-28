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

  protected readonly running = computed(() => this.task().repos.filter((repo) => repo.running));
  protected readonly stopped = computed(() =>
    this.task().repos.filter((repo) => !repo.running && this.settings.canRun(repo)),
  );

  protected startAll(): void {
    for (const repo of this.stopped()) this.settings.startFromAfar(this.task().id, repo.repoId);
  }

  protected stopAll(): void {
    for (const repo of this.running()) this.settings.stop(this.task().id, repo.repoId);
  }
}

import { Component, inject, input } from '@angular/core';
import { Requests } from '../../../core/state/requests';
import { DurationPipe } from '../../../shared/format/duration';
import { Progress, ProgressStep } from './task-progress';
import { Empty } from '../../../shared/ui/empty';

/** The Progress tab: the steps of the work, how far it is, and about how long is left. */
@Component({
  selector: 'sy-progress-panel',
  imports: [DurationPipe, Empty],
  templateUrl: './progress-panel.html',
  styleUrl: './progress-panel.css',
})
export class ProgressPanel {
  readonly taskId = input.required<string>();
  /** Null when there is no plan and nothing was found in the files. */
  readonly progress = input.required<Progress | null>();
  private readonly requests = inject(Requests);

  protected open(step: ProgressStep): void {
    this.requests.tell('openFile', { taskId: this.taskId(), path: step.path, line: step.line || 1 });
  }
}

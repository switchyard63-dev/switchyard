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

  protected heading({ current, done, total }: Progress): string {
    if (current >= 0) return 'Step ' + (current + 1) + ' of ' + total;
    return done === total ? 'All ' + total + ' steps done' : total + ' steps';
  }

  /** A tick, a dot for the step being worked on, or else its number. */
  protected mark(state: string, index: number): string | number {
    if (state === 'completed') return '✓';
    return state === 'in_progress' ? '●' : index + 1;
  }

  protected open(step: ProgressStep): void {
    this.requests.tell('openFile', { taskId: this.taskId(), path: step.path, line: step.line || 1 });
  }
}

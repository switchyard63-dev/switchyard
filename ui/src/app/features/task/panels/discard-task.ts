import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { TaskDto } from '../../../core/models/task';
import { DialogShell } from '../../../shared/ui/dialog/dialog-shell';
import { Discards } from './discards';

/** The button that discards a Task, and the question it asks first. */
@Component({
  selector: 'sy-discard-task',
  imports: [DialogShell],
  templateUrl: './discard-task.html',
  styleUrls: ['../../../shared/ui/dialog/dialog-form.css', './discard-task.css'],
})
export class DiscardTask {
  readonly task = input.required<TaskDto>();
  protected readonly discards = inject(Discards);

  private readonly taskId = computed(() => this.task().id);
  /** Whether the question is open. This view is reused when another Task is selected, and that must close it. */
  protected readonly asking = linkedSignal({ source: this.taskId, computation: () => false });
  protected readonly heading = computed(() => `Discard ${`${this.task().ticket} ${this.task().title}`.trim()}?`);

  protected discard(ask: DialogShell): void {
    if (!this.asking()) return; // a second press before the dialog is gone
    ask.close();
    void this.discards.discard(this.task().id); // shows its own error
  }
}

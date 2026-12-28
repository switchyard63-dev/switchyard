import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { TaskDto } from '../../../core/models/task';
import { DialogShell } from '../../../shared/ui/dialog/dialog-shell';
import { Discards } from './discards';

/** The button that discards a Task, and the question it asks first. */
@Component({
  selector: 'sy-discard-task',
  imports: [DialogShell],
  template: `
    <button class="dng out" [disabled]="discards.isRunning(task().id)" (click)="asking.set(true)">
      {{ discards.isRunning(task().id) ? 'Discarding…' : 'Discard task' }}
    </button>
    @if (asking()) {
      <sy-dialog-shell #ask [heading]="heading()" look="question" (closed)="asking.set(false)">
        <div class="sub">Its unmerged work will be lost. This cannot be undone.</div>
        <div class="bar buttons">
          <span class="sp"></span>
          <!-- eslint-disable-next-line @angular-eslint/template/no-autofocus -->
          <button autofocus (click)="ask.close()">Cancel</button>
          <button class="dng out" (click)="discard(ask)">Discard</button>
        </div>
      </sy-dialog-shell>
    }
  `,
  styleUrl: '../../../shared/ui/dialog/dialog-form.css',
  styles: `
    :host {
      display: block;
      padding: 2px 0 10px;
    }
    :host > button {
      padding: 4px 10px;
    }
  `,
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

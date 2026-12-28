import { Component, computed, inject, input } from '@angular/core';
import { DraftStore } from '../../../core/state/chat/draft-store';
import { ToolCall } from './tool-call';
import { ICON, Step, statusName } from './tool-rows';
import { StepDot } from '../../../shared/ui/status/step-dot';

/** One tool call within a run, in plain words: "Edited orders.ts". Opened, it shows the call itself. */
@Component({
  selector: 'sy-tool-step',
  imports: [StepDot, ToolCall],
  host: { '[class]': "'stp k-' + step().kind", '[class.fail]': 'failed()', '[class.tl]': 'timeline()' },
  templateUrl: './tool-step.html',
  styleUrl: './tool-step.css',
})
export class ToolStep {
  private readonly drafts = inject(DraftStore);

  readonly chatId = input.required<string>();
  readonly agentLabel = input.required<string>();
  readonly step = input.required<Step>();
  /** Drawn as a dot on a line instead of with an icon. */
  readonly timeline = input(false);

  /** A question is always shown, or it could be missed. */
  protected readonly isOpen = computed(
    () => !!this.step().call.permission || this.drafts.of(this.chatId()).open.has(this.step().call.id),
  );
  protected readonly failed = computed(() => this.step().call.status === 'failed');
  protected readonly icon = computed(() => ICON[this.step().kind]);
  protected readonly status = computed(() => statusName(this.step().call.status));

  protected toggle(): void {
    this.drafts.toggle(this.chatId(), 'open', this.step().call.id);
  }
}

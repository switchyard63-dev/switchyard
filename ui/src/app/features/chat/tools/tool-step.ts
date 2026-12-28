import { Component, computed, inject, input } from '@angular/core';
import { DraftStore } from '../../../core/state/chat/draft-store';
import { ToolCall } from './tool-call';
import { ICON, Step, statusName } from './tool-rows';
import { StepDot } from '../../../shared/ui/status/step-dot';

/** One tool call within a run, in plain words: "Edited orders.ts". Opened, it shows the call itself. */
@Component({
  selector: 'sy-tool-step',
  imports: [StepDot, ToolCall],
  host: { '[class]': "'stp k-' + step().k", '[class.fail]': 'failed()', '[class.tl]': 'timeline()' },
  template: `
    <button class="stpb" [title]="step().raw" [attr.aria-expanded]="isOpen()" (click)="toggle()">
      @if (step().it.status !== 'completed') {
        <sy-step-dot class="ts" [status]="step().it.status" role="img" [attr.aria-label]="status()" />&ngsp;
      }
      <span class="sic" aria-hidden="true">{{ icon() }}</span>
      <span class="sv">{{ step().verb }}</span>&ngsp;<span class="stg">{{ step().target }}</span>
      @for (d of step().it.diffs; track d.path) {
        <span class="ok">+{{ d.added }}</span
        ><span class="bad">-{{ d.removed }}</span>
      }
    </button>
    @if (isOpen()) {
      <div class="stpd"><sy-tool-call [chatId]="chatId()" [agentLabel]="agentLabel()" [call]="step().it" /></div>
    }
  `,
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
    () => !!this.step().it.permission || this.drafts.of(this.chatId()).open.has(this.step().it.id),
  );
  protected readonly failed = computed(() => this.step().it.status === 'failed');
  protected readonly icon = computed(() => ICON[this.step().k]);
  protected readonly status = computed(() => statusName(this.step().it.status));

  protected toggle(): void {
    this.drafts.toggle(this.chatId(), 'open', this.step().it.id);
  }
}

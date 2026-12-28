import { Component, computed, inject, input } from '@angular/core';
import { ChatItemDto } from '../../../core/models/chat';
import { DraftStore } from '../../../core/state/chat/draft-store';
import { PermissionRequest } from '../transcript/permission-request';
import { FOLDED, ToolDiff } from './tool-diff';
import { statusName } from './tool-rows';
import { StepDot } from '../../../shared/ui/status/step-dot';
import { CodeBlock } from '../../../shared/ui/code-block';

/** One tool call as the agent reported it: its command, what it changed, what it printed, and whether it needs an answer first. */
@Component({
  selector: 'sy-tool-call',
  imports: [CodeBlock, PermissionRequest, StepDot, ToolDiff],
  host: { class: 'tool', '[class.asks]': '!!call().permission' },
  template: `
    <button class="trow2" [disabled]="empty()" [attr.aria-expanded]="folds() ? isOpen() : null" (click)="toggle()">
      <sy-step-dot class="ts" [status]="call().status" role="img" [attr.aria-label]="status()" />&ngsp;
      <span class="tt">{{ call().title || call().toolKind }}</span>
      @for (d of call().diffs; track d.path) {
        <span class="ok">+{{ d.added }}</span
        ><span class="bad">-{{ d.removed }}</span>
      }
    </button>
    @for (d of call().diffs; track d.path) {
      <sy-tool-diff [chatId]="chatId()" [callId]="call().id" [diff]="d" [expanded]="isOpen()" (moreAsked)="toggle()" />
    }
    @if (call().output && isOpen()) {
      <sy-code-block [text]="call().output" />
    }
    @if (call().permission; as request) {
      <sy-permission-request [chatId]="chatId()" [agentLabel]="agentLabel()" [request]="request" />
    }
  `,
  styles: `
    :host {
      display: block;
      border: 1px solid var(--bd);
      border-radius: 8px;
      background: var(--card);
      max-width: 880px;
      overflow: hidden;
      animation: sy-in 0.22s ease-out both;
      /* The rounded box cuts off what sticks out of it. */
      --focus-offset: -2px;
    }
    :host(.asks) {
      border-color: var(--question-bd);
    }
    .trow2 {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 6px 10px;
      border: 0;
      border-radius: 0;
      font-family: var(--mono);
      font-size: 11.5px;
      color: var(--mfg);
      text-align: left;
    }
    .trow2:disabled {
      cursor: default;
      color: var(--mfg);
    }
    .tt {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--fg);
    }
  `,
})
export class ToolCall {
  private readonly drafts = inject(DraftStore);

  readonly chatId = input.required<string>();
  readonly agentLabel = input.required<string>();
  readonly call = input.required<ChatItemDto>();

  protected readonly isOpen = computed(() => this.drafts.of(this.chatId()).open.has(this.call().id));
  protected readonly empty = computed(() => !this.call().output && !this.call().diffs.length);
  /** Whether opening or shutting it changes what is shown. A short change is always shown whole. */
  protected readonly folds = computed(
    () => this.isOpen() || !!this.call().output || this.call().diffs.some((d) => d.lines.length > FOLDED),
  );
  protected readonly status = computed(() => statusName(this.call().status));

  protected toggle(): void {
    this.drafts.toggle(this.chatId(), 'open', this.call().id);
  }
}

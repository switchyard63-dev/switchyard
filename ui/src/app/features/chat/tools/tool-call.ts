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
  templateUrl: './tool-call.html',
  styleUrl: './tool-call.css',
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
    () => this.isOpen() || !!this.call().output || this.call().diffs.some((diff) => diff.lines.length > FOLDED),
  );
  protected readonly status = computed(() => statusName(this.call().status));

  protected toggle(): void {
    this.drafts.toggle(this.chatId(), 'open', this.call().id);
  }
}

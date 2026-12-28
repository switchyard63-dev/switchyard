import { Component, inject, input } from '@angular/core';
import { ChatItemDto, PermissionOption } from '../../../core/models/chat';
import { Requests } from '../../../core/state/requests';

/** The agent's question whether it may do something, and the answers it offers. */
@Component({
  selector: 'sy-permission-request',
  host: { class: 'perm', role: 'group', '[attr.aria-label]': "'Question from ' + agentLabel()" },
  templateUrl: './permission-request.html',
  styleUrl: './permission-request.css',
})
export class PermissionRequest {
  private readonly requests = inject(Requests);

  readonly chatId = input.required<string>();
  readonly agentLabel = input.required<string>();
  readonly request = input.required<NonNullable<ChatItemDto['permission']>>();

  protected allows(option: PermissionOption): boolean {
    return option.kind.startsWith('allow');
  }
  protected answer({ optionId }: PermissionOption): void {
    this.requests.tell('chatAnswer', { taskId: this.chatId(), requestId: this.request().requestId, optionId });
  }
}

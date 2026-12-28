import { Component, computed, inject, input, output } from '@angular/core';
import { MessageQueue, QueuedMsg } from '../../../core/state/chat/message-queue';

/** Messages that wait until the agent is ready for them, next one first. */
@Component({
  selector: 'sy-queued-messages',
  template: `
    @if (queued().length) {
      <ul class="queue" aria-label="Queued messages">
        @for (m of queued(); track m.id) {
          <li class="qm">
            <span class="qn">{{ $first ? 'Next' : 'Queued' }}</span><span class="qt" [title]="m.text">{{
              m.text || files(m)
            }}</span>
            <button class="ghost" title="Stop the agent's current turn and send this next" (click)="sendNow(m.id)">
              Send now
            </button>
            <button
              class="ghost"
              title="Remove from the queue"
              aria-label="Remove from the queue"
              (click)="remove(m.id)"
            >
              ×
            </button>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    .queue {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin: 0 0 6px;
      padding: 0;
    }
    .qm {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 4px 4px 9px;
      border: 1px dashed var(--bd2);
      border-radius: 8px;
      font-size: 12px;
    }
    .qn {
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--mfg);
      flex: none;
    }
    .qt {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    button {
      flex: none;
      padding: 2px 8px;
    }
  `,
})
export class QueuedMessages {
  private readonly messages = inject(MessageQueue);

  readonly chatId = input.required<string>();
  /** One is leaving the queue, and with it the button that has the focus. */
  readonly left = output<void>();

  protected readonly queued = computed(() => this.messages.queue()[this.chatId()] ?? []);

  protected files({ images }: QueuedMsg): string {
    return `📎 ${images.length} image${images.length === 1 ? '' : 's'}`;
  }
  protected sendNow(id: number): void {
    this.left.emit();
    void this.messages.sendNow(this.chatId(), id); // shows its own error
  }
  protected remove(id: number): void {
    this.left.emit();
    this.messages.unqueue(this.chatId(), id);
  }
}

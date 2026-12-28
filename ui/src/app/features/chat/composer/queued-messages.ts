import { Component, computed, inject, input, output } from '@angular/core';
import { MessageQueue, QueuedMessage } from '../../../core/state/chat/message-queue';

/** Messages that wait until the agent is ready for them, next one first. */
@Component({
  selector: 'sy-queued-messages',
  templateUrl: './queued-messages.html',
  styleUrl: './queued-messages.css',
})
export class QueuedMessages {
  private readonly messages = inject(MessageQueue);

  readonly chatId = input.required<string>();
  /** One is leaving the queue, and with it the button that has the focus. */
  readonly left = output<void>();

  protected readonly queued = computed(() => this.messages.queue()[this.chatId()] ?? []);

  protected files({ images }: QueuedMessage): string {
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

import { Component, computed, OnChanges, inject, input, output } from '@angular/core';
import { ChatStore } from '../../../core/state/chat/chat-store';
import { DraftStore } from '../../../core/state/chat/draft-store';
import { Requests } from '../../../core/state/requests';
import { messageParts } from './message-parts';

const IMAGE_NAME = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;

/** What the user sent: the text, its attachments, and long pastes folded away. */
@Component({
  selector: 'sy-user-message',
  host: { class: 'umsg', role: 'article', 'aria-label': 'You' },
  templateUrl: './user-message.html',
  styleUrl: './user-message.css',
})
export class UserMessage implements OnChanges {
  private readonly chats = inject(ChatStore);
  private readonly drafts = inject(DraftStore);
  private readonly requests = inject(Requests);

  readonly chatId = input.required<string>();
  readonly messageId = input.required<string>();
  readonly text = input.required<string>();
  /** The address of a picture to show large. */
  readonly pictureOpened = output<string>();

  protected readonly parts = computed(() => messageParts(this.text()));
  protected readonly attachments = computed(() =>
    this.parts().attachments.map((name) => ({ name, url: this.chats.thumbnail(this.chatId(), name) })),
  );
  private readonly opened = computed(() => this.drafts.of(this.chatId()).blocks);

  ngOnChanges(): void {
    for (const name of this.parts().attachments) void this.chats.wantThumbnail(this.chatId(), name); // shows its own error
  }

  protected icon(name: string): string {
    return IMAGE_NAME.test(name) ? '🖼' : '📄';
  }
  protected isOpen(block: string): boolean {
    return this.opened().has(this.messageId() + block);
  }
  protected toggle(block: string): void {
    this.drafts.toggle(this.chatId(), 'blocks', this.messageId() + block);
  }
  protected openFile(name: string): void {
    this.requests.tell('openAttachment', { taskId: this.chatId(), name });
  }
}

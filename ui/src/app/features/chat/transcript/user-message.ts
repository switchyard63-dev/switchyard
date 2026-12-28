import { Component, computed, OnChanges, inject, input, output } from '@angular/core';
import { ChatStore } from '../../../core/state/chat/chat-store';
import { DraftStore } from '../../../core/state/chat/draft-store';
import { Requests } from '../../../core/state/requests';
import { messageParts } from './message-parts';

/** What the user sent: the text, its attachments, and long pastes folded away. */
@Component({
  selector: 'sy-user-message',
  host: { class: 'umsg', role: 'article', 'aria-label': 'You' },
  template: `
    <div>
      @if (attachments().length) {
        <div class="thumbs">
          @for (file of attachments(); track file.name) {
            @if (file.url; as url) {
              <button type="button" class="th" [title]="file.name" (click)="pictureOpened.emit(url)">
                <img [src]="url" [alt]="file.name" />
              </button>
            } @else {
              <!-- White space shows here, so Prettier must not add any around the text. -->
              <!-- display: inline -->
              <button type="button" class="th nf" [title]="'Open ' + file.name" (click)="openFile(file.name)"
                >{{ icon(file.name) }} {{ file.name }}</button
              >
            }
          }
        </div>
      }
      @if (parts().text) {
        <div>{{ parts().text }}</div>
      }
      @for (b of parts().blocks; track b.key) {
        <div class="pst in">
          <div class="ph">
            <span>📋</span><b>{{ b.name }}</b
            ><span class="mu">{{ b.lines }} lines</span><span class="sp"></span>
            <!-- display: inline -->
            <button class="ghost" (click)="toggle(b.key)">{{ isOpen(b.key) ? 'Collapse' : 'Expand' }}</button>
          </div>
          @if (isOpen(b.key)) {
            <pre class="pbody" tabindex="0" role="region" [attr.aria-label]="b.name">{{ b.body }}</pre>
          }
        </div>
      }
    </div>
  `,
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
    this.parts().attachments.map((name) => ({ name, url: this.chats.thumb(this.chatId(), name) })),
  );
  private readonly opened = computed(() => this.drafts.of(this.chatId()).blocks);

  ngOnChanges(): void {
    for (const name of this.parts().attachments) void this.chats.wantThumb(this.chatId(), name); // shows its own error
  }

  protected icon(name: string): string {
    return /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(name) ? '🖼' : '📄';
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

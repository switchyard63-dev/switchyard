import { Component, computed, inject, input, output } from '@angular/core';
import { DraftPaste, DraftStore } from '../../../core/state/chat/draft-store';

/** The long pastes and files that go with the message being written. */
@Component({
  selector: 'sy-attachment-list',
  templateUrl: './attachment-list.html',
  styleUrl: './attachment-list.css',
})
export class AttachmentList {
  private readonly drafts = inject(DraftStore);

  readonly chatId = input.required<string>();
  /** One was taken out, and with it the button that had the focus. */
  readonly removed = output<void>();

  protected readonly draft = computed(() => this.drafts.of(this.chatId()));

  protected size({ text }: DraftPaste): string {
    return text.length > 9999 ? (text.length / 1000).toFixed(0) + 'k' : String(text.length);
  }
  protected peek(id: number): void {
    this.drafts.change(this.chatId(), (draft) => ({ peek: draft.peek === id ? null : id }));
  }
  protected removePaste(id: number): void {
    this.drafts.change(this.chatId(), (draft) => ({ pastes: draft.pastes.filter((paste) => paste.id !== id) }));
    this.removed.emit();
  }
  protected removeFile(id: number): void {
    this.drafts.change(this.chatId(), (draft) => ({ files: draft.files.filter((file) => file.id !== id) }));
    this.removed.emit();
  }
}

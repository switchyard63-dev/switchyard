import { Component, computed, inject, input, output } from '@angular/core';
import { DraftPaste, DraftStore } from '../../../core/state/chat/draft-store';

/** The long pastes and files that go with the message being written. */
@Component({
  selector: 'sy-attachment-list',
  template: `
    @if (draft().pastes.length) {
      <ul class="pastes" aria-label="Pasted text">
        @for (p of draft().pastes; track p.id) {
          <li class="pst">
            <div class="ph">
              <span aria-hidden="true">📋</span><b>{{ p.name }}</b
              ><span class="mu">{{ p.lines }} lines · {{ size(p) }} chars</span><span class="sp"></span>
              <button class="ghost" (click)="peek(p.id)">{{ draft().peek === p.id ? 'Hide' : 'View' }}</button>
              <button class="ghost" title="Remove" [attr.aria-label]="'Remove ' + p.name" (click)="removePaste(p.id)">
                ×
              </button>
            </div>
            @if (draft().peek === p.id) {
              <pre class="pbody" tabindex="0" role="region" [attr.aria-label]="p.name">{{ p.text }}</pre>
            }
          </li>
        }
      </ul>
    }
    @if (draft().files.length) {
      <ul class="atts" aria-label="Attached files">
        @for (f of draft().files; track f.id) {
          <li class="att">
            @if (f.mime.startsWith('image/')) {
              <img [src]="f.url" [alt]="f.name" />
            } @else {
              <span class="fic" aria-hidden="true">📄</span>
            }
            <span class="mu">{{ f.name }}</span><button
              class="ghost"
              title="Remove"
              [attr.aria-label]="'Remove ' + f.name"
              (click)="removeFile(f.id)"
            >
              ×
            </button>
          </li>
        }
      </ul>
    }
  `,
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
    this.drafts.change(this.chatId(), (d) => ({ peek: d.peek === id ? null : id }));
  }
  protected removePaste(id: number): void {
    this.drafts.change(this.chatId(), (d) => ({ pastes: d.pastes.filter((p) => p.id !== id) }));
    this.removed.emit();
  }
  protected removeFile(id: number): void {
    this.drafts.change(this.chatId(), (d) => ({ files: d.files.filter((f) => f.id !== id) }));
    this.removed.emit();
  }
}

import { Component, computed, inject, input } from '@angular/core';
import { DraftStore } from '../../../core/state/chat/draft-store';

const PREVIEW = 80;

/** What the agent was thinking: its first words, or all of it once clicked. The owner can set --thought-pad. */
@Component({
  selector: 'sy-thought',
  template: `<button class="thought" [attr.aria-expanded]="isOpen()" (click)="toggle()">{{ shown() }}</button>`,
  styles: `
    /* The button takes part in the owner's layout itself. */
    :host {
      display: contents;
    }
    .thought {
      display: block;
      flex-shrink: 0;
      min-height: 24px;
      text-align: left;
      color: var(--mfg);
      font-style: italic;
      font-size: 11.5px;
      padding: var(--thought-pad, 0);
      border: 0;
      white-space: normal;
    }
  `,
})
export class Thought {
  private readonly drafts = inject(DraftStore);

  readonly chatId = input.required<string>();
  readonly thoughtId = input.required<string>();
  readonly text = input.required<string>();

  protected readonly isOpen = computed(() => this.drafts.of(this.chatId()).open.has(this.thoughtId()));
  protected readonly shown = computed(() => {
    const t = this.text();
    if (this.isOpen()) return t;
    return 'Thinking… ' + (t.length > PREVIEW ? t.slice(0, PREVIEW) + '…' : t);
  });

  protected toggle(): void {
    this.drafts.toggle(this.chatId(), 'open', this.thoughtId());
  }
}

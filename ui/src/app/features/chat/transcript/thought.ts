import { Component, computed, inject, input } from '@angular/core';
import { DraftStore } from '../../../core/state/chat/draft-store';

const PREVIEW = 80;

/** What the agent was thinking: its first words, or all of it once clicked. The owner can set --thought-pad. */
@Component({
  selector: 'sy-thought',
  templateUrl: './thought.html',
  styleUrl: './thought.css',
})
export class Thought {
  private readonly drafts = inject(DraftStore);

  readonly chatId = input.required<string>();
  readonly thoughtId = input.required<string>();
  readonly text = input.required<string>();

  protected readonly isOpen = computed(() => this.drafts.of(this.chatId()).open.has(this.thoughtId()));
  protected readonly shown = computed(() => {
    const text = this.text();
    if (this.isOpen()) return text;
    return 'Thinking… ' + (text.length > PREVIEW ? text.slice(0, PREVIEW) + '…' : text);
  });

  protected toggle(): void {
    this.drafts.toggle(this.chatId(), 'open', this.thoughtId());
  }
}

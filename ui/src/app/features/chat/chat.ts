import { Component, DestroyRef, OnChanges, inject, input, output, signal } from '@angular/core';
import { ChatSubject } from '../../core/models/chat';
import { ChatStore } from '../../core/state/chat/chat-store';
import { Attachments } from './composer/attachments';
import { ChatFeed } from './chat-feed';
import { Composer } from './composer/composer';

/** The chat of a Task or a ghost chat: the conversation, and the box to write in. Files can be dropped anywhere on it. */
@Component({
  selector: 'sy-chat',
  imports: [ChatFeed, Composer],
  host: {
    '(dragover)': 'over($event)',
    '(dragleave)': 'leave($event)',
    '(drop)': 'drop($event)',
  },
  templateUrl: './chat.html',
  styleUrl: './chat.css',
})
export class Chat implements OnChanges {
  private readonly attachments = inject(Attachments);
  private readonly chats = inject(ChatStore);

  readonly task = input.required<ChatSubject>();

  /** The Models tab is wanted, by a command that was typed. */
  readonly modelsAsked = output<void>();

  protected readonly dragging = signal(false);
  private readonly autoStarted = new Set<string>();
  private left = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.left = true));
  }

  /** Another Task, or a newer version of the same one, so that a chat that could not be loaded is asked for again. */
  ngOnChanges(): void {
    void this.show(); // shows its own error
  }

  /** Loads the chat, and starts the agent of a Task that has none yet: the model and effort pickers only exist once it has reported them. */
  private async show(): Promise<void> {
    const { id } = this.task();
    await this.chats.want(id);
    const task = this.task();
    if (this.left || task.id !== id) return; // someone else is on screen by now
    const chat = this.chats.of(id);
    if (!chat || task.ghost || task.status === 'DONE' || task.inTerminal || this.autoStarted.has(id)) return;
    if (chat.state === 'STOPPED' && !chat.items.length) {
      this.autoStarted.add(id);
      this.start(false);
    }
  }

  protected start(fresh: boolean): void {
    if (this.task().ghost) return; // a ghost chat that has ended is closed, not restarted
    void this.chats.start(this.task().id, fresh); // shows its own error
  }

  protected over(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this.dragging.set(true);
  }
  protected leave(event: DragEvent): void {
    const chat = event.currentTarget as HTMLElement;
    if (!event.relatedTarget || !chat.contains(event.relatedTarget as Node)) this.dragging.set(false);
  }
  protected drop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    this.attachments.add(this.task().id, [...(event.dataTransfer?.files ?? [])]);
  }
}

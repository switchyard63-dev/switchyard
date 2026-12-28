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
  template: `
    <sy-chat-feed #feed [task]="task()" (started)="start($event.fresh)" />
    @if (dragging()) {
      <div class="dropzone">Drop images or text files to add them to your message</div>
    }
    <sy-composer [task]="task()" (sent)="feed.follow()" (modelsAsked)="modelsAsked.emit()" />
  `,
  styles: `
    :host {
      position: relative;
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      min-height: 0;
    }
    @keyframes fade {
      from {
        opacity: 0;
      }
      to {
        opacity: 1;
      }
    }
    .dropzone {
      position: absolute;
      inset: 0;
      z-index: 20;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--under-drop);
      border: 2px dashed var(--bd2);
      border-radius: 12px;
      font-size: 14px;
      pointer-events: none;
      animation: fade 0.12s ease-out both;
    }
  `,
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

  protected over(e: DragEvent): void {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    this.dragging.set(true);
  }
  protected leave(e: DragEvent): void {
    const chat = e.currentTarget as HTMLElement;
    if (!e.relatedTarget || !chat.contains(e.relatedTarget as Node)) this.dragging.set(false);
  }
  protected drop(e: DragEvent): void {
    e.preventDefault();
    this.dragging.set(false);
    this.attachments.add(this.task().id, [...(e.dataTransfer?.files ?? [])]);
  }
}

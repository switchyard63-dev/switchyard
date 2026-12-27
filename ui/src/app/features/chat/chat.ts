import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { ChatSubject } from '../../core/models/chat';
import { ChatStore } from '../../core/state/chat-store';
import { Attachments } from './attachments';
import { ChatFeed } from './chat-feed';
import { Composer } from './composer';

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
    <sy-composer [task]="task()" (sent)="feed.follow()" />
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
export class Chat {
  private readonly attachments = inject(Attachments);
  private readonly chats = inject(ChatStore);

  readonly task = input.required<ChatSubject>();

  private readonly chatId = computed(() => this.task().id);
  private readonly chat = computed(() => this.chats.of(this.chatId()));
  protected readonly dragging = signal(false);
  private readonly autoStarted = new Set<string>();

  constructor() {
    effect(() => {
      const { id } = this.task(); // the whole Task, so that a load that failed is tried again at the next state push
      if (!this.chats.of(id)) void this.chats.load(id); // shows its own error
    });
    // Open task, start its agent: the model and effort pickers only exist once the agent has reported them.
    effect(() => {
      const task = this.task(),
        chat = this.chat();
      if (!chat || task.ghost || task.status === 'DONE' || task.inTerminal || this.autoStarted.has(task.id)) return;
      if (chat.state === 'STOPPED' && !chat.items.length) {
        this.autoStarted.add(task.id);
        this.start(false);
      }
    });
  }

  protected start(fresh: boolean): void {
    if (this.task().ghost) return; // a ghost chat that has ended is closed, not restarted
    void this.chats.start(this.chatId(), fresh); // shows its own error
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
    this.attachments.add(this.chatId(), [...(e.dataTransfer?.files ?? [])]);
  }
}

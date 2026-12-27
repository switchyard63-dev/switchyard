import { DestroyRef, Service, effect, inject, signal, untracked } from '@angular/core';
import { Bridge } from '../backend/bridge';
import { ChatStore } from './chat-store';
import { Notifications } from './notifications';
import { PinStore, pinnedText } from './pin-store';
import { Requests } from './requests';

export interface QueuedMsg {
  id: number;
  text: string;
  images: {
    name: string;
    mime: string;
    data: string;
  }[];
}

/** Sends messages to agents. Those typed while an agent is busy wait here and go out one by one as it becomes ready, or at once through sendNow(). */
@Service()
export class MessageQueue {
  private readonly bridge = inject(Bridge);
  private readonly requests = inject(Requests);
  private readonly notifications = inject(Notifications);
  private readonly chats = inject(ChatStore);
  private readonly pins = inject(PinStore);

  private readonly all = signal<Record<string, readonly QueuedMsg[] | undefined>>({});
  /** Waiting messages by chat ID, next one first. */
  readonly queue = this.all.asReadonly();
  private seq = 0;
  private readonly flushing = new Set<string>();
  /** Chats whose next queued message was refused; held until the agent has been busy again, so a refusal cannot loop. */
  private readonly held = new Set<string>();

  constructor() {
    // Listens to the event itself: an effect would miss a chat that turns busy and ready again between two runs.
    inject(DestroyRef).onDestroy(
      this.bridge.on('chat', (m) => {
        if (m.chat.state !== 'READY') this.held.delete(m.taskId);
      }),
    );
    effect(() => {
      const chats = this.chats.chats();
      for (const [id, list] of Object.entries(this.queue()))
        if (list?.length && chats[id]?.state === 'READY' && !this.flushing.has(id) && !this.held.has(id))
          untracked(() => void this.flush(id)); // shows its own error
    });
  }

  enqueue(chatId: string, text: string, images: QueuedMsg['images']): void {
    const msg = { id: ++this.seq, text, images };
    this.change(chatId, (list) => [...list, msg]);
  }

  unqueue(chatId: string, id: number): void {
    this.change(chatId, (list) => list.filter((m) => m.id !== id));
  }

  /** Sends a queued message ahead of the rest: stops the agent's current turn, and the message goes out as soon as it is ready. */
  async sendNow(chatId: string, id: number): Promise<void> {
    this.held.delete(chatId);
    this.change(chatId, (list) => [...list.filter((m) => m.id === id), ...list.filter((m) => m.id !== id)]);
    if (this.chats.of(chatId)?.state === 'READY') return; // nothing running: the flush picks it up
    await this.requests.run('chatCancel', { taskId: chatId });
  }

  /** Sends a message straight away, with any pinned side-thread answers. Returns false when that failed (the error is shown). */
  async send(chatId: string, text: string, images: QueuedMsg['images']): Promise<boolean> {
    try {
      await this.deliver(chatId, text, images);
      return true;
    } catch (e) {
      this.notifications.error((e as Error).message);
      return false;
    }
  }

  clear(chatId: string): void {
    this.held.delete(chatId);
    this.flushing.delete(chatId);
    this.all.update((all) => ({ ...all, [chatId]: undefined }));
  }

  private async deliver(chatId: string, text: string, images: QueuedMsg['images']): Promise<void> {
    const carried = this.pins.unsent(chatId);
    await this.bridge.call('chatSend', { taskId: chatId, text, images, context: pinnedText(carried) });
    this.pins.markSent(chatId, carried);
  }

  private async flush(chatId: string): Promise<void> {
    const msg = this.queue()[chatId]?.[0];
    if (!msg) return;
    this.flushing.add(chatId);
    this.unqueue(chatId, msg.id);
    if (this.isOwnClear(chatId, msg)) {
      await this.chats.start(chatId, true);
      this.flushing.delete(chatId);
      return;
    }
    try {
      await this.deliver(chatId, msg.text, msg.images);
    } catch (e) {
      if (!this.flushing.has(chatId)) return; // cleared meanwhile: there is no chat to put the message back in
      this.change(chatId, (list) => [msg, ...list]);
      this.held.add(chatId);
      this.notifications.error('Could not send the queued message: ' + (e as Error).message);
    }
    if (!this.flushing.has(chatId)) return;
    await this.chats.load(chatId); // so the effect sees the agent as busy before it looks again
    if (this.chats.of(chatId)?.state !== 'READY') this.held.delete(chatId);
    this.flushing.delete(chatId);
  }

  /** A queued /clear (or /new) is Switchyard's own command: it starts a fresh conversation instead of being sent as text. An agent that has its own /clear gets it as text. */
  private isOwnClear(chatId: string, msg: QueuedMsg): boolean {
    const word = /^\/(clear|new)\s*$/i.exec(msg.text)?.[1]?.toLowerCase();
    if (!word || msg.images.length) return false;
    return !(this.chats.of(chatId)?.commands ?? []).some((c) => c.name.toLowerCase() === word);
  }

  private change(chatId: string, to: (list: readonly QueuedMsg[]) => readonly QueuedMsg[]): void {
    this.all.update((all) => ({ ...all, [chatId]: to(all[chatId] ?? []) }));
  }
}

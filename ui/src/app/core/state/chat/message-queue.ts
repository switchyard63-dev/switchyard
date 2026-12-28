import { DestroyRef, Service, inject, signal } from '@angular/core';
import { Bridge } from '../../backend/bridge';
import { ChatStore } from './chat-store';
import { Notifications } from '../notifications';
import { PinStore, pinnedText } from './pin-store';
import { Requests } from '../requests';

export interface QueuedMessage {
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

  private readonly all = signal<Record<string, readonly QueuedMessage[] | undefined>>({});
  /** Waiting messages by chat ID, next one first. */
  readonly queue = this.all.asReadonly();
  private lastId = 0;
  private readonly flushing = new Set<string>();
  /** Chats whose next queued message was refused; held until the agent has been busy again, so a refusal cannot loop. */
  private readonly held = new Set<string>();

  constructor() {
    inject(DestroyRef).onDestroy(
      this.chats.onReceive((id, chat) => {
        if (chat.state !== 'READY') this.held.delete(id);
        this.sendNext(id);
      }),
    );
  }

  /** Sends the next message of a chat if there is one and the agent can take it. */
  private sendNext(chatId: string): void {
    const canGo = this.chats.of(chatId)?.state === 'READY' && !this.flushing.has(chatId) && !this.held.has(chatId);
    if (canGo && this.queue()[chatId]?.length) void this.flush(chatId); // shows its own error
  }

  enqueue(chatId: string, text: string, images: QueuedMessage['images']): void {
    const message = { id: ++this.lastId, text, images };
    this.change(chatId, (list) => [...list, message]);
    this.sendNext(chatId);
  }

  unqueue(chatId: string, id: number): void {
    this.change(chatId, (list) => list.filter((message) => message.id !== id));
  }

  /** Sends a queued message ahead of the rest: stops the agent's current turn, and the message goes out as soon as it is ready. */
  async sendNow(chatId: string, id: number): Promise<void> {
    this.held.delete(chatId);
    this.change(chatId, (list) => [
      ...list.filter((message) => message.id === id),
      ...list.filter((message) => message.id !== id),
    ]);
    if (this.chats.of(chatId)?.state === 'READY') return this.sendNext(chatId); // nothing running
    await this.requests.run('chatCancel', { taskId: chatId });
  }

  /** Sends a message straight away, with any pinned side-thread answers. Returns false when that failed (the error is shown). */
  async send(chatId: string, text: string, images: QueuedMessage['images']): Promise<boolean> {
    try {
      await this.deliver(chatId, text, images);
      return true;
    } catch (error) {
      this.notifications.error((error as Error).message);
      return false;
    }
  }

  clear(chatId: string): void {
    this.held.delete(chatId);
    this.flushing.delete(chatId);
    this.all.update((all) => ({ ...all, [chatId]: undefined }));
  }

  private async deliver(chatId: string, text: string, images: QueuedMessage['images']): Promise<void> {
    const carried = this.pins.unsent(chatId);
    await this.bridge.call('chatSend', { taskId: chatId, text, images, context: pinnedText(carried) });
    this.pins.markSent(chatId, carried);
  }

  private async flush(chatId: string): Promise<void> {
    const message = this.queue()[chatId]?.[0];
    if (!message) return;
    this.flushing.add(chatId);
    this.unqueue(chatId, message.id);
    if (this.isOwnClear(chatId, message)) {
      await this.chats.start(chatId, true);
      this.flushing.delete(chatId);
      return this.sendNext(chatId);
    }
    try {
      await this.deliver(chatId, message.text, message.images);
    } catch (error) {
      if (!this.flushing.has(chatId)) return; // cleared meanwhile: there is no chat to put the message back in
      this.change(chatId, (list) => [message, ...list]);
      this.held.add(chatId);
      this.notifications.error('Could not send the queued message: ' + (error as Error).message);
    }
    if (!this.flushing.has(chatId)) return;
    await this.chats.load(chatId); // so that the agent is known to be busy before the next one is looked at
    this.flushing.delete(chatId);
    this.sendNext(chatId);
  }

  /** A queued /clear (or /new) is Switchyard's own command: it starts a fresh conversation instead of being sent as text. An agent that has its own /clear gets it as text. */
  private isOwnClear(chatId: string, message: QueuedMessage): boolean {
    const word = /^\/(clear|new)\s*$/i.exec(message.text)?.[1]?.toLowerCase();
    if (!word || message.images.length) return false;
    return !(this.chats.of(chatId)?.commands ?? []).some((command) => command.name.toLowerCase() === word);
  }

  private change(chatId: string, to: (list: readonly QueuedMessage[]) => readonly QueuedMessage[]): void {
    this.all.update((all) => ({ ...all, [chatId]: to(all[chatId] ?? []) }));
  }
}

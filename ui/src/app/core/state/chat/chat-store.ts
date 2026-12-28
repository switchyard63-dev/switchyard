import { DestroyRef, Service, inject, signal } from '@angular/core';
import { Bridge } from '../../backend/bridge';
import { ChatDto } from '../../models/chat';
import { AppStore } from '../app-store';
import { Listeners } from '../listeners';
import { Requests } from '../requests';

/** Transcripts and the pictures in them, by chat ID (a Task's or a ghost chat's). */
@Service()
export class ChatStore {
  private readonly requests = inject(Requests);
  private readonly app = inject(AppStore);

  private readonly all = signal<Record<string, ChatDto | undefined>>({});
  readonly chats = this.all.asReadonly();
  private readonly pictures = signal<Record<string, string | undefined>>({});
  private readonly picturesAsked = new Set<string>();
  private readonly received = new Listeners<[chatId: string, chat: ChatDto]>();
  private readonly wanted = new Map<string, Promise<void>>();
  private readonly peeked = new Set<string>();
  /** Chats that are closed for good. A reply or event still on its way must not bring one back. */
  private readonly ended = new Set<string>();

  constructor() {
    inject(DestroyRef).onDestroy(inject(Bridge).on('chat', (message) => this.receive(message.taskId, message.chat)));
    inject(DestroyRef).onDestroy(this.app.onReceive(() => this.peek()));
    this.peek();
  }

  /** A waiting Task needs its chat to tell a real question from a finished reply. */
  private peek(): void {
    for (const task of this.app.tasks())
      if (task.status === 'WAITING' && !this.of(task.id) && !this.peeked.has(task.id)) {
        this.peeked.add(task.id);
        void this.want(task.id); // shows its own error
      }
  }

  /** Tells of every transcript that arrives, pushed or asked for, once it is here. Returns a function that stops it. */
  onReceive(listener: (chatId: string, chat: ChatDto) => void): () => void {
    return this.received.add(listener);
  }

  of(chatId: string): ChatDto | undefined {
    return this.chats()[chatId];
  }

  /** Loads a chat that is not here yet. From then on the plugin pushes what changes. */
  want(chatId: string): Promise<void> {
    if (this.of(chatId)) return Promise.resolve();
    const onItsWay = this.wanted.get(chatId);
    if (onItsWay) return onItsWay;
    const load = this.load(chatId).finally(() => this.wanted.delete(chatId));
    this.wanted.set(chatId, load);
    return load;
  }

  async load(chatId: string): Promise<void> {
    const chat = await this.requests.run('chatGet', { taskId: chatId });
    if (chat) this.receive(chatId, chat);
  }

  /** Starts the agent, or with [fresh] a new conversation. */
  async start(chatId: string, fresh: boolean): Promise<void> {
    const chat = await this.requests.run('chatOpen', { taskId: chatId, fresh });
    if (chat) this.receive(chatId, chat);
  }

  /** Drops everything about a chat that is closed for good. */
  forget(chatId: string): void {
    this.ended.add(chatId);
    this.all.update((chats) => Object.fromEntries(Object.entries(chats).filter(([id]) => id !== chatId)));
    this.pictures.update((pictures) =>
      Object.fromEntries(Object.entries(pictures).filter(([key]) => !key.startsWith(chatId + '/'))),
    );
  }

  /** The data URL of a picture in a chat. Kept by chat as well as name, because pasted pictures all share one name. */
  thumbnail(chatId: string, name: string): string | null {
    return this.pictures()[chatId + '/' + name] ?? null;
  }

  setThumbnail(chatId: string, name: string, url: string): void {
    if (this.ended.has(chatId)) return;
    this.pictures.update((pictures) => ({ ...pictures, [chatId + '/' + name]: url }));
  }

  /** Fetches the saved copy of a picture from disk, once, when the chat shows it after a reload. */
  async wantThumbnail(chatId: string, name: string): Promise<void> {
    const key = chatId + '/' + name;
    if (this.pictures()[key] || this.picturesAsked.has(key)) return;
    this.picturesAsked.add(key);
    const url = await this.requests.run('attachmentData', { taskId: chatId, name });
    if (url) this.setThumbnail(chatId, name, url);
  }

  private receive(chatId: string, chat: ChatDto): void {
    if (this.ended.has(chatId)) return;
    this.all.update((chats) => ({ ...chats, [chatId]: chat }));
    this.received.tell(chatId, chat);
  }
}

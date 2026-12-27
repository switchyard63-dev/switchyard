import { DestroyRef, Service, effect, inject, signal, untracked } from '@angular/core';
import { Bridge } from '../backend/bridge';
import { ChatDto } from '../models/chat';
import { AppStore } from './app-store';
import { Requests } from './requests';

/** Transcripts and the pictures in them, by chat ID (a Task's or a ghost chat's). */
@Service()
export class ChatStore {
  private readonly requests = inject(Requests);
  private readonly app = inject(AppStore);

  private readonly all = signal<Record<string, ChatDto | undefined>>({});
  readonly chats = this.all.asReadonly();
  private readonly pictures = signal<Record<string, string | undefined>>({});
  private readonly picturesAsked = new Set<string>();
  private readonly peeked = new Set<string>();
  /** Chats that are closed for good. A reply or event still on its way must not bring one back. */
  private readonly ended = new Set<string>();

  constructor() {
    inject(DestroyRef).onDestroy(inject(Bridge).on('chat', (m) => this.receive(m.taskId, m.chat)));
    // A waiting task needs its chat state to tell a real question from a finished reply.
    effect(() => {
      for (const t of this.app.tasks())
        if (t.status === 'WAITING' && !this.chats()[t.id] && !this.peeked.has(t.id)) {
          this.peeked.add(t.id);
          untracked(() => void this.load(t.id)); // shows its own error
        }
    });
  }

  of(chatId: string): ChatDto | undefined {
    return this.chats()[chatId];
  }

  /** [requests] is for a caller that repeats it, see Requests.repeating(). */
  async load(chatId: string, requests: Pick<Requests, 'run'> = this.requests): Promise<void> {
    const chat = await requests.run('chatGet', { taskId: chatId });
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
    this.all.update((m) => Object.fromEntries(Object.entries(m).filter(([id]) => id !== chatId)));
    this.pictures.update((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !k.startsWith(chatId + '/'))));
  }

  /** The data URL of a picture in a chat. Kept by chat as well as name, because pasted pictures all share one name. */
  thumb(chatId: string, name: string): string | null {
    return this.pictures()[chatId + '/' + name] ?? null;
  }

  setThumb(chatId: string, name: string, url: string): void {
    if (this.ended.has(chatId)) return;
    this.pictures.update((m) => ({ ...m, [chatId + '/' + name]: url }));
  }

  /** Fetches the saved copy of a picture from disk, once, when the chat shows it after a reload. */
  async wantThumb(chatId: string, name: string): Promise<void> {
    const key = chatId + '/' + name;
    if (this.pictures()[key] || this.picturesAsked.has(key)) return;
    this.picturesAsked.add(key);
    const url = await this.requests.run('attachmentData', { taskId: chatId, name });
    if (url) this.setThumb(chatId, name, url);
  }

  private receive(chatId: string, chat: ChatDto): void {
    if (this.ended.has(chatId)) return;
    this.all.update((m) => ({ ...m, [chatId]: chat }));
  }
}

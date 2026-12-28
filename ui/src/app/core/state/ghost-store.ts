import { Service, computed, inject, signal } from '@angular/core';
import { ChatDto, GhostChat, GhostDto } from '../models/chat';
import { AppStore } from './app-store';
import { ChatStore } from './chat/chat-store';
import { DraftStore } from './chat/draft-store';
import { MessageQueue } from './chat/message-queue';
import { PinStore } from './chat/pin-store';
import { Requests } from './requests';

/** A ghost chat is named after what it is about: the start of the first thing you asked. */
export function ghostTitle(chat: ChatDto | undefined): string {
  const first = chat?.items.find((i) => i.kind === 'user' && (i.text ?? '').trim());
  const t = (first?.text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s#>*-]+/, '')
    .trim();
  if (!t) return 'New chat';
  if (t.length <= 34) return t;
  const cut = t.slice(0, 34),
    sp = cut.lastIndexOf(' ');
  return (sp > 18 ? cut.slice(0, sp) : cut).replace(/[\s,.;:-]+$/, '') + '…';
}

/** Ghost chats: throwaway chats with no Task, repos or context. They live until closed or the IDE closes. */
@Service()
export class GhostStore {
  private readonly requests = inject(Requests);
  private readonly app = inject(AppStore);
  private readonly chats = inject(ChatStore);
  private readonly queue = inject(MessageQueue);
  private readonly pins = inject(PinStore);
  private readonly drafts = inject(DraftStore);

  private readonly nextAgent = signal<GhostDto['agent']>('copilot');
  /** The agent a new ghost chat starts with. */
  readonly agent = this.nextAgent.asReadonly();
  readonly ghosts = computed(() => this.app.state()?.ghosts ?? []);

  title(g: GhostDto): string {
    return ghostTitle(this.chats.of(g.id));
  }

  chatOf(g: GhostDto): GhostChat {
    return { ...g, title: this.title(g), ghost: true };
  }

  useAgent(agent: GhostDto['agent']): void {
    this.nextAgent.set(agent);
  }

  /** Starts a ghost chat and returns its ID, or null when it could not start (the error is shown). */
  async create(): Promise<string | null> {
    const r = await this.requests.run('ghostOpen', { agent: this.agent() });
    if (!r) return null;
    await this.chats.load(r.id);
    // The plugin answers before it pushes the state that lists the new chat, and a chat that is not listed cannot be shown.
    if (!this.ghosts().some((g) => g.id === r.id)) await this.app.load();
    return r.id;
  }

  async close(id: string): Promise<void> {
    // A refused request leaves the chat running and still listed, so what was typed in it is kept.
    if ((await this.requests.run('ghostClose', { id })) !== undefined) {
      this.chats.forget(id);
      this.queue.clear(id);
      this.pins.clear(id);
      this.drafts.drop(id);
    }
  }
}

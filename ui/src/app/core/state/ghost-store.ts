import { Service, computed, inject, signal } from '@angular/core';
import { ChatDto, GhostChat, GhostDto } from '../models/chat';
import { AppStore } from './app-store';
import { ChatStore } from './chat-store';
import { DraftStore } from './draft-store';
import { MessageQueue } from './message-queue';
import { PinStore } from './pin-store';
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

  private readonly id = signal<string | null>(null);
  /** The ghost chat that was opened last. */
  readonly currentId = this.id.asReadonly();
  private readonly nextAgent = signal<GhostDto['agent']>('copilot');
  /** The agent a new ghost chat starts with. */
  readonly agent = this.nextAgent.asReadonly();
  readonly ghosts = computed(() => this.app.state()?.ghosts ?? []);
  readonly current = computed(() => {
    const g = this.ghosts().find((x) => x.id === this.currentId());
    return g ? this.chatOf(g) : null;
  });

  title(g: GhostDto): string {
    return ghostTitle(this.chats.of(g.id));
  }

  chatOf(g: GhostDto): GhostChat {
    return { ...g, title: this.title(g), ghost: true };
  }

  useAgent(agent: GhostDto['agent']): void {
    this.nextAgent.set(agent);
  }

  /** Starts a ghost chat and makes it the current one. Returns false when it could not start (the error is shown). */
  async create(): Promise<boolean> {
    const r = await this.requests.run('ghostOpen', { agent: this.agent() });
    if (!r) return false;
    await this.chats.load(r.id);
    this.open(r.id);
    return true;
  }

  open(id: string): void {
    this.id.set(id);
  }

  /** Closes a ghost chat. Returns true when it was the current one, so the screen showing it has to go. */
  async close(id: string): Promise<boolean> {
    // A refused request leaves the chat running and still listed, so what was typed in it is kept.
    if ((await this.requests.run('ghostClose', { id })) !== undefined) {
      this.chats.forget(id);
      this.queue.clear(id);
      this.pins.clear(id);
      this.drafts.drop(id);
    }
    if (this.currentId() !== id) return false;
    this.id.set(null);
    return true;
  }
}

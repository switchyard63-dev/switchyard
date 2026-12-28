import { Service, computed, inject } from '@angular/core';
import { Status, TaskDto } from '../../models/task';
import { AppStore } from '../app-store';
import { ChatStore } from '../chat/chat-store';

/** How each Task stands with the person, which takes its chat as well as its status. Apart from AppStore because ChatStore needs AppStore. */
@Service()
export class TaskStatuses {
  private readonly app = inject(AppStore);
  private readonly chats = inject(ChatStore);

  readonly needsYou = computed(() => this.app.tasks().filter((t) => this.asks(t)));
  readonly ready = computed(() => this.app.tasks().filter((t) => this.isReady(t)));
  readonly inProgress = computed(() =>
    this.app.tasks().filter((t) => t.status === 'WORKING' || t.status === 'IDLE' || t.status === 'STOPPED'),
  );
  readonly done = computed(() => this.app.tasks().filter((t) => t.status === 'DONE'));

  /** True when the agent is really asking something (a permission or a question). A finished reply only waits for your next message. */
  asks(t: TaskDto): boolean {
    const chat = this.chats.of(t.id);
    return t.status === 'ERROR' || (chat ? chat.state === 'WAITING' : t.status === 'WAITING');
  }

  /** The status word shown to the person: a finished reply reads "Ready for you", not "Waiting on you". */
  label(t: TaskDto): string {
    if (t.status !== 'WAITING') return t.statusLabel;
    return this.asks(t) ? 'Needs you' : 'Ready for you';
  }

  /** Dot colour: waiting for your next message gets its own colour, apart from "needs an answer". */
  dot(t: TaskDto): Status | 'READY' {
    return this.isReady(t) ? 'READY' : t.status;
  }

  /** Where the plugin has the status from. */
  source(t: TaskDto): string {
    return { CHAT: 'chat', HOOKS: 'hooks', POLLING: 'polling' }[t.source];
  }

  private isReady(t: TaskDto): boolean {
    return t.status === 'WAITING' && !this.asks(t);
  }
}

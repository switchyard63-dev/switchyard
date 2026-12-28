import { Service, computed, inject } from '@angular/core';
import { Status, TaskDto } from '../../models/task';
import { AppStore } from '../app-store';
import { ChatStore } from '../chat/chat-store';

/** How each Task stands with the person, which takes its chat as well as its status. Apart from AppStore because ChatStore needs AppStore. */
@Service()
export class TaskStatuses {
  private readonly app = inject(AppStore);
  private readonly chats = inject(ChatStore);

  readonly needsYou = computed(() => this.app.tasks().filter((task) => this.asks(task)));
  readonly ready = computed(() => this.app.tasks().filter((task) => this.isReady(task)));
  readonly inProgress = computed(() =>
    this.app.tasks().filter((task) => task.status === 'WORKING' || task.status === 'IDLE' || task.status === 'STOPPED'),
  );
  readonly done = computed(() => this.app.tasks().filter((task) => task.status === 'DONE'));

  /** True when the agent is really asking something (a permission or a question). A finished reply only waits for your next message. */
  asks(task: TaskDto): boolean {
    const chat = this.chats.of(task.id);
    return task.status === 'ERROR' || (chat ? chat.state === 'WAITING' : task.status === 'WAITING');
  }

  /** The status word shown to the person: a finished reply reads "Ready for you", not "Waiting on you". */
  label(task: TaskDto): string {
    if (task.status !== 'WAITING') return task.statusLabel;
    return this.asks(task) ? 'Needs you' : 'Ready for you';
  }

  /** Dot colour: waiting for your next message gets its own colour, apart from "needs an answer". */
  dot(task: TaskDto): Status | 'READY' {
    return this.isReady(task) ? 'READY' : task.status;
  }

  /** Where the plugin has the status from. */
  source(task: TaskDto): string {
    return { CHAT: 'chat', HOOKS: 'hooks', POLLING: 'polling' }[task.source];
  }

  private isReady(task: TaskDto): boolean {
    return task.status === 'WAITING' && !this.asks(task);
  }
}

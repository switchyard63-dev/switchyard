import { DestroyRef, Service, inject } from '@angular/core';
import { Bridge } from '../backend/bridge';
import { ChatDto, ChatItemDto, ChatState, isInterruption } from '../models/chat';
import { Status, TaskDto } from '../models/task';
import { Announcer } from './announcer';
import { AppStore } from './app-store';
import { ghostTitle } from './ghost-store';

interface Seen {
  state: ChatState;
  turnStartedAt: number;
  /** The permission requests waiting for an answer. */
  asked: Set<string | number>;
  sides: Record<string, ChatState>;
}

const BUSY: readonly ChatState[] = ['WORKING', 'WAITING'];

/** Tells screen readers when an agent, in any chat, finishes a reply, is stopped, needs an answer or fails. The rest of what an agent sends says nothing. */
@Service()
export class AgentAnnouncements {
  private readonly app = inject(AppStore);
  private readonly announcer = inject(Announcer);
  private readonly chats = new Map<string, Seen>();
  private readonly statuses = new Map<string, Status>();

  constructor() {
    // The event itself, not an effect: an effect would miss a chat that turns busy and ready again between two runs.
    inject(DestroyRef).onDestroy(inject(Bridge).on('chat', (message) => this.hear(message.taskId, message.chat)));
    this.app.state()?.tasks.forEach((task) => this.watch(task));
    inject(DestroyRef).onDestroy(this.app.onReceive((state) => state.tasks.forEach((task) => this.watch(task))));
  }

  private hear(id: string, chat: ChatDto): void {
    const before = this.chats.get(id);
    const now = seenIn(chat);
    this.chats.set(id, now);
    const name = this.nameOf(id, chat);

    const wasBusy = before ? BUSY.includes(before.state) : this.statuses.get(id) === 'WORKING';
    // Pushes can be so far apart that a short reply starts and ends between two of them.
    const newTurn = !!before && now.turnStartedAt !== before.turnStartedAt && now.turnStartedAt > 0;
    if (now.state === 'READY' && (wasBusy || newTurn))
      this.say(`${name}: the agent ${wasStopped(chat.items) ? 'stopped' : 'has finished its reply'}.`);

    if (now.state === 'WAITING') {
      const isNew = before?.state !== 'WAITING' || [...now.asked].some((request) => !before.asked.has(request));
      if (isNew) this.say(`${name}: the agent needs your answer.`);
    }
    if (now.state === 'ERROR' && before?.state !== 'ERROR') this.fail(`${name}: the agent failed.`, chat.error);

    for (const [anchor, state] of Object.entries(now.sides)) {
      const was = before?.sides[anchor];
      if (state === 'READY' && was && was !== 'READY') this.say(`${name}: the side thread has an answer.`);
      if (state === 'ERROR' && was && was !== 'ERROR')
        this.fail(`${name}: the side thread failed.`, chat.sides[anchor]?.error ?? null);
    }
  }

  /** An agent in a terminal has no chat, and its status does not tell a finished reply from a question. */
  private watch(task: TaskDto): void {
    const before = this.statuses.get(task.id);
    this.statuses.set(task.id, task.status);
    if (!task.inTerminal || before !== 'WORKING') return;
    const name = task.ticket || task.title;
    if (task.status === 'WAITING') this.say(`${name}: the agent is waiting for you.`);
    if (task.status === 'ERROR') this.fail(`${name}: the agent failed.`, null);
  }

  private nameOf(id: string, chat: ChatDto): string {
    const task = this.app.state()?.tasks.find((task) => task.id === id);
    return task ? task.ticket || task.title : `Ghost chat ${ghostTitle(chat)}`;
  }

  private say(text: string): void {
    this.announcer.say(text, 'status');
  }

  private fail(text: string, why: string | null): void {
    this.announcer.say(why ? `${text} ${why}` : text, 'alert');
  }
}

/** Whether the user stopped the last turn. Some agents still add a few words after that, so it is not always the last line. */
function wasStopped(items: readonly ChatItemDto[]): boolean {
  for (const item of [...items].reverse()) {
    if (isInterruption(item.text)) return true;
    if (item.kind === 'user') return false;
  }
  return false;
}

function seenIn(chat: ChatDto): Seen {
  return {
    state: chat.state,
    turnStartedAt: chat.turnStartedAt,
    asked: new Set(chat.items.flatMap((item) => (item.permission ? [item.permission.requestId] : []))),
    sides: Object.fromEntries(Object.entries(chat.sides ?? {}).map(([anchor, side]) => [anchor, side.state])),
  };
}

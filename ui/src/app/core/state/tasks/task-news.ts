import { DestroyRef, Service, inject } from '@angular/core';
import { AppState } from '../../models/app-state';
import { ChatDto } from '../../models/chat';
import { TaskDto } from '../../models/task';
import { AppStore } from '../app-store';
import { ChatStore } from '../chat/chat-store';
import { Listeners } from '../listeners';

/**
 * What may have changed:
 * - files: what is in the Task's worktrees, so its changes, its documents and the progress read from its files.
 * - messages: what the person sent, and with it the attachments.
 * - comments: the review comments.
 * - usage: the recorded time, tokens and cost.
 */
export type News = 'files' | 'messages' | 'comments' | 'usage';

/** The least time between two reports about one Task, as an agent at work can cause several a second. Reading files runs git in every repo. */
const GAPS: Record<News, number> = { files: 3000, messages: 0, comments: 0, usage: 10_000 };

/** Kinds of tool call that change no file. Any other can, a shell command above all. */
const HARMLESS = new Set(['read', 'search', 'fetch', 'think', 'switch_mode']);

/** The part of a transcript that tells whether something has changed since the one before. */
interface ChatMark {
  busy: boolean;
  turnStartedAt: number;
  /** Tool calls that are over and may have changed a file. */
  calls: number;
  messages: number;
  usage: string;
}
interface TaskMark {
  counts: string;
  unsent: number;
  working: boolean;
  done: boolean;
}

/**
 * Says when to ask the plugin again. It pushes chats and the state, but not the lists that are read from disk or git; what it does push shows when those may have changed.
 * With this no screen has to ask on a timer.
 */
@Service()
export class TaskNews {
  private readonly app = inject(AppStore);
  private readonly chats = inject(ChatStore);
  private readonly listeners: Record<News, Listeners<[taskId: string]>> = {
    files: new Listeners(),
    messages: new Listeners(),
    comments: new Listeners(),
    usage: new Listeners(),
  };
  private readonly chatMarks = new Map<string, ChatMark>();
  private taskMarks: Map<string, TaskMark> | null = null;
  /** When each thing was last told, and what is still to be told, by kind and Task ID. */
  private readonly toldAt = new Map<string, number>();
  private readonly waiting = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    for (const [id, chat] of Object.entries(this.chats.chats())) if (chat) this.chatMarks.set(id, markOf(chat));
    const state = this.app.state();
    if (state) this.compareTasks(state);
    const destroyed = inject(DestroyRef);
    destroyed.onDestroy(this.chats.onReceive((id, chat) => this.compareChat(id, chat)));
    destroyed.onDestroy(this.app.onReceive((state) => this.compareTasks(state)));
    destroyed.onDestroy(() => this.waiting.forEach((timer) => clearTimeout(timer)));
  }

  /** Calls back with the ID of a Task each time that may have changed. Returns a function that stops it. */
  on(news: News, listener: (taskId: string) => void): () => void {
    return this.listeners[news].add(listener);
  }

  /** For something done here that the plugin may not push, or not at once. */
  report(news: News, taskId: string): void {
    this.tell(news, taskId, true);
  }

  private compareChat(id: string, chat: ChatDto): void {
    const before = this.chatMarks.get(id);
    const now = markOf(chat);
    this.chatMarks.set(id, now);
    // The first time there is nothing to compare with, except that the state may have said that the agent was at work.
    const wasBusy = before ? before.busy : this.taskMarks?.get(id)?.working;
    // A short turn can start and end between two pushes.
    const missedTurn = !!before && now.turnStartedAt !== before.turnStartedAt;
    if (!now.busy && (wasBusy || missedTurn)) {
      this.tell('files', id, true);
      this.tell('usage', id, true);
    }
    if (!before) return;
    if (now.calls > before.calls) this.tell('files', id);
    if (now.messages !== before.messages) this.tell('messages', id);
    if (now.usage !== before.usage) this.tell('usage', id);
  }

  private compareTasks(state: AppState): void {
    const before = this.taskMarks;
    this.taskMarks = new Map(state.tasks.map((task) => [task.id, taskMarkOf(task)]));
    if (!before) return;
    for (const task of state.tasks) {
      const was = before.get(task.id);
      const now = this.taskMarks.get(task.id)!;
      if (!was) this.tell('usage', task.id);
      else {
        // An agent in a terminal has no chat to follow.
        const stopped = task.inTerminal && was.working && !now.working;
        if (was.counts !== now.counts || stopped) this.tell('files', task.id, true);
        if (was.unsent !== now.unsent) this.tell('comments', task.id);
        if (was.done !== now.done || stopped) this.tell('usage', task.id, true);
      }
    }
    for (const id of before.keys())
      if (!this.taskMarks.has(id)) {
        this.chatMarks.delete(id);
        this.tell('usage', id);
      }
  }

  /** At once, unless it was told a moment ago: then when the gap is over. [final] does not wait, as nothing may follow it. */
  private tell(news: News, id: string, final = false): void {
    const key = news + ' ' + id;
    const wait = (this.toldAt.get(key) ?? -Infinity) + GAPS[news] - Date.now();
    if (!final && wait > 0) {
      if (!this.waiting.has(key))
        this.waiting.set(
          key,
          setTimeout(() => this.tellNow(news, id), wait),
        );
      return;
    }
    this.tellNow(news, id);
  }

  private tellNow(news: News, id: string): void {
    const key = news + ' ' + id;
    clearTimeout(this.waiting.get(key));
    this.waiting.delete(key);
    this.toldAt.set(key, Date.now());
    this.listeners[news].tell(id);
  }
}

function markOf({ state, turnStartedAt, items, usage }: ChatDto): ChatMark {
  return {
    busy: state === 'WORKING' || state === 'WAITING',
    turnStartedAt,
    calls: items.filter(
      (item) =>
        item.kind === 'tool' &&
        (item.status === 'completed' || item.status === 'failed') &&
        !HARMLESS.has(item.toolKind),
    ).length,
    messages: items.filter((item) => item.kind === 'user').length,
    usage: `${usage?.totalTokens}/${usage?.cost}`,
  };
}

function taskMarkOf({ repos, unsentComments, status }: TaskDto): TaskMark {
  return {
    counts: repos
      .map((repo) => `${repo.repoId}:${repo.changed}/${repo.ahead}/${repo.uncommitted}/${repo.pushed}/${repo.merged}`)
      .join(),
    unsent: unsentComments,
    working: status === 'WORKING',
    done: status === 'DONE',
  };
}

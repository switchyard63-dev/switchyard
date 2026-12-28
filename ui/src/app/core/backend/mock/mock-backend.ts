import { CommandName, RequestOf, ReplyOf } from '../commands';
import { AppState } from '../../models/app-state';
import { ChatDto } from '../../models/chat';
import { RepoDto } from '../../models/workspace';
import { chatHandlers } from './chat-handlers';
import { documentHandlers } from './document-handlers';
import { folderHandlers } from './folder-handlers';
import { ghostHandlers } from './ghost-handlers';
import { Emit, Handlers, MockStore } from './mock-store';
import { repoHandlers } from './repo-handlers';
import { reviewHandlers } from './review-handlers';
import { runHandlers } from './run-handlers';
import { sampleChat } from './sample-chat';
import { sampleState } from './sample-state';
import { sampleTasks } from './sample-tasks';
import { settingsHandlers } from './settings-handlers';
import { taskHandlers } from './task-handlers';

/** Fake plugin for running the UI in a normal browser. Only the calls the screens need. */
export class MockBackend implements MockStore {
  subagentModel = '';
  /** Repo "r9" is one with no commits yet. */
  readonly emptyRepos = new Set<string>(['r9']);
  readonly prepared: MockStore['prepared'] = [];
  readonly state: AppState = sampleState();
  readonly chats: Record<string, ChatDto> = {};
  private readonly handlers: Handlers;

  constructor(readonly emit: Emit) {
    this.state.tasks = sampleTasks(this.demoRepos());
    this.handlers = {
      ...repoHandlers(this),
      ...folderHandlers(this),
      ...taskHandlers(this),
      ...runHandlers(this),
      ...reviewHandlers(this),
      ...chatHandlers(this),
      ...ghostHandlers(this),
      ...documentHandlers(),
      ...settingsHandlers(this),
    };
  }

  chatFor(id: string): ChatDto {
    return (this.chats[id] ??= sampleChat(id));
  }

  demoRepos(): RepoDto[] {
    return this.state.workspaces[0]?.repos ?? [];
  }

  // The browser tests replace this method to watch or refuse a command.
  handle<Name extends CommandName>(type: Name, payload: RequestOf<Name>): Promise<unknown> {
    // Anything thrown while answering makes the promise fail, as a refusal by the plugin does.
    return new Promise((resolve) => resolve(this.answer(type, payload)));
  }

  private answer<Name extends CommandName>(type: Name, payload: RequestOf<Name>): ReplyOf<Name> | null {
    const handler: Handlers[Name] = this.handlers[type];
    if (handler) return handler(payload);
    // A command the mock does not act out.
    this.emit('state', this.state);
    return null;
  }
}

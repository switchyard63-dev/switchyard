import { CommandName, EventName, Events, RequestOf, ReplyOf } from '../commands';
import { AppState } from '../../models/app-state';
import { ChatDto } from '../../models/chat';
import { RepoDto } from '../../models/workspace';

export type Emit = <Name extends EventName>(event: Name, payload: Events[Name]) => void;

/** What a command handler reads and changes. */
export interface MockStore {
  readonly state: AppState;
  /** The chats opened so far, by Task or ghost id. */
  readonly chats: Record<string, ChatDto>;
  chatFor(id: string): ChatDto;
  readonly emit: Emit;
  /** The repos of the first Workspace, which all the example Tasks belong to. */
  demoRepos(): RepoDto[];
  /** Repos the mock treats as having no commits yet. */
  readonly emptyRepos: Set<string>;
  /** What the dialogs asked the backend to prepare. Read by the e2e. */
  readonly prepared: { path: string; includeFiles: boolean; prepare: boolean }[];
  subagentModel: string;
}

/** The commands an area answers. */
export type Handlers = { [Name in CommandName]?: (payload: RequestOf<Name>) => ReplyOf<Name> };

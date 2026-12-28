import { Status } from './task';
import { StatsDto, UsageDto } from './usage';

export interface GhostDto {
  id: string;
  agent: 'copilot' | 'claude';
  agentLabel: string;
  createdAt: number;
}
/** What the chat needs to know about whatever it is showing: a Task, or a ghost chat. */
export interface ChatSubject {
  id: string;
  agentLabel: string;
  /** No repos, no context, and not a Task. */
  ghost?: boolean;
  status?: Status;
  inTerminal?: boolean;
}
/** A ghost chat as the UI shows it, named after its first question. */
export interface GhostChat extends GhostDto, ChatSubject {
  title: string;
  ghost: true;
}
export type ChatState = 'STOPPED' | 'STARTING' | 'READY' | 'WORKING' | 'WAITING' | 'ERROR';
export interface PermissionOption {
  optionId: string;
  name: string;
  kind: string;
}
export interface DiffDto {
  path: string;
  line: number;
  added: number;
  removed: number;
  isNew: boolean;
  lines: {
    t: ' ' | '+' | '-';
    text: string;
  }[];
}
export interface ChatItemDto {
  id: string;
  kind: 'user' | 'agent' | 'thought' | 'tool' | 'plan' | 'notice';
  text: string;
  title: string;
  toolKind: string;
  status: string;
  output: string;
  diffs: DiffDto[];
  locations: string[];
  entries: {
    content: string;
    status: string;
    startedAt: number | null;
    doneAt: number | null;
  }[];
  permission: {
    requestId: string | number;
    options: PermissionOption[];
  } | null;
  /** 0 for anything but a tool call. */
  startedAt: number;
  doneAt: number | null;
  subagent: boolean;
  agentType: string;
  desc: string;
  parentId: string | null;
}
/** A side thread: a read-only agent session answering questions about one chat message. */
export interface SideDto {
  state: ChatState;
  error: string | null;
  items: {
    id: string;
    kind: 'user' | 'agent' | 'notice';
    text: string;
  }[];
}
/** While no agent has run for the chat, the plugin leaves out `commands`, `usage` and `stats`. */
export interface ChatDto {
  /** By the id of the message each thread branches from. */
  sides: Record<string, SideDto>;
  stats?: StatsDto;
  usage?: UsageDto;
  state: ChatState;
  sessionId: string | null;
  turnStartedAt: number;
  error: string | null;
  items: ChatItemDto[];
  commands?: {
    name: string;
    description: string;
    hint: string;
  }[];
}

const INTERRUPTION = /^\s*\[Request interrupted[^\]]*\]\s*$/i;

/** The line the plugin, or the agent itself, puts in a transcript when the user stops a reply. */
export function isInterruption(text: string): boolean {
  return INTERRUPTION.test(text);
}
/** The agent is in the middle of a turn, so a new message has to wait. */
export function isBusy(state: ChatState | undefined): boolean {
  return state === 'WORKING' || state === 'WAITING' || state === 'STARTING';
}

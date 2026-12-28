import { ChatDto, ChatItemDto } from '../../core/models/chat';
import { TaskDto } from '../../core/models/task';
import { TaskUsageDto, contextPercent } from '../../core/models/usage';

const RECENT_STEPS = 3;
const LONGEST_REPLY = 230;

/** What the Dashboard says about one Task. */
export interface CardFacts {
  task: TaskDto;
  /** What the agent is doing this moment, or empty when it is not working. */
  live: string;
  /** What to say when it is not. */
  quiet: string;
  /** The agent wants an answer or a permission. */
  asks: boolean;
  model: string;
  /** The start of its last reply, without Markdown. */
  reply: string;
  plan: { done: number; total: number };
  /** Its last steps, newest first. */
  recent: ChatItemDto[];
  turns: number;
  tokens: number;
  cost: number | null;
  /** How full its context window is, from 0 to 100, or null when the agent did not say. */
  context: number | null;
}

function plain(markdown: string): string {
  const text = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[`*_#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > LONGEST_REPLY ? text.slice(0, LONGEST_REPLY - 3) + '…' : text;
}

function doingNow(chat: ChatDto | undefined, step: ChatItemDto | undefined): string {
  if (chat?.state === 'STARTING') return 'Starting the agent…';
  if (chat?.state !== 'WORKING') return '';
  return step ? step.title || step.toolKind : 'Thinking…';
}

function whenQuiet(task: TaskDto, chat: ChatDto | undefined, asks: boolean): string {
  if (asks) return 'Needs your answer or permission';
  if (task.status === 'WAITING') return 'Agent has replied. Send the next message when you are ready.';
  return chat ? 'Idle' : 'Open the task to start its agent';
}

/** Figures come from the chat that is open, and otherwise from what the plugin recorded earlier. */
export function cardFacts(task: TaskDto, chat: ChatDto | undefined, past: TaskUsageDto | undefined): CardFacts {
  const newestFirst = [...(chat?.items ?? [])].reverse();
  const steps = newestFirst.filter((item) => item.kind === 'tool' && !item.subagent);
  const running = steps.find((item) => item.status === 'in_progress' || item.status === 'pending');
  const plan = newestFirst.find((item) => item.kind === 'plan')?.entries ?? [];
  const usage = chat?.usage ?? null;
  const asks = chat ? chat.state === 'WAITING' : task.status === 'WAITING';
  return {
    task,
    live: doingNow(chat, running),
    quiet: whenQuiet(task, chat, asks),
    asks,
    model: usage?.model ?? past?.model ?? '',
    reply: plain(newestFirst.find((item) => item.kind === 'agent' && item.text.trim())?.text ?? ''),
    plan: { done: plan.filter((entry) => entry.status === 'completed').length, total: plan.length },
    recent: steps.filter((item) => item !== running).slice(0, RECENT_STEPS),
    turns: chat?.stats?.turns.length ?? past?.turns ?? 0,
    tokens: usage?.totalTokens ?? past?.totalTokens ?? 0,
    cost: usage?.cost ?? past?.cost ?? null,
    context: contextPercent(usage),
  };
}

const RANK: Partial<Record<TaskDto['status'], number>> = { WAITING: 1, WORKING: 2, ERROR: 3 };
const rank = (card: CardFacts) => (card.asks ? 0 : (RANK[card.task.status] ?? 4));

/** Those that need the person first, then by how much is going on, then the newest. */
export const byUrgency = (first: CardFacts, second: CardFacts): number =>
  rank(first) - rank(second) || second.task.createdAt - first.task.createdAt;

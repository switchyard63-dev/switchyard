import { ChatDto } from '../../models/chat';
import { sampleChatItems } from './sample-chat-items';
import { sampleStats } from './sample-stats';

/** How each example Task's chat stands, and how many turns it has had. Any other id gets the last. */
const STANDING: Record<string, { state: ChatDto['state']; turns: number }> = {
  t1: { state: 'WORKING', turns: 5 },
  t2: { state: 'WAITING', turns: 9 },
};

export function sampleChat(id: string): ChatDto {
  const { state, turns } = STANDING[id] ?? { state: 'READY', turns: 3 };
  return {
    state,
    sessionId: 's1',
    turnStartedAt: Date.now() - 42000,
    error: null,
    sides: {},
    stats: sampleStats(turns),
    usage: sampleChatUsage(),
    commands: sampleCommands(),
    items: sampleChatItems(id),
  };
}

function sampleChatUsage(): ChatDto['usage'] {
  return {
    effortId: 'medium',
    efforts: [
      { id: 'low', name: 'Low', description: null },
      { id: 'medium', name: 'Medium', description: null },
      { id: 'high', name: 'High', description: null },
      { id: 'xhigh', name: 'Extra high', description: null },
      { id: 'max', name: 'Max', description: null },
    ],
    model: 'Claude Sonnet 4.5',
    modelId: 'sonnet',
    models: [
      {
        id: 'default',
        name: 'Default (recommended)',
        description: 'Opus 4.1 for complex work, Sonnet 4.5 for the rest',
      },
      { id: 'sonnet', name: 'Claude Sonnet 4.5', description: 'Best for everyday tasks' },
      { id: 'opus', name: 'Claude Opus 4.1', description: 'Most capable, for complex reasoning' },
      { id: 'haiku', name: 'Claude Haiku 4.5', description: 'Fastest, for quick answers' },
    ],
    contextUsed: 58000,
    contextSize: 200000,
    inputTokens: 91200,
    outputTokens: 14300,
    totalTokens: 105500,
    cost: 0.42,
    currency: 'USD',
  };
}

function sampleCommands(): ChatDto['commands'] {
  return [
    { name: 'compact', description: 'Summarise the conversation to free context', hint: '' },
    { name: 'review', description: 'Review the changes', hint: 'what to review' },
    { name: 'init', description: 'Create project instructions', hint: '' },
  ];
}

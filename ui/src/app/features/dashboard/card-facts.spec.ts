import { aChat, aChatItem, aTask } from '../../../testing/fixtures';
import { ChatDto } from '../../core/models/chat';
import { TaskUsageDto } from '../../core/models/usage';
import { byUrgency, cardFacts } from './card-facts';

const tool = (id: string, status: string) => aChatItem({ id, kind: 'tool', title: 'Step ' + id, status });
const past: TaskUsageDto = {
  inputTokens: 1,
  outputTokens: 1,
  totalTokens: 700,
  cost: 0.5,
  workingMs: 0,
  waitingMs: 0,
  turns: 4,
  toolCalls: 0,
  subagents: 0,
  sessions: 1,
  model: 'Swift',
};

describe('what the Dashboard says about a Task', () => {
  it.each<[string, Partial<ChatDto>, string]>([
    [
      'the step that is running',
      { state: 'WORKING', items: [tool('a', 'in_progress'), tool('b', 'completed')] },
      'Step a',
    ],
    ['that it thinks, between steps', { state: 'WORKING', items: [tool('a', 'completed')] }, 'Thinking…'],
    ['that the agent starts', { state: 'STARTING' }, 'Starting the agent…'],
    ['nothing while it is idle', {}, ''],
  ])('is %s', (_, chat, live) => expect(cardFacts(aTask(), aChat(chat), undefined).live).toBe(live));

  it('tells a question from a finished reply', () => {
    const waiting = aTask({ status: 'WAITING' });
    expect(cardFacts(waiting, aChat({ state: 'WAITING' }), undefined)).toMatchObject({
      asks: true,
      quiet: 'Needs your answer or permission',
    });
    expect(cardFacts(waiting, aChat(), undefined)).toMatchObject({
      asks: false,
      quiet: 'Agent has replied. Send the next message when you are ready.',
    });
    expect(cardFacts(aTask(), undefined, undefined).quiet).toBe('Open the task to start its agent');
  });

  it('has the last three steps, newest first, without the running one', () => {
    const items = ['a', 'b', 'c', 'd'].map((id) => tool(id, 'completed'));
    const facts = cardFacts(aTask(), aChat({ items: [...items, tool('e', 'pending')] }), undefined);
    expect(facts.recent.map((item) => item.id)).toEqual(['d', 'c', 'b']);
  });

  it('gives the last reply without Markdown, and cuts a long one', () => {
    const reply = (text: string) => cardFacts(aTask(), aChat({ items: [aChatItem({ text })] }), undefined).reply;
    expect(reply('# Done\n\n```ts\nconst a = 1;\n```\nThe **test** passes.')).toBe('Done The test passes.');
    expect(reply('x'.repeat(300))).toHaveLength(228);
  });

  it('takes the figures from the open chat, and else from what was recorded', () => {
    const usage = { totalTokens: 90, contextUsed: 50, contextSize: 200 };
    expect(cardFacts(aTask(), aChat({ usage }), past)).toMatchObject({ tokens: 90, cost: 0.5, context: 25, turns: 4 });
    expect(cardFacts(aTask(), undefined, past)).toMatchObject({ tokens: 700, model: 'Swift', context: null });
  });

  it('puts what needs the person first, and the newest first among equals', () => {
    const cards = [
      cardFacts(aTask({ id: 'idle' }), undefined, undefined),
      cardFacts(aTask({ id: 'working', status: 'WORKING' }), undefined, undefined),
      cardFacts(aTask({ id: 'newer', createdAt: 5 }), undefined, undefined),
      cardFacts(aTask({ id: 'asks', status: 'WORKING' }), aChat({ state: 'WAITING' }), undefined),
    ];
    expect(cards.sort(byUrgency).map((card) => card.task.id)).toEqual(['asks', 'working', 'newer', 'idle']);
  });
});

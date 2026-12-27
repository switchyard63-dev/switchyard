import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../testing/fake-bridge';
import { aChat, aTask, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { ChatDto, ChatSubject } from '../../core/models/chat';
import { ChatStore } from '../../core/state/chat-store';
import { LayoutStore } from '../../core/state/layout-store';
import { MessageQueue } from '../../core/state/message-queue';
import { Notifications } from '../../core/state/notifications';
import { OwnCommands } from './own-commands';

describe("Switchyard's own command", () => {
  const task = aTask();
  const ghost: ChatSubject = { id: 'g1', agentLabel: 'Claude Code', ghost: true };
  let bridge: FakeBridge;

  async function run(name: string, chat: Partial<ChatDto> = {}, subject: ChatSubject = task): Promise<boolean> {
    bridge = new FakeBridge()
      .answer('getState', anAppState({ tasks: [task] }))
      .answer('chatGet', aChat(chat))
      .answer('chatOpen', aChat())
      .answer('openTask', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    await TestBed.inject(ChatStore).load(subject.id);
    return TestBed.inject(OwnCommands).run(name, subject);
  }
  const said = () => TestBed.inject(Notifications).messages().at(-1)?.text;
  const sideTab = () => TestBed.inject(LayoutStore).sideTabRequest();

  it.each(['model', 'effort'])('/%s opens the Models tab', async (name) => {
    expect(await run(name)).toBe(true);
    expect(sideTab()).toEqual({ taskId: 't1', tab: 'models' });
  });

  it('/model points to the pickers in a ghost chat, which has no Models tab', async () => {
    expect(await run('model', {}, ghost)).toBe(true);
    expect(sideTab()).toBeNull();
    expect(said()).toContain('pickers under the message box');
  });

  it.each(['clear', 'new'])('/%s starts a new conversation when the agent is ready', async (name) => {
    expect(await run(name)).toBe(true);
    expect(bridge.callsTo('chatOpen')).toEqual([{ taskId: 't1', fresh: true }]);
  });

  it('/clear waits in the queue while the agent works', async () => {
    expect(await run('clear', { state: 'WORKING' })).toBe(true);
    expect(bridge.callsTo('chatOpen')).toEqual([]);
    expect(TestBed.inject(MessageQueue).queue()['t1']).toMatchObject([{ text: '/clear' }]);
    expect(said()).toBe('Queued: a new conversation starts when the agent is ready.');
  });

  it('/terminal goes on in the terminal', async () => {
    expect(await run('terminal')).toBe(true);
    expect(bridge.callsTo('openTask')).toEqual([{ taskId: 't1', mode: 'auto' }]);
  });

  it('/context says what the agent has used', async () => {
    const usage = { model: 'Deep', contextUsed: 50_000, contextSize: 200_000, totalTokens: 1_500, cost: 0.5 };
    expect(await run('context', { usage })).toBe(true);
    expect(said()).toBe('Deep · 25% of 200k context · 1.5k tokens · $0.500');
  });

  it('/usage says so when the agent has reported nothing', async () => {
    expect(await run('usage', { usage: {} })).toBe(true);
    expect(said()).toBe('The agent has not reported any usage yet.');
  });

  it('is not made up for a name it does not have', async () => {
    expect(await run('compact')).toBe(false);
  });
});

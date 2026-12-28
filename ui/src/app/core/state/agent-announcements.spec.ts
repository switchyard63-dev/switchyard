import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../testing/fake-bridge';
import { aChat, aChatItem, aTask, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../backend/bridge';
import { ChatDto } from '../models/chat';
import { TaskDto } from '../models/task';
import { AgentAnnouncements } from './agent-announcements';
import { Announcer } from './announcer';

describe('Agent announcements', () => {
  let bridge: FakeBridge;
  const push = (chat: Partial<ChatDto>, taskId = 't1') => bridge.send('chat', { taskId, chat: aChat(chat) });
  const asks = (...ids: string[]) =>
    ids.map((requestId) => aChatItem({ id: requestId, kind: 'tool', permission: { requestId, options: [] } }));

  function pushTask(task: Partial<TaskDto>): void {
    bridge.send('state', anAppState({ tasks: [aTask(task)] }));
    TestBed.tick();
  }
  /** What has been said since the last time. */
  function said(): string[] {
    vi.advanceTimersByTime(100);
    const texts = TestBed.inject(Announcer)
      .announcements()
      .map((announcement) => (announcement.how === 'alert' ? '! ' : '') + announcement.text);
    vi.advanceTimersByTime(3000);
    return texts;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    bridge = new FakeBridge().answer('getState', anAppState({ tasks: [aTask()] })).answer('chatGet', aChat());
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    TestBed.inject(AgentAnnouncements);
    pushTask({});
  });
  afterEach(() => vi.useRealTimers());

  it('say once that a reply is finished, and nothing while it streams', () => {
    for (const text of ['I', 'I have', 'I have done'])
      push({ state: 'WORKING', turnStartedAt: 5, items: [aChatItem({ text })] });
    expect(said()).toEqual([]);
    push({ state: 'READY', turnStartedAt: 5 });
    push({ state: 'READY', turnStartedAt: 5 });
    expect(said()).toEqual(['TB-1: the agent has finished its reply.']);
  });

  it('do not miss a reply so short that no push shows the agent working', () => {
    push({ state: 'READY', turnStartedAt: 5 });
    expect(said()).toEqual([]);
    push({ state: 'READY', turnStartedAt: 9 });
    expect(said()).toEqual(['TB-1: the agent has finished its reply.']);
  });

  it('say that the agent stopped when it was stopped, and not that it finished', () => {
    const asked = aChatItem({ id: 'u1', kind: 'user', text: 'Go' });
    const stopped = aChatItem({ id: 'n1', kind: 'notice', text: '[Request interrupted by user]' });
    const late = aChatItem({ id: 'a1', text: 'One last word' });
    push({ state: 'WORKING', turnStartedAt: 5, items: [asked] });
    push({ state: 'WORKING', turnStartedAt: 5, items: [asked, stopped] });
    expect(said()).toEqual([]);
    push({ state: 'READY', turnStartedAt: 5, items: [asked, stopped, late] });
    expect(said()).toEqual(['TB-1: the agent stopped.']);

    const again = aChatItem({ id: 'u2', kind: 'user', text: 'Go on' });
    push({ state: 'WORKING', turnStartedAt: 9, items: [asked, stopped, late, again] });
    push({ state: 'READY', turnStartedAt: 9, items: [asked, stopped, late, again] });
    expect(said()).toEqual(['TB-1: the agent has finished its reply.']);
  });

  it('do not call an agent that has just started finished', () => {
    push({ state: 'STARTING' });
    push({ state: 'READY' });
    expect(said()).toEqual([]);
  });

  it('say once for each question that the agent needs an answer', () => {
    push({ state: 'WORKING' });
    push({ state: 'WAITING', items: asks('a') });
    push({ state: 'WAITING', items: asks('a') });
    expect(said()).toEqual(['TB-1: the agent needs your answer.']);
    push({ state: 'WAITING', items: asks('a', 'b') });
    expect(said()).toEqual(['TB-1: the agent needs your answer.']);
    push({ state: 'WAITING', items: asks('b') });
    expect(said()).toEqual([]);
  });

  it('interrupt to say that the agent failed, and why', () => {
    push({ state: 'WORKING' });
    push({ state: 'ERROR', error: 'Exit code 1' });
    push({ state: 'ERROR', error: 'Exit code 1' });
    expect(said()).toEqual(['! TB-1: the agent failed. Exit code 1']);
  });

  it('say that a side thread has an answer', () => {
    const side = (state: 'WORKING' | 'READY') => ({ sides: { a1: { state, error: null, items: [] } } });
    push({ state: 'READY', ...side('WORKING') });
    push({ state: 'READY', ...side('READY') });
    push({ state: 'READY', ...side('READY') });
    expect(said()).toEqual(['TB-1: the side thread has an answer.']);
  });

  it('name a ghost chat by its first question', () => {
    const items = [aChatItem({ kind: 'user', text: 'Explain git stash' })];
    push({ state: 'WORKING', items }, 'g1');
    push({ state: 'READY', items }, 'g1');
    expect(said()).toEqual(['Ghost chat Explain git stash: the agent has finished its reply.']);
  });

  it('go by the status of a Task whose agent runs in a terminal', () => {
    pushTask({ inTerminal: true, status: 'WORKING' });
    pushTask({ inTerminal: true, status: 'WAITING' });
    pushTask({ inTerminal: true, status: 'WAITING' });
    expect(said()).toEqual(['TB-1: the agent is waiting for you.']);
  });

  it('leave a Task with a chat to its chat', () => {
    pushTask({ status: 'WORKING' });
    pushTask({ status: 'WAITING' });
    expect(said()).toEqual([]);
  });
});

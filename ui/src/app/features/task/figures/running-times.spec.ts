import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, getByText } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../../testing/fake-bridge';
import { aChat, aChatItem, aTask } from '../../../../testing/fixtures';
import { Bridge } from '../../../core/backend/bridge';
import { Chat } from '../../chat/chat';
import { ChatDto } from '../../../core/models/chat';
import { TaskDto } from '../../../core/models/task';
import { ChatStore } from '../../../core/state/chat/chat-store';
import { Subagents } from '../panels/subagents';
import { TaskView } from '../task-view';

describe('Times of work still running', () => {
  let bridge: FakeBridge;

  beforeEach(() => vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] }));
  afterEach(() => vi.useRealTimers());

  async function show<Shown>(component: Type<Shown>, chat: ChatDto): Promise<ComponentFixture<Shown>> {
    bridge = new FakeBridge()
      .answer('chatGet', chat)
      .answer('getChanges', [])
      .answer('getComments', [])
      .answer('fileProgress', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    await TestBed.inject(ChatStore).load('t1');
    const fixture = TestBed.createComponent(component);
    fixture.componentRef.setInput('task', aTask() satisfies TaskDto);
    await settle(fixture);
    return fixture;
  }

  async function wait(fixture: ComponentFixture<unknown>, ms: number): Promise<void> {
    vi.advanceTimersByTime(ms);
    await settle(fixture);
  }

  const page = (fixture: ComponentFixture<unknown>) => fixture.nativeElement as HTMLElement;

  it('count up in the chat while the agent works, and need no clock once it is done', async () => {
    const chat = await show(Chat, aChat({ state: 'WORKING', turnStartedAt: Date.now() - 42_000 }));
    expect(getByText(page(chat), 'Working for 42s')).toBeTruthy();
    await wait(chat, 3000);
    expect(getByText(page(chat), 'Working for 45s')).toBeTruthy();
    bridge.send('chat', { taskId: 't1', chat: aChat() });
    await settle(chat);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('count up for a sub-agent, and stop when it ends', async () => {
    const running = aChatItem({ kind: 'tool', subagent: true, status: 'in_progress', startedAt: Date.now() - 5000 });
    const agents = await show(Subagents, aChat({ items: [running] }));
    expect(getByText(page(agents), /5s/)).toBeTruthy();
    await wait(agents, 2000);
    expect(getByText(page(agents), /7s/)).toBeTruthy();
    bridge.send('chat', {
      taskId: 't1',
      chat: aChat({ items: [{ ...running, status: 'completed', doneAt: Date.now() }] }),
    });
    await settle(agents);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('count up for the current step of a plan', async () => {
    const step = { content: 'Write the form', status: 'in_progress', startedAt: Date.now() - 5000, doneAt: null };
    const plan = { ...aChatItem({ kind: 'plan' }), entries: [{ ...step, priority: '' }] };
    const task = await show(TaskView, aChat({ items: [plan] }));
    getByRole(page(task), 'tab', { name: /^Progress/ }).click();
    await settle(task);
    expect(getByText(page(task), '5s')).toBeTruthy();
    await wait(task, 2000);
    expect(getByText(page(task), '7s')).toBeTruthy();
  });
});

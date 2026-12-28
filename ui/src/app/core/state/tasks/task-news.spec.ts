import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../../testing/fake-bridge';
import { aChat, aChatItem, aTask, aTaskRepo, anAppState } from '../../../../testing/fixtures';
import { Bridge } from '../../backend/bridge';
import { ChatDto } from '../../models/chat';
import { TaskDto } from '../../models/task';
import { News, TaskNews } from './task-news';

describe('News about a Task', () => {
  let bridge: FakeBridge;
  let heard: string[];
  const push = (chat: Partial<ChatDto>, taskId = 't1') => bridge.send('chat', { taskId, chat: aChat(chat) });
  const tasksAre = (...tasks: Partial<TaskDto>[]) =>
    bridge.send('state', anAppState({ tasks: tasks.map((task) => aTask(task)) }));
  const calls = (...kinds: string[]) =>
    kinds.map((toolKind, index) => aChatItem({ id: `c${index}`, kind: 'tool', toolKind, status: 'completed' }));
  /** What was told since the last time. */
  const since = () => heard.splice(0);

  beforeEach(() => {
    vi.useFakeTimers();
    bridge = new FakeBridge().answer('chatGet', aChat());
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    const news = TestBed.inject(TaskNews);
    heard = [];
    for (const kind of ['files', 'messages', 'comments', 'usage'] satisfies News[])
      news.on(kind, (id) => heard.push(`${kind} ${id}`));
    tasksAre({});
    push({ state: 'WORKING', turnStartedAt: 5 });
    since();
  });
  afterEach(() => vi.useRealTimers());

  it('is none while the agent only talks or reads', () => {
    push({ state: 'WORKING', turnStartedAt: 5, items: [aChatItem({ text: 'Let me look' })] });
    push({ state: 'WORKING', turnStartedAt: 5, items: calls('read', 'search', 'fetch', 'think') });
    expect(since()).toEqual([]);
  });

  it.each(['edit', 'delete', 'move', 'execute', 'other'])(
    'comes when a call that may change files ends: %s',
    (kind) => {
      const call = calls(kind)[0]!;
      push({ state: 'WORKING', turnStartedAt: 5, items: [{ ...call, status: 'in_progress' }] });
      expect(since()).toEqual([]);
      push({ state: 'WORKING', turnStartedAt: 5, items: [call] });
      expect(since()).toEqual(['files t1']);
    },
  );

  it('comes at most every three seconds as the agent edits, and the last edit is not missed', () => {
    for (let i = 1; i <= 10; i++) {
      push({ state: 'WORKING', turnStartedAt: 5, items: calls(...Array<string>(i).fill('edit')) });
      vi.advanceTimersByTime(200);
    }
    expect(since()).toEqual(['files t1']);
    vi.advanceTimersByTime(1000);
    expect(since()).toEqual(['files t1']);
    vi.advanceTimersByTime(60_000);
    expect(since()).toEqual([]);
  });

  it('comes at once when the agent stops working, in place of what was still to come', () => {
    push({ state: 'WORKING', turnStartedAt: 5, items: calls('edit') });
    push({ state: 'WORKING', turnStartedAt: 5, items: calls('edit', 'edit') });
    since();
    push({ state: 'READY', turnStartedAt: 5, items: calls('edit', 'edit') });
    expect(since()).toEqual(['files t1', 'usage t1']);
    vi.advanceTimersByTime(60_000);
    push({ state: 'READY', turnStartedAt: 5, items: calls('edit', 'edit') });
    expect(since()).toEqual([]);
  });

  it('does not miss a turn that starts and ends between two pushes', () => {
    push({ state: 'READY', turnStartedAt: 5 });
    since();
    push({ state: 'READY', turnStartedAt: 9 });
    expect(since()).toEqual(['files t1', 'usage t1']);
  });

  it('knows from the state that an agent was at work when its first push says that it has stopped', () => {
    tasksAre({}, { id: 't2', status: 'WORKING' }, { id: 't3' });
    since();
    push({ state: 'READY' }, 't2');
    push({ state: 'READY' }, 't3');
    expect(since()).toEqual(['files t2', 'usage t2']);
  });

  it('comes when the person has sent something, and when the agent has used more', () => {
    push({ state: 'WORKING', turnStartedAt: 5, items: [aChatItem({ kind: 'user' })] });
    expect(since()).toEqual(['messages t1']);
    push({ state: 'WORKING', turnStartedAt: 5, items: [aChatItem({ kind: 'user' })], usage: { totalTokens: 10 } });
    expect(since()).toEqual(['usage t1']);
    push({ state: 'WORKING', turnStartedAt: 5, items: [aChatItem({ kind: 'user' })], usage: { totalTokens: 20 } });
    vi.advanceTimersByTime(9000);
    expect(since()).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(since()).toEqual(['usage t1']);
  });

  it('comes from the state for what has changed there, and only for that', () => {
    const repo = aTaskRepo({ changed: 1 });
    tasksAre({ repos: [repo] });
    since();
    tasksAre({ repos: [repo], statusLabel: 'Something else' });
    expect(since()).toEqual([]);
    tasksAre({ repos: [{ ...repo, changed: 2 }] });
    expect(since()).toEqual(['files t1']);
    tasksAre({ repos: [{ ...repo, changed: 2 }], unsentComments: 1 });
    expect(since()).toEqual(['comments t1']);
    tasksAre({ repos: [{ ...repo, changed: 2 }], unsentComments: 1, status: 'DONE' });
    expect(since()).toEqual(['usage t1']);
  });

  it('comes from the state when an agent in a terminal stops, as it has no chat', () => {
    tasksAre({ inTerminal: true, status: 'WORKING' });
    since();
    tasksAre({ inTerminal: true, status: 'WAITING' });
    expect(since()).toEqual(['files t1', 'usage t1']);
  });
});

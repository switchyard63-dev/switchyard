import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../../testing/fake-bridge';
import { aChat, aTask, anAppState } from '../../../../testing/fixtures';
import { Bridge } from '../../backend/bridge';
import { TaskDto } from '../../models/task';
import { AppStore } from '../app-store';
import { TaskStatuses } from './task-statuses';

describe('Where a Task stands', () => {
  let bridge: FakeBridge;
  let statuses: TaskStatuses;
  beforeEach(() => {
    bridge = new FakeBridge();
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    statuses = TestBed.inject(TaskStatuses);
  });

  const waiting = aTask({ id: 'a', status: 'WAITING', statusLabel: 'Waiting on you' });
  const seen = (task: TaskDto) => [statuses.asks(task), statuses.label(task), statuses.dot(task)];

  it.each([
    ['needs you while its chat has not loaded', null, [true, 'Needs you', 'WAITING']],
    ['needs you when its agent asks something', 'WAITING', [true, 'Needs you', 'WAITING']],
    ['is ready for you when its agent has finished replying', 'READY', [false, 'Ready for you', 'READY']],
  ] as const)('a waiting Task %s', (_what, state, expected) => {
    if (state) bridge.send('chat', { taskId: 'a', chat: aChat({ state }) });
    expect(seen(waiting)).toEqual(expected);
  });

  it('any other Task keeps the plugin’s own words, and an error always needs you', () => {
    bridge.send('chat', { taskId: 'a', chat: aChat() });
    expect(seen(aTask({ id: 'a', status: 'WORKING', statusLabel: 'Working' }))).toEqual([false, 'Working', 'WORKING']);
    expect(seen(aTask({ id: 'a', status: 'ERROR', statusLabel: 'Error' }))).toEqual([true, 'Error', 'ERROR']);
  });

  it('puts it in one of four groups', () => {
    const all = [
      waiting,
      aTask({ id: 'b', status: 'WAITING' }),
      aTask({ id: 'c', status: 'ERROR' }),
      aTask({ id: 'd', status: 'WORKING' }),
      aTask({ id: 'e', status: 'IDLE' }),
      aTask({ id: 'f', status: 'STOPPED' }),
      aTask({ id: 'g', status: 'DONE' }),
      aTask({ id: 'elsewhere', status: 'DONE', workspaceId: 'w2' }),
    ];
    const workspaces = [{ id: 'w1', name: 'Shop', repos: [] }];
    TestBed.inject(AppStore).receive(anAppState({ activeWorkspaceId: 'w1', workspaces, tasks: all }));
    bridge.send('chat', { taskId: 'b', chat: aChat({ state: 'READY' }) });
    const ids = (tasks: TaskDto[]) => tasks.map((task) => task.id).join('');
    expect([statuses.needsYou(), statuses.ready(), statuses.inProgress(), statuses.done()].map(ids)).toEqual([
      'ac',
      'b',
      'def',
      'g',
    ]);
  });
});

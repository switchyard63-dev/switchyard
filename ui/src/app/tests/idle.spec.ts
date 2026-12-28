import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FakeBridge, settle } from '../../testing/fake-bridge';
import { aChat, aTask, aTaskRepo, anAppState } from '../../testing/fixtures';
import { Bridge } from '../core/backend/bridge';
import { CommandName } from '../core/backend/commands';
import { Dashboard } from '../features/dashboard/dashboard';
import { Reviews } from '../features/reviews/reviews';
import { ProjectStats } from '../features/stats/project-stats';

// The plugin pushes the state every few seconds whether or not anything has changed. A screen has to tell the difference.
describe('A page that is left open while nothing happens', () => {
  const tasks = [
    aTask({ id: 't1', status: 'WAITING', repos: [aTaskRepo({ changed: 2 })] }),
    aTask({ id: 't2', status: 'IDLE', repos: [aTaskRepo()] }),
    aTask({ id: 't3', status: 'DONE', repos: [aTaskRepo()] }),
  ];
  const state = anAppState({ activeWorkspaceId: 'w1', workspaces: [{ id: 'w1', name: 'Shop', repos: [] }], tasks });
  let calls: CommandName[];
  let bridge: FakeBridge;
  let fixture: ComponentFixture<unknown>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    bridge = new FakeBridge()
      .answer('getState', state)
      .answer('chatGet', aChat())
      .answer('getChanges', [])
      .answer('projectStats', {})
      .answer('dailyStats', {});
    calls = [];
    const call = bridge.call.bind(bridge);
    vi.spyOn(bridge, 'call').mockImplementation((type, payload) => {
      calls.push(type);
      return call(type, payload);
    });
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
  });
  afterEach(() => vi.useRealTimers());

  async function open(page: Type<unknown>): Promise<void> {
    fixture = TestBed.createComponent(page);
    await settle(fixture);
  }

  it.each([
    ['Dashboard', Dashboard],
    ['Project stats', ProjectStats],
    ['Reviews', Reviews],
  ])('makes no calls for 30 seconds: %s', async (_, page) => {
    await open(page);
    expect(calls.length).toBeGreaterThan(1);
    calls.length = 0;
    for (let second = 0; second < 30; second += 2) {
      vi.advanceTimersByTime(2000);
      bridge.send('state', state);
      bridge.send('chat', { taskId: 't1', chat: aChat() });
      await settle(fixture);
    }
    expect(calls).toEqual([]);
  });

  it('asks on the Dashboard for the chat of each unfinished Task once, also of one that comes later', async () => {
    await open(Dashboard);
    expect(bridge.callsTo('chatGet')).toEqual([{ taskId: 't1' }, { taskId: 't2' }]);
    bridge.send('state', { ...state, tasks: [...tasks, aTask({ id: 't4' })] });
    await settle(fixture);
    expect(bridge.callsTo('chatGet').slice(2)).toEqual([{ taskId: 't4' }]);
  });

  it('asks on Project stats again when an agent finishes a turn', async () => {
    await open(ProjectStats);
    calls.length = 0;
    bridge.send('chat', { taskId: 't2', chat: aChat({ state: 'WORKING', turnStartedAt: 5 }) });
    bridge.send('chat', { taskId: 't2', chat: aChat({ state: 'READY', turnStartedAt: 5 }) });
    await settle(fixture);
    expect(calls).toEqual(['projectStats', 'dailyStats']);
  });
});

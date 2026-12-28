import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../../testing/fake-bridge';
import { aChat, aTask, anAppState } from '../../../../testing/fixtures';
import { Bridge } from '../../backend/bridge';
import { AppStore } from '../app-store';
import { ChatStore } from '../chat/chat-store';
import { TaskGroups } from './task-groups';

describe('TaskGroups', () => {
  let groups: TaskGroups;
  const tasks = [
    aTask({ id: 'asks', ticket: 'TB-1', title: 'Add login', status: 'WAITING' }),
    aTask({ id: 'replied', ticket: 'TB-2', title: 'Order export', branch: 'export', status: 'WAITING' }),
    aTask({ id: 'works', ticket: 'TB-3', title: 'Checkout', branch: 'feature/login', status: 'WORKING' }),
    aTask({ id: 'done', ticket: 'TB-4', title: 'Footer', branch: 'footer', status: 'DONE' }),
    aTask({ id: 'failed', ticket: 'TB-5', title: 'Header', branch: 'header', status: 'ERROR' }),
  ];

  beforeEach(async () => {
    const bridge = new FakeBridge().answer('chatGet', ({ taskId }) =>
      aChat({ state: taskId === 'asks' ? 'WAITING' : 'READY' }),
    );
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    TestBed.inject(AppStore).receive(
      anAppState({ activeWorkspaceId: 'w1', workspaces: [{ id: 'w1', name: 'Shop', repos: [] }], tasks }),
    );
    await TestBed.inject(ChatStore).load('replied');
    groups = TestBed.inject(TaskGroups);
  });

  const shown = () => groups.groups().map((group) => [group.name, group.tasks.map((task) => task.id)]);

  it('puts every Task in one group, by how it stands with the person', () => {
    expect(shown()).toEqual([
      ['Needs you', ['asks', 'failed']],
      ['Ready for you', ['replied']],
      ['In progress', ['works']],
      ['Done', ['done']],
    ]);
  });

  it('keeps the Tasks whose ticket, title or branch has the search in it, in any case', () => {
    groups.search(' LOGIN ');
    expect(shown().map(([, ids]) => ids)).toEqual([['asks'], [], ['works'], []]);
    groups.search('tb-4');
    expect(shown().map(([, ids]) => ids)).toEqual([[], [], [], ['done']]);
  });

  it('is worked out once for everyone who shows it', () => {
    expect(groups.groups()).toBe(groups.groups());
  });
});

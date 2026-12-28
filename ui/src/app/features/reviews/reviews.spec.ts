import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByText } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aChat, aFile, anAppState, aTask, aTaskRepo } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { Reviews } from './reviews';
import { Notifications } from '../../core/state/notifications';
import { ChatDto } from '../../core/models/chat';
import { AppState } from '../../core/models/app-state';
import { TaskRepoDto } from '../../core/models/task';

describe('Reviews', () => {
  let bridge: FakeBridge;
  let fixture: ComponentFixture<Reviews>;

  /** Two open Tasks with one repo each; `second` changes the second Task's repo. */
  const state = (second: Partial<TaskRepoDto> = {}): AppState =>
    anAppState({
      activeWorkspaceId: 'w1',
      workspaces: [{ id: 'w1', name: 'Shop', repos: [] }],
      tasks: [
        aTask({ id: 't1', title: 'Add login', repos: [aTaskRepo({ changed: 1 })] }),
        aTask({ id: 't2', title: 'Fix basket', repos: [aTaskRepo({ changed: 1, ...second })] }),
      ],
    });

  beforeEach(async () => {
    bridge = new FakeBridge()
      .answer('getState', state())
      .answer('getChanges', [{ repoId: 'r1', merged: false, files: [aFile('src/a.ts')] }]);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    fixture = TestBed.createComponent(Reviews);
    await settle(fixture);
  });

  async function push(appState: AppState): Promise<void> {
    bridge.send('state', appState);
    await settle(fixture);
  }

  it("asks for each Task's changes once when it opens", () => {
    expect(getByText(fixture.nativeElement as HTMLElement, 'TB-1 Fix basket')).toBeTruthy();
    expect(bridge.callsTo('getChanges')).toEqual([{ taskId: 't1' }, { taskId: 't2' }]);
  });

  it('asks for nothing when the state is pushed with the same counts', async () => {
    const opened = bridge.callsTo('getChanges').length;
    for (let i = 0; i < 5; i++) await push(state());
    expect(bridge.callsTo('getChanges').slice(opened)).toEqual([]);
  });

  it.each<[string, Partial<TaskRepoDto>]>([
    ['changed files', { changed: 2 }],
    ['commits ahead', { ahead: 1 }],
    ['pushed', { pushed: true }],
    ['merged', { merged: true }],
  ])('refreshes only the Task whose repo moved: %s', async (_, moved) => {
    const opened = bridge.callsTo('getChanges').length;
    bridge.answer('getChanges', [{ repoId: 'r1', merged: false, files: [aFile('src/a.ts'), aFile('src/b.ts')] }]);
    await push(state(moved));
    expect(bridge.callsTo('getChanges').slice(opened)).toEqual([{ taskId: 't2' }]);
    expect(getByText(fixture.nativeElement as HTMLElement, /^2 files ·/)).toBeTruthy();
  });

  it('refreshes the figures of a Task whose agent stops working, although no count has moved', async () => {
    const send = async (chat: ChatDto) => {
      bridge.send('chat', { taskId: 't2', chat });
      await settle(fixture);
    };
    await send(aChat({ state: 'WORKING', turnStartedAt: 5 }));
    const opened = bridge.callsTo('getChanges').length;
    bridge.answer('getChanges', [{ repoId: 'r1', merged: false, files: [aFile('src/a.ts', { added: 31 })] }]);
    await send(aChat({ state: 'READY', turnStartedAt: 5 }));
    expect(bridge.callsTo('getChanges').slice(opened)).toEqual([{ taskId: 't2' }]);
    expect(getByText(fixture.nativeElement as HTMLElement, /^1 file · \+31/)).toBeTruthy();
  });

  it("asks for a new Task's changes when it appears", async () => {
    const opened = bridge.callsTo('getChanges').length;
    const appState = state();
    await push({ ...appState, tasks: [...appState.tasks, aTask({ id: 't3', repos: [aTaskRepo()] })] });
    expect(bridge.callsTo('getChanges').slice(opened)).toEqual([{ taskId: 't3' }]);
  });

  it('says why a merge check failed, not that nothing has merged', async () => {
    await push(state({ pushed: true }));
    bridge.refuse('reviewCheck', 'No access to the remote');
    const [, second] = getAllByRole(fixture.nativeElement as HTMLElement, 'button', { name: 'Check merge status' });
    second!.click();
    await settle(fixture);
    expect(TestBed.inject(Notifications).messages().at(-1)?.text).toBe('No access to the remote');
  });

  describe('Mark merged', () => {
    const button = (task: number, name: RegExp = /^(Mark merged|Sure\?)/) => {
      const all = getAllByRole(fixture.nativeElement as HTMLElement, 'button', { name });
      return all[task]!;
    };
    const press = async (button: HTMLElement) => {
      button.focus();
      button.click();
      await settle(fixture);
    };
    const labels = () =>
      [0, 1].map(
        (task) =>
          button(task)
            .textContent?.trim()
            .split(/\s{2,}| Mark /)[0],
      );

    beforeEach(async () => {
      const appState = state({ pushed: true });
      await push({
        ...appState,
        tasks: appState.tasks.map((task) => ({
          ...task,
          repos: task.repos.map((repo) => ({ ...repo, pushed: true })),
        })),
      });
      bridge.answer('reviewMarkMerged', null);
    });

    it('asks first, for that repo only, and then marks it', async () => {
      await press(button(1));
      expect(labels()).toEqual(['Mark merged', 'Sure?']);
      expect(bridge.callsTo('reviewMarkMerged')).toEqual([]);
      await press(button(1));
      expect(bridge.callsTo('reviewMarkMerged')).toEqual([{ taskId: 't2', repoId: 'r1' }]);
      expect(labels()).toEqual(['Mark merged', 'Mark merged']);
    });

    it('forgets the question when the person goes on to something else', async () => {
      await press(button(1));
      button(0, /^Check merge status/).focus();
      await settle(fixture);
      expect(labels()).toEqual(['Mark merged', 'Mark merged']);
      await press(button(1));
      expect(bridge.callsTo('reviewMarkMerged')).toEqual([]);
    });

    it('asks again when another repo was asked about in between', async () => {
      await press(button(0));
      await press(button(1));
      await press(button(0));
      expect(labels()).toEqual(['Sure?', 'Mark merged']);
      expect(bridge.callsTo('reviewMarkMerged')).toEqual([]);
    });
  });

  it('has a heading for each Task and for each of its repos', () => {
    const page = fixture.nativeElement as HTMLElement;
    const names = (level: number) =>
      getAllByRole(page, 'heading', { level }).map((heading) => heading.textContent?.trim());
    expect(names(2)).toEqual(['TB-1 Add login', 'TB-1 Fix basket']);
    expect(names(3)).toEqual(['web', 'web']);
  });

  it('opens the diff of a file', async () => {
    bridge.answer('openDiff', null);
    getAllByRole(fixture.nativeElement as HTMLElement, 'button', { name: /a\.ts/ })[1]!.click();
    await settle(fixture);
    expect(bridge.callsTo('openDiff')).toEqual([{ taskId: 't2', repoId: 'r1', path: 'src/a.ts' }]);
  });
});

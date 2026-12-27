import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByText } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aFile, anAppState, aTask, aTaskRepo } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { Reviews } from './reviews';
import { Notifications } from '../../core/state/notifications';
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

  async function push(s: AppState): Promise<void> {
    bridge.send('state', s);
    await settle(fixture);
  }

  it("asks for each Task's changes once when it opens", () => {
    expect(getByText(fixture.nativeElement, 'TB-1 Fix basket')).toBeTruthy();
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
    expect(getByText(fixture.nativeElement, /^2 files ·/)).toBeTruthy();
  });

  it("asks for a new Task's changes when it appears", async () => {
    const opened = bridge.callsTo('getChanges').length;
    const s = state();
    await push({ ...s, tasks: [...s.tasks, aTask({ id: 't3', repos: [aTaskRepo()] })] });
    expect(bridge.callsTo('getChanges').slice(opened)).toEqual([{ taskId: 't3' }]);
  });

  it('says why a merge check failed, not that nothing has merged', async () => {
    await push(state({ pushed: true }));
    bridge.refuse('reviewCheck', 'No access to the remote');
    const [, second] = getAllByRole(fixture.nativeElement as HTMLElement, 'button', { name: 'Check merge status' });
    second.click();
    await settle(fixture);
    expect(TestBed.inject(Notifications).messages().at(-1)?.text).toBe('No access to the remote');
  });
});

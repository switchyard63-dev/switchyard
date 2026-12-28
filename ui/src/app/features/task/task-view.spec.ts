import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { runningApp } from '../../../testing/running-app';
import { aTask, anAppState } from '../../../testing/fixtures';
import { Navigation } from '../../core/state/layout/navigation';
import { Notifications } from '../../core/state/notifications';
import { TaskView } from './task-view';

describe('Discarding a Task', () => {
  const first = aTask({ id: 't1', ticket: 'TB-1', title: 'Add login' });
  const second = aTask({ id: 't2', ticket: 'TB-2', title: 'Order export' });
  let bridge: FakeBridge;
  let fixture: ComponentFixture<TaskView>;
  let page: HTMLElement;
  let navigation: Navigation;

  beforeEach(async () => {
    bridge = new FakeBridge()
      .answer(
        'getState',
        anAppState({
          activeWorkspaceId: 'w1',
          workspaces: [{ id: 'w1', name: 'Shop', repos: [] }],
          tasks: [first, second],
        }),
      )
      .answer('getChanges', [])
      .answer('getComments', [])
      .answer('fileProgress', null)
      .answer('discardTask', null)
      .answer('chatGet', null)
      .answer('chatOpen', null);
    TestBed.configureTestingModule({ providers: runningApp(bridge) });
    navigation = TestBed.inject(Navigation);
    navigation.openTask(first.id);
    fixture = TestBed.createComponent(TaskView);
    page = fixture.nativeElement as HTMLElement;
    // Focus only moves inside a page, so the component has to be in one.
    document.body.append(page);
    await select(first);
    getByRole(page, 'tab', { name: 'Repos' }).click();
    await settle(fixture);
  });
  afterEach(() => page.remove());

  async function select(task: typeof first): Promise<void> {
    fixture.componentRef.setInput('task', task);
    await settle(fixture);
  }
  async function press(name: string): Promise<void> {
    getByRole(page, 'button', { name }).click();
    await settle(fixture);
  }
  const dialog = () => queryByRole(page, 'dialog');

  it('asks first, naming the Task, with focus on Cancel', async () => {
    await press('Discard task');
    expect(getByRole(page, 'dialog', { name: 'Discard TB-1 Add login?' }).textContent).toContain(
      'unmerged work will be lost',
    );
    expect(document.activeElement).toBe(getByRole(page, 'button', { name: 'Cancel' }));
    expect(bridge.callsTo('discardTask')).toEqual([]);
  });

  it('leaves nothing armed on another Task after a cancel', async () => {
    await press('Discard task');
    await press('Cancel');
    expect(dialog()).toBeNull();
    await select(second);
    await press('Discard task');
    expect(getByRole(page, 'dialog', { name: 'Discard TB-2 Order export?' })).toBeTruthy();
    expect(bridge.callsTo('discardTask')).toEqual([]);
  });

  it('closes when the selected Task changes, and does not come back', async () => {
    await press('Discard task');
    await select(second);
    expect(dialog()).toBeNull();
    expect(getByRole(page, 'button', { name: 'Discard task' })).toBeTruthy();
    await select(first);
    expect(dialog()).toBeNull();
    expect(bridge.callsTo('discardTask')).toEqual([]);
  });

  it('stays open when the same Task only gets fresh state', async () => {
    await press('Discard task');
    await select({ ...first, statusLabel: 'Working' });
    expect(dialog()).not.toBeNull();
  });

  it('sends one discard for the named Task, however often it is pressed, then shows the board', async () => {
    let finish: () => void = () => {};
    bridge.answer('discardTask', () => new Promise<null>((done) => (finish = () => done(null))));
    await press('Discard task');
    const confirm = getByRole(page, 'button', { name: 'Discard' });
    confirm.click();
    confirm.click();
    await settle(fixture);
    expect(dialog()).toBeNull();
    // Git can take a while, so the button cannot start a second discard meanwhile.
    expect(getByRole<HTMLButtonElement>(page, 'button', { name: 'Discarding…' }).disabled).toBe(true);
    expect(navigation.page()).toBe('task');
    finish();
    await settle(fixture);
    expect(bridge.callsTo('discardTask')).toEqual([{ taskId: 't1' }]);
    expect(navigation.page()).toBe('board');
  });

  it('still cannot be discarded twice when the view was left meanwhile', async () => {
    bridge.answer('discardTask', () => new Promise<null>(() => {}));
    await press('Discard task');
    await press('Discard');
    getByRole(page, 'tab', { name: 'Changes' }).click();
    await settle(fixture);
    getByRole(page, 'tab', { name: 'Repos' }).click();
    await settle(fixture);
    expect(getByRole<HTMLButtonElement>(page, 'button', { name: 'Discarding…' }).disabled).toBe(true);
  });

  it('shows why a discard failed and stays on the Task', async () => {
    bridge.refuse('discardTask', 'The worktree is locked');
    await press('Discard task');
    await press('Discard');
    expect(TestBed.inject(Notifications).messages().at(-1)?.text).toBe('The worktree is locked');
    expect(navigation.page()).toBe('task');
    expect(getByRole<HTMLButtonElement>(page, 'button', { name: 'Discard task' }).disabled).toBe(false);
  });

  it('does not leave the Task you moved to while a discard was running', async () => {
    let finish: () => void = () => {};
    bridge.answer('discardTask', () => new Promise<null>((done) => (finish = () => done(null))));
    await press('Discard task');
    await press('Discard');
    navigation.openTask(second.id);
    await select(second);
    expect(getByRole<HTMLButtonElement>(page, 'button', { name: 'Discard task' }).disabled).toBe(false);
    finish();
    await settle(fixture);
    expect(navigation.page()).toBe('task');
  });
});

describe('TaskView', () => {
  afterEach(() => vi.useRealTimers());

  it('leaves no timers running after a Task is opened and closed six times', async () => {
    // Repeating timers only: settle() needs the real setTimeout.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const bridge = new FakeBridge()
      // The clock only ticks for an agent at work, and it is the clock that could be left running.
      .answer('chatGet', { state: 'WORKING', sessionId: 's1', turnStartedAt: 0, error: null, items: [], commands: [] })
      .answer('getChanges', [])
      .answer('getComments', [])
      .answer('fileProgress', null);
    TestBed.configureTestingModule({ providers: runningApp(bridge) });
    const before = vi.getTimerCount();

    for (let i = 0; i < 6; i++) {
      const fixture = TestBed.createComponent(TaskView);
      fixture.componentRef.setInput('task', aTask());
      await settle(fixture);
      expect(getByRole(fixture.nativeElement as HTMLElement, 'heading', { name: 'TB-1 Add login' })).toBeTruthy();
      expect(getByRole(fixture.nativeElement as HTMLElement, 'button', { name: 'Stop' })).toBeTruthy();
      expect(vi.getTimerCount()).toBeGreaterThan(before);
      fixture.destroy();
    }

    // jsdom makes its animation frames from a repeating timer, so the last frame has to pass. A timer of ours would never go.
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(before));
  });
});

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByPlaceholderText, getByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge } from '../../../../testing/fake-bridge';
import { anAppState, aRepo } from '../../../../testing/fixtures';
import { Bridge } from '../../../core/backend/bridge';
import { NewTaskDialog } from './new-task-dialog';
import { AppStore } from '../../../core/state/app-store';

describe('The plan in New task', () => {
  let bridge: FakeBridge;
  let fixture: ComponentFixture<NewTaskDialog>;
  let page: HTMLElement;
  /** Replies the test lets go of, oldest request first. */
  let held: { reply: (branch: string) => void; fail: (why: string) => void }[];

  const pass = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  };
  const type = (placeholder: string, text: string) => {
    const box = getByPlaceholderText<HTMLInputElement>(page, placeholder);
    box.value = text;
    box.dispatchEvent(new Event('input'));
  };
  const planned = () => bridge.callsTo('planTask').map((payload) => payload.title);
  const shown = () => /branch (\S+)/.exec(page.querySelector('pre')?.textContent ?? '')?.[1];

  beforeEach(async () => {
    vi.useFakeTimers();
    held = [];
    const state = anAppState({
      activeWorkspaceId: 'w1',
      workspaces: [{ id: 'w1', name: 'Shop', repos: [aRepo()] }],
    });
    bridge = new FakeBridge()
      .answer('getState', state)
      .answer('repoBranches', {
        branches: ['develop'],
        default: 'develop',
        onOrigin: ['develop'],
        empty: false,
        files: 0,
      })
      .answer(
        'planTask',
        () =>
          new Promise((ok, no) =>
            held.push({
              reply: (branch) => ok({ slug: 's', branch, worktrees: [] }),
              fail: (why) => no(new Error(why)),
            }),
          ),
      );
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    TestBed.inject(AppStore).receive(state);
    fixture = TestBed.createComponent(NewTaskDialog);
    page = fixture.nativeElement as HTMLElement;
    await pass(0);
    type('TB-101', 'TB-1');
    getByRole(page, 'radio', { name: 'Edit' }).click();
    await pass(0);
    held.shift()!.reply('First');
    await pass(400);
    held = [];
  });
  afterEach(() => vi.useRealTimers());

  it('plans at once when a repo is picked', () => {
    expect(bridge.callsTo('planTask')).toHaveLength(1);
    expect(shown()).toBe('First');
  });

  it('waits until typing has stopped for 300 ms, then asks once', async () => {
    for (const text of ['A', 'Ad', 'Add']) {
      type('Add checkout page', text);
      await pass(200);
    }
    expect(planned()).toEqual(['']);
    await pass(99);
    expect(planned()).toEqual(['']);
    await pass(1);
    expect(planned()).toEqual(['', 'Add']);
  });

  it('ignores a reply about text that has since changed, whichever order they land in', async () => {
    type('Add checkout page', 'Old');
    await pass(300);
    type('Add checkout page', 'New');
    held[0]!.reply('Old');
    await pass(0);
    expect(shown()).toBe('First');
    await pass(300);
    held[1]!.reply('New');
    await pass(0);
    expect(shown()).toBe('New');
  });

  it('ignores a failure about text that has since changed, and shows one that still counts', async () => {
    type('Add checkout page', 'Old');
    await pass(300);
    type('Add checkout page', 'New');
    held[0]!.fail('Old is taken');
    await pass(300);
    expect(queryByRole(page, 'alert')).toBeNull();
    held[1]!.fail('New is taken');
    await pass(0);
    expect(getByRole(page, 'alert').textContent?.trim()).toBe('New is taken');
    expect(shown()).toBeUndefined();
  });

  it('shows no plan once the ticket is emptied, even when a reply lands afterwards', async () => {
    type('Add checkout page', 'Old');
    await pass(300);
    type('TB-101', '');
    await pass(0);
    expect(shown()).toBeUndefined();
    held[0]!.reply('Old');
    await pass(300);
    expect(shown()).toBeUndefined();
  });

  it('asks nothing after it is closed', async () => {
    type('Add checkout page', 'Late');
    fixture.destroy();
    await vi.advanceTimersByTimeAsync(1000);
    expect(planned()).toEqual(['']);
  });
});

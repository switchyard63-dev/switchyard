import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aTask, aTaskRepo, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { Announcer } from '../../core/state/announcer';
import { TaskReview } from './task-review';

describe('Pushing a Task for review', () => {
  let bridge: FakeBridge;
  let fixture: ComponentFixture<TaskReview>;
  let page: HTMLElement;

  async function show(title: string, id = 't1'): Promise<void> {
    fixture.componentRef.setInput('task', aTask({ id, title, repos: [aTaskRepo({ changed: 1 })] }));
    await settle(fixture);
  }
  beforeEach(async () => {
    bridge = new FakeBridge()
      .answer('getState', anAppState())
      .answer('getChanges', [])
      .answer('reviewPush', {
        results: [{ repoId: 'r1', outcome: 'PUSHED', message: '', url: null, committed: true }],
      });
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    fixture = TestBed.createComponent(TaskReview);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    await show('Add login');
  });
  afterEach(() => page.remove());

  const message = () =>
    getByRole<HTMLInputElement>(page, 'textbox', { name: 'Commit message and merge request title' });
  async function write(text: string): Promise<void> {
    message().value = text;
    message().dispatchEvent(new Event('input'));
    await settle(fixture);
  }
  async function push(): Promise<void> {
    getByRole(page, 'button', { name: 'Push for review' }).click();
    await settle(fixture);
  }

  it('sends the name of the Task as the message, as it is by then', async () => {
    expect(message().value).toBe('TB-1 Add login');
    await show('Add login page');
    await push();
    expect(bridge.callsTo('reviewPush')).toEqual([{ taskId: 't1', message: 'TB-1 Add login page', squash: false }]);
  });

  it('sends what was typed instead, also when the Task is renamed, and squashes when asked', async () => {
    await write('Sign in with email');
    getByRole(page, 'checkbox', { name: /^Squash into one commit/ }).click();
    await show('Add login page');
    await push();
    expect(bridge.callsTo('reviewPush')).toEqual([{ taskId: 't1', message: 'Sign in with email', squash: true }]);
  });

  it('says aloud what came of it, for each repo, as a problem when there is one', async () => {
    const say = vi.spyOn(TestBed.inject(Announcer), 'say');
    const repos = [aTaskRepo({ repoId: 'r1', name: 'web' }), aTaskRepo({ repoId: 'r2', name: 'api' })];
    bridge.send('state', anAppState({ tasks: [aTask({ id: 't1', repos })] }));
    const result = { repoId: 'r1', outcome: 'PUSHED', message: '', url: 'https://git.dev/1', committed: true } as const;
    bridge.answer('reviewPush', { results: [result] });
    await push();
    expect(say.mock.lastCall).toEqual(['web: Pushed. Merge request created.', 'status']);

    const failed = { repoId: 'r2', outcome: 'FAILED', message: 'Rejected.', url: null, committed: true } as const;
    bridge.answer('reviewPush', { results: [result, failed] });
    await push();
    expect(say.mock.lastCall).toEqual(['web: Pushed. Merge request created. api: Rejected.', 'alert']);
  });

  it('asks for a message when it was taken out', async () => {
    await write(' ');
    await push();
    const problem = getByRole(page, 'alert');
    expect(problem.textContent?.trim()).toBe('Write a commit message.');
    expect(message().getAttribute('aria-describedby')).toBe(problem.id);
    expect(document.activeElement).toBe(message());
    expect(bridge.callsTo('reviewPush')).toEqual([]);
  });

  it('shows why it failed, keeps the message, and can be tried again', async () => {
    bridge.refuse('reviewPush', 'Unknown Task.');
    await write('Sign in with email');
    await push();
    expect(getByRole(page, 'alert').textContent?.trim()).toBe('Unknown Task.');
    expect(message().value).toBe('Sign in with email');

    bridge.answer('reviewPush', { results: [] });
    await push();
    expect(bridge.callsTo('reviewPush')).toHaveLength(2);
    expect(queryByRole(page, 'alert')).toBeNull();
  });
});

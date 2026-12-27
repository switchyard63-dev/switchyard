import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, getByText, queryByRole, queryByText } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aChat, aChatItem, aRepo, aTask, aTaskRepo, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { TaskDto } from '../../core/models/task';
import { Dialogs } from '../../core/state/dialogs';
import { LayoutStore } from '../../core/state/layout-store';
import { Notifications } from '../../core/state/notifications';
import { TaskView } from './task-view';

describe('The side panel', () => {
  const task = aTask({ repos: [aTaskRepo()] });
  const comment = {
    id: 'c1',
    taskId: 't1',
    repoId: 'r1',
    filePath: 'src/app.ts',
    line: 9,
    text: 'Rename',
    sent: false,
  };
  const files = {
    repoId: 'r1',
    source: '.scratch/footer',
    kind: 'tickets',
    steps: [
      { content: 'Fix the links', status: 'completed', path: 'footer/1-links.md', line: 1 },
      { content: 'Pick colours', status: 'in_progress', path: 'footer/2-colours.md', line: 4 },
    ],
  };
  const step = (content: string, status: string) => ({ content, status, startedAt: null, doneAt: null });
  let bridge: FakeBridge;
  let fixture: ComponentFixture<TaskView>;
  let page: HTMLElement;

  beforeEach(() => {
    const repos = [aRepo({ instructions: 'Use tabs' })];
    bridge = new FakeBridge()
      .answer('getState', anAppState({ activeWorkspaceId: 'w1', workspaces: [{ id: 'w1', name: 'Shop', repos }] }))
      .answer('chatGet', aChat())
      .answer('getChanges', [])
      .answer('getComments', [])
      .answer('fileProgress', null)
      .answer('openFile', null);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
  });

  async function show(shown: TaskDto = task): Promise<void> {
    fixture = TestBed.createComponent(TaskView);
    page = fixture.nativeElement as HTMLElement;
    await select(shown);
  }
  async function select(shown: TaskDto): Promise<void> {
    fixture.componentRef.setInput('task', shown);
    await settle(fixture);
  }
  async function openTab(name: string | RegExp): Promise<void> {
    getByRole(page, 'tab', { name }).click();
    await settle(fixture);
  }
  async function press(name: string | RegExp): Promise<void> {
    getByRole(page, 'button', { name }).click();
    await settle(fixture);
  }
  /** The files are only searched once the chat has been quiet for a moment. */
  const searched = (times: number) =>
    vi.waitFor(async () => {
      expect(bridge.callsTo('fileProgress')).toHaveLength(times);
      await settle(fixture);
    });

  describe('Progress', () => {
    it('follows the plan of the agent, and does not search the files', async () => {
      const entries = [
        step('Read the code', 'completed'),
        step('Write the form', 'in_progress'),
        step('Test', 'pending'),
      ];
      bridge.answer('chatGet', aChat({ state: 'WAITING', items: [aChatItem({ kind: 'plan', entries })] }));
      await show();
      await openTab(/^Progress\s+1\/3$/);
      expect(getByRole(page, 'heading', { name: 'Step 2 of 3' })).toBeTruthy();
      expect(getByRole(page, 'progressbar', { name: 'Steps done' }).getAttribute('aria-valuenow')).toBe('1');
      const [first, second] = getAllByRole(getByRole(page, 'list', { name: 'Steps' }), 'listitem');
      expect(first.textContent).toContain('Done:');
      expect(second.getAttribute('aria-current')).toBe('step');
      expect(second.querySelector('button')).toBeNull();
      expect(getByText(page, /^Paused while the agent waits/)).toBeTruthy();
      expect(getByText(page, /^Follows the agent's own plan/)).toBeTruthy();
      await new Promise((done) => setTimeout(done, 400));
      expect(bridge.callsTo('fileProgress')).toEqual([]);
    });

    it('comes from the files when the agent has no plan, and a step opens its file', async () => {
      bridge.answer('fileProgress', files);
      await show();
      await openTab(/^Progress/);
      await searched(1);
      expect(getByRole(page, 'tab', { name: /^Progress\s+1\/2$/ })).toBeTruthy();
      expect(getByText(page, /^Read from the ticket files in/).textContent).toContain('.scratch/footer');
      expect(queryByText(page, /^Time estimate/)).toBeNull();
      await press('Pick colours');
      expect(bridge.callsTo('openFile')).toEqual([{ taskId: 't1', path: 'footer/2-colours.md', line: 4 }]);
    });

    it('says what to do when there is neither', async () => {
      await show();
      await openTab('Progress');
      expect(getByText(page, /^No plan yet/)).toBeTruthy();
    });

    it('never shows the files of the Task that was here before', async () => {
      const held: ((reply: unknown) => void)[] = [];
      bridge.answer('fileProgress', ({ taskId }) => (taskId === 't1' ? new Promise((r) => held.push(r)) : null));
      await show();
      await openTab('Progress');
      await searched(1);
      await select(aTask({ id: 't2' }));
      held[0](files);
      await settle(fixture);
      expect(queryByText(page, 'Fix the links')).toBeNull();
      expect(getByText(page, /^No plan yet/)).toBeTruthy();
    });
  });

  describe('Review', () => {
    it('sends the comments to the agent, and then shows them as sent', async () => {
      const sent = { ...comment, id: 'c0', line: 3, text: 'Older', sent: true };
      bridge.answer('getComments', [sent, comment]).answer('sendReview', () => {
        bridge.answer('getComments', [sent, { ...comment, sent: true }]);
        return { sent: 1, via: 'chat' };
      });
      await show();
      await openTab(/^Review\s+1$/);
      expect(getAllByRole(getByRole(page, 'list', { name: 'Comments' }), 'listitem')).toHaveLength(2);
      expect(getByText(page, 'web/src/app.ts:9')).toBeTruthy();
      await press('Send 1 to agent');
      expect(bridge.callsTo('sendReview')).toEqual([{ taskId: 't1' }]);
      expect(TestBed.inject(Notifications).messages().at(-1)?.text).toBe('Sent to the agent in the chat.');
      expect(getByRole(page, 'tab', { name: 'Review' })).toBeTruthy();
      expect(getByRole<HTMLButtonElement>(page, 'button', { name: 'Send 0 to agent' }).disabled).toBe(true);
    });

    it('keeps the comments when they cannot be sent', async () => {
      bridge.answer('getComments', [comment]).refuse('sendReview', 'The agent is not running');
      await show();
      await openTab(/^Review/);
      await press('Send 1 to agent');
      expect(TestBed.inject(Notifications).messages().at(-1)?.text).toBe('The agent is not running');
      expect(getByRole<HTMLButtonElement>(page, 'button', { name: 'Send 1 to agent' }).disabled).toBe(false);
    });

    it('removes a comment that has not been sent', async () => {
      bridge.answer('getComments', [comment]).answer('removeComment', () => {
        bridge.answer('getComments', []);
        return null;
      });
      await show();
      await openTab(/^Review/);
      await press('Remove the comment on web/src/app.ts:9');
      expect(bridge.callsTo('removeComment')).toEqual([{ id: 'c1' }]);
      expect(getByText(page, 'No comments yet.')).toBeTruthy();
    });

    it.each([
      ['removing', 'removeComment', 'Remove the comment on web/src/app.ts:9'],
      ['sending', 'sendReview', 'Send 1 to agent'],
    ] as const)('counts right when the tab was left while %s went on', async (_what, command, button) => {
      let finish = (): void => {};
      bridge.answer('getComments', [comment]).answer(
        command,
        () =>
          new Promise((done) => {
            finish = () => {
              bridge.answer('getComments', []);
              done(command === 'sendReview' ? { sent: 1, via: 'chat' } : null);
            };
          }),
      );
      await show();
      await openTab(/^Review\s+1$/);
      await press(button);
      await openTab('Repos');
      finish();
      await settle(fixture);
      expect(getByRole(page, 'tab', { name: 'Review' })).toBeTruthy();
    });
  });

  it('shows what the Task is made of under Repos', async () => {
    await show({
      ...task,
      ideDatabase: true,
      databaseHint: 'shop-dev',
      readOnlyRepos: [{ repoId: 'r9', name: 'legacy', path: '/legacy' }],
    });
    await openTab('Repos');
    const headings = getAllByRole(getByRole(page, 'tabpanel'), 'heading').map((h) => h.textContent);
    expect(headings).toEqual(['web', 'legacy', 'Design folder', 'Database', 'Task']);
    expect(getByText(page, 'shop-dev')).toBeTruthy();
    await press('Instructions ●');
    expect(TestBed.inject(Dialogs).instructionsRepo()).toBe('r1');
  });

  it('opens on the tab that is asked for elsewhere, also when it is hidden', async () => {
    const layout = TestBed.inject(LayoutStore);
    layout.toggleSidePanel();
    await show();
    expect(queryByRole(page, 'complementary')).toBeNull();
    layout.requestSideTab('t2', 'repos'); // another Task's
    await settle(fixture);
    expect(queryByRole(page, 'complementary')).toBeNull();
    layout.requestSideTab('t1', 'repos');
    await settle(fixture);
    expect(getByRole(page, 'complementary', { name: 'Details of TB-1' })).toBeTruthy();
    expect(getByRole(page, 'tab', { name: 'Repos' }).getAttribute('aria-selected')).toBe('true');
    expect(layout.sideTabRequest()).toBeNull();
  });

  it('forgets the page address for Design Mode when another Task is selected', async () => {
    bridge.answer('designOpen', null);
    await show();
    await press('Design Mode');
    const address = getByRole<HTMLInputElement>(page, 'textbox', { name: 'Page URL' });
    address.value = 'http://localhost:5000/orders';
    address.dispatchEvent(new Event('input'));
    await select(aTask({ id: 't2' }));
    expect(queryByRole(page, 'textbox', { name: 'Page URL' })).toBeNull();
    await press('Design Mode');
    await press('Open page');
    expect(bridge.callsTo('designOpen')).toEqual([{ taskId: 't2', url: 'http://localhost:4200' }]);
  });
});

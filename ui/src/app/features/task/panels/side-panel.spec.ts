import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, getByText, queryAllByRole, queryByRole, queryByText } from '@testing-library/dom';
import { FakeBridge, settle, settleHeld } from '../../../../testing/fake-bridge';
import { aChat, aChatItem, aFile, aRepo, aTask, aTaskRepo, anAppState } from '../../../../testing/fixtures';
import { Bridge } from '../../../core/backend/bridge';
import { ChatDto } from '../../../core/models/chat';
import { TaskDto } from '../../../core/models/task';
import { Dialogs } from '../../../core/state/layout/dialogs';
import { LayoutStore } from '../../../core/state/layout/layout-store';
import { Notifications } from '../../../core/state/notifications';
import { TaskView } from '../task-view';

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
  /** The files are searched once the chat is here, as it can hold a plan. */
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
      const [first, second] = getAllByRole(getByRole(page, 'list', { name: 'Steps' }), 'listitem') as [
        HTMLElement,
        HTMLElement,
      ];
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
      await searched(2); // and again as the tab opens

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
      bridge.answer('fileProgress', ({ taskId }) =>
        taskId === 't1' ? new Promise((resolve) => held.push(resolve)) : null,
      );
      fixture = TestBed.createComponent(TaskView);
      page = fixture.nativeElement as HTMLElement;
      fixture.componentRef.setInput('task', task);
      await settleHeld();
      getByRole(page, 'tab', { name: 'Progress' }).click();
      await settleHeld();
      expect(held).toHaveLength(1);
      fixture.componentRef.setInput('task', aTask({ id: 't2' }));
      await settleHeld();
      held[0]!(files);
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

  describe('Changes', () => {
    const edited = (added: number) => [{ repoId: 'r1', merged: false, files: [aFile('src/app.ts', { added })] }];
    const push = async (chat: Partial<ChatDto>) => {
      bridge.send('chat', { taskId: 't1', chat: aChat(chat) });
      await settle(fixture);
    };
    const edit = (id: string) => aChatItem({ id, kind: 'tool', toolKind: 'edit', status: 'completed' });

    it('follow the agent as it goes on editing the same file, which changes no count', async () => {
      bridge.answer('getChanges', edited(4)).answer('chatGet', aChat({ state: 'WORKING' }));
      await show();
      const row = () => getByRole(page, 'button', { name: /app\.ts/ }).textContent;
      expect(row()).toContain('+4');
      bridge.answer('getChanges', edited(9));
      await push({ state: 'WORKING', items: [edit('e1')] });
      expect(row()).toContain('+9');
      bridge.answer('getChanges', edited(12));
      await push({ state: 'READY', items: [edit('e1')] });
      expect(row()).toContain('+12');
    });

    it('are not asked for by a push that says nothing new', async () => {
      await show();
      const before = bridge.callsTo('getChanges').length;
      for (let i = 0; i < 3; i++) await push({});
      await select({ ...task });
      expect(bridge.callsTo('getChanges')).toHaveLength(before);
      expect(bridge.callsTo('getComments')).toHaveLength(1);
    });

    it('stay when a refresh fails', async () => {
      bridge.answer('getChanges', edited(4));
      await show();
      bridge.refuse('getChanges', 'git is busy');
      await press('Refresh');
      expect(getByRole(page, 'button', { name: /app\.ts/ })).toBeTruthy();
      expect(TestBed.inject(Notifications).messages().at(-1)?.text).toBe('git is busy');
    });

    it('say that they could not be read, not that there are none, and can be asked for again', async () => {
      bridge.refuse('getChanges', 'git is busy');
      await show();
      expect(getByText(page, 'Could not load the changes.')).toBeTruthy();
      expect(queryByText(page, /No changes/)).toBeNull();
      bridge.answer('getChanges', edited(4));
      await press('Try again');
      expect(getByRole(page, 'button', { name: /app\.ts/ })).toBeTruthy();
      expect(queryByText(page, 'Could not load the changes.')).toBeNull();
    });
  });

  it('shows what the Task is made of under Repos', async () => {
    await show({
      ...task,
      ideDatabase: true,
      databaseHint: 'shop-dev',
      readOnlyRepos: [{ repoId: 'r9', name: 'legacy', path: '/legacy', branch: '' }],
    });
    await openTab('Repos');
    const headings = getAllByRole(getByRole(page, 'tabpanel'), 'heading').map((heading) => heading.textContent);
    expect(headings).toEqual(['web', 'legacy', 'Design folder', 'Database', 'Task', 'Agent and status']);
    expect(getByText(page, 'shop-dev')).toBeTruthy();
    await press('Instructions ●');
    expect(TestBed.inject(Dialogs).instructionsRepo()).toBe('r1');
  });

  describe('a read-only repo under Repos', () => {
    /** What a screen reader is given for the repo: its terms with their definitions, and then the note under them. */
    async function card(branch: string) {
      await show({ ...task, readOnlyRepos: [{ repoId: 'r9', name: 'legacy', path: '/legacy', branch }] });
      await openTab('Repos');
      const section = getByRole(page, 'heading', { name: 'legacy' }).closest('section')!;
      const texts = (role: string) => queryAllByRole(section, role).map((element) => element.textContent.trim());
      return { terms: texts('term'), definitions: texts('definition'), text: section.textContent };
    }

    it('says that the agent reads its current folder', async () => {
      const { terms, definitions, text } = await card('');
      expect(terms).toEqual(['Access', 'Reading']);
      expect(definitions).toEqual([expect.stringContaining('Read only'), 'Current folder']);
      expect(text).not.toMatch(/worktree/);
    });

    it('names the branch that the agent reads', async () => {
      const { terms, definitions, text } = await card('release/2.0');
      expect(terms).toEqual(['Access', 'Reading']);
      expect(definitions).toEqual([expect.stringContaining('Read only'), 'Branch release/2.0']);
      expect(text).not.toMatch(/worktree/);
    });
  });

  describe('the controls of the Repos tab', () => {
    const owned = aTask({ repos: [aTaskRepo({ isPrimary: true })] });
    const section = (name: string) => getByRole(page, 'heading', { name }).closest('section')!;
    const panel = () => getByRole(page, 'tabpanel');
    async function click(within: HTMLElement, name: string): Promise<void> {
      getByRole(within, 'button', { name }).click();
      await settle(fixture);
    }

    it('switches a repo between Edit, Read only and Skip, and keeps the primary repo editable', async () => {
      bridge.answer('setTaskRepoMode', anAppState());
      await show({
        ...owned,
        readOnlyRepos: [{ repoId: 'r9', name: 'legacy', path: '/legacy', branch: '' }],
        otherRepos: [{ repoId: 'r8', name: 'old', path: '/old' }],
      });
      await openTab('Repos');
      expect(getByRole(section('web'), 'button', { name: 'Skip' }).hasAttribute('disabled')).toBe(true);
      expect(getByRole(section('legacy'), 'button', { name: 'Read only' }).getAttribute('aria-pressed')).toBe('true');
      expect(getByRole(section('old'), 'button', { name: 'Skip' }).getAttribute('aria-pressed')).toBe('true');
      await click(section('legacy'), 'Edit');
      await click(section('old'), 'Read only');
      await click(section('old'), 'Skip');
      expect(bridge.callsTo('setTaskRepoMode')).toEqual([
        { taskId: 't1', repoId: 'r9', mode: 'edit' },
        { taskId: 't1', repoId: 'r8', mode: 'read' },
      ]);
    });

    it('restarts the agent', async () => {
      bridge.answer('chatRestart', aChat());
      await show(owned);
      await openTab('Repos');
      await click(panel(), 'Restart agent');
      expect(bridge.callsTo('chatRestart')).toEqual([{ taskId: 't1' }]);
    });

    it('moves the Task to Done only after a second click, and can be cancelled', async () => {
      bridge.answer('markTaskDone', anAppState());
      await show(owned);
      await openTab('Repos');
      await click(panel(), 'Mark done');
      await click(panel(), 'Cancel');
      await click(panel(), 'Mark done');
      expect(bridge.callsTo('markTaskDone')).toEqual([]);
      await click(panel(), 'Yes, mark done');
      expect(bridge.callsTo('markTaskDone')).toEqual([{ taskId: 't1' }]);
    });

    it('offers neither Restart agent nor Mark done once the Task is done', async () => {
      await show({ ...owned, status: 'DONE' });
      await openTab('Repos');
      expect(queryByRole(panel(), 'button', { name: 'Mark done' })).toBeNull();
      expect(queryByRole(panel(), 'button', { name: 'Restart agent' })).toBeNull();
    });
  });

  it('opens on Models when the chat asks for it, also when it is hidden', async () => {
    const layout = TestBed.inject(LayoutStore);
    layout.toggleSidePanel();
    bridge.answer('modelCatalog', { models: [], arena: { boards: {} } }).answer('getSettings', {});
    await show();
    expect(queryByRole(page, 'complementary')).toBeNull();
    const box = getByRole<HTMLTextAreaElement>(page, 'combobox', { name: /^Message to/ });
    box.value = '/model';
    box.dispatchEvent(new Event('input'));
    await settle(fixture);
    await press('Send');
    expect(getByRole(page, 'complementary', { name: 'Details of TB-1' })).toBeTruthy();
    expect(getByRole(page, 'tab', { name: 'Models' }).getAttribute('aria-selected')).toBe('true');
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

  describe('the page for Design Mode', () => {
    const address = () => getByRole<HTMLInputElement>(page, 'textbox', { name: 'Page URL' });
    async function open(url: string): Promise<void> {
      address().value = url;
      address().dispatchEvent(new Event('input'));
      await press('Open page');
    }
    beforeEach(async () => {
      bridge.answer('designOpen', null);
      await show();
      await press('Design Mode');
    });

    it('is opened, and its box goes', async () => {
      await open('https://shop.test/orders');
      expect(bridge.callsTo('designOpen')).toEqual([{ taskId: 't1', url: 'https://shop.test/orders' }]);
      expect(queryByRole(page, 'textbox', { name: 'Page URL' })).toBeNull();
    });

    it.each([
      { url: '', why: 'Enter the address of the page to open.' },
      { url: 'shop.test', why: 'The address must start with http:// or https://.' },
    ])('is not opened for "$url"', async ({ url, why }) => {
      await open(url);
      expect(getByRole(page, 'alert').textContent?.trim()).toBe(why);
      expect(address().getAttribute('aria-describedby')).toBe(getByRole(page, 'alert').id);
      expect(bridge.callsTo('designOpen')).toEqual([]);
    });

    it('stays to be corrected when it cannot be opened', async () => {
      bridge.refuse('designOpen', 'Unknown Task');
      await open('https://shop.test');
      expect(getByRole(page, 'alert').textContent?.trim()).toBe('Unknown Task');
      expect(address().value).toBe('https://shop.test');
    });
  });

  it('starts the list of changes afresh for another Task, so that a filter cannot hide its files', async () => {
    const changed = { repoId: 'r1', merged: false, files: [aFile('src/list.ts'), aFile('README.md')] };
    bridge.answer('getChanges', [changed]);
    await show();
    await openTab(/^Changes/);
    const filter = () => getByRole<HTMLInputElement>(page, 'textbox', { name: 'Filter changed files' });
    filter().value = 'list';
    filter().dispatchEvent(new Event('input'));
    await settle(fixture);
    expect(queryByText(page, 'README.md')).toBeNull();
    await select(aTask({ id: 't2', repos: [aTaskRepo()] }));
    expect(filter().value).toBe('');
    expect(getByText(page, 'README.md')).toBeTruthy();
  });
});

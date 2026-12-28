import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByLabelText, getByRole, getByText, queryByRole, queryByText } from '@testing-library/dom';
import { FakeBridge, settle, settleHeld } from '../../../../testing/fake-bridge';
import { aRepo, anAppState } from '../../../../testing/fixtures';
import { Bridge } from '../../../core/backend/bridge';
import { ReplyOf } from '../../../core/backend/commands';
import { AppStore } from '../../../core/state/app-store';
import { Dialogs } from '../../../core/state/layout/dialogs';
import { NewTaskDialog } from './new-task-dialog';

const ticket = 'Ticket id or short name';
const title = 'Title (becomes the branch name)';

describe('New task', () => {
  let bridge: FakeBridge;
  let dialogs: Dialogs;
  let fixture: ComponentFixture<NewTaskDialog>;
  let page: HTMLElement;
  let empty: Set<string>;

  beforeEach(async () => {
    empty = new Set();
    const state = anAppState({
      activeWorkspaceId: 'w1',
      workspaces: [{ id: 'w1', name: 'Shop', repos: ['web', 'api', 'docs'].map((name) => aRepo({ id: name, name })) }],
    });
    bridge = new FakeBridge()
      .answer('getState', state)
      .answer('repoBranches', ({ repoId }) => ({
        branches: ['main', 'develop', 'release/2'],
        default: 'develop',
        onOrigin: ['main', 'develop', 'release/2'],
        empty: empty.has(repoId),
        files: 4,
      }))
      .answer('planTask', { slug: 's', branch: 'tb-1', worktrees: [] })
      .answer('makeFirstCommit', ({ repoId }) => {
        empty.delete(repoId);
        return state;
      })
      .answer('createTask', { taskId: 't9' });
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    TestBed.inject(AppStore).receive(state);
    dialogs = TestBed.inject(Dialogs);
    dialogs.open('newTask');
    fixture = TestBed.createComponent(NewTaskDialog);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    await settle(fixture);
  });
  afterEach(() => page.remove());

  const field = (label: string) => getByLabelText<HTMLInputElement>(page, label);
  const described = (element: Element) =>
    document.getElementById(element.getAttribute('aria-describedby') ?? '')?.textContent?.trim();
  const use = (repo: string, name: string) =>
    getByRole<HTMLInputElement>(getByRole(page, 'radiogroup', { name: 'Use of ' + repo }), 'radio', { name });
  const start = (name: RegExp) =>
    [...page.querySelectorAll('button')].filter((button) => name.test(button.textContent ?? ''));
  async function write(label: string, text: string): Promise<void> {
    field(label).value = text;
    field(label).dispatchEvent(new Event('input'));
    await settle(fixture);
  }
  async function set(repo: string, name: 'Skip' | 'Edit' | 'Read only'): Promise<void> {
    use(repo, name).click();
    await settle(fixture);
  }
  async function press(name: string | RegExp): Promise<void> {
    getByRole(page, 'button', { name }).click();
    await settle(fixture);
  }
  const create = () => press(/^Create and start/);

  it('is created with everything that was filled in', async () => {
    await write(ticket, 'TB-1');
    await write(title, 'Add checkout');
    await set('api', 'Edit');
    await set('docs', 'Read only');
    await write('Design folder', '/designs');
    getByRole(page, 'switch', { name: 'Database access' }).click();
    await settle(fixture);
    await write('Data source name in WebStorm (optional)', 'orders');
    await create();
    expect(bridge.callsTo('createTask')).toEqual([
      {
        workspaceId: 'w1',
        ticket: 'TB-1',
        title: 'Add checkout',
        repoIds: ['api'],
        primaryRepoId: 'api',
        agent: 'copilot',
        readOnlyRepoIds: ['docs'],
        designDir: '/designs',
        ideDatabase: true,
        databaseHint: 'orders',
        baseBranches: {},
        readOnlyBranches: {},
        start: true,
      },
    ]);
    expect(dialogs.current()).toBeNull();
  });

  it('says beside the fields what is missing, and goes to the first of them', async () => {
    await create();
    expect(described(field(ticket))).toBe('Enter a ticket id or a short name.');
    expect(described(getByRole(page, 'group', { name: 'Repos' }))).toBe('Choose Edit for at least one repo.');
    expect(document.activeElement).toBe(field(ticket));

    await write(ticket, 'TB-1');
    await set('web', 'Read only'); // not enough: a Task has to change something
    await create();
    expect(document.activeElement).toBe(use('web', 'Read only'));
    await set('web', 'Edit');
    expect(queryByRole(page, 'alert')).toBeNull();
    expect(bridge.callsTo('createTask')).toEqual([]);
  });

  it('shows why it could not be created, keeps everything, and can try again', async () => {
    bridge.refuse('createTask', 'The branch tb-1 already exists');
    await write(ticket, 'TB-1');
    await set('web', 'Edit');
    await create();
    expect(getByRole(page, 'alert').textContent?.trim()).toBe('The branch tb-1 already exists');
    expect(field(ticket).value).toBe('TB-1');
    expect(use('web', 'Edit').checked).toBe(true);
    expect(dialogs.current()).toBe('newTask');
    await create();
    expect(bridge.callsTo('createTask')).toHaveLength(2);
  });

  it('starts in the repo edited first, until another is chosen or it is no longer edited', async () => {
    const primary = () => bridge.callsTo('createTask').at(-1)?.primaryRepoId;
    bridge.refuse('createTask', 'No');
    await write(ticket, 'TB-1');
    await set('api', 'Edit');
    await set('web', 'Edit');
    expect(start(/Starts here/)).toHaveLength(1);
    await create();
    expect(primary()).toBe('api');

    start(/Start here/)[0]!.click();
    await settle(fixture);
    await create();
    expect(primary()).toBe('web');

    await set('web', 'Read only');
    await create();
    expect(primary()).toBe('api');
  });

  it('branches from the default unless another is chosen, and plans again with it', async () => {
    await write(ticket, 'TB-1');
    await set('web', 'Edit');
    const base = getByRole<HTMLSelectElement>(page, 'combobox', { name: 'Base branch for web' });
    expect(base.selectedOptions[0]!.textContent).toBe('origin/' + aRepo().defaultBranch);
    expect([...base.options].map((option) => option.textContent)).toEqual([
      'origin/develop',
      'origin/main',
      'origin/release/2',
    ]);
    base.value = 'release/2';
    base.dispatchEvent(new Event('input'));
    await settle(fixture);
    expect(bridge.callsTo('planTask').at(-1)?.baseBranches).toEqual({ web: 'release/2' });
    await create();
    expect(bridge.callsTo('createTask')[0]!.baseBranches).toEqual({ web: 'release/2' });
  });

  describe('a read-only repo', () => {
    const read = () => getByRole<HTMLSelectElement>(page, 'combobox', { name: 'Branch to read for docs' });
    const choose = async (branch: string) => {
      read().value = branch;
      read().dispatchEvent(new Event('input'));
      await settle(fixture);
    };

    beforeEach(async () => {
      await write(ticket, 'TB-1');
      await set('web', 'Edit');
      await set('docs', 'Read only');
    });

    it('is read from its current folder unless a branch is chosen', async () => {
      expect([...read().options].map((option) => option.textContent?.trim())).toEqual([
        'Current folder',
        'origin/main',
        'origin/develop',
        'origin/release/2',
      ]);
      expect(read().selectedOptions[0]!.textContent?.trim()).toBe('Current folder');
      await create();
      expect(bridge.callsTo('createTask')[0]!.readOnlyBranches).toEqual({});
    });

    it('is created with the branch chosen for it', async () => {
      await choose('release/2');
      await create();
      expect(bridge.callsTo('createTask')[0]!.readOnlyBranches).toEqual({ docs: 'release/2' });
    });

    it('keeps the choice shown while the repo is set to something else and back', async () => {
      await choose('release/2');
      await set('docs', 'Skip');
      await set('docs', 'Read only');
      expect(read().value).toBe('release/2');
    });

    it('does not send its branch once it is no longer read', async () => {
      await choose('main');
      await set('docs', 'Skip');
      await create();
      expect(bridge.callsTo('createTask')[0]!.readOnlyBranches).toEqual({});
    });
  });

  describe('the base branch list', () => {
    const base = () => getByRole<HTMLSelectElement>(page, 'combobox', { name: 'Base branch for web' });
    const offered = () => [...base().options].map((option) => option.textContent?.trim());

    it('labels origin/ only the branches that are on origin', async () => {
      bridge.answer('repoBranches', {
        branches: ['main', 'ui-quality', 'develop'],
        default: 'develop',
        onOrigin: ['main'],
        empty: false,
        files: 4,
      });
      await set('web', 'Edit');
      expect(offered()).toEqual(['develop', 'origin/main', 'ui-quality']);
    });

    it('says that it is still reading, and offers what arrives late', async () => {
      let reply!: (read: ReplyOf<'repoBranches'>) => void;
      bridge.answer('repoBranches', () => new Promise<ReplyOf<'repoBranches'>>((done) => (reply = done)));
      // Not set(): the app is not stable while the read is out.
      use('web', 'Edit').click();
      await settleHeld();
      expect(offered()).toEqual(['develop', 'Reading branches…']);
      expect(base().options[1]!.disabled).toBe(true);
      reply({
        branches: ['main', 'develop'],
        default: 'develop',
        onOrigin: ['main', 'develop'],
        empty: false,
        files: 4,
      });
      await settle(fixture);
      expect(offered()).toEqual(['origin/develop', 'origin/main']);
      expect(base().selectedOptions[0]!.textContent?.trim()).toBe('origin/develop');
    });

    it('says when it could not be read, and reads again when the repo is set to Edit again', async () => {
      bridge.refuse('repoBranches', 'git is not there');
      await set('web', 'Edit');
      expect(offered()).toEqual(['develop', 'Branches could not be read']);
      await set('web', 'Skip');
      await set('web', 'Edit');
      expect(bridge.callsTo('repoBranches')).toHaveLength(2);
    });
  });

  describe('in a repo with no commits', () => {
    beforeEach(async () => {
      empty.add('web');
      await write(ticket, 'TB-1');
      await set('web', 'Edit');
    });

    it('needs a first commit, which can be made there', async () => {
      expect(getByText(page, /so there is nothing for a task to branch from/)).toBeTruthy();
      await create();
      expect(described(getByRole(page, 'group', { name: 'Repos' }))).toBe(
        'web needs a first commit before a task can edit it.',
      );
      expect(bridge.callsTo('createTask')).toEqual([]);

      const plans = bridge.callsTo('planTask').length;
      await press('Make first commit with its 4 files');
      expect(bridge.callsTo('makeFirstCommit')).toEqual([{ workspaceId: 'w1', repoId: 'web', includeFiles: true }]);
      expect(queryByRole(page, 'alert')).toBeNull();
      expect(bridge.callsTo('planTask').length).toBeGreaterThan(plans);
      await create();
      expect(bridge.callsTo('createTask')).toHaveLength(1);
    });

    it('shows why the first commit failed', async () => {
      bridge.refuse('makeFirstCommit', 'Git does not know who you are yet');
      await press('Make an empty first commit');
      expect(getByText(page, 'Git does not know who you are yet').getAttribute('role')).toBe('alert');
    });

    it('may still read it', async () => {
      await set('web', 'Read only');
      expect(queryByText(page, /so there is nothing for a task to branch from/)).toBeNull();
    });
  });
});

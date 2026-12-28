import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, getByText, queryByRole, within } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { runningApp } from '../../../testing/running-app';
import { aChat, aGhost, aRepo, aTask, aTaskRepo, anAppState } from '../../../testing/fixtures';
import { AppState } from '../../core/models/app-state';
import { Dialogs } from '../../core/state/layout/dialogs';
import { Navigation } from '../../core/state/layout/navigation';
import { Sidebar } from './sidebar';

describe('Sidebar', () => {
  let bridge: FakeBridge;
  let fixture: ComponentFixture<Sidebar>;
  let page: HTMLElement;
  let navigation: Navigation;

  async function show(over: Partial<AppState> = {}): Promise<void> {
    const state = anAppState({
      activeWorkspaceId: 'w1',
      workspaces: [
        { id: 'w1', name: 'Shop', repos: [aRepo()] },
        { id: 'w2', name: 'Tools', repos: [] },
      ],
      tasks: [
        aTask({ id: 't1', ticket: 'TB-1', title: 'Add login', status: 'WORKING', repos: [aTaskRepo({ changed: 2 })] }),
        aTask({ id: 't2', ticket: 'TB-2', title: 'Order export', status: 'ERROR' }),
      ],
      ...over,
    });
    bridge = new FakeBridge()
      .answer('getState', state)
      .answer('chatGet', aChat())
      .answer('setActiveWorkspace', null)
      .answer('ghostClose', ({ id }) => {
        bridge.send('state', { ...state, ghosts: state.ghosts.filter((ghost) => ghost.id !== id) });
        return null;
      });
    TestBed.configureTestingModule({ providers: runningApp(bridge) });
    navigation = TestBed.inject(Navigation);
    fixture = TestBed.createComponent(Sidebar);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page); // only what is on the page can have focus
    await settle(fixture);
  }
  afterEach(() => page.remove());

  const button = (name: string | RegExp) => getByRole(page, 'button', { name });
  async function press(name: string | RegExp): Promise<void> {
    button(name).focus();
    button(name).click();
    await settle(fixture);
  }

  it('lists the Tasks under a heading for each group that has any', async () => {
    await show();
    expect(
      within(getByRole(page, 'list', { name: 'Needs you' }))
        .getByRole('button')
        .textContent.trim(),
    ).toBe('TB-2 Order export');
    expect(
      within(getByRole(page, 'list', { name: 'In progress' }))
        .getByRole('button')
        .textContent.trim(),
    ).toBe('TB-1 Add login');
    expect(getByRole(page, 'heading', { name: 'Needs you 1' })).toBeTruthy();
    expect(queryByRole(page, 'heading', { name: /Done/ })).toBeNull();
    expect(getByText(page, '2 files')).toBeTruthy();
  });

  it('opens a Task, and says which one is open', async () => {
    await show();
    await press('TB-1 Add login');
    expect(navigation.task()).toBe('t1');
    expect(button('TB-1 Add login').getAttribute('aria-current')).toBe('page');
    expect(button('TB-2 Order export').hasAttribute('aria-current')).toBe(false);
    navigation.goTo('board');
    await settle(fixture);
    expect(button('TB-1 Add login').hasAttribute('aria-current')).toBe(false);
  });

  it('searches the Tasks', async () => {
    await show();
    const search = getByRole<HTMLInputElement>(page, 'textbox', { name: 'Search tasks' });
    search.value = 'export';
    search.dispatchEvent(new Event('input'));
    await settle(fixture);
    expect(button('TB-2 Order export')).toBeTruthy();
    expect(queryByRole(page, 'button', { name: 'TB-1 Add login' })).toBeNull();
  });

  it('switches Workspace and adds one', async () => {
    await show();
    getByRole(page, 'combobox', { name: 'Workspace' }).click();
    await settle(fixture);
    getByRole(page, 'option', { name: 'Tools' }).click();
    await settle(fixture);
    expect(bridge.callsTo('setActiveWorkspace')).toEqual([{ id: 'w2' }]);
    await press('New Workspace');
    expect(TestBed.inject(Dialogs).current()).toBe('workspace');
  });

  it('says what is missing when there is no Workspace, or no repo in it', async () => {
    await show({ activeWorkspaceId: null, workspaces: [], tasks: [] });
    expect(getByText(page, 'Create a Workspace to group your repos.')).toBeTruthy();
    expect((button('New task') as HTMLButtonElement).disabled).toBe(true);
    bridge.send('state', anAppState({ activeWorkspaceId: 'w1', workspaces: [{ id: 'w1', name: 'Shop', repos: [] }] }));
    await settle(fixture);
    expect(getByText(page, /^Add the front end/)).toBeTruthy();
  });

  describe('ghost chats', () => {
    it('open from a button that holds no other button, and say which one is open', async () => {
      await show({ ghosts: [aGhost(), aGhost({ id: 'g2', agent: 'claude' })] });
      const rows = within(getByRole(page, 'list', { name: 'Ghost chats' })).getAllByRole('listitem');
      expect(rows).toHaveLength(2);
      const [open, close] = within(rows[1]!).getAllByRole('button') as [HTMLElement, HTMLElement];
      expect(open.contains(close)).toBe(false);
      open.click();
      await settle(fixture);
      expect(navigation.page()).toBe('ghost');
      expect(open.getAttribute('aria-current')).toBe('page');
      expect(within(rows[0]!).getAllByRole('button')[0]!.hasAttribute('aria-current')).toBe(false);
    });

    it('close without opening, and hand the focus on', async () => {
      await show({ ghosts: [aGhost(), aGhost({ id: 'g2' })] });
      const closers = () => page.querySelectorAll<HTMLElement>('[title^="Close and delete"]');
      closers()[1]!.focus();
      closers()[1]!.click();
      await settle(fixture);
      expect(navigation.page()).toBe('board');
      expect(bridge.callsTo('ghostClose')).toEqual([{ id: 'g2' }]);
      expect(document.activeElement).toBe(button(/^New chat$/));
    });

    it('leave the focus on the button that starts one when the last has closed', async () => {
      await show({ ghosts: [aGhost()] });
      await press('Close ghost chat New chat');
      expect(queryByRole(page, 'list', { name: 'Ghost chats' })).toBeNull();
      expect(document.activeElement).toBe(button(/Ghost chat$/));
    });
  });
});

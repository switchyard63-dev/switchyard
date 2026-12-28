import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, getByText, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../testing/fake-bridge';
import { runningApp } from '../../testing/running-app';
import { aTask, anAppState } from '../../testing/fixtures';
import { App } from '../app';
import { leaves } from '../core/models/layout-node';
import { LayoutStore } from '../core/state/layout/layout-store';
import { Navigation } from '../core/state/layout/navigation';

describe('The menu of a pane', () => {
  const tasks = [1, 2, 3, 4, 5].map((number) =>
    aTask({ id: `t${number}`, ticket: `TB-${number}`, title: `Job ${number}` }),
  );
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;
  let layout: LayoutStore;

  async function start(...open: string[]): Promise<void> {
    const bridge = new FakeBridge()
      .answer(
        'getState',
        anAppState({ activeWorkspaceId: 'w1', workspaces: [{ id: 'w1', name: 'Shop', repos: [] }], tasks }),
      )
      .answer('getChanges', [])
      .answer('getComments', [])
      .answer('fileProgress', null)
      .answer('chatGet', null)
      .answer('chatOpen', null);
    TestBed.configureTestingModule({ providers: runningApp(bridge) });
    layout = TestBed.inject(LayoutStore);
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    await settle(fixture);
    for (const id of open) TestBed.inject(Navigation).openTask(id);
    await settle(fixture);
  }
  afterEach(() => page.remove());

  const menuOf = (ticket: string) => getByRole(page, 'button', { name: `Pane menu for ${ticket}` });
  const item = (name: string) => getByRole(page, 'menuitem', { name: new RegExp(`^${name}`) });
  async function press(element: HTMLElement): Promise<void> {
    element.click();
    await settle(fixture);
  }
  async function split(ticket: string, side: string, task: string): Promise<void> {
    await press(menuOf(ticket));
    await press(item(side));
    await press(item(task));
  }

  it('splits to every side with an open Task that no pane shows', async () => {
    await start('t2', 't3', 't4', 't1');
    await press(menuOf('TB-1'));
    await press(item('Split right'));
    const offered = getAllByRole(getByRole(page, 'menu', { name: 'Split right' }), 'menuitem');
    expect(offered.map((option) => option.textContent.trim())).toEqual(['TB-2 Job 2', 'TB-3 Job 3', 'TB-4 Job 4']);
    await press(item('TB-2'));
    expect(layout.tree()).toMatchObject({ dir: 'h', a: { id: 't1' }, b: { id: 't2' } });
    expect(layout.focused()).toBe('t2');
    expect(document.activeElement).toBe(menuOf('TB-2'));

    await split('TB-1', 'Split up', 'TB-3');
    expect(layout.tree()).toMatchObject({ a: { dir: 'v', a: { id: 't3' }, b: { id: 't1' } }, b: { id: 't2' } });
    await split('TB-2', 'Split down', 'TB-4');
    expect(leaves(layout.tree())).toEqual(['t3', 't1', 't2', 't4']);
  });

  it('splits to the left', async () => {
    await start('t2', 't1');
    await split('TB-1', 'Split left', 'TB-2');
    expect(layout.tree()).toMatchObject({ dir: 'h', a: { id: 't2' }, b: { id: 't1' } });
  });

  it('says why it cannot split', async () => {
    await start('t1');
    await press(menuOf('TB-1'));
    expect(item('Split left').getAttribute('aria-disabled')).toBe('true');
    expect(getByText(page, 'Open another Task to split with it.')).toBeTruthy();
    await press(item('Split left'));
    expect(queryByRole(page, 'menu', { name: 'Split left' })).toBeNull();
  });

  it('does not split four panes', async () => {
    await start('t2', 't3', 't4', 't5', 't1');
    await split('TB-1', 'Split right', 'TB-2');
    await split('TB-1', 'Split down', 'TB-3');
    await split('TB-2', 'Split down', 'TB-4');
    await press(menuOf('TB-4'));
    expect(item('Split up').getAttribute('aria-disabled')).toBe('true');
    const note = getByRole(page, 'menu', { name: 'Pane menu for TB-4' }).nextElementSibling;
    expect(note?.textContent).toBe('There is room for 4 panes.');
  });

  it('closes the pane, and hands the focus on', async () => {
    await start('t2', 't1');
    await split('TB-1', 'Split right', 'TB-2');
    await press(menuOf('TB-2'));
    await press(item('Close'));
    expect(leaves(layout.tree())).toEqual(['t1']);
    expect(document.activeElement).toBe(menuOf('TB-1'));
    await press(menuOf('TB-1'));
    await press(item('Close'));
    expect(layout.tree()).toBeNull();
    expect(layout.openTabs()).toEqual(['t2', 't1']);
    expect(document.activeElement).toBe(getByRole(page, 'tab', { name: 'Board' }));
  });
});

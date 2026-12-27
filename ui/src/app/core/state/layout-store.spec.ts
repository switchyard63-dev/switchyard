import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../testing/fake-bridge';
import { aTask, anAppState } from '../../../testing/fixtures';
import { Bridge } from '../backend/bridge';
import { LayoutNode, leaf } from '../models/layout-node';
import { AppStore } from './app-store';
import { LayoutStore } from './layout-store';

const TABS = 'switchyard.tabs',
  TREE = 'switchyard.tree';
const split = (a: LayoutNode, b: LayoutNode, dir: 'h' | 'v' = 'h', ratio = 0.5): LayoutNode => ({
  t: 'split',
  dir,
  ratio,
  a,
  b,
});

describe('Tabs and panes', () => {
  let layout: LayoutStore;

  /** Starts with these tabs and panes saved by an earlier session. */
  function start(tabs: string[] = [], tree: unknown = null): void {
    localStorage.setItem(TABS, JSON.stringify(tabs));
    localStorage.setItem(TREE, JSON.stringify(tree));
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: new FakeBridge() }] });
    layout = TestBed.inject(LayoutStore);
  }
  const tasksAre = (...ids: string[]) =>
    TestBed.inject(AppStore).receive(
      anAppState({
        activeWorkspaceId: 'w1',
        workspaces: [{ id: 'w1', name: 'Shop', repos: [] }],
        tasks: ids.map((id) => aTask({ id })),
      }),
    );
  const saved = () => ({
    tabs: JSON.parse(localStorage.getItem(TABS)!) as unknown,
    tree: JSON.parse(localStorage.getItem(TREE)!) as unknown,
  });
  const now = () => ({ tabs: layout.openTabs(), tree: layout.tree(), focused: layout.focused() });

  describe('saved by an earlier session', () => {
    it.each([
      ['one pane', leaf('a')],
      ['a split', split(leaf('a'), leaf('b'), 'v', 0.3)],
      ['four panes', split(split(leaf('a'), leaf('b')), split(leaf('c'), leaf('d')))],
    ])('come back with %s', (_what, tree) => {
      start(['b', 'a'], tree);
      expect(now()).toEqual({ tabs: ['b', 'a'], tree, focused: null });
      tasksAre('a', 'b', 'c', 'd');
      expect(now()).toEqual({ tabs: ['b', 'a'], tree, focused: null });
    });

    it.each([
      ['nothing', null],
      ['text', 'leaf'],
      ['a pane with no Task', { t: 'leaf' }],
      ['a split with a side missing', { ...split(leaf('a'), leaf('b')), b: undefined }],
      ['a split in no known direction', { ...split(leaf('a'), leaf('b')), dir: 'x' }],
    ])('are ignored when the layout holds %s', (_what, tree) => {
      start([], tree);
      expect(layout.tree()).toBeNull();
    });

    it('lose the Tasks that no longer exist, for good once something changes', () => {
      start(['a', 'gone', 'b'], split(leaf('gone'), split(leaf('a'), leaf('b'), 'v')));
      tasksAre('a', 'b');
      expect(now()).toMatchObject({ tabs: ['a', 'b'], tree: split(leaf('a'), leaf('b'), 'v') });
      layout.moveTab('b', 'a');
      layout.setRatio('', 0.4);
      expect(saved()).toEqual({ tabs: ['b', 'a'], tree: split(leaf('a'), leaf('b'), 'v', 0.4) });
    });
  });

  describe('when a Task goes', () => {
    beforeEach(() => {
      start(['a', 'b', 'c'], split(leaf('a'), split(leaf('b'), leaf('c'))));
      tasksAre('a', 'b', 'c');
      layout.focus('b');
    });

    it('lose its tab and pane, and focus moves to a pane that is left', () => {
      tasksAre('a', 'c');
      expect(now()).toEqual({ tabs: ['a', 'c'], tree: split(leaf('a'), leaf('c')), focused: 'a' });
      expect(layout.focusedTask()?.id).toBe('a');
    });

    it('keep focus when it was another pane’s Task', () => {
      tasksAre('a', 'b');
      expect(layout.focused()).toBe('b');
    });

    it('are empty after the last one', () => {
      tasksAre();
      expect(now()).toEqual({ tabs: [], tree: null, focused: null });
    });

    it('stay the same, and are not saved again, when none has gone', () => {
      const before = layout.tree();
      const save = vi.spyOn(Storage.prototype, 'setItem');
      tasksAre('a', 'b', 'c', 'd');
      expect(layout.tree()).toBe(before);
      expect(save).not.toHaveBeenCalled();
      save.mockRestore();
    });
  });

  describe('opening a Task', () => {
    it('gives it a tab, the whole page and focus, and saves both', () => {
      start();
      tasksAre('a', 'b');
      layout.open('a');
      layout.open('b');
      layout.open('a');
      expect(now()).toEqual({ tabs: ['a', 'b'], tree: leaf('a'), focused: 'a' });
      expect(layout.openTasks().map((t) => t.id)).toEqual(['a', 'b']);
      expect(saved()).toEqual({ tabs: ['a', 'b'], tree: leaf('a') });
    });

    it('takes the place of the focused pane when there are several', () => {
      start(['a', 'b'], split(leaf('a'), leaf('b')));
      layout.focus('b');
      layout.open('c');
      expect(now()).toEqual({ tabs: ['a', 'b', 'c'], tree: split(leaf('a'), leaf('c')), focused: 'c' });
    });

    it('takes the first pane when none has focus yet', () => {
      start(['a', 'b'], split(leaf('a'), leaf('b')));
      layout.open('c');
      expect(layout.tree()).toEqual(split(leaf('c'), leaf('b')));
    });

    it('only moves focus when it already has a pane', () => {
      start(['a', 'b'], split(leaf('a'), leaf('b')));
      layout.open('b');
      expect(now()).toMatchObject({ tree: split(leaf('a'), leaf('b')), focused: 'b' });
    });
  });

  describe('closing a tab', () => {
    it('shows the tab that takes its place', () => {
      start(['a', 'b', 'c'], leaf('b'));
      layout.focus('b');
      expect(layout.closeTab('b')).toBe(false);
      expect(now()).toEqual({ tabs: ['a', 'c'], tree: leaf('c'), focused: 'c' });
    });

    it('shows the tab before it when it was the last in the row', () => {
      start(['a', 'b'], leaf('b'));
      layout.focus('b');
      layout.closeTab('b');
      expect(now()).toEqual({ tabs: ['a'], tree: leaf('a'), focused: 'a' });
    });

    it('closes its pane and focuses another one', () => {
      start(['a', 'b', 'c'], split(leaf('a'), leaf('b')));
      layout.focus('b');
      expect(layout.closeTab('b')).toBe(false);
      expect(now()).toEqual({ tabs: ['a', 'c'], tree: leaf('a'), focused: 'a' });
    });

    it('leaves the panes and focus alone when it was not showing', () => {
      start(['a', 'b'], leaf('a'));
      layout.focus('a');
      expect(layout.closeTab('b')).toBe(false);
      expect(now()).toEqual({ tabs: ['a'], tree: leaf('a'), focused: 'a' });
    });

    it('passes over the tabs of another Workspace, which are not drawn', () => {
      start(['x', 'a', 'y', 'b']);
      TestBed.inject(AppStore).receive(
        anAppState({
          activeWorkspaceId: 'w1',
          workspaces: [{ id: 'w1', name: 'Shop', repos: [] }],
          tasks: [
            ...['a', 'b'].map((id) => aTask({ id })),
            ...['x', 'y'].map((id) => aTask({ id, workspaceId: 'w2' })),
          ],
        }),
      );
      layout.open('a');
      layout.closeTab('a');
      expect(layout.focused()).toBe('b');
      expect(layout.closeTab('b')).toBe(true);
      expect(layout.openTabs()).toEqual(['x', 'y']);
    });

    it('says so when nothing is left to show', () => {
      start(['a'], leaf('a'));
      layout.focus('a');
      expect(layout.closeTab('a')).toBe(true);
      expect(now()).toEqual({ tabs: [], tree: null, focused: null });
      expect(saved()).toEqual({ tabs: [], tree: null });
    });

    it('does nothing for a Task without one', () => {
      start(['a'], leaf('a'));
      expect(layout.closeTab('b')).toBe(false);
      expect(layout.openTabs()).toEqual(['a']);
    });
  });

  it.each([
    ['to the left', 'c', 'a', ['c', 'a', 'b']],
    ['to the right', 'a', 'c', ['b', 'a', 'c']],
    ['onto itself', 'a', 'a', ['a', 'b', 'c']],
    ['from outside the row', 'd', 'a', ['a', 'b', 'c']],
    ['to a tab that is not there', 'a', 'd', ['a', 'b', 'c']],
  ])('move a tab %s', (_where, id, before, tabs) => {
    start(['a', 'b', 'c']);
    layout.moveTab(id, before);
    expect(saved().tabs).toEqual(tabs);
  });

  describe('dropping a Task', () => {
    it.each([
      ['left', split(leaf('b'), leaf('a'))],
      ['right', split(leaf('a'), leaf('b'))],
      ['top', split(leaf('b'), leaf('a'), 'v')],
      ['bottom', split(leaf('a'), leaf('b'), 'v')],
    ] as const)('on the %s of a pane splits it that way', (zone, tree) => {
      start(['a'], leaf('a'));
      layout.drop('b', 'a', zone);
      expect(now()).toEqual({ tabs: ['a', 'b'], tree, focused: 'b' });
      expect(saved()).toEqual({ tabs: ['a', 'b'], tree });
    });

    it('in the middle of a pane replaces what it shows', () => {
      start(['a', 'b'], split(leaf('a'), leaf('b')));
      layout.drop('c', 'a', 'center');
      expect(now()).toEqual({ tabs: ['a', 'b', 'c'], tree: split(leaf('c'), leaf('b')), focused: 'c' });
    });

    it('in the middle of another pane swaps the two', () => {
      start(['a', 'b'], split(leaf('a'), leaf('b'), 'h', 0.3));
      layout.drop('b', 'a', 'center');
      expect(now()).toMatchObject({ tree: split(leaf('b'), leaf('a'), 'h', 0.3), focused: 'b' });
    });

    it('on the edge of another pane moves its own pane there', () => {
      start(['a', 'b', 'c'], split(leaf('a'), split(leaf('b'), leaf('c'))));
      layout.drop('a', 'c', 'bottom');
      expect(layout.tree()).toEqual(split(leaf('b'), split(leaf('c'), leaf('a'), 'v')));
    });

    it('on its own pane changes nothing', () => {
      const tree = split(leaf('a'), leaf('b'));
      start(['a', 'b'], tree);
      layout.drop('a', 'a', 'left');
      expect(layout.tree()).toEqual(tree);
    });

    it('on the empty board gives it the whole page', () => {
      start();
      layout.drop('a', null, 'center');
      expect(now()).toEqual({ tabs: ['a'], tree: leaf('a'), focused: 'a' });
    });
  });

  it('take at most four panes, so a fifth Task can only replace one', () => {
    start([], split(split(leaf('a'), leaf('b')), leaf('c')));
    expect(layout.canSplit('d')).toBe(true);
    layout.drop('d', 'c', 'right');
    expect(layout.paneCount()).toBe(4);
    expect(layout.canSplit('e')).toBe(false);
    expect(layout.canSplit('d')).toBe(true); // only moves its own pane
  });

  it('keep the tab when a pane closes, and say when it was the last pane', () => {
    start(['a', 'b'], split(leaf('a'), leaf('b')));
    layout.focus('b');
    expect(layout.closePane('b')).toBe(false);
    expect(now()).toEqual({ tabs: ['a', 'b'], tree: leaf('a'), focused: 'a' });
    expect(layout.closePane('a')).toBe(true);
    expect(now()).toEqual({ tabs: ['a', 'b'], tree: null, focused: null });
  });

  it('move one place at a time, and stay put at either end', () => {
    start(['a', 'gone', 'b', 'c']);
    tasksAre('a', 'b', 'c');
    layout.shiftTab('c', -1);
    expect(layout.openTabs()).toEqual(['a', 'c', 'b']);
    layout.shiftTab('a', 1);
    expect(layout.openTabs()).toEqual(['c', 'a', 'b']);
    layout.shiftTab('c', -1);
    layout.shiftTab('b', 1);
    layout.shiftTab('nobody', 1);
    expect(layout.openTabs()).toEqual(['c', 'a', 'b']);
  });

  it('name the open Tasks that no pane shows', () => {
    start(['a', 'b', 'c'], split(leaf('a'), leaf('c')));
    tasksAre('a', 'b', 'c', 'd');
    expect(layout.tasksNotShown().map((t) => t.id)).toEqual(['b']);
  });

  it('show the side panel until told otherwise, and hold a request for one of its tabs', () => {
    start();
    expect(layout.sidePanel()).toBe(true);
    layout.toggleSidePanel();
    expect(layout.sidePanel()).toBe(false);
    layout.requestSideTab('a', 'models');
    expect(layout.sideTabRequest()).toEqual({ taskId: 'a', tab: 'models' });
    layout.sideTabDone();
    expect(layout.sideTabRequest()).toBeNull();
  });
});

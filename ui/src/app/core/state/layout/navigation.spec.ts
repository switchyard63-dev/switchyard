import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { FakeBridge } from '../../../../testing/fake-bridge';
import { aChat, aGhost, aTask, anAppState } from '../../../../testing/fixtures';
import { runningApp } from '../../../../testing/running-app';
import { AppState } from '../../models/app-state';
import { AppStore } from '../app-store';
import { LayoutStore } from './layout-store';
import { Navigation } from './navigation';
import { Notifications } from '../notifications';

const state = (over: Partial<AppState> = {}) =>
  anAppState({
    activeWorkspaceId: 'w1',
    workspaces: [
      { id: 'w1', name: 'Shop', repos: [] },
      { id: 'w2', name: 'Tools', repos: [] },
    ],
    tasks: [
      aTask({ id: 'a' }),
      aTask({ id: 'b' }),
      aTask({ id: 'c' }),
      aTask({ id: 'x', ticket: 'TB-9', workspaceId: 'w2' }),
    ],
    ghosts: [aGhost({ id: 'g1' }), aGhost({ id: 'g2' })],
    ...over,
  });

/** Lets a change of address finish. The first visit to a page also loads its chunk, which has no fixed length. */
async function arrived(): Promise<void> {
  const router = TestBed.inject(Router);
  await new Promise((done) => setTimeout(done));
  await vi.waitFor(() => expect(router.currentNavigation()).toBeNull());
  TestBed.tick();
  await new Promise((done) => setTimeout(done));
  await vi.waitFor(() => expect(router.currentNavigation()).toBeNull());
}

describe('The page showing', () => {
  let bridge: FakeBridge;
  let navigation: Navigation;
  let layout: LayoutStore;
  beforeEach(async () => {
    bridge = new FakeBridge()
      .answer('getState', state())
      .answer('ghostOpen', { id: 'g1' })
      .answer('ghostClose', null)
      .answer('chatGet', aChat());
    TestBed.configureTestingModule({ providers: runningApp(bridge) });
    navigation = TestBed.inject(Navigation);
    layout = TestBed.inject(LayoutStore);
    await arrived();
  });

  const address = () => TestBed.inject(Location).path();
  async function go(...steps: (() => unknown)[]): Promise<void> {
    for (const step of steps) {
      void step();
      await arrived();
    }
  }
  const back = () => TestBed.inject(Location).back();
  const message = () => TestBed.inject(Notifications).messages().at(-1)?.text;

  it('starts as the board', () => {
    expect([navigation.page(), address()]).toEqual(['board', '/board']);
  });

  it.each([
    ['board', '/board'],
    ['dash', '/dashboard'],
    ['reviews', '/reviews'],
    ['stats', '/stats'],
  ] as const)('goes to %s, at %s', async (page, path) => {
    await go(
      () => navigation.goTo('stats'),
      () => navigation.goTo(page),
    );
    expect([navigation.page(), address()]).toEqual([page, path]);
  });

  it('is the board at an address that is no page', async () => {
    await go(
      () => navigation.goTo('stats'),
      () => TestBed.inject(Router).navigateByUrl('/nowhere/at/all'),
    );
    expect(address()).toBe('/board');
  });

  it('is the Task view when a Task is opened or dropped, at the address of that Task', async () => {
    await go(() => navigation.openTask('a'));
    expect([navigation.page(), navigation.task(), address()]).toEqual(['task', 'a', '/tasks/a']);
    await go(
      () => navigation.goTo('board'),
      () => navigation.dropTask('b', 'a', 'right'),
    );
    expect([navigation.page(), navigation.task(), address()]).toEqual(['task', 'b', '/tasks/b']);
    expect(layout.paneCount()).toBe(2);
  });

  it('goes back through the pages and Tasks it came by', async () => {
    await go(
      () => navigation.openTask('a'),
      () => navigation.openTask('b'),
      () => navigation.goTo('stats'),
      back,
    );
    expect([navigation.task(), layout.focused()]).toEqual(['b', 'b']);
    await go(back);
    expect([navigation.task(), layout.focused()]).toEqual(['a', 'a']);
    await go(back);
    expect(navigation.page()).toBe('board');
  });

  it('goes back past every change of pane in one step', async () => {
    await go(
      () => navigation.goTo('stats'),
      () => navigation.openTask('a'),
      () => navigation.dropTask('b', 'a', 'right'),
      () => navigation.focusPane('a'),
      () => navigation.focusPane('b'),
      () => navigation.openTask('a'), // its tab, while it has a pane
    );
    expect(address()).toBe('/tasks/a');
    await go(back);
    expect(address()).toBe('/stats');
  });

  it('opens a Task from its address alone, as after a reload', async () => {
    await go(() => TestBed.inject(Router).navigateByUrl('/tasks/c'));
    expect([navigation.task(), layout.openTabs()]).toEqual(['c', ['c']]);
  });

  describe('when a tab or pane closes', () => {
    it.each(['closeTab', 'closePane'] as const)('is the board when %s leaves nothing to show', async (close) => {
      await go(
        () => navigation.openTask('a'),
        () => navigation.dropTask('b', 'a', 'right'),
        () => navigation[close]('b'),
      );
      expect(address()).toBe('/tasks/a');
      await go(() => navigation[close]('a'));
      expect(address()).toBe('/board');
    });

    it('stays when it was not showing', async () => {
      await go(
        () => navigation.openTask('a'),
        () => navigation.openTask('b'),
        () => navigation.goTo('stats'),
        () => navigation.closeTab('a'),
      );
      expect(navigation.page()).toBe('stats');
    });

    it('does not open it again on the way back', async () => {
      await go(
        () => navigation.goTo('stats'),
        () => navigation.openTask('a'),
        () => navigation.closeTab('a'),
        back,
      );
      expect(address()).toBe('/stats');
      expect(layout.openTabs()).toEqual([]);
    });
  });

  describe('of something that has gone', () => {
    const open = (path: string) => () => TestBed.inject(Router).navigateByUrl(path);

    it.each([
      ['a Task that no longer exists', '/tasks/gone', 'That Task no longer exists.'],
      ['a Task of another Workspace', '/tasks/x', 'TB-9 is in another Workspace. Switch to that one to open it.'],
      ['a ghost chat that was closed', '/ghosts/gone', 'That ghost chat has been closed.'],
    ])('is the board with a message: %s', async (_, path, says) => {
      await go(() => navigation.goTo('stats'), open(path));
      expect(address()).toBe('/board');
      expect(message()).toBe(says);
      expect(layout.openTabs()).toEqual([]);
    });

    it('is a pane that is left, or else the board, without a message, when it goes by itself', async () => {
      await go(
        () => navigation.openTask('a'),
        () => navigation.dropTask('b', 'a', 'right'),
        () => bridge.send('state', state({ tasks: [aTask({ id: 'a' })] })),
      );
      expect(address()).toBe('/tasks/a');
      await go(() => bridge.send('state', state({ tasks: [] })));
      expect(address()).toBe('/board');
      expect(message()).toBeUndefined();
    });

    it('is the board when the Workspace of the Task is left', async () => {
      await go(
        () => navigation.openTask('a'),
        () => bridge.send('state', state({ activeWorkspaceId: 'w2' })),
      );
      expect(address()).toBe('/board');
    });
  });

  describe('for a ghost chat', () => {
    it('is that chat once it has started, and the board once it is closed', async () => {
      await go(() => navigation.newGhost());
      expect([address(), navigation.ghost()?.id]).toEqual(['/ghosts/g1', 'g1']);
      await go(() => navigation.closeGhost('g1'));
      expect(address()).toBe('/board');
    });

    it('waits for a chat that the plugin has not listed yet', async () => {
      bridge.answer('ghostOpen', { id: 'g3' }).answer('getState', state({ ghosts: [aGhost({ id: 'g3' })] }));
      await go(() => navigation.newGhost());
      expect(address()).toBe('/ghosts/g3');
      expect(message()).toBeUndefined();
    });

    it('stays when one cannot start, or one that is not showing closes', async () => {
      bridge.refuse('ghostOpen', 'Copilot is not installed');
      await go(
        () => navigation.openGhost('g2'),
        () => navigation.newGhost(),
        () => navigation.closeGhost('g1'),
      );
      expect(address()).toBe('/ghosts/g2');
    });

    it('stays on another page when the chat seen last closes', async () => {
      await go(
        () => navigation.openGhost('g1'),
        () => navigation.goTo('stats'),
        () => navigation.closeGhost('g1'),
      );
      expect(address()).toBe('/stats');
    });
  });
});

describe('Before the first state', () => {
  it('nothing is said to be missing, and the address is kept', async () => {
    let answer: (state: AppState) => void = () => {};
    const bridge = new FakeBridge().answer('getState', () => new Promise((done) => (answer = done)));
    TestBed.configureTestingModule({ providers: runningApp(bridge) });
    const router = TestBed.inject(Router);
    const navigation = TestBed.inject(Navigation);
    TestBed.inject(AppStore);
    TestBed.tick();
    void router.navigateByUrl('/tasks/a');
    await new Promise((done) => setTimeout(done, 20));
    expect(router.currentNavigation()).not.toBeNull();
    expect(TestBed.inject(Notifications).messages()).toEqual([]);
    answer(state());
    await arrived();
    expect(navigation.task()).toBe('a');
  });
});

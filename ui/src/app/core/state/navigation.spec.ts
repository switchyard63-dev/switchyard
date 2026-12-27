import { TestBed } from '@angular/core/testing';
import { FakeBridge } from '../../../testing/fake-bridge';
import { aChat } from '../../../testing/fixtures';
import { Bridge } from '../backend/bridge';
import { GhostStore } from './ghost-store';
import { LayoutStore } from './layout-store';
import { Navigation } from './navigation';

describe('The page showing', () => {
  let bridge: FakeBridge;
  let navigation: Navigation;
  beforeEach(() => {
    bridge = new FakeBridge().answer('ghostOpen', { id: 'g1' }).answer('ghostClose', null).answer('chatGet', aChat());
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    navigation = TestBed.inject(Navigation);
  });

  it('starts as the board and goes where it is told', () => {
    expect(navigation.page()).toBe('board');
    navigation.goTo('stats');
    expect(navigation.page()).toBe('stats');
  });

  it('is the Task view when a Task is opened or dropped', () => {
    navigation.openTask('a');
    expect(navigation.page()).toBe('task');
    navigation.goTo('board');
    navigation.dropTask('b', 'a', 'right');
    expect(navigation.page()).toBe('task');
    expect(TestBed.inject(LayoutStore).paneCount()).toBe(2);
  });

  it.each(['closeTab', 'closePane'] as const)('goes back to the board when %s leaves nothing to show', (close) => {
    navigation.openTask('a');
    navigation.dropTask('b', 'a', 'right');
    navigation[close]('b');
    expect(navigation.page()).toBe('task');
    navigation[close]('a');
    expect(navigation.page()).toBe('board');
  });

  it('stays when a tab that is not showing closes', () => {
    navigation.openTask('a');
    navigation.openTask('b');
    navigation.goTo('stats');
    navigation.closeTab('a');
    expect(navigation.page()).toBe('stats');
  });

  it('is a ghost chat once it has started, and the board once it is closed', async () => {
    await navigation.newGhost();
    expect(navigation.page()).toBe('ghost');
    await navigation.closeGhost('g1');
    expect(navigation.page()).toBe('board');
  });

  it('stays when a ghost chat cannot start, or one that is not showing closes', async () => {
    navigation.openGhost('g2');
    bridge.refuse('ghostOpen', 'Copilot is not installed');
    await navigation.newGhost();
    await navigation.closeGhost('g1');
    expect(navigation.page()).toBe('ghost');
    expect(TestBed.inject(GhostStore).currentId()).toBe('g2');
  });
});

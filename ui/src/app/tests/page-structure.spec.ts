import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, queryAllByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../testing/fake-bridge';
import { runningApp } from '../../testing/running-app';
import { aChat, aGhost, aRepo, aTask, anAppState } from '../../testing/fixtures';
import { App } from '../app';
import { Navigation } from '../core/state/layout/navigation';

// What a screen reader user finds their way by: the landmarks, the headings, and which page is the current one.
describe('The page', () => {
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;
  let navigation: Navigation;

  beforeEach(async () => {
    const state = anAppState({
      activeWorkspaceId: 'w1',
      workspaces: [{ id: 'w1', name: 'Shop', repos: [aRepo()] }],
      tasks: [aTask(), aTask({ id: 't2', ticket: 'TB-2', title: 'Order export' })],
      ghosts: [aGhost()],
    });
    const bridge = new FakeBridge()
      .answer('getState', state)
      .answer('chatGet', aChat())
      .answer('getChanges', [])
      .answer('getComments', [])
      .answer('fileProgress', null)
      .answer('projectStats', {})
      .answer('dailyStats', {});
    TestBed.configureTestingModule({ providers: runningApp(bridge) });
    navigation = TestBed.inject(Navigation);
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  const pages: [string, () => void][] = [
    ['the board', () => navigation.goTo('board')],
    ['a Task', () => navigation.openTask('t1')],
    [
      'two Tasks side by side',
      () => {
        navigation.openTask('t1');
        navigation.dropTask('t2', 't1', 'right');
      },
    ],
    ['a ghost chat', () => navigation.openGhost('g1')],
    ['Project stats', () => navigation.goTo('stats')],
    ['Reviews', () => navigation.goTo('reviews')],
    ['the Dashboard', () => navigation.goTo('dash')],
  ];

  it.each(pages)('has landmarks with distinct names on %s', async (_, open) => {
    open();
    await settle(fixture);
    // Not 'banner': the header of a card is none in a browser, but this library takes it for one.
    const names = ['navigation', 'complementary', 'main', 'contentinfo', 'region'].flatMap((role) =>
      queryAllByRole(page, role).map((element) => `${role} ${element.getAttribute('aria-label') ?? ''}`),
    );
    expect(names).toEqual(expect.arrayContaining(['navigation Pages', 'complementary Workspace and Tasks', 'main ']));
    expect(new Set(names).size).toBe(names.length);
  });

  it.each(pages)('has a main heading, and skips no level, on %s', async (_, open) => {
    open();
    await settle(fixture);
    expect(getAllByRole(getByRole(page, 'main'), 'heading', { level: 1 })).not.toHaveLength(0);
    // The sidebar comes before the page itself, so the first heading is one of its groups.
    const levels = getAllByRole(page, 'heading').map((heading) => Number(heading.tagName[1]));
    expect(levels[0]).toBeLessThanOrEqual(2);
    expect(levels.filter((level, index) => index > 0 && level > levels[index - 1]! + 1)).toEqual([]);
  });

  it('is marked in the rail, one at a time', async () => {
    const rail = getByRole(page, 'navigation', { name: 'Pages' });
    const current = () =>
      getAllByRole(rail, 'button')
        .filter((button) => button.hasAttribute('aria-current'))
        .map((button) => [button.getAttribute('aria-label') ?? button.title, button.getAttribute('aria-current')]);
    expect(current()).toEqual([['Board', 'page']]);
    for (const name of ['Project stats', 'Reviews', 'Dashboard', 'Board']) {
      getByRole(rail, 'button', { name }).click();
      await settle(fixture);
      expect(current()).toEqual([[name, 'page']]);
    }
    navigation.openTask('t1');
    await settle(fixture);
    expect(current()).toEqual([]);
  });

  it.each([
    ['Tasks', ['Task', 'Status', 'Agent', 'Age', 'Working', 'Turns', 'Tokens', 'Cost'], /^TB-1 Add login/],
    ['Daily usage', ['Date', 'Started', 'Done', 'Tokens', 'Cost', 'Working', 'Turns', 'Tool calls'], /Jan/],
    ['By agent', ['Agent', 'Tasks', 'Working', 'Tokens', 'Cost'], 'GitHub Copilot'],
  ])('has %s on Project stats as a table with headings', async (name, columns, row) => {
    navigation.goTo('stats');
    await settle(fixture);
    const table = getByRole(page, 'table', { name });
    expect(getAllByRole(table, 'columnheader').map((heading) => heading.textContent?.trim())).toEqual(columns);
    expect(getByRole(table, 'rowheader', { name: row })).toBeTruthy();
  });

  it('shows a card on the Dashboard for each Task, with its state in words', async () => {
    navigation.goTo('dash');
    await settle(fixture);
    const cards = getByRole(page, 'list', { name: 'Ongoing tasks' });
    getByRole(cards, 'button', { name: 'TB-2 Order export Idle' }).click();
    await settle(fixture);
    expect(navigation.task()).toBe('t2');
  });

  it('shows a card on the board for each Task, which opens it', async () => {
    const board = getByRole(page, 'main');
    getByRole(getByRole(board, 'list', { name: 'In progress' }), 'button', { name: 'TB-2 Order export' }).click();
    await settle(fixture);
    expect(navigation.task()).toBe('t2');
  });
});

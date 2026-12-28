import { Location } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../testing/fake-bridge';
import { aChat, aGhost, aTask, anAppState } from '../../testing/fixtures';
import { runningApp } from '../../testing/running-app';
import { App } from '../app';
import { Navigation } from '../core/state/layout/navigation';

// What a browser does by itself for a new document, and this app has to do for a new page.
describe('Going to another page', () => {
  const state = (first = 'Add login') =>
    anAppState({
      activeWorkspaceId: 'w1',
      workspaces: [{ id: 'w1', name: 'Shop', repos: [] }],
      tasks: [aTask({ id: 't1', title: first }), aTask({ id: 't2', ticket: 'TB-2', title: 'Order export' })],
      ghosts: [aGhost()],
    });
  let bridge: FakeBridge;
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;
  let navigation: Navigation;

  beforeEach(async () => {
    bridge = new FakeBridge()
      .answer('getState', state())
      .answer('chatGet', aChat())
      .answer('getChanges', [])
      .answer('getComments', [])
      .answer('fileProgress', null)
      .answer('projectStats', {})
      .answer('dailyStats', {})
      .answer('ghostClose', null);
    TestBed.configureTestingModule({ providers: runningApp(bridge) });
    navigation = TestBed.inject(Navigation);
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    await settle(fixture);
  });
  afterEach(() => page.remove());

  async function go(step: () => unknown): Promise<void> {
    void step();
    await settle(fixture);
  }
  const heading = (name: string | RegExp) => getByRole(page, 'heading', { level: 1, name });

  it('leaves focus where it is when the app starts', () => {
    expect(document.title).toBe('Board · Switchyard');
    expect(document.activeElement).toBe(document.body);
  });

  it.each([
    ['Project stats', () => navigation.goTo('stats'), /^Stats/],
    ['Reviews', () => navigation.goTo('reviews'), /^Reviews/],
    ['Dashboard', () => navigation.goTo('dash'), /^Dashboard/],
    ['TB-2 Order export', () => navigation.openTask('t2'), 'TB-2 Order export'],
    ['New chat', () => navigation.openGhost('g1'), /New chat/],
  ])('names it in the title and moves focus to its heading: %s', async (title, open, name) => {
    await go(open);
    expect(document.title).toBe(`${title} · Switchyard`);
    expect(document.activeElement).toBe(heading(name));
    await go(() => TestBed.inject(Location).back());
    expect(document.title).toBe('Board · Switchyard');
    expect(document.activeElement).toBe(heading('Shop'));
  });

  it('follows a Task that gets another name', async () => {
    await go(() => navigation.openTask('t1'));
    await go(() => bridge.send('state', state('Add sign-in')));
    expect(document.title).toBe('TB-1 Add sign-in · Switchyard');
  });

  it('goes to the heading of the pane in use, and leaves focus alone when only that pane changes', async () => {
    await go(() => navigation.openTask('t1'));
    await go(() => navigation.dropTask('t2', 't1', 'right'));
    const button = getAllByRole(page, 'button', { name: 'Review and push' })[0]!;
    button.focus();
    await go(() => navigation.focusPane('t1'));
    expect(document.title).toBe('TB-1 Add login · Switchyard');
    expect(document.activeElement).toBe(button);
    await go(() => navigation.focusPane('t2'));
    await go(() => navigation.goTo('stats'));
    await go(() => TestBed.inject(Location).back());
    expect(document.activeElement).toBe(heading('TB-2 Order export'));
  });

  it('does not lose the focus with a page that closes itself', async () => {
    await go(() => navigation.openGhost('g1'));
    const close = getByRole(page, 'button', { name: 'Close ghost chat' });
    close.focus();
    await go(() => close.click());
    expect(document.activeElement).toBe(heading('Shop'));
  });
});

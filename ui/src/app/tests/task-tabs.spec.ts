import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../testing/fake-bridge';
import { runningApp } from '../../testing/running-app';
import { aTask, anAppState } from '../../testing/fixtures';
import { App } from '../app';
import { LayoutStore } from '../core/state/layout/layout-store';
import { Navigation } from '../core/state/layout/navigation';

describe('Task tabs', () => {
  const alpha = aTask({ id: 't1', ticket: 'TB-1' });
  const beta = aTask({ id: 't2', ticket: 'TB-2' });
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;
  let navigation: Navigation;

  beforeEach(async () => {
    const bridge = new FakeBridge()
      .answer(
        'getState',
        anAppState({
          activeWorkspaceId: 'w1',
          workspaces: [{ id: 'w1', name: 'Shop', repos: [] }],
          tasks: [alpha, beta],
        }),
      )
      .answer('getChanges', [])
      .answer('getComments', [])
      .answer('fileProgress', null)
      .answer('chatGet', null)
      .answer('chatOpen', null);
    TestBed.configureTestingModule({ providers: runningApp(bridge) });
    navigation = TestBed.inject(Navigation);
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    await settle(fixture);
    navigation.openTask(alpha.id);
    navigation.openTask(beta.id);
    await settle(fixture);
  });
  afterEach(() => page.remove());

  const tab = (name: string) => getByRole(page, 'tab', { name });
  async function press(key: string): Promise<void> {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await settle(fixture);
  }

  it('say which one is showing, and name the page after it', () => {
    expect(tab('TB-2').getAttribute('aria-selected')).toBe('true');
    expect(tab('TB-1').getAttribute('aria-selected')).toBe('false');
    expect(getByRole(page, 'tabpanel', { name: 'TB-2' }).id).toBe(tab('TB-2').getAttribute('aria-controls'));
    expect(getByRole(page, 'tablist', { name: 'Open Tasks' }).getAttribute('aria-owns')).toBe(
      'tab-board tab-t1 tab-t2',
    );
  });

  it('have one Tab stop, and it stays when a page without a tab is open', async () => {
    const stops = () => ['Board', 'TB-1', 'TB-2'].filter((name) => tab(name).tabIndex === 0);
    expect(stops()).toEqual(['TB-2']);
    navigation.goTo('stats');
    await settle(fixture);
    expect(tab('TB-2').getAttribute('aria-selected')).toBe('false');
    expect(stops()).toEqual(['Board']);
  });

  it('move focus with the arrow keys, Home and End without opening anything', async () => {
    tab('TB-2').focus();
    await press('ArrowRight');
    expect(document.activeElement).toBe(tab('Board'));
    await press('ArrowRight');
    expect(document.activeElement).toBe(tab('TB-1'));
    await press('End');
    expect(document.activeElement).toBe(tab('TB-2'));
    await press('Home');
    expect(document.activeElement).toBe(tab('Board'));
    expect(TestBed.inject(LayoutStore).focused()).toBe('t2');
  });

  it('move left and right with the menu of the open one, which keeps the focus', async () => {
    const order = () => [...page.querySelectorAll('[data-tab] [role=tab]')].map((tab) => tab.textContent.trim());
    const menu = () => getByRole(page, 'button', { name: 'Move TB-2' });
    const item = (name: string) => getByRole(page, 'menuitem', { name });
    expect(queryByRole(page, 'button', { name: 'Move TB-1' })).toBeNull();
    menu().click();
    await settle(fixture);
    expect(item('Move right').getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(item('Move left'));
    await press('Enter');
    expect(order()).toEqual(['TB-2', 'TB-1']);
    expect(document.activeElement).toBe(menu());
    menu().click();
    await settle(fixture);
    expect(item('Move left').getAttribute('aria-disabled')).toBe('true');
    item('Move right').click();
    await settle(fixture);
    expect(order()).toEqual(['TB-1', 'TB-2']);
  });

  it('close with a real button beside them, and with Delete, and hand focus on', async () => {
    getByRole(page, 'button', { name: 'Close TB-1' }).click();
    await settle(fixture);
    expect(queryByRole(page, 'tab', { name: 'TB-1' })).toBeNull();
    expect(document.activeElement).toBe(tab('TB-2'));
    await press('Delete');
    expect(queryByRole(page, 'tab', { name: 'TB-2' })).toBeNull();
    expect(document.activeElement).toBe(tab('Board'));
  });
});

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../testing/fake-bridge';
import { runningApp } from '../../testing/running-app';
import { aChat, aTask, anAppState } from '../../testing/fixtures';
import { App } from '../app';
import { TaskDto } from '../core/models/task';
import { Navigation } from '../core/state/layout/navigation';

// Which page a person is left on when a Task goes, by their own hand or by itself.
describe('When a Task goes', () => {
  const alpha = aTask({ id: 't1', ticket: 'TB-1', title: 'Alpha' });
  const beta = aTask({ id: 't2', ticket: 'TB-2', title: 'Beta' });
  const stateWith = (...tasks: TaskDto[]) =>
    anAppState({ activeWorkspaceId: 'w1', workspaces: [{ id: 'w1', name: 'Shop', repos: [] }], tasks });
  let bridge: FakeBridge;
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;
  let navigation: Navigation;
  let finishDiscard: () => void;

  beforeEach(async () => {
    bridge = new FakeBridge()
      .answer('getState', stateWith(alpha, beta))
      .answer('getChanges', [])
      .answer('getComments', [])
      .answer('fileProgress', null)
      .answer('chatGet', aChat())
      .answer('discardTask', () => new Promise<null>((done) => (finishDiscard = () => done(null))));
    TestBed.configureTestingModule({ providers: runningApp(bridge) });
    navigation = TestBed.inject(Navigation);
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    await settle(fixture);
    navigation.openTask(alpha.id);
    await settle(fixture);
  });
  afterEach(() => page.remove());

  async function press(role: 'button' | 'tab', name: string): Promise<void> {
    getByRole(page, role, { name }).click();
    await settle(fixture);
  }
  async function discard(): Promise<void> {
    await press('tab', 'Repos');
    await press('button', 'Discard task');
    await press('button', 'Discard');
  }
  /** The plugin pushes the state without the Task, then answers. */
  async function finish(...left: TaskDto[]): Promise<void> {
    bridge.send('state', stateWith(...left));
    await settle(fixture);
    finishDiscard();
    await settle(fixture);
  }
  const taskOnScreen = (name: string) => queryByRole(page, 'heading', { level: 1, name });
  const isOpen = (tab: string) => getByRole(page, 'tab', { name: tab }).getAttribute('aria-selected') === 'true';

  it('shows the board after a discard, although other Tasks have tabs', async () => {
    navigation.openTask(beta.id);
    navigation.openTask(alpha.id);
    await settle(fixture);
    await discard();
    expect(isOpen('TB-1')).toBe(true);
    await finish(beta);
    expect(isOpen('Board')).toBe(true);
  });

  it('stays on the Task opened while a discard was running', async () => {
    await discard();
    navigation.openTask(beta.id);
    await settle(fixture);
    await finish(beta);
    expect(taskOnScreen('TB-2 Beta')).not.toBeNull();
  });

  it('stays on a Task that was reached by way of the board', async () => {
    await discard();
    await press('tab', 'Board');
    navigation.openTask(beta.id);
    await settle(fixture);
    await finish(beta);
    expect(taskOnScreen('TB-2 Beta')).not.toBeNull();
  });

  it('stays on another page', async () => {
    await discard();
    navigation.goTo('dash');
    await settle(fixture);
    await finish(beta);
    expect(navigation.page()).toBe('dash');
  });

  it('stays with the pane beside it that was gone to meanwhile', async () => {
    navigation.dropTask(beta.id, alpha.id, 'right');
    navigation.focusPane(alpha.id);
    await settle(fixture);
    await press('tab', 'TB-1');
    const first = page.querySelector<HTMLElement>('sy-task')!;
    getByRole(first, 'button', { name: 'Panel' }).click();
    await settle(fixture);
    await discard();
    navigation.focusPane(beta.id);
    await finish(beta);
    expect(taskOnScreen('TB-2 Beta')).not.toBeNull();
  });

  it('is on the board when the last open Task goes by itself', async () => {
    bridge.send('state', stateWith(beta));
    await settle(fixture);
    expect(navigation.page()).toBe('board');
    expect(isOpen('Board')).toBe(true);
    expect(getByRole(page, 'tabpanel', { name: 'Board' })).toBeTruthy();
    expect(getByRole(page, 'heading', { level: 1, name: 'Shop' })).toBeTruthy();
  });

  it('stays on the page that was open when a Task goes by itself', async () => {
    navigation.goTo('stats');
    bridge.send('state', stateWith(beta));
    await settle(fixture);
    expect(navigation.page()).toBe('stats');
  });
});

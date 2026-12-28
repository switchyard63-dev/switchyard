import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByRole, getByText, queryByRole, queryByText } from '@testing-library/dom';
import { FakeBridge, settle } from '../../testing/fake-bridge';
import { runningApp } from '../../testing/running-app';
import { anAppState } from '../../testing/fixtures';
import { App } from '../app';

describe('The first load', () => {
  let bridge: FakeBridge;
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;
  const state = anAppState({ activeWorkspaceId: 'w1', workspaces: [{ id: 'w1', name: 'Shop', repos: [] }] });

  async function show(): Promise<void> {
    TestBed.configureTestingModule({ providers: runningApp(bridge) });
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  }
  async function retry(): Promise<void> {
    getByRole(page, 'button', { name: 'Retry' }).click();
    await settle(fixture);
  }
  const board = () => queryByRole(page, 'heading', { name: 'Shop' });

  beforeEach(() => (bridge = new FakeBridge()));

  it('shows that it is loading, not an empty board, until the state arrives', async () => {
    let arrive!: (state: unknown) => void;
    bridge.answer('getState', () => new Promise((resolve) => (arrive = resolve)));
    await show();
    expect(getByRole(page, 'status').textContent).toContain('Loading');
    expect(queryByRole(page, 'button', { name: 'New task' })).toBeNull();
    arrive(state);
    await settle(fixture);
    expect(queryByText(page, /Loading/)).toBeNull();
    expect(board()).toBeTruthy();
  });

  it('shows that it is loading while the IDE is still connecting', async () => {
    bridge.status.set('connecting');
    await show();
    expect(getByRole(page, 'status').textContent).toContain('Loading');
  });

  it('says why it failed, and Retry asks again without reloading the page', async () => {
    bridge.refuse('getState', 'The registry file is damaged');
    await show();
    expect(getByRole(page, 'alert').textContent).toContain('The registry file is damaged');
    expect(queryByRole(page, 'button', { name: 'New task' })).toBeNull();

    await retry();
    expect(bridge.callsTo('getState')).toHaveLength(2);
    expect(getByText(page, /The registry file is damaged/)).toBeTruthy();

    bridge.answer('getState', state);
    await retry();
    expect(board()).toBeTruthy();
    expect(queryByRole(page, 'alert')).toBeNull();
    expect(bridge.retries).toBe(0);
  });

  it('carries on by itself when the plugin pushes the state after a failure', async () => {
    bridge.refuse('getState', 'Busy');
    await show();
    bridge.send('state', state);
    await settle(fixture);
    expect(board()).toBeTruthy();
    expect(queryByText(page, /Busy/)).toBeNull();
  });
});

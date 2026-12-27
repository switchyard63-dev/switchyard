import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getByText } from '@testing-library/dom';
import { FakeBridge, settle } from '../testing/fake-bridge';
import { anAppState, aTask } from '../testing/fixtures';
import { App } from './app';
import { Bridge } from './bridge';
import { Dashboard } from './dashboard';

const HOUR = 3_600_000;

const page = (f: ComponentFixture<unknown>) => f.nativeElement as HTMLElement;

describe('Task ages', () => {
  let bridge: FakeBridge;

  function withTaskOf(age: number): void {
    const workspace = { id: 'w1', name: 'Shop', repos: [] };
    const task = aTask({ createdAt: Date.now() - age });
    bridge = new FakeBridge().answer(
      'getState',
      anAppState({ activeWorkspaceId: 'w1', workspaces: [workspace], tasks: [task] }),
    );
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
  }

  afterEach(() => vi.useRealTimers());

  it('are in days on the dashboard once a Task is a day old', async () => {
    withTaskOf(30 * HOUR);
    const fixture = TestBed.createComponent(Dashboard);
    await settle(fixture);
    expect(getByText(page(fixture), /started 1d ago/)).toBeTruthy();
  });

  it('stay correct in the Task list while nothing else changes', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    withTaskOf(5 * 60_000);
    const fixture = TestBed.createComponent(App);
    await settle(fixture);
    expect(getByText(page(fixture), '5m')).toBeTruthy();
    vi.advanceTimersByTime(60_000);
    await settle(fixture);
    expect(getByText(page(fixture), '6m')).toBeTruthy();
  });
});

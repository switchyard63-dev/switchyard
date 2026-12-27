import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByText, getByRole, queryByRole, queryByText } from '@testing-library/dom';
import { anAppState, aTask } from '../testing/fixtures';
import { App } from './app';
import { bridgeProvider } from './bridge.provider';

// The whole app over the real bridge, with this file playing the plugin's side of it as WebHost.kt does.
describe('Reaching the IDE', () => {
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;
  const state = anAppState({
    workspaces: [{ id: 'w1', name: 'Shop', repos: [] }],
    tasks: [aTask({ title: 'Real work' })],
  });

  beforeEach(() => {
    vi.useFakeTimers();
    delete window.switchyardNative;
    TestBed.configureTestingModule({ providers: [bridgeProvider] });
  });
  afterEach(() => {
    vi.useRealTimers();
    delete window.switchyardNative;
  });

  /** Connects the way WebHost.kt does, and returns the type of every request the UI then sends. */
  function connect(): string[] {
    const asked: string[] = [];
    window.switchyardNative = {
      post: (text) => {
        const { id, type } = JSON.parse(text);
        asked.push(type);
        window.__switchyardReceive!(
          type === 'getState' ? { id, ok: true, result: state } : { id, ok: false, error: 'No' },
        );
      },
    };
    window.__switchyardReady?.();
    return asked;
  }

  async function show(): Promise<void> {
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement;
    await pass(0);
  }

  async function pass(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    await vi.advanceTimersByTimeAsync(50); // change detection runs on a timer too
  }

  it('says it cannot reach the IDE after 10 seconds, and shows no Tasks', async () => {
    await show();
    await pass(9_000);
    expect(queryByText(page, /Can't reach the IDE/)).toBeNull();
    await pass(1_000);
    expect(queryByText(page, /Add login/)).toBeNull();
    expect(getByRole(page, 'heading', { name: "Can't reach the IDE" })).toBeTruthy();
    expect(getByRole(page, 'button', { name: 'Retry' })).toBeTruthy();
    expect(queryByRole(page, 'button', { name: 'New task' })).toBeNull();
  });

  it('loads the real state when the IDE connects late, without a Retry', async () => {
    await show();
    await pass(60_000);
    connect();
    await pass(0);
    expect(queryByText(page, /Can't reach the IDE/)).toBeNull();
    expect(getAllByText(page, /Real work/).length).toBeGreaterThan(0);
  });

  it('stays connected once the IDE has answered', async () => {
    await show();
    await pass(2_000);
    connect();
    await pass(60_000);
    expect(queryByText(page, /Can't reach the IDE/)).toBeNull();
    expect(getAllByText(page, /Real work/).length).toBeGreaterThan(0);
  });

  it('uses a connection that was there before the app started', async () => {
    connect();
    await show();
    expect(getAllByText(page, /Real work/).length).toBeGreaterThan(0);
  });

  it('does not act late on a click made while there was no IDE', async () => {
    await show();
    getByRole(page, 'button', { name: /Ghost chat/ }).click();
    await pass(10_000);
    const asked = connect();
    await pass(0);
    expect(asked).toEqual(['getState']);
  });
});
